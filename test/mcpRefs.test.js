import { describe, it, expect } from "vitest";
import { brisbaneClock, findDay, findRange, fmtDay, speakTime, speakWindow, explicitRange } from "@/lib/mcp/when";
import { findEvent, pickGame, findPlayers, eventsBetween, groupEvents, groupName, groupRef, notAskedWhy, replyTarget, readTimes } from "@/lib/mcp/refs";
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
    const { posts, reply } = replyAs(doc);
    const text = await reply([{ player: "Sam S.", what: "game", from: "Sat 12 Dec", to: "Sat 12 Dec", status: "out", reason: "Away" }]);
    expect(text).toContain("McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am)");
    expect(posts).toEqual([{ kind: "game", id: "a", playerId: "p1", status: "out", reason: "Away", teamSlug: "u9" }]);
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
    expect(pickGame(UNDATED(), hawks, "", "2026-12-10").error).toBe("Round 11 (date to be confirmed) has 2 games: McKay vs Hawks and McKain vs Eagles. Which one? Say the side or the kick-off time.");
  });
  it("two different answers for its two games are a question, and nothing is sent", async () => {
    const { posts, reply } = replyAs(UNDATED());
    await expect(reply([{ player: "Sam S.", event: "vs Hawks", status: "out", reason: "Away" }, { player: "Sam S.", event: "vs Eagles", status: "in" }])).rejects.toThrow("can't be out for one and in for the other");
    expect(posts).toEqual([]);
    const ok = replyAs(UNDATED());
    expect(await ok.reply([{ player: "Sam S.", event: "vs Eagles", status: "in" }])).toContain("This covers both the McKay and McKain games.");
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
    for (const k of ["game:s9", "game:x10a", "game:x10b", "game:p11a", "game:y14a", "game:y14b", "game:t15", "game:w2", "session:carn@2026-12-13", "session:t@2026-12-10", "session:photo@2026-12-12", "game:u12", "game:u13a"]) expect(keys).toContain(k);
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
    const { posts, reply } = replyAs(SPLIT(), { todayISO: "2026-12-13", nowHHMM: "07:00" });
    const text = await reply([{ player: "Sam S.", what: "game", from: "Sat 12 Dec", to: "Sun 13 Dec", status: "out", reason: "Sick" }]);
    expect(text).toBe("Sam Smith: out (Sick) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too).");
    expect(posts).toEqual([{ kind: "game", id: "b", playerId: "p1", status: "out", reason: "Sick", teamSlug: "u9" }]);
    // Saturday's alone is still turned away, and said.
    const sat = replyAs(SPLIT(), { todayISO: "2026-12-13", nowHHMM: "07:00" });
    await expect(sat.reply([{ player: "Sam S.", what: "game", from: "Sat 12 Dec", to: "Sat 12 Dec", status: "out" }])).rejects.toThrow("has already happened, so Sam Smith's reply wasn't changed.");
    expect(sat.posts).toEqual([]);
  });

  it("a span says when the round's other game kicked off earlier today, as a reply by day does", async () => {
    // Saturday 10am: McKay kicked off at 8:30; the reply is for Sunday.
    const { reply } = replyAs(SPLIT(), { todayISO: "2026-12-12", nowHHMM: "10:00" });
    const text = await reply([{ player: "Sam S.", what: "game", from: "Sun 13 Dec", to: "Sun 13 Dec", status: "out" }]);
    expect(text).toBe("Sam Smith: out (Away) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too).");
  });

  it("doesn't ask which day's game of a split round, as both are one reply", async () => {
    const { posts, reply } = replyAs(SPLIT());
    expect(await reply([{ player: "Sam S.", event: "Round 9", status: "in" }])).toContain("Sam Smith: in for Round 9, McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am).");
    expect(posts).toEqual([{ kind: "game", id: "a", playerId: "p1", status: "in", teamSlug: "u9" }]);
    // On Sunday morning, the one still to come.
    const sun = replyAs(SPLIT(), { todayISO: "2026-12-13", nowHHMM: "07:00" });
    expect(await sun.reply([{ player: "Sam S.", event: "Round 9", status: "in" }])).not.toContain("wasn't changed");
    expect(sun.posts.map((p) => p.id)).toEqual(["b"]);
    // Two different events are still a question.
    await expect(replyAs(DOC()).reply([{ player: "Sam S.", event: "Saturday", status: "in" }])).rejects.toThrow("Which one?");
  });

  it("tells a guest's family when the round's other game is outside the guest's dates", async () => {
    const doc = SPLIT();
    doc.players = doc.players.map((p) => (p.id === "g1" ? { ...p, untilISO: "2026-12-12" } : p));
    const sat = replyAs(doc, { own: ["g1"] });
    expect(await sat.reply([{ player: "Jack", event: "Sat 12 Dec game", status: "in" }]))
      .toBe("Jack: in for Round 9, McKay vs Rovers, Sat 12 Dec 8:30am (one reply covers this and McKain vs Lions, Sun 13 Dec 9:30am). Jack G. isn't playing McKain vs Lions on Sun 13 Dec: it's outside their guest dates, though the site keeps this one reply on that game too.");
    // Over both days: one reply, said once, and Sunday's refusal isn't said too.
    const both = replyAs(doc, { own: ["g1"] });
    const text = await both.reply([{ player: "Jack", what: "game", from: "Sat 12 Dec", to: "Sun 13 Dec", status: "in" }]);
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
      "\"next game\" isn't the same event for each of them: for Sam it's Round 9, Sat 12 Dec: McKay vs Rovers 8:30am and McKain vs Lions 9:30am (ref game:a); for Mia it's Winterfest · Round 2 vs Bulls, Sun 20 Dec 8am (ref game:w). Which one? Name it (its ref will do), or reply for each player on their own."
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
    await same.reply([{ player: "my kids", event: "next game", status: "in" }]);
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
    expect(await same.reply([{ player: "Sam S.", event: "Sat 12th game", status: "out", reason: "Sick" }, { player: "Sam S.", event: "Sun 13th game", status: "out", reason: "Sick" }]))
      .toBe("Sam Smith: out (Sick) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am, which has already kicked off, so the reply on that game changes too).");
    expect(same.posts).toEqual([{ kind: "game", id: "b", playerId: "p1", status: "out", reason: "Sick", teamSlug: "u9" }]);
  });
  it("a span from today leaves alone what has already finished today, and says so", async () => {
    // Thursday 7:30pm: training finished at 6:30. Once marked out of the
    // session he'd been at.
    const { posts, reply } = replyAs(DOC(), { todayISO: "2026-12-10", nowHHMM: "19:30" });
    const text = await reply([{ player: "Sam S.", what: "training", from: "today", to: "2026-12-17", status: "out", reason: "Broke his arm at training" }]);
    expect(text).toContain("Training, Thu 10 Dec 5:30pm has already finished today, so Sam Smith's reply for it wasn't changed. To change it too, name it on its own (ref session:t@2026-12-10).");
    expect(posts.map((p) => p.occ)).toEqual(["2026-12-17"]);
    // Named on its own, it's changed.
    const own = replyAs(DOC(), { todayISO: "2026-12-10", nowHHMM: "19:30" });
    await own.reply([{ player: "Sam S.", event: "session:t@2026-12-10", status: "out" }]);
    expect(own.posts.map((p) => p.occ)).toEqual(["2026-12-10"]);
  });
  it("a span from today leaves alone a game under way", async () => {
    const doc = DOC();
    doc.fixtures = doc.fixtures.filter((f) => f.id !== "b");
    const { posts, reply } = replyAs(doc, { todayISO: "2026-12-12", nowHHMM: "09:00" });
    const text = await reply([{ player: "Sam S.", what: "game", from: "today", to: "2026-12-20", status: "out", reason: "Injured" }]);
    expect(text).toContain("Round 9 vs Rovers, Sat 12 Dec 8:30am has already started today, so Sam Smith's reply for it wasn't changed. To change it too, name it on its own (ref game:a).");
    expect(posts.map((p) => p.id)).not.toContain("a");
  });
  it("a reply for one day of a split round says when it changes the answer given for the other day", async () => {
    // Saturday's "in" was replaced by Sunday's "out" with nothing said.
    const doc = SPLIT();
    doc.fixtures = doc.fixtures.map((f) => (f.round === 9 ? { ...f, availability: { p1: { status: "in" } } } : f));
    const { reply } = replyAs(doc);
    expect(await reply([{ player: "Sam S.", event: "Sun 13th", status: "out", reason: "Party" }]))
      .toBe("Sam Smith: out (Party) for Round 9, McKain vs Lions, Sun 13 Dec 9:30am (one reply covers this and McKay vs Rovers, Sat 12 Dec 8:30am). Sam Smith's reply was In; it's now Out (Party) for both games of Round 9.");
    // The same answer again has nothing more to say.
    expect(await replyAs(doc).reply([{ player: "Sam S.", event: "Sun 13th", status: "in" }])).not.toContain("reply was");
  });
});
