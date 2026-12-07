import { describe, it, expect } from "vitest";
import { plainEvent, plainSpan, spanInWords, joinedDays, edgeTime, saysNothing } from "@/lib/mcp/plain";

// What the change tools' read-back is told about the words (lib/mcp/plain.js):
// a ref, which is all a change is saved by; or words, with the day and kind
// they say and why they may mean another day, for the notes beside the
// read-back. Words never save. Thu 10 Dec 2026 in Brisbane.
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
    // Nothing else: no `why` to say beside the read-back, and no ref, so
    // nothing to save by. ("Tonight" is the evening: the finder's part.)
    expect(Object.keys(plain(event)).sort()).toEqual(["dayISO", "kind", "kindWords", "plain"]);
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

  it("a ref is plain only alone, as printed: a game's, or a session's with its date", () => {
    expect(plain("game:f1")).toMatchObject({ plain: true, ref: { kind: "game", id: "f1" } });
    expect(plain(" \"game:f1\". ")).toMatchObject({ plain: true, ref: { kind: "game", id: "f1" } });
    expect(plain("session:s1@2026-12-10")).toMatchObject({ plain: true, ref: { kind: "session", id: "s1", occ: "2026-12-10" } });
    // A weekly session's ref with no date says no one week: read back with
    // its dated ref, even beside a written date (round 2's P2: words beside
    // it never save).
    expect(plain("session:s1").plain).toBe(false);
    expect(plainEvent({ event: "session:s1", date: "2026-12-17" }, TODAY)).toMatchObject({ plain: false, undated: { kind: "session", id: "s1" } });
    expect(plainEvent({ event: "session:s1", date: "next Thursday" }, "2026-12-14")).toMatchObject({ plain: false, why: "\"Next Thursday\" may mean Thu 17 Dec or Thu 24 Dec.", otherDay: "2026-12-24" });
    expect(plainEvent({ event: "session:s1", date: "tomorrow" }, "2026-12-16", "00:30")).toMatchObject({ plain: false, why: "Just after midnight, \"tomorrow\" may mean today, Wed 16 Dec, not Thu 17 Dec.", otherDay: "2026-12-16" });
    // A round's two games on one day have a ref of their own.
    expect(plain("round:f2")).toMatchObject({ plain: true, ref: { kind: "round", id: "f2" } });
    for (const words of ["session:s1 next Thursday", "session:s1 today", "session:s1 Thursday week"]) expect(plain(words).plain).toBe(false);
    // Two refs joined, with or without a space, or words beside a ref.
    for (const words of ["game:f1,game:f2", "game:f1;game:f2", "game:f1 game:f2", "Round 13 vs Sun Valley (game:f6)", "game:f1 McKain side", "round:f2 McKay"]) expect(plain(words).plain).toBe(false);
  });
});

describe("only a ref is what a change saves by", () => {
  it("a ref read is its kind and id; words read no ref, however plain", () => {
    expect(plain("game:f1").ref).toMatchObject({ kind: "game", id: "f1" });
    for (const event of ["Saturday", "next game", "training Thursday", "Round 9", "the 9am game", "vs Rovers"]) expect(plain(event).ref, event).toBeUndefined();
  });
});

describe("words that name nothing", () => {
  it.each(["it", "this one", "the one", "her one", "the", "that", "his one", "them", "the same one", "this"])("%s says nothing", (event) => {
    expect(saysNothing(event)).toBe(true);
  });
  it.each(["", "Saturday", "the next one", "next one", "the game", "upcoming", "the one on Saturday", "game:f1", "星期六"])("%s says something, or isn't words", (event) => {
    expect(saysNothing(event)).toBe(false);
  });
});

describe("round 2: plain words that weren't, and words beside a span", () => {
  it("words with nothing readable in them say nothing plainly", () => {
    for (const event of ["星期六", "⚽", "-"]) expect(plain(event).plain, event).toBe(false);
    expect(plainEvent({ event: "game", date: "星期六" }, TODAY).plain).toBe(false);
  });
  it("before 4am, \"tomorrow\" and \"tonight\" are read back, saying why", () => {
    // With the other day it may mean, for the read-back to name what's on it.
    expect(plainEvent({ event: "tomorrow" }, "2026-12-12", "00:20")).toEqual({ plain: false, why: "Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec.", otherDay: "2026-12-12", saidKind: null });
    expect(plainEvent({ event: "tonight's training" }, TODAY, "03:59")).toEqual({ plain: false, why: "Just after midnight, \"tonight\" may mean the night just gone, not Thu 10 Dec.", otherDay: "2026-12-09", saidKind: "training" });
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
    const both = { plain: false, why: "\"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec.", otherDay: "2026-12-19", saidKind: null };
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
  it("\"tonight\" is today (which of today's events is the finder's: the evening)", () => {
    expect(plain("tonight")).toEqual({ plain: true, dayISO: TODAY, kind: null, kindWords: [] });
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
  it("a span with no end day said runs from today to the season's end, or to the day \"until\" names", () => {
    const season = { seasonEnd: "2027-01-31" };
    for (const event of ["the rest of the season", "rest of the season", "till the end of the season", "for the remainder of the season"]) {
      expect(spanInWords({ event }, TODAY, season), event).toMatchObject({ from: TODAY, to: "2027-01-31", what: "" });
    }
    expect(spanInWords({ event: "the rest of the season's games" }, TODAY, season)).toMatchObject({ to: "2027-01-31", what: "game" });
    // With no season stored, the year's end.
    expect(spanInWords({ event: "the rest of the season" }, TODAY)).toMatchObject({ to: "2026-12-31" });
    expect(spanInWords({ event: "the rest of the year" }, TODAY, season)).toMatchObject({ to: "2026-12-31" });
    expect(spanInWords({ event: "until Christmas" }, TODAY)).toMatchObject({ from: TODAY, to: "2026-12-25" });
    expect(spanInWords({ event: "until Wednesday" }, TODAY)).toEqual({ from: TODAY, to: "2026-12-16", what: "", left: "", why: "\"Until\" may or may not take in Wed 16 Dec itself." });
    expect(spanInWords({ event: "until next Saturday" }, TODAY).why).toContain("\"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec.");
    expect(spanInWords({ event: "until she's better" }, TODAY)).toEqual({ unread: "until she's better" });
    // A season over, or words that name an event, are the finder's.
    expect(spanInWords({ event: "the rest of the season" }, TODAY, { seasonEnd: "2026-11-30" })).toBeNull();
    for (const event of ["Thursday training until 7pm", "the rest of the season vs Rovers", "end of season", "the end of season party"]) expect(spanInWords({ event }, TODAY, season), event).toBeNull();
  });
  it("a day or a week some way off is one event's, not a span", () => {
    const away = ["in two weeks", "the game in two weeks", "in a week", "in a fortnight", "in 3 days", "two weeks from now", "a week away", "training in a week's time"];
    for (const event of away) expect(spanInWords({ event }, TODAY), event).toBeNull();
    // Beside from and to, they pick out one event, so they narrow the span.
    for (const event of away) expect(plainSpan({ event, what: "game" }, { from: "2026-12-12", to: "2026-12-27" }, TODAY), event).toEqual({ narrow: true });
    // "The next two weeks" is still every day up to then.
    expect(spanInWords({ event: "the next two weeks" }, TODAY)).toEqual({ from: "2026-12-10", to: "2026-12-23", what: "" });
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
