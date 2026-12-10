// Server-side visibility layer: what a parent or viewer account gets to see of
// the team document. /api/data runs every GET through redactForViewer before
// the JSON leaves the server, so coach-only material (rules, a coach PIN an older team may still hold,
// player ratings and notes, each player's position (GK/DEF/MID/FWD), the match record, un-published game plans, the
// match log, the match clock and live score unless the live-score switch is
// on) never reaches a parent's browser — the dashboard can't leak what it
// never received.
//
// Coaches and admins get the document untouched. Everyone else is trimmed
// according to the coach's "what parents see" switches (team.parentsSee, with
// defaults from lib/teamSetup). Pure: no Next imports, never mutates its input,
// never adds a key the document didn't already have. Other families' guardian
// contacts and family PINs are trimmed too — a parent only receives their own.
// So is a player's own email (`email`, their login): only the coaches, that
// player and that player's parents receive it.
// A player's last name (`surname`) is not private: the whole team sees it.
import { teamParentsSee, parentsSeeUnity } from "@/lib/teamSetup";

const pad2 = (n) => String(n).padStart(2, "0");

// Today's date in Brisbane (UTC+10, no daylight saving) as "yyyy-mm-dd". Same
// arithmetic as lib/squadiSync.js toBrisbane: shift by ten hours, read UTC parts.
// Accepts a millisecond timestamp (default: now), a Date or an ISO string.
export function brisbaneTodayISO(now = Date.now()) {
  const ms = typeof now === "number" ? now : new Date(now).getTime();
  const d = new Date(ms + 10 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function isCoachRole(role) {
  return role === "coach" || role === "admin";
}

// A parent following the game live may see who's on the pitch, but not the
// coach's working state: manual availability overrides and the "seen the hint"
// flag are planner UI bookkeeping, not lineup; how strong the coach rates the
// other side and the shapes they've noted it playing are the coach's read.
// Our own shapes per period stay: the live pitch is drawn from them.
function livePlan(plan) {
  if (!plan || typeof plan !== "object") return plan;
  const { overrides, hintSeen, opposition, theirShapes, ...rest } = plan;
  return rest;
}

// The match log (plan.matchLog: goals and the coach's notes, lib/liveGame.js)
// is the coach's alone, however the plan was published: notes are free text
// and can name children. Parents get the score, not the log.
function withoutLog(plan) {
  if (!plan || typeof plan !== "object" || !("matchLog" in plan)) return plan;
  const { matchLog, ...rest } = plan;
  return rest;
}

// The match clock (plan.timer: running/elapsed/anchor) and the live score
// (plan.score) are what the "live score and clock" switch governs on the
// server; with it off, no plan a parent gets carries either, however the
// plan itself was published.
function withoutLive(plan) {
  if (!plan || typeof plan !== "object" || !("timer" in plan || "score" in plan)) return plan;
  const { timer, score, ...rest } = plan;
  return rest;
}

function redactFixture(fixture, see, ownIds, todayISO) {
  if (!fixture || typeof fixture !== "object") return fixture;
  const { plan, record, ...out } = fixture;
  // A paired round's teams are the coaches' until they show them to families.
  if (!out.sidePublished) { delete out.sidePlayers; delete out.sidePublished; }

  // Plan: published ahead of time when the coach allows it; otherwise only on
  // game day for the live lineup (trimmed to what the pitch shows). The clock
  // and the live score ride along only while the live score switch is on; the
  // match log never does.
  if (plan !== undefined) {
    let shown;
    if (see.planBeforeKickoff) shown = plan;
    else if (see.liveLineup && todayISO && fixture.dateISO === todayISO) shown = livePlan(plan);
    if (shown !== undefined) out.plan = see.liveScore ? withoutLog(shown) : withoutLive(withoutLog(shown));
  }

  // Record: minutes only, and only per the after-the-game switches. Snapshot,
  // match log, opposition notes, shapes, blocks and the recorded score are the
  // coach's alone.
  if (record !== undefined) {
    const minutes = Array.isArray(record?.minutes) ? record.minutes : [];
    if (see.everyoneMinutes) out.record = { minutes };
    else if (see.ownChildMinutes) out.record = { minutes: minutes.filter((m) => ownIds.has(m?.pid)) };
  }
  return out;
}

// Returns a new document trimmed for the viewer. { role, playerIds, todayISO }:
// role "coach"/"admin" sees everything (same reference back); playerIds are the
// records the viewer answers for on this team: their children's, and their
// own when they play (for the family's contacts and the own-child minutes switch);
// todayISO is Brisbane's date, used for the game-day live-lineup rule.
export function redactForViewer(data, { role, playerIds = [], todayISO } = {}) {
  if (data == null) return data;
  if (isCoachRole(role)) return data;

  const see = teamParentsSee(data.team);
  const ownIds = new Set(playerIds);
  const out = { ...data };

  // Lineup rules are the coach's alone (and a coach PIN kept from when teams had one).
  if (data.team && typeof data.team === "object") {
    const { rules, coachPin, suggestCoaches, ...team } = data.team;
    out.team = team;
  }
  // Ratings and notes are the coach's alone, and so is the position a coach
  // has given a player (their own child's included): no switch opens it, so
  // it can't be left on by accident. Guardian contact details, the
  // family PIN and a player's own email belong to each family: a parent gets
  // their own children's, a player their own, never another household's (the
  // UI labels them "coach only", and the server now agrees).
  if (Array.isArray(data.players)) {
    out.players = data.players.map((p) => {
      if (!p || typeof p !== "object") return p;
      const { coach, position, side, ...rest } = p; // side: the usual team, a coach's note
      if (ownIds.has(p.id)) return rest;
      const { guardians, parentName, parentContact, parentEmails, pin, email, ...stranger } = rest;
      return stranger;
    });
  }
  if (Array.isArray(data.fixtures)) {
    out.fixtures = data.fixtures.map((f) => redactFixture(f, see, ownIds, todayISO));
  }
  // The session plan on a training is the coaches' (lib/sessionPlan.js).
  if ("planFocus" in out) delete out.planFocus;
  // So are the Unity Cup's games, results and leaderboard (lib/unity.js),
  // unless the coach has switched them on for parents. A set pairing (who is
  // kept with whom, and away from whom) stays the coaches' either way.
  if ("unity" in out) {
    if (parentsSeeUnity(data.team) && Array.isArray(data.unity?.days)) {
      out.unity = { days: data.unity.days.map((d) => { if (!d || typeof d !== "object") return d; const { wishes, ...rest } = d; return rest; }) };
    } else delete out.unity;
  }
  if (Array.isArray(data.sessions)) {
    out.sessions = data.sessions.map((s) => {
      if (!s || typeof s !== "object" || !("plans" in s)) return s;
      const { plans, ...rest } = s;
      return rest;
    });
  }
  return out;
}
