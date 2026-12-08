import { describe, it, expect } from "vitest";
import { findDay, findOneDay, findRange, explicitRange, fmtDay, dayWords, addDaysISO, awayFrom } from "@/lib/mcp/when";
import { readEventRef } from "@/lib/mcp/refs";
import { ToolError } from "@/lib/mcp/errors";

// How the AI tools read days back: the dates they print themselves, a
// weekday that doesn't fit its date, and spans in the past. Brisbane's
// "today" is passed in, so none of this depends on the server's clock.

const today = "2026-12-10"; // a Thursday

describe("a weekday written with a date is part of the date", () => {
  it.each([
    ["Sat 19 Dec", "2026-12-19"], ["Saturday 19 December", "2026-12-19"], ["Sunday 20 December", "2026-12-20"],
    ["Saturday, 19 December 2026", "2026-12-19"], ["Sat 19/12", "2026-12-19"], ["Saturday 19/12/2026", "2026-12-19"],
    ["Sat Dec 19", "2026-12-19"], ["Saturday, December 19, 2026", "2026-12-19"], ["Sat 2026-12-19", "2026-12-19"],
    ["next Saturday 12 Dec", "2026-12-12"], ["Saturday the 19th", "2026-12-19"], ["Sat 19th", "2026-12-19"],
    ["Sat 2 Jan 2027", "2027-01-02"], ["Sat 2 Jan", "2027-01-02"], ["today (Thu 10 Dec)", "2026-12-10"],
    ["tomorrow (Fri 11 Dec)", "2026-12-11"], ["yesterday (Wed 9 Dec)", "2026-12-09"],
    // This year's dates are printed without the year: May just gone was a Saturday, next May's 16th a Sunday.
    ["Sat 16 May", "2026-05-16"],
    // The weekday after the date, or in brackets, counts the same.
    ["19 Dec (Sat)", "2026-12-19"], ["Saturday (19 Dec)", "2026-12-19"], ["Thu 10 Dec (today)", "2026-12-10"],
    // A weekday that starts the next date in a list belongs to that date.
    ["Sat 12 Dec, Sun 13 Dec", "2026-12-12"]
  ])("%s is %s", (words, iso) => {
    expect(findDay(words, today)?.iso).toBe(iso);
  });

  it("a weekday or a 'today' that doesn't fit the date is asked about, never guessed", () => {
    const fri = findDay("Fri 19 Dec", today);
    expect(fri.iso).toBeUndefined();
    expect(fri.error).toBe("19 December 2026 is a Saturday, not a Friday. Which day is it?");
    expect(findDay("Friday 19/12", today).error).toContain("is a Saturday, not a Friday");
    expect(findDay("Sat 2026-12-20", today).error).toContain("is a Sunday, not a Saturday");
    expect(findDay("19 Dec (Fri)", today).error).toContain("is a Saturday, not a Friday");
    expect(findDay("Fri 11 Dec (today)", today).error).toBe("Today is Thu 10 Dec, not Fri 11 Dec. Which day is it?");
    // An answer from yesterday evening passed back after midnight.
    expect(findDay("today (Thu 10 Dec)", "2026-12-11").error).toBe("Today is Fri 11 Dec, not Thu 10 Dec. Which day is it?");
    expect(findDay("31 Feb", today).error).toContain("isn't a date on the calendar");
    expect(findDay("Sun 19th", today).error).toBe("No Sunday near today is the 19th. Say the month too.");
  });

  it("a weekday on its own, or with a time, is still the coming one", () => {
    expect(findDay("Saturday", today).iso).toBe("2026-12-12");
    expect(findDay("Sat 8:30", today).iso).toBe("2026-12-12");
    expect(findDay("Saturday 9am", today).iso).toBe("2026-12-12");
    expect(findDay("Saturday's game", today)).toMatchObject({ iso: "2026-12-12", rest: "'s game" });
    // A time written other ways once read as Saturday 9 January.
    for (const words of ["Saturday 9 a.m.", "Sat 9 o'clock", "Sat 9 in the morning", "saturday 10 a.m.", "Sat 9 pm", "Saturday 12 noon"]) {
      expect(findDay(words, today)?.iso, words).toBe("2026-12-12");
    }
    expect(findRange("Sat 9 o'clock", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12", label: "Sat 12 Dec" });
  });

  it("a weekday with a bare 1 to 12 could be a date or a time, so it's asked about", () => {
    // "Sat 9" once read as the coming Saturday at 9 with the 9 dropped, so a
    // span "from Sat 2 to Sat 9" became Sat 12 Dec alone, and replies were
    // written there without a word.
    expect(findDay("Sat 9", today)).toEqual({
      error: "\"sat 9\" could be Saturday the 9th or 9 o'clock on Saturday. Which is it? Say \"Sat 9 Jan 2027\" or \"Sat 12 Dec 9 o'clock\".",
      matched: "sat 9"
    });
    expect(findDay("Sun 3", today).error).toContain("Sunday the 3rd or 3 o'clock on Sunday");
    expect(findDay("last Saturday 2", today).error).toContain(`Say "Sat 2 Jan 2027" or "Sat 5 Dec 2 o'clock"`);
    expect(() => explicitRange("Sat 2", "Sat 9", today)).toThrow("could be Saturday the 2nd or 2 o'clock");
    expect(() => findRange("Sat 9 to Sat 16", today)).toThrow("could be Saturday the 9th or 9 o'clock");
    expect(() => findRange("Sat 2", today)).toThrow(ToolError);
    // Both choices it offers read back as what they say.
    expect(findDay("Sat 9 Jan 2027", today).iso).toBe("2027-01-09");
    expect(explicitRange("Sat 12 Dec 9 o'clock", "Sat 12 Dec 9 o'clock", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12" });
    expect(readEventRef("Sat 12 Dec 9 o'clock", today)).toMatchObject({ dayISO: "2026-12-12", times: ["09:00", "21:00"], words: [] });
  });

  it("a span's day never quietly drops a number left beside it", () => {
    expect(() => explicitRange("2 Sat", "Sat 19 Dec", today)).toThrow('What is the "2" in "2 sat"?');
    expect(() => findRange("Sat 12 Dec 2nd game", today)).toThrow('What is the "2"');
    expect(() => findRange("9 to 16 Jan", today)).toThrow('What is the "9"');
    // Two different days in one is a question too, not the first of them.
    expect(() => findRange("Sat 12 Dec, Sun 13 Dec", today)).toThrow('"sun 13 dec" is Sun 13 Dec, but "sat 12 dec" is Sat 12 Dec. Which day is it?');
    // A time beside the day is fine: a span is whole days.
    expect(explicitRange("Saturday 9am", "Sun 20 Dec 8:30", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-20" });
    expect(findRange("Sat 12 Dec 12 noon", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12" });
  });

  it("a span's day never quietly drops a word left beside it either", () => {
    // Each of these once read as the coming Saturday or Sunday, so "today to
    // Sunday week" stopped on Sunday 13th and "first Saturday in January"
    // began this Saturday.
    expect(() => explicitRange("today", "Sunday week", today)).toThrow('What is the "week" in "sunday week"? Give the day as a date, like 19 Dec or 2026-12-19.');
    expect(() => explicitRange("Saturday", "the Saturday after next", today)).toThrow('What is the "after" in "the saturday after next"?');
    expect(() => explicitRange("first Saturday in January", "2027-01-31", today)).toThrow('What is the "first" in "first saturday in january"?');
    // Words that only sit beside a day are fine.
    expect(explicitRange("from Saturday", "until Sunday", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
    expect(explicitRange("Saturday morning", "Sunday arvo", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
  });

  it("a weekday with a day of the month needs \"the\", \"th\", or a number that can't be a time", () => {
    expect(findDay("Sat 9th", today).iso).toBe("2027-01-09");
    expect(findDay("Saturday the 9th", today).iso).toBe("2027-01-09");
    expect(findDay("Saturday the 9", today).iso).toBe("2027-01-09");
    expect(findDay("Sat 19", today).iso).toBe("2026-12-19");
    expect(findDay("Sat 19 at 8:30", today).iso).toBe("2026-12-19");
  });

  it("every date the tools print reads back as exactly that date", () => {
    for (const now of ["2026-12-10", "2027-01-05", "2026-02-28", "2028-06-30"]) {
      for (let k = -500; k <= 500; k++) {
        const iso = addDaysISO(now, k);
        expect(findDay(fmtDay(iso, now), now)?.iso, `${fmtDay(iso, now)} on ${now}`).toBe(iso);
        expect(findDay(dayWords(iso, now), now)?.iso, `${dayWords(iso, now)} on ${now}`).toBe(iso);
        expect(findRange(fmtDay(iso, now), now)).toMatchObject({ from: iso, to: iso });
        // As an event's date, a span's ends, and beside its own ISO date.
        expect(readEventRef(dayWords(iso, now), now), `${dayWords(iso, now)} on ${now}`).toMatchObject({ dayISO: iso, words: [] });
        expect(readEventRef(`game ${fmtDay(iso, now)} ${iso}`, now)).toMatchObject({ dayISO: iso, words: [] });
        expect(explicitRange(fmtDay(iso, now), fmtDay(iso, now), now)).toMatchObject({ from: iso, to: iso });
      }
    }
  });

  it("a span the tools print reads back as that span", () => {
    const span = explicitRange("2026-12-19", "2027-01-03", today);
    expect(span.label).toBe("Sat 19 Dec to Sun 3 Jan 2027");
    expect(findRange(span.label, today)).toMatchObject({ from: "2026-12-19", to: "2027-01-03" });
  });
});

describe("a day named twice, as an assistant fills in both event and date", () => {
  it("is one day when both name it, with every word that named it taken out", () => {
    expect(findOneDay("Saturday's game 2026-12-12", today)).toMatchObject({ iso: "2026-12-12", rest: "'s game" });
    expect(findOneDay("tomorrow's training 2026-12-11", today)).toMatchObject({ iso: "2026-12-11", rest: "'s training" });
    expect(findOneDay("Thursday training 17 Dec", today)).toMatchObject({ iso: "2026-12-17", rest: "training" });
    expect(findOneDay("game Sat 19 Dec 2026-12-19", today)).toMatchObject({ iso: "2026-12-19", rest: "game" });
    // A weekday alone agrees with any date on that weekday: the date says
    // which one.
    expect(findOneDay("Saturday's game 2027-01-09", today).iso).toBe("2027-01-09");
    expect(findOneDay("on Saturday's game 2026-12-19", today).iso).toBe("2026-12-19");
    expect(findDay("on Saturday 19 Dec", today).iso).toBe("2026-12-19");
    expect(findOneDay("on Saturday", today)).toMatchObject({ iso: "2026-12-12", weekday: 6 });
    expect(findOneDay("Sat 12 Dec", today).weekday).toBeUndefined();
    // "Next Saturday" is a day of its own, not "a Saturday".
    expect(findOneDay("next Saturday", today).weekday).toBeUndefined();
  });

  it("\"this\", \"next\", \"last\" or \"coming Saturday\" is one day, and a different date beside it is asked about", () => {
    // Each once only had to be a Saturday, so "last Saturday's game" with
    // 2026-12-19 went to the 19th, a fortnight after last Saturday.
    expect(findOneDay("last Saturday's game 2026-12-19", today).error).toBe('"last saturday" is Sat 5 Dec, but "2026-12-19" is Sat 19 Dec. Which day is it?');
    expect(findOneDay("next Saturday's game 2026-12-19", today).error).toBe('"next saturday" is Sat 12 Dec, but "2026-12-19" is Sat 19 Dec. Which day is it?');
    // Written together, as `event` "this Saturday" and `date` 2026-12-19 are joined.
    expect(findOneDay("this Saturday 2026-12-19", today).error).toBe('"this saturday" is Sat 12 Dec, not Sat 19 Dec. Which day is it?');
    expect(findDay("next Saturday 19 Dec", today).error).toBe('"next saturday" is Sat 12 Dec, not Sat 19 Dec. Which day is it?');
    expect(findDay("coming Saturday the 19th", today).error).toBe('"coming saturday" is Sat 12 Dec, not Sat 19 Dec. Which day is it?');
    expect(() => explicitRange("last Saturday 12 Dec", "Sun 13 Dec", today)).toThrow('"last saturday" is Sat 5 Dec, not Sat 12 Dec');
    // When they name the same day, it's that day.
    expect(findOneDay("this Saturday 2026-12-12", today).iso).toBe("2026-12-12");
    expect(findOneDay("last Saturday's game 2026-12-05", today).iso).toBe("2026-12-05");
    expect(findDay("next Saturday the 12th", today).iso).toBe("2026-12-12");
  });

  it("a weekday word that may be part of a name is kept as a word, with the question to ask if nothing matches", () => {
    // "vs Sun Valley" beside Sat 19 Dec once asked "which day is it?".
    expect(findOneDay("vs Sun Valley Sat 19 Dec", today)).toEqual({
      error: "19 December 2026 is a Saturday, not a Sunday. Which day is it?",
      matched: "sun",
      retry: { iso: "2026-12-19", matched: "sat 19 dec", rest: "vs valley", asWords: ["sun"] }
    });
    // The firmer day is the day, whichever comes first.
    expect(findOneDay("Sun Valley on Saturday", today).retry).toMatchObject({ iso: "2026-12-12", asWords: ["sun"], weekday: 6 });
    // Only a weekday word alone: "on Sunday" or "next Sunday" is a day, so a clash is just a question.
    expect(findOneDay("on Sunday 2026-12-19", today).retry).toBeUndefined();
    expect(findOneDay("next Sunday's game 2026-12-19", today)).toEqual({ error: '"next sunday" is Sun 13 Dec, but "2026-12-19" is Sat 19 Dec. Which day is it?', matched: "next sunday" });
    // A span has no words to match, so there it's the question.
    expect(() => explicitRange("Sun Sat 19 Dec", "Sun 20 Dec", today)).toThrow("is a Saturday, not a Sunday");
  });

  it("when every day word is a weekday alone, each is tried as the day with the others as words", () => {
    // "Sun Valley" beside "Saturday": once only "sun" was tried as the day.
    expect(findOneDay("vs Sun Valley Saturday", today).retries).toEqual([
      { iso: "2026-12-13", matched: "sun", rest: "vs valley", weekday: 0, asWords: ["saturday"] },
      { iso: "2026-12-12", matched: "saturday", rest: "vs valley", weekday: 6, asWords: ["sun"] }
    ]);
    // A weekday alone is also kept as a word to try, in case it's part of a name.
    const ref = readEventRef("the Sun Valley game", today);
    expect(ref).toMatchObject({ dayISO: "2026-12-13", words: ["valley"] });
    expect(ref.alts).toMatchObject([{ dayISO: null, weekday: null, whole: ["sun"], words: ["valley"] }]);
  });

  it("asks when they name different days, and never picks one", () => {
    expect(findOneDay("Saturday's game 2026-12-17", today).error).toBe("17 December 2026 is a Thursday, not a Saturday. Which day is it?");
    expect(findOneDay("tomorrow's training 2026-12-12", today).error).toBe('"tomorrow" is Fri 11 Dec, but "2026-12-12" is Sat 12 Dec. Which day is it?');
    expect(findOneDay("tomorrow 2026-12-12", today).error).toBe("Tomorrow is Fri 11 Dec, not Sat 12 Dec. Which day is it?");
    expect(findOneDay("game 13 Dec 2026-12-12", today).error).toBe('"13 dec" is Sun 13 Dec, but "2026-12-12" is Sat 12 Dec. Which day is it?');
    expect(findOneDay("Saturday or Sunday", today).error).toBe('"sunday" is Sun 13 Dec, but "saturday" is Sat 12 Dec. Which day is it?');
    expect(findOneDay("Fri 19 Dec", today).error).toContain("is a Saturday, not a Friday");
  });
});

describe("spans of days", () => {
  it("from and to as the tools print them are those days, not the coming weekend", () => {
    expect(explicitRange("Sat 19 Dec", "Sun 20 Dec", today)).toMatchObject({ from: "2026-12-19", to: "2026-12-20" });
    expect(findRange("Sat 19 Dec", today)).toMatchObject({ from: "2026-12-19", to: "2026-12-19" });
    expect(findRange("Sunday 20 December", today)).toMatchObject({ from: "2026-12-20", to: "2026-12-20" });
  });

  it("a from or to that can't be read, or doesn't add up, is a question back, never today or a default", () => {
    expect(() => explicitRange("Fri 19 Dec", "Sun 20 Dec", today)).toThrow(ToolError);
    expect(() => explicitRange("Fri 19 Dec", "Sun 20 Dec", today)).toThrow("not a Friday");
    expect(() => explicitRange("the 20th", "Sun 20 Dec", today)).toThrow("isn't a day I can read");
    expect(() => explicitRange("Sat 19 Dec", "whenever", today)).toThrow("isn't a day I can read");
    expect(() => findRange("Fri 19 Dec", today)).toThrow(ToolError);
    expect(() => findRange("Sun 20 Dec to Sat 19 Dec", today)).toThrow("ends (19 December 2026) before it starts (20 December 2026)");
    // From and to given backwards, as a January date written with this year's
    // number. The question shows the years, so the assistant sees which year
    // it sent ("Sat 3 Jan" read as this year's, the same mistake again).
    expect(() => explicitRange("2026-12-28", "2026-01-03", today)).toThrow("That span ends (3 January 2026) before it starts (28 December 2026). Which days?");
    expect(() => explicitRange("Fri 25 Dec", "Thu 17 Dec", today)).toThrow("ends (17 December 2026) before it starts (25 December 2026)");
    // Its dates read back as the days they are.
    expect(findDay("3 January 2026", today).iso).toBe("2026-01-03");
    expect(explicitRange("28 December 2026", "3 January 2027", today)).toMatchObject({ from: "2026-12-28", to: "2027-01-03" });
    expect(explicitRange(undefined, undefined, today)).toBeNull();
  });

  it("weeks other than this one are those weeks, or a question, never this week", () => {
    // "Saturday week" and "the week after next" once listed this week.
    expect(() => findRange("Saturday week", today)).toThrow('What is the "week" in "saturday week"?');
    expect(findRange("the week after next", today)).toEqual({ from: "2026-12-21", to: "2026-12-27", label: "the week after next (Mon 21 Dec to Sun 27 Dec)" });
    expect(findRange("next 3 weeks", today)).toMatchObject({ from: "2026-12-10", to: "2026-12-30" });
    expect(findRange("next fortnight", today)).toMatchObject({ from: "2026-12-10", to: "2026-12-23" });
    expect(() => findRange("rest of the week", today)).toThrow('Which days are "rest of the week"? Say "this week", "next week" or "the week after next", or give the first and last dates.');
    expect(findRange("the week", today)).toMatchObject({ from: "2026-12-07", to: "2026-12-13", label: "this week" });
  });

  it("last weekend is the one before this one, whatever day it is", () => {
    const last = { from: "2026-12-05", to: "2026-12-06", label: "last weekend" };
    expect(findRange("last weekend", today)).toEqual(last);
    expect(findRange("the past weekend", today)).toEqual(last);
    expect(findRange("last weekend", "2026-12-12")).toEqual(last); // a Saturday
    expect(findRange("last weekend", "2026-12-13")).toEqual(last); // a Sunday: this weekend is today
    expect(findRange("last weekend", "2026-12-14")).toMatchObject({ from: "2026-12-12", to: "2026-12-13" }); // a Monday
  });

  it("a month with no year is the one just gone when it ended up to two months ago, as a date is", () => {
    expect(findRange("November", today)).toEqual({ from: "2026-11-01", to: "2026-11-30", label: "November" });
    expect(findRange("October", today)).toMatchObject({ from: "2026-10-01", to: "2026-10-31" });
    expect(findRange("January", today)).toMatchObject({ from: "2027-01-01", label: "January 2027" });
    expect(findRange("December", "2027-01-05")).toMatchObject({ from: "2026-12-01", to: "2026-12-31", label: "December 2026" });
    expect(findRange("December", today)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    // A day and month in January is last December's, as the month is.
    expect(findDay("20 Dec", "2027-01-05").iso).toBe("2026-12-20");
    expect(findDay("12 Jan", today).iso).toBe("2027-01-12");
  });

  it("another season by name is a question, not this season", () => {
    const season = { startISO: "2026-04-01", endISO: "2026-12-31" };
    expect(findRange("this season", today, { season })).toMatchObject({ from: "2026-04-01", to: "2026-12-31" });
    expect(() => findRange("last season", today, { season })).toThrow("give its first and last dates");
  });
});

describe("ordinary words around a day or a span are read, not asked about", () => {
  // These were all questions ("What is the "this" in "this coming saturday"?",
  // "Which days are "the next two weeks"?"), though each says plainly which days.
  it("a day with 'this coming', 'what's happening', 'onwards' or 'inclusive' beside it", () => {
    expect(findDay("this coming Saturday", today).iso).toBe("2026-12-12");
    expect(findRange("this coming Saturday", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12" });
    expect(findRange("what's happening Saturday", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12" });
    expect(findRange("what's on Saturday", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12" });
    expect(explicitRange("this coming Saturday", "2026-12-20", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-20" });
    expect(explicitRange("Saturday 19 Dec onwards", undefined, today)).toMatchObject({ from: "2026-12-19", to: "2027-01-01" });
    expect(explicitRange("today onwards", undefined, today)).toMatchObject({ from: "2026-12-10", to: "2026-12-23" });
    expect(explicitRange("Sunday 20 Dec inclusive", undefined, today)).toMatchObject({ from: "2026-12-20" });
    expect(findRange("Saturday 19 Dec onwards", today)).toMatchObject({ from: "2026-12-19", to: "2027-01-01" });
    expect(findRange("today onwards", today)).toMatchObject({ from: "2026-12-10", to: "2026-12-23" });
    // "onwards" says where a span starts: as its end it's a question.
    expect(() => explicitRange("today", "Sunday onwards", today)).toThrow('"Sunday onwards" says where the span starts, not where it ends. Which is the last day?');
    // A word that isn't one of these is still asked about.
    expect(() => findRange("Saturday after school", today)).toThrow('What is the "after"');
  });

  it("the next two weeks, the next fortnight, this fortnight and the coming week", () => {
    expect(findRange("the next two weeks", today)).toEqual({ from: "2026-12-10", to: "2026-12-23", label: "the next 2 weeks" });
    expect(findRange("next three weeks", today)).toMatchObject({ from: "2026-12-10", to: "2026-12-30" });
    for (const t of ["the next fortnight", "over the next fortnight", "this fortnight"]) {
      expect(findRange(t, today), t).toEqual({ from: "2026-12-10", to: "2026-12-23", label: "the next 14 days" });
    }
    expect(findRange("the coming week", today)).toEqual({ from: "2026-12-10", to: "2026-12-16", label: "the next 7 days" });
    expect(() => findRange("fortnight", today)).toThrow('Which days are "fortnight"?');
    expect(() => findRange("the next twelve weeks", today)).toThrow('Which days are "the next twelve weeks"?');
  });
});

describe("a weekend other than this one is that weekend, or a question", () => {
  // Anything with "weekend" in it was read as this weekend: "the weekend
  // after next" and "the weekend of the 19th" listed Sat 12 and Sun 13 Dec.
  it("this, next, after next, and the weekend of a date", () => {
    for (const t of ["weekend", "the weekend", "this weekend", "what's on this weekend"]) {
      expect(findRange(t, today), t).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
    }
    expect(findRange("next weekend", today)).toEqual({ from: "2026-12-19", to: "2026-12-20", label: "next weekend" });
    expect(findRange("the weekend after next", today)).toEqual({ from: "2026-12-26", to: "2026-12-27", label: "the weekend after next (Sat 26 Dec to Sun 27 Dec)" });
    expect(findRange("the weekend of the 19th", today)).toEqual({ from: "2026-12-19", to: "2026-12-20", label: "Sat 19 Dec to Sun 20 Dec" });
    expect(findRange("weekend of 20 Dec", today)).toMatchObject({ from: "2026-12-19", to: "2026-12-20" });
    // On a Sunday, this weekend is what's left of it: today.
    expect(findRange("the weekend", "2026-12-13")).toMatchObject({ from: "2026-12-13", to: "2026-12-13" });
    expect(findRange("next weekend", "2026-12-13")).toMatchObject({ from: "2026-12-19", to: "2026-12-20" });
  });

  it("any other word beside it, or a weekday as 'the weekend of', is a question", () => {
    expect(() => findRange("this weekend and next", today)).toThrow('Which weekend is "this weekend and next"? Say "this weekend", "next weekend" or "the weekend after next", or give its dates.');
    expect(() => findRange("the long weekend", today)).toThrow('Which weekend is "the long weekend"?');
    expect(() => findRange("the weekend of the 16th", today)).toThrow("Wed 16 Dec is a Wednesday. Which weekend: Sat 12 Dec to Sun 13 Dec, or Sat 19 Dec to Sun 20 Dec?");
    // Last weekend is still the one before this one.
    expect(findRange("last weekend", today)).toMatchObject({ from: "2026-12-05", to: "2026-12-06" });
  });
});

describe("\"the coming weekend\", and \"this coming Thursday\" said on a Thursday", () => {
  it("the coming or upcoming weekend is this one; said on a weekend, it's asked about", () => {
    // Each was a question on a weekday.
    for (const t of ["this coming weekend", "the coming weekend", "the upcoming weekend", "the weekend coming", "weekend coming up"]) {
      expect(findRange(t, today), t).toEqual({ from: "2026-12-12", to: "2026-12-13", label: "this weekend" });
      expect(findRange(t, "2026-12-11"), t).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
    }
    // On a Saturday or Sunday it may as well be the next one: both are named.
    expect(() => findRange("the coming weekend", "2026-12-12")).toThrow('Which weekend is "the coming weekend": this weekend (Sat 12 Dec to Sun 13 Dec) or next weekend (Sat 19 Dec to Sun 20 Dec)?');
    expect(() => findRange("this coming weekend", "2026-12-13")).toThrow('Which weekend is "this coming weekend": this weekend (today, Sun 13 Dec) or next weekend (Sat 19 Dec to Sun 20 Dec)?');
    // Each choice reads back.
    expect(findRange("this weekend", "2026-12-12")).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
    expect(findRange("next weekend", "2026-12-12")).toMatchObject({ from: "2026-12-19", to: "2026-12-20" });
    // Other words beside "weekend" are still asked about.
    expect(() => findRange("the long weekend coming", today)).toThrow('Which weekend is "the long weekend coming"?');
  });

  it("'this coming Thursday' on a Thursday is today or a week today: asked, not today", () => {
    // As a span's start it once took tonight's training too, with no question.
    expect(findDay("this coming Thursday", today).error).toBe('"this coming thursday" could be today (Thu 10 Dec) or Thu 17 Dec. Which is it?');
    expect(findDay("coming Thursday", today).error).toBe('"coming thursday" could be today (Thu 10 Dec) or Thu 17 Dec. Which is it?');
    expect(() => explicitRange("this coming Thursday", "2026-12-24", today)).toThrow('"this coming thursday" could be today (Thu 10 Dec) or Thu 17 Dec. Which is it?');
    // Either date said with it settles which.
    expect(findDay("coming Thursday 17 Dec", today).iso).toBe("2026-12-17");
    expect(findDay("this coming Thursday the 17th", today).iso).toBe("2026-12-17");
    expect(findDay("coming Thursday 10 Dec", today).iso).toBe("2026-12-10");
    // "Thursday" and "this Thursday" are today, as before, and on other days
    // "this coming" is the next one.
    expect(findDay("this Thursday", today).iso).toBe("2026-12-10");
    expect(findDay("Thursday", today).iso).toBe("2026-12-10");
    expect(findDay("this coming Thursday", "2026-12-11").iso).toBe("2026-12-17");
    expect(findDay("this coming Saturday", today).iso).toBe("2026-12-12");
  });
});

describe("\"coming up\" beside \"this weekend\" is this weekend, on a weekend too", () => {
  it("asks only when \"coming\" is said of the weekend itself", () => {
    // On Sat 12 and Sun 13 Dec each of these once asked "this weekend or next weekend?".
    for (const day of ["2026-12-12", "2026-12-13"]) {
      for (const t of ["what's coming up this weekend", "games coming up this weekend", "upcoming games this weekend", "anything coming up on the weekend"]) {
        expect(findRange(t, day), `${t} on ${day}`).toMatchObject({ label: "this weekend", from: day });
      }
      for (const t of ["the coming weekend", "this coming weekend", "the upcoming weekend", "weekend coming up", "this weekend coming"]) {
        expect(() => findRange(t, day), `${t} on ${day}`).toThrow(`Which weekend is "${t}": this weekend`);
      }
    }
    // On a weekday it's this weekend, as before.
    expect(findRange("what's coming up this weekend", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
  });
});

describe("a weekday word after a written date, with another word straight after it", () => {
  it("is left to be read on its own, as it may be a name's", () => {
    // "Sun 13 Dec, Sun Valley" once took the second "Sun" as the 13th's weekday.
    expect(findDay("Sun 13 Dec, Sun Valley", today)).toMatchObject({ iso: "2026-12-13", matched: "sun 13 dec", rest: ", sun valley" });
    expect(readEventRef("Sun 13 Dec, Sun Valley", today).alts).toMatchObject([{ dayISO: null, whole: ["sun"], askOnly: true, tiedTo: ["sun valley", "valley sun"] }]);
    // After the date, alone or in brackets, it's still the date's weekday.
    for (const t of ["13 Dec (Sun)", "13 Dec, Sun", "13 Dec Sun"]) expect(findDay(t, today), t).toMatchObject({ iso: "2026-12-13", rest: "" });
    expect(findDay("19 Dec (Sun)", today).error).toBe("19 December 2026 is a Saturday, not a Sunday. Which day is it?");
  });
  it("a possessive or plural beside a weekday short form ties it to the name as written", () => {
    // "Sun Valley's game" once tied "sun" only to "sun valleys", which no name holds.
    for (const t of ["Sun Valley's game", "Sun Valley’s game", "Sun Valleys game"]) {
      const alt = readEventRef(t, today).alts[0];
      expect(alt.nameWith, t).toContain("sun valley");
      expect(alt.tiedTo, t).toContain("sun valley");
    }
    // A weekday's own "'s" stays as said: "Saturday's training" is that day's.
    expect(readEventRef("Saturday's training", today).alts[0].tiedTo).toEqual([]);
  });
});

describe("a weekday word after a written date, with a kind of event or part of the day after it", () => {
  it("is the date's weekday, and asks when it doesn't fit", () => {
    // "Sat 19 Dec Sun game" once left "Sun" out of the date, to be read as a
    // name's word, and took a game on the 19th with "Sun" in its name.
    for (const t of ["Sat 19 Dec Sun game", "19/12 Sun game", "19 Dec Sun game", "19/12 Sun morning", "Sat 19 Dec Sunday game"]) {
      expect(findDay(t, today)?.error, t).toBe("19 December 2026 is a Saturday, not a Sunday. Which day is it?");
    }
    // A name's word after it still leaves it to be read on its own.
    expect(findDay("Sat 19 Dec Sun Valley", today)).toMatchObject({ iso: "2026-12-19", rest: "sun valley" });
  });
  it("a weekday read as a name's word needs a name's word beside it", () => {
    // "Sun game Sat 19 Dec": nothing of a name beside "Sun", so it names a second day.
    for (const t of ["Sun game Sat 19 Dec", "the Sun game on Sat 19 Dec", "Sun morning 19/12"]) {
      expect(readEventRef(t, today), t).toEqual({ error: "19 December 2026 is a Saturday, not a Sunday. Which day is it?" });
    }
    // With one, it's the date said, "Sun" read as the name's.
    for (const t of ["Sun Valley Sat 19 Dec", "Sat 19 Dec vs Sun Valley"]) {
      const ref = readEventRef(t, today);
      expect(ref.error, t).toBeUndefined();
      expect(ref.dayISO, t).toBe("2026-12-19");
    }
  });
  it("reads who a game is against from the words after \"vs\"", () => {
    expect(readEventRef("vs Hawks Saturday", today)).toMatchObject({ dayISO: "2026-12-12", against: ["hawks"], againstName: "Hawks" });
    expect(readEventRef("the 8:30 game against Oxley", today)).toMatchObject({ against: ["oxley"], againstName: "Oxley" });
    expect(readEventRef("playing Oxley at Perry Park", today)).toMatchObject({ against: ["oxley"], againstName: "Oxley" });
    expect(readEventRef("Oxley", today).against).toEqual([]);
  });
});

describe("round 3: a weekday then \"next\"", () => {
  it("reads \"Saturday next\" as \"next Saturday\", but not \"Saturday next game\"", () => {
    expect(findDay("Saturday next", "2026-12-12")?.iso).toBe("2026-12-19");
    expect(findDay("Saturday next", "2026-12-10")?.iso).toBe(findDay("next Saturday", "2026-12-10")?.iso);
    expect(findDay("Saturday next game", "2026-12-12")?.iso).toBe("2026-12-12");
  });
});

describe("refs-only: a day or a week some way off", () => {
  it("reads \"in 3 days\" as that day, and \"in two weeks\" as the week it falls in", () => {
    expect(awayFrom("in 3 days", today)).toMatchObject({ matched: "in 3 days", iso: "2026-12-13" });
    expect(awayFrom("the game in two weeks", today)).toMatchObject({ matched: "in two weeks", week: { from: "2026-12-21", to: "2026-12-27" } });
    expect(awayFrom("in a fortnight", today)).toMatchObject({ week: { from: "2026-12-21", to: "2026-12-27" } });
    expect(awayFrom("in a week", today)).toMatchObject({ week: { from: "2026-12-14", to: "2026-12-20" } });
    expect(awayFrom("in a week's time", today)).toMatchObject({ week: { from: "2026-12-14", to: "2026-12-20" } });
    expect(awayFrom("two weeks from now", today)).toMatchObject({ week: { from: "2026-12-21", to: "2026-12-27" } });
    expect(awayFrom("a week away", today)).toMatchObject({ week: { from: "2026-12-14", to: "2026-12-20" } });
    expect(awayFrom("3 days from today", today)).toMatchObject({ iso: "2026-12-13" });
  });
  it("leaves alone a span or a day said another way", () => {
    for (const text of ["the next two weeks", "next week", "Saturday", "every week", "in the morning", "a week", "two weeks"]) expect(awayFrom(text, today), text).toBeNull();
  });
});
