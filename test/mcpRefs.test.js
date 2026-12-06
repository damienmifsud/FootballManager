import { describe, it, expect } from "vitest";
import { brisbaneClock, findDay, findRange, fmtDay, speakTime, speakWindow, explicitRange } from "@/lib/mcp/when";
import { findEvent, pickGame, findPlayers, eventsBetween, groupEvents, notAskedWhy } from "@/lib/mcp/refs";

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
  it("reads nothing into words with no day in them", () => {
    expect(findDay("vs Rovers", today)).toBeNull();
    expect(findDay("31/2", today)).toBeNull();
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
