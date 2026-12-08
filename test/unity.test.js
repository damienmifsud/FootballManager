import { describe, it, expect } from "vitest";
import {
  layoutFor, layoutLabel, maxPitches, defaultPitches, makeRounds, deckRounds, DECK, hasDeck, roundPlayers, dayTable, roundStatus, resultCount,
  firstFreeRound, rank, seasonTable, playedRounds, dayFor, unityDays, bibKey, dayBibs, defaultBibs, setupBibs, withBib, wishMisses, pairingText,
  kidLabels, cleanDay, cleanRounds, cleanBibs, matchNames, mapDays, resultsText, DAY_ID, MAX_ROUNDS
} from "@/lib/unity";

// The Unity Trophy's own rules (lib/unity.js): how a headcount is split over
// the pitches, the draw, the scoring and leaderboards, bibs, what the server
// keeps of a day, and bringing days in from the page this came from.
const ids = (n) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, "0")}`);
const mates = (rounds) => {
  const seen = new Map();
  rounds.forEach((rd) => rd.games.forEach((gm) => [gm.a, gm.b].forEach((side) => side.forEach((x, i) => side.slice(i + 1).forEach((y) => {
    const k = [x, y].sort().join("+"); seen.set(k, (seen.get(k) || 0) + 1);
  })))));
  return seen;
};

describe("how many games, and how big", () => {
  it("everyone plays: the sizes add up, no game is under four, and they are as even as the number allows", () => {
    for (let n = 4; n <= 26; n++) {
      for (let p = 1; p <= maxPitches(n); p++) {
        const sizes = layoutFor(n, p);
        expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
        expect(sizes.length).toBe(p);
        if (p > 1) expect(Math.min(...sizes)).toBeGreaterThanOrEqual(4);
        // At most one uneven game when the headcount is odd, none when it is even (two games of odd size aside).
        expect(sizes.filter((s) => s % 2).length % 2).toBe(n % 2);
      }
    }
  });
  it("19 on three pitches is 4v3, 3v3 and 3v3; 16 is 3v3, 3v3 and 2v2; 12 on two is 3v3 twice", () => {
    expect(layoutLabel(layoutFor(19, 3))).toBe("4v3 · 3v3 · 3v3");
    expect(layoutLabel(layoutFor(16, 3))).toBe("3v3 · 3v3 · 2v2");
    expect(layoutLabel(layoutFor(12, 2))).toBe("3v3 · 3v3");
    expect(defaultPitches(19)).toBe(3);
    expect(defaultPitches(12)).toBe(2);
    expect(layoutFor(19, 9)).toHaveLength(4); // never more pitches than fours
  });
});

describe("the draw", () => {
  it("puts every player in exactly one game each round, for every headcount and pitch count", () => {
    for (let n = 4; n <= 20; n++) {
      for (let p = 1; p <= maxPitches(n); p++) {
        const rounds = makeRounds({ ids: ids(n), pitches: p, rounds: 3, seed: n * 10 + p });
        expect(rounds).toHaveLength(3);
        for (const rd of rounds) {
          expect(rd.games).toHaveLength(p);
          expect(roundPlayers(rd).slice().sort()).toEqual(ids(n));
          for (const gm of rd.games) expect(Math.abs(gm.a.length - gm.b.length)).toBeLessThanOrEqual(1);
        }
      }
    }
  });
  it("is the same for the same seed, and different for another", () => {
    const a = makeRounds({ ids: ids(16), rounds: 4, seed: 7 }), b = makeRounds({ ids: ids(16), rounds: 4, seed: 7 }), c = makeRounds({ ids: ids(16), rounds: 4, seed: 8 });
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
  it("mixes: with 19 over five rounds few pairs are team-mates twice, and each kid gets about eleven different ones", () => {
    const rounds = makeRounds({ ids: ids(19), pitches: 3, rounds: 5, seed: 3 });
    const m = mates(rounds);
    expect([...m.values()].filter((v) => v > 1).length).toBeLessThanOrEqual(8);
    const per = ids(19).map((id) => [...m.keys()].filter((k) => k.split("+").includes(id)).length);
    expect(Math.min(...per)).toBeGreaterThanOrEqual(9);
  });
  it("carries on from the rounds already played: a new day favours kids who haven't been team-mates", () => {
    const first = makeRounds({ ids: ids(12), pitches: 2, rounds: 3, seed: 1 });
    const before = mates(first);
    const next = makeRounds({ ids: ids(12), pitches: 2, rounds: 1, seed: 2, history: first });
    const repeats = [...mates(next).keys()].filter((k) => before.has(k)).length;
    const blind = makeRounds({ ids: ids(12), pitches: 2, rounds: 1, seed: 2 });
    expect(repeats).toBeLessThanOrEqual([...mates(blind).keys()].filter((k) => before.has(k)).length);
    expect(repeats).toBeLessThanOrEqual(4);
  });
  it("a reshuffle that counts the round it replaces always gives different teams", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const [rd] = makeRounds({ ids: ids(12), pitches: 2, rounds: 1, seed });
      const [fresh] = makeRounds({ ids: roundPlayers(rd), pitches: 2, rounds: 1, seed: seed + 100, history: [rd], prev: null });
      const sides = (r) => r.games.flatMap((gm) => [gm.a, gm.b]).map((s) => s.slice().sort().join()).sort();
      expect(sides(fresh)).not.toEqual(sides(rd));
    }
  });
  it("shares the extra-player side around when a game is uneven", () => {
    const rounds = makeRounds({ ids: ids(7), pitches: 1, rounds: 6, seed: 5 });
    const big = Object.fromEntries(ids(7).map((id) => [id, 0]));
    rounds.forEach((rd) => { const gm = rd.games[0]; (gm.a.length > gm.b.length ? gm.a : gm.b).forEach((id) => { big[id]++; }); });
    expect(Math.max(...Object.values(big)) - Math.min(...Object.values(big))).toBeLessThanOrEqual(2);
  });
  it("bib colours never change who plays with whom, only which side is which", () => {
    const plain = makeRounds({ ids: ids(16), rounds: 4, seed: 11 }), bibbed = makeRounds({ ids: ids(16), rounds: 4, seed: 11, bibs: defaultBibs(3) });
    const sides = (rounds) => rounds.map((rd) => rd.games.map((gm) => [gm.a.slice().sort().join(), gm.b.slice().sort().join()].sort()));
    expect(sides(bibbed)).toEqual(sides(plain));
  });
  it("keeps a set pairing in every round, with whoever of the wanted kids is there", () => {
    const wish = { kid: "p01", with: ["p02", "p03", "p04"], avoid: ["p05", "p06", "p07", "p08"], need: 1 };
    for (const n of [12, 15, 19]) {
      const rounds = makeRounds({ ids: ids(n), rounds: 5, seed: n, wishes: [wish] });
      expect(wishMisses(rounds, [wish])).toEqual([]);
    }
    // Without the wish, the same draw breaks it somewhere.
    expect(wishMisses(makeRounds({ ids: ids(19), rounds: 5, seed: 19 }), [wish]).length).toBeGreaterThan(0);
    expect(pairingText(wish, (id) => id.toUpperCase())).toBe("P01 plays with at least one of P02, P03 or P04 every round, and is not put with P05, P06, P07 or P08.");
  });
  it("the deck's tables are sound: every number once a round, for 12, 16 and 24", () => {
    for (const n of [12, 16, 24]) {
      expect(hasDeck(n)).toBe(true);
      const rounds = deckRounds(ids(n));
      expect(rounds).toHaveLength(6);
      for (const rd of rounds) expect(roundPlayers(rd).slice().sort()).toEqual(ids(n));
      expect(DECK[n][0][0][0][0]).toBe(1);
    }
    expect(deckRounds(ids(13))).toBeNull();
  });
});

const DAY = () => ({
  id: "u20270112-aaaaa", dateISO: "2027-01-12", createdAt: 1, mode: "mix", pitches: 1, present: ["a", "b", "c", "d"],
  rounds: [{ games: [{ a: ["a", "b"], b: ["c", "d"] }] }, { games: [{ a: ["a", "c"], b: ["b", "d"] }] }, { games: [{ a: ["a", "d"], b: ["b", "c"] }] }],
  results: { "0_0": "A", "1_0": "D" }, bibs: [{ a: "orange", b: "blue" }]
});

describe("scoring and the leaderboards", () => {
  it("win 3, draw 1, loss 0, each player their own; a round with no result counts nothing", () => {
    const t = dayTable(DAY());
    expect(t.a).toMatchObject({ total: 4, played: 2, w: 1, d: 1, l: 0, r: [3, 1, null] });
    expect(t.d).toMatchObject({ total: 1, played: 2, w: 0, d: 1, l: 1, r: [0, 1, null] });
    expect(resultCount(DAY())).toBe(2);
    expect([0, 1, 2].map((r) => roundStatus(DAY(), r))).toEqual(["done", "done", "todo"]);
    expect(firstFreeRound(DAY())).toBe(2);
  });
  it("level on points share a place: 1, 1, 3, 3", () => {
    const t = dayTable(DAY());
    const rows = rank(Object.keys(t).map((id) => ({ id, name: id, total: t[id].total })));
    expect(rows.map((x) => [x.name, x.total, x.pos])).toEqual([["a", 4, 1], ["b", 4, 1], ["c", 1, 3], ["d", 1, 3]]);
    expect(resultsText("Unity Trophy, Tue 12 Jan", rows)).toBe("Unity Trophy, Tue 12 Jan\n1. a 4\n1. b 4\n3. c 1\n3. d 1\nWin 3, draw 1, loss 0. Level on points share a place.");
  });
  it("the running total has a column for each day with a result, and a blank for a day a kid missed", () => {
    const later = { ...DAY(), id: "u20270119-bbbbb", dateISO: "2027-01-19", rounds: [{ games: [{ a: ["a", "e"], b: ["c", "d"] }] }], results: { "0_0": "B" } };
    const unplayed = { ...DAY(), id: "u20270126-ccccc", dateISO: "2027-01-26", results: {} };
    const { cols, per } = seasonTable([later, unplayed, DAY()]);
    expect(cols.map((c) => c.id)).toEqual(["u20270112-aaaaa", "u20270119-bbbbb"]);
    expect(per.a).toEqual({ s: { "u20270112-aaaaa": 4, "u20270119-bbbbb": 0 }, total: 4, days: 2 });
    expect(per.b.s).toEqual({ "u20270112-aaaaa": 4 });
    expect(per.c.total).toBe(4);
    // Only rounds with a result are remembered by the next draw.
    expect(playedRounds([later, unplayed, DAY()], "u20270119-bbbbb")).toHaveLength(2);
  });
  it("finds a training's day: the one made on it, else one brought in for that date", () => {
    const made = { ...DAY(), sessionId: "tue" }, brought = { ...DAY(), id: "s20270112-zzzzz" };
    expect(dayFor({ unity: { days: [brought, made] } }, "tue", "2027-01-12").id).toBe(made.id);
    expect(dayFor({ unity: { days: [brought] } }, "tue", "2027-01-12").id).toBe(brought.id);
    expect(dayFor({ unity: { days: [{ ...made, sessionId: "thu" }] } }, "tue", "2027-01-12")).toBeNull();
    expect(dayFor({ unity: { days: [made] } }, "tue", "2027-01-19")).toBeNull();
    expect(unityDays({})).toEqual([]);
  });
});

describe("bibs", () => {
  it("each game keeps its pair; a day from before bibs reads Red v Navy", () => {
    expect(dayBibs(DAY())).toEqual([{ a: "orange", b: "blue" }]);
    const { bibs, ...old } = DAY();
    expect([bibKey(old, 0, "a"), bibKey(old, 0, "b")]).toEqual(["red", "navy"]);
    expect(defaultBibs(4)).toEqual([{ a: "blue", b: "green" }, { a: "white", b: "orange" }, { a: "yellow", b: "red" }, { a: "blue", b: "green" }]);
  });
  it("a new day starts from the last day's bibs; picking the other side's colour swaps the two", () => {
    expect(setupBibs(2, null, [DAY()])).toEqual([{ a: "orange", b: "blue" }, { a: "white", b: "orange" }]);
    expect(setupBibs(1, [{ a: "red", b: "red" }], [])).toEqual([{ a: "blue", b: "green" }]);
    expect(withBib([{ a: "blue", b: "green" }], 0, "a", "green")).toEqual([{ a: "green", b: "blue" }]);
    expect(withBib([{ a: "blue", b: "green" }], 0, "b", "yellow")).toEqual([{ a: "blue", b: "yellow" }]);
    expect(withBib([{ a: "blue", b: "green" }], 0, "b", "navy")).toEqual([{ a: "blue", b: "green" }]);
  });
});

describe("names on the games", () => {
  it("first names, with a last initial only where two share one", () => {
    const labels = kidLabels([{ id: "1", name: "Leo", surname: "Grant" }, { id: "2", name: "Leo K." }, { id: "3", name: "Sam Smith" }, { id: "4", name: "Ollie" }]);
    expect(labels).toEqual({ 1: "Leo G", 2: "Leo K", 3: "Sam", 4: "Ollie" });
    expect(kidLabels([{ id: "1", name: "Leo", surname: "Grant" }, { id: "2", name: "Leo", surname: "Green" }])).toEqual({ 1: "Leo Grant", 2: "Leo Green" });
  });
});

describe("what the server keeps of a day", () => {
  const known = new Set(["a", "b", "c", "d", "e"]);
  it("keeps the known keys, results only for games that exist, and nothing else", () => {
    const day = cleanDay({ ...DAY(), results: { "0_0": "A", "1_0": "X", "9_0": "B" }, junk: 1, wishes: [{ kid: "a", with: ["b", "zz"], avoid: ["a"], need: 1 }] }, known);
    expect(day).toEqual({ mode: "mix", pitches: 1, present: ["a", "b", "c", "d"], rounds: DAY().rounds, results: { "0_0": "A" }, bibs: [{ a: "orange", b: "blue" }], wishes: [{ kid: "a", with: ["b"], avoid: [], need: 1 }] });
  });
  it("refuses rounds with a stranger, a player twice, an empty side or too many rounds", () => {
    expect(cleanRounds([{ games: [{ a: ["a", "zz"], b: ["c"] }] }], known)).toBeNull();
    expect(cleanRounds([{ games: [{ a: ["a", "b"], b: ["a"] }] }], known)).toBeNull();
    expect(cleanRounds([{ games: [{ a: [], b: ["a"] }] }], known)).toBeNull();
    expect(cleanRounds(Array.from({ length: MAX_ROUNDS + 1 }, () => ({ games: [{ a: ["a"], b: ["b"] }] })), known)).toBeNull();
    expect(cleanDay({ rounds: [] }, known)).toBeNull();
    expect(cleanDay(null, known)).toBeNull();
  });
  it("puts the default pair where a bib isn't one of the six, and leaves an old day without bibs only when asked", () => {
    expect(cleanBibs([{ a: "navy", b: "blue" }, { a: "red", b: "white" }], 2)).toEqual([{ a: "blue", b: "green" }, { a: "red", b: "white" }]);
    const { bibs, ...old } = DAY();
    expect(cleanDay(old, known).bibs).toEqual([{ a: "blue", b: "green" }]);
    expect("bibs" in cleanDay(old, known, { keepNoBibs: true })).toBe(false);
  });
});

describe("bringing days in from the old page", () => {
  const players = [{ id: "x1", name: "Albie" }, { id: "x2", name: "Leo", surname: "Grant" }, { id: "x3", name: "Leo", surname: "King" }, { id: "x4", name: "Teddy Jones" }, { id: "x5", name: "Sam" }, { id: "x6", name: "Sam" }];
  const file = {
    format: "footballmgr-unity-trophy", version: 1,
    players: { p01: "Albie", p11: "Leo G", p12: "Leo K", p19: "Teddy", p20: "Lilly", p21: "Sam" },
    sessions: [{ id: "s20261118-52fym", date: "2026-11-18", createdAt: 5, mode: "mix", pitches: 1, present: ["p01", "p11", "p12", "p19", "p20"],
      rounds: [{ games: [{ a: ["p01", "p11", "p20"], b: ["p12", "p19"] }] }, { games: [{ a: ["p20"], b: ["p01"] }] }], results: { "0_0": "B", "1_0": "A" } }]
  };
  it("matches each name to the one player it fits, and leaves the rest for the coach", () => {
    expect(matchNames(file.players, players)).toEqual({ p01: "x1", p11: "x2", p12: "x3", p19: "x4", p20: "", p21: "" });
  });
  it("swaps the ids, drops a name left unmatched, and drops a game left with an empty side", () => {
    const [day] = mapDays(file, matchNames(file.players, players));
    expect(day).toMatchObject({ id: "s20261118-52fym", dateISO: "2026-11-18", createdAt: 5, present: ["x1", "x2", "x3", "x4"], rounds: [{ games: [{ a: ["x1", "x2"], b: ["x3", "x4"] }] }], results: { "0_0": "B" } });
    expect(DAY_ID.test(day.id)).toBe(true);
    expect("bibs" in day).toBe(false);
    expect(dayTable(day).x3.total).toBe(3);
  });
});
