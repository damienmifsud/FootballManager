// Signing in with a mobile number and a code sent to it on WhatsApp.
//
// Who someone is, everywhere on the site, is their email (lib/directory.js).
// A mobile signs in AS the email beside it on the same row of a record: a
// parent or guardian's row on a player, or a row on a team's staff list.
//
// Coaches write those rows, so a row alone must not be able to hand a mobile
// more than a coach could already give it. A coach can give an email a place
// on their own team; they can't give it another team, or the club. So a
// mobile may sign in only when EVERYTHING its email can reach is on a row
// that names this same mobile:
//   - the mobile is beside exactly one email, club-wide;
//   - that email is no super admin or club admin, and has no role given to
//     it at /admin (those people sign in with their email);
//   - each place the email holds is backed by the mobile: a coach's by a
//     staff row on that team with both, a parent's by a guardian row on that
//     player with both.
// Otherwise a coach who put their own mobile beside a super admin's email
// would become the super admin. Anyone this leaves out signs in with their
// email, as before.
//
// It is checked again whenever the session is read (auth.js), so taking a
// mobile off a record ends its sign-ins, and an email that later gains more
// than its mobile backs stops being reachable by mobile.
import crypto from "node:crypto";
import { getTeams } from "@/lib/teams";
import { getData, getClubAccess, mcpPut, mcpGet, mcpTake, mcpDrop, countHit } from "@/lib/store";
import { isAdminEmail, isClubAdminEmail, membershipsForEmail } from "@/lib/directory";
import { normaliseMobile } from "@/lib/mobile";

const norm = (e) => String(e || "").trim().toLowerCase();

// Every row in one team's document that pairs a mobile with an email:
// [{ mobile, email, kind: "staff" | "guardian", playerId? }].
export function mobileRows(data) {
  const rows = [];
  const add = (mobile, email, rest) => {
    const m = normaliseMobile(mobile);
    const e = norm(email);
    if (m && e.includes("@")) rows.push({ mobile: m, email: e, ...rest });
  };
  const staff = Array.isArray(data?.team?.staff) ? data.team.staff : [];
  for (const s of staff) if (s && typeof s === "object") add(s.mobile, s.email, { kind: "staff" });
  const players = Array.isArray(data?.players) ? data.players : [];
  for (const p of players) {
    if (!p || typeof p !== "object") continue;
    if (Array.isArray(p.guardians)) {
      for (const g of p.guardians) if (g && typeof g === "object") add(g.mobile, g.email, { kind: "guardian", playerId: p.id });
    } else {
      // An older record: one parent, their number beside the first email.
      add(p.parentContact, (Array.isArray(p.parentEmails) ? p.parentEmails : [])[0], { kind: "guardian", playerId: p.id });
    }
  }
  return rows;
}

// Whether this mobile can sign in, and as whom: { email } or { email: null,
// why }, the reason in words for the super admin (GET /api/sign-in-code), who
// is asked "why did no code come?". The reasons name emails, teams and
// players, so they go to nobody else.
export async function mobileAnswer(raw) {
  const mobile = normaliseMobile(raw);
  if (!mobile) return { email: null, why: "That isn't a mobile number." };
  const teams = await getTeams();
  const rows = [];
  for (const team of teams) {
    const data = await getData(team.slug);
    for (const row of mobileRows(data)) if (row.mobile === mobile) rows.push({ ...row, teamSlug: team.slug });
  }
  const emails = [...new Set(rows.map((r) => r.email))];
  if (!emails.length) return { email: null, why: "This mobile isn't beside an email on any record: not on a parent or guardian's row, nor on a staff list." };
  if (emails.length > 1) return { email: null, why: `This mobile is beside more than one email (${emails.join(", ")}). It must be beside one.` };
  const email = emails[0];
  const no = (why) => ({ email: null, why: `This mobile is beside ${email}, ${why} Sign in with the email.` });
  if (isAdminEmail(email)) return no("a super admin, and a super admin can't sign in with a mobile.");
  if (await isClubAdminEmail(email)) return no("a club admin, and a club admin can't sign in with a mobile.");
  const access = (await getClubAccess()) || {};
  if (Object.keys((access.overrides || {})[email] || {}).length) return no("which has a role given at /admin, and that can't be reached with a mobile.");
  const { memberships } = await membershipsForEmail(email);
  if (!memberships.length) return no("which is on no team.");
  const backed = (m) =>
    m.role === "coach" ? rows.some((r) => r.kind === "staff" && r.teamSlug === m.teamSlug)
      : m.role === "parent" ? rows.some((r) => r.kind === "guardian" && r.teamSlug === m.teamSlug && r.playerId === m.playerId)
        : false;
  const bare = memberships.filter((m) => !backed(m));
  if (!bare.length) return { email };
  const place = (m) => m.role === "coach" ? `coach of ${m.teamName} (the mobile isn't on its staff list beside this email)`
    : m.role === "parent" ? `parent of ${m.playerName} in ${m.teamName} (the mobile isn't on that record beside this email)`
      : m.role === "player" ? `${m.playerName}'s own sign-in in ${m.teamName} (a player's own email can't be reached with a mobile)`
        : `${m.role} of ${m.teamName}`;
  return no(`which is also ${bare.map(place).join("; ")}. Everything the email reaches must name this mobile.`);
}

// The email this mobile signs in as, or null (see the rules above).
export async function emailForMobile(raw) {
  return (await mobileAnswer(raw)).email;
}

// Does this mobile still sign in as this email? Asked on every read of a
// session made with a mobile, so the answer is kept for half a minute.
const _still = new Map();
export const STILL_SECONDS = 30;
export async function mobileStillBacks(mobile, email, now = Date.now()) {
  const key = String(mobile) + "|" + norm(email);
  const kept = _still.get(key);
  if (kept && kept.until > now) return kept.ok;
  let ok = false;
  try { ok = (await emailForMobile(mobile)) === norm(email); } catch { ok = false; }
  if (_still.size > 5000) _still.clear();
  _still.set(key, { ok, until: now + STILL_SECONDS * 1000 });
  return ok;
}
export function forgetMobileChecks() { _still.clear(); }

// ---- The codes ----
// Six digits, good for ten minutes and for one sign-in, with five tries. Only
// a hash of the code is kept, under a hash of the number, both keyed with
// AUTH_SECRET.
export const CODE_SECONDS = 10 * 60;
export const CODE_TRIES = 5;
const mac = (s) => crypto.createHmac("sha256", String(process.env.AUTH_SECRET || "")).update(s).digest("hex");
export const mobileKey = (mobile) => mac("mobile|" + mobile).slice(0, 32);
const codeHash = (mobile, code) => mac("code|" + mobile + "|" + code);

export async function newCode(mobile) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  await mcpPut("signin", mobileKey(mobile), { hash: codeHash(mobile, code), n: crypto.randomBytes(8).toString("hex") }, CODE_SECONDS);
  return code;
}

// Is this the code sent to this mobile? Right once only. A wrong one counts
// against the code, and the fifth ends it.
export async function checkCode(mobile, code) {
  const id = mobileKey(mobile);
  const typed = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(typed)) return false;
  const kept = await mcpGet("signin", id);
  if (!kept) return false;
  const tries = await countHit(`signin:tries:${id}:${kept.n}`, CODE_SECONDS);
  if (tries > CODE_TRIES) { await mcpDrop("signin", id); return false; }
  const a = Buffer.from(kept.hash, "hex");
  const b = Buffer.from(codeHash(mobile, typed), "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  const taken = await mcpTake("signin", id);
  return !!taken && taken.hash === kept.hash;
}
