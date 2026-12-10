// Pure logic for the match-day planner (lineups, substitution blocks,
// fair-minutes auto-fill). Extracted from the planner component so it can be
// unit tested; the UI in components/MatchDayPlanner.jsx is a thin layer over
// these. All functions are side-effect-free.
import { activeOn, playersFor, sidePlayers } from "@/lib/dashboardData";
import { buildLineupCtx, fillLineup } from "@/lib/lineup";

export const FORMATION_PRESETS = {
  3: ["1-1-1", "2-1", "1-2"],
  4: ["1-2-1", "2-2", "2-1-1"],
  5: ["2-2-1", "1-2-2", "2-1-2", "3-1-1"],
  6: ["2-3-1", "3-2-1", "2-2-2", "3-1-2", "2-1-2-1"],
  7: ["2-3-2", "3-3-1", "3-2-2", "2-4-1"],
  8: ["3-3-2", "2-4-2", "3-2-3", "3-4-1", "2-3-3"],
  9: ["3-4-2", "4-3-2", "3-3-3", "4-4-1"],
  10: ["4-4-2", "4-3-3", "3-5-2", "4-2-3-1", "3-4-3", "5-3-2"]
};

export const round1 = (n) => Math.round(n * 10) / 10;
export const fmtMin = (m) => (Number.isInteger(m) ? String(m) : m.toFixed(1));
export const fmtRange = (a, b) => fmtMin(a) + "–" + fmtMin(b) + "'";
export function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

// The match format a team starts with, by age group: U6-U7 4-a-side with no
// keeper, U8-U9 7-a-side, U10-U12 9-a-side, U13-U16 11-a-side; 2 x 20'
// (25' at U10-U11, 30' at U12-U14, 40' at U15-U16). An age group that can't
// be read starts at 7-a-side. The coach sets the team's own in Team settings.
export function defaultFormatForAgeGroup(ageGroup) {
  const n = parseInt(String(ageGroup || "").replace(/\D/g, ""), 10);
  if (n >= 6 && n <= 7) return { gameLength: 40, periods: 2, playersOnField: 4, hasGK: false, formation: "2-2", subInterval: 10 };
  if (n >= 10 && n <= 11) return { gameLength: 50, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 };
  if (n === 12) return { gameLength: 60, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 };
  if (n >= 13 && n <= 14) return { gameLength: 60, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 };
  if (n >= 15 && n <= 16) return { gameLength: 80, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 };
  return { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
}

// The format a competition's games are played in, when the club's set-up gave
// it one (lib/competitions.js sanitizeCompFormat, sent with the team's
// document as data.competitionFormats): its size, keeper, periods and length,
// with the team's own shape and sub interval where the shape still fits.
export function competitionFormat(data, fixture) {
  const cf = typeof fixture?.comp === "string" ? data?.competitionFormats?.[fixture.comp] : null;
  if (!cf || !Number.isInteger(cf.playersOnField) || !Number.isInteger(cf.periods) || !Number.isInteger(cf.gameLength)) return null;
  const team = data?.team?.matchFormat || defaultFormatForAgeGroup(data?.team?.ageGroup);
  const outfield = cf.playersOnField - (cf.hasGK ? 1 : 0);
  const fits = parseFormation(team.formation).reduce((sum, n) => sum + n, 0) === outfield;
  return {
    gameLength: cf.gameLength, periods: cf.periods, playersOnField: cf.playersOnField, hasGK: !!cf.hasGK,
    formation: fits ? team.formation : fallbackFormation(outfield), subInterval: team.subInterval || 10
  };
}
// A game's format before the coach changes it for that game: its
// competition's, else the team's, else the age group's.
export function baseFormat(data, fixture) {
  return competitionFormat(data, fixture) || data?.team?.matchFormat || defaultFormatForAgeGroup(data?.team?.ageGroup);
}
// Effective format for a fixture: per-game override, else baseFormat.
export function resolveFormat(data, fixture) {
  return fixture?.plan?.format || baseFormat(data, fixture);
}

export function parseFormation(str) {
  if (!str) return [];
  return String(str).split(/[^0-9]+/).map((n) => parseInt(n, 10)).filter((n) => !isNaN(n) && n > 0);
}
export function fallbackFormation(n) {
  if (FORMATION_PRESETS[n]) return FORMATION_PRESETS[n][0];
  if (n <= 2) return String(Math.max(1, n));
  const a = Math.ceil(n / 3), c = Math.floor(n / 3), b = n - a - c;
  return [a, b, c].join("-");
}
export function rowLabels(count, rowIdx, totalRows) {
  const D = { 1: ["CB"], 2: ["LB", "RB"], 3: ["LB", "CB", "RB"], 4: ["LB", "LCB", "RCB", "RB"], 5: ["LWB", "LCB", "CB", "RCB", "RWB"], 6: ["LWB", "LB", "LCB", "RCB", "RB", "RWB"] };
  const A = { 1: ["ST"], 2: ["LS", "RS"], 3: ["LW", "ST", "RW"], 4: ["LW", "LS", "RS", "RW"], 5: ["LW", "LS", "ST", "RS", "RW"] };
  const mid = (p) => ({ 1: ["C" + p], 2: ["L" + p, "R" + p], 3: ["L" + p, "C" + p, "R" + p], 4: ["L" + p, "LC" + p, "RC" + p, "R" + p], 5: ["L" + p, "LC" + p, "C" + p, "RC" + p, "R" + p] });
  const pick = (obj, tag) => obj[count] || Array.from({ length: count }, (_, i) => tag + (i + 1));
  if (totalRows === 1) return pick(mid("M"), "M");
  if (rowIdx === 0) return pick(D, "D");
  if (rowIdx === totalRows - 1) return pick(A, "F");
  const midRows = totalRows - 2;
  const m = rowIdx - 1;
  let pre = "M";
  if (midRows === 2) pre = m === 0 ? "DM" : "AM";
  else if (midRows >= 3) pre = m === 0 ? "DM" : m === midRows - 1 ? "AM" : "M";
  return pick(mid(pre), pre);
}
// Pitch spots (x/y as % of the pitch) for a formation's rows, GK included.
// Each spot carries its line (grp: GK, DEF, MID or FWD; one row is all MID)
// and whether it's wide (the end spots of a row of 3 or more), which the
// lineup engine (lib/lineup.js) places by.
export function makePositions(rows, hasGK) {
  const list = [];
  if (hasGK) list.push({ key: "GK", label: "GK", x: 50, y: 90.5, gk: true, grp: "GK", wide: false });
  const total = rows.length;
  const yBottom = 72.5, yTop = 19;
  rows.forEach((count, r) => {
    const y = total === 1 ? (yBottom + yTop) / 2 : yBottom - (r * (yBottom - yTop)) / (total - 1);
    const labels = rowLabels(count, r, total);
    const grp = total === 1 ? "MID" : r === 0 ? "DEF" : r === total - 1 ? "FWD" : "MID";
    for (let i = 0; i < count; i++) {
      const wide = count >= 3 && (i === 0 || i === count - 1);
      list.push({ key: "r" + r + "c" + i, label: labels[i] || "P", x: ((i + 1) / (count + 1)) * 100, y, grp, wide });
    }
  });
  const seen = {};
  list.forEach((p) => {
    if (seen[p.label]) { seen[p.label] += 1; p.label = p.label + seen[p.label]; }
    else seen[p.label] = 1;
  });
  return list;
}
// ---- Shape per period ------------------------------------------------------
// A game can change shape at a break: fixture.plan.shapes[pd] overrides the
// home shape (the format's formation) for period pd, and
// fixture.plan.theirShapes[pd] records what the opposition plays ("2-3-1", or
// "t:<trait>" from lib/shapes THEIR_TRAITS). Each block uses its period's
// positions, so the same key ("r1c2") can be a different spot in another
// period; anything reading a block must use that block's positions.

// Rows add up to the outfield count, at most 5 rows of at most 6.
export function shapeValid(str, outfield) {
  const r = parseFormation(str);
  return r.length > 0 && r.length <= 5 && r.every((n) => n <= 6) && r.reduce((a, b) => a + b, 0) === outfield;
}
// The shape in use for period pd: its override when valid, else home.
export function shapeForPeriod(shapes, pd, home, outfield) {
  const o = shapes && shapes[pd];
  return o && shapeValid(o, outfield) ? o : home;
}
// What the opposition plays in period pd: its own entry, else the latest
// earlier one carried over. { val, pd } or null.
export function theirKnown(theirShapes, pd) {
  for (let k = pd; k >= 0; k--) {
    const v = theirShapes && theirShapes[k];
    if (v) return { val: v, pd: k };
  }
  return null;
}
// Block index -> period index.
export function periodOfSegments(segments, gameLength, periods) {
  const plen = gameLength / Math.max(1, periods) || 1;
  return segments.map((s) => Math.min(periods - 1, Math.max(0, Math.floor(s.start / plen + 1e-9))));
}
// Server-side guard for plan.shapes / plan.theirShapes: period keys 0-3 only,
// values a formation string ("2-3-1") or, when traits are given, "t:<id>".
const SHAPE_RE = /^[1-6](-[1-6]){0,4}$/;
export function sanitizePlanShapes(input, traitIds = null) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  for (const k of ["0", "1", "2", "3"]) {
    const v = typeof input[k] === "string" ? input[k].trim() : "";
    if (SHAPE_RE.test(v)) out[k] = v;
    else if (traitIds && v.startsWith("t:") && traitIds.includes(v.slice(2))) out[k] = v;
  }
  return out;
}

// Evenly spaced sub times inside each period (period breaks are always subs).
export function computeAutoSubs(gameLength, periods, interval) {
  const out = [];
  if (!interval || interval <= 0) return out;
  const plen = gameLength / periods;
  for (let p = 0; p < periods; p++) {
    for (let t = interval; t < plen - 0.01; t += interval) out.push(round1(p * plen + t));
  }
  return out;
}
// Blocks of play between kick-off, sub times, period breaks and full time.
export function computeSegments(gameLength, periods, subTimes) {
  const set = new Set([0, round1(gameLength)]);
  const plen = gameLength / periods;
  for (let p = 1; p < periods; p++) set.add(round1(plen * p));
  (subTimes || []).forEach((t) => {
    const r = round1(Number(t));
    if (r > 0 && r < gameLength) set.add(r);
  });
  const b = [...set].sort((x, y) => x - y);
  const segs = [];
  for (let i = 0; i < b.length - 1; i++) segs.push({ start: b[i], end: b[i + 1] });
  return segs;
}
// Clamp stored assignments onto the current segments/positions/roster:
// unknown players, unknown positions and duplicates are dropped. `positions`
// is one list for every block, or one list per block (a shape per period).
export function sanitizeAssignments(raw, segments, positions, roster) {
  const ids = new Set(roster.map((p) => p.id));
  const perBlock = Array.isArray(positions[0]);
  return segments.map((s, i) => {
    const src = (raw && raw[i]) || {};
    const out = {};
    const used = new Set();
    (perBlock ? positions[i] || [] : positions).forEach((p) => {
      const id = src[p.key];
      if (id && ids.has(id) && !used.has(id)) { out[p.key] = id; used.add(id); }
    });
    return out;
  });
}
export function diffOnOff(prevSeg, curSeg) {
  const prev = new Set(Object.values(prevSeg || {}));
  const cur = new Set(Object.values(curSeg || {}));
  return {
    on: [...cur].filter((id) => !prev.has(id)),
    off: [...prev].filter((id) => !cur.has(id))
  };
}
// Fill EMPTY spots only, by fair minutes. Kept for callers that have no team
// rules to hand: a thin wrapper over the lineup engine (lib/lineup.js) with no
// rules switched on and an even opposition. The planner calls fillLineup.
export function autoFillAssignments(plan, segments, positions, roster) {
  const gameLength = segments.length ? segments[segments.length - 1].end : 0;
  const ctx = buildLineupCtx({ segments, positions, roster, rules: [], format: { gameLength, periods: 1 }, opposition: "even" });
  return fillLineup(plan, ctx).plan;
}
// Planned minutes per player id.
export function minutesFor(plan, segments, roster) {
  const m = {};
  roster.forEach((p) => (m[p.id] = 0));
  plan.forEach((seg, i) => {
    const d = segments[i].end - segments[i].start;
    Object.values(seg).forEach((id) => { if (m[id] != null) m[id] += d; });
  });
  return m;
}

// The planner's roster for a fixture, derived from the team's player list and
// the game's RSVPs. Guests outside their window are excluded entirely.
// Availability: "out" -> unavailable; "in" -> available; no reply -> available
// but flagged (noReply) so the coach sees the risk. Per-game coach overrides
// (plan.overrides) win over the RSVP without ever touching it.
export function rosterForFixture(data, fixture, overrides = {}) {
  const avail = fixture?.availability || {};
  // The game's own players: its competition's squad when the coach has picked one.
  // On a paired round, the players picked for this side once there are any.
  const picked = sidePlayers(data, fixture);
  return playersFor(data, fixture)
    .filter((p) => activeOn(p, fixture?.dateISO) && (!picked || picked.includes(p.id)))
    .sort((a, b) => (a.number || 0) - (b.number || 0) || String(a.name).localeCompare(String(b.name)))
    .map((p) => {
      const status = avail[p.id]?.status || null;
      const o = overrides[p.id];
      const available = o ? o === "in" : status !== "out";
      return {
        id: p.id,
        name: p.name || "?",
        // No number (stored as 0, "" or null) is "", so discs fall back to initials.
        number: Number(p.number) > 0 ? String(p.number) : "",
        available,
        noReply: !status && !o,
        rsvp: status,
        overridden: !!o,
        // Coach-only: lib/visibility strips `coach` for everyone else, so a
        // parent's roster is unrated and the engine treats them as average.
        ratings: p.coach?.ratings || null
      };
    });
}

// Kick-off assignments for a brand-new plan: pin the fixture's in-goal duty
// (fixture.gk) into the GK spot for every block, so auto-fill works around a
// keeper who plays the whole game. With a keeper each half or third, `gkId`
// is the keepers by period and `periodOf` each block's period: every block
// of a period gets that period's keeper.
export function seedAssignments(segments, positions, roster, gkId, periodOf = null) {
  const hasGKSpot = positions.some((p) => p.key === "GK");
  const ok = (id) => !!id && hasGKSpot && roster.some((p) => p.id === id && p.available);
  if (Array.isArray(gkId)) {
    return segments.map((_, i) => { const id = gkId[periodOf ? periodOf[i] : 0]; return ok(id) ? { GK: id } : {}; });
  }
  return segments.map(() => (ok(gkId) ? { GK: gkId } : {}));
}

// Current clock position of a persisted timer (running timers tick forward
// from their anchor timestamp), capped at full time.
export function timerElapsed(timer, gameLength, now = Date.now()) {
  if (!timer) return 0;
  const cap = gameLength * 60;
  if (!timer.running) return Math.max(0, Math.min(cap, timer.elapsed || 0));
  const e = (timer.elapsed || 0) + (now - (timer.anchorTs || now)) / 1000;
  return Math.max(0, Math.min(cap, e));
}
