import { describe, it, expect } from "vitest";
import { plainEvent, plainFits, plainSide, plainSpan, spanInWords, joinedDays, edgeTime } from "@/lib/mcp/plain";

// The gate's one test (lib/mcp/plain.js): which words name an event plainly
// enough for a change to be saved at once. Anything else is read back with
// its ref first. Thu 10 Dec 2026 in Brisbane.
const TODAY = "2026-12-10";
const plain = (event, more = {}) => plainEvent({ event, ...more }, TODAY);

describe("plain words for an event", () => {
  it.each([
    // A day, said in full or as a written date.
    ["Saturday", "2026-12-12", null], ["saturday's game", "2026-12-12", "game"], ["the game on Saturday", "2026-12-12", "game"],
    ["this Saturday", "2026-12-12", null], ["this coming Saturday", "2026-12-12", null], ["next Thursday", "2026-12-17", null],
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
    expect(plain(event)).toMatchObject({ plain: true, dayISO, kind });
    // Nothing else: no `why`, so nothing to read back. "Tonight" is only
    // what starts in the evening (`after`).
    expect(Object.keys(plain(event)).sort()).toEqual([...(event === "tonight" ? ["after"] : []), "dayISO", "kind", "kindWords", "plain"]);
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
    expect(plainEvent({ event: "game", date: "2026-12-12" }, TODAY)).toEqual({ plain: true, dayISO: "2026-12-12", kind: "game", kindWords: ["game"] });
    expect(plainEvent({ event: "Saturday", date: "Sat 12 Dec" }, TODAY)).toEqual({ plain: true, dayISO: "2026-12-12", kind: null, kindWords: [] });
    // `what` is a kind, but not a kind word said (lib/mcp/plain.js kindTwins).
    expect(plainEvent({ date: "19 Dec", what: "training" }, TODAY)).toEqual({ plain: true, dayISO: "2026-12-19", kind: "training", kindWords: [] });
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

describe("round 2: plain words that weren't, and words beside a span", () => {
  it("words with nothing readable in them say nothing plainly", () => {
    for (const event of ["星期六", "⚽", "-"]) expect(plain(event).plain, event).toBe(false);
    expect(plainEvent({ event: "game", date: "星期六" }, TODAY).plain).toBe(false);
  });
  it("before 4am, \"tomorrow\" and \"tonight\" are read back, saying why", () => {
    expect(plainEvent({ event: "tomorrow" }, "2026-12-12", "00:20")).toEqual({ plain: false, why: "Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec." });
    expect(plainEvent({ event: "tonight's training" }, TODAY, "03:59")).toEqual({ plain: false, why: "Just after midnight, \"tonight\" may mean the night just gone, not Thu 10 Dec." });
    expect(plainEvent({ event: "tomorrow's game" }, TODAY, "00:20").plain).toBe(false);
    expect(plainEvent({ event: "tomorrow" }, TODAY, "04:00")).toMatchObject({ plain: true, dayISO: "2026-12-11" });
    expect(plainEvent({ event: "tomorrow" }, TODAY, "23:50")).toMatchObject({ plain: true, dayISO: "2026-12-11" });
  });
  it("a weekday's short form in the event is plain beside a written date it falls on", () => {
    expect(plainEvent({ event: "Sat", date: "2026-12-12" }, TODAY)).toMatchObject({ plain: true, dayISO: "2026-12-12" });
    expect(plainEvent({ event: "Sat game", date: "12 Dec" }, TODAY)).toMatchObject({ plain: true, dayISO: "2026-12-12", kind: "game" });
    expect(plainEvent({ event: "Sun", date: "2026-12-12" }, TODAY).plain).toBe(false);
    // A weekday given apart says no date for it to agree with.
    expect(plainEvent({ event: "Sat", date: "Saturday" }, TODAY).plain).toBe(false);
  });
  it("a span may have beside it only words that say it again", () => {
    const weekend = { from: "2026-12-12", to: "2026-12-13" };
    for (const [event, what] of [["this weekend", "everything"], ["all games", "game"], ["games this weekend", "game"], ["everything", "everything"], ["all events", "everything"], ["", "game"]]) {
      expect(plainSpan({ event, what }, weekend, TODAY), event).toBeNull();
    }
    expect(plainSpan({ event: "the next two weeks", what: "everything" }, { from: "2026-12-10", to: "2026-12-23" }, TODAY)).toBeNull();
    for (const r of [{ event: "Saturday games", what: "game" }, { event: "Thursday training", what: "training" }, { event: "the 8:30 game", what: "game" },
      { event: "Round 10", what: "game" }, { event: "next game", what: "game" }, { event: "game:f1", what: "game" }, { date: "Saturday", what: "game" },
      { event: "training", what: "game" }, { event: "training", what: "everything" }, { event: "星期六", what: "game" }]) {
      expect(plainSpan(r, weekend, TODAY), JSON.stringify(r)).toEqual({ narrow: true });
    }
    expect(plainSpan({ event: "next weekend", what: "everything" }, weekend, TODAY)).toEqual({ ask: "\"next weekend\" is Sat 19 Dec to Sun 20 Dec, but from and to say Sat 12 Dec to Sun 13 Dec. Which days?" });
  });
});

describe("round 3: days that may mean another, and spans said in words", () => {
  it("\"next Saturday\" said on another day may mean either Saturday; said on a Saturday, it's the one after", () => {
    const both = { plain: false, why: "\"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec.", otherDay: "2026-12-19" };
    expect(plain("next Saturday")).toEqual(both);
    expect(plain("Saturday next")).toEqual(both);
    expect(plainEvent({ event: "next Saturday" }, "2026-12-12")).toMatchObject({ plain: true, dayISO: "2026-12-19" });
    expect(plainEvent({ event: "Saturday next" }, "2026-12-12")).toMatchObject({ plain: true, dayISO: "2026-12-19" });
  });
  it("\"next\" beside a day, and a part of the day with no day, aren't plain", () => {
    for (const event of ["Saturday next game", "next game today", "the next game on Saturday", "in the morning", "the arvo game"]) expect(plain(event).plain, event).toBe(false);
    expect(plain("Saturday morning")).toMatchObject({ plain: true, dayISO: "2026-12-12" });
    expect(plain("next morning")).toMatchObject({ plain: true, dayISO: null });
  });
  it("letters of another script beside plain words, two refs, aren't plain", () => {
    for (const event of ["星期六 game", "next 土曜日", "Ｒｏｖｅｒｓ", "game:f1 game:f2", "game:f1 and session:s1@2026-12-10"]) expect(plain(event).plain, event).toBe(false);
  });
  it("\"tonight\" is only what starts in the evening", () => {
    const read = plain("tonight");
    expect(read.after).toBe("16:00");
    expect(plainFits(read, { kind: "game", dateISO: TODAY, games: [{ id: "f9", time: "11:00" }] })).toBe(false);
    expect(plainFits(read, { kind: "session", what: "training", dateISO: TODAY, time: "17:30" })).toBe(true);
  });
  it("a kick-off time with ordinary words beside it is a plain side; a name beside it isn't", () => {
    for (const side of ["the 9am game", "the 9:30 kick-off", "9:30 match"]) expect(plainSide(side, ["McKay", "McKain"]), side).toBe(true);
    for (const side of ["the 9am Rovers game", "9:30 at Oxley"]) expect(plainSide(side, ["McKay", "McKain"]), side).toBe(false);
  });
  it("one event said beside a span is marked, so the tool can ask when the span holds more", () => {
    const fortnight = { from: "2026-12-12", to: "2026-12-20" };
    for (const [event, what] of [["the game", "game"], ["a match", "game"], ["one game", "game"], ["the training", "training"], ["an event", "everything"]]) {
      expect(plainSpan({ event, what }, fortnight, TODAY), event).toEqual({ one: true });
    }
    for (const [event, what] of [["training", "training"], ["every week", "training"], ["each week's games", "game"], ["all the games", "game"]]) {
      expect(plainSpan({ event, what }, fortnight, TODAY), event).toBeNull();
    }
  });
  it("a span said only in the event is read as its days", () => {
    expect(spanInWords({ event: "the next two weeks" }, TODAY)).toEqual({ from: "2026-12-10", to: "2026-12-23", what: "" });
    expect(spanInWords({ event: "training next week" }, TODAY)).toEqual({ from: "2026-12-14", to: "2026-12-20", what: "training" });
    expect(spanInWords({ event: "this weekend", what: "game" }, TODAY)).toEqual({ from: "2026-12-12", to: "2026-12-13", what: "game" });
    for (const event of ["vs Rovers next week", "every week", "last week", "next Saturday", "the game"]) expect(spanInWords({ event }, TODAY), event).toBeNull();
  });
  it("two days joined in one event are each named; an event's name and date aren't", () => {
    expect(joinedDays("Saturday and Sunday", TODAY)).toEqual(["2026-12-12", "2026-12-13"]);
    expect(joinedDays("Sat 12 Dec, Sun 13 Dec", TODAY)).toEqual(["2026-12-12", "2026-12-13"]);
    expect(joinedDays("Saturday's game & Wednesday's", TODAY)).toEqual(["2026-12-12", "2026-12-16"]);
    for (const text of ["Round 13 vs Sun Valley, Sat 23 Jan 2027", "Saturday", "Saturday and Saturday", "game:f1, Sunday"]) expect(joinedDays(text, TODAY), text).toBeNull();
  });
  it("a span's first or last day said with a time gives that time's edge", () => {
    expect(edgeTime("Saturday arvo")).toBe("12:00");
    expect(edgeTime("Thursday 5pm", true)).toBe("17:00");
    expect(edgeTime("tonight")).toBe("17:00");
    expect(edgeTime("Saturday")).toBeNull();
  });
});
