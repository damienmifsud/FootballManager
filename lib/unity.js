// The Unity Trophy on a training: the club's in-house small-sided games, where
// every player earns their own points (win 3, draw 1, loss 0) in teams that
// change every round. Pure helpers, shared by the route (app/api/unity) and
// the screens (components/UnityTrophy.jsx). Coaches only: lib/visibility.js
// takes `unity` off the document for everyone else.
//
// On the team's document:
//   unity: { days: [{ id, dateISO, sessionId?, createdAt, mode: "mix" | "deck",
//     pitches, present: [playerId], rounds: [{ games: [{ a: [playerId], b: [..] }] }],
//     results: { "<round>_<game>": "A" | "B" | "D" }, bibs: [{ a, b }],
//     nums?: { playerId: n }, wishes?: [{ kid, with, avoid, need }] }] }
// A day is one training's games. `a` and `b` are the two sides of a game and
// bibs[g] the bib colour each side of game g wears all day. `nums` is each
// player's number when the day follows the club deck's own table. `wishes` is
// a set pairing the day was drawn with (one player kept with some team-mates
// and away from others), carried from the page this came from.

/* ---------- seeded random, so a draw can be reproduced ---------- */
export function rng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
export const newSeed = () => (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;

/* ---------- the deck's own fixture tables, numbers as printed ---------- */
const DECK_SRC = {
  12: [
    "1 2 3v4 5 6|7 8 9v10 11 12",
    "1 4 7v2 5 8|3 6 9v10 11 12",
    "1 5 9v3 7 11|2 4 6v8 10 12",
    "1 6 10v2 7 11|3 5 9v4 8 12",
    "1 8 11v3 6 10|2 5 9v4 7 12",
    "1 9 12v2 10 11|3 7 8v4 5 6"
  ],
  16: [
    "1 3 5 7v2 4 6 8|9 11 13 15v10 12 14 16",
    "1 4 6 9v2 3 5 10|11 14 15 16v12 13 7 8",
    "1 8 11 14v2 7 12 15|3 9 13 16v4 10 5 6",
    "1 10 13 16v2 9 14 15|3 6 7 11v4 5 8 12",
    "1 12 15 8v2 11 13 9|4 7 10 14v3 5 6 16",
    "1 14 7 10v2 13 6 11|3 9 15 12v4 8 16 5"
  ],
  24: [
    "1 3 5 7v2 4 6 8|9 11 13 15 17v10 12 14 16 18|19 21 23v20 22 24",
    "1 4 6 9v2 3 5 10|11 14 17 20 23v12 13 15 18 21|7 16 22v8 19 24",
    "1 8 11 14v2 7 12 15|3 9 17 19 22v4 10 16 20 23|5 13 24v6 18 21",
    "1 10 13 16v2 9 14 17|3 6 19 21 24v4 5 18 20 22|7 11 23v8 12 15",
    "1 12 15 18v2 11 13 19|4 8 17 21 23v3 7 16 20 24|5 9 22v6 10 14",
    "1 14 17 20v2 13 15 21|3 11 19 22 24v4 9 16 18 23|5 7 12v6 8 10"
  ]
};
export const DECK = Object.fromEntries(Object.entries(DECK_SRC).map(([n, rounds]) => [n,
  rounds.map((rd) => rd.split("|").map((gm) => gm.split("v").map((side) => side.trim().split(/\s+/).map(Number))))]));
export const hasDeck = (n) => !!DECK[n];

/* ---------- how many games, and how big ---------- */
export const MIN_ROUNDS = 1, MAX_ROUNDS = 8, MIN_PLAYERS = 4, MAX_PLAYERS = 40, MAX_DAYS = 120;
export const maxPitches = (n) => Math.max(1, Math.min(4, Math.floor(n / 4)));
export const defaultPitches = (n) => Math.max(1, Math.min(maxPitches(n), Math.round(n / 7)));

// Split n players over the pitches: even-sided games wherever the headcount
// allows (one uneven game when it is odd), sizes as close together as possible.
export function layoutFor(n, pitches) {
  const g = Math.max(1, Math.min(pitches | 0 || 1, maxPitches(n)));
  if (g === 1) return [n];
  let best = null, bestScore = Infinity;
  (function rec(left, parts, cap) {
    const remaining = g - parts.length;
    if (remaining === 1) {
      if (left < 4 || left > cap) return;
      const s = parts.concat([left]);
      const odd = s.filter((v) => v % 2).length;
      const score = Math.abs(odd - (n % 2)) * 1000 + (s[0] - s[s.length - 1]) * 10;
      if (score < bestScore) { bestScore = score; best = s; }
      return;
    }
    for (let v = Math.min(cap, left - 4 * (remaining - 1)); v >= 4; v--) rec(left - v, parts.concat([v]), v);
  })(n, [], n);
  return best || [n];
}
export const sideSizes = (size) => [Math.ceil(size / 2), Math.floor(size / 2)];
export const layoutLabel = (sizes) => sizes.map((s) => sideSizes(s).join("v")).join(" · ");

/* ---------- the draw ----------
   Round by round, pick the teams that repeat the fewest team-mates, then the
   fewest opponents, keep players moving between pitches, and share out the
   extra-player side of any uneven game. Rounds already played are passed in
   as history so a re-draw carries on from them. */
const WEIGHTS = { mate: 10, opp: 3, pitch: 10, adv: 12, uneven: 2 }, RESTARTS = 10, PW = 8;

// opts: { ids, rounds, pitches?, seed?, history?: [round], prev?: round | null,
//         bibs?: [{ a, b }], wishes?: [{ kid, with, avoid, need }] }
export function makeRounds(opts) {
  const ids = opts.ids.slice();
  const n = ids.length, R = opts.rounds | 0;
  if (n < 2 || R < 1) return [];
  const sizes = layoutFor(n, opts.pitches || defaultPitches(n));
  const rand = rng(opts.seed == null ? 1 : opts.seed);
  const idx = {};
  ids.forEach((id, i) => { idx[id] = i; });

  const M = new Int16Array(n * n), O = new Int16Array(n * n), P = new Int16Array(n * PW);
  const ADV = new Int16Array(n), UNE = new Int16Array(n);
  // The colour each side of a game wears all day. Without bibs every game is
  // treated as the same two colours.
  const bibs = opts.bibs || null, lastBib = new Array(n);
  const bibFor = (g, side) => {
    const p = bibs && bibs[g], v = p ? (side === 0 ? p.a : p.b) : null;
    return v ? String(v) : (side === 0 ? "~a" : "~b");
  };
  const known = (list) => (list || []).filter((id) => idx[id] !== undefined).map((id) => idx[id]);

  // Each round the kid's own side should hold at least `need` of the `with`
  // kids who are playing (one unless told otherwise) and none of the `avoid`
  // kids. A wish that cannot be kept is kept as far as it can be.
  const W_WISH = 1e6, wishes = [];
  (opts.wishes || []).forEach((w) => {
    if (!w || idx[w.kid] === undefined) return;
    const me = idx[w.kid], isWith = new Uint8Array(n), isAvoid = new Uint8Array(n);
    let withN = 0, avoidN = 0;
    known(w.with).forEach((p) => { if (p !== me && !isWith[p]) { isWith[p] = 1; withN++; } });
    known(w.avoid).forEach((p) => { if (p !== me && !isWith[p] && !isAvoid[p]) { isAvoid[p] = 1; avoidN++; } });
    if (!withN && !avoidN) return;
    const need = w.need == null ? 1 : Math.max(0, w.need | 0);
    wishes.push({ me, isWith, isAvoid, need: Math.min(need, withN) });
  });

  function commit(round) {
    ((round && round.games) || []).forEach((gm, g) => {
      const a = known(gm.a), b = known(gm.b);
      let i, j;
      for (i = 0; i < a.length; i++) for (j = i + 1; j < a.length; j++) { M[a[i] * n + a[j]]++; M[a[j] * n + a[i]]++; }
      for (i = 0; i < b.length; i++) for (j = i + 1; j < b.length; j++) { M[b[i] * n + b[j]]++; M[b[j] * n + b[i]]++; }
      for (i = 0; i < a.length; i++) for (j = 0; j < b.length; j++) { O[a[i] * n + b[j]]++; O[b[j] * n + a[i]]++; }
      const pg = Math.min(g, PW - 1);
      a.concat(b).forEach((p) => { P[p * PW + pg]++; });
      const la = (gm.a || []).length, lb = (gm.b || []).length;
      if (la !== lb) {
        (la > lb ? a : b).forEach((p) => { ADV[p]++; UNE[p]++; });
        (la > lb ? b : a).forEach((p) => { ADV[p]--; UNE[p]++; });
      }
    });
  }
  function setLastSide(round) {
    for (let i = 0; i < n; i++) lastBib[i] = null;
    if (!round) return;
    (round.games || []).forEach((gm, g) => {
      known(gm.a).forEach((p) => { lastBib[p] = bibFor(g, 0); });
      known(gm.b).forEach((p) => { lastBib[p] = bibFor(g, 1); });
    });
  }

  const history = opts.history || [];
  history.forEach(commit);
  setLastSide(opts.prev !== undefined ? opts.prev : history[history.length - 1]);

  // slot -> game and side; side 0 holds the extra player in an uneven game
  const slotGame = [], slotSide = [], uneven = [];
  sizes.forEach((s, g) => {
    const a = Math.ceil(s / 2);
    uneven.push(s % 2 === 1);
    for (let k = 0; k < s; k++) { slotGame.push(g); slotSide.push(k < a ? 0 : 1); }
  });

  // How far an arrangement is from keeping the wishes: team-mates still
  // wanted, plus team-mates not wanted.
  function wishGap(asg) {
    let c = 0;
    for (const w of wishes) {
      let at = -1, i;
      for (i = 0; i < n; i++) if (asg[i] === w.me) { at = i; break; }
      const g = slotGame[at], sd = slotSide[at];
      let good = 0, bad = 0, mates = 0;
      for (i = 0; i < n; i++) {
        if (i === at || slotGame[i] !== g || slotSide[i] !== sd) continue;
        mates++; good += w.isWith[asg[i]]; bad += w.isAvoid[asg[i]];
      }
      const short = Math.min(w.need, mates) - good;
      c += (short > 0 ? short : 0) + bad;
    }
    return c;
  }
  function cost(asg) {
    let c = wishes.length ? W_WISH * wishGap(asg) : 0;
    for (let i = 0; i < n; i++) {
      const p = asg[i], g = slotGame[i], sd = slotSide[i];
      c += WEIGHTS.pitch * (2 * P[p * PW + Math.min(g, PW - 1)] + 1);
      if (uneven[g]) {
        const d = sd === 0 ? 1 : -1, v = ADV[p];
        c += WEIGHTS.adv * ((v + d) * (v + d) - v * v) + WEIGHTS.uneven * (2 * UNE[p] + 1);
      }
      for (let j = i + 1; j < n && slotGame[j] === g; j++) {
        const q = asg[j];
        c += slotSide[j] === sd ? WEIGHTS.mate * (2 * M[p * n + q] + 1) : WEIGHTS.opp * (2 * O[p * n + q] + 1);
      }
    }
    return c;
  }
  function descend(asg) {
    let cur = cost(asg);
    for (;;) {
      let bestD = -1e-9, bi = -1, bj = -1;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (slotGame[i] === slotGame[j] && slotSide[i] === slotSide[j]) continue;
          const t = asg[i]; asg[i] = asg[j]; asg[j] = t;
          const dlt = cost(asg) - cur;
          asg[j] = asg[i]; asg[i] = t;
          if (dlt < bestD) { bestD = dlt; bi = i; bj = j; }
        }
      }
      if (bi < 0) return cur;
      const s = asg[bi]; asg[bi] = asg[bj]; asg[bj] = s;
      cur += bestD;
    }
  }

  const order = ids.map((_, i) => i);
  const out = [];
  for (let r = 0; r < R; r++) {
    let best = null, bestCost = Infinity;
    // With wishes to keep, try a few more starting points if the best so far still misses one.
    for (let k = 0; k < RESTARTS || (wishes.length && k < RESTARTS * 4 && bestCost >= W_WISH); k++) {
      const asg = shuffle(order, rand);
      const c = descend(asg);
      if (c < bestCost) { bestCost = c; best = asg.slice(); }
    }
    const games = sizes.map(() => ({ a: [], b: [] }));
    best.forEach((p, slot) => { games[slotGame[slot]][slotSide[slot] === 0 ? "a" : "b"].push(ids[p]); });
    // Keep each player in the bib they wore last round where the draw allows.
    games.forEach((gm, g) => {
      const ca = bibFor(g, 0), cb = bibFor(g, 1);
      let keep = 0, flip = 0;
      gm.a.forEach((id) => { const s = lastBib[idx[id]]; if (s === ca) keep++; else if (s === cb) flip++; });
      gm.b.forEach((id) => { const s = lastBib[idx[id]]; if (s === cb) keep++; else if (s === ca) flip++; });
      if (flip > keep) { const t = gm.a; gm.a = gm.b; gm.b = t; }
    });
    const round = { games };
    commit(round);
    setLastSide(round);
    out.push(round);
  }
  return out;
}

// The deck's table for exactly 12, 16 or 24: ids[0] is number 1, and so on.
export function deckRounds(ids) {
  const table = DECK[ids.length];
  if (!table) return null;
  return table.map((rd) => ({ games: rd.map((gm) => ({ a: gm[0].map((k) => ids[k - 1]), b: gm[1].map((k) => ids[k - 1]) })) }));
}

/* ---------- scoring: win 3, draw 1, loss 0 ---------- */
export const resKey = (r, g) => `${r}_${g}`;
export const isRes = (v) => v === "A" || v === "B" || v === "D";
export function gamePoints(res, side) {
  if (res === "D") return 1;
  if (res === "A") return side === "a" ? 3 : 0;
  if (res === "B") return side === "b" ? 3 : 0;
  return null;
}
export const roundPlayers = (round) => ((round && round.games) || []).flatMap((gm) => [...(gm.a || []), ...(gm.b || [])]);
export const dayPlayers = (day) => [...new Set(((day && day.rounds) || []).flatMap(roundPlayers))];

// id -> { r: [points per round | null (no result yet) | undefined (not in that round)], total, played, w, d, l }
export function dayTable(day) {
  const rounds = (day && day.rounds) || [], results = (day && day.results) || {}, per = {};
  rounds.forEach((rd, r) => {
    (rd.games || []).forEach((gm, g) => {
      const res = results[resKey(r, g)];
      [["a", gm.a], ["b", gm.b]].forEach(([side, list]) => {
        (list || []).forEach((id) => {
          const row = per[id] || (per[id] = { r: new Array(rounds.length), total: 0, played: 0, w: 0, d: 0, l: 0 });
          const pts = gamePoints(res, side);
          row.r[r] = pts;
          if (pts !== null) {
            row.total += pts; row.played++;
            if (pts === 3) row.w++; else if (pts === 1) row.d++; else row.l++;
          }
        });
      });
    });
  });
  return per;
}
// "todo" (no result), "part" or "done" (every game has one).
export function roundStatus(day, r) {
  const rd = ((day && day.rounds) || [])[r];
  if (!rd) return "todo";
  const results = day.results || {}, total = (rd.games || []).length;
  let done = 0;
  for (let g = 0; g < total; g++) if (isRes(results[resKey(r, g)])) done++;
  return done === 0 ? "todo" : done === total ? "done" : "part";
}
export function resultCount(day) {
  let c = 0;
  ((day && day.rounds) || []).forEach((rd, r) => (rd.games || []).forEach((_, g) => { if (isRes((day.results || {})[resKey(r, g)])) c++; }));
  return c;
}
// The first round after the last one with a result: where a re-draw may start.
export function firstFreeRound(day) {
  let last = -1;
  ((day && day.rounds) || []).forEach((_, r) => { if (roundStatus(day, r) !== "todo") last = r; });
  return last + 1;
}
// Equal totals share a place: 1, 2, 2, 4. The deck names no tie-breaker, so none is applied.
export function rank(rows) {
  const sorted = rows.slice().sort((x, y) => y.total - x.total || String(x.name).localeCompare(String(y.name), undefined, { sensitivity: "base" }));
  sorted.forEach((row, i) => { row.pos = i > 0 && sorted[i - 1].total === row.total ? sorted[i - 1].pos : i + 1; });
  return sorted;
}
export const sortDays = (list) => list.slice().sort((x, y) => String(x.dateISO || "").localeCompare(String(y.dateISO || "")) || (x.createdAt || 0) - (y.createdAt || 0));

// The team's days, oldest first.
export const unityDays = (data) => sortDays((Array.isArray(data?.unity?.days) ? data.unity.days : []).filter((d) => d && Array.isArray(d.rounds)));
// The day on one training: the one made on it, else one brought in for that date.
export function dayFor(data, sessionId, occ) {
  const on = unityDays(data).filter((d) => d.dateISO === occ);
  return on.find((d) => d.sessionId === sessionId) || on.find((d) => !d.sessionId) || null;
}
// Rounds that were actually played (at least one result in) on every day but
// one, oldest first. Handed to makeRounds as history, a new day favours kids
// who have not been team-mates yet.
export function playedRounds(days, exceptId) {
  return sortDays(days).filter((d) => d && d.id !== exceptId).flatMap((d) => (d.rounds || []).filter((_, r) => roundStatus(d, r) !== "todo"));
}
// The running total: one column per day that has at least one result.
export function seasonTable(days) {
  const cols = sortDays(days).filter((d) => resultCount(d) > 0), per = {};
  cols.forEach((d) => {
    const t = dayTable(d);
    Object.keys(t).forEach((id) => {
      const row = per[id] || (per[id] = { s: {}, total: 0, days: 0 });
      row.s[d.id] = t[id].total; row.total += t[id].total; row.days++;
    });
  });
  return { cols, per };
}

/* ---------- bibs: each game keeps two bib colours for the whole day ---------- */
export const BIBS = { blue: "Blue", green: "Green", white: "White", orange: "Orange", yellow: "Yellow", red: "Red", navy: "Navy" };
// Navy only labels a day made before bibs could be chosen.
export const BIB_CHOICES = ["blue", "green", "white", "orange", "yellow", "red"];
const BIB_DEFAULT = [{ a: "blue", b: "green" }, { a: "white", b: "orange" }, { a: "yellow", b: "red" }];
export const defaultBibs = (n) => Array.from({ length: n }, (_, g) => ({ ...BIB_DEFAULT[g % BIB_DEFAULT.length] }));
export function bibKey(day, g, side) {
  if (!Array.isArray(day?.bibs)) return side === "a" ? "red" : "navy";
  const v = day.bibs[g]?.[side];
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(BIBS, v) ? v : defaultBibs(g + 1)[g][side];
}
export const gamesIn = (day) => Math.max(0, ...((day && day.rounds) || []).map((rd) => (rd.games || []).length));
export const dayBibs = (day) => Array.from({ length: gamesIn(day) }, (_, g) => ({ a: bibKey(day, g, "a"), b: bibKey(day, g, "b") }));
// A new day starts from the bibs picked this time, else the last day's, else the six colours in pairs.
export function setupBibs(n, picked, days) {
  const last = sortDays(days || []).reverse().find((d) => Array.isArray(d.bibs) && d.bibs.length);
  const src = picked || last?.bibs || [];
  return defaultBibs(n).map((d, g) => {
    const p = src[g];
    return p && BIB_CHOICES.includes(p.a) && BIB_CHOICES.includes(p.b) && p.a !== p.b ? { a: p.a, b: p.b } : d;
  });
}
// One side's colour changed; picking the other side's colour swaps the two.
export function withBib(pairs, g, side, colour) {
  const out = pairs.map((p) => ({ ...p })), pair = out[g], other = side === "a" ? "b" : "a";
  if (!pair || !BIB_CHOICES.includes(colour) || pair[side] === colour) return out;
  if (pair[other] === colour) pair[other] = pair[side];
  pair[side] = colour;
  return out;
}

/* ---------- set pairings ---------- */
// Where a set of rounds falls short of the wishes: [{ round, kid, short, bad }],
// one entry per round and wish that is not kept.
export function wishMisses(rounds, wishes) {
  const out = [];
  (rounds || []).forEach((rd, r) => {
    const here = roundPlayers(rd);
    (wishes || []).forEach((w) => {
      if (!w) return;
      const wanted = (w.with || []).filter((id) => id !== w.kid);
      const unwanted = (w.avoid || []).filter((id) => id !== w.kid && !wanted.includes(id));
      ((rd && rd.games) || []).forEach((gm) => {
        [gm.a || [], gm.b || []].forEach((side) => {
          if (!side.includes(w.kid)) return;
          const good = side.filter((id) => wanted.includes(id)).length;
          const bad = side.filter((id) => unwanted.includes(id)).length;
          const playing = wanted.filter((id) => here.includes(id)).length;
          const need = Math.min(w.need == null ? 1 : Math.max(0, w.need | 0), playing, side.length - 1);
          if (good < need || bad > 0) out.push({ round: r, kid: w.kid, short: Math.max(0, need - good), bad });
        });
      });
    });
  });
  return out;
}
const orNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`);
// A set pairing in words, with each player's name from nameOf(id).
export function pairingText(w, nameOf) {
  const parts = [], names = (w.with || []).map(nameOf), need = w.need == null ? 1 : w.need;
  if (names.length && need > 0) parts.push(`plays with ${names.length === 1 ? names[0] : `${need > 1 ? `at least ${Math.min(need, names.length)} of ` : "at least one of "}${orNames(names)}`} every round`);
  if ((w.avoid || []).length) parts.push(`is not put with ${orNames(w.avoid.map(nameOf))}`);
  return `${nameOf(w.kid)} ${parts.join(", and ")}.`;
}

/* ---------- names ---------- */
// What each player is called on the games: their first name, with the first
// letter of their last name where two share one ("Leo G", "Leo K"), and the
// whole name if that still doesn't tell them apart.
export function kidLabels(players) {
  const list = (players || []).filter((p) => p && p.id != null);
  const parts = (p) => String(p.name || "").trim().split(/\s+/).filter(Boolean);
  const first = (p) => parts(p)[0] || "Player";
  const last = (p) => String(p.surname || "").trim() || parts(p).slice(1).join(" ");
  const count = (labels) => labels.reduce((m, l) => m.set(l.toLowerCase(), (m.get(l.toLowerCase()) || 0) + 1), new Map());
  const firsts = list.map(first), n1 = count(firsts);
  const short = list.map((p, i) => (n1.get(firsts[i].toLowerCase()) > 1 && last(p) ? `${firsts[i]} ${last(p)[0].toUpperCase()}` : firsts[i]));
  const n2 = count(short);
  return Object.fromEntries(list.map((p, i) => [p.id, n2.get(short[i].toLowerCase()) > 1 && last(p) ? `${firsts[i]} ${last(p).replace(/\.$/, "")}` : short[i]]));
}

/* ---------- what the server keeps ---------- */
export const DAY_ID = /^[us][0-9]{8}-[a-z0-9]{4,8}$/;
export const isISODate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

// Rounds as sent, kept only if they are sound: every id one of `known` (a Set),
// nobody twice in a round, at least two a game with nobody alone on a side,
// and no more games or rounds than a day holds. Null when they are not.
export function cleanRounds(input, known) {
  if (!Array.isArray(input) || input.length > MAX_ROUNDS) return null;
  const out = [];
  for (const rd of input) {
    const games = rd?.games;
    if (!Array.isArray(games) || games.length < 1 || games.length > 4) return null;
    const seen = new Set(), clean = [];
    for (const gm of games) {
      const sides = [gm?.a, gm?.b];
      for (const side of sides) {
        if (!Array.isArray(side) || side.length < 1 || side.length > MAX_PLAYERS) return null;
        for (const id of side) {
          if (typeof id !== "string" || !known.has(id) || seen.has(id)) return null;
          seen.add(id);
        }
      }
      clean.push({ a: [...sides[0]], b: [...sides[1]] });
    }
    if (seen.size > MAX_PLAYERS) return null;
    out.push({ games: clean });
  }
  return out;
}
export function cleanBibs(input, games) {
  if (!Array.isArray(input)) return null;
  const ok = (v) => BIB_CHOICES.includes(v);
  return defaultBibs(games).map((d, g) => (ok(input[g]?.a) && ok(input[g]?.b) && input[g].a !== input[g].b ? { a: input[g].a, b: input[g].b } : d));
}
const cleanWishes = (input, known) => (Array.isArray(input) ? input : []).slice(0, 10).map((w) => {
  if (!w || typeof w.kid !== "string" || !known.has(w.kid)) return null;
  const ids = (list) => [...new Set((Array.isArray(list) ? list : []).filter((id) => typeof id === "string" && known.has(id) && id !== w.kid))];
  const wth = ids(w.with), avoid = ids(w.avoid).filter((id) => !wth.includes(id));
  return wth.length || avoid.length ? { kid: w.kid, with: wth, avoid, need: w.need == null ? 1 : Math.max(0, Math.min(10, w.need | 0)) } : null;
}).filter(Boolean);

// One day as the server keeps it, from what a page sent: only the keys above,
// only this team's players (`known`, a Set of ids). Null when it is not sound.
// `keepNoBibs` leaves a day from before bib colours without any (it shows Red v Navy).
export function cleanDay(input, known, { keepNoBibs = false } = {}) {
  if (!input || typeof input !== "object") return null;
  const rounds = cleanRounds(input.rounds, known);
  if (!rounds || rounds.length < 1) return null;
  const games = Math.max(...rounds.map((rd) => rd.games.length));
  const results = {};
  rounds.forEach((rd, r) => rd.games.forEach((_, g) => { const v = input.results?.[resKey(r, g)]; if (isRes(v)) results[resKey(r, g)] = v; }));
  const present = [...new Set((Array.isArray(input.present) ? input.present : []).filter((id) => typeof id === "string" && known.has(id)))];
  const mode = input.mode === "deck" ? "deck" : "mix";
  const day = { mode, pitches: Math.max(1, Math.min(4, input.pitches | 0 || games)), present: present.length ? present : roundPlayers(rounds[0]), rounds, results };
  const bibs = cleanBibs(input.bibs, games);
  if (bibs) day.bibs = bibs; else if (!keepNoBibs) day.bibs = defaultBibs(games);
  if (mode === "deck" && input.nums && typeof input.nums === "object") {
    const nums = {};
    for (const [id, v] of Object.entries(input.nums)) if (known.has(id) && Number.isInteger(v) && v > 0 && v <= MAX_PLAYERS) nums[id] = v;
    if (Object.keys(nums).length) day.nums = nums;
  }
  const wishes = cleanWishes(input.wishes, known);
  if (wishes.length) day.wishes = wishes;
  return day;
}

/* ---------- bringing days in from the page this came from ---------- */
export const UNITY_FORMAT = "footballmgr-unity-trophy";
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Each name in the file matched to one of the team's players, where exactly
// one fits: by what the games call them ("Leo G"), their first name, or their
// whole name. { oldId: playerId | "" }.
export function matchNames(oldPlayers, players) {
  const labels = kidLabels(players);
  const out = {};
  for (const [oldId, name] of Object.entries(oldPlayers || {})) {
    const want = norm(name);
    const tries = [
      (p) => norm(labels[p.id]) === want,
      (p) => norm(p.name) === want || norm(`${p.name} ${p.surname || ""}`) === want,
      (p) => norm(String(p.name || "").trim().split(/\s+/)[0]) === want,
      (p) => { const [f, ...rest] = want.split(" "); const l = rest.join(" "); return !!l && norm(String(p.name || "").trim().split(/\s+/)[0]) === f && norm(`${String(p.name || "").trim().split(/\s+/).slice(1).join(" ")} ${p.surname || ""}`).split(" ").some((w) => w && (w === l || (l.length === 1 && w[0] === l))); }
    ];
    let hit = "";
    for (const t of tries) {
      const found = (players || []).filter((p) => p && p.id != null && t(p));
      if (found.length === 1) { hit = found[0].id; break; }
      if (found.length > 1) break;
    }
    out[oldId] = want ? hit : "";
  }
  return out;
}
// A file's days with each old id swapped for the team's (`map`: oldId ->
// playerId; a name left unmatched is taken out of the games it was in). A
// game left with an empty side is dropped with its result.
export function mapDays(file, map) {
  const sessions = Array.isArray(file?.sessions) ? file.sessions : [];
  const ids = (list) => [...new Set((Array.isArray(list) ? list : []).map((id) => map[id]).filter(Boolean))];
  return sessions.filter((s) => s && isISODate(s.date) && Array.isArray(s.rounds)).map((s) => {
    const results = {}, rounds = [];
    s.rounds.forEach((rd, r) => {
      const games = [];
      (rd?.games || []).forEach((gm, g) => {
        const a = ids(gm?.a), b = ids(gm?.b).filter((id) => !a.includes(id));
        if (!a.length || !b.length) return;
        const v = s.results?.[resKey(r, g)];
        if (isRes(v)) results[resKey(rounds.length, games.length)] = v;
        games.push({ a, b });
      });
      if (games.length) rounds.push({ games });
    });
    const nums = s.nums && typeof s.nums === "object" ? Object.fromEntries(Object.entries(s.nums).filter(([id]) => map[id]).map(([id, v]) => [map[id], v])) : null;
    const wishes = (Array.isArray(s.wishes) ? s.wishes : []).filter((w) => w && map[w.kid]).map((w) => ({ kid: map[w.kid], with: ids(w.with), avoid: ids(w.avoid), need: w.need }));
    return {
      id: typeof s.id === "string" ? s.id : "", dateISO: s.date, createdAt: Number(s.createdAt) || 0, mode: s.mode, pitches: s.pitches, present: ids(s.present), rounds, results,
      ...(Array.isArray(s.bibs) ? { bibs: s.bibs } : {}), ...(nums ? { nums } : {}), ...(wishes.length ? { wishes } : {})
    };
  }).filter((d) => d.rounds.length);
}

/* ---------- words ---------- */
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateOf = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return new Date(y, m - 1, d); };
export const niceDate = (iso) => (isISODate(iso) ? `${DAYS[dateOf(iso).getDay()]} ${dateOf(iso).getDate()} ${MONTHS[dateOf(iso).getMonth()]}` : "No date");
export const shortDate = (iso) => (isISODate(iso) ? `${dateOf(iso).getDate()} ${MONTHS[dateOf(iso).getMonth()]}` : "No date");
export const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || `${one}s`)}`;
// The leaderboard as text, for a message to whoever runs the trophy.
export function resultsText(title, rows) {
  return [title, ...rows.map((row) => `${row.pos}. ${row.name} ${row.total}`), "Win 3, draw 1, loss 0. Level on points share a place."].join("\n");
}
