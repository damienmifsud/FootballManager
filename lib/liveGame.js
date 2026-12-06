// Pure logic for the planner's live game tools (ported from GameDay v8): the
// match log (goals and coach's notes, stamped with the match clock), the live
// score it adds up to, and the alarm schedule around sub times. No React, no
// imports, so the route, the redaction and the UI all share one definition.
//
// Where it lives: fixture.plan.matchLog and fixture.plan.score, saved with
// the rest of the plan through /api/plan. The live score never touches the
// fixture's own result (fixture.us / fixture.them): a game with a result
// reads as finished everywhere. The result is written when the coach
// confirms it after full time (the match record, a later step).
//
// The score is always the count of goals in the log: one source of truth, so
// the two can't disagree. Parents never receive the log (lib/visibility.js);
// they get the score when the "Live score and clock" switch is on.

const round1 = (n) => Math.round(n * 10) / 10;

export const MAX_LOG = 200;   // entries kept per game
export const MAX_NOTE = 160;  // characters in a note
const MAX_MINUTES = 120;      // the longest game the format allows
const ID_RE = /^[a-z0-9_-]{1,24}$/i;

// A new entry id (client-side; the server only checks its shape).
export const newLogId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

// The match minute to stamp an entry with: clock seconds to minutes, one
// decimal, kept inside the game.
export function matchMinute(elapsedSec, gameLength) {
  const cap = Number.isFinite(gameLength) && gameLength > 0 ? gameLength : MAX_MINUTES;
  const m = Number.isFinite(elapsedSec) ? elapsedSec / 60 : 0;
  return round1(Math.max(0, Math.min(cap, m)));
}

// { us, them }: the goals in the log.
export function scoreOf(log) {
  let us = 0, them = 0;
  (Array.isArray(log) ? log : []).forEach((e) => {
    if (e?.kind !== "goal") return;
    if (e.side === "us") us += 1;
    else if (e.side === "them") them += 1;
  });
  return { us, them };
}

// Guard for plan.matchLog, used by /api/plan and by the planner when it opens
// a stored plan. Keeps order; drops anything that isn't a well-formed entry
// (unknown kind, a goal with no side, an empty note, a bad or repeated id, a
// minute that isn't a number); keeps only the known keys. A goal carries no
// text: only notes do.
export function sanitizeMatchLog(input, gameLength) {
  if (!Array.isArray(input)) return [];
  const cap = Number.isFinite(gameLength) && gameLength > 0 ? Math.min(gameLength, MAX_MINUTES) : MAX_MINUTES;
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    if (out.length >= MAX_LOG) break;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const { id, t, kind, side } = raw;
    if (typeof id !== "string" || !ID_RE.test(id) || seen.has(id)) continue;
    if (typeof t !== "number" || !Number.isFinite(t)) continue;
    const minute = round1(Math.max(0, Math.min(cap, t)));
    if (kind === "goal") {
      if (side !== "us" && side !== "them") continue;
      out.push({ id, t: minute, kind, side, text: "" });
    } else if (kind === "note") {
      const text = typeof raw.text === "string" ? raw.text.trim().slice(0, MAX_NOTE) : "";
      if (!text) continue;
      out.push({ id, t: minute, kind, side: "", text });
    } else continue;
    seen.add(id);
  }
  return out;
}

// Log edits (each returns a new array; the same array when nothing changes).
export function addGoal(log, side, t, id) {
  if ((side !== "us" && side !== "them") || log.length >= MAX_LOG) return log;
  return [...log, { id, t, kind: "goal", side, text: "" }];
}
export function addNote(log, text, t, id) {
  const clean = String(text ?? "").trim().slice(0, MAX_NOTE);
  if (!clean || log.length >= MAX_LOG) return log;
  return [...log, { id, t, kind: "note", side: "", text: clean }];
}
export function removeEntry(log, id) {
  return log.some((e) => e.id === id) ? log.filter((e) => e.id !== id) : log;
}
// As shown: by match minute, earliest first; entries at the same minute keep
// the order they were logged in.
export function sortedLog(log) {
  return (Array.isArray(log) ? log : []).map((e, i) => [e, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map((x) => x[0]);
}

/* -------------------------------- alarms --------------------------------- */

// GameDay's three alerts: beeps (count, pitch in Hz, length and spacing in
// seconds) and the matching vibration pattern (ms).
export const ALERTS = {
  warn: { n: 2, f: 1175, d: 0.14, gap: 0.22, vibrate: [150, 100, 150] },          // 30 seconds before a change
  change: { n: 3, f: 1480, d: 0.16, gap: 0.24, vibrate: [200, 100, 200, 100, 200] }, // at the change
  ft: { n: 3, f: 932, d: 0.5, gap: 0.65, vibrate: [500, 200, 500, 200, 500] }       // full time
};
const WARN_LEAD = 30; // seconds of warning before a boundary
const WARN_MIN = 45;  // no warning for a boundary this early in the game
// The clock stops at gameLength x 60 in floating point, which for some
// lengths is a hair under the whole second (33.3 x 60 = 1997.9999999999998).
const EPS = 1e-6;

// The moments an alert hangs off: the end of every block, in whole clock
// seconds, the last one being full time.
export function alertBoundaries(segments, gameLength) {
  const out = [];
  const seen = new Set();
  (segments || []).forEach((s) => {
    const at = Math.round(round1(s.end) * 60);
    if (at <= 0 || seen.has(at)) return;
    seen.add(at);
    out.push({ at, ft: round1(s.end) >= gameLength - 1e-9 });
  });
  return out.sort((a, b) => a.at - b.at);
}

// The alerts whose moment has already gone at clock time `now`: what to
// treat as fired when the planner opens on a clock that is already running
// (the clock is saved with the plan), so opening it never replays one.
export function alertsPast(now, boundaries) {
  const keys = [];
  boundaries.forEach((b) => {
    if (now >= b.at - EPS) keys.push("hit-" + b.at, "warn-" + b.at);
    else if (now >= b.at - WARN_LEAD) keys.push("warn-" + b.at);
  });
  return keys;
}

// What to sound as the clock moves forward from `prev` to `now` (seconds),
// given the keys already fired. Returns { play: "ft" | "change" | "warn" |
// null, mark: [keys now fired] }.
// - A boundary crossed since the last look sounds its change (or full-time)
//   alert once, however late the look is: a phone that slept through it
//   still gets told. Several crossed at once sound one alert, full time
//   winning. Their warnings are marked too: a late heads-up is noise.
// - Otherwise, inside the 30 seconds before a boundary (one at least 45
//   seconds into the game), its warning sounds once.
// The caller marks the keys even when muted, so unmuting never replays one.
export function alertsDue(prev, now, boundaries, fired) {
  if (!(now > prev)) return { play: null, mark: [] };
  const has = (k) => (fired instanceof Set ? fired.has(k) : false);
  const mark = [];
  const crossed = boundaries.filter((b) => prev < b.at - EPS && now >= b.at - EPS);
  const fresh = crossed.filter((b) => !has("hit-" + b.at));
  crossed.forEach((b) => mark.push("hit-" + b.at, "warn-" + b.at));
  if (fresh.length) return { play: fresh.some((b) => b.ft) ? "ft" : "change", mark };
  const w = boundaries.find((b) => b.at >= WARN_MIN && now >= b.at - WARN_LEAD && now < b.at && !has("warn-" + b.at));
  if (w) { mark.push("warn-" + w.at); return { play: "warn", mark }; }
  return { play: null, mark };
}

/* --------------------------------- board --------------------------------- */

// Names for the sideline board, which bystanders can read: first names only,
// unless two players in the squad share one, in which case those players get
// their first name and an initial ("Leo K.", from "Leo K." or "Leo Kelly") so
// the coach can tell them apart. The initial comes from the last word that is
// a name (a tag such as "(GK)" is skipped). Two who still read the same
// ("Leo Kelly" and "Leo King") get their shirt numbers: "Leo K. (2)". Never a
// full surname.
export function boardNames(roster) {
  const list = roster || [];
  const parts = (n) => String(n || "?").trim().split(/\s+/);
  const first = (n) => parts(n)[0];
  const short = (n) => {
    const w = parts(n);
    const last = w.slice(1).reverse().find((x) => /^\p{L}/u.test(x));
    return last ? w[0] + " " + [...last][0].toUpperCase() + "." : w[0];
  };
  const count = {};
  list.forEach((p) => { const f = first(p.name).toLowerCase(); count[f] = (count[f] || 0) + 1; });
  const out = {};
  list.forEach((p) => { out[p.id] = count[first(p.name).toLowerCase()] > 1 ? short(p.name) : first(p.name); });
  const used = {};
  list.forEach((p) => { const k = out[p.id].toLowerCase(); used[k] = (used[k] || 0) + 1; });
  list.forEach((p) => { if (used[out[p.id].toLowerCase()] > 1 && p.number) out[p.id] += " (" + p.number + ")"; });
  return out;
}

/* -------------------------------- following ------------------------------- */

// A parent following a game live: what their copy of the team document takes
// from a fresh one (the dashboard re-fetches it while the live lineup is
// open). Each game's plan; the "what parents see" switches that decide what
// of it shows; and who the plan can name: players who joined the squad since
// their page loaded (added, nobody already there is touched) and the
// competition squads. Everything else on their screen is left alone, so a
// reply they are part-way through is never overwritten. A plan the server
// has stopped sending is dropped. Returns the same object when nothing
// changed, so nothing re-renders.
export function followPlans(local, fresh) {
  if (!local || !fresh || !Array.isArray(fresh.fixtures)) return local;
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const byId = new Map(fresh.fixtures.filter((f) => f && f.id != null).map((f) => [f.id, f]));
  let changed = false;
  const fixtures = (local.fixtures || []).map((f) => {
    const nf = f && byId.get(f.id);
    if (!nf || same(f.plan, nf.plan)) return f;
    changed = true;
    const { plan, ...rest } = f;
    return nf.plan !== undefined ? { ...rest, plan: nf.plan } : rest;
  });
  const switches = !same(local.team?.parentsSee, fresh.team?.parentsSee);
  // A plan names players by id: one it names who isn't in this copy of the
  // squad would show as an empty spot.
  const have = new Set((local.players || []).map((p) => p && p.id));
  const joined = (Array.isArray(fresh.players) ? fresh.players : []).filter((p) => p && p.id != null && !have.has(p.id));
  const squads = !same(local.competitionSquads, fresh.competitionSquads);
  if (!changed && !switches && !joined.length && !squads) return local;
  const out = { ...local, fixtures };
  if (switches) {
    const { parentsSee, ...team } = local.team || {};
    out.team = fresh.team?.parentsSee !== undefined ? { ...team, parentsSee: fresh.team.parentsSee } : team;
  }
  if (joined.length) out.players = [...(local.players || []), ...joined];
  if (squads) {
    if (fresh.competitionSquads !== undefined) out.competitionSquads = fresh.competitionSquads;
    else delete out.competitionSquads;
  }
  return out;
}
