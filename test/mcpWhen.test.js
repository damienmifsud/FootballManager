import { describe, it, expect } from "vitest";
import { findDay, findOneDay, findRange, explicitRange, fmtDay, dayWords, addDaysISO } from "@/lib/mcp/when";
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
    for (const words of ["Saturday 9 a.m.", "Sat 9 o'clock", "Sat 9 in the morning", "saturday 10 a.m.", "Sat 9 pm", "Saturday 12 noon", "Sat 9"]) {
      expect(findDay(words, today)?.iso, words).toBe("2026-12-12");
    }
    expect(findRange("Sat 9 o'clock", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-12", label: "Sat 12 Dec" });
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
    // A weekday agrees with any date on that weekday: the date says which one,
    // as when they're written together ("next Saturday 19 Dec").
    expect(findOneDay("Saturday's game 2027-01-09", today).iso).toBe("2027-01-09");
    expect(findOneDay("next Saturday's game 2026-12-19", today).iso).toBe("2026-12-19");
    expect(findOneDay("on Saturday", today)).toMatchObject({ iso: "2026-12-12", weekday: 6 });
    expect(findOneDay("Sat 12 Dec", today).weekday).toBeUndefined();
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
    expect(() => findRange("Sun 20 Dec to Sat 19 Dec", today)).toThrow("ends (Sat 19 Dec) before it starts (Sun 20 Dec)");
    // From and to given backwards, as a January date written with this year's number.
    expect(() => explicitRange("2026-12-28", "2026-01-03", today)).toThrow("That span ends (Sat 3 Jan) before it starts (Mon 28 Dec). Which days?");
    expect(() => explicitRange("Fri 25 Dec", "Thu 17 Dec", today)).toThrow("ends (Thu 17 Dec) before it starts (Fri 25 Dec)");
    expect(explicitRange(undefined, undefined, today)).toBeNull();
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
