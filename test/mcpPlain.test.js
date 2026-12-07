import { describe, it, expect } from "vitest";
import { plainEvent, plainFits, plainSide } from "@/lib/mcp/plain";

// The gate's one test (lib/mcp/plain.js): which words name an event plainly
// enough for a change to be saved at once. Anything else is read back with
// its ref first. Thu 10 Dec 2026 in Brisbane.
const TODAY = "2026-12-10";
const plain = (event, more = {}) => plainEvent({ event, ...more }, TODAY);

describe("plain words for an event", () => {
  it.each([
    // A day, said in full or as a written date.
    ["Saturday", "2026-12-12", null], ["saturday's game", "2026-12-12", "game"], ["the game on Saturday", "2026-12-12", "game"],
    ["this Saturday", "2026-12-12", null], ["this coming Saturday", "2026-12-12", null], ["next Saturday", "2026-12-12", null],
    ["today", "2026-12-10", null], ["tonight", "2026-12-10", null], ["tomorrow", "2026-12-11", null],
    ["training Thursday", "2026-12-10", "training"], ["this Thursday's training", "2026-12-10", "training"],
    ["13 Dec", "2026-12-13", null], ["13/12", "2026-12-13", null], ["2026-12-13", "2026-12-13", null],
    ["Sat 12 Dec", "2026-12-12", null], ["Saturday 19 December", "2026-12-19", null],
    // "next", kinds of one sort, a time, a part of the day, a round.
    ["next game", null, "game"], ["the next one", null, null], ["the next match please", null, "game"],
    ["the carnival", null, "carnival"], ["gala day", null, "carnival"], ["the event on Friday", "2026-12-11", "event"],
    ["practice", null, "training"], ["the 9am game", null, "game"], ["Saturday 8:30", "2026-12-12", null],
    ["Sunday arvo", "2026-12-13", null], ["Saturday morning's game", "2026-12-12", "game"],
    ["Round 9", null, null], ["Rd 9", null, null], ["R9", null, null], ["the round 10 game", null, "game"]
  ])("%s is plain", (event, dayISO, kind) => {
    expect(plain(event)).toEqual({ plain: true, dayISO, kind });
  });

  it.each([
    // A name to match: a club, a ground, a title, a side, "away".
    "vs Rovers", "against Rovers", "playing Rovers", "the Rovers game", "Saturday vs Rovers", "Sun Valley", "the Sun Valley game",
    "Perry Park", "Thursday at Oxley", "the Wynnum Cup", "Parents vs Kids", "McKain Saturday", "the Sun away game", "the charity match",
    // A weekday's short form on its own may be a name's ("Sun Valley").
    "Sat", "Sun game", "Sat Rovers game",
    // Two kinds, "last", yesterday, a bare number, a weekday a date isn't.
    "the practice match", "training game", "last game", "the last training", "yesterday", "9", "game 2", "Sat 13 Dec"
  ])("%s is not plain", (event) => {
    expect(plain(event).plain).toBe(false);
  });

  it("counts the date given apart, and set_availability's kind, as plain words", () => {
    expect(plainEvent({ event: "game", date: "2026-12-12" }, TODAY)).toEqual({ plain: true, dayISO: "2026-12-12", kind: "game" });
    expect(plainEvent({ event: "Saturday", date: "Sat 12 Dec" }, TODAY)).toEqual({ plain: true, dayISO: "2026-12-12", kind: null });
    expect(plainEvent({ date: "19 Dec", what: "training" }, TODAY)).toEqual({ plain: true, dayISO: "2026-12-19", kind: "training" });
    // Two kinds between the event and `what`, or two different days, aren't.
    expect(plainEvent({ event: "game", what: "training" }, TODAY).plain).toBe(false);
    expect(plainEvent({ event: "Saturday", date: "2026-12-13" }, TODAY).plain).toBe(false);
    // A name in the date given apart is still a name.
    expect(plainEvent({ event: "game", date: "Saturday vs Rovers" }, TODAY).plain).toBe(false);
  });

  it("a ref is plain when it names one event: a game, or a session with its date", () => {
    expect(plain("game:f1")).toMatchObject({ plain: true, ref: { kind: "game", id: "f1" } });
    expect(plain("session:s1@2026-12-10")).toMatchObject({ plain: true, ref: { kind: "session", id: "s1", occ: "2026-12-10" } });
    expect(plainEvent({ event: "session:s1", date: "2026-12-17" }, TODAY).plain).toBe(true);
    // A weekly session's ref with no date says no one week.
    expect(plain("session:s1").plain).toBe(false);
  });
});

describe("whether what was found is what plain words said", () => {
  const game = { kind: "game", dateISO: "2026-12-12", games: [{ id: "f1" }] };
  const training = { kind: "session", what: "training", dateISO: "2026-12-10" };
  const carnival = { kind: "session", what: "carnival", dateISO: "2026-12-13", games: [{ id: "k1" }] };
  it("is on the day said, and of the kind said", () => {
    expect(plainFits(plain("Saturday"), game)).toBe(true);
    expect(plainFits(plain("Saturday's game"), game)).toBe(true);
    expect(plainFits(plain("Sunday"), game)).toBe(false);
    expect(plainFits(plain("Saturday training"), game)).toBe(false);
    expect(plainFits(plain("training"), training)).toBe(true);
    expect(plainFits(plain("the event"), training)).toBe(false);
    // A carnival's games are games.
    expect(plainFits(plain("Sunday's game"), carnival)).toBe(true);
    expect(plainFits(plain("the carnival"), carnival)).toBe(true);
  });
  it("a ref fits what it names; words that aren't plain fit nothing", () => {
    expect(plainFits(plain("game:f1"), game)).toBe(true);
    expect(plainFits(plain("vs Rovers"), game)).toBe(false);
    expect(plainFits(plain("Saturday"), null)).toBe(false);
  });
});

describe("a plain side for a duty", () => {
  const labels = ["McKay", "McKain"];
  it.each(["", "McKay", "mckain", "the McKain side", "McKay's", "9:30", "at 8:30am", "the 9:30"])("%s is plain", (side) => {
    expect(plainSide(side, labels)).toBe(true);
  });
  it.each(["Tigers", "Field 2", "McKay vs Lions", "the early one", "McK"])("%s is not plain", (side) => {
    expect(plainSide(side, labels)).toBe(false);
  });
  it("a side label is plain only when the round has it, once", () => {
    expect(plainSide("A", ["A", "B"])).toBe(true);
    expect(plainSide("McKay", [])).toBe(false);
    expect(plainSide("McKay", ["McKay", "McKay"])).toBe(true);
  });
});
