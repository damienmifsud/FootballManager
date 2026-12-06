import { describe, it, expect } from "vitest";
import { brisbaneClock, findDay, findRange, fmtDay, speakTime, speakWindow, explicitRange } from "@/lib/mcp/when";
import { findEvent, pickGame, findPlayers, eventsBetween, groupEvents, notAskedWhy, replyTarget } from "@/lib/mcp/refs";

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
    expect(explicitRange("2026-12-05", "2026-12-01", today)).toBeNull();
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
    expect(findEvent(DOC(), { event: "game:zzz" }, at("2026-12-10")).error).toContain("isn't on the team's schedule");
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
  it("a family can't name someone else's child", () => {
    expect(findPlayers(players, "Mia", { own: ["p1"], onlyOwn: true }).error).toContain("only answer for your own child");
  });
});
