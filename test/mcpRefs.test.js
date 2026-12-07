import { describe, it, expect } from "vitest";
import { brisbaneClock, findDay, findRange, fmtDay, speakTime, speakWindow, explicitRange } from "@/lib/mcp/when";
import { findEvent, pickGame, findPlayers, eventsBetween, groupEvents, groupName, groupRef, notAskedWhy, replyTarget, readTimes, begunToday, refIn, refsIn } from "@/lib/mcp/refs";
import { FAMILY_TOOLS } from "@/lib/mcp/tools/family";

// What "Saturday", "last game" and "Sam" mean to an AI assistant's tools,
// always on Brisbane's clock. Team data here is made up.

describe("Brisbane's clock, not the server's", () => {
  it("is already tomorrow in Brisbane before 10am UTC... and today after", () => {
    // 23:40 UTC on Friday is 9:40am Saturday in Brisbane.
    expect(brisbaneClock(Date.parse("2026-12-11T23:40:00Z"))).toEqual({ todayISO: "2026-12-12", nowHHMM: "09:40", weekday: 6 });
    expect(brisbaneClock(Date.parse("2026-12-12T13:59:00Z")).todayISO).toBe("2026-12-12");
    expect(brisbaneClock(Date.parse("2026-12-12T14:00:00Z")).todayISO).toBe("2026-12-13");
  });
});

describe("days in words", () => {
  const today = "2026-12-10"; // a Thursday
  it.each([
    ["today", "2026-12-10"], ["tonight", "2026-12-10"], ["tomorrow", "2026-12-11"], ["yesterday", "2026-12-09"],
    ["saturday", "2026-12-12"], ["Sat", "2026-12-12"], ["this saturday", "2026-12-12"], ["thursday", "2026-12-10"],
    ["next thursday", "2026-12-17"], ["last saturday", "2026-12-05"], ["last thursday", "2026-12-03"],
    ["13 Dec", "2026-12-13"], ["13th of December", "2026-12-13"], ["Dec 13", "2026-12-13"], ["13/12", "2026-12-13"],
    ["12 Jan", "2027-01-12"], ["2/1/27", "2027-01-02"], ["2027-03-04", "2027-03-04"], ["1 Dec", "2026-12-01"]
  ])("%s is %s", (words, iso) => {
    expect(findDay(words, today)?.iso).toBe(iso);
  });
  it("reads nothing into words with no day in them, and says when a date isn't one", () => {
    expect(findDay("vs Rovers", today)).toBeNull();
    // 31/2 used to read as no day at all, so a span from it started today;
    // it's a date that doesn't exist, so now it says so.
    expect(findDay("31/2", today)?.iso).toBeUndefined();
    expect(findDay("31/2", today).error).toContain("isn't a date on the calendar");
  });
  it("spans: this week runs Monday to Sunday; the weekend is the coming one", () => {
    expect(findRange("this week", today)).toMatchObject({ from: "2026-12-07", to: "2026-12-13" });
    expect(findRange("next week", today)).toMatchObject({ from: "2026-12-14", to: "2026-12-20" });
    expect(findRange("weekend", today)).toMatchObject({ from: "2026-12-12", to: "2026-12-13" });
    expect(findRange("weekend", "2026-12-13")).toMatchObject({ from: "2026-12-13", to: "2026-12-13" });
    expect(findRange("January", today)).toMatchObject({ from: "2027-01-01", to: "2027-01-31" });
    expect(findRange("", today)).toMatchObject({ from: "2026-12-10", to: "2026-12-23" });
    expect(findRange("next 3 days", today)).toMatchObject({ from: "2026-12-10", to: "2026-12-12" });
    expect(explicitRange("2026-12-01", "2026-12-05", today)).toMatchObject({ from: "2026-12-01", to: "2026-12-05" });
    // A span given backwards used to count as no span at all (null), and
    // set_availability then replied to the next event instead. Now it's asked
    // about, as findRange asks.
    expect(() => explicitRange("2026-12-05", "2026-12-01", today)).toThrow("That span ends (1 December 2026) before it starts (5 December 2026). Which days?");
  });
  it("speaks times the way people say them", () => {
    expect(speakTime("08:30")).toBe("8:30am");
    expect(speakTime("18:00")).toBe("6pm");
    expect(speakTime("12:15")).toBe("12:15pm");
    expect(speakWindow("17:30", "18:30")).toBe("5:30–6:30pm");
    expect(speakWindow("11:00", "13:00")).toBe("11am–1pm");
    expect(fmtDay("2027-01-02", "2026-12-10")).toBe("Sat 2 Jan 2027");
  });
});

const DOC = () => ({
  team: { name: "U9", sides: ["McKay", "McKain"] },
  players: [
    { id: "p1", name: "Sam S.", surname: "Smith", number: 7 },
    { id: "p2", name: "Sam T.", surname: "Taylor", number: 8 },
    { id: "p3", name: "Mia R.", number: 3 },
    { id: "g1", name: "Jack G.", guest: true, fromISO: "2026-11-01", untilISO: "2026-12-11" }
  ],
  fixtures: [
    { id: "a", round: 9, side: "McKay", dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", status: "upcoming" },
    { id: "b", round: 9, side: "McKain", dateISO: "2026-12-12", time: "09:30", opponent: "Lions", status: "upcoming" },
    { id: "c", round: 8, dateISO: "2026-12-05", time: "08:30", opponent: "Wolves", status: "played", us: 1, them: 0 },
    { id: "k1", dateISO: "2026-12-13", time: "09:00", opponent: "Oxley", carnivalId: "carn", status: "upcoming" },
    { id: "k2", dateISO: "2026-12-13", time: "10:00", opponent: "Souths", carnivalId: "carn", status: "upcoming" },
    { id: "w", round: 2, comp: "winter", compName: "Winterfest", dateISO: "2026-12-20", time: "08:00", opponent: "Bulls", status: "upcoming" }
  ],
  sessions: [
    { id: "t", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", startISO: "2026-11-01", untilISO: "2026-12-31" },
    { id: "carn", title: "Winter Carnival", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "14:00" },
    { id: "photo", title: "Team photos", kind: "event", recur: "once", dateISO: "2026-12-12", time: "11:00" }
  ],
  competitionSquads: { winter: ["p1", "p3"] }
});
const at = (todayISO, nowHHMM = "10:00") => ({ todayISO, nowHHMM });

describe("which event", () => {
  it("a day with a paired round and an event on it asks which, naming the pair as one", () => {
    const r = findEvent(DOC(), { event: "Saturday" }, at("2026-12-10"));
    expect(r.error).toContain("has 2 things on");
    expect(r.error).toContain("McKay vs Rovers 8:30am and McKain vs Lions 9:30am");
    expect(r.error).toContain("Team photos");
  });
  it("\"Saturday game\" is the pair, and a duty then needs its side", () => {
    const r = findEvent(DOC(), { event: "Saturday game" }, at("2026-12-10"));
    expect(r.group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(pickGame(DOC(), r.group, "", "2026-12-10").error).toContain("Which one?");
    expect(pickGame(DOC(), r.group, "McKain", "2026-12-10").game.id).toBe("b");
    expect(pickGame(DOC(), r.group, "8:30", "2026-12-10").game.id).toBe("a");
  });
  it("a carnival is one event for the day, its games inside it", () => {
    const r = findEvent(DOC(), { event: "13 Dec" }, at("2026-12-10"));
    expect(r.group.kind).toBe("session");
    expect(r.group.s.id).toBe("carn");
    expect(r.group.games.map((f) => f.id)).toEqual(["k1", "k2"]);
    expect(pickGame(DOC(), r.group, "Souths", "2026-12-10").game.id).toBe("k2");
  });
  it("\"last game\" includes one that kicked off earlier today, in Brisbane", () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => f.dateISO !== "2026-12-12");
    doc.fixtures.push({ id: "today", round: 10, dateISO: "2026-12-12", time: "07:00", opponent: "Early", status: "upcoming" });
    const r = findEvent(doc, { event: "last game" }, at("2026-12-12", "09:40"));
    expect(r.group.games.map((f) => f.id)).toEqual(["today"]);
    const before = findEvent(doc, { event: "last game" }, at("2026-12-12", "06:30"));
    expect(before.group.games[0].id).toBe("c");
  });
  it("\"next game\" is still the paired round while its second game is to come, then moves on", () => {
    expect(findEvent(DOC(), { event: "next game" }, at("2026-12-12", "08:45")).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "next game" }, at("2026-12-12", "09:45")).group.s.id).toBe("carn");
  });
  it("by opponent, the next one; weekly training by weekday is that week's occurrence", () => {
    expect(findEvent(DOC(), { event: "vs Wolves" }, at("2026-12-10")).group.games[0].id).toBe("c");
    const t = findEvent(DOC(), { event: "training thursday" }, at("2026-12-10"));
    expect(t.group).toMatchObject({ kind: "session", occ: "2026-12-10" });
    expect(findEvent(DOC(), { event: "next training" }, at("2026-12-10", "19:00")).group.occ).toBe("2026-12-17");
    expect(findEvent(DOC(), { event: "session:t@2026-12-24" }, at("2026-12-10")).group.occ).toBe("2026-12-24");
  });
  it("says plainly when nothing matches", () => {
    expect(findEvent(DOC(), { event: "vs Nobody" }, at("2026-12-10")).error).toContain('matching "nobody"');
    expect(findEvent(DOC(), { event: "game:zzz" }, at("2026-12-10")).error).toBe("There's no game with that ref on the team's schedule.");
  });
  it("a ref in another letter case is a near miss: asked about with the ref that is, never taken", () => {
    // Ids are kept as written; "game:A" once said the game wasn't on the
    // schedule any more.
    const r = findEvent(DOC(), { event: "game:A" }, at("2026-12-10"));
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("There's no game with that ref on the team's schedule. Did you mean Round 9, McKay vs Rovers, Sat 12 Dec 8:30am (ref game:a)?");
    expect(r.choices.map((c) => c.ref)).toEqual(["game:a"]);
    const t = findEvent(DOC(), { event: "session:T@2026-12-17" }, at("2026-12-10"));
    expect(t.group).toBeUndefined();
    expect(t.error).toContain("Did you mean Training, Thu 17 Dec 5:30pm (ref session:t@2026-12-17)?");
  });
  it("lists the season either side of today, across the new year", () => {
    const ev = eventsBetween(DOC(), "2026-12-28", "2027-01-03", "2026-12-20");
    expect(ev.map((e) => e.dateISO)).toEqual(["2026-12-31"]);
    expect(groupEvents(DOC(), eventsBetween(DOC(), "2026-12-12", "2026-12-12", "2026-12-10")).length).toBe(2);
  });
  it("a guest outside their dates, or a player not in a competition's squad, isn't asked", () => {
    const doc = DOC();
    const sat = findEvent(doc, { event: "Saturday game" }, at("2026-12-10")).group;
    expect(notAskedWhy(doc, sat, doc.players[3], "2026-12-10")).toContain("guest dates end Fri 11 Dec");
    const winter = findEvent(doc, { event: "vs Bulls" }, at("2026-12-10")).group;
    expect(notAskedWhy(doc, winter, doc.players[1], "2026-12-10")).toContain("isn't in the squad for Winterfest");
    expect(notAskedWhy(doc, winter, doc.players[0], "2026-12-10")).toBeNull();
  });
});

describe("which event, by date as assistants send it", () => {
  it("an ISO date, a dd/mm date and the tools' own \"Sat 12 Dec\" name that day", () => {
    for (const event of ["2026-12-12", "12/12", "Sat 12 Dec", "Saturday 12 December"]) {
      const r = findEvent(DOC(), { event }, at("2026-12-10"));
      expect(r.error, event).toContain("Sat 12 Dec has 2 things on");
    }
    expect(findEvent(DOC(), { event: "game", date: "2026-12-12" }, at("2026-12-10")).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "game 2026-12-12" }, at("2026-12-10")).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "game", date: "12/12" }, at("2026-12-10")).group.games.map((f) => f.id)).toEqual(["a", "b"]);
  });
  it("possessives: \"Saturday's game\", \"tomorrow's training\", \"today's training\"", () => {
    expect(findEvent(DOC(), { event: "Saturday's game" }, at("2026-12-10")).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "Saturday’s game" }, at("2026-12-10")).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "tomorrow's training" }, at("2026-12-09")).group).toMatchObject({ kind: "session", occ: "2026-12-10" });
    expect(findEvent(DOC(), { event: "today's training" }, at("2026-12-10")).group).toMatchObject({ kind: "session", occ: "2026-12-10" });
  });
  it("a weekday with a date is that date, not the coming one; one that doesn't fit is asked about", () => {
    // Sunday 20 December is the Winterfest game, a week after the carnival on Sunday 13th.
    expect(findEvent(DOC(), { event: "Sunday 20 December" }, at("2026-12-10")).group.games[0].id).toBe("w");
    expect(findEvent(DOC(), { event: "game", date: "Sun 20 Dec" }, at("2026-12-10")).group.games[0].id).toBe("w");
    expect(findEvent(DOC(), { event: "game", date: "Sat 19 Dec" }, at("2026-12-10")).error).toContain("no game on Sat 19 Dec");
    const wrong = findEvent(DOC(), { event: "Fri 12 Dec" }, at("2026-12-10"));
    expect(wrong.group).toBeUndefined();
    expect(wrong.error).toBe("12 December 2026 is a Saturday, not a Friday. Which day is it?");
    expect(findEvent(DOC(), { event: "Saturday", date: "2026-12-13" }, at("2026-12-10")).error).toContain("is a Sunday, not a Saturday");
  });
  it("a weekday or \"tomorrow\" in `event` and the date in `date` both name the day, and must agree", () => {
    // Each used to leave its weekday behind as a word to match ("saturdays",
    // "thursday"), so it said there was no game that day when there was.
    const T = at("2026-12-10");
    expect(findEvent(DOC(), { event: "Saturday's game", date: "2026-12-12" }, T).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "Saturday game", date: "2026-12-12" }, T).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(DOC(), { event: "Thursday training", date: "17 Dec" }, T).group).toMatchObject({ kind: "session", occ: "2026-12-17" });
    expect(findEvent(DOC(), { event: "tomorrow's training", date: "2026-12-10" }, at("2026-12-09")).group).toMatchObject({ kind: "session", occ: "2026-12-10" });
    // A weekday alone agrees with any date on that weekday, not only the
    // coming one: the date says which.
    expect(findEvent(DOC(), { event: "Sunday's game", date: "2026-12-20" }, T).group.games[0].id).toBe("w");
    expect(findEvent(DOC(), { event: "on Sunday", date: "2026-12-20" }, T).group.games[0].id).toBe("w");
    // "Next Sunday" is Sun 13 Dec, its own day: with the 20th it's a question.
    expect(findEvent(DOC(), { event: "next Sunday's game", date: "2026-12-20" }, T).error).toBe('"next sunday" is Sun 13 Dec, but "2026-12-20" is Sun 20 Dec. Which day is it?');
    // Two days that disagree are asked about; neither is picked.
    expect(findEvent(DOC(), { event: "Saturday's game", date: "2026-12-17" }, T).error).toBe("17 December 2026 is a Thursday, not a Saturday. Which day is it?");
    expect(findEvent(DOC(), { event: "tomorrow's training", date: "2026-12-17" }, T).error).toBe('"tomorrow" is Fri 11 Dec, but "2026-12-17" is Thu 17 Dec. Which day is it?');
    expect(findEvent(DOC(), { event: "game on 13 Dec", date: "2026-12-12" }, T).error).toBe('"13 dec" is Sun 13 Dec, but "2026-12-12" is Sat 12 Dec. Which day is it?');
  });
  it("a time after a weekday is a time, not a day in January", () => {
    // "Saturday 9 a.m." once read as Saturday 9 January, so a reply could go
    // to a January game whose name happened to fit the leftover words.
    const doc = DOC();
    doc.fixtures.push({ id: "jan", round: 13, dateISO: "2027-01-09", time: "09:00", opponent: "Mitchelton", venue: "Albany Creek", status: "upcoming" });
    const r = findEvent(doc, { event: "game", date: "Saturday 9 a.m." }, at("2026-12-10"));
    expect(r.group).toBeUndefined();
    expect(r.error).toContain("on Sat 12 Dec");
  });
});

describe("which event, by the ref another answer gave", () => {
  it("a carnival game's ref is its carnival day: the reply and who's in are the carnival's, the game is kept for a duty", () => {
    const r = findEvent(DOC(), { event: "game:k1" }, at("2026-12-10"));
    expect(r.group).toMatchObject({ kind: "session", occ: "2026-12-13" });
    expect(r.group.s.id).toBe("carn");
    expect(r.game.id).toBe("k1");
    expect(replyTarget(r.group)).toEqual({ kind: "session", id: "carn", occ: "2026-12-13" });
  });
  it("a ref still counts with \"game\" in front or a date beside it, and a date that disagrees is asked about", () => {
    // set_availability puts `what` in front of the event; findEvent adds `date`.
    expect(findEvent(DOC(), { event: "game game:k1" }, at("2026-12-10")).game.id).toBe("k1");
    expect(findEvent(DOC(), { event: "game:k1", date: "2026-12-13" }, at("2026-12-10")).group.s.id).toBe("carn");
    expect(findEvent(DOC(), { event: "game:k1", date: "Sat 12 Dec" }, at("2026-12-10")).error).toBe("That ref is for Sun 13 Dec, not Sat 12 Dec. Which day is it?");
    expect(findEvent(DOC(), { event: "training session:t@2026-12-24", date: "2026-12-17" }, at("2026-12-10")).error).toContain("is for Thu 24 Dec, not Thu 17 Dec");
    // A session's ref without its date: the date beside it, else the next one (not last month's).
    expect(findEvent(DOC(), { event: "session:t", date: "17/12" }, at("2026-12-10")).group.occ).toBe("2026-12-17");
    expect(findEvent(DOC(), { event: "session:t" }, at("2026-12-10", "19:00")).group.occ).toBe("2026-12-17");
    // A weekday on its own beside a ref is that weekday, not the coming one.
    expect(findEvent(DOC(), { event: "game:w", date: "Sunday" }, at("2026-12-10")).game.id).toBe("w");
    expect(findEvent(DOC(), { event: "game:w", date: "Saturday" }, at("2026-12-10")).error).toBe("That ref is for Sun 20 Dec, not a Saturday. Which day is it?");
  });
  it("an ordinary game's ref is still its round", () => {
    const r = findEvent(DOC(), { event: "game:b" }, at("2026-12-10"));
    expect(r.group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(r.game.id).toBe("b");
    expect(replyTarget(r.group)).toEqual({ kind: "game", id: "a" });
  });
});

describe("a round whose two sides play on different days", () => {
  // McKain's game moved to Sunday; no carnival that weekend.
  const SPLIT = () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => !f.carnivalId).map((f) => (f.id === "b" ? { ...f, dateISO: "2026-12-13" } : f));
    doc.sessions = doc.sessions.filter((s) => s.id !== "carn");
    return doc;
  };
  it("is two events, each listed on its own day", () => {
    const groups = groupEvents(SPLIT(), eventsBetween(SPLIT(), "2026-12-12", "2026-12-13", "2026-12-10")).filter((g) => g.kind === "game");
    expect(groups.map((g) => [g.dateISO, g.games.map((f) => f.id)])).toEqual([["2026-12-12", ["a"]], ["2026-12-13", ["b"]]]);
    // Asked for Sunday alone, McKay's Saturday game isn't in it.
    expect(groupEvents(SPLIT(), eventsBetween(SPLIT(), "2026-12-13", "2026-12-13", "2026-12-10")).flatMap((g) => g.games.map((f) => f.id))).toEqual(["b"]);
  });
  it("is found and timed by each game's own day", () => {
    expect(findEvent(SPLIT(), { event: "Sunday" }, at("2026-12-10")).group.games.map((f) => f.id)).toEqual(["b"]);
    // Saturday 10am: McKay has played, McKain plays tomorrow.
    expect(findEvent(SPLIT(), { event: "next game" }, at("2026-12-12", "10:00")).group).toMatchObject({ dateISO: "2026-12-13" });
    // On Sunday, McKain's game is today's, not one that has already happened.
    expect(findEvent(SPLIT(), { event: "next game" }, at("2026-12-13", "08:00")).group).toMatchObject({ dateISO: "2026-12-13" });
  });
  it("named by round alone, asks which day's game", () => {
    const r = findEvent(SPLIT(), { event: "Round 9" }, at("2026-12-10"));
    expect(r.error).toContain("That could be 2 things");
    expect(r.choices.map((c) => c.ref)).toEqual(["game:a", "game:b"]);
  });
  it("still takes one reply for both games, and each game's name says so", () => {
    // The rsvp route copies a reply to the other side's game whatever its
    // day, as the site's reply sheet says ("Your reply covers both games").
    const doc = SPLIT();
    const [sat, sun] = groupEvents(doc, eventsBetween(doc, "2026-12-12", "2026-12-13", "2026-12-10")).filter((g) => g.kind === "game");
    expect([sat.alsoCovers.id, sun.alsoCovers.id]).toEqual(["b", "a"]);
    expect(groupName(doc, sat, "2026-12-10")).toBe("Round 9, McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am)");
    expect(groupName(doc, sun, "2026-12-10")).toBe("Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am)");
    // A span of Saturday alone still knows about Sunday's game.
    const [satOnly] = groupEvents(doc, eventsBetween(doc, "2026-12-12", "2026-12-12", "2026-12-10")).filter((g) => g.kind === "game");
    expect(satOnly.alsoCovers.id).toBe("b");
    expect(findEvent(doc, { event: "game", date: "Sun 13 Dec" }, at("2026-12-10")).group.alsoCovers.id).toBe("a");
    expect(findEvent(doc, { event: "game:b" }, at("2026-12-10")).group.alsoCovers.id).toBe("a");
    // Saturday 10am: McKay kicked off at 8:30, so Sunday's name says that the
    // reply on Saturday's game changes too. Likewise once it's marked played,
    // or its day is gone, whatever the clock.
    const kicked = "Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too)";
    const next = findEvent(doc, { event: "next game" }, at("2026-12-12", "10:00")).group;
    expect(groupName(doc, next, "2026-12-12")).toBe(kicked);
    expect(groupName(doc, findEvent(doc, { event: "game", date: "Sun 13 Dec" }, at("2026-12-12", "08:00")).group, "2026-12-12")).toContain("(one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am)");
    const played = { ...doc, fixtures: doc.fixtures.map((f) => (f.id === "a" ? { ...f, status: "played" } : f)) };
    const [, sunPlayed] = groupEvents(played, eventsBetween(played, "2026-12-12", "2026-12-13", "2026-12-12")).filter((g) => g.kind === "game");
    expect(groupName(played, sunPlayed, "2026-12-12")).toBe(kicked);
    expect(groupName(doc, sun, "2026-12-13")).toBe(kicked);
    // A round on one day has nothing extra to say.
    expect(findEvent(DOC(), { event: "Saturday game" }, at("2026-12-10")).group.alsoCovers).toBeUndefined();
  });
});

// set_availability itself, with a stand-in for the site: the family of p1
// on one team, and a route that records what it was asked to write.
function replyAs(doc, { todayISO = "2026-12-10", nowHHMM = "10:00", own = ["p1"] } = {}) {
  const team = { teamSlug: "u9", teamName: "U9", mine: true, hats: [{ role: "parent", playerIds: own }] };
  const choice = { slug: "u9", teamName: "U9", team, hat: team.hats[0] };
  const posts = [];
  const ctx = {
    todayISO, nowHHMM, person: { teams: [team] },
    pick: () => choice,
    doc: async () => doc,
    write: async (_slug, fn) => fn(),
    route: async (_name, { body }) => { posts.push(body); return { ok: true, data: { entry: body.status ? { status: body.status, ...(body.reason ? { reason: body.reason } : {}) } : null } }; },
    forget() {},
    audit: async () => {}
  };
  const tool = FAMILY_TOOLS.find((t) => t.name === "set_availability");
  return { posts, reply: (replies) => tool.run({ replies }, ctx) };
}

// The rule: a reply saves only when its event is a ref. Anything else (a
// day, "next game", a span) saves nothing; the answer says what the words
// were read as, with each event's ref, and asks to check with the person.
// The read-back, with nothing written:
async function readBackOf({ posts, reply }, replies) {
  let said = "";
  await reply(replies).then(() => { throw new Error(`saved in one step: ${JSON.stringify(replies)}`); }, (e) => { said = e.message; });
  expect(said).toMatch(/^Not saved yet\. /);
  expect(posts).toEqual([]);
  return said;
}
// One event read back; its ref sent back (with no date, from or to, as the
// read-back says) saves exactly that event. Returns the second answer.
// When the reply named more players than the event is for, the read-back
// names the player to send it for.
async function readBackThenSave(h, r, ref) {
  const said = await readBackOf(h, [r]);
  expect(said).toMatch(/^Not saved yet\. I read /);
  expect(said).toContain(`(ref ${ref}). Ask the person if that's the one. If they say yes, call set_availability again with `);
  const [, player] = said.match(new RegExp(`again with (?:player "([^"]+)" and )?event "${ref}"`)) || [];
  expect(said).toMatch(new RegExp(`again with (?:player "[^"]+" and )?event "${ref}"`));
  return h.reply([{ ...r, ...(player ? { player } : {}), event: ref, date: undefined, from: undefined, to: undefined }]);
}
// Several events read back (a span): each named with its ref and whose it
// is; one reply per ref sent back saves exactly those. `refs`: [player, ref].
async function readBackThenSaveAll(h, r, refs) {
  const said = await readBackOf(h, [r]);
  expect(said).toContain("Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref");
  for (const [player, ref] of refs) expect(said).toContain(`player "${player}" with event "${ref}"`);
  return h.reply(refs.map(([player, ref]) => ({ ...r, player, event: ref, date: undefined, from: undefined, to: undefined })));
}

describe("set_availability, on dates", () => {
  it("a span given backwards, with an event beside it, writes nothing and asks", async () => {
    const { posts, reply } = replyAs(DOC());
    await expect(reply([{ player: "Sam S.", what: "training", event: "training", from: "Fri 25 Dec", to: "Thu 17 Dec", status: "out" }])).rejects.toThrow("That span ends (17 December 2026) before it starts (25 December 2026). Which days?");
    expect(posts).toEqual([]);
  });
  it("a reply to one day of a split round says it covers the other day's game too", async () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => !f.carnivalId).map((f) => (f.id === "b" ? { ...f, dateISO: "2026-12-13" } : f));
    doc.sessions = doc.sessions.filter((s) => s.id !== "carn");
    const h = replyAs(doc);
    const r = { player: "Sam S.", what: "game", from: "Sat 12 Dec", to: "Sat 12 Dec", status: "out", reason: "Away" };
    expect(await readBackOf(h, [r])).toContain("McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am) (ref game:a)");
    const text = await readBackThenSave(h, r, "game:a");
    expect(text).toContain("McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am)");
    expect(h.posts).toEqual([{ kind: "game", id: "a", playerId: "p1", status: "out", reason: "Away", teamSlug: "u9" }]);
  });
});

describe("\"next game\" for a family", () => {
  // Winterfest (squad p1, p3) on Sunday 20th; a league game on Saturday 26th.
  const DOC2 = () => {
    const doc = DOC();
    doc.fixtures.push({ id: "x", round: 10, dateISO: "2026-12-26", time: "08:00", opponent: "Hawks", status: "upcoming" });
    return doc;
  };
  const when = { ...at("2026-12-14"), kinds: ["game"] };
  it("is the next one their child is asked about, as the site's Home card", () => {
    expect(findEvent(DOC2(), { event: "next game" }, { ...when, playerIds: ["p2"] }).group.games[0].id).toBe("x");
    expect(findEvent(DOC2(), { event: "next game" }, { ...when, playerIds: ["p1"] }).group.games[0].id).toBe("w");
    expect(findEvent(DOC2(), { event: "next game" }, { ...when, playerIds: ["p2", "p3"] }).group.games[0].id).toBe("w");
    expect(findEvent(DOC2(), {}, { ...when, playerIds: ["p2"] }).group.games[0].id).toBe("x");
  });
  it("without players, or when none of theirs is asked, is the team's next one", () => {
    expect(findEvent(DOC2(), { event: "next game" }, when).group.games[0].id).toBe("w");
    expect(findEvent(DOC2(), { event: "next game" }, { ...when, playerIds: ["g1"] }).group.games[0].id).toBe("w");
  });
  it("\"last game\" likewise skips a competition their child wasn't in", () => {
    const after = { ...at("2026-12-21"), kinds: ["game"] };
    expect(findEvent(DOC2(), { event: "last game" }, after).group.games[0].id).toBe("w");
    // Sunday 13th's carnival games were the last ones before Winterfest.
    expect(findEvent(DOC2(), { event: "last game" }, { ...after, playerIds: ["p2"] }).group).toMatchObject({ kind: "session", occ: "2026-12-13" });
  });
});

describe("a time in the words", () => {
  it("reads clock times, never a bare number", () => {
    expect(readTimes("Saturday 8:30 game").times).toEqual(["08:30", "20:30"]);
    expect(readTimes("9am training").times).toEqual(["09:00"]);
    expect(readTimes("the 6 pm session").times).toEqual(["18:00"]);
    expect(readTimes("12pm").times).toEqual(["12:00"]);
    expect(readTimes("12am").times).toEqual(["00:00"]);
    expect(readTimes("8.30am").times).toEqual(["08:30"]);
    expect(readTimes("13:15 game").times).toEqual(["13:15"]);
    expect(readTimes("9 o'clock").times).toEqual(["09:00", "21:00"]);
    for (const t of ["round 9 game", "#7 game", "vs Rovers", "number 8"]) expect(readTimes(t).times).toEqual([]);
    expect(readTimes("Saturday 8:30 game").rest).not.toContain("8");
  });
  it("picks the game of a pair that kicks off then, and says so when nothing does", () => {
    const r = findEvent(DOC(), { event: "Saturday 9:30 game" }, at("2026-12-10"));
    expect(r.group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(r.game.id).toBe("b");
    expect(findEvent(DOC(), { event: "the 8:30 game" }, at("2026-12-10")).game.id).toBe("a");
    const t = findEvent(DOC(), { event: "5:30 training" }, at("2026-12-10", "09:00"));
    expect(t.group).toMatchObject({ kind: "session", occ: "2026-12-10" });
    expect(findEvent(DOC(), { event: "Saturday 10am game" }, at("2026-12-10")).error).toContain("at 10am");
  });
});

describe("which player", () => {
  const players = DOC().players;
  it("first names that two share ask, unless one is the family's own", () => {
    expect(findPlayers(players, "Sam").error).toContain("Sam Smith or Sam Taylor");
    expect(findPlayers(players, "Sam", { own: ["p2"] }).players.map((p) => p.id)).toEqual(["p2"]);
    expect(findPlayers(players, "Sam T").players[0].id).toBe("p2");
    expect(findPlayers(players, "Taylor").players[0].id).toBe("p2");
  });
  it("numbers, lists, and the family's own words", () => {
    expect(findPlayers(players, "#3").players[0].id).toBe("p3");
    expect(findPlayers(players, "number 7").players[0].id).toBe("p1");
    expect(findPlayers(players, "Mia and Sam S.").players.map((p) => p.id)).toEqual(["p3", "p1"]);
    expect(findPlayers(players, "my kids", { own: ["p1", "p3"] }).players.map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(findPlayers(players, "me", { own: ["p3"], selfIds: ["p3"] }).players[0].id).toBe("p3");
    expect(findPlayers(players, "me", { own: ["p3"] }).error).toContain("isn't a player");
  });
  it("a better fit on another child still asks when the person's own child fits too", () => {
    const list = [{ id: "own", name: "Sam T.", surname: "Thomas" }, { id: "k", name: "Thomas K.", surname: "King" }];
    expect(findPlayers(list, "Thomas", { own: ["own"] }).error).toContain("Which one?");
    expect(findPlayers(list, "Thomas").players[0].id).toBe("k");
    expect(findPlayers(list, "Thomas K", { own: ["own"] }).players[0].id).toBe("k");
  });
  it("a family can't name someone else's child", () => {
    expect(findPlayers(players, "Mia", { own: ["p1"], onlyOwn: true }).error).toContain("only answer for your own child");
  });
});

describe("which player, when a name fits more than one", () => {
  it("an exact full name is that child, even when the person's own child's surname starts the same", () => {
    // These once asked "Tom Ng or Tom Nguyen?" of a parent who typed Tom Ng.
    const toms = [{ id: "own", name: "Tom N.", surname: "Nguyen" }, { id: "o", name: "Tom N.", surname: "Ng" }];
    expect(findPlayers(toms, "Tom Ng", { own: ["own"] }).players.map((p) => p.id)).toEqual(["o"]);
    expect(findPlayers(toms, "Tom Nguyen", { own: ["own"] }).players.map((p) => p.id)).toEqual(["own"]);
    const jacks = [{ id: "own", name: "Jack S.", surname: "Smithers" }, { id: "o", name: "Jack S.", surname: "Smith" }];
    expect(findPlayers(jacks, "Jack Smith", { own: ["own"] }).players.map((p) => p.id)).toEqual(["o"]);
    expect(findPlayers([{ id: "own", name: "Ava Brownlow" }, { id: "o", name: "Ava Brown" }], "Ava Brown", { own: ["own"] }).players.map((p) => p.id)).toEqual(["o"]);
  });
  it("when others fit better, the person's own child that fits too is among the choices, and namesakes can be told apart", () => {
    const list = [{ id: "own", name: "Sam T.", surname: "Thomas" }, { id: "k1", name: "Thomas" }, { id: "k2", name: "Thomas" }];
    const r = findPlayers(list, "Thomas", { own: ["own"] });
    expect(r.error).toBe('"Thomas" could be Thomas (player:k1) or Thomas (player:k2) or Sam Thomas. Which one?');
    expect(r.choices).toEqual(["Thomas (player:k1)", "Thomas (player:k2)", "Sam Thomas"]);
    // Every choice reads back as its one player.
    expect(r.choices.map((c) => findPlayers(list, c, { own: ["own"] }).players.map((p) => p.id))).toEqual([["k1"], ["k2"], ["own"]]);
    // With shirt numbers, a namesake is told apart by number instead.
    const numbered = [{ id: "k1", name: "Thomas", number: 4 }, { id: "k2", name: "Thomas", number: 11 }];
    const n = findPlayers(numbered, "Thomas");
    expect(n.choices).toEqual(["Thomas #4", "Thomas #11"]);
    expect(findPlayers(numbered, "Thomas #11").players[0].id).toBe("k2");
    expect(findPlayers(numbered, "Thomas (#4)").players[0].id).toBe("k1");
    expect(findPlayers(numbered, "Thomas #7").error).toBe('Nobody called "Thomas" wears 7.');
  });
});

describe("a time and the words must name the same game", () => {
  // Round 11 is McKay vs Bulls at 8:30 and McKain vs Hawks at 9:30 on Sat 9
  // Jan; the carnival on Sun 13 Dec is Ipswich at 9:00 and Logan at 10:30.
  const PAIR = () => {
    const doc = DOC();
    doc.fixtures.push(
      { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", venue: "Perry Park – Field 1", pitch: "1", status: "upcoming" },
      { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks", venue: "Perry Park – Field 2", pitch: "2", status: "upcoming" }
    );
    doc.fixtures = doc.fixtures.map((f) => (f.id === "k2" ? { ...f, time: "10:30", opponent: "Logan" } : f.id === "k1" ? { ...f, opponent: "Ipswich" } : f));
    return doc;
  };
  const T = at("2026-12-10");
  it("names no game when the time fits one and the opponent or side the other, so a duty asks which", () => {
    // These once put the duty on the 8:30 game (Bulls, McKay) without a word.
    for (const event of ["the Hawks game at 8:30 on Sat 9 Jan", "McKain 8:30 game Sat 9 Jan"]) {
      const r = findEvent(PAIR(), { event }, T);
      expect(r.group.games.map((f) => f.id), event).toEqual(["f4", "f5"]);
      expect(r.game, event).toBeUndefined();
      expect(pickGame(PAIR(), r.group, "", "2026-12-10").error).toContain("Which one?");
    }
    // Carnival too: Logan plays at 10:30, not 9.
    const k = findEvent(PAIR(), { event: "the Logan game at 9am Sunday" }, T);
    expect(k.group).toMatchObject({ kind: "session", occ: "2026-12-13" });
    expect(k.game).toBeUndefined();
  });
  it("still names the game when the time and the words agree", () => {
    expect(findEvent(PAIR(), { event: "the Bulls game at 8:30 on Sat 9 Jan" }, T).game.id).toBe("f4");
    expect(findEvent(PAIR(), { event: "McKain 9:30 game Sat 9 Jan" }, T).game.id).toBe("f5");
    expect(findEvent(PAIR(), { event: "Perry Park 9:30 Sat 9 Jan" }, T).game.id).toBe("f5");
    expect(findEvent(PAIR(), { event: "the Ipswich game at 9am Sunday" }, T).game.id).toBe("k1");
    expect(findEvent(PAIR(), { event: "Winter Carnival 10:30am" }, T).game.id).toBe("k2");
  });
});

describe("a day named in words that don't add up", () => {
  const T = at("2026-12-10");
  it("a weekday with a bare number is asked about, never matched against a venue's number", () => {
    // "Sat 9" once left "9" to match " 9" in "Field 9", and the reply went to 12 Dec.
    const doc = DOC();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "a" ? { ...f, venue: "Perry Park – Field 9" } : f));
    const r = findEvent(doc, { event: "game", date: "Sat 9" }, T);
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("\"sat 9\" could be Saturday the 9th or 9 o'clock on Saturday. Which is it? Say \"Sat 9 Jan 2027\" or \"Sat 12 Dec 9 o'clock\".");
    expect(findEvent(doc, { event: "game", date: "Sat 12 Dec 9 o'clock" }, T).error).toContain("There's no game at 9am on Sat 12 Dec");
  });
  it("\"this\" or \"last Saturday\" with a date on another Saturday is a question", () => {
    expect(findEvent(DOC(), { event: "last Saturday's game", date: "2026-12-19" }, T).error).toBe('"last saturday" is Sat 5 Dec, but "2026-12-19" is Sat 19 Dec. Which day is it?');
    expect(findEvent(DOC(), { event: "this Saturday", date: "2026-12-19" }, T).error).toBe('"this saturday" is Sat 12 Dec, not Sat 19 Dec. Which day is it?');
    expect(findEvent(DOC(), { event: "this Saturday's game", date: "2026-12-12" }, T).group.games.map((f) => f.id)).toEqual(["a", "b"]);
  });
  it("a weekday word in an opponent's name, beside its date, is a word to match, not a second day", () => {
    const doc = DOC();
    doc.fixtures.push({ id: "sv", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Sun Valley", venue: "Saturn Park", status: "upcoming" });
    expect(findEvent(doc, { event: "vs Sun Valley", date: "Sat 19 Dec" }, T).group.games[0].id).toBe("sv");
    expect(findEvent(doc, { event: "Sun Valley", date: "2026-12-19" }, T).group.games[0].id).toBe("sv");
    // Only as a whole word: "Sat" is not the start of "Saturn Park".
    expect(findEvent(doc, { event: "Sat", date: "2026-12-20" }, T).error).toBe("20 December 2026 is a Sunday, not a Saturday. Which day is it?");
    // With it as a word nothing matches: then it was a day, and that's the question.
    expect(findEvent(doc, { event: "Sunday game", date: "Sat 19 Dec" }, T).error).toBe("19 December 2026 is a Saturday, not a Sunday. Which day is it?");
    expect(findEvent(doc, { event: "Saturday vs Sun Valley" }, T).error).toBe('"sun" is Sun 13 Dec, but "saturday" is Sat 12 Dec. Which day is it?');
  });
});

describe("a time or weekday alone, when today's has already started", () => {
  const DOC3 = () => ({
    team: { name: "U9" },
    players: [{ id: "p1", name: "Sam S.", surname: "Smith" }],
    fixtures: [
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", status: "upcoming" },
      { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", status: "upcoming" }
    ],
    sessions: [{ id: "t", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", startISO: "2026-11-01", untilISO: "2026-12-31" }]
  });
  it("asks: today's, or the next one?", () => {
    // Sat 9am, just after today's 8:30 kick-off: once written to next week's game.
    const r = findEvent(DOC3(), { event: "the 8:30 game" }, at("2026-12-12", "09:00"));
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1) has already started today. Do you mean today's, or the next one: Round 10 vs Lions, Sat 19 Dec 8:30am (ref game:f2)?");
    expect(r.choices.map((c) => c.ref)).toEqual(["game:f1", "game:f2"]);
    expect(r.groups).toBeUndefined();
    // Thu 7:30pm, after training: once written to today's finished session.
    const t = findEvent(DOC3(), { event: "training Thursday" }, at("2026-12-10", "19:30"));
    expect(t.error).toBe("Training, Thu 10 Dec 5:30pm (ref session:t@2026-12-10) has already finished today. Do you mean today's, or the next one: Training, Thu 17 Dec 5:30pm (ref session:t@2026-12-17)?");
    expect(findEvent(DOC3(), { event: "Thursday" }, at("2026-12-10", "17:45")).error).toContain("has already started today");
    expect(findEvent(DOC3(), { event: "Saturday 8:30" }, at("2026-12-12", "09:00")).error).toContain("(ref game:f1) has already started today");
    // Each choice reads back.
    expect(findEvent(DOC3(), { event: "session:t@2026-12-17" }, at("2026-12-10", "19:30")).group.occ).toBe("2026-12-17");
  });
  it("takes the one meant when the words say which, or nothing has started", () => {
    expect(findEvent(DOC3(), { event: "the 8:30 game" }, at("2026-12-12", "08:00")).group.games[0].id).toBe("f1");
    expect(findEvent(DOC3(), { event: "next 8:30 game" }, at("2026-12-12", "09:00")).group.games[0].id).toBe("f2");
    expect(findEvent(DOC3(), { event: "today's training" }, at("2026-12-10", "19:30")).group.occ).toBe("2026-12-10");
    expect(findEvent(DOC3(), { event: "next training" }, at("2026-12-10", "19:30")).group.occ).toBe("2026-12-17");
    expect(findEvent(DOC3(), { event: "training", date: "2026-12-10" }, at("2026-12-10", "19:30")).group.occ).toBe("2026-12-10");
    expect(findEvent(DOC3(), { event: "training Thursday" }, at("2026-12-10", "17:00")).group.occ).toBe("2026-12-10");
  });
});

describe("a round whose two games have no date yet", () => {
  // Both undated: once two events, so "out" for one and "in" for the other
  // were both sent, and the last answer won on both games.
  const UNDATED = () => {
    const doc = DOC();
    doc.fixtures.push(
      { id: "u1", round: 11, side: "McKay", dateISO: "", opponent: "Hawks", status: "upcoming" },
      { id: "u2", round: 11, side: "McKain", opponent: "Eagles", status: "upcoming" }
    );
    return doc;
  };
  const T = at("2026-12-10");
  it("is one event, as a pair on one day is, and its name says so", () => {
    const hawks = findEvent(UNDATED(), { event: "vs Hawks" }, T).group;
    const eagles = findEvent(UNDATED(), { event: "vs Eagles" }, T).group;
    expect(hawks.games.map((f) => f.id)).toEqual(["u1", "u2"]);
    expect(groupRef(eagles)).toBe(groupRef(hawks));
    expect(groupName(UNDATED(), hawks, "2026-12-10")).toBe("Round 11, date to be confirmed: McKay vs Hawks and McKain vs Eagles");
    const byRef = findEvent(UNDATED(), { event: "game:u2" }, T);
    expect(byRef.group.games.map((f) => f.id)).toEqual(["u1", "u2"]);
    expect(byRef.game.id).toBe("u2");
    expect(pickGame(UNDATED(), hawks, "McKain", "2026-12-10").game.id).toBe("u2");
    expect(pickGame(UNDATED(), hawks, "", "2026-12-10").error).toBe("Round 11 (date to be confirmed) has 2 games: McKay vs Hawks (ref game:u1) and McKain vs Eagles (ref game:u2). Which one? Say the side, or send its ref.");
  });
  it("two different answers for its two games are a question, and nothing is sent", async () => {
    const { posts, reply } = replyAs(UNDATED());
    await expect(reply([{ player: "Sam S.", event: "vs Hawks", status: "out", reason: "Away" }, { player: "Sam S.", event: "vs Eagles", status: "in" }])).rejects.toThrow("can't be out for one and in for the other");
    expect(posts).toEqual([]);
    const ok = replyAs(UNDATED());
    expect(await readBackThenSave(ok, { player: "Sam S.", event: "vs Eagles", status: "in" }, "round:u1")).toContain("This covers both the McKay and McKain games.");
    expect(ok.posts).toEqual([{ kind: "game", id: "u1", playerId: "p1", status: "in", teamSlug: "u9" }]);
  });
});

describe("every name the tools print reads back as that event", () => {
  // One of each: a single game, a paired round, a round split over two days
  // (one opponent with brackets in its name), one whose other game is
  // cancelled, a carnival, training, an event, a game vs TBC, another
  // competition's game against a team with a weekday in its name, an
  // undated game and an undated pair.
  const ALL = () => ({
    team: { name: "U9", sides: ["McKay", "McKain"] },
    players: [{ id: "p1", name: "Sam S.", surname: "Smith" }],
    fixtures: [
      { id: "s9", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park", status: "upcoming" },
      { id: "x10a", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", status: "upcoming" },
      { id: "x10b", round: 10, side: "McKain", dateISO: "2026-12-20", time: "09:30", opponent: "Tigers (Blue)", status: "upcoming" },
      { id: "p11a", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", status: "upcoming" },
      { id: "p11b", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks", status: "upcoming" },
      { id: "y14a", round: 14, side: "McKay", dateISO: "2027-01-16", time: "08:30", opponent: "Sharks", status: "upcoming" },
      { id: "y14b", round: 14, side: "McKain", dateISO: "2027-01-17", opponent: "Jets", status: "cancelled" },
      { id: "t15", round: 15, dateISO: "2027-01-23", time: "08:30", opponent: "", status: "upcoming" },
      { id: "w2", round: 2, comp: "winter", compName: "Winterfest", dateISO: "2027-01-02", time: "08:00", opponent: "Sun Valley", status: "upcoming" },
      { id: "k1", dateISO: "2026-12-13", time: "09:00", opponent: "Ipswich", carnivalId: "carn", status: "upcoming" },
      { id: "k2", dateISO: "2026-12-13", time: "10:30", opponent: "Logan", carnivalId: "carn", status: "upcoming" },
      { id: "u12", round: 12, dateISO: "", opponent: "Wolves", status: "upcoming" },
      { id: "u13a", round: 13, side: "McKay", opponent: "Eagles", status: "upcoming" },
      { id: "u13b", round: 13, side: "McKain", dateISO: "", time: "10:00", opponent: "Owls", status: "upcoming" }
    ],
    sessions: [
      { id: "t", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", startISO: "2026-11-01", untilISO: "2027-01-31" },
      { id: "carn", title: "Summer Cup", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "13:00" },
      { id: "photo", title: "Team photos", kind: "event", recur: "once", dateISO: "2026-12-12", time: "11:00" }
    ]
  });
  const T = at("2026-12-10");
  const doc = ALL();
  const groups = [
    ...groupEvents(doc, eventsBetween(doc, "2026-11-01", "2027-01-31", T.todayISO), T),
    ...["game:u12", "game:u13b"].map((event) => findEvent(doc, { event }, T).group)
  ];
  it("covers each kind of event", () => {
    const keys = groups.map(groupRef);
    for (const k of ["game:s9", "game:x10a", "game:x10b", "round:p11a", "game:y14a", "game:y14b", "game:t15", "game:w2", "session:carn@2026-12-13", "session:t@2026-12-10", "session:photo@2026-12-12", "game:u12", "round:u13a"]) expect(keys).toContain(k);
  });
  it.each(groups.map((g) => [groupName(doc, g, T.todayISO), groupRef(g)]))("%s", (name, ref) => {
    const r = findEvent(doc, { event: name }, T);
    expect(r.error).toBeUndefined();
    expect(groupRef(r.group)).toBe(ref);
    // As the questions print it, with its ref beside it.
    expect(groupRef(findEvent(doc, { event: `${name} (ref ${ref})` }, T).group)).toBe(ref);
  });
  it("a question that lists events names each with its ref, and each reads back", () => {
    const r = findEvent(doc, { event: "Round 10" }, T);
    expect(r.error).toBe("That could be 2 things: Round 10, McKay vs Lions, Sat 19 Dec 8:30am (one reply covers this and McKain vs Tigers (Blue), Sun 20 Dec 9:30am) (ref game:x10a); Round 10, McKain vs Tigers (Blue), Sun 20 Dec 9:30am (one reply covers this and McKay vs Lions, Sat 19 Dec 8:30am) (ref game:x10b). Which one?");
    const sat = findEvent(doc, { event: "Saturday" }, T);
    expect(sat.error).toContain("Sat 12 Dec has 2 things on: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:s9); Team photos, Sat 12 Dec 11am (ref session:photo@2026-12-12). Which one?");
    for (const c of [...r.choices, ...sat.choices]) {
      expect(groupRef(findEvent(doc, { event: c.name }, T).group)).toBe(c.ref);
      expect(groupRef(findEvent(doc, { event: c.ref }, T).group)).toBe(c.ref);
    }
  });
});

describe("set_availability: one reply record, said once and said right", () => {
  // McKain's Round 9 game moved to Sunday; no carnival that weekend.
  const SPLIT = () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => !f.carnivalId).map((f) => (f.id === "b" ? { ...f, dateISO: "2026-12-13" } : f));
    doc.sessions = doc.sessions.filter((s) => s.id !== "carn");
    return doc;
  };
  it("two answers for a round's two games are a question by the route's own pairing, whatever their dates", async () => {
    // Two years out (beyond the season either way of today), each ref is a
    // group of its own; only the pairing the route uses (twinOf) joins them.
    const doc = DOC();
    doc.fixtures.push(
      { id: "z1", round: 30, side: "McKay", dateISO: "2028-03-04", time: "08:30", opponent: "Owls", status: "upcoming" },
      { id: "z2", round: 30, side: "McKain", dateISO: "2028-03-04", time: "09:30", opponent: "Kites", status: "upcoming" },
      { id: "u1", round: 11, side: "McKay", dateISO: "", opponent: "Hawks", status: "upcoming" },
      { id: "u2", round: 11, side: "McKain", opponent: "Eagles", status: "upcoming" }
    );
    for (const [x, y] of [["game:z1", "game:z2"], ["game:u1", "game:u2"]]) {
      const { posts, reply } = replyAs(doc);
      await expect(reply([{ player: "Sam S.", event: x, status: "out", reason: "Away" }, { player: "Sam S.", event: y, status: "in" }])).rejects.toThrow("can't be out for one and in for the other");
      expect(posts).toEqual([]);
    }
    const { reply } = replyAs(doc);
    await expect(reply([{ player: "Sam S.", event: "game:z1", status: "out" }, { player: "Sam S.", event: "game:z2", status: "in" }])).rejects.toThrow("The site keeps one reply for Sam Smith for both games of Round 30");
  });

  it("two reasons for one reply record are a question; the same reason, or one left out, is sent once", async () => {
    const { posts, reply } = replyAs(DOC());
    await expect(reply([{ player: "Sam S.", event: "game:a", status: "out", reason: "Sick" }, { player: "Sam S.", event: "game:b", status: "out", reason: "Grandma's 80th" }]))
      .rejects.toThrow("The site keeps one reply for Sam Smith for both games of Round 9, so it holds one reason: \"Sick\" or \"Grandma's 80th\"?");
    expect(posts).toEqual([]);
    const same = replyAs(DOC());
    expect(await same.reply([{ player: "Sam S.", event: "game:a", status: "out", reason: "Sick" }, { player: "Sam S.", event: "game:b", status: "out", reason: "sick" }])).toContain("Sam Smith: out (Sick) for Round 9");
    expect(same.posts).toEqual([{ kind: "game", id: "a", playerId: "p1", status: "out", reason: "Sick", teamSlug: "u9" }]);
    const one = replyAs(DOC());
    await one.reply([{ player: "Sam S.", event: "game:a", status: "out" }, { player: "Sam S.", event: "game:b", status: "out", reason: "Sick" }]);
    expect(one.posts).toEqual([{ kind: "game", id: "a", playerId: "p1", status: "out", reason: "Sick", teamSlug: "u9" }]);
  });

  it("a span over a split round whose first day has passed says only that the reply covers it", async () => {
    // Sunday 7am: Saturday's game was yesterday. The reply goes to Sunday's
    // game, and the route copies it onto Saturday's: its line says so, and
    // no other line says Saturday's reply wasn't changed.
    const h = replyAs(SPLIT(), { todayISO: "2026-12-13", nowHHMM: "07:00" });
    const r = { player: "Sam S.", what: "game", from: "Sat 12 Dec", to: "Sun 13 Dec", status: "out", reason: "Sick" };
    expect(await readBackOf(h, [r])).not.toContain("wasn't changed");
    const text = await readBackThenSave(h, r, "game:b");
    expect(text).toBe("Sam Smith: out (Sick) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too).");
    expect(h.posts).toEqual([{ kind: "game", id: "b", playerId: "p1", status: "out", reason: "Sick", teamSlug: "u9" }]);
    // Saturday's alone is still turned away, and said.
    const sat = replyAs(SPLIT(), { todayISO: "2026-12-13", nowHHMM: "07:00" });
    await expect(sat.reply([{ player: "Sam S.", what: "game", from: "Sat 12 Dec", to: "Sat 12 Dec", status: "out" }])).rejects.toThrow("has already happened, so Sam Smith's reply wasn't changed.");
    expect(sat.posts).toEqual([]);
  });

  it("a span says when the round's other game kicked off earlier today, as a reply by day does", async () => {
    // Saturday 10am: McKay kicked off at 8:30; the reply is for Sunday.
    const h = replyAs(SPLIT(), { todayISO: "2026-12-12", nowHHMM: "10:00" });
    const r = { player: "Sam S.", what: "game", from: "Sun 13 Dec", to: "Sun 13 Dec", status: "out" };
    expect(await readBackOf(h, [r])).toContain("I read \"from Sun 13 Dec to Sun 13 Dec\" as Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too) (ref game:b).");
    const text = await readBackThenSave(h, r, "game:b");
    expect(text).toBe("Sam Smith: out (Away) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too).");
  });

  it("doesn't ask which day's game of a split round, as both are one reply", async () => {
    const h = replyAs(SPLIT());
    expect(await readBackThenSave(h, { player: "Sam S.", event: "Round 9", status: "in" }, "game:a")).toContain("Sam Smith: in for Round 9, McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am).");
    expect(h.posts).toEqual([{ kind: "game", id: "a", playerId: "p1", status: "in", teamSlug: "u9" }]);
    // On Sunday morning, the one still to come.
    const sun = replyAs(SPLIT(), { todayISO: "2026-12-13", nowHHMM: "07:00" });
    expect(await readBackThenSave(sun, { player: "Sam S.", event: "Round 9", status: "in" }, "game:b")).not.toContain("wasn't changed");
    expect(sun.posts.map((p) => p.id)).toEqual(["b"]);
    // Two different events are still a question.
    await expect(replyAs(DOC()).reply([{ player: "Sam S.", event: "Saturday", status: "in" }])).rejects.toThrow("Which one?");
  });

  it("tells a guest's family when the round's other game is outside the guest's dates", async () => {
    const doc = SPLIT();
    doc.players = doc.players.map((p) => (p.id === "g1" ? { ...p, untilISO: "2026-12-12" } : p));
    const sat = replyAs(doc, { own: ["g1"] });
    expect(await readBackThenSave(sat, { player: "Jack", event: "Sat 12 Dec game", status: "in" }, "game:a"))
      .toBe("Jack: in for Round 9, McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am). Jack G. isn't playing McKain vs Lions on Sun 13 Dec: it's outside their guest dates, though the site keeps this one reply on that game too.");
    // Over both days: one reply, said once, and Sunday's refusal isn't said too.
    const both = replyAs(doc, { own: ["g1"] });
    const text = await readBackThenSave(both, { player: "Jack", what: "game", from: "Sat 12 Dec", to: "Sun 13 Dec", status: "in" }, "game:a");
    expect(text).toContain("Jack G. isn't playing McKain vs Lions on Sun 13 Dec");
    expect(text).not.toContain("isn't playing then");
    expect(both.posts.map((p) => p.id)).toEqual(["a"]);
    // Sunday named alone is still turned away.
    await expect(replyAs(doc, { own: ["g1"] }).reply([{ player: "Jack", event: "Sun 13 Dec game", status: "in" }])).rejects.toThrow("Jack G. isn't playing then: their guest dates end Sat 12 Dec.");
  });

  it("asks when \"next game\" is a different game for each player named", async () => {
    // Mia is a guest from Monday 14th: her next game is Winterfest on the
    // 20th, Sam's is Saturday's round. One sentence once went to both.
    const doc = DOC();
    doc.players = doc.players.map((p) => (p.id === "p3" ? { ...p, guest: true, fromISO: "2026-12-14" } : p));
    const { posts, reply } = replyAs(doc, { own: ["p1", "p3"] });
    await expect(reply([{ player: "my kids", event: "next game", status: "out" }])).rejects.toThrow(
      "\"next game\" isn't the same event for each of them: for Sam it's Round 9, Sat 12 Dec: McKay vs Rovers 8:30am and McKain vs Lions 9:30am (ref round:a); for Mia it's Winterfest · Round 2 vs Bulls, Sun 20 Dec 8am (ref game:w). Which one? Name it (its ref will do), or reply for each player on their own."
    );
    expect(posts).toEqual([]);
    // Naming one: Mia isn't playing then, and that's said.
    const one = replyAs(doc, { own: ["p1", "p3"] });
    const text = await one.reply([{ player: "my kids", event: "game:a", status: "out" }]);
    expect(text).toContain("Mia R. isn't playing then: their guest dates start Mon 14 Dec.");
    expect(one.posts.map((p) => [p.id, p.playerId])).toEqual([["a", "p1"]]);
    // Two children with one first name are told apart by their full names
    // (Sam S. is in Winterfest's squad, Sam T. isn't).
    const twins = DOC();
    twins.fixtures.push({ id: "x", round: 10, dateISO: "2026-12-26", time: "08:00", opponent: "Hawks", status: "upcoming" });
    await expect(replyAs(twins, { todayISO: "2026-12-14", own: ["p1", "p2"] }).reply([{ player: "my kids", event: "next game", status: "in" }]))
      .rejects.toThrow("for Sam S. it's Winterfest · Round 2 vs Bulls, Sun 20 Dec 8am (ref game:w); for Sam T. it's Round 10 vs Hawks, Sat 26 Dec 8am (ref game:x).");
    // The same next game for both is one reply each, as before.
    const same = replyAs(DOC(), { own: ["p1", "p3"] });
    await readBackThenSave(same, { player: "my kids", event: "next game", status: "in" }, "round:a");
    expect(same.posts.map((p) => [p.id, p.playerId])).toEqual([["a", "p1"], ["a", "p3"]]);
  });
});

describe("a side, as an assistant may send it", () => {
  it("is read the way the finder reads words and times, and a time and words must both fit", () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "a" ? { ...f, venue: "Oxley – Field 1" } : f.id === "b" ? { ...f, venue: "Oxley – Field 2" } : f));
    const pair = findEvent(doc, { event: "Saturday game" }, at("2026-12-10")).group;
    for (const [side, id] of [["McKain's", "b"], ["the McKain side", "b"], ["9:30am", "b"], ["8.30", "a"], ["Field 2", "b"], ["vs Rovers", "a"], ["McKain 9:30", "b"]]) {
      expect(pickGame(doc, pair, side, "2026-12-10").game?.id, side).toBe(id);
    }
    for (const side of ["McKain 8:30", "Oxley", "11am"]) expect(pickGame(doc, pair, side, "2026-12-10").error, side).toContain("Which one?");
  });
});

describe("words that name a game: grounds, sides and opponents", () => {
  const T = at("2026-12-10");
  // Round 9 at Field 4C this Saturday, Round 10 at Field 1, Round 12 at Field 9.
  const GROUNDS = () => ({
    ...DOC(),
    fixtures: [
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 4C", homeAway: "H", status: "upcoming" },
      { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1", homeAway: "A", status: "upcoming" },
      { id: "f6", round: 12, dateISO: "2027-01-16", time: "08:30", opponent: "Eagles", venue: "Perry Park – Field 9", status: "upcoming" }
    ]
  });
  it("a number is a ground's number, not a round's", () => {
    // "Field 9" once matched "Round 9", so the reply went to this Saturday's
    // game at Field 4C; "Field 1" matched Rounds 1 and 10 to 19 and asked.
    expect(findEvent(GROUNDS(), { event: "the Field 9 game" }, T).group.games[0].id).toBe("f6");
    expect(findEvent(GROUNDS(), { event: "Perry Park Field 9" }, T).group.games[0].id).toBe("f6");
    expect(findEvent(GROUNDS(), { event: "Field 1" }, T).group.games[0].id).toBe("f2");
    // A round is still read as a round.
    expect(findEvent(GROUNDS(), { event: "Round 9" }, T).group.games[0].id).toBe("f1");
  });
  it("\"(home)\" or \"(away)\" as the schedule prints it, and a possessive side, read back", () => {
    expect(findEvent(GROUNDS(), { event: "Round 9 vs Rovers (home)", date: "Sat 12 Dec" }, T).group.games[0].id).toBe("f1");
    expect(findEvent(GROUNDS(), { event: "Round 10 vs Lions (away)" }, T).group.games[0].id).toBe("f2");
    expect(findEvent(DOC(), { event: "McKay's game", date: "Sat 12 Dec" }, T).game.id).toBe("a");
  });
  it("an opponent or side in the words picks that game of a pair or a carnival", () => {
    // These once asked to "say the opponent", which had been said.
    const pair = findEvent(DOC(), { event: "the Lions game on Saturday" }, T);
    expect(pair.group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(pair.game.id).toBe("b");
    const carnival = findEvent(DOC(), { event: "Souths game Sunday" }, T);
    expect(carnival.group.s.id).toBe("carn");
    expect(carnival.game.id).toBe("k2");
    // Words that fit both games leave the choice to the side or a question.
    expect(findEvent(DOC(), { event: "Saturday game" }, T).game).toBeUndefined();
  });
  it("a weekday inside an opponent's name is a word, with the day said or not", () => {
    // "Sun Valley" with "Saturday" once asked whether it was Saturday or
    // Sunday, and "the Sun Valley game" looked for a game on Sunday.
    const doc = DOC();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "a" ? { ...f, opponent: "Sun Valley" } : f));
    for (const ref of [{ event: "vs Sun Valley", date: "Saturday" }, { event: "vs Sun Valley", date: "Sat" }, { event: "Sun Valley Saturday" }, { event: "the Sun Valley game" }]) {
      expect(findEvent(doc, ref, T).game?.id, JSON.stringify(ref)).toBe("a");
    }
  });
  it("\"date to be confirmed\" names a game with no date, never a dated one against the same team", () => {
    // A friendly vs Rovers with no date yet, beside Saturday's Round 9 vs Rovers.
    const doc = DOC();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "a" ? { ...f, venue: "Perry Park" } : f));
    doc.fixtures.push({ id: "u9", opponent: "Rovers", venue: "Logan Fields", status: "upcoming" });
    const name = groupName(doc, findEvent(doc, { event: "game:u9" }, T).group, T.todayISO);
    expect(name).toBe("vs Rovers, date to be confirmed");
    expect(groupRef(findEvent(doc, { event: name }, T).group)).toBe("game:u9");
    expect(groupRef(findEvent(doc, { event: "the Rovers game at Logan" }, T).group)).toBe("game:u9");
    expect(findEvent(doc, { event: name, date: "Sat 12 Dec" }, T).error).toBe("That names a game whose date is to be confirmed, and Sat 12 Dec too. Which is it?");
  });
});

describe("a side, by letter or number", () => {
  const T = at("2026-12-10");
  it("a bare number could be a kick-off hour, so it's asked about, not matched to a ground", () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "a" ? { ...f, venue: "Perry Park – Field 9" } : f.id === "b" ? { ...f, venue: "Perry Park – Field 2" } : f));
    const pair = findEvent(doc, { event: "Saturday game" }, T).group;
    // "9" once picked McKay's game at Field 9, though McKain kick off at 9:30.
    for (const side of ["9", "2"]) expect(pickGame(doc, pair, side, T.todayISO).error, side).toContain("Which one?");
    expect(pickGame(doc, pair, "Field 9", T.todayISO).game.id).toBe("a");
    expect(pickGame(doc, pair, "9:30", T.todayISO).game.id).toBe("b");
  });
  it("sides called A and B are named by their letter", () => {
    // "A" was dropped as a little word, and "B" fitted the start of "Bulls".
    const doc = DOC();
    doc.team.sides = ["A", "B"];
    doc.fixtures = doc.fixtures.map((f) => (f.id === "a" ? { ...f, side: "A", opponent: "Bulls" } : f.id === "b" ? { ...f, side: "B", opponent: "Hawks" } : f));
    const pair = findEvent(doc, { event: "Saturday game" }, T).group;
    for (const [side, id] of [["A", "a"], ["B", "b"], ["the A side", "a"], ["B side", "b"], ["Bulls", "a"]]) {
      expect(pickGame(doc, pair, side, T.todayISO).game?.id, side).toBe(id);
    }
  });
});

describe("\"my kids\" for a parent who plays too", () => {
  const players = [{ id: "p1", name: "Sam S." }, { id: "p3", name: "Mia R." }, { id: "m1", name: "Kim K." }];
  const family = { own: ["p1", "m1"], selfIds: ["m1"] };
  it("are the children, not the parent; \"us\" and \"my family\" include the parent", () => {
    // "my kids" once marked the parent out of their own game too.
    for (const words of ["my kids", "the kids", "both kids", "my children", "all my kids"]) {
      expect(findPlayers(players, words, family).players.map((p) => p.id), words).toEqual(["p1"]);
    }
    for (const words of ["us", "my family", "all of us"]) {
      expect(findPlayers(players, words, family).players.map((p) => p.id), words).toEqual(["p1", "m1"]);
    }
    expect(findPlayers(players, "my kids", { own: ["m1"], selfIds: ["m1"] }).error).toBe("This login has no children on that team. Say the player's name.");
  });
});

describe("set_availability: what has already started, and what a reply changes", () => {
  // McKain's Round 9 game moved to Sunday; no carnival that weekend.
  const SPLIT = () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => !f.carnivalId).map((f) => (f.id === "b" ? { ...f, dateISO: "2026-12-13" } : f));
    doc.sessions = doc.sessions.filter((s) => s.id !== "carn");
    return doc;
  };
  it("two answers for a split round are a question even once one day has passed", async () => {
    // Sunday 7am. Saturday's "out" was once dropped as past, and "in" sent
    // for both games with nothing said about Saturday.
    const sun = { todayISO: "2026-12-13", nowHHMM: "07:00" };
    const { posts, reply } = replyAs(SPLIT(), sun);
    await expect(reply([{ player: "Sam S.", event: "Sat 12th game", status: "out", reason: "Sick" }, { player: "Sam S.", event: "Sun 13th game", status: "in" }]))
      .rejects.toThrow("The site keeps one reply for Sam Smith for both games of Round 9, so it can't be out for one and in for the other. Which should it be?");
    expect(posts).toEqual([]);
    // The same answer for both is sent once, on Sunday's game.
    const same = replyAs(SPLIT(), sun);
    const both = [{ player: "Sam S.", event: "Sat 12th game", status: "out", reason: "Sick" }, { player: "Sam S.", event: "Sun 13th game", status: "out", reason: "Sick" }];
    expect(await readBackOf(same, both)).toContain("(ref game:b). Ask the person if that's the one.");
    expect(await same.reply(both.map((r) => ({ ...r, event: "game:b" }))))
      .toBe("Sam Smith: out (Sick) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too).");
    expect(same.posts).toEqual([{ kind: "game", id: "b", playerId: "p1", status: "out", reason: "Sick", teamSlug: "u9" }]);
  });
  it("a span from today leaves alone what has already finished today, and says so", async () => {
    // Thursday 7:30pm: training finished at 6:30. Once marked out of the
    // session he'd been at.
    const h = replyAs(DOC(), { todayISO: "2026-12-10", nowHHMM: "19:30" });
    const r = { player: "Sam S.", what: "training", from: "today", to: "2026-12-17", status: "out", reason: "Broke his arm at training" };
    expect(await readBackOf(h, [r])).toContain("Training, Thu 10 Dec 5:30pm (ref session:t@2026-12-10) has already finished today, so it's left out for Sam Smith. If the person means it too, add a reply with its ref.");
    await readBackThenSave(h, r, "session:t@2026-12-17");
    expect(h.posts.map((p) => p.occ)).toEqual(["2026-12-17"]);
    // Named on its own, it's changed.
    const own = replyAs(DOC(), { todayISO: "2026-12-10", nowHHMM: "19:30" });
    await own.reply([{ player: "Sam S.", event: "session:t@2026-12-10", status: "out" }]);
    expect(own.posts.map((p) => p.occ)).toEqual(["2026-12-10"]);
  });
  it("a span from today leaves alone a game under way", async () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => f.id !== "b");
    const h = replyAs(doc, { todayISO: "2026-12-12", nowHHMM: "09:00" });
    const r = { player: "Sam S.", what: "game", from: "today", to: "2026-12-20", status: "out", reason: "Injured" };
    const said = await readBackOf(h, [r]);
    expect(said).toContain("Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:a) has already started today, so it's left out for Sam Smith. If the person means it too, add a reply with its ref.");
    expect(said).not.toContain("with event \"game:a\"");
    await readBackThenSaveAll(h, r, [["Sam Smith", "session:carn@2026-12-13"], ["Sam Smith", "game:w"]]);
    expect(h.posts.map((p) => p.id)).toEqual(["carn", "w"]);
  });
  it("a reply for one day of a split round says when it changes the answer given for the other day", async () => {
    // Saturday's "in" was replaced by Sunday's "out" with nothing said.
    const doc = SPLIT();
    doc.fixtures = doc.fixtures.map((f) => (f.round === 9 ? { ...f, availability: { p1: { status: "in" } } } : f));
    expect(await readBackThenSave(replyAs(doc), { player: "Sam S.", event: "Sun 13th", status: "out", reason: "Party" }, "game:b"))
      .toBe("Sam Smith: out (Party) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am). Sam Smith's reply was In; it's now Out (Party) for both games of Round 9.");
    // The same answer again has nothing more to say.
    expect(await readBackThenSave(replyAs(doc), { player: "Sam S.", event: "Sun 13th", status: "in" }, "game:b")).not.toContain("reply was");
  });
});

describe("a weekday said as the day is that day, beside a name with a weekday in it", () => {
  const T = at("2026-12-10");
  // Round 10 is against Sun Valley on Sat 19 Dec.
  const SV = () => {
    const doc = DOC();
    doc.fixtures.push({ id: "sv", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Sun Valley", status: "upcoming" });
    return doc;
  };
  it("the name's weekday and the day both said: that day, or a question naming the other", () => {
    // "vs Sun Valley" with date "Sunday" once went to Sat 19 Dec with no question.
    const r = findEvent(SV(), { event: "vs Sun Valley", date: "Sunday" }, T);
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("There's no event matching \"valley\" on Sun 13 Dec on the team's schedule. Do you mean Round 10 vs Sun Valley, Sat 19 Dec 8:30am (ref game:sv)?");
    expect(r.choices.map((c) => c.ref)).toEqual(["game:sv"]);
    const duty = findEvent(SV(), { event: "the Sun Valley game", date: "Sunday" }, { ...T, kinds: ["game"] });
    expect(duty.group).toBeUndefined();
    expect(duty.error).toContain("There's no game matching \"valley\" on Sun 13 Dec");
    expect(findEvent(SV(), { event: "Sun Valley Sunday" }, T).group).toBeUndefined();
    // Named with no other day, or with its own day, it's still found.
    expect(findEvent(SV(), { event: "the Sun Valley game" }, T).group.games[0].id).toBe("sv");
    expect(findEvent(SV(), { event: "vs Sun Valley", date: "Saturday 19 Dec" }, T).group.games[0].id).toBe("sv");
  });
  it("a session named for its weekday, none this week: a question, not next week's", () => {
    // "training" on "Saturday" once went to Saturday Training on Sat 19 Dec.
    const doc = DOC();
    doc.sessions = doc.sessions.filter((s) => s.id !== "photo");
    doc.sessions.push({ id: "st", title: "Saturday Training", kind: "training", recur: "weekly", weekday: 6, time: "07:00", startISO: "2026-12-19", untilISO: "2026-12-31" });
    expect(findEvent(doc, { event: "training", date: "Saturday" }, T).error).toBe("There's no training on Sat 12 Dec on the team's schedule.");
    const r = findEvent(doc, { event: "Saturday training" }, T);
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("There's no training on Sat 12 Dec on the team's schedule. Do you mean Saturday Training, Sat 19 Dec 7am (ref session:st@2026-12-19)?");
    expect(r.choices.map((c) => c.ref)).toEqual(["session:st@2026-12-19"]);
    // "Saturday" alone is this Saturday, not a question about next week's session.
    expect(findEvent(doc, { event: "Saturday" }, T).group.games.map((f) => f.id)).toEqual(["a", "b"]);
    expect(findEvent(doc, { event: "Saturday Training", date: "Sat 19 Dec" }, T).group.occ).toBe("2026-12-19");
  });
});

describe("a carnival's own name says nothing about which of its games", () => {
  const T = at("2026-12-10");
  // The carnival is the Ipswich Cup, and its 9am game is against Ipswich.
  const CUP = () => {
    const doc = DOC();
    doc.sessions = doc.sessions.map((s) => (s.id === "carn" ? { ...s, title: "Ipswich Cup" } : s));
    doc.fixtures = doc.fixtures.map((f) => (f.id === "k1" ? { ...f, opponent: "Ipswich" } : f));
    return doc;
  };
  it("names the carnival, so a duty asks which game", () => {
    // These once put the duty on the Ipswich game without a word.
    for (const event of ["the Ipswich Cup", "Ipswich Cup on Sunday"]) {
      const r = findEvent(CUP(), { event }, T);
      expect(r.group.s.id, event).toBe("carn");
      expect(r.game, event).toBeUndefined();
      expect(pickGame(CUP(), r.group, "", T.todayISO).error, event).toContain("Which one?");
    }
    // Other words or a time still name a game.
    expect(findEvent(CUP(), { event: "Ipswich Cup Souths" }, T).game.id).toBe("k2");
    expect(findEvent(CUP(), { event: "Ipswich Cup 9am" }, T).game.id).toBe("k1");
  });
});

describe("a number on its own in the words", () => {
  const T = at("2026-12-10");
  // Round 9 at Field 4C this Saturday; Round 13 at Field 9 on Sat 23 Jan.
  const NUMS = () => ({
    ...DOC(),
    fixtures: [
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 4C", status: "upcoming" },
      { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Sun Valley", venue: "Perry Park – Field 9", status: "upcoming" }
    ]
  });
  it("could be a round, a ground or a kick-off, so it's asked about, naming each", () => {
    // "game 9" and "the 9 game" once went to the Field 9 game in January.
    for (const event of ["game 9", "the 9 game", "9"]) {
      const r = findEvent(NUMS(), { event }, T);
      expect(r.group, event).toBeUndefined();
      expect(r.error, event).toBe("\"9\" could be Round 9, Field 9 or 9 o'clock. Round 9: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). A ground or name with 9 in it: Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6). 9 o'clock: nothing on the schedule. Which one?");
      expect(r.choices.map((c) => c.ref), event).toEqual(["game:f1", "game:f6"]);
    }
    // Above 12 it isn't an hour.
    expect(findEvent(NUMS(), { event: "game 13" }, T).error).toBe("\"13\" could be Round 13 or Field 13. Round 13: Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6). A ground or name with 13 in it: nothing on the schedule. Which one?");
    expect(findEvent(NUMS(), { event: "game 11" }, T).error).toBe("\"11\" could be Round 11, Field 11 or 11 o'clock, and none of them fits anything on the team's schedule. Which did you mean?");
  });
  it("is read as it is when a word beside it says what it is", () => {
    expect(findEvent(NUMS(), { event: "Round 9" }, T).group.games[0].id).toBe("f1");
    expect(findEvent(NUMS(), { event: "the Field 9 game" }, T).group.games[0].id).toBe("f6");
    expect(findEvent(NUMS(), { event: "the 8am game" }, T).group.games[0].id).toBe("f6");
    // A name with a number in it, said whole, is that name.
    const doc = NUMS();
    doc.fixtures.push({ id: "w2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Wolves 2", status: "upcoming" }, { id: "w1", round: 11, dateISO: "2027-01-09", time: "08:30", opponent: "Wolves", status: "upcoming" });
    expect(findEvent(doc, { event: "vs Wolves 2" }, T).group.games[0].id).toBe("w2");
    const sides = NUMS();
    sides.team = { ...sides.team, sides: ["White 1", "White 2"] };
    sides.fixtures.push({ id: "s1", round: 10, side: "White 1", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", status: "upcoming" }, { id: "s2", round: 10, side: "White 2", dateISO: "2026-12-19", time: "09:30", opponent: "Tigers", status: "upcoming" });
    expect(findEvent(sides, { event: "the White 2 game" }, T).game.id).toBe("s2");
  });
});

describe("today's group under way, for a span from today", () => {
  it("a carnival begins at its first game, and a pair has started only once its last game has", () => {
    const doc = DOC();
    const carnival = findEvent(doc, { event: "session:carn@2026-12-13" }, at("2026-12-13", "07:00")).group;
    // Families arrive at 8; the first game is at 9.
    expect(begunToday(carnival, "2026-12-13", "08:30")).toBeNull();
    expect(begunToday(carnival, "2026-12-13", "09:30")).toBe("partly");
    expect(begunToday(carnival, "2026-12-13", "10:15")).toBe("started");
    expect(begunToday(carnival, "2026-12-13", "14:30")).toBe("finished");
    const pair = findEvent(doc, { event: "game:a" }, at("2026-12-12", "07:00")).group;
    expect(begunToday(pair, "2026-12-12", "08:45")).toBe("partly");
    expect(begunToday(pair, "2026-12-12", "09:45")).toBe("started");
    expect(begunToday(pair, "2026-12-13", "09:45")).toBeNull();
  });
  it("replies for a carnival none of whose games has kicked off", async () => {
    // At 8:30 on carnival day, "out from today" once left the carnival out.
    const h = replyAs(DOC(), { todayISO: "2026-12-13", nowHHMM: "08:30" });
    const text = await readBackThenSaveAll(h, { player: "Sam S.", what: "everything", from: "today", to: "2026-12-20", status: "out", reason: "Sick" },
      [["Sam Smith", "session:carn@2026-12-13"], ["Sam Smith", "session:t@2026-12-17"], ["Sam Smith", "game:w"]]);
    expect(text).toContain("Sam Smith: out (Sick) for Winter Carnival, Sun 13 Dec 8am.");
    expect(h.posts.some((p) => p.id === "carn" && p.occ === "2026-12-13")).toBe(true);
  });
  it("asks, writing nothing, when one reply covers a game played and one to come", async () => {
    // At 8:45, McKay's 8:30 game has kicked off and McKain's 9:30 is still to come.
    // It's left out of the read-back's refs, and said with its own ref.
    const h = replyAs(DOC(), { todayISO: "2026-12-12", nowHHMM: "08:45" });
    const said = await readBackOf(h, [{ player: "Sam S.", what: "game", from: "today", to: "2026-12-31", status: "out", reason: "Sick" }]);
    expect(said).toContain("(ref round:a) is under way now: McKay vs Rovers at 8:30am has kicked off, and McKain vs Lions at 9:30am is still to come. The site keeps one reply for all of it, so it's left out for Sam Smith. If the person wants that reply changed too, add a reply with its ref.");
    expect(said).not.toContain("with event \"round:a\"");
    // The carnival at 9:30: Oxley's 9am game is under way, Souths' at 10 to come.
    const k = replyAs(DOC(), { todayISO: "2026-12-13", nowHHMM: "09:30" });
    const carn = await readBackOf(k, [{ player: "Sam S.", what: "everything", from: "today", to: "2026-12-20", status: "out" }]);
    expect(carn).toContain("Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13) is under way now: vs Oxley at 9am has kicked off, and vs Souths at 10am is still to come.");
    expect(carn).not.toContain("with event \"session:carn@2026-12-13\"");
    // Sent on its own by its ref, it's changed.
    const own = replyAs(DOC(), { todayISO: "2026-12-13", nowHHMM: "09:30" });
    await own.reply([{ player: "Sam S.", event: "session:carn@2026-12-13", status: "out" }]);
    expect(own.posts.map((p) => p.id)).toEqual(["carn"]);
  });
});

describe("\"today\" alone, once today's has finished", () => {
  it("asks: today's, or the next one?", () => {
    // Sun 11:30pm, the carnival long over: "out today" was once written to it.
    const r = findEvent(DOC(), { event: "today" }, at("2026-12-13", "23:30"));
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13) has already finished today. Do you mean today's, or the next one: Training, Thu 17 Dec 5:30pm (ref session:t@2026-12-17)?");
    expect(r.choices.map((c) => c.ref)).toEqual(["session:carn@2026-12-13", "session:t@2026-12-17"]);
    // "Tonight" is today's evening, and the carnival was in the morning.
    const night = findEvent(DOC(), { event: "tonight" }, at("2026-12-13", "23:30"));
    expect(night.group).toBeUndefined();
    expect(night.error).toBe("Nothing on Sun 13 Dec starts in the evening. Sun 13 Dec has Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13). Is that the one you mean?");
    // Before its first game it's today's; "today's" is today's whenever.
    expect(findEvent(DOC(), { event: "today" }, at("2026-12-13", "08:30")).group.s.id).toBe("carn");
    expect(findEvent(DOC(), { event: "today's carnival" }, at("2026-12-13", "23:30")).group.s.id).toBe("carn");
  });
  it("set_availability writes nothing and asks", async () => {
    const { posts, reply } = replyAs(DOC(), { todayISO: "2026-12-13", nowHHMM: "23:30" });
    await expect(reply([{ player: "Sam S.", event: "today", status: "out", reason: "Sick" }])).rejects.toThrow("has already finished today. Do you mean today's, or the next one");
    expect(posts).toEqual([]);
  });
});

describe("a weekday word that may be a name's, beside something else that day", () => {
  const T = at("2026-12-10");
  // Sun Valley play McKain's Round 10 on Sun 20 Dec; Fortitude Valley play a
  // friendly on Sun 13 Dec, the coming Sunday.
  const VALLEYS = ({ sunValleyOn = "2026-12-20" } = {}) => {
    const doc = DOC();
    doc.fixtures.push(
      { id: "sv", round: 10, dateISO: sunValleyOn, time: "09:30", opponent: "Sun Valley", status: "upcoming" },
      { id: "fv", dateISO: "2026-12-13", time: "14:00", opponent: "Fortitude Valley", status: "upcoming" }
    );
    return doc;
  };
  const refs = (r) => r.choices.map((c) => c.ref);
  it("asks which, rather than take the other Valley that Sunday", () => {
    // Each of these once went to Fortitude Valley's game with no question.
    for (const [doc, event, date] of [
      [VALLEYS(), "the Sun Valley game"], [VALLEYS(), "vs Sun Valley"], [VALLEYS(), "Sun Valley"],
      [VALLEYS({ sunValleyOn: "2026-12-19" }), "vs Sun Valley", "Sunday"],
      [VALLEYS({ sunValleyOn: "2026-12-19" }), "the Sun Valley game", "Sunday"],
      [VALLEYS({ sunValleyOn: "2026-12-19" }), "vs Sun Valley Sunday"]
    ]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc, { event, date }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toMatch(/^That could be 2 things: vs Fortitude Valley, Sun 13 Dec 2pm \(ref game:fv\); Round 10 vs Sun Valley, (?:Sat 19|Sun 20) Dec 9:30am \(ref game:sv\)\. Which one\?$/);
        expect(refs(r), event).toEqual(["game:fv", "game:sv"]);
      }
    }
  });
  it("a carnival at a ground whose name fits the rest is asked about too", () => {
    const doc = VALLEYS();
    doc.fixtures = doc.fixtures.filter((f) => f.id !== "fv");
    doc.sessions = doc.sessions.map((s) => (s.id === "carn" ? { ...s, location: "Valley Park" } : s));
    for (const event of ["vs Sun Valley", "Sun Valley"]) {
      const r = findEvent(doc, { event }, T);
      expect(r.error, event).toBe("That could be 2 things: Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13); Round 10 vs Sun Valley, Sun 20 Dec 9:30am (ref game:sv). Which one?");
    }
  });
  it("a session named for its weekday, beside another this Saturday: asked about", () => {
    // "Saturday Training" once went to this Saturday's Holiday Clinic.
    const doc = DOC();
    doc.sessions.push(
      { id: "st", title: "Saturday Training", kind: "training", recur: "weekly", weekday: 6, time: "07:00", startISO: "2026-12-19", untilISO: "2026-12-31" },
      { id: "hc", title: "Holiday Clinic", kind: "training", recur: "once", dateISO: "2026-12-12", time: "13:00", endTime: "15:00" }
    );
    const r = findEvent(doc, { event: "Saturday Training" }, T);
    expect(r.error).toBe("That could be 2 things: Holiday Clinic, Sat 12 Dec 1pm (ref session:hc@2026-12-12); Saturday Training, Sat 19 Dec 7am (ref session:st@2026-12-19). Which one?");
    expect(findEvent(doc, { event: "training Saturday" }, T).error).toBe(r.error);
    // "Saturday" alone is still the day.
    expect(findEvent(doc, { event: "Saturday" }, T).error).toContain("Sat 12 Dec has 3 things on");
  });
  it("a short form said within a name, with nothing that day, is that name", () => {
    // "the Sun Valley game" once asked about the only Sun Valley game, naming
    // Sun 13 Dec, a day the person never said.
    const doc = VALLEYS();
    doc.fixtures = doc.fixtures.filter((f) => f.id !== "fv");
    for (const event of ["the Sun Valley game", "vs Sun Valley", "Sun Valley"]) expect(findEvent(doc, { event }, T).group.games[0].id, event).toBe("sv");
    // A whole weekday name may be the day: still asked about.
    const league = DOC();
    league.fixtures.push({ id: "sl", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sunday League XI", status: "upcoming" });
    expect(findEvent(league, { event: "the Sunday League game" }, T).error).toBe("There's no game matching \"league\" on Sun 13 Dec on the team's schedule. Do you mean Round 10 vs Sunday League XI, Sun 20 Dec 9:30am (ref game:sl)?");
    // So is the short form said with the day as well.
    expect(findEvent(doc, { event: "vs Sun Valley", date: "Sunday" }, T).error).toContain("Do you mean Round 10 vs Sun Valley, Sun 20 Dec 9:30am (ref game:sv)?");
    // Said with nothing of the name beside it, it's the day: Sunday's carnival.
    for (const event of ["Sun game", "the Sun game", "Sun"]) expect(findEvent(doc, { event }, T).group?.s?.id, event).toBe("carn");
  });
  it("for a duty, a pair's game is offered as that game, not as its round", () => {
    // Sun Valley play McKain's game of Round 9's pair: the question once
    // offered the round's ref, which is McKay's game.
    const doc = VALLEYS();
    doc.fixtures = doc.fixtures.filter((f) => f.id !== "sv").map((f) => (f.id === "b" ? { ...f, opponent: "Sun Valley" } : f));
    const r = findEvent(doc, { event: "the Sun Valley game" }, { ...T, kinds: ["game"] });
    expect(r.error).toBe("That could be 2 things: vs Fortitude Valley, Sun 13 Dec 2pm (ref game:fv); Round 9, McKain vs Sun Valley, Sat 12 Dec 9:30am (ref game:b). Which one?");
  });
});

describe("what has begun today, with games that have no time or are cancelled", () => {
  // The carnival's games with no kick-off time; families arrive at 8, it ends at 2.
  const UNTIMED = (ids = ["k1", "k2"]) => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.map((f) => (ids.includes(f.id) ? { ...f, time: "" } : f));
    return doc;
  };
  const carnival = (doc) => findEvent(doc, { event: "session:carn@2026-12-13" }, at("2026-12-13", "07:00")).group;
  it("is over at its end time, whatever its games say, and a game with no time starts with the first", () => {
    // With no time on its games, the carnival once never began, even at night.
    const none = carnival(UNTIMED());
    expect(begunToday(none, "2026-12-13", "07:30")).toBeNull();
    expect(begunToday(none, "2026-12-13", "15:00")).toBe("finished");
    expect(begunToday(none, "2026-12-13", "23:30")).toBe("finished");
    // One game with no time was "partly" under way until midnight.
    const one = carnival(UNTIMED(["k2"]));
    expect(begunToday(one, "2026-12-13", "08:30")).toBeNull();
    expect(begunToday(one, "2026-12-13", "09:30")).toBe("started");
    expect(begunToday(one, "2026-12-13", "23:30")).toBe("finished");
    const pair = findEvent(UNTIMED(["b"]), { event: "game:a" }, at("2026-12-12", "07:00")).group;
    expect(begunToday(pair, "2026-12-12", "23:00")).toBe("started");
    // A cancelled game never kicks off.
    const off = DOC();
    off.fixtures = off.fixtures.map((f) => (f.id === "a" ? { ...f, status: "cancelled" } : f));
    expect(begunToday(findEvent(off, { event: "game:a" }, at("2026-12-12", "07:00")).group, "2026-12-12", "09:00")).toBeNull();
  });
  it("a span from today leaves out a carnival that has finished, though its games have no times", async () => {
    // At 3pm, "out from today" once overwrote the reply for the carnival he'd played.
    const h = replyAs(UNTIMED(), { todayISO: "2026-12-13", nowHHMM: "15:00" });
    const r = { player: "Sam S.", what: "everything", from: "today", to: "2026-12-20", status: "out", reason: "Sick" };
    expect(await readBackOf(h, [r])).toContain("Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13) has already finished today, so it's left out for Sam Smith.");
    await readBackThenSaveAll(h, r, [["Sam Smith", "session:t@2026-12-17"], ["Sam Smith", "game:w"]]);
    expect(h.posts.some((p) => p.id === "carn")).toBe(false);
    expect(h.posts.map((p) => p.id)).toEqual(["t", "w"]);
  });
  it("a cancelled round is only a note, and a game with no time is never \"at \" nothing", async () => {
    // Sat 9am, Round 9's pair cancelled: the span was once refused as "under way".
    const off = DOC();
    off.fixtures = off.fixtures.map((f) => (f.round === 9 ? { ...f, status: "cancelled" } : f));
    const h = replyAs(off, { todayISO: "2026-12-12", nowHHMM: "09:00" });
    const r = { player: "Sam S.", what: "game", from: "today", to: "2026-12-20", status: "out", reason: "Away" };
    expect(await readBackOf(h, [r])).toContain("Round 9, Sat 12 Dec: McKay vs Rovers 8:30am and McKain vs Lions 9:30am: That game is cancelled.");
    await readBackThenSaveAll(h, r, [["Sam Smith", "session:carn@2026-12-13"], ["Sam Smith", "game:w"]]);
    expect(h.posts.map((p) => p.id)).toEqual(["carn", "w"]);
    // A carnival with a game still to come and one with no time: asked, each named as it is.
    const doc = DOC();
    doc.fixtures.push({ id: "k3", dateISO: "2026-12-13", time: "", opponent: "Wests", carnivalId: "carn", status: "upcoming" });
    const k = replyAs(doc, { todayISO: "2026-12-13", nowHHMM: "09:30" });
    const err = await readBackOf(k, [{ player: "Sam S.", what: "everything", from: "today", to: "2026-12-20", status: "out" }]);
    expect(err).toContain("Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13) is under way now: vs Oxley at 9am has kicked off, vs Wests has no kick-off time yet, and vs Souths at 10am is still to come.");
    expect(err).not.toContain(" at  ");
    expect(k.posts).toEqual([]);
  });
});

describe("\"today\" or \"tonight\" while today's is on", () => {
  it("is today's: it's asked about only once today's is over", () => {
    // Each of these once asked "today's, or the next one?" while the event was on.
    expect(findEvent(DOC(), { event: "today" }, at("2026-12-13", "09:30")).group.s.id).toBe("carn");
    expect(findEvent(DOC(), { event: "the carnival today" }, at("2026-12-13", "13:55")).group.s.id).toBe("carn");
    expect(findEvent(DOC(), { event: "training tonight" }, at("2026-12-10", "17:45")).group.occ).toBe("2026-12-10");
    const r9 = findEvent(DOC(), { event: "today" }, { ...at("2026-12-12", "08:35"), kinds: ["game"] });
    expect(r9.group.games.map((f) => f.id)).toEqual(["a", "b"]);
    // A game with no end time is over two hours after its last kick-off.
    const one = DOC();
    one.fixtures = one.fixtures.filter((f) => f.id !== "b");
    expect(findEvent(one, { event: "today" }, { ...at("2026-12-12", "10:29"), kinds: ["game"] }).group.games[0].id).toBe("a");
    expect(findEvent(one, { event: "today" }, { ...at("2026-12-12", "10:30"), kinds: ["game"] }).error).toBe("Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:a) has already started today. Do you mean today's, or the next one: Winter Carnival, Sun 13 Dec 8am (ref session:carn@2026-12-13)?");
    // A weekday alone still asks once today's has started.
    expect(findEvent(DOC(), { event: "Thursday" }, at("2026-12-10", "17:45")).error).toContain("has already started today");
  });
});

describe("a number that can only be one thing here, or that counts games", () => {
  const T = at("2026-12-10");
  const NUMS = () => ({
    ...DOC(),
    fixtures: [
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 4C", status: "upcoming" },
      { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", venue: "Perry Park – Field 1", status: "upcoming" },
      { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks", venue: "Perry Park – Field 2", status: "upcoming" }
    ]
  });
  it("names the one thing it can be, or says nothing fits, never \"could be  or\"", () => {
    // These once read '"2" could be  or Field 2'.
    // With the round said, and its game offered by ref (round 2's P15).
    expect(findEvent(NUMS(), { event: "Round 9 game 2 8:30am" }, T).error).toBe("There's no game in Round 9 matching \"2\" at 8:30am on the team's schedule. Do you mean Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1)?");
    expect(findEvent(NUMS(), { event: "Round 9 game 19" }, T).error).toBe("There's no game in Round 9 matching \"19\" on the team's schedule. Do you mean Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1)?");
    const r = findEvent(NUMS(), { event: "Round 9 game 4 8:30am" }, T);
    expect(r.group).toBeUndefined();
    expect(r.error).toBe("\"4\" could only be Field 4 here: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Is that the one you mean?");
    expect(r.choices.map((c) => c.ref)).toEqual(["game:f1"]);
  });
  it("for a duty, a pair is offered as its two games", () => {
    // Round 11 was offered as the round, whose ref is McKay's game.
    const duty = findEvent(NUMS(), { event: "game 11" }, { ...T, kinds: ["game"] });
    expect(duty.error).toBe("\"11\" could be Round 11, Field 11 or 11 o'clock. Round 11: Round 11, McKay vs Bulls, Sat 9 Jan 2027 8:30am (ref game:f4); Round 11, McKain vs Hawks, Sat 9 Jan 2027 9:30am (ref game:f5). A ground or name with 11 in it: nothing on the schedule. 11 o'clock: nothing on the schedule. Which one?");
    // For a reply, one reply covers both: the round is one choice.
    expect(findEvent(NUMS(), { event: "game 11" }, T).choices.map((c) => c.ref)).toEqual(["round:f4"]);
  });
  it("a number before \"games\" counts them", () => {
    // "the 2 games on Sat 9 Jan" was asked about as Round 2, Field 2 or 2 o'clock.
    for (const event of ["the 2 games on Sat 9 Jan", "2 games on Sat 9 Jan", "the 2 matches Sat 9 Jan"]) {
      expect(findEvent(NUMS(), { event }, T).group?.games.map((f) => f.id), event).toEqual(["f4", "f5"]);
    }
    // With no day it's still asked about: as a word, "2" fits McKain's Field 2.
    for (const event of ["the 2 game", "the 2 games"]) expect(findEvent(NUMS(), { event }, T).error, event).toContain("\"2\" could be Round 2, Field 2 or 2 o'clock.");
  });
});

// A small team for the tests below: U8 with two sides, and the games given.
const TEAM = (fixtures, sessions = []) => ({
  team: { name: "U8", sides: ["McKay", "McKain"] },
  players: [{ id: "p1", name: "Sam S.", surname: "Smith", number: 7 }],
  fixtures: fixtures.map((f) => ({ status: "upcoming", ...f })),
  sessions
});
const refsOf = (r) => (r.choices || []).map((c) => c.ref);

describe("a club with the same name as another game's ground", () => {
  const T = at("2026-12-10");
  // Round 10 is split: McKay at Oxley – Field 1 on Sat 19 Dec, McKain at
  // Oxley – Field 2 on Sun 20 Dec. In Round 11's pair on Sat 9 Jan, McKain
  // play a club called Oxley, at Perry Park.
  const OXLEY = (club = "Oxley") => TEAM([
    { id: "f2", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1" },
    { id: "f3", round: 10, side: "McKain", dateISO: "2026-12-20", time: "09:30", opponent: "Tigers", venue: "Oxley – Field 2" },
    { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", venue: "Perry Park – Field 1" },
    { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: club, venue: "Perry Park – Field 2" }
  ]);
  it("asks, offering the game against the club, rather than take the game at the ground", () => {
    // Each once went to Round 10 at Oxley, and the game against Oxley was never offered.
    for (const event of ["the game against Oxley", "vs Oxley", "Oxley"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(OXLEY(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toMatch(/^That could be 3 things: Round 10, McKay vs Lions, Sat 19 Dec 8:30am .*\(ref game:f2\); Round 10, McKain vs Tigers, Sun 20 Dec 9:30am .*\(ref game:f3\); Round 11, McKain vs Oxley, Sat 9 Jan 2027 9:30am \(ref game:f5\)\. Which one\?$/);
        expect(refsOf(r), event).toEqual(["game:f2", "game:f3", "game:f5"]);
      }
    }
    // "Next" or "last" asks the same way.
    expect(refsOf(findEvent(OXLEY(), { event: "next game vs Oxley" }, { ...T, kinds: ["game"] }))).toEqual(["game:f2", "game:f5"]);
    // The choice reads back as that one game, for a duty.
    expect(findEvent(OXLEY(), { event: "game:f5" }, { ...T, kinds: ["game"] }).game.id).toBe("f5");
  });
  it("a ground with no club of its name is no question, and a date said beside it still asks", () => {
    // Only what there was before: Round 10 is split over two days.
    expect(refsOf(findEvent(OXLEY("Hawks"), { event: "the game against Oxley" }, T))).toEqual(["game:f2", "game:f3"]);
    expect(findEvent(OXLEY("Hawks"), { event: "Sat 19 Dec at Oxley" }, { ...T, kinds: ["game"] }).group.games[0].id).toBe("f2");
    // With a club called Oxley, its game may be the one meant, its day misremembered.
    expect(refsOf(findEvent(OXLEY(), { event: "Sat 19 Dec vs Oxley" }, { ...T, kinds: ["game"] }))).toEqual(["game:f2", "game:f5"]);
  });
  it("a weekday short form read as the day doesn't take the game at a ground of that name", () => {
    // A friendly at Sun Valley Oval on Sun 13 Dec, and Sun Valley the club on
    // Sun 20 Dec. "Sun" read as this Sunday once took the friendly by its ground.
    const OVAL = (club = true) => TEAM([
      { id: "fw", dateISO: "2026-12-13", time: "14:00", opponent: "Wynnum", venue: "Sun Valley Oval" },
      ...(club ? [{ id: "sv", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sun Valley", venue: "Perry Park" }] : [])
    ]);
    for (const event of ["vs Sun Valley", "the Sun Valley game", "Sun Valley"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(OVAL(), { event }, { ...T, kinds });
        expect(r.error, event).toBe("That could be 2 things: vs Wynnum, Sun 13 Dec 2pm (ref game:fw); Round 10 vs Sun Valley, Sun 20 Dec 9:30am (ref game:sv). Which one?");
        expect(refsOf(r), event).toEqual(["game:fw", "game:sv"]);
      }
    }
    // So with the oval's date said: the club's game may be the one meant.
    expect(refsOf(findEvent(OVAL(), { event: "Sun 13 Dec, Sun Valley" }, T))).toEqual(["game:fw", "game:sv"]);
    // With no club called Sun Valley, it's the game at the oval.
    for (const event of ["the Sun Valley game", "Sun 13 Dec, Sun Valley"]) expect(findEvent(OVAL(false), { event }, T).group.games[0].id, event).toBe("fw");
    // But "vs" names who a game is against, never a ground: with no game
    // against Sun Valley, the game at the oval is only offered.
    const vs = findEvent(OVAL(false), { event: "vs Sun Valley" }, T);
    expect(vs.group).toBeUndefined();
    expect(vs.error).toBe("There's no game against Sun Valley on the team's schedule. Do you mean vs Wynnum, Sun 13 Dec 2pm (ref game:fw)?");
    expect(refsOf(vs)).toEqual(["game:fw"]);
  });
  it("set_availability writes nothing until the person says which", async () => {
    const { posts, reply } = replyAs(OXLEY());
    await expect(reply([{ player: "Sam S.", event: "the game against Oxley", status: "out", reason: "Away" }])).rejects.toThrow("Round 11, McKain vs Oxley, Sat 9 Jan 2027 9:30am (ref game:f5)");
    expect(posts).toEqual([]);
  });
});

describe("a possessive or plural beside a weekday short form is the name it's written as", () => {
  const T = at("2026-12-10");
  // Sun Valley play McKain's Round 10 on Sun 20 Dec; Fortitude Valley play on
  // Sun 13 Dec, the coming Sunday.
  const VALLEYS = (other = { id: "fv", dateISO: "2026-12-13", time: "14:00", opponent: "Fortitude Valley" }) => TEAM([
    { id: "sv", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sun Valley" },
    ...(other ? [other] : [])
  ]);
  it("asks, rather than take the other Valley that Sunday", () => {
    // Each of these once went to Fortitude Valley's game with no question.
    for (const event of ["Sun Valley's game", "Sun Valley’s game", "Sun Valleys game", "Sun Valley's match on Sunday", "Sun Valley's"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(VALLEYS(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toBe("That could be 2 things: vs Fortitude Valley, Sun 13 Dec 2pm (ref game:fv); Round 10 vs Sun Valley, Sun 20 Dec 9:30am (ref game:sv). Which one?");
      }
    }
    // A name with a whole weekday in it, and a game at a ground called Valley Park.
    const league = TEAM([
      { id: "sl", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sunday League XI" },
      { id: "lg", dateISO: "2026-12-13", time: "14:00", opponent: "League Stars" }
    ]);
    expect(refsOf(findEvent(league, { event: "Sunday League's game" }, T))).toEqual(["game:lg", "game:sl"]);
    const park = VALLEYS({ id: "vp", dateISO: "2026-12-13", time: "10:00", opponent: "Wests", venue: "Valley Park" });
    expect(refsOf(findEvent(park, { event: "Sun Valley's game" }, T))).toEqual(["game:vp", "game:sv"]);
  });
  it("is that name when nothing else is on that Sunday, and \"Saturday's\" is still the day's", () => {
    for (const event of ["Sun Valley's game", "Sun Valleys game"]) expect(findEvent(VALLEYS(null), { event }, T).group.games[0].id, event).toBe("sv");
    const doc = TEAM([], [
      { id: "st", title: "Saturday Training", kind: "training", recur: "weekly", weekday: 6, time: "07:00", startISO: "2026-12-19", untilISO: "2026-12-31" },
      { id: "hc", title: "Holiday Clinic", kind: "training", recur: "once", dateISO: "2026-12-12", time: "13:00", endTime: "15:00" }
    ]);
    expect(findEvent(doc, { event: "Saturday's training" }, T).group.s.id).toBe("hc");
  });
});

describe("a weekday beside a written date, with a session named for that weekday", () => {
  const T = at("2026-12-10");
  it("is the event on the date written", () => {
    // Weekly "Thursday Training" runs until Thu 17 Dec; Christmas Training is
    // on Thu 24 Dec. These once offered the weekly session on Thu 10 Dec too.
    const thu = TEAM([], [
      { id: "s1", title: "Thursday Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", startISO: "2026-11-01", untilISO: "2026-12-17" },
      { id: "x1", title: "Christmas Training", kind: "training", recur: "once", dateISO: "2026-12-24", time: "16:00", endTime: "17:00" }
    ]);
    for (const [event, date] of [["Thursday training 24/12"], ["Thursday training (2026-12-24)"], ["Thursday training", "2026-12-24"], ["Thursday 24 Dec training"]]) {
      expect(findEvent(thu, { event, date }, T).group?.key, event).toBe("session:x1@2026-12-24");
    }
    // Weekly "Saturday Training" from Sat 2 Jan; a Holiday Clinic on Sat 19 Dec.
    const sat = TEAM([], [
      { id: "st", title: "Saturday Training", kind: "training", recur: "weekly", weekday: 6, time: "07:00", startISO: "2027-01-02", untilISO: "2027-01-31" },
      { id: "h1", title: "Holiday Clinic", kind: "training", recur: "once", dateISO: "2026-12-19", time: "13:00", endTime: "15:00" }
    ]);
    for (const [event, date] of [["Saturday training 19/12"], ["Saturday training (2026-12-19)"], ["Saturday training", "2026-12-19"]]) {
      expect(findEvent(sat, { event, date }, T).group?.key, event).toBe("session:h1@2026-12-19");
    }
  });
  it("a name's word beside the weekday still asks", () => {
    const doc = TEAM([
      { id: "sv", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sun Valley" },
      { id: "fv", dateISO: "2026-12-13", time: "14:00", opponent: "Fortitude Valley" }
    ]);
    for (const event of ["Sunday 13 Dec vs Sun Valley", "Sun Valley Sunday", "the Sun Valley game"]) {
      expect(refsOf(findEvent(doc, { event }, T)), event).toEqual(["game:fv", "game:sv"]);
    }
  });
});

describe("a weekday word beside a date that falls on a different day", () => {
  const T = at("2026-12-10");
  // Sun Valley play Sun 20 Dec; Fortitude Valley play Sun 13 Dec.
  const doc = () => TEAM([
    { id: "sv", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sun Valley" },
    { id: "fv", dateISO: "2026-12-13", time: "14:00", opponent: "Fortitude Valley" }
  ]);
  it("asks when the date is Fortitude Valley's but the words name Sun Valley", () => {
    // "Sun 13 Dec, Sun Valley" once read the second "Sun" as the 13th's
    // weekday, leaving "Valley" to take Fortitude Valley's game.
    for (const event of ["Sun 13 Dec, Sun Valley", "13 Dec, Sun Valley", "Sunday 13 Dec, Sun Valley"]) {
      const r = findEvent(doc(), { event }, T);
      expect(r.group, event).toBeUndefined();
      expect(r.error, event).toBe("That could be 2 things: vs Fortitude Valley, Sun 13 Dec 2pm (ref game:fv); Round 10 vs Sun Valley, Sun 20 Dec 9:30am (ref game:sv). Which one?");
    }
    // So does "vs Sun Valley" with Fortitude Valley's date given apart: the
    // "Sun" was once taken as that date's Sunday.
    expect(refsOf(findEvent(doc(), { event: "vs Sun Valley", date: "Sunday 13 Dec" }, T))).toEqual(["game:fv", "game:sv"]);
  });
  it("is Sun Valley's game on Sun Valley's date", () => {
    expect(findEvent(doc(), { event: "Sun 20 Dec, Sun Valley" }, T).group.games[0].id).toBe("sv");
    expect(findEvent(doc(), { event: "vs Sun Valley", date: "Sunday 20 Dec" }, T).group.games[0].id).toBe("sv");
    // A Saturday date beside Sun Valley's name: the game against them that day.
    const pair = TEAM([
      { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls" },
      { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Sun Valley" }
    ]);
    const r = findEvent(pair, { event: "Sat 9 Jan Sun Valley" }, { ...T, kinds: ["game"] });
    expect(r.game.id).toBe("f5");
  });
});

describe("what has already started today, said of a pair", () => {
  // Round 11 on Sat 9 Jan: McKay vs Bulls at 8:30, McKain vs Hawks at 9:30;
  // Round 13 on Sat 23 Jan.
  const PAIR = (opp = "Hawks") => TEAM([
    { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls" },
    { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: opp },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Eagles" }
  ]);
  const duty = (todayISO, nowHHMM) => ({ todayISO, nowHHMM, kinds: ["game"] });
  it("names the round as it stands, and only the game at the time said", () => {
    // "The 8:30 game" at 9am once said both games "have already started", and
    // offered McKain's 9:30 game too.
    for (const now of ["08:45", "09:00"]) {
      const r = findEvent(PAIR(), { event: "the 8:30 game" }, duty("2027-01-09", now));
      expect(r.error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am is under way: McKay vs Bulls at 8:30am (ref game:f4) has kicked off, and McKain vs Hawks at 9:30am is still to come. Is that the one you mean?");
      expect(refsOf(r)).toEqual(["game:f4"]);
    }
    // For a reply, the round is one choice, as one reply covers both.
    const reply = findEvent(PAIR(), { event: "Saturday" }, at("2027-01-09", "09:00"));
    expect(reply.error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am (ref round:f4) is under way: McKay vs Bulls at 8:30am has kicked off, and McKain vs Hawks at 9:30am is still to come. Do you mean today's, or the next one: Round 13 vs Eagles, Sat 23 Jan 8am (ref game:f6)?");
  });
  it("a weekday offers both games, saying which has kicked off, and asks which", () => {
    const r = findEvent(PAIR(), { event: "Saturday" }, duty("2027-01-09", "09:00"));
    expect(r.error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am is under way: McKay vs Bulls at 8:30am (ref game:f4) has kicked off, and McKain vs Hawks at 9:30am (ref game:f5) is still to come. Do you mean today's, or the next one: Round 13 vs Eagles, Sat 23 Jan 8am (ref game:f6)? Which one?");
    expect(refsOf(r)).toEqual(["game:f4", "game:f5", "game:f6"]);
    // Once both have kicked off, the words name the game when they fit one.
    const late = findEvent(PAIR(), { event: "Hawks today" }, duty("2027-01-09", "11:45"));
    expect(late.error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am has already started today: McKain vs Hawks at 9:30am (ref game:f5). Is that the one you mean?");
    expect(refsOf(late)).toEqual(["game:f5"]);
  });
  it("a weekday word read as a name's offers the game it named, not its round", () => {
    // "Sun Valley Sunday" once also offered McKay vs Bulls, the round's other game.
    for (const [event, date] of [["Sun Valley Sunday"], ["vs Sun Valley", "Sunday"]]) {
      const r = findEvent(PAIR("Sun Valley"), { event, date }, duty("2026-12-10", "10:00"));
      expect(r.error, event).toBe("There's no game matching \"valley\" on Sun 13 Dec on the team's schedule. Do you mean Round 11, McKain vs Sun Valley, Sat 9 Jan 2027 9:30am (ref game:f5)?");
      expect(refsOf(r), event).toEqual(["game:f5"]);
    }
  });
});

describe("the words after \"vs\" name who a game is against, never a ground", () => {
  const T = at("2026-12-10");
  // Round 10 is split over Oxley – Field 1 (Sat 19 Dec) and Field 2 (Sun 20
  // Dec); Thursday training is at Oxley Common.
  const R10 = [
    { id: "f2", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1" },
    { id: "f3", round: 10, side: "McKain", dateISO: "2026-12-20", time: "09:30", opponent: "Tigers", venue: "Oxley – Field 2" }
  ];
  const S1 = { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31" };
  const TBC = () => TEAM([...R10,
    { id: "u1", round: 12, side: "McKay", dateISO: "", time: "", opponent: "Oxley" },
    { id: "u2", round: 12, side: "McKain", dateISO: "", time: "", opponent: "Eagles" }
  ], [S1]);
  it("offers the club's game with no date yet, rather than take what is at the ground", () => {
    // Each once went to the training at Oxley Common, or to Round 10 at the
    // Oxley fields, and Round 12's game against Oxley was never offered.
    const tbc = "Round 12, McKay vs Oxley, date to be confirmed (ref game:u1)";
    for (const [event, kinds, refs] of [
      ["vs Oxley", null, ["session:s1@2026-12-10", "game:u1"]],
      ["vs Oxley", ["game"], ["game:f2", "game:f3", "game:u1"]],
      ["the game against Oxley", null, ["game:f2", "game:f3", "game:u1"]],
      ["the game against Oxley", ["game"], ["game:f2", "game:f3", "game:u1"]],
      ["Oxley", null, ["session:s1@2026-12-10", "game:u1"]]
    ]) {
      const r = findEvent(TBC(), { event }, { ...T, kinds });
      expect(r.group, event).toBeUndefined();
      expect(r.error, event).toContain(tbc);
      expect(refsOf(r), event).toEqual(refs);
    }
    // Its round said, it's that game; and the choice reads back as it.
    expect(findEvent(TBC(), { event: "Round 12 vs Oxley" }, { ...T, kinds: ["game"] }).game.id).toBe("u1");
    expect(findEvent(TBC(), { event: "game:u1" }, { ...T, kinds: ["game"] }).game.id).toBe("u1");
  });
  it("with no game against them, says so and writes nothing", async () => {
    const doc = () => TEAM(R10, [S1]);
    // Each once put the reply on Thursday's training, as it is at Oxley Common.
    for (const event of ["vs Oxley", "against Oxley", "v Oxley", "versus Oxley", "playing Oxley"]) {
      const r = findEvent(doc(), { event }, T);
      expect(r.group, event).toBeUndefined();
      expect(r.error, event).toBe("There's no game against Oxley on the team's schedule. Do you mean Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10)?");
      expect(refsOf(r), event).toEqual(["session:s1@2026-12-10"]);
      const duty = findEvent(doc(), { event }, { ...T, kinds: ["game"] });
      expect(duty.error, event).toMatch(/^There's no game against Oxley on the team's schedule\. Do you mean Round 10, McKay vs Lions/);
      expect(refsOf(duty), event).toEqual(["game:f2", "game:f3"]);
    }
    // The one event offered is still only offered: nothing is written.
    const { posts, reply } = replyAs(doc());
    await expect(reply([{ player: "Sam S.", event: "vs Oxley", status: "out", reason: "Away" }])).rejects.toThrow("There's no game against Oxley on the team's schedule.");
    expect(posts).toEqual([]);
  });
  it("a round or time that names another game asks, offering the game against them", () => {
    // Oxley the club play Round 12 on Sat 2 Jan at 9am, at Perry Park.
    const doc = () => TEAM([...R10, { id: "ox", round: 12, dateISO: "2027-01-02", time: "09:00", opponent: "Oxley", venue: "Perry Park" }], [S1]);
    // These once took Round 10 at the Oxley fields with no question.
    for (const kinds of [null, ["game"]]) {
      expect(refsOf(findEvent(doc(), { event: "the 8:30 game vs Oxley" }, { ...T, kinds }))).toEqual(["game:f2", "game:ox"]);
      expect(refsOf(findEvent(doc(), { event: "Round 10 vs Oxley" }, { ...T, kinds }))).toEqual(["game:f2", "game:f3", "game:ox"]);
      // What fits everything said is the game against them.
      for (const event of ["Round 12 vs Oxley", "vs Oxley at Perry Park", "the 9am game vs Oxley"]) {
        expect(findEvent(doc(), { event }, { ...T, kinds }).group?.key, event).toBe("game:ox");
      }
    }
  });
  it("a day said that has no game against them asks, naming theirs", () => {
    const doc = TEAM([
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers" },
      { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Rovers" }
    ]);
    for (const event of ["Sunday vs Rovers", "vs Rovers Sunday"]) {
      const r = findEvent(doc, { event }, T);
      expect(r.error, event).toBe("There's no game against Rovers on Sun 13 Dec on the team's schedule. Do you mean Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Round 13 vs Rovers, Sat 23 Jan 2027 8am (ref game:f6)?");
    }
    expect(findEvent(doc, { event: "Saturday vs Rovers" }, T).group.key).toBe("game:f1");
  });
});

describe("a weekday short form beside a date it doesn't fall on, with no name beside it", () => {
  const T = at("2026-12-10");
  // McKay play Sun Valley on Sat 19 Dec; McKain play on Sun 20 Dec.
  const doc = () => TEAM([
    { id: "f2", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Sun Valley" },
    { id: "f3", round: 10, side: "McKain", dateISO: "2026-12-20", time: "09:30", opponent: "Tigers" }
  ]);
  it("asks which day, rather than read \"Sun\" as Sun Valley's", () => {
    // The first two once took Sun Valley's game on the 19th; the Sunday game may be meant.
    for (const [event, date] of [["Sat 19 Dec Sun game"], ["19/12 Sun game"], ["Sun game Sat 19 Dec"], ["19/12 Sun morning"], ["the Sun game on Sat 19 Dec"], ["Sun game", "2026-12-19"]]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event, date }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toBe("19 December 2026 is a Saturday, not a Sunday. Which day is it?");
      }
    }
  });
  it("a name's word beside it is Sun Valley's game", () => {
    for (const event of ["Sat 19 Dec vs Sun Valley", "Sat 19 Dec Sun Valley", "Sun Valley Sat 19 Dec", "Sat 19 Dec the Sun Valley game"]) {
      expect(findEvent(doc(), { event }, { ...T, kinds: ["game"] }).group?.key, event).toBe("game:f2");
    }
  });
});

describe("a ground that shares a club's name, on the day said or after today's has finished", () => {
  const S1 = { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31" };
  // McKain play Oxley the club on Sat 9 Jan, at Perry Park.
  const R11 = [
    { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", venue: "Perry Park – Field 1" },
    { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Oxley", venue: "Perry Park – Field 2" }
  ];
  it("says today's has finished and offers the next one, after training", () => {
    // These once asked Thursday's finished training or Oxley's game, not
    // saying the training was over and leaving out next Thursday's.
    for (const event of ["Thursday at Oxley", "Oxley tonight"]) {
      const r = findEvent(TEAM(R11, [S1]), { event }, at("2026-12-10", "19:30"));
      expect(r.error, event).toBe("Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10) has already finished today. Do you mean today's, or the next one: Training, Thu 17 Dec 5:30pm (ref session:s1@2026-12-17)?");
    }
    // With Oxley's game on a Thursday too, it's one more choice in that question.
    const thu = TEAM([...R11, { id: "ot", dateISO: "2027-01-07", time: "18:00", opponent: "Oxley", venue: "Perry Park" }], [S1]);
    const r = findEvent(thu, { event: "Thursday at Oxley" }, at("2026-12-10", "19:30"));
    expect(r.error).toBe("Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10) has already finished today. Do you mean today's, the next one: Training, Thu 17 Dec 5:30pm (ref session:s1@2026-12-17), or vs Oxley, Thu 7 Jan 2027 6pm (ref game:ot)? Which one?");
    expect(refsOf(r)).toEqual(["session:s1@2026-12-10", "session:s1@2026-12-17", "game:ot"]);
  });
  it("a day said is the event there that day when the club plays on another weekday", () => {
    // These once asked about Oxley's Saturday game.
    for (const event of ["Thursday at Oxley", "Oxley today", "Oxley Thursday"]) {
      expect(findEvent(TEAM(R11, [S1]), { event }, at("2026-12-10")).group?.key, event).toBe("session:s1@2026-12-10");
    }
    // A carnival at Perry Park on Sun 13 Dec; Perry Park Rangers play on Sat 19 Dec.
    const cup = (dateISO) => TEAM([{ id: "f2", round: 10, dateISO, time: "08:30", opponent: "Perry Park Rangers", venue: "Oxley" }],
      [{ id: "c1", title: "Summer Cup", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "13:00", location: "Perry Park" }]);
    expect(findEvent(cup("2026-12-19"), { event: "Sunday at Perry Park" }, at("2026-12-10")).group.key).toBe("session:c1@2026-12-13");
    expect(findEvent(cup("2026-12-19"), { event: "Perry Park", date: "2026-12-13" }, at("2026-12-10")).group.key).toBe("session:c1@2026-12-13");
    // Still asked: no day said, or the club's game on the same weekday.
    expect(refsOf(findEvent(cup("2026-12-19"), { event: "Perry Park" }, at("2026-12-10")))).toEqual(["session:c1@2026-12-13", "game:f2"]);
    expect(refsOf(findEvent(cup("2026-12-20"), { event: "Sunday at Perry Park" }, at("2026-12-10")))).toEqual(["session:c1@2026-12-13", "game:f2"]);
    const thu = TEAM([...R11, { id: "ot", dateISO: "2027-01-07", time: "18:00", opponent: "Oxley", venue: "Perry Park" }], [S1]);
    expect(refsOf(findEvent(thu, { event: "Thursday at Oxley" }, at("2026-12-10")))).toEqual(["session:s1@2026-12-10", "game:ot"]);
  });
});

describe("a weekday short form tied to a name said without its ending", () => {
  const T = at("2026-12-10");
  it("asks, rather than take that Sunday's game", () => {
    // Sun Rovers play Sun 20 Dec; Rovers Blue play this Sunday, 13 Dec.
    const rovers = TEAM([
      { id: "f3", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sun Rovers" },
      { id: "rv", dateISO: "2026-12-13", time: "14:00", opponent: "Rovers Blue" }
    ]);
    // Each once took Rovers Blue's game with no question.
    for (const event of ["the Sun Rover game", "Sun Rover"]) {
      for (const kinds of [null, ["game"]]) {
        expect(refsOf(findEvent(rovers, { event }, { ...T, kinds })), event).toEqual(["game:rv", "game:f3"]);
      }
    }
    const valleys = TEAM([
      { id: "f3", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Sun Valley" },
      { id: "fv", dateISO: "2026-12-13", time: "14:00", opponent: "Fortitude Valley" }
    ]);
    for (const event of ["the Sun Val game", "Sun Val"]) {
      for (const kinds of [null, ["game"]]) {
        expect(refsOf(findEvent(valleys, { event }, { ...T, kinds })), event).toEqual(["game:fv", "game:f3"]);
      }
    }
    // With nothing else that Sunday, it's Sun Rovers' game.
    expect(findEvent(TEAM([rovers.fixtures[0]]), { event: "the Sun Rover game" }, { ...T, kinds: ["game"] }).group.key).toBe("game:f3");
  });
});

describe("one game of today's pair named, still to come", () => {
  const PAIR = (more = []) => TEAM([
    { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls" },
    { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks" },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Eagles" },
    ...more
  ]);
  const duty = (nowHHMM) => ({ todayISO: "2027-01-09", nowHHMM, kinds: ["game"] });
  it("is that game for a duty", () => {
    // Each once asked "Is that the one you mean?" with McKain's game the only choice.
    for (const event of ["McKain Saturday", "Hawks Saturday", "Saturday McKain"]) {
      const r = findEvent(PAIR(), { event }, duty("09:00"));
      expect(r.game?.id, event).toBe("f5");
    }
  });
  it("still asks for a reply, for a later McKain game on a Saturday, or once it has kicked off", () => {
    // A reply covers the whole round, and McKay's game has kicked off.
    expect(findEvent(PAIR(), { event: "McKain Saturday" }, at("2027-01-09", "09:00")).error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am (ref round:f4) is under way: McKay vs Bulls at 8:30am has kicked off, and McKain vs Hawks at 9:30am is still to come. Is that the one you mean?");
    const later = PAIR([{ id: "f7", round: 14, side: "McKain", dateISO: "2027-01-30", time: "09:30", opponent: "Lions" }]);
    expect(refsOf(findEvent(later, { event: "McKain Saturday" }, duty("09:00")))).toEqual(["game:f5", "game:f7"]);
    expect(findEvent(PAIR(), { event: "McKain Saturday" }, duty("09:45")).error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am has already started today: McKain vs Hawks at 9:30am (ref game:f5). Is that the one you mean?");
  });
});

describe("a cancelled game is never what has started today", () => {
  // Round 11's McKay game at 8:30 is cancelled; McKain kick off at 9:30.
  const PAIR = () => TEAM([
    { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", status: "cancelled" },
    { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks" },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Eagles" }
  ]);
  const when = (nowHHMM, kinds) => ({ todayISO: "2027-01-09", nowHHMM, kinds });
  it("isn't said to have started", () => {
    // "The 8:30 game" at 9am once said the cancelled game "has already
    // started today". Nothing has: for a duty it's that game, and set_duty
    // then says it's cancelled.
    const duty = findEvent(PAIR(), { event: "the 8:30 game" }, when("09:00", ["game"]));
    expect(duty.error).toBeUndefined();
    expect(duty.game.id).toBe("f4");
    // A reply covers the round, McKain's game too, so that's asked, the 8:30
    // game named as cancelled (it was once taken with no word about it).
    const reply = findEvent(PAIR(), { event: "the 8:30 game" }, when("09:00", null));
    expect(reply.group).toBeUndefined();
    expect(reply.error).not.toContain("started");
    expect(reply.error).toBe("McKay vs Bulls at 8:30am today is cancelled. Do you mean today's round (McKain vs Hawks at 9:30am, ref round:f4)?");
    expect(findEvent(PAIR(), { event: "Saturday" }, when("09:00", ["game"])).group.key).toBe("game:f4");
  });
  it("is named as cancelled, and not offered, beside what has started", () => {
    const r = findEvent(PAIR(), { event: "Saturday" }, when("11:45", ["game"]));
    expect(r.error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am has already started today: McKain vs Hawks at 9:30am (ref game:f5); McKay vs Bulls at 8:30am is cancelled. Do you mean today's, or the next one: Round 13 vs Eagles, Sat 23 Jan 8am (ref game:f6)?");
    expect(refsOf(r)).toEqual(["game:f5", "game:f6"]);
    expect(findEvent(PAIR(), { event: "Saturday" }, when("11:45", null)).error).toBe("Round 11, Sat 9 Jan: McKay vs Bulls 8:30am and McKain vs Hawks 9:30am (ref round:f4) has already started today; McKay vs Bulls at 8:30am is cancelled. Do you mean today's, or the next one: Round 13 vs Eagles, Sat 23 Jan 8am (ref game:f6)?");
  });
});

describe("today's game at the time said is cancelled, and that time has gone", () => {
  // Sat 12 Dec: Round 9 vs Rovers at 8:30 is cancelled; Round 10 is at 8:30
  // on Sat 19 Dec.
  const SINGLE = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", status: "cancelled" },
    { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions" }
  ]);
  // Sat 9 Jan: McKay's 8:30 game is cancelled, McKain's 9:30 game is on;
  // Round 13 is at 8:30 on Sat 23 Jan.
  const PAIR = () => TEAM([
    { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", status: "cancelled" },
    { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks" },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:30", opponent: "Sun Valley" }
  ]);
  it("asks, naming it as cancelled, for one game", async () => {
    // At 9am this once took next Saturday's 8:30 game, with no word of today's.
    for (const kinds of [null, ["game"]]) {
      const r = findEvent(SINGLE(), { event: "the 8:30 game" }, { todayISO: "2026-12-12", nowHHMM: "09:00", kinds });
      expect(r.group).toBeUndefined();
      expect(r.error).toBe("Today's game, Round 9 vs Rovers at 8:30am, is cancelled. Do you mean the next one: Round 10 vs Lions, Sat 19 Dec 8:30am (ref game:f2)?");
      expect(refsOf(r)).toEqual(["game:f2"]);
    }
    const { posts, reply } = replyAs(SINGLE(), { todayISO: "2026-12-12", nowHHMM: "09:00" });
    await expect(reply([{ player: "Sam S.", event: "the 8:30 game", status: "out", reason: "Sick" }])).rejects.toThrow("is cancelled. Do you mean the next one");
    expect(posts).toEqual([]);
  });
  it("asks, naming it as cancelled, for a pair whose other game is still on", async () => {
    // At 9am this once took today's round (and the reply covered McKain's
    // game with no word of the cancelled one); at 9:45, Round 13's game.
    for (const now of ["09:00", "09:45"]) {
      const reply = findEvent(PAIR(), { event: "the 8:30 game" }, at("2027-01-09", now));
      expect(reply.group, now).toBeUndefined();
      expect(reply.error, now).toBe("McKay vs Bulls at 8:30am today is cancelled. Do you mean today's round (McKain vs Hawks at 9:30am, ref round:f4), or the next one: Round 13 vs Sun Valley, Sat 23 Jan 8:30am (ref game:f6)?");
      expect(refsOf(reply), now).toEqual(["round:f4", "game:f6"]);
      // For a duty, today's choice is McKain's game, the one still on.
      const duty = findEvent(PAIR(), { event: "the 8:30 game" }, { todayISO: "2027-01-09", nowHHMM: now, kinds: ["game"] });
      expect(duty.error, now).toBe("McKay vs Bulls at 8:30am today is cancelled. Do you mean today's McKain vs Hawks at 9:30am (ref game:f5), or the next one: Round 13 vs Sun Valley, Sat 23 Jan 8:30am (ref game:f6)?");
      expect(refsOf(duty), now).toEqual(["game:f5", "game:f6"]);
      const { posts, reply: send } = replyAs(PAIR(), { todayISO: "2027-01-09", nowHHMM: now });
      await expect(send([{ player: "Sam S.", event: "the 8:30 game", status: "out", reason: "Sick" }])).rejects.toThrow("McKay vs Bulls at 8:30am today is cancelled.");
      expect(posts, now).toEqual([]);
    }
    expect(findEvent(PAIR(), { event: "8:30" }, at("2027-01-09", "09:00")).error).toContain("McKay vs Bulls at 8:30am today is cancelled.");
    // Before 8:30 it's still today's game, as before.
    expect(findEvent(PAIR(), { event: "the 8:30 game" }, at("2027-01-09", "08:00")).game.id).toBe("f4");
  });
});

describe("a carnival named by the time it starts", () => {
  // Summer Cup on Sun 13 Dec from 8am, its games untimed or at 9 and 10:30;
  // the Christmas Cup on Sun 20 Dec at 8am; Round 13 at 8am on Sat 23 Jan.
  const CUP = ({ timed = false, christmas = true } = {}) => TEAM([
    { id: "k1", dateISO: "2026-12-13", time: timed ? "09:00" : "", opponent: "Ipswich", carnivalId: "c1" },
    { id: "k2", dateISO: "2026-12-13", time: timed ? "10:30" : "", opponent: "Logan", carnivalId: "c1" },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Sun Valley" },
    ...(christmas ? [{ id: "k3", dateISO: "2026-12-20", time: "09:00", opponent: "Redlands", carnivalId: "c2" }] : [])
  ], [
    { id: "c1", title: "Summer Cup", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "13:00", location: "Perry Park" },
    ...(christmas ? [{ id: "c2", title: "Christmas Cup", kind: "carnival", recur: "once", dateISO: "2026-12-20", time: "08:00", endTime: "13:00", location: "Perry Park" }] : [])
  ]);
  const begun = "Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13) has already started today.";
  it("asks about today's once it has begun, rather than take the next event at 8am", () => {
    // (a), (b): each once took Round 13's 8am game in January.
    for (const [timed, now] of [[false, "08:30"], [true, "11:00"]]) {
      for (const [event, kinds] of [["the 8am", null], ["the 8am game", ["game"]]]) {
        const r = findEvent(CUP({ timed, christmas: false }), { event }, { todayISO: "2026-12-13", nowHHMM: now, kinds });
        expect(r.error, `${event} ${now}`).toBe(`${begun} Do you mean today's, or the next one: Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6)?`);
      }
    }
  });
  it("a carnival said with its time is today's, or the next carnival, asked", () => {
    // (c): each once took the Christmas Cup.
    for (const [timed, now] of [[false, "08:30"], [false, "09:30"], [true, "11:00"]]) {
      for (const event of ["the 8am carnival", "8am carnival", "the 8 o'clock carnival"]) {
        const r = findEvent(CUP({ timed }), { event }, at("2026-12-13", now));
        expect(r.error, `${event} ${now}`).toBe(`${begun} Do you mean today's, or the next one: Christmas Cup, Sun 20 Dec 8am (ref session:c2@2026-12-20)?`);
        expect(refsOf(r)).toEqual(["session:c1@2026-12-13", "session:c2@2026-12-20"]);
      }
    }
    // (d): with no other carnival, it once said "There's no carnival at 8am".
    for (const [timed, now] of [[false, "08:30"], [true, "11:00"]]) {
      expect(findEvent(CUP({ timed, christmas: false }), { event: "the 8am carnival" }, at("2026-12-13", now)).error, now).toBe(`${begun} Is that the one you mean?`);
    }
    // Before its first game kicks off, it's today's carnival.
    expect(findEvent(CUP({ timed: true }), { event: "the 8am carnival" }, at("2026-12-13", "08:30")).group.key).toBe("session:c1@2026-12-13");
  });
  it("\"the carnival\" while today's is on asks, and never writes to next Sunday's", async () => {
    // Each once took the Christmas Cup: untimed games made today's count as
    // over from 8:01, timed ones once the last had kicked off.
    for (const [timed, now] of [[false, "08:30"], [true, "11:00"]]) {
      for (const event of ["the carnival", "carnival", "the cup"]) {
        const r = findEvent(CUP({ timed }), { event }, at("2026-12-13", now));
        expect(r.error, `${event} ${now}`).toBe(`${begun} Do you mean today's, or the next one: Christmas Cup, Sun 20 Dec 8am (ref session:c2@2026-12-20)?`);
      }
      const { posts, reply } = replyAs(CUP({ timed }), { todayISO: "2026-12-13", nowHHMM: now });
      await expect(reply([{ player: "Sam S.", event: "the carnival", status: "out", reason: "Sick" }])).rejects.toThrow(begun);
      expect(posts).toEqual([]);
    }
    // While a game is still to kick off, it's today's.
    expect(findEvent(CUP({ timed: true }), { event: "the carnival" }, at("2026-12-13", "09:30")).group.key).toBe("session:c1@2026-12-13");
    // "Next" said, it's the next one.
    expect(findEvent(CUP({ timed: true }), { event: "the next carnival" }, at("2026-12-13", "11:00")).group.key).toBe("session:c2@2026-12-20");
  });
});

describe("a weekday short form at the start of a name that nothing holds", () => {
  const T = at("2026-12-10");
  // Fortitude Valley play on Sun 13 Dec; there's no Sun Valley club or ground.
  const doc = () => TEAM([
    { id: "fv", dateISO: "2026-12-13", time: "14:00", opponent: "Fortitude Valley", venue: "Perry Park" },
    { id: "x", dateISO: "2026-12-20", time: "14:00", opponent: "Lions", venue: "Perry Park" }
  ]);
  it("asks, offering the game that Sunday, rather than take it", () => {
    // Each once took Fortitude Valley's game: "Sun" read as Sunday, "Valley" fitting it.
    for (const kinds of [null, ["game"]]) {
      for (const event of ["vs Sun Valley", "against Sun Valley", "the game against Sun Valley"]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toBe("There's no game against Sun Valley on the team's schedule. Do you mean vs Fortitude Valley, Sun 13 Dec 2pm (ref game:fv)?");
        expect(refsOf(r), event).toEqual(["game:fv"]);
      }
      for (const event of ["the Sun Valley game", "Sun Valley"]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.error, event).toMatch(/^There's no (game|event) matching "sun valley" on the team's schedule\. Do you mean vs Fortitude Valley, Sun 13 Dec 2pm \(ref game:fv\)\?$/);
      }
    }
  });
  it("a weekday said apart from the name, or after it, is the day", () => {
    for (const event of ["Sun vs Valley", "vs Valley Sunday", "Sunday vs Valley", "vs Valley Sun"]) {
      expect(findEvent(doc(), { event }, T).group?.key, event).toBe("game:fv");
    }
  });
});

describe("a weekday short form beside a name, with the assistant's date for that weekday", () => {
  const T = at("2026-12-10");
  // A game at Sun Valley Oval on Sun 13 Dec; Sun Valley the club on Sat 23 Jan.
  const doc = () => TEAM([
    { id: "fw", dateISO: "2026-12-13", time: "14:00", opponent: "Wynnum", venue: "Sun Valley Oval" },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Sun Valley", venue: "Perry Park" }
  ]);
  it("still asks which, as it does with no date", () => {
    // Each once took the game at Sun Valley Oval, dropping the club's.
    const both = "That could be 2 things: vs Wynnum, Sun 13 Dec 2pm (ref game:fw); Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6). Which one?";
    for (const date of ["Sunday", "2026-12-13", undefined]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event: "Sun Valley", date }, { ...T, kinds });
        expect(r.group, date).toBeUndefined();
        expect(r.error, date).toBe(both);
      }
    }
  });
  it("a day the person wrote themselves in the event is that day", () => {
    for (const event of ["Sun Valley Sunday", "13/12 Sun Valley"]) {
      expect(findEvent(doc(), { event }, T).group?.key, event).toBe("game:fw");
    }
  });
});

describe("an event whose own title says \"vs\"", () => {
  const T = at("2026-12-10");
  const doc = () => TEAM([{ id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" }], [
    { id: "ev", title: "Parents vs Kids", kind: "event", recur: "once", dateISO: "2026-12-18", time: "17:00", location: "Perry Park" },
    { id: "e2", title: "Mums v Dads", kind: "event", recur: "once", dateISO: "2026-12-11", time: "18:00", location: "Perry Park" },
    { id: "e3", title: "Friendly vs Wynnum", kind: "event", recur: "once", dateISO: "2026-12-15", time: "17:00", location: "Wynnum Park" },
    { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31" }
  ]);
  it("is that event, by its name or the name the tools print", async () => {
    // Each once asked "There's no game against Kids on the team's schedule".
    for (const [event, key] of [
      ["Parents vs Kids", "session:ev@2026-12-18"], ["Parents vs Kids, Fri 18 Dec 5pm", "session:ev@2026-12-18"], ["the Parents vs Kids event", "session:ev@2026-12-18"],
      ["Mums v Dads", "session:e2@2026-12-11"], ["Mums v Dads, Fri 11 Dec 6pm", "session:e2@2026-12-11"],
      ["the friendly vs Wynnum", "session:e3@2026-12-15"], ["Friendly vs Wynnum, Tue 15 Dec 5pm", "session:e3@2026-12-15"]
    ]) {
      expect(findEvent(doc(), { event }, T).group?.key, event).toBe(key);
    }
    const sent = replyAs(doc());
    await readBackThenSave(sent, { player: "Sam S.", event: "Parents vs Kids", status: "in" }, "session:ev@2026-12-18");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:ev@2026-12-18"]);
  });
  it("where a session is held is still never who a game is against", () => {
    expect(findEvent(doc(), { event: "vs Oxley" }, T).error).toBe("There's no game against Oxley on the team's schedule. Do you mean Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10)?");
  });
});

describe("a ground said straight after who a game is against", () => {
  const T = at("2026-12-10");
  const doc = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 9" },
    { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1" },
    { id: "w1", round: 11, dateISO: "2026-12-26", time: "08:30", opponent: "Wolves", venue: "Perry Park – Field 1" }
  ], [{ id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31" }]);
  it("ends the club's name, and the game there is theirs", () => {
    // Each once asked "There's no game against Rovers Perry Park".
    for (const [event, key] of [["vs Rovers Perry Park", "game:f1"], ["vs Rovers Field 9", "game:f1"], ["vs Lions Oxley", "game:f2"], ["vs Wolves Field 1", "game:w1"], ["vs Rovers at Perry Park", "game:f1"]]) {
      for (const kinds of [null, ["game"]]) expect(findEvent(doc(), { event }, { ...T, kinds }).group?.key, event).toBe(key);
    }
  });
  it("the first word is always the club's, and a ground that isn't theirs still asks", () => {
    expect(findEvent(doc(), { event: "vs Perry Park" }, T).error).toBe("There's no game against Perry Park on the team's schedule. Do you mean Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1)?");
    expect(findEvent(doc(), { event: "vs Oxley" }, { ...T, kinds: ["game"] }).error).toBe("There's no game against Oxley on the team's schedule. Do you mean Round 10 vs Lions, Sat 19 Dec 8:30am (ref game:f2)?");
    expect(findEvent(doc(), { event: "vs Rovers Field 1" }, T).group).toBeUndefined();
  });
});

describe("a club's game with no date yet, beside their next dated game", () => {
  const T = at("2026-12-10");
  const doc = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers" },
    { id: "u3", round: 14, dateISO: "", time: "", opponent: "Rovers" }
  ]);
  it("\"vs Rovers\" is Saturday's game, as \"the Rovers game\" is", async () => {
    // Each once asked between Saturday's game and Round 14's.
    for (const event of ["vs Rovers", "against Rovers", "next game vs Rovers", "the game against Rovers", "the Rovers game"]) {
      for (const kinds of [null, ["game"]]) expect(findEvent(doc(), { event }, { ...T, kinds }).group?.key, event).toBe("game:f1");
    }
    expect(findEvent(doc(), { event: "Round 14 vs Rovers" }, T).group.key).toBe("game:u3");
    const sent = replyAs(doc());
    await readBackThenSave(sent, { player: "Sam S.", event: "vs Rovers", status: "out", reason: "Away" }, "game:f1");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}`)).toEqual(["game:f1"]);
  });
  it("once their dated games are past, the one with no date yet is offered too", () => {
    expect(refsOf(findEvent(doc(), { event: "vs Rovers" }, at("2026-12-13")))).toEqual(["game:f1", "game:u3"]);
    // "Last" with none begun offers those to come.
    expect(refsOf(findEvent(doc(), { event: "last game vs Rovers" }, T))).toEqual(["game:f1", "game:u3"]);
  });
});

describe("a weekday that starts an event's own title, held on another weekday", () => {
  const T = at("2026-12-10");
  const doc = () => TEAM([], [
    { id: "c1", title: "Saturday Carnival", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "13:00", location: "Perry Park" },
    { id: "e1", title: "Friday Night Futsal", kind: "event", recur: "once", dateISO: "2026-12-17", time: "18:00", location: "Perry Park" }
  ]);
  it("reads back with its date, and its printed name", () => {
    // Each once asked "13 December 2026 is a Sunday, not a Saturday".
    for (const [event, date, key] of [
      ["Saturday Carnival", "2026-12-13", "session:c1@2026-12-13"], ["Saturday Carnival", "Sunday", "session:c1@2026-12-13"], ["Saturday Carnival, Sun 13 Dec 8am", undefined, "session:c1@2026-12-13"],
      ["Friday Night Futsal", "2026-12-17", "session:e1@2026-12-17"], ["Friday Night Futsal, Thu 17 Dec 6pm", undefined, "session:e1@2026-12-17"]
    ]) {
      expect(findEvent(doc(), { event, date }, T).group?.key, `${event} ${date}`).toBe(key);
    }
  });
  it("still asks when nothing on that day holds the words", () => {
    expect(findEvent(doc(), { event: "Saturday Carnival", date: "2026-12-17" }, T).error).toBe("17 December 2026 is a Thursday, not a Saturday. Which day is it?");
    expect(findEvent(doc(), { event: "Sat 19 Dec Sun game" }, T).error).toBe("19 December 2026 is a Saturday, not a Sunday. Which day is it?");
  });
});

describe("their games offered, when what was said fits none of them", () => {
  const T = at("2026-12-10");
  // Rovers were played in March, April and August; again on Sat 12 Dec.
  // Round 19 on Sat 19 Dec is against Lions at Rovers Park.
  const doc = () => TEAM([
    { id: "r1", round: 2, dateISO: "2026-03-07", time: "08:30", opponent: "Rovers", status: "played" },
    { id: "r2", round: 6, dateISO: "2026-04-11", time: "08:30", opponent: "Rovers", status: "played" },
    { id: "r3", round: 12, dateISO: "2026-08-15", time: "08:30", opponent: "Rovers", status: "played" },
    { id: "r4", round: 18, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers" },
    { id: "r5", round: 19, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Rovers Park" }
  ]);
  it("are only the one the words would take, not those played months ago", () => {
    // Each once listed all five games against Rovers.
    for (const event of ["Sat 19 Dec vs Rovers", "Round 19 vs Rovers"]) {
      expect(refsOf(findEvent(doc(), { event }, T)), event).toEqual(["game:r5", "game:r4"]);
    }
    expect(findEvent(doc(), { event: "vs Rovers Sunday" }, T).error).toBe("There's no game against Rovers on Sun 13 Dec on the team's schedule. Do you mean Round 18 vs Rovers, Sat 12 Dec 8:30am (ref game:r4)?");
  });
});

describe("a time said with who a game is against, when their game has no date yet", () => {
  const T = at("2026-12-10");
  // Round 12 has no date: McKay play Oxley, McKain play Eagles.
  const doc = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" },
    { id: "u1", round: 12, side: "McKay", dateISO: "", time: "", opponent: "Oxley" },
    { id: "u2", round: 12, side: "McKain", dateISO: "", time: "", opponent: "Eagles" }
  ]);
  it("offers only the game against them, for a duty too", () => {
    // For a duty this once offered McKain vs Eagles as well.
    for (const event of ["the 8:30 game vs Oxley", "the 10am game vs Oxley"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.error, event).toMatch(/^There's no game against Oxley at .+ on the team's schedule\. Do you mean Round 12, McKay vs Oxley, date to be confirmed \(ref game:u1\)\?$/);
        expect(refsOf(r), event).toEqual(["game:u1"]);
      }
    }
  });
});

describe("today's only event is cancelled", () => {
  const ONE = () => TEAM([
    { id: "a", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", status: "cancelled" },
    { id: "b", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions" }
  ]);
  const BOTH = () => TEAM([
    { id: "g1", round: 11, side: "McKay", dateISO: "2026-12-12", time: "08:30", opponent: "Bulls", status: "cancelled" },
    { id: "g2", round: 11, side: "McKain", dateISO: "2026-12-12", time: "09:30", opponent: "Hawks", status: "cancelled" },
    { id: "g4", round: 12, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions" },
    { id: "g5", round: 12, side: "McKain", dateISO: "2026-12-19", time: "09:30", opponent: "Tigers" }
  ]);
  it("says so, never that it has started, and offers the next one", () => {
    // These once said it "has already started today" as well as cancelled.
    for (const event of ["Saturday", "Saturday's game"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(ONE(), { event }, { todayISO: "2026-12-12", nowHHMM: "09:00", kinds });
        expect(r.error, event).toBe("Today's game, Round 9 vs Rovers at 8:30am, is cancelled. Do you mean the next one: Round 10 vs Lions, Sat 19 Dec 8:30am (ref game:b)?");
        expect(refsOf(r), event).toEqual(["game:b"]);
      }
    }
    // For a duty, "today's" was once offered with no ref to send back.
    const pair = findEvent(BOTH(), { event: "Saturday" }, { todayISO: "2026-12-12", nowHHMM: "10:00", kinds: ["game"] });
    expect(pair.error).toBe("Today's games, Round 11: McKay vs Bulls at 8:30am and McKain vs Hawks at 9:30am, are cancelled. Do you mean the next one: Round 12, McKay vs Lions, Sat 19 Dec 8:30am (ref game:g4); Round 12, McKain vs Tigers, Sat 19 Dec 9:30am (ref game:g5)?");
    expect(pair.error).not.toContain("started");
    expect(refsOf(pair)).toEqual(["game:g4", "game:g5"]);
  });
});

describe("a title that only holds a club's name is not a game against them", () => {
  const T = at("2026-12-10");
  const R9 = { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" };
  const R10 = { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley" };
  const R14 = { id: "fw", round: 14, dateISO: "2027-01-30", time: "08:00", opponent: "Wynnum", venue: "Wynnum Park" };
  const once = (id, title, kind, dateISO, time, location = "Perry Park") => ({ id, title, kind, recur: "once", dateISO, time, location });
  it("asks, or takes the game, and never writes to the session", async () => {
    // Each once took the session before the game with no question.
    const joint = () => TEAM([R9], [once("j1", "Joint training with Rovers", "training", "2026-12-11", "17:00")]);
    for (const event of ["vs Rovers", "against Rovers", "playing Rovers"]) {
      const r = findEvent(joint(), { event }, T);
      expect(r.group, event).toBeUndefined();
      expect(refsOf(r), event).toEqual(["session:j1@2026-12-11", "game:f1"]);
      expect(findEvent(joint(), { event }, { ...T, kinds: ["game"] }).group?.key, event).toBe("game:f1");
    }
    const { posts, reply } = replyAs(joint());
    await expect(reply([{ player: "Sam S.", event: "vs Rovers", status: "out", reason: "Away" }])).rejects.toThrow("That could be 2 things: Joint training with Rovers, Fri 11 Dec 5pm (ref session:j1@2026-12-11); Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1).");
    expect(posts).toEqual([]);
    const bbq = () => TEAM([R10], [once("bbq", "Lions Club Christmas BBQ", "event", "2026-12-18", "18:00")]);
    for (const event of ["vs Lions", "against Lions"]) {
      expect(refsOf(findEvent(bbq(), { event }, T)), event).toEqual(["session:bbq@2026-12-18", "game:f2"]);
    }
    // A carnival with no games yet, named after the club.
    const cup = () => TEAM([R14], [once("wc", "Wynnum Cup", "carnival", "2026-12-20", "08:00", "Wynnum Park")]);
    for (const [event, clock] of [["vs Wynnum", T], ["against Wynnum", T], ["against Wynnum", at("2026-12-20", "07:30")]]) {
      const r = findEvent(cup(), { event }, clock);
      expect(r.group, event).toBeUndefined();
      expect(refsOf(r), event).toEqual(["session:wc@2026-12-20", "game:fw"]);
    }
  });
  it("a day said is the game against them that day, beside an event named after them", () => {
    // These once asked "Sat 12 Dec has 2 things on", the Rovers family BBQ too.
    const doc = () => TEAM([R9], [once("so", "Rovers family BBQ", "event", "2026-12-12", "11:00")]);
    for (const event of ["Saturday vs Rovers", "vs Rovers on Saturday"]) expect(findEvent(doc(), { event }, T).group?.key, event).toBe("game:f1");
    // At 10:45 on the day, with the game played and the BBQ at 11, it asks
    // (it once took the BBQ).
    expect(refsOf(findEvent(doc(), { event: "vs Rovers" }, at("2026-12-12", "10:45")))).toEqual(["session:so@2026-12-12", "game:f1"]);
  });
  it("a title that says who after \"vs\" is still against them", () => {
    const doc = TEAM([R9], [once("ev", "Parents vs Kids", "event", "2026-12-18", "17:00"), once("e2", "Mums v Dads", "event", "2026-12-11", "18:00"), once("e3", "Friendly vs Wynnum", "event", "2026-12-15", "17:00")]);
    for (const [event, key] of [["vs Kids", "session:ev@2026-12-18"], ["vs Dads", "session:e2@2026-12-11"], ["vs Wynnum", "session:e3@2026-12-15"]]) {
      expect(findEvent(doc, { event }, T).group?.key, event).toBe(key);
    }
  });
});

describe("a carnival named after a club, whose game is against another", () => {
  const T = at("2026-12-10");
  // The Wynnum Cup on Sun 20 Dec, its one game against Bayside; Round 14
  // against Wynnum on Sat 30 Jan.
  const doc = () => TEAM([
    { id: "w1", dateISO: "2026-12-20", time: "09:00", opponent: "Bayside", carnivalId: "wc" },
    { id: "fw", round: 14, dateISO: "2027-01-30", time: "08:00", opponent: "Wynnum", venue: "Wynnum Park" }
  ], [{ id: "wc", title: "Wynnum Cup", kind: "carnival", recur: "once", dateISO: "2026-12-20", time: "08:00", endTime: "13:00", location: "Wynnum Park" }]);
  it("asks, for a reply or a duty, and never takes the carnival's game", async () => {
    // Each once took the Wynnum Cup, and a duty its game against Bayside.
    for (const event of ["vs Wynnum", "against Wynnum", "the game vs Wynnum", "playing Wynnum"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(refsOf(r), event).toEqual(["session:wc@2026-12-20", "game:fw"]);
      }
    }
    const { posts, reply } = replyAs(doc());
    await expect(reply([{ player: "Sam S.", event: "vs Wynnum", status: "out", reason: "Away" }])).rejects.toThrow("Round 14 vs Wynnum, Sat 30 Jan 2027 8am (ref game:fw)");
    expect(posts).toEqual([]);
    // Named by its own name, it's the carnival.
    expect(findEvent(doc(), { event: "the Wynnum Cup" }, T).group.key).toBe("session:wc@2026-12-20");
  });
});

describe("a club's game put off with no date yet, from an earlier round than their next dated one", () => {
  const T = at("2026-12-10");
  // Round 12 against Rovers waits for a new date; Round 20 against them is in March.
  const doc = (round = 12, comp = "") => TEAM([
    { id: "r12", round, dateISO: "", time: "", opponent: "Rovers", ...(comp ? { comp, compName: "Winterfest" } : {}) },
    { id: "r13", round: 13, dateISO: "2026-12-12", time: "08:30", opponent: "Lions" },
    { id: "r20", round: 20, dateISO: "2027-03-06", time: "08:30", opponent: "Rovers" }
  ]);
  it("asks which, rather than take the game in March", async () => {
    // Each once took Round 20 with no question.
    for (const event of ["vs Rovers", "against Rovers", "the game vs Rovers", "next game vs Rovers"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toBe("That could be 2 things: Round 20 vs Rovers, Sat 6 Mar 2027 8:30am (ref game:r20); Round 12 vs Rovers, date to be confirmed (ref game:r12). Which one?");
      }
    }
    const { posts, reply } = replyAs(doc());
    await expect(reply([{ player: "Sam S.", event: "vs Rovers", status: "out", reason: "Away" }])).rejects.toThrow("That could be 2 things");
    expect(posts).toEqual([]);
    // Another draw's round says nothing about which comes first.
    expect(refsOf(findEvent(doc(22, "wf"), { event: "vs Rovers" }, T))).toEqual(["game:r20", "game:r12"]);
  });
  it("a later round of the same draw with no date yet is left out", () => {
    expect(findEvent(doc(22), { event: "vs Rovers" }, T).group.key).toBe("game:r20");
    // Its round or the date said, it's that game.
    expect(findEvent(doc(), { event: "Round 12 vs Rovers" }, T).group.key).toBe("game:r12");
    expect(findEvent(doc(), { event: "vs Rovers", date: "2027-03-06" }, T).group.key).toBe("game:r20");
  });
});

describe("a short weekday form before a word that starts one of the event's names", () => {
  const T = at("2026-12-10");
  // Round 9 against Rovers on Sat 12 Dec at Perry Park; the Summer Cup on
  // Sun 13 Dec; the Junior Cup game against Redlands on Wed 16 Dec; McKay
  // against Lions on Sat 19 Dec; Sunnybank at 2pm on Sun 13 Dec too.
  const doc = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 9" },
    { id: "k1", dateISO: "2026-12-13", time: "09:00", opponent: "Ipswich", carnivalId: "c1" },
    { id: "k2", dateISO: "2026-12-13", time: "10:30", opponent: "Logan", carnivalId: "c1" },
    { id: "fc", dateISO: "2026-12-16", time: "18:00", opponent: "Redlands", venue: "Perry Park", comp: "jc", compName: "Junior Cup" },
    { id: "f2", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1" },
    { id: "sb", dateISO: "2026-12-13", time: "14:00", opponent: "Sunnybank", venue: "Perry Park" }
  ], [{ id: "c1", title: "Summer Cup", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "13:00", location: "Perry Park" }]);
  it("is that event, as the weekday names its day", async () => {
    // Each once asked "There's no game matching \"sat rovers\"", offering the one game meant.
    for (const [event, date, key] of [
      ["Sat Rovers game"], ["the Sat Rovers game"], ["Sat Rovers"], ["Sat Rovers game", "2026-12-12"], ["Sat Rovers game", "Saturday"], ["Sat Rovers game 8:30"], ["Sat Perry Park game"],
      ["the Wed cup game", undefined, "game:fc"], ["Wed Junior Cup game", undefined, "game:fc"], ["Wed Redlands", undefined, "game:fc"],
      ["Sun Summer Cup", undefined, "session:c1@2026-12-13"], ["Sun Ipswich game", undefined, "session:c1@2026-12-13"],
      ["Sat McKay game", "2026-12-19", "game:f2"], ["Sun Sunnybank game", undefined, "game:sb"]
    ]) {
      for (const kinds of [null, ["game"]]) expect(findEvent(doc(), { event, date }, { ...T, kinds }).group?.key, `${event} ${date}`).toBe(key || "game:f1");
    }
    expect(findEvent(doc(), { event: "Sun Ipswich game" }, { ...T, kinds: ["game"] }).game.id).toBe("k1");
    expect(findEvent(doc(), { event: "Sat Lions" }, at("2026-12-13", "19:30")).group.key).toBe("game:f2");
    const sent = replyAs(doc());
    await readBackThenSave(sent, { player: "Sam S.", event: "Sat Rovers game", status: "out", reason: "Away" }, "game:f1");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}`)).toEqual(["game:f1"]);
  });
  it("still asks when the rest is inside another club's or ground's name", () => {
    // Fortitude Valley that Sunday, or a game at Fortitude Valley Oval.
    const valley = (opponent, venue) => TEAM([{ id: "fv", dateISO: "2026-12-13", time: "14:00", opponent, venue }]);
    for (const d of [valley("Fortitude Valley", "Perry Park"), valley("Wynnum", "Fortitude Valley Oval")]) {
      for (const event of ["vs Sun Valley", "the Sun Valley game", "Sun Valley"]) {
        const r = findEvent(d, { event }, T);
        expect(r.group, event).toBeUndefined();
        expect(refsOf(r), event).toEqual(["game:fv"]);
      }
    }
    // And inside another event's title: the Gold Coast Cup for "the Sun Coast Cup".
    const gold = TEAM([], [{ id: "gc", title: "Gold Coast Cup", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", location: "Perry Park" }]);
    expect(findEvent(gold, { event: "the Sun Coast Cup" }, T).error).toBe("There's no event matching \"sun coast\" on the team's schedule. Do you mean Gold Coast Cup, Sun 13 Dec 8am (ref session:gc@2026-12-13)?");
    expect(findEvent(gold, { event: "the Sun cup" }, T).group.key).toBe("session:gc@2026-12-13");
  });
});

describe("a weekday's short form that finds a name on another weekday", () => {
  const T = at("2026-12-10");
  // Nothing on Sun 13 Dec. Sun Coast on Sat 19 Dec at Perry Park; Sun
  // Valley away on Sat 23 Jan.
  const doc = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers" },
    { id: "sc", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Sun Coast", venue: "Perry Park" },
    { id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Sun Valley", venue: "Sun Valley Oval", homeAway: "A" }
  ]);
  it("asks, rather than take a Saturday game weeks away", async () => {
    // Each once took Sun Coast's or Sun Valley's Saturday game with no question.
    for (const [event, ref] of [["Sun away game", "game:f6"], ["the Sun away game", "game:f6"], ["Sun away", "game:f6"], ["the Sun game", "game:sc"], ["Sun game", "game:sc"], ["Sun Perry Park", "game:sc"], ["Sun Co", "game:sc"]]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toMatch(/^There's no (?:game|event)(?: matching "[a-z ]+")? on Sun 13 Dec on the team's schedule\. Do you mean .+ \(ref game:\w+\)\?$/);
        expect(refsOf(r), event).toEqual([ref]);
        // Only like the words: another team's Sunday game is the one meant.
        expect(r.elsewhere, event).toBe(true);
      }
    }
    expect(findEvent(doc(), { event: "Sun away game" }, T).error).toBe("There's no game matching \"away\" on Sun 13 Dec on the team's schedule. Do you mean Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6)?");
    const { posts, reply } = replyAs(doc());
    await expect(reply([{ player: "Sam S.", event: "Sun away game", status: "out" }])).rejects.toThrow("Do you mean Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6)?");
    expect(posts).toEqual([]);
  });
  it("on New Year's Day, with nothing on Sun 3 Jan, still asks", async () => {
    const ny = at("2027-01-01", "09:00");
    for (const event of ["Sun game", "the Sun game", "the Sun carnival game"]) {
      const r = findEvent(doc(), { event }, ny);
      expect(r.group, event).toBeUndefined();
      expect(refsOf(r), event).toEqual(["game:f6"]);
    }
    const { posts, reply } = replyAs(doc(), { todayISO: "2027-01-01", nowHHMM: "09:00" });
    await expect(reply([{ player: "Sam S.", event: "Sun game", status: "out" }])).rejects.toThrow("There's no game on Sun 3 Jan on the team's schedule.");
    expect(posts).toEqual([]);
  });
  it("is the name said whole with the short form", async () => {
    for (const [event, key] of [["the Sun Valley game", "game:f6"], ["Sun Valley away game", "game:f6"], ["Sun Valley's game", "game:f6"], ["the Sun Coast game", "game:sc"], ["Sun Coast", "game:sc"]]) {
      for (const kinds of [null, ["game"]]) expect(findEvent(doc(), { event }, { ...T, kinds }).group?.key, event).toBe(key);
    }
    const sent = replyAs(doc());
    await readBackThenSave(sent, { player: "Sam S.", event: "the Sun Valley game", status: "out" }, "game:f6");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}`)).toEqual(["game:f6"]);
  });
  it("never reads \"Sun\" as the start of Sunnybank", () => {
    const bank = TEAM([{ id: "sb", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Sunnybank" }]);
    for (const event of ["the Sun game", "Sun game", "Sun"]) {
      const r = findEvent(bank, { event }, T);
      expect(r.group, event).toBeUndefined();
      expect(refsOf(r), event).toEqual([]);
    }
    expect(findEvent(bank, { event: "the Sunnybank game" }, T).group.key).toBe("game:sb");
  });
});

describe("a weekday's short form before the first word of a name not said whole", () => {
  const T = at("2026-12-10");
  // No Sun Valley anywhere. On Sun 13 Dec: a game against Valley Rangers, a
  // game at Valley Park, or the Valley Gala Day carnival.
  const R9 = { id: "g1", round: 9, dateISO: "2026-12-12", time: "10:00", opponent: "Hawks" };
  const rangers = () => TEAM([R9, { id: "vr", dateISO: "2026-12-13", time: "14:00", opponent: "Valley Rangers" }]);
  const park = () => TEAM([R9, { id: "vp", round: 11, dateISO: "2026-12-13", time: "09:00", opponent: "Bulls", venue: "Valley Park" }]);
  const gala = () => TEAM([R9, { id: "vg1", dateISO: "2026-12-13", time: "09:00", opponent: "Bulls", carnivalId: "vg" }],
    [{ id: "vg", title: "Valley Gala Day", kind: "carnival", recur: "once", dateISO: "2026-12-13", time: "08:00", endTime: "13:00", location: "Perry Park" }]);
  it("asks, rather than take that Sunday's", () => {
    // Each once took that Sunday's event with no question.
    for (const [mk, ref] of [[rangers, "game:vr"], [park, "game:vp"], [gala, "session:vg@2026-12-13"]]) {
      for (const event of ["the Sun Valley game", "Sun Valley"]) {
        const r = findEvent(mk(), { event }, T);
        expect(r.group, `${ref} ${event}`).toBeUndefined();
        expect(r.error, `${ref} ${event}`).toMatch(/^There's no (?:game|event) matching "sun valley" on the team's schedule\. Do you mean .+\?$/);
        expect(refsOf(r), `${ref} ${event}`).toEqual([ref]);
        expect(r.elsewhere).toBe(true);
      }
    }
  });
  it("said whole, it's that day's, and a pick read only that way says so", () => {
    expect(findEvent(rangers(), { event: "the Sun Valley Rangers game" }, T).group.key).toBe("game:vr");
    expect(findEvent(park(), { event: "Sun Valley Park" }, T).group.key).toBe("game:vp");
    // Against a club called Valley that Sunday, "the Sun Valley game" is
    // that game, read as "Sunday's Valley game": the pick carries the
    // question it would be, for a family on two teams (findOnTeams).
    const valley = TEAM([R9, { id: "gv", round: 11, dateISO: "2026-12-13", time: "09:00", opponent: "Valley" }]);
    const r = findEvent(valley, { event: "the Sun Valley game" }, T);
    expect(r.group.key).toBe("game:gv");
    expect(r.shortDay.pair).toBe("sun valley");
    expect(r.shortDay.ask.error).toBe("There's no game matching \"sun valley\" on the team's schedule. Do you mean Round 11 vs Valley, Sun 13 Dec 9am (ref game:gv)?");
    expect(r.shortDay.ask.choices.map((c) => c.ref)).toEqual(["game:gv"]);
    // A day said in full is no such pick.
    expect(findEvent(valley, { event: "Sunday's Valley game" }, T).shortDay).toBeUndefined();
    expect(findEvent(valley, { event: "Sunday's Valley game" }, T).group.key).toBe("game:gv");
  });
  it("a club's name said without its generic last word still asks, offering that day's game", async () => {
    // A trade-off kept knowingly: "the Sun Coast game" may be a club called
    // Sun Coast, not Coast United that Sunday, so "Sat Lions game" for Lions
    // FC asks too, with that one game to send back.
    const R10 = (opponent, dateISO = "2026-12-19") => TEAM([R9, { id: "f2", round: 10, dateISO, time: "08:30", opponent }]);
    const asks = (doc, event, clock, ref) => {
      const r = findEvent(doc, { event }, clock);
      expect(r.group, event).toBeUndefined();
      expect(refsOf(r), event).toEqual([ref]);
    };
    for (const event of ["Sat Lions game", "the Sat Lions game"]) asks(R10("Lions FC"), event, at("2026-12-14", "18:00"), "game:f2");
    for (const event of ["the Sun Coast game", "Sun Coast"]) asks(R10("Coast United", "2026-12-13"), event, T, "game:f2");
    const { posts, reply } = replyAs(R10("Lions FC"), { todayISO: "2026-12-14", nowHHMM: "18:00" });
    await expect(reply([{ player: "Sam S.", event: "Sat Lions game", status: "out", reason: "Away" }])).rejects.toThrow("Do you mean Round 10 vs Lions FC, Sat 19 Dec 8:30am (ref game:f2)?");
    expect(posts).toEqual([]);
    // Said whole, it's that game.
    expect(findEvent(R10("Lions FC"), { event: "Sat Lions FC game" }, at("2026-12-14", "18:00")).group.key).toBe("game:f2");
    expect(findEvent(R10("Coast United", "2026-12-13"), { event: "Sun Coast United" }, T).group.key).toBe("game:f2");
  });
});

describe("an event whose own title says \"vs\", said the other way round", () => {
  const T = at("2026-12-10");
  const once = (id, title, kind, dateISO, time) => ({ id, title, kind, recur: "once", dateISO, time, location: "Perry Park" });
  const doc = () => TEAM([{ id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" }], [
    once("ev", "Parents vs Kids", "event", "2026-12-18", "17:00"), once("md", "Mums v Dads", "event", "2026-12-22", "17:00"),
    once("j1", "Joint training with Rovers", "training", "2026-12-11", "17:00")
  ]);
  it("is that event", async () => {
    // Each once asked "There's no game against Parents".
    for (const [event, key] of [["kids vs parents", "session:ev@2026-12-18"], ["Kids v Parents", "session:ev@2026-12-18"], ["vs Parents", "session:ev@2026-12-18"], ["against Parents", "session:ev@2026-12-18"],
      ["Dads v Mums", "session:md@2026-12-22"], ["dads vs mums", "session:md@2026-12-22"], ["vs Mums", "session:md@2026-12-22"], ["vs Kids", "session:ev@2026-12-18"]]) {
      expect(findEvent(doc(), { event }, T).group?.key, event).toBe(key);
    }
    const sent = replyAs(doc());
    await readBackThenSave(sent, { player: "Sam S.", event: "kids vs parents", status: "out" }, "session:ev@2026-12-18");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:ev@2026-12-18"]);
  });
  it("a title with no \"vs\" that only holds a club's name still asks", () => {
    expect(refsOf(findEvent(doc(), { event: "vs Rovers" }, T))).toEqual(["session:j1@2026-12-11", "game:f1"]);
  });
  it("a title naming a club the team plays asks, and only the words beside its \"vs\" count", async () => {
    // Round 9 against Rovers (Sat 12 Dec), Round 10 against Lions (Sat 19
    // Dec), Round 11 against Bulls and Hawks (Sat 9 Jan), each beside a
    // session whose title has a vs-word and names that club. Each once took
    // the session with no question, as the whole title counted.
    const games = [
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" },
      { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley" },
      { id: "f4", round: 11, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls" },
      { id: "f5", round: 11, side: "McKain", dateISO: "2027-01-09", time: "09:30", opponent: "Hawks" }
    ];
    const once = (id, title, kind, dateISO, location = "Perry Park") => ({ id, title, kind, recur: "once", dateISO, time: "17:00", location });
    for (const [s, event, refs] of [
      [once("gd", "Grading day v Hawks and Bulls", "event", "2027-01-05"), "vs Bulls", ["session:gd@2027-01-05", "game:f4"]],
      [once("rl", "Rovers v Lions viewing night", "event", "2026-12-11", "Clubhouse"), "vs Rovers", ["session:rl@2026-12-11", "game:f1"]],
      [once("rl", "Rovers v Lions viewing night", "event", "2026-12-11", "Clubhouse"), "against Rovers", ["session:rl@2026-12-11", "game:f1"]],
      [once("rl", "Rovers v Lions viewing night", "event", "2026-12-11", "Clubhouse"), "vs Lions", ["session:rl@2026-12-11", "game:f2"]],
      [once("gd", "Grading day v Hawks and Bulls", "event", "2027-01-05"), "vs Hawks", ["session:gd@2027-01-05", "game:f5"]],
      [once("xb", "Christmas break-up: kids v parents at Lions Park", "event", "2026-12-17", "Lions Park"), "vs Lions", ["session:xb@2026-12-17", "game:f2"]],
      [once("jh", "Joint training with Hawks, playing small-sided games", "training", "2026-12-15"), "vs Hawks", ["session:jh@2026-12-15", "game:f5"]]
    ]) {
      const r = findEvent(TEAM(games, [s]), { event }, T);
      expect(r.group, `${s.title}: ${event}`).toBeUndefined();
      expect(refsOf(r), `${s.title}: ${event}`).toEqual(refs);
    }
    const xb = TEAM(games, [once("xb", "Christmas break-up: kids v parents at Lions Park", "event", "2026-12-17", "Lions Park")]);
    const { posts, reply } = replyAs(xb);
    await expect(reply([{ player: "Sam S.", event: "vs Lions", status: "out", reason: "Away" }])).rejects.toThrow("(ref session:xb@2026-12-17)");
    expect(posts).toEqual([]);
    // With no game against them, the words beside the "vs" still name it,
    // either way round; never those after "and" or "at".
    expect(findEvent(xb, { event: "parents vs kids" }, T).group?.key).toBe("session:xb@2026-12-17");
    const gd = TEAM(games.slice(0, 2), [once("gd", "Grading day v Hawks and Bulls", "event", "2027-01-05")]);
    expect(findEvent(gd, { event: "vs Hawks" }, T).group?.key).toBe("session:gd@2027-01-05");
    expect(findEvent(gd, { event: "vs Bulls" }, T).error).toBe("There's no game against Bulls on the team's schedule. Do you mean Grading day v Hawks and Bulls, Tue 5 Jan 2027 5pm (ref session:gd@2027-01-05)?");
    // Words the team's game against them doesn't fit name the session.
    const friendly = TEAM(games, [once("fr", "Friendly vs Lions", "event", "2026-12-15")]);
    expect(refsOf(findEvent(friendly, { event: "vs Lions" }, T))).toEqual(["session:fr@2026-12-15", "game:f2"]);
    expect(findEvent(friendly, { event: "the friendly vs Lions" }, T).group?.key).toBe("session:fr@2026-12-15");
    expect(findEvent(friendly, { event: "the Lions game" }, T).group?.key).toBe("game:f2");
  });
  it("a club's name before a dash in its title isn't who it's against", async () => {
    // With no Lions game on the schedule, "vs Lions" once took the "Lions
    // Club Christmas BBQ – kids v parents" and wrote the reply there: the
    // words before its "v" ran back over the dash to "Lions Club".
    const games = [{ id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" }];
    for (const title of ["Lions Club Christmas BBQ – kids v parents", "Lions Club Christmas BBQ - kids v parents", "Lions Club BBQ kids v parents"]) {
      const bbq = TEAM(games, [once("lb", title, "event", "2026-12-16", "17:00")]);
      for (const event of ["vs Lions", "against Lions", "vs Lions Wednesday", "vs Club", ...(title.includes("Christmas") ? ["vs Christmas"] : [])]) {
        const r = findEvent(bbq, { event }, T);
        expect(r.group, `${title}: ${event}`).toBeUndefined();
        expect(refsOf(r), `${title}: ${event}`).toEqual(["session:lb@2026-12-16"]);
      }
      // The words beside its "v" still name it.
      for (const event of ["kids v parents", "vs parents", "vs kids"]) expect(findEvent(bbq, { event }, T).group?.key, `${title}: ${event}`).toBe("session:lb@2026-12-16");
      const { posts, reply } = replyAs(bbq);
      await expect(reply([{ player: "Sam S.", event: "vs Lions", status: "out", reason: "Away" }])).rejects.toThrow(`There's no game against Lions on the team's schedule. Do you mean ${title}, Wed 16 Dec 5pm (ref session:lb@2026-12-16)?`);
      expect(posts).toEqual([]);
    }
  });
  it("a game against them already played doesn't keep their friendly from being taken", async () => {
    // Round 8 against Wolves was played on Sat 5 Dec; the "Charity match vs
    // Wolves" is on Sun 20 Dec. "vs Wolves" once asked between the two, and
    // for a Sunday with nothing on offered only the game played, which a
    // reply can't change.
    const doc = TEAM([
      { id: "f0", round: 8, dateISO: "2026-12-05", time: "08:30", opponent: "Wolves", venue: "Perry Park", status: "played" },
      { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" }
    ], [once("cw", "Charity match vs Wolves", "event", "2026-12-20", "14:00")]);
    const evening = at("2026-12-10", "19:30");
    for (const [event, date] of [["vs Wolves"], ["against Wolves"], ["vs Wolves on Sunday the 20th"], ["vs Wolves", "2026-12-20"]]) {
      expect(findEvent(doc, { event, date }, evening).group?.key, `${event} ${date || ""}`).toBe("session:cw@2026-12-20");
    }
    const sunday = findEvent(doc, { event: "against Wolves next Sunday" }, evening);
    expect(sunday.error).toBe("There's no game against Wolves on Sun 13 Dec on the team's schedule. Do you mean Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20)?");
    // Their last game is still the one played.
    expect(findEvent(doc, { event: "the last game vs Wolves" }, evening).group?.key).toBe("game:f0");
    const sent = replyAs(doc, evening);
    await readBackThenSave(sent, { player: "Sam S.", event: "vs Wolves", status: "in" }, "session:cw@2026-12-20");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:cw@2026-12-20"]);
    // With their game still to come, it's asked, as before.
    const ahead = TEAM([{ id: "f0", round: 8, dateISO: "2027-01-09", time: "08:30", opponent: "Wolves" }], [once("cw", "Charity match vs Wolves", "event", "2026-12-20", "14:00")]);
    expect(refsOf(findEvent(ahead, { event: "vs Wolves" }, evening))).toEqual(["session:cw@2026-12-20", "game:f0"]);
  });
  it("a session against them is offered beside their game, whatever the next pick", async () => {
    // The weekly Thursday training at Oxley Common, Round 12 against Oxley
    // with no date yet, and the "Oxley v U8 White practice match" on Mon 14
    // Dec. "vs Oxley" once asked between the training and Round 12, and
    // never named the practice match.
    const doc = TEAM([{ id: "u1", round: 12, dateISO: "", time: "", opponent: "Oxley" }], [
      { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31" },
      { ...once("ox", "Oxley v U8 White practice match", "training", "2026-12-14", "17:00"), location: "Oxley Common" }
    ]);
    for (const event of ["vs Oxley", "against Oxley"]) {
      const r = findEvent(doc, { event }, T);
      expect(r.group, event).toBeUndefined();
      expect(refsOf(r), event).toEqual(["session:s1@2026-12-10", "session:ox@2026-12-14", "game:u1"]);
    }
    const { posts, reply } = replyAs(doc);
    await expect(reply([{ player: "Sam S.", event: "vs Oxley", status: "out", reason: "Away" }])).rejects.toThrow("Oxley v U8 White practice match, Mon 14 Dec 5pm (ref session:ox@2026-12-14)");
    expect(posts).toEqual([]);
  });
});

describe("a weekday and a club, with no vs-word, when the club plays a later such weekday", () => {
  // Round 10 against Tigers is on Sun 20 Dec; nothing is on Sun 13 Dec.
  const doc = () => TEAM([
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" },
    { id: "f3", round: 10, dateISO: "2026-12-20", time: "09:30", opponent: "Tigers", venue: "Oxley – Field 2" }
  ]);
  it("offers that game, never takes it, at any hour", async () => {
    // Each once said only that there was no game matching "tigers".
    for (const clock of [at("2026-12-10", "10:00"), at("2026-12-13", "07:00"), at("2026-12-13", "23:30")]) {
      for (const event of ["Sun Tigers game", "Sunday's Tigers game", "the Tigers game on Sunday"]) {
        const r = findEvent(doc(), { event }, { ...clock, kinds: ["game"] });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toBe("There's no game matching \"tigers\" on Sun 13 Dec on the team's schedule. Do you mean Round 10 vs Tigers, Sun 20 Dec 9:30am (ref game:f3)?");
        expect(refsOf(r)).toEqual(["game:f3"]);
        expect(r.elsewhere).toBe(true);
      }
    }
    const { posts, reply } = replyAs(doc());
    await expect(reply([{ player: "Sam S.", event: "the Tigers game on Sunday", status: "out" }])).rejects.toThrow("Do you mean Round 10 vs Tigers, Sun 20 Dec 9:30am (ref game:f3)?");
    expect(posts).toEqual([]);
    // Words that fit nothing later, or said with a time, still just say so.
    expect(findEvent(doc(), { event: "the Hawks game on Sunday" }, at("2026-12-10")).choices).toEqual([]);
    expect(findEvent(doc(), { event: "the 8:30 Tigers game on Sunday" }, at("2026-12-10")).choices).toEqual([]);
  });
  it("names the next game at a ground of that name too, when the club plays later", () => {
    // Round 10 at Oxley – Field 2 on Sun 20 Dec, and Oxley United on Sun 3 Jan.
    const both = TEAM([...doc().fixtures, { id: "ou", round: 11, dateISO: "2027-01-03", time: "09:00", opponent: "Oxley United", venue: "Perry Park" }]);
    const r = findEvent(both, { event: "the Oxley game on Sunday" }, at("2026-12-10"));
    expect(r.group).toBeUndefined();
    expect(refsOf(r)).toEqual(["game:f3", "game:ou"]);
  });
});

describe("a club's game called off with no date, beside their next dated game", () => {
  const T = at("2026-12-10");
  const doc = (status) => TEAM([
    { id: "r12", round: 12, dateISO: "", time: "", opponent: "Rovers", status },
    { id: "r13", round: 13, dateISO: "2026-12-12", time: "08:30", opponent: "Lions" },
    { id: "r14", round: 14, dateISO: "2026-12-19", time: "08:30", opponent: "Rovers" }
  ]);
  it("is the dated game: a game called off isn't waiting for a date", async () => {
    // Each once asked between Round 14 and the cancelled Round 12.
    for (const event of ["vs Rovers", "against Rovers", "the game vs Rovers"]) {
      for (const kinds of [null, ["game"]]) {
        expect(findEvent(doc("cancelled"), { event }, { ...T, kinds }).group?.key, event).toBe("game:r14");
        // Put off and waiting for a new date, it's still asked about.
        expect(refsOf(findEvent(doc("upcoming"), { event }, { ...T, kinds })), event).toEqual(["game:r14", "game:r12"]);
      }
    }
    const sent = replyAs(doc("cancelled"));
    await readBackThenSave(sent, { player: "Sam S.", event: "vs Rovers", status: "out" }, "game:r14");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}`)).toEqual(["game:r14"]);
  });
});

describe("a carnival named after a club, said without \"vs\"", () => {
  const T = at("2026-12-10");
  // The Wynnum Cup on Sun 20 Dec, its one game against Bayside; Round 14
  // against Wynnum on Sat 30 Jan.
  const doc = () => TEAM([
    { id: "w1", dateISO: "2026-12-20", time: "09:00", opponent: "Bayside", carnivalId: "wc" },
    { id: "fw", round: 14, dateISO: "2027-01-30", time: "08:00", opponent: "Wynnum", venue: "Wynnum Park" }
  ], [{ id: "wc", title: "Wynnum Cup", kind: "carnival", recur: "once", dateISO: "2026-12-20", time: "08:00", endTime: "13:00", location: "Wynnum Park" }]);
  it("asks between the carnival and the game against them, as \"vs Wynnum\" does", async () => {
    // Each once took the Wynnum Cup, and a duty its game against Bayside.
    for (const event of ["the Wynnum game", "Wynnum game", "Wynnum"]) {
      for (const kinds of [null, ["game"]]) {
        const r = findEvent(doc(), { event }, { ...T, kinds });
        expect(r.group, event).toBeUndefined();
        expect(r.error, event).toBe("That could be 2 things: Wynnum Cup, Sun 20 Dec 8am (ref session:wc@2026-12-20); Round 14 vs Wynnum, Sat 30 Jan 2027 8am (ref game:fw). Which one?");
      }
    }
    const { posts, reply } = replyAs(doc());
    await expect(reply([{ player: "Sam S.", event: "the Wynnum game", status: "out" }])).rejects.toThrow("Round 14 vs Wynnum, Sat 30 Jan 2027 8am (ref game:fw)");
    expect(posts).toEqual([]);
  });
  it("named whole, or on its day, it's the carnival", () => {
    expect(findEvent(doc(), { event: "the Wynnum Cup" }, T).group.key).toBe("session:wc@2026-12-20");
    expect(findEvent(doc(), { event: "Wynnum", date: "2026-12-20" }, T).group.key).toBe("session:wc@2026-12-20");
  });
});

describe("round 6: two kinds said together, a club's game earlier today or days ago, and parts of the day", () => {
  const once = (id, title, kind, dateISO, time, location = "Perry Park") => ({ id, title, kind, recur: "once", dateISO, time, location });
  const f1 = { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park" };
  const f2 = { id: "f2", round: 10, dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1" };

  it("\"the practice match\" is the session that says so, never the next game", async () => {
    // "match" made it a game and "practice" was dropped as a kind word, so
    // it read as "the next game" and wrote Round 9.
    const doc = TEAM([f1], [once("ox", "Oxley v U8 White practice match", "training", "2026-12-14", "17:00", "Oxley Common")]);
    for (const event of ["the practice match", "practice match"]) expect(findEvent(doc, { event }, at("2026-12-10")).group?.key, event).toBe("session:ox@2026-12-14");
    // With nothing that says so, it's said, never the next game.
    for (const event of ["the practice match", "the training game"]) {
      const r = findEvent(TEAM([f1]), { event }, at("2026-12-10"));
      expect(r.group, event).toBeUndefined();
      expect(r.error, event).toMatch(/^There's no event matching "(practice match|training game)" on the team's schedule\.$/);
    }
    const sent = replyAs(doc);
    await readBackThenSave(sent, { player: "Sam S.", event: "the practice match", status: "out" }, "session:ox@2026-12-14");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:ox@2026-12-14"]);
  });

  it("a club's game earlier today still counts as theirs once it's over", () => {
    // Sat 12 Dec: Round 9 against Rovers kicked off at 8:30. From two hours
    // on, "vs Rovers" once took the viewing night with no question.
    const doc = TEAM([f1, f2], [once("vn", "Rovers v Lions viewing night", "event", "2026-12-18", "19:00", "Clubhouse")]);
    for (const now of ["09:00", "11:00", "12:00", "18:00"]) {
      const r = findEvent(doc, { event: "vs Rovers" }, at("2026-12-12", now));
      expect(r.group, now).toBeUndefined();
      expect(refsOf(r).sort(), now).toEqual(["game:f1", "session:vn@2026-12-18"]);
    }
    const wolves = TEAM([{ id: "f0", round: 8, dateISO: "2026-12-05", time: "08:30", opponent: "Wolves" }, f1], [once("cw", "Charity match vs Wolves", "event", "2026-12-20", "14:00")]);
    expect(refsOf(findEvent(wolves, { event: "vs Wolves" }, at("2026-12-05", "10:45")))).toEqual(["session:cw@2026-12-20", "game:f0"]);
  });

  it("a session between that club and another the team plays isn't theirs once their game is past", () => {
    // Sun 13 Dec, the day after Round 9 against Rovers. "Rovers v Lions
    // viewing night" once took "vs Rovers" with no question, though the team
    // plays neither side there.
    const doc = TEAM([f1, f2], [once("vn", "Rovers v Lions viewing night", "event", "2026-12-18", "19:00", "Clubhouse")]);
    for (const now of ["09:00", "11:00", "23:30"]) {
      for (const event of ["vs Rovers", "against Rovers"]) expect(refsOf(findEvent(doc, { event }, at("2026-12-13", now))), `${now} ${event}`).toEqual(["session:vn@2026-12-18", "game:f1"]);
    }
    // "vs Rovers Saturday" offers their game too, not only the viewing night.
    expect(refsOf(findEvent(doc, { event: "vs Rovers Saturday" }, at("2026-12-13", "11:00")))).toEqual(["session:vn@2026-12-18", "game:f1"]);
    // Round 8 against Wolves was played; "Bulls v Wolves trial" is between
    // them and Bulls, whom the team plays in January.
    const trial = TEAM([
      { id: "f0", round: 8, dateISO: "2026-12-05", time: "08:30", opponent: "Wolves", status: "played", us: 1, them: 0 }, f1,
      { id: "f4", round: 11, dateISO: "2027-01-09", time: "08:30", opponent: "Bulls" }
    ], [once("bw", "Bulls v Wolves trial", "event", "2026-12-15", "17:00")]);
    expect(refsOf(findEvent(trial, { event: "vs Wolves" }, at("2026-12-10")))).toEqual(["session:bw@2026-12-15", "game:f0"]);
  });

  it("a later game that's cancelled isn't the one offered for a weekday", () => {
    const doc = TEAM([f1, { id: "xc", dateISO: "2026-12-26", time: "09:00", opponent: "Bulls", status: "cancelled" }, { id: "f4", round: 11, dateISO: "2027-01-09", time: "08:30", opponent: "Bulls" }]);
    const r = findEvent(doc, { event: "the Bulls game on Saturday" }, at("2026-12-10"));
    expect(r.error).toBe("There's no game matching \"bulls\" on Sat 12 Dec on the team's schedule. Do you mean Round 11 vs Bulls, Sat 9 Jan 2027 8:30am (ref game:f4)?");
    expect(refsOf(r)).toEqual(["game:f4"]);
  });

  it("an \"&\" in a title's names isn't one of the words beside its \"vs\"", async () => {
    // "Mums & Dads v Kids" once read as against "& Dads", so these asked.
    const doc = TEAM([f1], [once("md", "Mums & Dads v Kids", "event", "2026-12-22", "17:00")]);
    for (const event of ["kids vs mums", "vs Mums and Dads", "vs Mums & Dads", "Mums & Dads v Kids"]) expect(findEvent(doc, { event }, at("2026-12-10")).group?.key, event).toBe("session:md@2026-12-22");
    const sent = replyAs(doc);
    await readBackThenSave(sent, { player: "Sam S.", event: "kids vs mums", status: "in" }, "session:md@2026-12-22");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:md@2026-12-22"]);
  });

  it("a session whose title says \"match\" is named back by its printed name, or as \"the charity match\"", async () => {
    // Each once said there was no game matching, with no choice.
    const doc = TEAM([f1], [once("cw", "Charity match vs Wolves", "event", "2026-12-20", "14:00")]);
    for (const event of ["Charity match vs Wolves, Sun 20 Dec 2pm", "Charity match vs Wolves", "the charity match"]) {
      expect(findEvent(doc, { event }, at("2026-12-10", "19:30")).group?.key, event).toBe("session:cw@2026-12-20");
    }
    // A game is still a game: "match" alone is the next one.
    expect(findEvent(doc, { event: "the next match" }, at("2026-12-10")).group?.key).toBe("game:f1");
    const sent = replyAs(doc, at("2026-12-10", "19:30"));
    await readBackThenSave(sent, { player: "Sam S.", event: "Charity match vs Wolves, Sun 20 Dec 2pm", status: "out" }, "session:cw@2026-12-20");
    expect(sent.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:cw@2026-12-20"]);
  });

  it("a part of the day narrows by start time, and asks with the day's events when that leaves none or several", async () => {
    // Mon 14 Dec, 6pm. Sun 20 Dec: Round 10 against Tigers at 9:30am, the
    // charity match at 2pm. Each once said nothing matched "arvo".
    const T = at("2026-12-14", "18:00");
    const doc = (time = "09:30") => TEAM([f1, { id: "f3", round: 10, dateISO: "2026-12-20", time, opponent: "Tigers" }], [once("cw", "Charity match vs Wolves", "event", "2026-12-20", "14:00")]);
    for (const [event, key] of [["Sunday arvo", "session:cw@2026-12-20"], ["Sunday afternoon", "session:cw@2026-12-20"], ["Sunday arvo vs Wolves", "session:cw@2026-12-20"], ["Sunday morning", "game:f3"], ["the Sunday morning game", "game:f3"]]) {
      expect(findEvent(doc(), { event }, T).group?.key, event).toBe(key);
    }
    for (const event of ["Sunday evening", "Sunday night"]) {
      const r = findEvent(doc(), { event }, T);
      expect(r.error, event).toBe("Nothing on Sun 20 Dec starts in the evening. Sun 20 Dec has 2 things on: Round 10 vs Tigers, Sun 20 Dec 9:30am (ref game:f3); Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20). Which one?");
      expect(refsOf(r), event).toEqual(["game:f3", "session:cw@2026-12-20"]);
    }
    const two = findEvent(doc("14:30"), { event: "Sunday arvo" }, T);
    expect(two.error).toBe("Sun 20 Dec has 2 things on in the afternoon: Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20); Round 10 vs Tigers, Sun 20 Dec 2:30pm (ref game:f3). Which one?");
    // The one that fits is read back with its ref, which saves it.
    const h = replyAs(doc(), T);
    await readBackThenSave(h, { player: "Sam S.", event: "Sunday arvo", status: "in" }, "session:cw@2026-12-20");
    expect(h.posts.map((p) => `${p.kind}:${p.id}@${p.occ}`)).toEqual(["session:cw@2026-12-20"]);
  });
});

describe("round 3: a part of the day with a kind said", () => {
  it("says no event of that kind starts then, not that nothing does", () => {
    const r = findEvent(DOC(), { event: "game tonight" }, at("2026-12-10"));
    expect(r.error).toBe("No game on Thu 10 Dec starts in the evening. Thu 10 Dec has Training, Thu 10 Dec 5:30pm (ref session:t@2026-12-10). Is that the one you mean?");
  });
});

describe("round 3: refs as assistants spell them", () => {
  it("reads a ref in backticks, in capitals or with a space after the colon", () => {
    for (const text of ["`game:f1`", "Game:f1", "GAME:f1", "game: f1", "(ref game:f1)"]) expect(refIn(text), text).toMatchObject({ kind: "game", id: "f1" });
    expect(refIn("Session:s1@2026-12-10")).toMatchObject({ kind: "session", id: "s1", occ: "2026-12-10" });
    // A word after "game: " isn't an id.
    expect(refIn("game: Rovers")).toBeNull();
  });
  it("counts each ref once", () => {
    expect(refsIn("game:f1 and game:f2")).toEqual(["game:f1", "game:f2"]);
    expect(refsIn("game:f1 (ref Game:f1)")).toEqual(["game:f1"]);
  });
});

describe("refs-only: a read-back too long for one call", () => {
  // `n` one-off clinics from Fri 11 Dec, twenty days of them, then again an
  // hour later.
  const MANY = (n) => ({
    team: { name: "U9" }, players: [{ id: "p1", name: "Sam S.", surname: "Smith" }], fixtures: [],
    sessions: Array.from({ length: n }, (_, i) => ({ id: `e${i}`, title: `Clinic ${i + 1}`, kind: "event", recur: "once", dateISO: `2026-12-${String(11 + (i % 20)).padStart(2, "0")}`, time: `${String(8 + Math.floor(i / 20)).padStart(2, "0")}:00` }))
  });
  const span = { player: "Sam S.", what: "event", from: "today", to: "2026-12-31", status: "out" };

  it("lists every event, and says to send more than 20 replies in several calls", async () => {
    const h = replyAs(MANY(25));
    const said = await readBackOf(h, [span]);
    expect((said.match(/ with event "/g) || []).length).toBe(25);
    // Counted as changes, each call's share named (round 2's P11).
    expect(said).toContain("That's 25 changes (one for each player at each event), more than 20 in one call, so send the replies in 2 calls, in the order listed: the first 20, then the other 5.");
  });

  it("asks for a shorter span when there are too many to check with the person at once", async () => {
    const h = replyAs(MANY(45));
    await expect(h.reply([span])).rejects.toThrow("That's 45 events, too many to check with the person at once. Ask them for a shorter span, or which events they mean.");
    expect(h.posts).toEqual([]);
  });

  it("takes at most 20 replies in one call", () => {
    const { replies } = FAMILY_TOOLS.find((t) => t.name === "set_availability").input;
    const of = (n) => Array.from({ length: n }, (_, i) => ({ player: "Sam", event: `session:e${i}@2026-12-11`, status: "out" }));
    expect(replies.safeParse(of(20)).success).toBe(true);
    expect(replies.safeParse(of(21)).success).toBe(false);
  });
});
