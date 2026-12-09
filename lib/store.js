// Server-side storage, scoped per team. One JSON document per team (same shape
// the dashboard already uses). Uses Upstash Redis when configured (production),
// falls back to local JSON files for `npm run dev`.
import { promises as fs } from "fs";
import path from "path";
import { randomInt, randomUUID } from "crypto";
import { legacySingleTeam } from "@/lib/legacyTeam";

const dataKey = (slug) => `team:${slug}:data`;
const metaKey = (slug) => `team:${slug}:meta`;
const LEGACY_DATA_KEY = "team:data"; // pre-multi-team key
const LEGACY_META_KEY = "team:meta";
const file = (slug, kind) => path.join(process.cwd(), ".data", `${slug}.${kind}.json`);

// One client, made by the first call; calls made while it is being made wait for it.
let _redis;
function redis() {
  // One that failed to be made is made again by the next call.
  if (_redis === undefined) _redis = makeRedis().catch((e) => { _redis = undefined; throw e; });
  return _redis;
}
async function makeRedis() {
  if (!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN)) return null;
  const { Redis } = await import("@upstash/redis");
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  });
}

async function readFileJSON(p) {
  try { return JSON.parse(await fs.readFile(p, "utf8")); } catch { return null; }
}
async function writeFileJSON(p, v) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, JSON.stringify(v, null, 2), "utf8");
}

// The one team allowed to inherit the pre-multi-team document (team:data /
// .data/team.json): the first env-defined team, or "default" for the original
// single team. Teams created through the /admin wizard NEVER inherit
// it — a brand-new team with no document of its own must start empty, not
// as a copy of the original team. Reading TEAMS here rather than through
// lib/teams keeps the store free of a circular import.
export function legacyOwnerSlug(env = process.env) {
  if (env.TEAMS) {
    try {
      const teams = JSON.parse(env.TEAMS);
      const first = Array.isArray(teams) ? teams.find((t) => t && t.slug) : null;
      return first ? String(first.slug) : null;
    } catch { return null; }
  }
  return legacySingleTeam(env) ? "default" : null;
}
const inheritsLegacy = (slug) => !!slug && slug === legacyOwnerSlug();

// Writes that don't undo each other. A route that changes part of a document
// reads it, changes it and writes it back; two of those for the same document
// at the same moment would each write back what they read, and the second
// would undo the first (a parent's reply lost to a coach's settings save made
// in the same instant, say). So those go through update(): the change is made
// to the document as read, and written only if nothing else has been written
// since; if something has, it is read again and the change made again over
// that. In Redis each document has a version beside it, a new random one with
// every write, checked and moved on in one script with the write itself.
// Each write also leaves a short-lived mark of its version: a write whose
// answer is lost is sent again by the client, and finds its own mark (even if
// another write has landed since), so it is taken as written rather than made
// a second time. Locally (npm run dev, one process) the writes to each file
// simply go one at a time.
const verKey = (key) => `${key}:ver`;
const newVersion = () => `v${randomUUID()}`;
const doneKey = (key, version) => `${key}:done:${version}`;
const DONE_SECONDS = 600;
const WRITE_IF = "if redis.call('EXISTS', KEYS[3]) == 1 then return 1 end local v = redis.call('GET', KEYS[2]) or '' if v ~= ARGV[1] then return 0 end redis.call('SET', KEYS[1], ARGV[2]) redis.call('SET', KEYS[2], ARGV[3]) redis.call('SET', KEYS[3], 1, 'EX', ARGV[4]) return 1";
// The legacy owner's first copy of the pre-multi-team document: only while it has none.
const WRITE_IF_NONE = "if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end redis.call('SET', KEYS[1], ARGV[1]) redis.call('SET', KEYS[2], ARGV[2]) return 1";
const WRITE = "redis.call('SET', KEYS[1], ARGV[1]) redis.call('SET', KEYS[2], ARGV[2]) return 1";
// A plain write moves the version on too, so a change read before it is made again over it.
async function writeKey(r, key, value) {
  await r.eval(WRITE, [key, verKey(key)], [JSON.stringify(value), newVersion()]);
}
// Local writes to one file, one at a time, in the order asked.
const _local = new Map();
function oneAtATime(p, job) {
  const run = (_local.get(p) || Promise.resolve()).then(job, job);
  const tail = run.then(() => {}, () => {});
  _local.set(p, tail);
  tail.then(() => { if (_local.get(p) === tail) _local.delete(p); });
  return run;
}
// How many times a change is made again before giving up (the save then
// fails, and says so, rather than write over another).
export const UPDATE_TRIES = 8;
export class StoreBusyError extends Error {
  constructor() { super("store busy: the document kept changing"); this.name = "StoreBusyError"; }
}
const pause = (i) => new Promise((res) => setTimeout(res, 5 + Math.floor(Math.random() * 20) * (i + 1)));
// change(current) gives { write, ...anything }: write is what to store, left
// out to store nothing. It may be made more than once, so it must change
// nothing else; what it gives the last time is what update() gives back.
async function update({ key, filePath, readLocal, beforeRedis }, change) {
  const r = await redis();
  if (!r) {
    return oneAtATime(filePath, async () => {
      const out = await change(await readLocal());
      if (out && out.write !== undefined) await writeFileJSON(filePath, out.write);
      return out;
    });
  }
  for (let i = 0; i < UPDATE_TRIES; i++) {
    let [current, version] = await r.mget(key, verKey(key));
    if (current == null && beforeRedis && (await beforeRedis())) [current, version] = await r.mget(key, verKey(key));
    const out = await change(current ?? null);
    if (!out || out.write === undefined) return out;
    const next = newVersion();
    const written = await r.eval(WRITE_IF, [key, verKey(key), doneKey(key, next)], [version == null ? "" : String(version), JSON.stringify(out.write), next, String(DONE_SECONDS)]);
    if (Number(written) === 1) return out;
    if (i < UPDATE_TRIES - 1) await pause(i);
  }
  throw new StoreBusyError();
}

// One-time migration from the pre-multi-team key, for the legacy owner only,
// and only while the team has no document of its own: never over a change
// made to the copy meanwhile. True when there may be one to read now.
async function migrateLegacy(r, slug) {
  if (!inheritsLegacy(slug)) return false;
  const legacy = await r.get(LEGACY_DATA_KEY);
  if (!legacy) return false;
  await r.eval(WRITE_IF_NONE, [dataKey(slug), verKey(dataKey(slug))], [JSON.stringify(legacy), newVersion()]);
  return true;
}

export async function getData(slug = "default") {
  const r = await redis();
  if (r) {
    let v = await r.get(dataKey(slug));
    if (!v && (await migrateLegacy(r, slug))) v = await r.get(dataKey(slug));
    return v || null;
  }
  return readLocalData(slug);
}
async function readLocalData(slug) {
  return (await readFileJSON(file(slug, "data")))
    || (inheritsLegacy(slug) ? await readFileJSON(path.join(process.cwd(), ".data", "team.json")) : null);
}

export async function setData(slug = "default", data) {
  const r = await redis();
  if (r) { await writeKey(r, dataKey(slug), data); return; }
  await oneAtATime(file(slug, "data"), () => writeFileJSON(file(slug, "data"), data));
}

// A change to a team's document, made over it as stored (update(), above):
// change(doc) gives { write: the document to store, ...what the route needs },
// or no write to store nothing. doc is null for a team with no document yet.
export async function updateData(slug = "default", change) {
  return update({
    key: dataKey(slug),
    filePath: file(slug, "data"),
    readLocal: () => readLocalData(slug),
    beforeRedis: async () => migrateLegacy(await redis(), slug)
  }, change);
}

// Wipe one team's document and sync meta (the admin's "remove and wipe" —
// used to clear a team that was seeded with the wrong data). Never touches
// the legacy keys or any other team.
// A removed team takes its document, its meta and the questions asked on
// its Ask tab with it.
export async function deleteData(slug) {
  if (!slug) return;
  const r = await redis();
  // The version moves on with it, so a change read before is not written
  // back afterwards, bringing the document back.
  if (r) { await r.eval(WIPE, [dataKey(slug), metaKey(slug), askLogKey(slug), verKey(dataKey(slug))], [newVersion()]); return; }
  await oneAtATime(file(slug, "data"), async () => {
    for (const kind of ["data", "meta", "asklog"]) {
      try { await fs.unlink(file(slug, kind)); } catch (e) { if (e?.code !== "ENOENT") throw e; }
    }
  });
}
const WIPE = "redis.call('DEL', KEYS[1], KEYS[2], KEYS[3]) redis.call('SET', KEYS[4], ARGV[1]) return 1";

// The questions asked on a team's Ask tab, newest first (lib/askLog.js). A
// Redis list, each question pushed on its own and the list cut back to `max`
// as it goes, so two asked at the same moment are both kept; locally, a
// JSON file. Reads give back what was kept; lib/askLog.js checks it.
const askLogKey = (slug) => `team:${slug}:asklog`;
export async function addAskLog(slug, entry, max = 500) {
  const r = await redis();
  if (r) {
    await r.lpush(askLogKey(slug), JSON.stringify(entry));
    await r.ltrim(askLogKey(slug), 0, max - 1);
    return;
  }
  const p = file(slug, "asklog");
  const list = await readFileJSON(p);
  await writeFileJSON(p, [entry, ...(Array.isArray(list) ? list : [])].slice(0, max));
}
export async function getAskLog(slug, limit = 500) {
  const r = await redis();
  if (r) {
    const raw = (await r.lrange(askLogKey(slug), 0, limit - 1)) || [];
    return raw.map((x) => {
      if (typeof x !== "string") return x;
      try { return JSON.parse(x); } catch { return null; }
    }).filter(Boolean);
  }
  const list = await readFileJSON(file(slug, "asklog"));
  return (Array.isArray(list) ? list : []).slice(0, limit);
}

// Teams created through the /admin wizard (same shape as TEAMS env entries).
// Env-defined teams keep working; these are merged in by lib/teams.js.
const STORED_TEAMS_KEY = "club:teams";
const storedTeamsFile = () => path.join(process.cwd(), ".data", "club.teams.json");

export async function getStoredTeams() {
  const r = await redis();
  if (r) return (await r.get(STORED_TEAMS_KEY)) || [];
  return (await readFileJSON(storedTeamsFile())) || [];
}

export async function setStoredTeams(v) {
  const r = await redis();
  if (r) { await writeKey(r, STORED_TEAMS_KEY, v); return; }
  await oneAtATime(storedTeamsFile(), () => writeFileJSON(storedTeamsFile(), v));
}

// A change to the stored teams, made over the list as stored (update(),
// above): change(list) gives { write: the list to store, ... }. list is []
// when there are none yet.
export async function updateStoredTeams(change) {
  return update({
    key: STORED_TEAMS_KEY,
    filePath: storedTeamsFile(),
    readLocal: async () => (await readFileJSON(storedTeamsFile())) || []
  }, (list) => change(list || []));
}

// Club-level access control (role overrides + managed club admins), one
// document for the whole club — edited by the super admin at /admin.
// Shape: { clubAdmins: ["email"], overrides: { "email": { "slug": "coach"|"parent"|"viewer"|"blocked" } } }
const CLUB_ACCESS_KEY = "club:access";
const clubAccessFile = () => path.join(process.cwd(), ".data", "club.access.json");

export async function getClubAccess() {
  const r = await redis();
  if (r) return (await r.get(CLUB_ACCESS_KEY)) || {};
  return (await readFileJSON(clubAccessFile())) || {};
}

export async function setClubAccess(v) {
  const r = await redis();
  if (r) { await r.set(CLUB_ACCESS_KEY, v); return; }
  await writeFileJSON(clubAccessFile(), v);
}

// The club logo library's own entries (lib/clubLogos.js): where Squadi and
// Dribl show the logos of opposition clubs the built-in registry has no
// artwork for. One document for the whole club, since every team shares the
// same opposition. References only: no image is ever copied into it.
const CLUB_LOGOS_KEY = "club:logos";
const clubLogosFile = () => path.join(process.cwd(), ".data", "club.logos.json");

export async function getClubLogos() {
  const r = await redis();
  if (r) return (await r.get(CLUB_LOGOS_KEY)) || {};
  return (await readFileJSON(clubLogosFile())) || {};
}

export async function setClubLogos(v) {
  const r = await redis();
  if (r) { await r.set(CLUB_LOGOS_KEY, v); return; }
  await writeFileJSON(clubLogosFile(), v);
}

// The session plan library (lib/sessionPlan.js): the club's weekly plans, one
// library for the whole site, as the logo library is. Three kinds of key:
//   club:plans                 the list, one row a plan
//   club:plan:{id}             one plan
//   club:plan:{id}:page:{n}    one page of the plan as sent, as a picture:
//                              { type, w, h, data } with data in base64
// Each page is its own key, so no single write is large.
const CLUB_PLANS_KEY = "club:plans";
const planKey = (id) => `club:plan:${id}`;
const planPageKey = (id, n) => `club:plan:${id}:page:${n}`;
const clubPlansFile = () => path.join(process.cwd(), ".data", "club.plans.json");
const planFile = (id) => path.join(process.cwd(), ".data", `club.plan.${id}.json`);
const planPageFile = (id, n) => path.join(process.cwd(), ".data", `club.plan.${id}.page.${n}.json`);
async function removeFile(p) { try { await fs.unlink(p); } catch {} }

export async function getPlanIndex() {
  const r = await redis();
  const v = r ? await r.get(CLUB_PLANS_KEY) : await readFileJSON(clubPlansFile());
  return Array.isArray(v) ? v : [];
}
export async function setPlanIndex(v) {
  const r = await redis();
  if (r) { await r.set(CLUB_PLANS_KEY, v); return; }
  await writeFileJSON(clubPlansFile(), v);
}
export async function getPlanDoc(id) {
  const r = await redis();
  return (r ? await r.get(planKey(id)) : await readFileJSON(planFile(id))) || null;
}
export async function setPlanDoc(id, v) {
  const r = await redis();
  if (r) { await r.set(planKey(id), v); return; }
  await writeFileJSON(planFile(id), v);
}
export async function getPlanPage(id, n) {
  const r = await redis();
  return (r ? await r.get(planPageKey(id, n)) : await readFileJSON(planPageFile(id, n))) || null;
}
export async function setPlanPage(id, n, v) {
  const r = await redis();
  if (r) { await r.set(planPageKey(id, n), v); return; }
  await writeFileJSON(planPageFile(id, n), v);
}
// A plan and its pages (1 to `pages`). The list is the caller's to change.
export async function deletePlanDoc(id, pages) {
  const ns = Array.from({ length: Math.max(0, pages | 0) }, (_, i) => i + 1);
  const r = await redis();
  if (r) { await r.del(planKey(id), ...ns.map((n) => planPageKey(id, n))); return; }
  await Promise.all([removeFile(planFile(id)), ...ns.map((n) => removeFile(planPageFile(id, n)))]);
}

// Session plans received by email (lib/planInbox.js), waiting for a club
// admin to look over and add:
//   club:plan-inbox            the list, newest first, one row an item
//   club:plan-inbox:{id}       one item: the plan as read, its pages' words,
//                              what is asked and what has been answered
//   club:plan-inbox:{id}:pdf   the PDF as it arrived ({ name, data } with data
//                              in base64), kept while the item is open and
//                              for 30 days at most
//   club:plan-inbox:sub        the mailbox subscription that tells the site
//                              when mail arrives: { id, expires }
const INBOX_KEY = "club:plan-inbox";
const inboxKey = (id) => `club:plan-inbox:${id}`;
const inboxPdfKey = (id) => `club:plan-inbox:${id}:pdf`;
const INBOX_SUB_KEY = "club:plan-inbox:sub";
const inboxFile = (name) => path.join(process.cwd(), ".data", `club.plan-inbox${name ? "." + name : ""}.json`);
export const INBOX_PDF_DAYS = 30;

export async function getPlanInbox() {
  const r = await redis();
  const v = r ? await r.get(INBOX_KEY) : await readFileJSON(inboxFile(""));
  return Array.isArray(v) ? v : [];
}
export async function setPlanInbox(v) {
  const r = await redis();
  if (r) { await r.set(INBOX_KEY, v); return; }
  await writeFileJSON(inboxFile(""), v);
}
export async function getInboxItem(id) {
  const r = await redis();
  return (r ? await r.get(inboxKey(id)) : await readFileJSON(inboxFile(id))) || null;
}
export async function setInboxItem(id, v) {
  const r = await redis();
  if (r) { await r.set(inboxKey(id), v); return; }
  await writeFileJSON(inboxFile(id), v);
}
export async function getInboxPdf(id) {
  const r = await redis();
  return (r ? await r.get(inboxPdfKey(id)) : await readFileJSON(inboxFile(id + ".pdf"))) || null;
}
export async function setInboxPdf(id, v) {
  const r = await redis();
  if (r) { await r.set(inboxPdfKey(id), v, { ex: INBOX_PDF_DAYS * 24 * 3600 }); return; }
  await writeFileJSON(inboxFile(id + ".pdf"), v);
}
export async function deleteInboxPdf(id) {
  const r = await redis();
  if (r) { await r.del(inboxPdfKey(id)); return; }
  await removeFile(inboxFile(id + ".pdf"));
}
export async function deleteInboxItem(id) {
  const r = await redis();
  if (r) { await r.del(inboxKey(id), inboxPdfKey(id)); return; }
  await Promise.all([removeFile(inboxFile(id)), removeFile(inboxFile(id + ".pdf"))]);
}
export async function getInboxSub() {
  const r = await redis();
  return (r ? await r.get(INBOX_SUB_KEY) : await readFileJSON(inboxFile("sub"))) || null;
}
export async function setInboxSub(v) {
  const r = await redis();
  if (r) { await r.set(INBOX_SUB_KEY, v); return; }
  await writeFileJSON(inboxFile("sub"), v);
}

// A short lock per team and job, so two syncs (the cron, a visit, a coach's
// browser posting a Dribl draw) never read and write the team's document at
// the same moment. Taken with Redis's set-if-absent and an expiry, so a lock
// left by a crash frees itself; with local files, by creating a lock file only
// if there is none, or the one there is older than the expiry.
const lockKey = (slug, name) => `team:${slug}:lock:${name}`;
export async function takeLock(slug, name, seconds = 60) {
  const r = await redis();
  if (r) return (await r.set(lockKey(slug, name), Date.now(), { nx: true, ex: seconds })) === "OK";
  const p = file(slug, `lock-${name}`);
  await fs.mkdir(path.dirname(p), { recursive: true });
  try {
    const st = await fs.stat(p);
    if (Date.now() - st.mtimeMs < seconds * 1000) return false;
    await fs.unlink(p);
  } catch {}
  try { await (await fs.open(p, "wx")).close(); return true; } catch { return false; }
}
export async function dropLock(slug, name) {
  const r = await redis();
  if (r) { await r.del(lockKey(slug, name)); return; }
  await fs.unlink(file(slug, `lock-${name}`)).catch(() => {});
}

export async function getMeta(slug = "default") {
  const r = await redis();
  if (r) return (await r.get(metaKey(slug))) || (inheritsLegacy(slug) ? await r.get(LEGACY_META_KEY) : null) || {};
  return (await readFileJSON(file(slug, "meta"))) || {};
}

export async function setMeta(slug = "default", meta) {
  const r = await redis();
  if (r) { await r.set(metaKey(slug), meta); return; }
  await writeFileJSON(file(slug, "meta"), meta);
}

// Register interest on FootballMGR's public site (lib/registerInterest.js,
// /api/register-interest): each entry pushed on its own, newest first, the
// list cut back to `max` as it goes, as the Ask questions are. One list for
// the whole site; locally, a JSON file.
const INTEREST_KEY = "site:interest";
const interestFile = () => path.join(process.cwd(), ".data", "site.interest.json");
export async function addInterest(entry, max = 5000) {
  const r = await redis();
  if (r) {
    await r.lpush(INTEREST_KEY, JSON.stringify(entry));
    await r.ltrim(INTEREST_KEY, 0, max - 1);
    return;
  }
  const list = await readFileJSON(interestFile());
  await writeFileJSON(interestFile(), [entry, ...(Array.isArray(list) ? list : [])].slice(0, max));
}
export async function getInterest(limit = 5000) {
  const r = await redis();
  if (r) {
    const raw = (await r.lrange(INTEREST_KEY, 0, limit - 1)) || [];
    return raw.map((x) => {
      if (typeof x !== "string") return x;
      try { return JSON.parse(x); } catch { return null; }
    }).filter(Boolean);
  }
  const list = await readFileJSON(interestFile());
  return (Array.isArray(list) ? list : []).slice(0, limit);
}

// Counts something that happens (a form sent from one address, an email sent
// today) and says how many times it has within `seconds` of the first, which
// starts the count; after that the count starts again. With Redis the key is
// made with its expiry first, then counted, so a crash between the two can't
// leave a count that never ends. The key's time can also run out between the
// two, and then counting makes it again with no expiry: so a count that
// starts at 1 is given its expiry once more. Locally, held in memory (npm run
// dev).
const _hits = new Map();
export async function countHit(key, seconds) {
  const r = await redis();
  if (r) {
    await r.set(`count:${key}`, 0, { nx: true, ex: seconds });
    const n = Number(await r.incr(`count:${key}`));
    if (n === 1) await r.expire(`count:${key}`, seconds);
    return n;
  }
  const now = Date.now();
  const cur = _hits.get(key);
  const next = cur && cur.until > now ? { n: cur.n + 1, until: cur.until } : { n: 1, until: now + seconds * 1000 };
  _hits.set(key, next);
  return next.n;
}

// How many times so far, without counting this as one (0 when the count has
// ended or never started).
export async function peekCount(key) {
  const r = await redis();
  if (r) return Number(await r.get(`count:${key}`)) || 0;
  const cur = _hits.get(key);
  return cur && cur.until > Date.now() ? cur.n : 0;
}

// The AI assistants' sign-ins (lib/mcp/grants.js, lib/mcp/oauth.js): the apps
// that registered themselves, the one-time codes a sign-in hands back, each
// grant (who a connection acts for), and the access, refresh and personal
// tokens that point at a grant. `kind` names which (client, code, grant,
// owner, at, rt, pat, cimd, nonce; and signin, a sign-in code sent to a mobile,
// lib/mobileSignIn.js); only a token's SHA-256 is ever an id, so a
// copy of the database holds nothing anyone can sign in with. (The few
// answers kept to be given again, a refresh's or the consent page's, are
// sealed with a key only the holder of the token can make: lib/mcp/grants.js
// sealFor.)
// With `seconds`, a record goes by itself when its time is up: Redis forgets
// the key, and the record also carries its own `exp`, which every read checks,
// so the local files (.data/mcp.<kind>.json, npm run dev) behave the same and
// drop what has run out the next time they are written.
const mcpKey = (kind, id) => `mcp:${kind}:${id}`;
const mcpFile = (kind) => path.join(process.cwd(), ".data", `mcp.${kind}.json`);
const live = (v) => (v && typeof v === "object" && !(v.exp && v.exp <= Date.now()) ? v : null);
async function readMcpMap(kind) {
  const m = await readFileJSON(mcpFile(kind));
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}
async function writeMcpMap(kind, m) {
  for (const k of Object.keys(m)) if (!live(m[k])) delete m[k];
  await writeFileJSON(mcpFile(kind), m);
}

// `onlyIfExists` writes only over a record that is still there (Redis SET XX),
// so saving a change to a grant can never bring back one that was ended a
// moment before. `onlyIfAbsent` writes only if there is none (SET NX), so of
// two requests racing to claim the same thing, one wins. Either way the
// answer is null when nothing was written.
//
// The Redis client sends a request again when its answer is lost, and a SET NX
// sent again finds the key the first one made (as takeTurn's does). So a claim
// that isn't given is looked at: it's still this caller's if the record there
// is the one it wrote, told apart from a rival's by a number only it was given.
export async function mcpPut(kind, id, record, seconds, { onlyIfExists = false, onlyIfAbsent = false } = {}) {
  const r = await redis();
  const claim = r && onlyIfAbsent ? { claim: newTurn() } : {};
  const v = seconds ? { ...record, ...claim, exp: Date.now() + seconds * 1000 } : { ...record, ...claim };
  if (r) {
    const opts = { ...(seconds ? { ex: Math.max(1, Math.ceil(seconds)) } : {}), ...(onlyIfExists ? { xx: true } : onlyIfAbsent ? { nx: true } : {}) };
    const ok = Object.keys(opts).length ? await r.set(mcpKey(kind, id), v, opts) : await r.set(mcpKey(kind, id), v);
    if (ok === "OK" || !(onlyIfExists || onlyIfAbsent)) return v;
    if (onlyIfAbsent && (await r.get(mcpKey(kind, id)))?.claim === v.claim) return v;
    return null;
  }
  const m = await readMcpMap(kind);
  if (onlyIfExists && !live(m[id])) return null;
  if (onlyIfAbsent && live(m[id])) return null;
  m[id] = v;
  await writeMcpMap(kind, m);
  return v;
}

export async function mcpGet(kind, id) {
  if (!id) return null;
  const r = await redis();
  if (r) return live(await r.get(mcpKey(kind, id)));
  return live((await readMcpMap(kind))[id]);
}

// Read and delete in one step (Redis GETDEL), so a one-time code, or a refresh
// token being swapped for a new one, works once even if two requests bring it
// at the same moment.
export async function mcpTake(kind, id) {
  if (!id) return null;
  const r = await redis();
  if (r) return live(await r.getdel(mcpKey(kind, id)));
  const m = await readMcpMap(kind);
  const v = m[id];
  if (v === undefined) return null;
  delete m[id];
  await writeMcpMap(kind, m);
  return live(v);
}

export async function mcpDrop(kind, id) {
  if (!id) return;
  const r = await redis();
  if (r) { await r.del(mcpKey(kind, id)); return; }
  const m = await readMcpMap(kind);
  if (!(id in m)) return;
  delete m[id];
  await writeMcpMap(kind, m);
}

// A named set of ids (Redis SADD/SREM/SMEMBERS, so two sign-ins at the same
// moment can't drop each other's): which grants belong to a person or a team.
// Locally, one file of arrays.
const mcpIdxKey = (name) => `mcp:idx:${name}`;
export async function mcpIndexAdd(name, member) {
  const r = await redis();
  if (r) { await r.sadd(mcpIdxKey(name), member); return; }
  const m = await readMcpIdx();
  m[name] = [...new Set([...(m[name] || []), member])];
  await writeFileJSON(mcpFile("idx"), m);
}
export async function mcpIndexRemove(name, member) {
  const r = await redis();
  if (r) { await r.srem(mcpIdxKey(name), member); return; }
  const m = await readMcpIdx();
  if (!m[name]) return;
  m[name] = m[name].filter((x) => x !== member);
  if (!m[name].length) delete m[name];
  await writeFileJSON(mcpFile("idx"), m);
}
export async function mcpIndexList(name) {
  const r = await redis();
  if (r) return ((await r.smembers(mcpIdxKey(name))) || []).map(String);
  return (await readMcpIdx())[name] || [];
}
async function readMcpIdx() {
  const m = await readFileJSON(mcpFile("idx"));
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}

// What AI assistants did (lib/mcp/audit.js): connections made and ended,
// changes made, and anything refused for safety; newest first, cut back to
// `max` as it goes. One list for the site, not one per team, so it outlives
// a team being removed. Locally, .data/site.mcplog.json.
const MCP_LOG_KEY = "site:mcplog";
const mcpLogFile = () => path.join(process.cwd(), ".data", "site.mcplog.json");
export async function addMcpLog(entry, max = 5000) {
  const r = await redis();
  if (r) {
    await r.lpush(MCP_LOG_KEY, JSON.stringify(entry));
    await r.ltrim(MCP_LOG_KEY, 0, max - 1);
    return;
  }
  const list = await readFileJSON(mcpLogFile());
  await writeFileJSON(mcpLogFile(), [entry, ...(Array.isArray(list) ? list : [])].slice(0, max));
}
export async function getMcpLog(limit = 5000) {
  const r = await redis();
  if (r) {
    const raw = (await r.lrange(MCP_LOG_KEY, 0, limit - 1)) || [];
    return raw.map((x) => {
      if (typeof x !== "string") return x;
      try { return JSON.parse(x); } catch { return null; }
    }).filter(Boolean);
  }
  const list = await readFileJSON(mcpLogFile());
  return (Array.isArray(list) ? list : []).slice(0, limit);
}

// A turn at something that may happen once in `seconds` (the confirmation to
// an address, once a day). takeTurn answers the turn, a number no other
// caller is given, or null while a turn taken before is still running. With
// Redis it's taken with set-if-absent and its expiry in one step, so two
// callers can never both get it, and every turn ends. Locally, held in memory
// (npm run dev).
//
// The key is the one the confirmations were counted under before there were
// turns (countHit's count:), so a turn the code before this one took is still
// running for this one, and the other way round: that code counts on from the
// turn's number, which never comes to 1.
//
// The Redis client sends a request again when its answer is lost, and the
// set-if-absent sent again finds the key the first one made. So a turn that
// isn't given is looked at: it's still this caller's if it holds their number.
const _turns = new Map();
// A whole number, so the code before this one can count on from it, and under
// 2^53, so it comes back from Redis exactly.
const newTurn = () => randomInt(2 ** 47, 2 ** 48);
export async function takeTurn(key, seconds) {
  const turn = newTurn();
  const r = await redis();
  if (r) {
    if ((await r.set(`count:${key}`, turn, { nx: true, ex: seconds })) === "OK") return turn;
    return String(await r.get(`count:${key}`)) === String(turn) ? turn : null;
  }
  const now = Date.now();
  if ((_turns.get(key)?.until || 0) > now) return null;
  _turns.set(key, { turn, until: now + seconds * 1000 });
  return turn;
}

// Gives back a turn that was taken and then not used (a confirmation that
// wasn't sent), so the next takeTurn gets it, and its `seconds` start from
// then. Only while the key still holds that turn: once it has ended, or been
// given back already (a give-back sent again after its answer was lost), the
// key may hold someone else's turn, and that one stays.
const GIVE_BACK = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";
export async function giveBackTurn(key, turn) {
  const r = await redis();
  if (r) { await r.eval(GIVE_BACK, [`count:${key}`], [String(turn)]); return; }
  if (_turns.get(key)?.turn === turn) _turns.delete(key);
}
