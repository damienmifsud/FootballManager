import { describe, it, expect } from "vitest";
import { twinOf, sideOf, sidePlayers, usualSidePlayers, coachSide, canCoachGame, publishedGamesFor } from "@/lib/dashboardData";
import { rosterForFixture } from "@/lib/planner";
import { preserveNarrowFields } from "@/lib/protect";
import { redactForViewer } from "@/lib/visibility";

// One squad that plays as two teams: pairing two games on a day, and the
// coaches' pick of who plays in which (lib/dashboardData).
const players = [
  { id: "p1", name: "Sam", number: 1, side: "McKay" },
  { id: "p2", name: "Alex", number: 2, side: "McKain" },
  { id: "p3", name: "Milo", number: 3 },
  { id: "p4", name: "Ada", number: 4, side: "McKay" }
];
const staff = [
  { role: "Coach", name: "Kay", email: "kay@a.com", side: "McKay" },
  { role: "Coach", name: "Kain", email: "Kain@A.com", side: "McKain" },
  { role: "Manager", name: "Mo", email: "mo@a.com" }
];
const game = (over) => ({ id: "a", round: 9, dateISO: "2027-01-17", time: "09:00", opponent: "Lions", status: "upcoming", manual: true, availability: {}, ...over });
const doc = (fixtures, over = {}) => ({ team: { name: "U9", sides: ["McKay", "McKain"], staff }, players, fixtures, ...over });

describe("pairing by day", () => {
  it("two hand-entered games on a day, one for each team, are a pair whatever their rounds", () => {
    const a = game({ id: "a", side: "McKay", round: 4 }), b = game({ id: "b", side: "McKain", round: 5, time: "09:40" });
    const d = doc([a, b]);
    expect(twinOf(d, a).id).toBe("b");
    expect(twinOf(d, b).id).toBe("a");
    expect(sideOf(d, a)).toBe("McKay");
  });
  it("a game with no team, the same team twice, another day or another competition does not pair", () => {
    const a = game({ id: "a", side: "McKay" });
    expect(twinOf(doc([a, game({ id: "b" })]), a)).toBeNull();
    expect(twinOf(doc([a, game({ id: "b", side: "McKay" })]), a)).toBeNull();
    expect(twinOf(doc([a, game({ id: "b", side: "McKain", round: 10, dateISO: "2027-01-24" })]), a)).toBeNull();
    expect(twinOf(doc([a, game({ id: "b", side: "McKain", round: 2, comp: "cwinter" })]), a)).toBeNull();
  });
  it("a round's own pair comes first, and a game paired by its round is nobody's day twin", () => {
    const a = game({ id: "a", side: "McKay", round: 3 }), b = game({ id: "b", side: "McKain", round: 3, dateISO: "2027-01-18" });
    const c = game({ id: "c", side: "McKain", round: 8 });
    const d = doc([a, b, c]);
    expect(twinOf(d, a).id).toBe("b");
    expect(twinOf(d, c)).toBeNull();
  });
  it("a round entered three times pairs the two on the same day, the same from either game", () => {
    const a = game({ id: "a", side: "McKay", round: 15 });
    const old = game({ id: "old", side: "McKain", round: 15, dateISO: "2027-01-10" });
    const c = game({ id: "c", side: "McKain", round: 15 });
    const d = doc([old, a, c]);
    expect(twinOf(d, a).id).toBe("c");
    expect(twinOf(d, c).id).toBe("a");
    expect(twinOf(d, old)).toBeNull();
    // Two of one team on the day: the first is the pair, the other stands alone.
    const dup = game({ id: "dup", side: "McKain", round: 15 });
    const e = doc([a, c, dup]);
    expect(twinOf(e, a).id).toBe("c");
    expect(twinOf(e, c).id).toBe("a");
    expect(twinOf(e, dup)).toBeNull();
  });
  it("with three games on a day the first of each team pair, and the third stands alone", () => {
    const a = game({ id: "a", side: "McKay", round: 1 }), b = game({ id: "b", side: "McKain", round: 2 }), c = game({ id: "c", side: "McKay", round: 3 });
    const d = doc([a, b, c]);
    expect(twinOf(d, a).id).toBe("b");
    expect(twinOf(d, b).id).toBe("a");
    expect(twinOf(d, c)).toBeNull();
  });
});

describe("picking the teams", () => {
  const a = game({ id: "a", side: "McKay", availability: { p4: { status: "out" } } });
  const b = game({ id: "b", side: "McKain" });
  it("a game has no list until one is picked, and then only players still on the team", () => {
    expect(sidePlayers(doc([a, b]), a)).toBeNull();
    const picked = { ...a, sidePlayers: ["p3", "p1", "gone"] };
    expect(sidePlayers(doc([picked, b]), picked)).toEqual(["p1", "p3"]);
    // Not a paired game: no teams.
    expect(sidePlayers(doc([picked]), picked)).toBeNull();
  });
  it("a pick starts from the players whose usual team it is, less those who replied Out", () => {
    expect(usualSidePlayers(doc([a, b]), a)).toEqual(["p1"]);
    expect(usualSidePlayers(doc([a, b]), b)).toEqual(["p2"]);
  });
  it("game day's roster is the picked team, and the whole squad before a pick", () => {
    expect(rosterForFixture(doc([a, b]), a).map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4"]);
    const picked = { ...a, sidePlayers: ["p1", "p3"] };
    expect(rosterForFixture(doc([picked, b]), picked).map((p) => p.id)).toEqual(["p1", "p3"]);
    // The other game is untouched by it.
    expect(rosterForFixture(doc([picked, b]), b).map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4"]);
  });
  it("a coach with a team of their own coaches only its game of a pair; one with none, either", () => {
    const d = doc([a, b]);
    expect(coachSide(d, "KAY@a.com")).toBe("McKay");
    expect(coachSide(d, "kain@a.com")).toBe("McKain");
    expect(coachSide(d, "mo@a.com")).toBe("");
    expect(canCoachGame(d, a, "kay@a.com")).toBe(true);
    expect(canCoachGame(d, b, "kay@a.com")).toBe(false);
    expect(canCoachGame(d, b, "mo@a.com")).toBe(true);
    expect(canCoachGame(d, b, "admin@club.com")).toBe(true);
    // A game that is not one of a pair is every coach's.
    const lone = game({ id: "z", dateISO: "2027-02-01" });
    expect(canCoachGame(doc([lone]), lone, "kay@a.com")).toBe(true);
    // A team name that is no longer one of the squad's is no team.
    expect(coachSide({ ...d, team: { ...d.team, sides: ["Reds", "Blues"] } }, "kay@a.com")).toBe("");
  });
  it("a family sees a child's games only once the team is shown to families", () => {
    const pa = { ...a, sidePlayers: ["p1", "p3"] }, pb = { ...b, sidePlayers: ["p2", "p3"], sidePublished: true };
    const d = doc([pa, pb]);
    expect(publishedGamesFor(d, pa, "p1")).toEqual([]);
    expect(publishedGamesFor(d, pa, "p2").map((g) => g.side)).toEqual(["McKain"]);
    const both = doc([{ ...pa, sidePublished: true }, pb]);
    expect(publishedGamesFor(both, both.fixtures[1], "p3").map((g) => g.side)).toEqual(["McKay", "McKain"]);
  });
});

describe("who can write and see a pick", () => {
  it("the whole-document save never writes a game's team", () => {
    const stored = doc([game({ id: "a", side: "McKay", sidePlayers: ["p1"], sidePublished: true }), game({ id: "b", side: "McKain" })]);
    const stale = doc([game({ id: "a", side: "McKay", time: "10:00" }), game({ id: "b", side: "McKain", sidePlayers: ["p2"] })]);
    const out = preserveNarrowFields(stored, stale);
    expect(out.fixtures[0]).toMatchObject({ time: "10:00", sidePlayers: ["p1"], sidePublished: true });
    expect("sidePlayers" in out.fixtures[1]).toBe(false);
  });
  it("families get a team only once it is shown to them, and never a player's usual team", () => {
    const d = doc([game({ id: "a", side: "McKay", sidePlayers: ["p1"] }), game({ id: "b", side: "McKain", sidePlayers: ["p2"], sidePublished: true })]);
    const seen = redactForViewer(d, { role: "parent", playerIds: ["p1"] });
    expect("sidePlayers" in seen.fixtures[0]).toBe(false);
    expect(seen.fixtures[1].sidePlayers).toEqual(["p2"]);
    expect(seen.players.some((p) => "side" in p)).toBe(false);
    expect(redactForViewer(d, { role: "coach" }).fixtures[0].sidePlayers).toEqual(["p1"]);
  });
});
