import { describe, it, expect } from "vitest";
import {
  MAX_LOG, MAX_NOTE, newLogId, matchMinute, scoreOf, sanitizeMatchLog,
  addGoal, addNote, removeEntry, sortedLog,
  ALERTS, alertBoundaries, alertsPast, alertsDue, boardNames, followPlans
} from "@/lib/liveGame";
import { timerElapsed } from "@/lib/planner";
import { computeSegments } from "@/lib/planner";

const goal = (id, t, side) => ({ id, t, kind: "goal", side, text: "" });
const note = (id, t, text) => ({ id, t, kind: "note", side: "", text });

describe("match minute and ids", () => {
  it("stamps clock seconds as minutes to one decimal, inside the game", () => {
    expect(matchMinute(0, 40)).toBe(0);
    expect(matchMinute(750, 40)).toBe(12.5);
    expect(matchMinute(754, 40)).toBe(12.6);
    expect(matchMinute(9999, 40)).toBe(40);
    expect(matchMinute(-5, 40)).toBe(0);
    expect(matchMinute(NaN, 40)).toBe(0);
  });

  it("makes ids the guard accepts, and different each time", () => {
    const a = newLogId(), b = newLogId();
    expect(a).not.toBe(b);
    expect(sanitizeMatchLog([goal(a, 1, "us")], 40)).toHaveLength(1);
  });
});

describe("the score is the goals in the log", () => {
  it("counts each side and ignores notes and junk", () => {
    expect(scoreOf([goal("a", 1, "us"), note("n", 2, "x"), goal("b", 3, "them"), goal("c", 4, "us"), null, { kind: "goal", side: "ref" }])).toEqual({ us: 2, them: 1 });
    expect(scoreOf([])).toEqual({ us: 0, them: 0 });
    expect(scoreOf("junk")).toEqual({ us: 0, them: 0 });
  });
});

describe("log edits", () => {
  it("adds goals and notes, removes by id, and returns the same array when nothing changes", () => {
    const log = [];
    const one = addGoal(log, "us", 3.2, "g1");
    expect(one).toEqual([goal("g1", 3.2, "us")]);
    expect(addGoal(one, "ref", 4, "g2")).toBe(one);
    const two = addNote(one, "  they went 3 at the back  ", 5, "n1");
    expect(two[1]).toEqual(note("n1", 5, "they went 3 at the back"));
    expect(addNote(two, "   ", 6, "n2")).toBe(two);
    expect(addNote(two, "x".repeat(500), 6, "n2")[2].text).toHaveLength(MAX_NOTE);
    expect(removeEntry(two, "g1")).toEqual([two[1]]);
    expect(removeEntry(two, "nope")).toBe(two);
    expect(scoreOf(removeEntry(two, "g1"))).toEqual({ us: 0, them: 0 });
  });

  it("stops at the cap", () => {
    const full = Array.from({ length: MAX_LOG }, (_, i) => goal("g" + i, 1, "us"));
    expect(addGoal(full, "us", 2, "extra")).toBe(full);
    expect(addNote(full, "more", 2, "extra")).toBe(full);
  });

  it("shows by match minute, earliest first, keeping logging order within a minute", () => {
    const log = [goal("b", 12, "us"), note("a", 3, "early"), goal("c", 12, "them")];
    expect(sortedLog(log).map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(log.map((e) => e.id)).toEqual(["b", "a", "c"]); // not sorted in place
  });
});

describe("sanitizeMatchLog", () => {
  it("keeps well-formed entries, known keys only, in order", () => {
    const out = sanitizeMatchLog([
      { ...goal("g1", 4, "us"), text: "Sam, left foot", pid: "p1", by: "coach@a.com" },
      { ...note("n1", 6.54, "  Press higher  "), side: "us" }
    ], 40);
    expect(out).toEqual([goal("g1", 4, "us"), note("n1", 6.5, "Press higher")]);
  });

  it("drops junk: bad kinds, sideless goals, empty notes, bad or repeated ids, bad minutes", () => {
    const out = sanitizeMatchLog([
      null, "x", 7, [],
      { id: "c1", t: 1, kind: "card", side: "us" },
      { id: "g1", t: 1, kind: "goal", side: "" },
      { id: "n1", t: 1, kind: "note", text: "   " },
      { id: "n2", t: 1, kind: "note", text: 42 },
      { id: "has space", t: 1, kind: "goal", side: "us" },
      { id: "x".repeat(25), t: 1, kind: "goal", side: "us" },
      { t: 1, kind: "goal", side: "us" },
      { id: "g2", t: "5", kind: "goal", side: "us" },
      { id: "g3", t: NaN, kind: "goal", side: "us" },
      goal("ok", 2, "them"),
      goal("ok", 3, "us")
    ], 40);
    expect(out).toEqual([goal("ok", 2, "them")]);
  });

  it("clamps the minute to the game, or to 120 when the length is unknown", () => {
    expect(sanitizeMatchLog([goal("a", 55, "us"), goal("b", -3, "us")], 40).map((e) => e.t)).toEqual([40, 0]);
    expect(sanitizeMatchLog([goal("a", 500, "us")], undefined)[0].t).toBe(120);
    expect(sanitizeMatchLog([goal("a", 500, "us")], 9999)[0].t).toBe(120);
  });

  it("caps the list and the note, and is [] for anything that isn't a list", () => {
    const many = Array.from({ length: MAX_LOG + 50 }, (_, i) => goal("g" + i, 1, "us"));
    expect(sanitizeMatchLog(many, 40)).toHaveLength(MAX_LOG);
    expect(sanitizeMatchLog([note("n", 1, "y".repeat(400))], 40)[0].text).toHaveLength(MAX_NOTE);
    for (const junk of [null, undefined, "log", {}, 5]) expect(sanitizeMatchLog(junk, 40)).toEqual([]);
  });
});

describe("the alarm schedule", () => {
  // 40' in two halves, subs every 10': blocks end at 10', 20' (half-time), 30', 40' (full time).
  const B = alertBoundaries(computeSegments(40, 2, [10, 30]), 40);

  it("hangs an alert off the end of every block, the last being full time", () => {
    expect(B).toEqual([{ at: 600, ft: false }, { at: 1200, ft: false }, { at: 1800, ft: false }, { at: 2400, ft: true }]);
    // A change at 13.3' is a whole number of seconds.
    expect(alertBoundaries(computeSegments(40, 1, [13.3]), 40)[0].at).toBe(798);
  });

  it("carries GameDay's three sounds", () => {
    expect(ALERTS.warn).toMatchObject({ n: 2, f: 1175 });
    expect(ALERTS.change).toMatchObject({ n: 3, f: 1480 });
    expect(ALERTS.ft).toMatchObject({ n: 3, f: 932, vibrate: [500, 200, 500, 200, 500] });
  });

  it("warns once in the 30 seconds before a change, then sounds the change once", () => {
    const fired = new Set();
    const step = (prev, now) => { const r = alertsDue(prev, now, B, fired); r.mark.forEach((k) => fired.add(k)); return r.play; };
    expect(step(560, 569.5)).toBeNull();
    expect(step(569.5, 570)).toBe("warn");
    expect(step(570, 570.5)).toBeNull();      // not again
    expect(step(599.5, 600)).toBe("change");
    expect(step(600, 600.5)).toBeNull();
    expect(step(1169, 1171)).toBe("warn");    // half-time gets one too
  });

  it("sounds the siren at full time, with a warning before it", () => {
    const fired = new Set();
    const step = (prev, now) => { const r = alertsDue(prev, now, B, fired); r.mark.forEach((k) => fired.add(k)); return r.play; };
    expect(step(2369, 2371)).toBe("warn");
    expect(step(2399.5, 2400)).toBe("ft");
    expect(step(2400, 2400)).toBeNull();
  });

  it("a jump over a boundary (a +1' nudge, or a phone that slept) sounds the change and skips its warning", () => {
    const fired = new Set();
    const r = alertsDue(550, 610, B, fired);
    expect(r.play).toBe("change");
    expect(r.mark).toEqual(expect.arrayContaining(["hit-600", "warn-600"]));
    // Several at once: one alert, full time winning.
    expect(alertsDue(1700, 2400, B, new Set()).play).toBe("ft");
  });

  it("never replays: a fired key stays fired, a clock that isn't moving forward sounds nothing", () => {
    const fired = new Set(["hit-600", "warn-600"]);
    expect(alertsDue(590, 601, B, fired).play).toBeNull();   // re-crossed after a -1' nudge
    expect(alertsDue(600, 600, B, new Set()).play).toBeNull();
    expect(alertsDue(700, 640, B, new Set()).play).toBeNull();
  });

  it("no warning for a change in the first 45 seconds", () => {
    const early = [{ at: 30, ft: false }, { at: 600, ft: true }];
    expect(alertsDue(1, 5, early, new Set()).play).toBeNull();
    expect(alertsDue(29, 30, early, new Set()).play).toBe("change");
  });

  it("opening on a running clock treats what has already gone as fired", () => {
    expect(alertsPast(0, B)).toEqual([]);
    expect(alertsPast(580, B)).toEqual(["warn-600"]);
    expect(alertsPast(1300, B)).toEqual(["hit-600", "warn-600", "hit-1200", "warn-1200"]);
    const fired = new Set(alertsPast(2400, B));
    expect(alertsDue(2399, 2400, B, fired).play).toBeNull();  // opened after full time: no siren
  });
});

describe("the siren at full time for an odd game length", () => {
  // 33.3 x 60 is 1997.9999999999998 in floating point: the clock stops a hair
  // under the whole second the boundary sits on.
  it.each([16.4, 33.3, 64.1, 68.1, 40, 45.5])("a %s' game still gets its siren", (len) => {
    const B = alertBoundaries(computeSegments(len, 1, []), len);
    const cap = timerElapsed({ running: false, elapsed: len * 60 }, len);
    expect(alertsDue(cap - 0.5, cap, B, new Set()).play).toBe("ft");
    // And opening on that finished clock replays nothing.
    expect(alertsDue(cap - 0.5, cap, B, new Set(alertsPast(cap, B))).play).toBeNull();
  });
});

describe("board names", () => {
  it("first names, unless two in the squad share one: then a first name and an initial, never a surname", () => {
    const names = boardNames([
      { id: "a", name: "Leo K." }, { id: "b", name: "Leo M." }, { id: "c", name: "Sam Smith" }, { id: "d", name: "" }
    ]);
    expect(names).toEqual({ a: "Leo K.", b: "Leo M.", c: "Sam", d: "?" });
    expect(boardNames([{ id: "a", name: "Leo Park" }, { id: "b", name: "leo van der Marsh" }, { id: "c", name: "Leo" }]))
      .toEqual({ a: "Leo P.", b: "leo M.", c: "Leo" });
  });

  it("two who still read the same get their shirt numbers; a tag after the name is not an initial", () => {
    expect(boardNames([{ id: "a", name: "Leo Kelly", number: "2" }, { id: "b", name: "Leo King", number: "3" }, { id: "c", name: "Sam Smith", number: "1" }]))
      .toEqual({ a: "Leo K. (2)", b: "Leo K. (3)", c: "Sam" });
    // The coach's own way of telling them apart collapses to the same initial too.
    expect(boardNames([{ id: "a", name: "Leo Ke.", number: "2" }, { id: "b", name: "Leo Ki.", number: "" }]))
      .toEqual({ a: "Leo K. (2)", b: "Leo K." });
    expect(boardNames([{ id: "a", name: "Leo K. (GK)", number: "4" }, { id: "b", name: "Leo M. \u{1F9E4}", number: "5" }, { id: "c", name: "Leo (sub)" }]))
      .toEqual({ a: "Leo K.", b: "Leo M.", c: "Leo" });
  });
});

describe("followPlans: what a parent's copy takes from a fresh one", () => {
  const local = () => ({
    team: { name: "A", parentsSee: { liveScore: true } },
    players: [{ id: "p1" }],
    fixtures: [
      { id: "f1", availability: { p1: { status: "in" } }, plan: { score: { us: 0, them: 0 }, updatedAt: 1 } },
      { id: "f2", plan: { updatedAt: 1 } },
      { id: "f3" }
    ]
  });

  it("takes each game's plan and nothing else", () => {
    const mine = local();
    const fresh = { team: { name: "CHANGED", parentsSee: { liveScore: true } }, players: [],
      fixtures: [{ id: "f1", availability: {}, us: 9, plan: { score: { us: 2, them: 1 }, updatedAt: 5 } }, { id: "f2", plan: { updatedAt: 1 } }, { id: "f3" }, { id: "new" }] };
    const out = followPlans(mine, fresh);
    expect(out.fixtures[0]).toEqual({ id: "f1", availability: { p1: { status: "in" } }, plan: { score: { us: 2, them: 1 }, updatedAt: 5 } });
    expect(out.fixtures[1]).toBe(mine.fixtures[1]); // untouched game: same object
    expect(out.fixtures).toHaveLength(3);
    expect(out.team.name).toBe("A");
    expect(out.players).toBe(mine.players);
  });

  it("drops a plan the server has stopped sending, and follows the switches", () => {
    const mine = local();
    const fresh = { team: { parentsSee: { liveScore: false } }, fixtures: [{ id: "f1" }, { id: "f2", plan: { updatedAt: 1 } }] };
    const out = followPlans(mine, fresh);
    expect("plan" in out.fixtures[0]).toBe(false);
    expect(out.fixtures[0].availability).toEqual({ p1: { status: "in" } });
    expect(out.team).toEqual({ name: "A", parentsSee: { liveScore: false } });
  });

  it("adds players who joined the squad since, touching nobody already there, and takes the competition squads", () => {
    const mine = { ...local(), competitionSquads: { cup: ["p1"] } };
    const fresh = { ...JSON.parse(JSON.stringify(mine)), players: [{ id: "p1", name: "CHANGED" }, { id: "p9", name: "Fill-in" }], competitionSquads: { cup: ["p1", "p9"] } };
    const out = followPlans(mine, fresh);
    expect(out.players).toEqual([{ id: "p1" }, { id: "p9", name: "Fill-in" }]);
    expect(out.players[0]).toBe(mine.players[0]);
    expect(out.competitionSquads).toEqual({ cup: ["p1", "p9"] });
    expect(out.fixtures).toEqual(mine.fixtures);
    // Squads the server no longer sends go; players are never removed.
    const gone = followPlans(mine, { ...JSON.parse(JSON.stringify(mine)), players: [], competitionSquads: undefined });
    expect("competitionSquads" in gone).toBe(false);
    expect(gone.players).toBe(mine.players);
  });

  it("is the same object when nothing changed, and tolerates junk", () => {
    const mine = local();
    expect(followPlans(mine, JSON.parse(JSON.stringify(mine)))).toBe(mine);
    for (const junk of [null, undefined, {}, { fixtures: "x" }, "nope"]) expect(followPlans(mine, junk)).toBe(mine);
    expect(followPlans(null, mine)).toBeNull();
  });
});
