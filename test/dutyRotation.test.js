import { describe, it, expect } from "vitest";
import { autoAssign, squadOrder, standIn, handOnForOut, withDuty, keeperPer, sanitizeDutyModes, dutySlots, slotPeriodName, keepersKey, keeperPatch } from "@/lib/dutyRotation";
import { dutyMessages, familyEmails, coachEmails } from "@/lib/dutyNotify";

// Made-up squad: shirt numbers out of list order, one with no number.
const P = [
  { id: "c", name: "Cara", number: 3, guardians: [{ name: "Cara's mum", email: "cara.mum@example.test" }] },
  { id: "a", name: "Abe", number: 1, guardians: [{ name: "Abe's dad", email: "abe.dad@example.test" }] },
  { id: "z", name: "Zed" },
  { id: "b", name: "Bea", number: 2, parentEmails: ["bea.home@example.test"] }
];
const game = (id, dateISO, extra = {}) => ({ id, dateISO, opponent: "Rovers", ...extra });
const doc = (fixtures, extra = {}) => ({ team: { name: "Test FC", features: { fruitDuty: true, gkDuty: true, jerseyDuty: true } }, players: P, fixtures, ...extra });
const ids = (fs) => fs.map((f) => f.id);

describe("squad order", () => {
  it("is shirt-number order, players with no number last", () => {
    expect(squadOrder(P).map((p) => p.id)).toEqual(["a", "b", "c", "z"]);
  });
});

describe("autoAssign", () => {
  it("fills every empty game in squad order and wraps round", () => {
    const fs = [1, 2, 3, 4, 5, 6].map((n) => game(`g${n}`, `2027-04-0${n}`));
    const got = autoAssign(doc(fs), "fruit", ids(fs));
    expect(got.map((x) => x.playerId)).toEqual(["a", "b", "c", "z", "a", "b"]);
  });

  it("keeps slots already taken and carries on after them", () => {
    const fs = [game("g1", "2027-04-01", { fruit: "c" }), game("g2", "2027-04-02"), game("g3", "2027-04-03")];
    const got = autoAssign(doc(fs), "fruit", ids(fs));
    expect(got).toEqual([{ fixtureId: "g2", playerId: "z" }, { fixtureId: "g3", playerId: "a" }]);
  });

  it("starts after whoever had the duty in an earlier game it isn't filling", () => {
    const fs = [game("old", "2027-03-01", { fruit: "b" }), game("g1", "2027-04-01")];
    expect(autoAssign(doc(fs), "fruit", ["g1"])).toEqual([{ fixtureId: "g1", playerId: "c" }]);
  });

  it("skips a player who replied Out, a guest outside their dates, and anyone not in the game's squad", () => {
    const players = [...P, { id: "g", name: "Guest", number: 0, guest: true, fromISO: "2027-06-01" }];
    const fs = [game("g1", "2027-04-01", { availability: { a: { status: "out" } } }), game("g2", "2027-04-02", { comp: "cup" })];
    const d = doc(fs, { players, competitionSquads: { cup: ["c", "z"] } });
    expect(autoAssign(d, "fruit", ids(fs))).toEqual([{ fixtureId: "g1", playerId: "b" }, { fixtureId: "g2", playerId: "c" }]);
  });

  it("passes over a player already ahead on turns once (brought forward earlier)", () => {
    // z stood in early at g1; the rotation then runs a, b, c, and z waits.
    const fs = [game("g1", "2027-04-01", { fruit: "z" }), game("g2", "2027-04-02", { fruit: "a" }), game("g3", "2027-04-03"), game("g4", "2027-04-04"), game("g5", "2027-04-05"), game("g6", "2027-04-06")];
    const got = autoAssign(doc(fs), "fruit", ids(fs));
    expect(got.map((x) => x.playerId)).toEqual(["b", "c", "z", "a"]);
  });

  it("leaves out cancelled games and returns nothing with no squad", () => {
    const fs = [game("g1", "2027-04-01", { status: "cancelled" })];
    expect(autoAssign(doc(fs), "fruit", ids(fs))).toEqual([]);
    expect(autoAssign(doc([game("g1", "2027-04-01")], { players: [] }), "fruit", ["g1"])).toEqual([]);
  });
});

describe("standIn: the end of the rotation, brought forward", () => {
  const TODAY = "2027-04-01";
  it("picks the player due after the last planned game, leaving every other turn as it is", () => {
    // Planned a, b, c, z, a. b replies Out for g2. After the last planned
    // turn (a) comes b, who is out; then c, who has as few turns ahead as
    // anyone (one), so c stands in. Nobody's planned game changes.
    const fs = [
      game("g1", "2027-04-02", { fruit: "a" }), game("g2", "2027-04-03", { fruit: "b", availability: { b: { status: "out" } } }),
      game("g3", "2027-04-04", { fruit: "c" }), game("g4", "2027-04-05", { fruit: "z" }), game("g5", "2027-04-06", { fruit: "a" })
    ];
    const d = doc(fs);
    expect(standIn(d, fs[1], "fruit", "b", TODAY)).toBe("c");
  });

  it("brings forward the next player not yet down for a game", () => {
    // Six players, games planned for a, b, c only. b drops out of g2: z's
    // turn (next after c) comes early; d stays where it would be.
    const players = [...P, { id: "d", name: "Dee", number: 9 }];
    const fs = [
      game("g1", "2027-04-02", { fruit: "a" }), game("g2", "2027-04-03", { fruit: "b", availability: { b: { status: "out" } } }),
      game("g3", "2027-04-04", { fruit: "c" })
    ];
    expect(standIn(doc(fs, { players }), fs[1], "fruit", "b", TODAY)).toBe("d");
  });

  it("gives '' when nobody else can", () => {
    const fs = [game("g1", "2027-04-02", { fruit: "a", availability: { a: { status: "out" }, b: { status: "out" }, c: { status: "out" }, z: { status: "out" } } })];
    expect(standIn(doc(fs), fs[0], "fruit", "a", TODAY)).toBe("");
  });
});

describe("handOnForOut", () => {
  const TODAY = "2027-04-01";
  it("moves only that player's duties on games still to come, flags them, and changes no other game", () => {
    const fs = [
      game("past", "2027-03-20", { fruit: "a" }),
      game("g1", "2027-04-02", { fruit: "a", gk: "a", jersey: "b", availability: { a: { status: "out" } } }),
      game("g2", "2027-04-09", { fruit: "b", gk: "c" }),
      game("g3", "2027-04-16", { fruit: "c", gk: "b" })
    ];
    const { data, moves } = handOnForOut(doc(fs), ["g1", "past"], "a", { todayISO: TODAY, at: 5 });
    const g1 = data.fixtures.find((f) => f.id === "g1");
    expect(moves.map((m) => m.duty).sort()).toEqual(["fruit", "gk"]);
    expect(g1.fruit).not.toBe("a");
    expect(g1.gk).not.toBe("a");
    expect(g1.jersey).toBe("b");
    expect(g1.dutyMoved.fruit).toEqual({ from: "a", to: g1.fruit, at: 5 });
    // Fruit: after c (last planned) comes z, who has no turn yet.
    expect(g1.fruit).toBe("z");
    expect(data.fixtures.find((f) => f.id === "past").fruit).toBe("a");
    expect(data.fixtures.find((f) => f.id === "g2")).toEqual(fs[2]);
    expect(data.fixtures.find((f) => f.id === "g3")).toEqual(fs[3]);
  });

  it("does nothing for a game already played or scored, or a duty that's turned off", () => {
    const fs = [game("g1", "2027-04-02", { fruit: "a", us: 1, them: 0 })];
    expect(handOnForOut(doc(fs), ["g1"], "a", { todayISO: TODAY }).moves).toEqual([]);
    const off = doc([game("g1", "2027-04-02", { jersey: "a" })]);
    off.team.features = { fruitDuty: false, gkDuty: false, jerseyDuty: false };
    expect(handOnForOut(off, ["g1"], "a", { todayISO: TODAY }).moves).toEqual([]);
  });

  it("sets the planner's block-1 keeper with the in-goal duty", () => {
    const f = game("g1", "2027-04-02", { plan: { assignments: [{ GK: "a" }, { GK: "b" }] } });
    expect(withDuty(f, "gk", "c").plan.assignments).toEqual([{ GK: "c" }, { GK: "b" }]);
    expect(withDuty(f, "fruit", "c").plan).toBe(f.plan);
  });
});

describe("the emails", () => {
  const fs = [game("g1", "2027-04-03", { time: "9:00" })];
  it("tells the new family, the family who replied Out, and the coaches", () => {
    const msgs = dutyMessages({ teamName: "Test FC", data: doc(fs), moves: [{ fixtureId: "g1", duty: "fruit", from: "a", to: "b" }], coaches: ["coach@example.test"], link: "https://example.test" });
    expect(msgs.map((m) => m.to)).toEqual([["bea.home@example.test"], ["abe.dad@example.test"], ["coach@example.test"]]);
    expect(msgs[0].subject).toMatch(/you're on fruit duty/);
    expect(msgs[0].text).toMatch(/Abe can't make the game on Sat 3 Apr at 9:00 vs Rovers/);
    expect(msgs[0].text).toMatch(/Bea's family/);
    expect(msgs[1].text).toMatch(/nothing more you need to do/);
    expect(msgs[2].text).toMatch(/moved to Bea's family/);
  });

  it("asks the coaches to pick someone when nobody could take it", () => {
    const msgs = dutyMessages({ teamName: "Test FC", data: doc(fs), moves: [{ fixtureId: "g1", duty: "gk", from: "a", to: "" }], coaches: ["coach@example.test"], link: "x" });
    expect(msgs.map((m) => m.to)).toEqual([["abe.dad@example.test"], ["coach@example.test"]]);
    expect(msgs[1].text).toMatch(/please pick someone/);
  });

  it("finds family and coach addresses, once each", () => {
    expect(familyEmails({ guardians: [{ email: "X@Example.test" }], parentEmails: ["x@example.test", "bad"] })).toEqual(["x@example.test"]);
    expect(coachEmails({ coachEmails: ["c@example.test"] }, { staff: [{ email: "C@example.test" }, { email: "m@example.test" }] })).toEqual(["c@example.test", "m@example.test"]);
  });
});

describe("duties asked of volunteers", () => {
  it("an Out reply frees the duty for the next volunteer instead of bringing someone forward", async () => {
    const { handOnForOut, sanitizeDutyModes, dutyMode } = await import("@/lib/dutyRotation");
    const d = { team: { features: { fruitDuty: true }, dutyModes: { fruit: "volunteer" } }, players: [{ id: "a", name: "Abe", number: 1 }, { id: "b", name: "Bea", number: 2 }],
      fixtures: [{ id: "g1", dateISO: "2027-04-02", fruit: "a", availability: { a: { status: "out" } } }] };
    const { data, moves } = handOnForOut(d, ["g1"], "a", { todayISO: "2027-04-01", at: 7 });
    expect(moves).toEqual([{ fixtureId: "g1", duty: "fruit", from: "a", to: "", ask: true }]);
    expect(data.fixtures[0].fruit).toBe("");
    expect(data.fixtures[0].dutyMoved.fruit).toEqual({ from: "a", to: "", at: 7, ask: true });
    expect(dutyMode(d.team, "fruit")).toBe("volunteer");
    expect(dutyMode(d.team, "gk")).toBe("auto");
    expect(sanitizeDutyModes({ gk: "volunteer", fruit: "x" }, { fruit: "auto", jersey: "nope" })).toEqual({ fruit: "auto", gk: "volunteer" });
  });

  it("the coach's email says it's open for a volunteer", async () => {
    const { dutyMessages } = await import("@/lib/dutyNotify");
    const d = { players: [{ id: "a", name: "Abe", guardians: [{ email: "abe@example.test" }] }], fixtures: [{ id: "g1", dateISO: "2027-04-03", opponent: "Rovers" }] };
    const msgs = dutyMessages({ teamName: "T", data: d, moves: [{ fixtureId: "g1", duty: "fruit", from: "a", to: "", ask: true }], coaches: ["c@example.test"], link: "x" });
    expect(msgs[0].text).toMatch(/open again for another family to volunteer/);
    expect(msgs[1].text).toMatch(/open again for a volunteer/);
  });
});

describe("messages for the WhatsApp group", () => {
  it("names who has each duty, what changed and what still needs a volunteer, and points at the app", async () => {
    const { gameDutyText, rosterText } = await import("@/lib/dutyShare");
    const d = {
      team: { name: "Test FC", features: { fruitDuty: true, gkDuty: true, jerseyDuty: false }, dutyModes: { gk: "volunteer" } },
      players: [{ id: "a", name: "Abe Stone" }, { id: "b", name: "Bea Reed" }],
      fixtures: [
        { id: "g1", round: 3, dateISO: "2027-04-03", time: "9:00", opponent: "Rovers", fruit: "b", dutyMoved: { fruit: { from: "a", to: "b", at: 1 } } },
        { id: "g2", round: 4, dateISO: "2027-04-10", opponent: "United" }
      ]
    };
    const one = gameDutyText(d, d.fixtures[0], { link: "https://example.test/t" });
    expect(one).toContain("Round 3 vs Rovers");
    expect(one).toContain("🍊 Fruit: Bea R.'s family (change: Abe S. can't make it)");
    expect(one).toContain("🧤 In goal: volunteer needed, put your hand up in the app");
    expect(one).not.toContain("Jerseys");
    expect(one.endsWith("👉 Please log in to Football MGR to reply In or Out, volunteer and see all the details:\nhttps://example.test/t")).toBe(true);
    const all = rosterText(d, d.fixtures, { link: "https://example.test/t", max: 1 });
    expect(all).toContain("Test FC duties");
    expect(all).toContain("Plus 1 more in the app.");
    expect(gameDutyText({ ...d, team: { ...d.team, dutyModes: {} } }, d.fixtures[1], {})).toContain("🍊 Fruit: to be confirmed");
  });
});

describe("the weekly availability reminder", () => {
  it("covers Monday to Sunday when sent on a Sunday, today to Sunday otherwise, and is null for an empty week", async () => {
    const { reminderWeek, weekReminderText } = await import("@/lib/dutyShare");
    expect(reminderWeek("2027-04-04")).toEqual({ fromISO: "2027-04-05", days: 7, key: "2027-04-05" }); // a Sunday
    expect(reminderWeek("2027-04-07")).toEqual({ fromISO: "2027-04-07", days: 5, key: "2027-04-05" }); // a Wednesday
    const d = { team: { name: "Test FC" }, players: [], sessions: [], fixtures: [
      { id: "g1", round: 3, dateISO: "2027-04-10", time: "9:00", opponent: "Rovers", homeAway: "H", venue: "Perry Park" },
      { id: "g2", round: 4, dateISO: "2027-04-11", opponent: "United", status: "cancelled" },
      { id: "g3", round: 5, dateISO: "2027-04-17", opponent: "City" }
    ] };
    const t = weekReminderText(d, "2027-04-04", { link: "https://example.test/t" });
    expect(t).toContain("Test FC: this week");
    expect(t).toContain("Round 3 vs Rovers (Home), Perry Park");
    expect(t).not.toContain("United");
    expect(t).not.toContain("City");
    expect(t.endsWith("https://example.test/t")).toBe(true);
    expect(weekReminderText({ ...d, fixtures: [] }, "2027-04-04", {})).toBeNull();
  });
});

// A keeper each half or third (team.dutyModes.keeper = "period"): the in-goal
// duty has a slot per period (gk, gk2, gk3), each filled and handed on like a
// duty of its own.
describe("a keeper each half or third", () => {
  const halves = { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
  const split = (fixtures, extra = {}) => doc(fixtures, {
    team: { name: "Test FC", features: { fruitDuty: true, gkDuty: true, jerseyDuty: true }, matchFormat: halves, dutyModes: { keeper: "period" }, ...extra }
  });

  it("the setting is kept with the duty modes, and one keeper a game unless set", () => {
    expect(keeperPer({})).toBe("game");
    expect(keeperPer({ dutyModes: { keeper: "period" } })).toBe("period");
    expect(sanitizeDutyModes({ keeper: "period", gk: "volunteer" }, { fruit: "volunteer" })).toEqual({ fruit: "volunteer", gk: "volunteer", keeper: "period" });
    expect(sanitizeDutyModes({ keeper: "sometimes" }, { keeper: "period" })).toEqual({ keeper: "period" });
    expect(sanitizeDutyModes({ keeper: "game" }, { keeper: "period" })).toEqual({ keeper: "game" });
  });

  it("a game has a slot per period, by its own format once planned", () => {
    const f = game("g1", "2027-04-01");
    expect(dutySlots(split([f]), f, "gk")).toEqual(["gk", "gk2"]);
    expect(dutySlots(split([f]), f, "fruit")).toEqual(["fruit"]);
    expect(dutySlots(doc([f]), f, "gk")).toEqual(["gk"]);
    const thirds = { ...f, plan: { format: { ...halves, periods: 3 } } };
    expect(dutySlots(split([thirds]), thirds, "gk")).toEqual(["gk", "gk2", "gk3"]);
    expect(slotPeriodName(split([thirds]), thirds, "gk3")).toBe("3rd third");
    expect(slotPeriodName(split([f]), f, "gk")).toBe("1st half");
    expect(slotPeriodName(doc([f]), f, "gk")).toBe("");
  });

  it("auto-assign fills each period in turn, and nobody twice in one game", () => {
    const fs = [1, 2, 3].map((n) => game(`g${n}`, `2027-04-0${n}`));
    expect(autoAssign(split(fs), "gk", ids(fs))).toEqual([
      { fixtureId: "g1", playerId: "a" }, { fixtureId: "g1", playerId: "b", slot: "gk2" },
      { fixtureId: "g2", playerId: "c" }, { fixtureId: "g2", playerId: "z", slot: "gk2" },
      { fixtureId: "g3", playerId: "a" }, { fixtureId: "g3", playerId: "b", slot: "gk2" }
    ]);
    // A slot already filled is kept and moves the rotation on; its holder isn't given the other half.
    const held = [game("g1", "2027-04-01", { gk2: "a" })];
    expect(autoAssign(split(held), "gk", ["g1"])).toEqual([{ fixtureId: "g1", playerId: "b" }]);
    // Two players for two halves: one each, never the same one twice.
    const two = { ...split([game("g1", "2027-04-01")]), players: P.slice(0, 2) };
    expect(autoAssign(two, "gk", ["g1"]).map((x) => x.playerId).sort()).toEqual(["a", "c"]);
    const one = { ...split([game("g1", "2027-04-01")]), players: P.slice(0, 1) };
    expect(autoAssign(one, "gk", ["g1"])).toEqual([{ fixtureId: "g1", playerId: "c" }]);
  });

  it("a period's keeper moves the plan's keeper for that period only", () => {
    const plan = { format: halves, subTimes: [10, 30], assignments: [{ GK: "a" }, { GK: "a" }, { GK: "a" }, { GK: "c" }] };
    const f = game("g1", "2027-04-01", { gk: "a", plan });
    // The 2nd half started with a: its blocks still on a follow, one changed by hand stays.
    expect(withDuty(f, "gk2", "b", true).plan.assignments).toEqual([{ GK: "a" }, { GK: "a" }, { GK: "b" }, { GK: "c" }]);
    expect(withDuty(f, "gk", "z", true).plan.assignments).toEqual([{ GK: "z" }, { GK: "z" }, { GK: "a" }, { GK: "c" }]);
    // One keeper a game: the first block alone, as ever.
    expect(withDuty(f, "gk", "z").plan.assignments).toEqual([{ GK: "z" }, { GK: "a" }, { GK: "a" }, { GK: "c" }]);
    // Clearing leaves the plan alone.
    expect(withDuty(f, "gk2", "", true).plan).toBe(plan);
  });

  it("an Out reply hands on the period that player held, not to the other half's keeper", () => {
    const fs = [game("g1", "2027-04-10", { gk: "a", gk2: "b" }), game("g2", "2027-04-17", { gk: "c", gk2: "z" })];
    const { data, moves } = handOnForOut(split(fs), ["g1"], "b", { todayISO: "2027-04-01", at: 5 });
    expect(moves).toEqual([{ fixtureId: "g1", duty: "gk2", from: "b", to: "c" }]);
    expect(data.fixtures[0]).toMatchObject({ gk: "a", gk2: "c", dutyMoved: { gk2: { from: "b", to: "c", at: 5 } } });
    // The email says which half.
    const msgs = dutyMessages({ teamName: "Test FC", data, moves, coaches: ["coach@example.test"], link: "https://x.test" });
    expect(msgs[0].subject).toBe("Test FC: you're on in goal for the 2nd half for Sat 10 Apr");
  });

  it("the planner's keepers travel as one key", () => {
    expect(keepersKey(["a", "", "c"])).toBe("a,,c");
    expect(keepersKey(["", ""])).toBe("");
    expect(keeperPatch("a,,c")).toEqual({ gk: "a", gk3: "c" });
    expect(keeperPatch("a")).toEqual({ gk: "a" });
    expect(keeperPatch("")).toEqual({ gk: "" });
  });
});
