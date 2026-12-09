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
// again), a personal token's on its date. A code used a second time is taken
// for stolen and ends its grant at once; so does a refresh token used again
// once its ten minutes of grace are over (takeRefresh). And the super admin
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

// An answer kept for whoever holds `secret` (a token the store knows only by
// its SHA-256), to be given again if they ask again: sealed with AES-256-GCM
// under a key made from the secret itself (HKDF-SHA256), so a copy of the
// database can't read it, and only someone holding the secret can.
// `purpose` keeps the keys for different uses apart.
const sealKey = (secret, purpose) => Buffer.from(crypto.hkdfSync("sha256", String(secret), "fmgr-seal", String(purpose), 32));
export function sealFor(secret, purpose, value) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", sealKey(secret, purpose), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return { iv: iv.toString("base64url"), ct: ct.toString("base64url"), tag: c.getAuthTag().toString("base64url") };
}
// The value back, or null if it isn't sealed for this secret (or was changed).
export function openWith(secret, purpose, sealed) {
  if (!sealed || typeof sealed.ct !== "string") return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", sealKey(secret, purpose), Buffer.from(sealed.iv, "base64url"));
    d.setAuthTag(Buffer.from(sealed.tag, "base64url"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(sealed.ct, "base64url")), d.final()]).toString("utf8"));
  } catch { return null; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  if (!email) return null;
  // A session made with a mobile and a WhatsApp code carries the mobile, so
  // a connection made from it ends when the session would (identityStillValid).
  return { mode: "account", email: String(email).trim().toLowerCase(), ...(session.viaMobile ? { mobile: String(session.viaMobile) } : {}) };
}

export function sameIdentity(a, b) {
  return !!(a && b && a.mode === "account" && b.mode === "account" && String(a.email).toLowerCase() === String(b.email).toLowerCase());
}

// Is this identity still good on this site, now? Only while account sign-in is on.
export async function identityStillValid(identity) {
  if (!(identity?.mode === "account" && !!identity.email && AUTH_ON())) return false;
  if (!identity.mobile) return true;
  return (await import("@/lib/mobileSignIn")).mobileStillBacks(identity.mobile, identity.email);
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
  const who = { mode: "account", email: String(identity.email).trim().toLowerCase(), ...(identity.mobile ? { mobile: String(identity.mobile) } : {}) };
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

// A change to a grant that already exists. Written only if the grant is still
// there (lib/store.js onlyIfExists): if the person ended it between this
// call reading it and writing it back, the write would otherwise bring it
// back, working again but gone from their list on /connect, where they could
// no longer end it. Null when the grant has gone.
async function saveGrant(grant) {
  const { exp, ...rest } = grant;
  return mcpPut("grant", grant.id, rest, secondsLeft(grant), { onlyIfExists: true });
}

// Remember a team and role for later calls (the set_default_team tool).
export async function setGrantPrefs(id, prefs) {
  const grant = await getGrant(id);
  if (!grant) return null;
  grant.prefs = { team: prefs?.team || null, as: prefs?.as || null };
  return (await saveGrant(grant)) ? grant : null;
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

// A one-time thing presented again after it was used ({ grantId, usedAt },
// as its first use noted it): taken for stolen, and the grant its first use
// made is ended.
//  - A refresh token gets grace: for ten minutes the first try's answer is
//    given again (takeRefresh), and for a minute past that a late retry is
//    only refused, so an app that lost an answer on the way never loses the
//    person's connection for it.
//  - A code gets none (RFC 6749 §4.1.2, OAuth 2.1: a code used twice should
//    end what it made). Codes last five minutes, and the only time a real
//    app sends one twice is a retry after the first answer was lost; that
//    app never got the first answer's tokens, so the connection it made is
//    no use to it (it has to sign in again either way), while a copy of the
//    code being raced in by someone else is exactly the case to stop.
async function reused(kind, used) {
  if (!used?.grantId) return false;
  if (kind === "rtused" && Date.now() - Number(used.usedAt || 0) < REUSE_GRACE_MS) return true;
  await revokeGrant(used.grantId, { why: kind === "rtused" ? "refresh token used twice: connection ended" : "code used twice: connection ended" });
  return true;
}

// A refresh token, once: the record is read and deleted in one step, so the
// same token can't be swapped twice; its hash is kept to spot a second try.
// Within ten minutes of its use, a second try gets the first try's answer
// back ({ clientId, answer }: rememberRefreshAnswer), so two calls racing,
// or an answer lost on the way (an app giving up on a site still waking
// up, then trying again), don't cost the person their connection.
//
// Two calls racing: an assistant that runs tools side by side can find its
// access token out of date on several at once and send the same refresh
// token on each. The first takes it; the second, arriving while the first is
// still making its answer, waits for that answer (up to 3 seconds), rather
// than being told "sign in again". It waits only when the token was used in
// the last half minute, or `justSeen` (the token endpoint saw its record a
// moment ago, peekRefresh, so another call has only just taken it), so a
// made-up or long-dead token is answered at once.
const REFRESH_GRACE_SECONDS = 600;
const RACE_MS = 30 * 1000;
const RACE_TRIES = 20;
const RACE_STEP_MS = 150;
export async function takeRefresh(token, { justSeen = false } = {}) {
  if (typeof token !== "string" || !token.startsWith("fmgr_rt_")) return null;
  const hash = sha256(token);
  const rec = await mcpTake("rt", hash);
  if (rec) {
    await mcpPut("rtused", hash, { grantId: rec.grantId, usedAt: Date.now() }, REFRESH_SECONDS);
    return rec;
  }
  let again = await rememberedAnswer(token, hash);
  if (!again) {
    const used = await mcpGet("rtused", hash);
    if (justSeen || (used?.grantId && Date.now() - Number(used.usedAt || 0) < RACE_MS)) {
      for (let i = 0; i < RACE_TRIES && !again; i++) {
        await sleep(RACE_STEP_MS);
        again = await rememberedAnswer(token, hash);
      }
    }
    if (!again) { await reused("rtused", used); return null; }
  }
  // The first try was refused (refreshNotAnswered): so is this one, but it
  // isn't taken for stolen.
  return again.failed ? null : again;
}
// The answer a refresh gave, kept ten minutes for a second try with the same
// (old) refresh token. It holds the new tokens, so it is sealed with that old
// token (sealFor): a copy of the database can't read it, only the app that
// still holds the old token can.
export const rememberRefreshAnswer = (token, { clientId, answer }) =>
  mcpPut("rtgrace", sha256(token), { clientId, sealed: sealFor(token, "rtgrace", answer) }, REFRESH_GRACE_SECONDS);
// A refresh that took its token but then couldn't answer (the connection had
// been ended, say): a second try racing it is refused at once, not kept
// waiting for an answer that will never come.
export const refreshNotAnswered = (token, { clientId } = {}) =>
  mcpPut("rtgrace", sha256(token), { clientId: clientId || null, failed: true }, REFRESH_GRACE_SECONDS);
async function rememberedAnswer(token, hash) {
  const kept = await mcpGet("rtgrace", hash);
  if (!kept) return null;
  if (kept.failed) return { clientId: kept.clientId, failed: true };
  const answer = openWith(token, "rtgrace", kept.sealed);
  return answer ? { clientId: kept.clientId, answer } : null;
}
// The record a refresh token points at, without using it up: so the token
// endpoint can turn a request away (another app's token, too many refreshes)
// and leave the token working for when the app tries again.
export async function peekRefresh(token) {
  if (typeof token !== "string" || !token.startsWith("fmgr_rt_")) return null;
  return mcpGet("rt", sha256(token));
}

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
  if (!rec) { await reused("codeused", await mcpGet("codeused", hash)); return null; }
  return { ...rec, hash };
}
// Once a code has made a grant, a second try with it ends that grant (reused).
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
  // Written only over a grant that is still there (saveGrant): if the person
  // has just ended it, this call is refused too, and it stays ended. (A
  // store that fails to write doesn't refuse the call.)
  if (!grant.lastUsedAt || Date.now() - Date.parse(grant.lastUsedAt) > TOUCH_EVERY_MS) {
    grant.lastUsedAt = new Date().toISOString();
    const kept = await saveGrant(grant).catch(() => true);
    if (!kept) return null;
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
