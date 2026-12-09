import { activeOn, inSquad, playersFor } from "@/lib/dashboardData";
import { teamFeatures } from "@/lib/teamSetup";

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
function pickFrom(order, start, able, turns, skip = "") {
  let best = null, bestTurns = Infinity;
  for (let k = 0; k < order.length; k++) {
    const p = order[(start + k) % order.length];
    if (p.id === skip || !able.has(p.id)) continue;
    const t = turns.get(p.id) || 0;
    if (t < bestTurns) { best = p; bestTurns = t; }
  }
  return best;
}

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
  for (const f of games) if (want.has(f.id) && index.has(f[duty])) turns.set(f[duty], (turns.get(f[duty]) || 0) + 1);
  let next = 0; // where the next pick starts looking
  const out = [];
  for (const f of games) {
    const cur = f[duty];
    if (cur && index.has(cur)) { next = index.get(cur) + 1; continue; }
    if (!want.has(f.id)) continue;
    const p = pickFrom(order, next % order.length, ableAt(data, f), turns);
    if (!p) continue;
    out.push({ fixtureId: f.id, playerId: p.id });
    turns.set(p.id, (turns.get(p.id) || 0) + 1);
    next = index.get(p.id) + 1;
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
export const dutyMode = (team, duty) => (team?.dutyModes?.[duty] === "volunteer" ? "volunteer" : "auto");
// The modes sent, over the team's as stored: known duties and modes only.
export function sanitizeDutyModes(sent, stored) {
  const out = {};
  const base = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  for (const k of DUTY_KEYS) if (DUTY_MODES.includes(base[k])) out[k] = base[k];
  if (sent && typeof sent === "object" && !Array.isArray(sent)) {
    for (const k of DUTY_KEYS) if (DUTY_MODES.includes(sent[k])) out[k] = sent[k];
  }
  return out;
}

// A game's duty set to a player (or "" to clear). The planner's block-1
// keeper follows a newly set in-goal duty when the plan has that slot (D4).
export function withDuty(f, duty, playerId) {
  const merged = { ...f, [duty]: playerId };
  const first = Array.isArray(f.plan?.assignments) ? f.plan.assignments[0] : null;
  if (duty === "gk" && playerId && first && typeof first === "object" && !Array.isArray(first) && "GK" in first) {
    merged.plan = { ...f.plan, assignments: f.plan.assignments.map((b, i) => (i === 0 ? { ...b, GK: playerId } : b)) };
  }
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
  for (const g of ahead) if (index.has(g[duty])) { turns.set(g[duty], (turns.get(g[duty]) || 0) + 1); last = g[duty]; }
  const start = last ? index.get(last) + 1 : (index.has(fromId) ? index.get(fromId) + 1 : 0);
  return pickFrom(order, start % order.length, ableAt(data, f), turns, fromId)?.id || "";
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
    for (const duty of keys) {
      if (g[duty] !== playerId) continue;
      // A duty asked of volunteers is left open for the next volunteer.
      const ask = dutyMode(data.team, duty) === "volunteer";
      const to = ask ? "" : standIn({ ...data, fixtures: data.fixtures }, g, duty, playerId, todayISO);
      g = withDuty(g, duty, to);
      g = { ...g, dutyMoved: { ...(g.dutyMoved || {}), [duty]: { from: playerId, to, at, ...(ask ? { ask: true } : {}) } } };
      moves.push({ fixtureId: f.id, duty, from: playerId, to, ...(ask ? { ask: true } : {}) });
    }
    return g;
  });
  return moves.length ? { data: { ...data, fixtures }, moves } : { data, moves };
}
