// Who an AI assistant acts for. A *grant* is one connection a person made: an
// app they approved on the consent page (app/oauth/authorize) or a personal
// token they made on /connect. It names an identity only, never a role:
//   { mode: "account", email }                  signed in with an email
// (AI assistants are offered only on a site with account sign-in: a team
// code says nothing about who is asking), so what the assistant may do is worked out again on every call, from the
// same live data the site uses (lib/mcp/session.js, the site's own routes).
// Take someone off the roster and their assistant loses the team with them.
//
// Tokens are random strings with a prefix that says what they are:
//   fmgr_at_…   access token, a day (each call still checks its grant, so
//               ending a connection stops it at once; a long life spares a
//               sleeping site the refresh its waking can be too slow for)
//   fmgr_rt_…   refresh token, 30 days, swapped for a new one on every use
//   fmgr_pat_…  personal token, until the date chosen when it was made
// Only a token's SHA-256 is stored, as the id of a record that points at its
// grant (lib/store.js mcpPut). Revoking a grant ends every token it has.
//
// Every grant ends: an app's after 90 days (then the person approves it
// again), a personal token's on its date. A refresh token or a code used a
// second time is taken for stolen, and ends its grant. And the super admin
// can end every connection at once (revokeAll), by moving the site's epoch on.
import crypto from "node:crypto";
import { mcpPut, mcpGet, mcpTake, mcpDrop, mcpIndexAdd, mcpIndexRemove, mcpIndexList } from "@/lib/store";
import { logEvent } from "@/lib/mcp/audit";

export const ACCESS_SECONDS = 24 * 3600;
export const REFRESH_SECONDS = 30 * 24 * 3600;
export const CODE_SECONDS = 300;
export const APP_GRANT_DAYS = 90;
export const TOKEN_DAYS = [30, 90, 365];
export const SCOPES = ["read", "write", "admin"];
const REUSE_GRACE_MS = 11 * 60 * 1000; // past the ten minutes a refresh answer is given again
const MAX_NAME = 60;
const TOUCH_EVERY_MS = 10 * 60 * 1000;
const DAY = 24 * 3600 * 1000;

export const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const newToken = (prefix) => prefix + crypto.randomBytes(32).toString("base64url");
export const newId = () => crypto.randomBytes(12).toString("base64url");
const AUTH_ON = () => !!process.env.AUTH_SECRET;

// Scopes as a list, in order, only the known ones, `read` always.
export function cleanScopes(scopes) {
  const asked = new Set(Array.isArray(scopes) ? scopes : String(scopes || "").split(/\s+/));
  return SCOPES.filter((s) => s === "read" || asked.has(s));
}

// Whose a grant is, for listing and revoking on /connect.
export function ownerKey(identity) {
  if (identity?.mode === "account" && identity.email) return "email:" + String(identity.email).trim().toLowerCase();
  return null;
}

// The identity a request to one of the site's own pages carries: the Auth.js
// session's email (the real one: a super admin's "view as" is never taken).
// `auth` comes from the caller so this stays testable.
export async function identityFrom({ auth }) {
  if (!AUTH_ON()) return null;
  const session = await auth();
  const email = session?.user?.email;
  return email ? { mode: "account", email: String(email).trim().toLowerCase() } : null;
}

export function sameIdentity(a, b) {
  return !!(a && b && a.mode === "account" && b.mode === "account" && String(a.email).toLowerCase() === String(b.email).toLowerCase());
}

// Is this identity still good on this site, now? Only while account sign-in is on.
export async function identityStillValid(identity) {
  return identity?.mode === "account" && !!identity.email && AUTH_ON();
}

const siteEpoch = async () => Number((await mcpGet("epoch", "site"))?.n) || 0;

// End every AI connection on the site at once (an incident, or the club
// changing its mind). Tokens already made stop working on their next use.
export async function revokeAll(by) {
  const n = (await siteEpoch()) + 1;
  await mcpPut("epoch", "site", { n, at: new Date().toISOString() });
  await logEvent({ event: "every connection ended", identity: by });
  return n;
}

const cleanName = (s, fallback) => String(s || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME) || fallback;
const secondsLeft = (grant) => Math.max(1, Math.ceil((Date.parse(grant.expiresAt) - Date.now()) / 1000));
export const grantLive = (grant, epoch) => !!grant && Date.parse(grant.expiresAt) > Date.now() && (grant.epoch || 0) === epoch;

// A new grant: "oauth" (an app approved on the consent page) or "personal".
export async function createGrant({ identity, kind, clientId = null, clientName = "", scopes, resource = null, days }) {
  const owner = ownerKey(identity);
  if (!owner) throw new Error("no identity");
  const who = { mode: "account", email: String(identity.email).trim().toLowerCase() };
  const personal = kind === "personal";
  const life = personal ? (TOKEN_DAYS.includes(Number(days)) ? Number(days) : 90) : APP_GRANT_DAYS;
  const grant = {
    id: newId(),
    kind: personal ? "personal" : "oauth",
    identity: who,
    owner,
    clientId,
    clientName: cleanName(clientName, personal ? "Personal token" : "AI assistant"),
    scopes: cleanScopes(scopes),
    resource,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + life * DAY).toISOString(),
    epoch: await siteEpoch(),
    lastUsedAt: null,
    prefs: {}
  };
  await mcpPut("grant", grant.id, grant, secondsLeft(grant));
  await mcpIndexAdd(owner, grant.id);
  await logEvent({ event: personal ? "personal token made" : "app connected", grant, detail: `can ${grant.scopes.join(", ")}` });
  return grant;
}

export async function getGrant(id) {
  const grant = await mcpGet("grant", id);
  return grantLive(grant, await siteEpoch()) ? grant : null;
}

async function saveGrant(grant) {
  const { exp, ...rest } = grant;
  return mcpPut("grant", grant.id, rest, secondsLeft(grant));
}

// Remember a team and role for later calls (the set_default_team tool).
export async function setGrantPrefs(id, prefs) {
  const grant = await getGrant(id);
  if (!grant) return null;
  grant.prefs = { team: prefs?.team || null, as: prefs?.as || null };
  await saveGrant(grant);
  return grant;
}

export async function revokeGrant(id, { why = "connection ended" } = {}) {
  const grant = await mcpGet("grant", id);
  if (!grant) return false;
  await mcpDrop("grant", id);
  if (grant.patHash) await mcpDrop("pat", grant.patHash);
  await mcpIndexRemove(grant.owner, id);
  await logEvent({ event: why, grant });
  return true;
}

// The live grants a person has, newest first.
// Ids whose grant has gone (revoked, run out, or ended by revokeAll) are
// tidied out of the list as it is read.
export async function listGrants(identity) {
  const owner = ownerKey(identity);
  if (!owner) return [];
  const ids = await mcpIndexList(owner);
  const epoch = await siteEpoch();
  const grants = await Promise.all(ids.map((id) => mcpGet("grant", id)));
  const live = grants.map((g) => (grantLive(g, epoch) ? g : null));
  await Promise.all(ids.map(async (id, i) => {
    if (live[i]) return;
    if (grants[i]) await mcpDrop("grant", id);
    await mcpIndexRemove(owner, id);
  }));
  return live.filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// Tokens -----------------------------------------------------------------------

// An access token and a refresh token for an app's grant. `scopes` may be
// narrower than the grant's (a refresh asking for less). The refresh token
// never outlives the grant.
export async function issueTokens(grant, { scopes, resource } = {}) {
  const granted = cleanScopes(scopes || grant.scopes).filter((s) => grant.scopes.includes(s));
  const access = newToken("fmgr_at_");
  const refresh = newToken("fmgr_rt_");
  const res = resource || grant.resource || null;
  await mcpPut("at", sha256(access), { grantId: grant.id, scopes: granted, resource: res }, Math.min(ACCESS_SECONDS, secondsLeft(grant)));
  await mcpPut("rt", sha256(refresh), { grantId: grant.id, clientId: grant.clientId, scopes: granted, resource: res }, Math.min(REFRESH_SECONDS, secondsLeft(grant)));
  return { access_token: access, token_type: "Bearer", expires_in: Math.min(ACCESS_SECONDS, secondsLeft(grant)), refresh_token: refresh, scope: granted.join(" ") };
}

// A one-time thing (a code, a refresh token) presented again after it was
// used: taken for stolen, unless it is the app itself retrying within a few
// minutes. Ends the grant the first use made.
async function reused(kind, hash) {
  const used = await mcpGet(kind, hash);
  if (!used?.grantId) return false;
  if (Date.now() - Number(used.usedAt || 0) < REUSE_GRACE_MS) return true;
  await revokeGrant(used.grantId, { why: kind === "rtused" ? "refresh token used twice: connection ended" : "code used twice: connection ended" });
  return true;
}

// A refresh token, once: the record is read and deleted in one step, so the
// same token can't be swapped twice; its hash is kept to spot a second try.
// Within ten minutes of its use, a second try gets the first try's answer
// back ({ clientId, answer }: rememberRefreshAnswer), so two calls racing,
// or an answer lost on the way (an app giving up on a site still waking
// up, then trying again), don't cost the person their connection.
const REFRESH_GRACE_SECONDS = 600;
export async function takeRefresh(token) {
  if (typeof token !== "string" || !token.startsWith("fmgr_rt_")) return null;
  const hash = sha256(token);
  const rec = await mcpTake("rt", hash);
  if (!rec) {
    const again = await mcpGet("rtgrace", hash);
    if (again?.answer) return again;
    await reused("rtused", hash);
    return null;
  }
  await mcpPut("rtused", hash, { grantId: rec.grantId, usedAt: Date.now() }, REFRESH_SECONDS);
  return rec;
}
export const rememberRefreshAnswer = (token, { clientId, answer }) =>
  mcpPut("rtgrace", sha256(token), { clientId, answer }, REFRESH_GRACE_SECONDS);

// One-time codes from the consent page (5 minutes, used once).
export async function putCode(record) {
  const code = newToken("fmgr_ac_");
  await mcpPut("code", sha256(code), record, CODE_SECONDS);
  return code;
}
export async function takeCode(code) {
  if (typeof code !== "string" || !code.startsWith("fmgr_ac_")) return null;
  const hash = sha256(code);
  const rec = await mcpTake("code", hash);
  if (!rec) { await reused("codeused", hash); return null; }
  return { ...rec, hash };
}
// Once a code has made a grant, a second try with it ends that grant.
export const codeMadeGrant = (hash, grantId) => mcpPut("codeused", hash, { grantId, usedAt: Date.now() }, 24 * 3600);

// A personal token for a new grant: shown to the person once, never again.
export async function createPersonalToken({ identity, name, scopes, days }) {
  const grant = await createGrant({ identity, kind: "personal", clientName: name, scopes, days });
  const token = newToken("fmgr_pat_");
  grant.patHash = sha256(token);
  await mcpPut("pat", grant.patHash, { grantId: grant.id }, secondsLeft(grant));
  await saveGrant(grant);
  return { token, grant };
}

// What a Bearer token on /api/mcp is good for: { grant, scopes, resource } or
// null. Checks, in order: the token's record (an access or personal token),
// its grant (live, not past its date, not ended by revokeAll), and that the
// grant's identity is still good on this site.
export async function verifyToken(token) {
  if (typeof token !== "string" || token.length > 200) return null;
  let rec = null;
  if (token.startsWith("fmgr_at_")) rec = await mcpGet("at", sha256(token));
  else if (token.startsWith("fmgr_pat_")) rec = await mcpGet("pat", sha256(token));
  if (!rec?.grantId) return null;
  const grant = await getGrant(rec.grantId);
  if (!grant || !(await identityStillValid(grant.identity))) return null;
  const scopes = cleanScopes(rec.scopes || grant.scopes).filter((s) => grant.scopes.includes(s));
  // When it was last used, for /connect, written at most every ten minutes.
  if (!grant.lastUsedAt || Date.now() - Date.parse(grant.lastUsedAt) > TOUCH_EVERY_MS) {
    grant.lastUsedAt = new Date().toISOString();
    await saveGrant(grant).catch(() => {});
  }
  return { grant, scopes, resource: rec.resource || null };
}

// Revoking a token (POST /oauth/revoke): an access token on its own; a
// refresh or personal token takes its whole grant with it.
// An app may only end its own: with `clientId`, a token made for another app
// is left alone (and the answer is the same, as RFC 7009 asks).
export async function revokeToken(token, { clientId = null } = {}) {
  if (typeof token !== "string") return;
  const kind = token.startsWith("fmgr_at_") ? "at" : token.startsWith("fmgr_rt_") ? "rt" : token.startsWith("fmgr_pat_") ? "pat" : null;
  if (!kind) return;
  const rec = await mcpGet(kind, sha256(token));
  if (!rec) return;
  if (clientId && kind !== "pat") {
    const grant = await mcpGet("grant", rec.grantId);
    if (grant?.clientId && grant.clientId !== clientId) return;
  }
  if (kind === "at") { await mcpDrop("at", sha256(token)); return; }
  if (kind === "rt") await mcpDrop("rt", sha256(token));
  if (rec.grantId) await revokeGrant(rec.grantId, { why: "app ended its connection" });
}
