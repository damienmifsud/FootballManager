import { activeOn, inSquad, playersFor } from "@/lib/dashboardData";
import { teamFeatures } from "@/lib/teamSetup";
import { baseFormat, computeSegments, periodOfSegments } from "@/lib/planner";
import { periodName } from "@/lib/lineup";

// Duty auto-assign (coach): fill the empty fruit / jersey / in-goal slots of
// the games on the Duties screen by squad-order rotation. The squad is taken
// in shirt-number order (players with no number last, by name), and each
// empty game gets the next player after the last one who had that duty,
// wrapping round. A player is skipped for a game when they replied Out, are a
// guest outside their dates, or are not in that game's competition squad.
// Slots that already hold someone are kept, and they move the rotation on.
//
// `fixtureIds`: the games to fill (the upcoming games the screen shows).
// Earlier games with the duty set only decide where the rotation starts.
// Returns [{ fixtureId, playerId }] for the slots it fills, in date order.

export const squadOrder = (players) => (Array.isArray(players) ? players : [])
  .filter((p) => p && p.id)
  .slice()
  .sort((a, b) => {
    const na = Number(a.number) > 0 ? Number(a.number) : Infinity;
    const nb = Number(b.number) > 0 ? Number(b.number) : Infinity;
    if (na !== nb) return na - nb;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });

const byDate = (a, b) => String(a.dateISO || "").localeCompare(String(b.dateISO || ""))
  || String(a.time || "").localeCompare(String(b.time || ""))
  || String(a.side || "").localeCompare(String(b.side || ""));

export const repliedOut = (f, playerId) => f?.availability?.[playerId]?.status === "out";

// Who can take a duty at game f: playing it, in its squad, not replied Out.
const ableAt = (data, f) => new Set(playersFor(data, f)
  .filter((p) => p && activeOn(p, f.dateISO) && inSquad(data, f, p.id) && !repliedOut(f, p.id)).map((p) => p.id));

// The pick: of the players who can, the ones with the fewest turns so far
// among the games in question, and of those the first in squad order from
// `start` (wrapping round). With everyone level that is plain squad order; a
// player brought forward early (after an Out reply) is passed over once.
function pickFrom(order, start, able, turns, skip = null) {
  let best = null, bestTurns = Infinity;
  for (let k = 0; k < order.length; k++) {
    const p = order[(start + k) % order.length];
    if (skip?.has(p.id) || !able.has(p.id)) continue;
    const t = turns.get(p.id) || 0;
    if (t < bestTurns) { best = p; bestTurns = t; }
  }
  return best;
}

// With a keeper for each half or third (keeperPer), a game has one in-goal
// slot per period (dutySlots): each empty one gets the next player in turn,
// and nobody is given two periods of the same game. A slot other than the
// duty's own is named in the result ({ fixtureId, playerId, slot }).
export function autoAssign(data, duty, fixtureIds) {
  const order = squadOrder(data?.players);
  if (!order.length) return [];
  const want = new Set(fixtureIds || []);
  const games = (Array.isArray(data?.fixtures) ? data.fixtures : [])
    .filter((f) => f && f.dateISO && f.status !== "cancelled")
    .sort(byDate);
  const index = new Map(order.map((p, i) => [p.id, i]));
  // Turns already planned in the games to fill.
  const turns = new Map();
  for (const f of games) {
    if (!want.has(f.id)) continue;
    for (const s of dutySlots(data, f, duty)) if (index.has(f[s])) turns.set(f[s], (turns.get(f[s]) || 0) + 1);
  }
  let next = 0; // where the next pick starts looking
  const out = [];
  for (const f of games) {
    const slots = dutySlots(data, f, duty);
    const here = new Set(slots.map((s) => f[s]).filter(Boolean)); // already on this duty in this game
    let able = null;
    for (const s of slots) {
      const cur = f[s];
      if (cur && index.has(cur)) { next = index.get(cur) + 1; continue; }
      if (!want.has(f.id)) continue;
      able = able || ableAt(data, f);
      const p = pickFrom(order, next % order.length, able, turns, here);
      if (!p) continue;
      out.push({ fixtureId: f.id, playerId: p.id, ...(s !== duty ? { slot: s } : {}) });
      here.add(p.id);
      turns.set(p.id, (turns.get(p.id) || 0) + 1);
      next = index.get(p.id) + 1;
    }
  }
  return out;
}

export const DUTY_FEATURE = { fruit: "fruitDuty", gk: "gkDuty", jersey: "jerseyDuty" };
export const DUTY_KEYS = ["fruit", "gk", "jersey"];

// How a coach has each duty filled (team.dutyModes): "auto", the coach
// assigns in squad order (the Auto-assign button), or "volunteer", families
// put their hand up on the In / Out sheet for each game, and for in goal a
// family may then volunteer its own player too. Auto unless set.
export const DUTY_MODES = ["auto", "volunteer"];
export const dutyMode = (team, duty) => (team?.dutyModes?.[slotDuty(duty)] === "volunteer" ? "volunteer" : "auto");

// Who is in goal, and for how long (team.dutyModes.keeper): "game", one
// keeper plays the whole game, or "period", a different keeper each half,
// third or quarter. One keeper unless set.
//
// A game then has an in-goal slot per period: fixture.gk is the first
// period's keeper as ever, and fixture.gk2 / gk3 / gk4 the later periods'.
// Everything that reads or writes a duty by its key takes a slot the same
// way ("gk2" is a duty key for /api/duty, dutyMoved and the hand-on moves).
export const KEEPER_PER = ["game", "period"];
export const GK_SLOTS = ["gk", "gk2", "gk3", "gk4"];
export const keeperPer = (team) => (team?.dutyModes?.keeper === "period" ? "period" : "game");
// "half" / "third" / "quarter" for a game of that many periods.
export const periodUnit = (periods) => ({ 2: "half", 3: "third", 4: "quarter" }[periods] || "period");
// The duty a slot belongs to: "gk2" -> "gk"; any other key is its own.
export const slotDuty = (slot) => (GK_SLOTS.includes(slot) ? "gk" : slot);
export const isDutySlot = (slot) => DUTY_KEYS.includes(slotDuty(slot));
// A game's format as it will be played: its plan's once planned, else its
// competition's, the team's or the age group's.
const formatOf = (data, f) => (Number.isInteger(f?.plan?.format?.periods) ? f.plan.format : baseFormat(data, f));
export const gamePeriods = (data, f) => Math.min(4, Math.max(1, Math.round(formatOf(data, f)?.periods || 1)));
// The slots a duty has at a game: its own key, or for in goal with a keeper
// each period, one per period.
export function dutySlots(data, f, duty) {
  if (duty !== "gk" || keeperPer(data?.team) !== "period") return [duty];
  return GK_SLOTS.slice(0, gamePeriods(data, f));
}
// "1st half" / "2nd third" for a slot of a game with several; "" otherwise.
export function slotPeriodName(data, f, slot) {
  if (slotDuty(slot) !== "gk") return "";
  const slots = dutySlots(data, f, "gk");
  const i = slots.indexOf(slot);
  return slots.length > 1 && i >= 0 ? periodName(i, slots.length) : "";
}
// The keepers a game's planner starts from, one per period (or the one).
export const keepersOf = (data, f) => dutySlots(data, f, "gk").map((s) => f?.[s] || "");
// The planner's keepers sent to /api/plan as one string: the one keeper's id,
// or with a keeper each period their ids joined by commas ("a,,c": the 2nd
// period has none, and is left as it is). keeperPatch reads it back.
export const keepersKey = (ids) => (ids.some(Boolean) ? ids.join(",") : "");
export function keeperPatch(key) {
  if (typeof key !== "string") return {};
  if (!key.includes(",")) return { gk: key };
  const out = {};
  key.split(",").slice(0, GK_SLOTS.length).forEach((id, i) => { if (id) out[GK_SLOTS[i]] = id; });
  return out;
}
// The modes sent, over the team's as stored: known duties and modes only.
export function sanitizeDutyModes(sent, stored) {
  const out = {};
  const base = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  for (const k of DUTY_KEYS) if (DUTY_MODES.includes(base[k])) out[k] = base[k];
  if (KEEPER_PER.includes(base.keeper)) out.keeper = base.keeper;
  if (sent && typeof sent === "object" && !Array.isArray(sent)) {
    for (const k of DUTY_KEYS) if (DUTY_MODES.includes(sent[k])) out[k] = sent[k];
    if (KEEPER_PER.includes(sent.keeper)) out.keeper = sent.keeper;
  }
  return out;
}

// A game's duty set to a player (or "" to clear). The planner's block-1
// keeper follows a newly set in-goal duty when the plan has that slot (D4).
// With a keeper each period (`perPeriod`, or any later period's slot), the
// plan's keeper for that slot's period follows instead: every block of the
// period that has the spot and holds the keeper the period started with, or
// nobody.
export function withDuty(f, duty, playerId, perPeriod = false) {
  const merged = { ...f, [duty]: playerId };
  if (slotDuty(duty) !== "gk" || !playerId) return merged;
  const blocks = Array.isArray(f.plan?.assignments) ? f.plan.assignments : null;
  const has = (b) => b && typeof b === "object" && !Array.isArray(b) && "GK" in b;
  if (!blocks) return merged;
  if (duty === "gk" && !perPeriod) {
    if (has(blocks[0])) merged.plan = { ...f.plan, assignments: blocks.map((b, i) => (i === 0 ? { ...b, GK: playerId } : b)) };
    return merged;
  }
  const fmt = f.plan.format;
  if (!Number.isInteger(fmt?.periods) || !(fmt.gameLength > 0)) return merged;
  const segs = computeSegments(fmt.gameLength, fmt.periods, f.plan.subTimes);
  if (segs.length !== blocks.length) return merged;
  const periodOf = periodOfSegments(segs, fmt.gameLength, fmt.periods);
  const pd = GK_SLOTS.indexOf(duty);
  const start = periodOf.indexOf(pd);
  if (start < 0 || !has(blocks[start])) return merged;
  const was = blocks[start].GK || "";
  merged.plan = { ...f.plan, assignments: blocks.map((b, i) => (periodOf[i] === pd && has(b) && (!b.GK || b.GK === was) ? { ...b, GK: playerId } : b)) };
  return merged;
}

// Who stands in at game f for `fromId` (who replied Out), leaving every other
// planned turn as it is: the player due at the end of the rotation, i.e. next
// in squad order after whoever holds the duty in the last planned game still
// to come, brought forward early. Players with fewer turns in the games still
// to come go first, so someone already down for a later game is only asked
// when everyone is. "" when nobody can.
export function standIn(data, f, duty, fromId, todayISO) {
  const order = squadOrder(data?.players);
  if (!order.length) return "";
  const index = new Map(order.map((p, i) => [p.id, i]));
  const ahead = (data.fixtures || []).filter((g) => g && g.id !== f.id && stillToCome(g, todayISO)).sort(byDate);
  const turns = new Map();
  let last = null;
  const base = slotDuty(duty);
  for (const g of ahead) for (const s of dutySlots(data, g, base)) if (index.has(g[s])) { turns.set(g[s], (turns.get(g[s]) || 0) + 1); last = g[s]; }
  const start = last ? index.get(last) + 1 : (index.has(fromId) ? index.get(fromId) + 1 : 0);
  // Not the player who replied Out, nor anyone already on this duty in this game.
  const skip = new Set([fromId, ...dutySlots(data, f, base).map((s) => f[s]).filter(Boolean)]);
  return pickFrom(order, start % order.length, ableAt(data, f), turns, skip)?.id || "";
}

// A game still to come: not cancelled, played or scored, and dated today or later.
export const stillToCome = (f, todayISO) => !!f && f.status !== "cancelled" && f.status !== "played"
  && !(f.us != null && f.them != null) && !!f.dateISO && f.dateISO >= todayISO;

// After `playerId` replied Out for the games `fixtureIds` (a game and its
// twin), each duty that player holds on one of those games still to come is
// handed to a stand-in (standIn: the end of the rotation brought forward, so
// nobody else's planned turn moves), and the game is flagged
// (f.dutyMoved[duty] = { from, to, at }) so the Duties screen says so until a
// coach sets that duty again. Returns { data, moves: [{ fixtureId, duty, from, to }] }.
export function handOnForOut(data, fixtureIds, playerId, { todayISO, at = Date.now() } = {}) {
  const feats = teamFeatures(data?.team);
  const keys = DUTY_KEYS.filter((k) => feats[DUTY_FEATURE[k]]);
  const moves = [];
  if (!keys.length) return { data, moves };
  const fixtures = (data.fixtures || []).map((f) => {
    if (!fixtureIds.includes(f.id) || !stillToCome(f, todayISO)) return f;
    let g = f;
    const perPeriod = keeperPer(data.team) === "period";
    for (const duty of keys.flatMap((k) => dutySlots(data, f, k))) {
      if (g[duty] !== playerId) continue;
      // A duty asked of volunteers is left open for the next volunteer.
      const ask = dutyMode(data.team, duty) === "volunteer";
      // The game as it stands, so a keeper just handed one period isn't handed the next.
      const to = ask ? "" : standIn({ ...data, fixtures: data.fixtures.map((x) => (x.id === g.id ? g : x)) }, g, duty, playerId, todayISO);
      g = withDuty(g, duty, to, perPeriod);
      g = { ...g, dutyMoved: { ...(g.dutyMoved || {}), [duty]: { from: playerId, to, at, ...(ask ? { ask: true } : {}) } } };
      moves.push({ fixtureId: f.id, duty, from: playerId, to, ...(ask ? { ask: true } : {}) });
    }
    return g;
  });
  return moves.length ? { data: { ...data, fixtures }, moves } : { data, moves };
}
