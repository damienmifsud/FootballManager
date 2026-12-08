import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  computeStats, nextFixture, isPastGame, fmtDate, countdown, ytId, videoKind,
  mapsUrl, activeOn, intlPhone, recentChanges, initials, secToClock, clockToSec,
  occurrences, monthItems, upcomingItems, nextBirthdays,
  carnivalGames, carnivalMeta, carnivalDescription, pitchLabel,
  carnivalOf, isCarnivalGame, carnivalFixtures, carnivalGameRows,
  twinOf, sideOf, teamSides, sideName, inSideOrder,
  competitionOf, countsForSeason, roundLabel, hasSeveralDraws, byKickOff,
  competitionSquad, squadOf, inSquad, playersFor, nextFixtureFor, roundShort,
  squadSaveNote, SQUAD_OUT_OF_DATE, SQUAD_NEEDS_SOMEONE, SQUAD_EVERYONE_NOW, SQUAD_NEW_PLAYERS
} from "@/lib/dashboardData";

// Pin "now" for the helpers that read the clock (countdown, isPastGame,
// recentChanges, nextFixture, activeOn's default). 2026-06-18 local.
const NOW = new Date(2026, 5, 18, 12, 0, 0);
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

describe("computeStats", () => {
  const data = {
    players: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }, { id: "p3", name: "C" }],
    fixtures: [
      { status: "played", round: 1, dateISO: "2026-03-01", us: 3, them: 1, goals: [{ pid: "p1", n: 2 }], assists: [{ pid: "p2", n: 1 }] },
      { status: "played", round: 2, dateISO: "2026-03-08", us: 1, them: 1 },
      { status: "played", round: 3, dateISO: "2026-03-15", us: 0, them: 2 },
      { status: "upcoming", round: 4, dateISO: "2026-09-01", us: null, them: null }
    ]
  };

  it("tallies record, goals, points and last-5 form in date order", () => {
    const s = computeStats(data);
    expect(s).toMatchObject({ played: 3, w: 1, dr: 1, l: 1, gf: 4, ga: 4, pts: 4 });
    expect(s.form).toEqual(["W", "D", "L"]);
    expect(s.perRound).toEqual([
      { round: "R1", GF: 3, GA: 1 }, { round: "R2", GF: 1, GA: 1 }, { round: "R3", GF: 0, GA: 2 }
    ]);
  });

  it("builds a scorer board (goals first), excluding players with none", () => {
    const s = computeStats(data);
    expect(s.scorers.map(p => p.id)).toEqual(["p1", "p2"]);
    expect(s.scorers[0]).toMatchObject({ id: "p1", goals: 2, assists: 0 });
    expect(s.scorers[1]).toMatchObject({ id: "p2", goals: 0, assists: 1 });
  });
});

describe("nextFixture", () => {
  it("returns the soonest upcoming fixture on/after today, ignoring played", () => {
    const data = { fixtures: [
      { id: "a", status: "played", dateISO: "2026-06-10" },
      { id: "b", status: "upcoming", dateISO: "2026-09-01", time: "09:00" },
      { id: "c", status: "upcoming", dateISO: "2026-07-01", time: "10:00" }
    ] };
    expect(nextFixture(data).id).toBe("c");
  });

  it("sorts TBC (no date) fixtures last and returns null when none upcoming", () => {
    expect(nextFixture({ fixtures: [{ id: "x", status: "played", dateISO: "2026-01-01" }] })).toBeNull();
    const data = { fixtures: [
      { id: "tbc", status: "upcoming", dateISO: "" },
      { id: "dated", status: "upcoming", dateISO: "2026-08-01" }
    ] };
    expect(nextFixture(data).id).toBe("dated");
  });
});

describe("isPastGame", () => {
  it("is true only for a dated game before today", () => {
    expect(isPastGame({ dateISO: "2026-06-10" })).toBe(true);
    expect(isPastGame({ dateISO: "2026-06-25" })).toBe(false);
    expect(isPastGame({ dateISO: "" })).toBe(false);
    expect(isPastGame(null)).toBe(false);
  });
});

describe("fmtDate", () => {
  it("formats an ISO date and returns '' for falsy input", () => {
    expect(fmtDate("")).toBe("");
    const out = fmtDate("2026-06-20");
    expect(out).toContain("Jun");
    expect(out).toContain("20");
  });
});

describe("countdown", () => {
  it("returns null without a date", () => { expect(countdown(null)).toBeNull(); });
  it("says 'Kicking off' once the time has passed", () => {
    expect(countdown("2026-06-18", "09:00")).toBe("Kicking off");
  });
  it("counts days and hours when more than a day away", () => {
    expect(countdown("2026-06-20", "12:00")).toBe("2d 0h");
  });
  it("counts hours and minutes when less than a day away", () => {
    expect(countdown("2026-06-18", "14:30")).toBe("2h 30m");
  });
});

describe("ytId / videoKind", () => {
  it("extracts ids from common YouTube URL shapes and bare ids", () => {
    expect(ytId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(ytId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(ytId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(ytId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(ytId("not a video")).toBeNull();
    expect(ytId("")).toBeNull();
  });
  it("classifies link kinds", () => {
    expect(videoKind("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
    expect(videoKind("https://app.veo.co/matches/123")).toBe("veo");
    expect(videoKind("https://example.com/clip.mp4")).toBe("other");
    expect(videoKind("just text")).toBeNull();
    expect(videoKind("")).toBeNull();
  });
});

describe("mapsUrl / intlPhone / initials", () => {
  it("builds an encoded maps query", () => {
    expect(mapsUrl("Perry Park, Brisbane")).toBe("https://www.google.com/maps/search/?api=1&query=Perry%20Park%2C%20Brisbane");
  });
  it("converts AU mobiles to international and strips formatting", () => {
    expect(intlPhone("0400 123 456")).toBe("61400123456");
    expect(intlPhone("+61 400 123 456")).toBe("61400123456");
    expect(intlPhone("")).toBe("");
  });
  it("derives up-to-two uppercase initials", () => {
    expect(initials("Sam Smith")).toBe("SS");
    expect(initials("Madonna")).toBe("M");
    expect(initials("")).toBe("?");
  });
});

describe("activeOn", () => {
  it("is always true for non-guests", () => {
    expect(activeOn({ guest: false }, "2026-01-01")).toBe(true);
  });
  it("respects a guest's from/until window", () => {
    const g = { guest: true, fromISO: "2026-06-01", untilISO: "2026-08-31" };
    expect(activeOn(g, "2026-07-01")).toBe(true);
    expect(activeOn(g, "2026-05-01")).toBe(false);
    expect(activeOn(g, "2026-09-01")).toBe(false);
  });
  it("defaults to today when no date is given", () => {
    expect(activeOn({ guest: true, untilISO: "2026-06-01" })).toBe(false); // today is 06-18
    expect(activeOn({ guest: true, untilISO: "2026-12-01" })).toBe(true);
  });
});

describe("recentChanges", () => {
  const day = 86400000;
  it("keeps changes from the last 14 days and drops older ones", () => {
    const f = { schedChanges: [
      { field: "fresh", at: NOW.getTime() - 2 * day },
      { field: "stale", at: NOW.getTime() - 20 * day }
    ] };
    expect(recentChanges(f).map(c => c.field)).toEqual(["fresh"]);
  });
  it("tolerates a missing schedChanges array", () => {
    expect(recentChanges({})).toEqual([]);
    expect(recentChanges(null)).toEqual([]);
  });
});

describe("secToClock / clockToSec", () => {
  it("formats seconds with an hours component only when needed", () => {
    expect(secToClock(75)).toBe("1:15");
    expect(secToClock(3661)).toBe("1:01:01");
    expect(secToClock(-5)).toBe("0:00");
  });
  it("parses mm:ss and hh:mm:ss back to seconds", () => {
    expect(clockToSec("1:15")).toBe(75);
    expect(clockToSec("1:01:01")).toBe(3661);
    expect(clockToSec("90")).toBe(90);
  });
});

describe("occurrences", () => {
  it("returns the single date for a one-off in the right year", () => {
    expect(occurrences({ dateISO: "2026-05-10" })).toEqual(["2026-05-10"]);
    expect(occurrences({ dateISO: "2025-05-10" })).toEqual([]); // not this season
    expect(occurrences(null)).toEqual([]);
  });
  it("expands a weekly session onto its weekday within the window", () => {
    const occ = occurrences({ recur: "weekly", weekday: 2, startISO: "2026-06-01", untilISO: "2026-06-30" });
    expect(occ.length).toBe(5); // Tuesdays in June 2026
    for (const iso of occ) expect(new Date(iso + "T00:00:00").getDay()).toBe(2);
    expect(occ[0] >= "2026-06-01" && occ[occ.length - 1] <= "2026-06-30").toBe(true);
  });
  it("defaults to the current year, not a fixed season", () => {
    expect(occurrences({ recur: "weekly", weekday: 2, startISO: "2026-06-01", untilISO: "2026-06-30" }).length).toBe(5);
    vi.setSystemTime(new Date(2027, 5, 18));
    expect(occurrences({ dateISO: "2027-05-10" })).toEqual(["2027-05-10"]);
    expect(occurrences({ dateISO: "2026-05-10" })).toEqual([]);
  });
  it("clamps a weekly session to the season window (before its start, after its end)", () => {
    const win = { startISO: "2026-02-15", endISO: "2026-11-30" };
    const occ = occurrences({ recur: "weekly", weekday: 2 }, 2026, win);
    expect(occ[0]).toBe("2026-02-17"); // first Tuesday on/after 15 Feb
    expect(occ[occ.length - 1]).toBe("2026-11-24"); // last Tuesday on/before 30 Nov
    expect(occ.every((iso) => iso >= win.startISO && iso <= win.endISO)).toBe(true);
    expect(occ.length).toBe(41);
  });
  it("the session's own from/until narrows further inside the window, and an empty overlap gives nothing", () => {
    const win = { startISO: "2026-02-15", endISO: "2026-11-30" };
    const occ = occurrences({ recur: "weekly", weekday: 2, startISO: "2026-03-01", untilISO: "2026-03-31" }, 2026, win);
    expect(occ).toEqual(["2026-03-03", "2026-03-10", "2026-03-17", "2026-03-24", "2026-03-31"]);
    expect(occurrences({ recur: "weekly", weekday: 2, startISO: "2026-12-01" }, 2026, win)).toEqual([]);
    expect(occurrences({ recur: "weekly", weekday: 2 }, 2027, win)).toEqual([]); // window entirely in 2026
  });
  it("a window across the year boundary only yields the part in the asked year, and an 18-month run is never truncated", () => {
    const win = { startISO: "2026-10-01", endISO: "2027-03-31" };
    const in2026 = occurrences({ recur: "weekly", weekday: 6 }, 2026, win);
    const in2027 = occurrences({ recur: "weekly", weekday: 6 }, 2027, win);
    expect(in2026[0]).toBe("2026-10-03");
    expect(in2026[in2026.length - 1]).toBe("2026-12-26");
    expect(in2027[0]).toBe("2027-01-02");
    expect(in2027[in2027.length - 1]).toBe("2027-03-27");
    const long = occurrences({ recur: "weekly", weekday: 1, startISO: "2026-01-01", untilISO: "2026-12-31" }, 2026);
    expect(long.length).toBe(52); // the old 60-week guard never bit here; the 120 cap never will
  });
});

describe("monthItems", () => {
  const data = {
    fixtures: [{ id: "f1", dateISO: "2026-06-20", time: "09:00", opponent: "Wests" }, { id: "f2", dateISO: "2026-07-05", opponent: "Souths" }],
    sessions: [{ id: "s1", title: "Training", recur: "weekly", weekday: 2, time: "17:00", startISO: "2026-06-01", untilISO: "2026-06-30" }],
    players: [{ id: "p1", name: "Sam", dob: "2018-06-15" }]
  };
  it("collects games, training occurrences and birthdays for the month, sorted", () => {
    const items = monthItems(data, 2026, 5); // June (0-indexed)
    const kinds = new Set(items.map(i => i.kind));
    expect(kinds).toEqual(new Set(["game", "training", "birthday"]));
    expect(items.find(i => i.kind === "game").title).toBe("vs Wests");
    expect(items.find(i => i.kind === "birthday").title).toBe("Sam turns 8"); // plain text, no emoji (S4)
    // July fixture is excluded
    expect(items.some(i => i.title === "vs Souths")).toBe(false);
    // sorted ascending by date+time
    const keys = items.map(i => i.dateISO + (i.time || ""));
    expect(keys).toEqual([...keys].sort());
  });
  it("excludes an expired guest's birthday", () => {
    const d = { fixtures: [], sessions: [], players: [{ id: "g", name: "Guest", dob: "2018-06-15", guest: true, untilISO: "2026-01-01" }] };
    expect(monthItems(d, 2026, 5)).toEqual([]);
  });
  it("uses the plain birthday title when the birth year is unknown", () => {
    const d = { fixtures: [], sessions: [], players: [{ id: "p", name: "Sam", dob: "1900-06-15" }] };
    expect(monthItems(d, 2026, 5)[0].title).toBe("Sam's birthday");
    expect(upcomingItems(d, "2026-06-14", 7)[0].title).toBe("Sam's birthday");
  });
  it("shows no weekly training outside the team's season window; fixtures are explicit dates and stay", () => {
    const d = {
      team: { season: { startISO: "2026-03-01", endISO: "2026-09-30" } },
      fixtures: [{ id: "f1", dateISO: "2026-11-07", time: "09:00", opponent: "Cup" }],
      sessions: [{ id: "s1", title: "Training", recur: "weekly", weekday: 2, time: "17:00" }], // unbounded, as the wizard seeds it
      players: []
    };
    expect(monthItems(d, 2026, 1).filter((i) => i.kind === "training")).toEqual([]); // February: before the season
    expect(monthItems(d, 2026, 2).filter((i) => i.kind === "training").length).toBe(5); // March: 5 Tuesdays
    expect(monthItems(d, 2026, 10).filter((i) => i.kind === "training")).toEqual([]); // November: after the season
    expect(monthItems(d, 2026, 10).map((i) => i.title)).toEqual(["vs Cup"]);
  });
  it("works for a 2027 season", () => {
    const d = {
      team: { season: { startISO: "2027-02-01", endISO: "2027-11-30" } },
      fixtures: [], players: [],
      sessions: [{ id: "s1", title: "Training", recur: "weekly", weekday: 3, time: "17:00" }]
    };
    const feb = monthItems(d, 2027, 1);
    expect(feb.length).toBe(4); // Wednesdays in February 2027: 3, 10, 17, 24
    expect(feb[0].dateISO).toBe("2027-02-03");
    expect(monthItems(d, 2027, 0)).toEqual([]); // January 2027 is outside
    expect(monthItems(d, 2026, 5)).toEqual([]); // and so is all of 2026
  });
});

describe("upcomingItems", () => {
  it("returns games/sessions/birthdays within the window", () => {
    const data = {
      fixtures: [{ id: "f1", dateISO: "2026-06-20", time: "09:00", opponent: "Wests" }, { id: "far", dateISO: "2026-08-01", opponent: "Far" }],
      sessions: [{ id: "s1", title: "Training", recur: "weekly", weekday: 2, time: "17:00" }],
      players: [{ id: "p1", name: "Sam", dob: "2018-06-21" }]
    };
    const items = upcomingItems(data, "2026-06-18", 7); // 18th–24th
    const titles = items.map(i => i.title);
    expect(titles).toContain("vs Wests");
    expect(titles).toContain("Sam turns 8"); // plain text, no emoji (S4)
    expect(titles).toContain("Training");
    expect(titles).not.toContain("vs Far"); // outside the 7-day window
  });
  it("clamps weekly training to the season window", () => {
    const data = {
      team: { season: { startISO: "2026-06-22", endISO: "2026-12-31" } },
      fixtures: [{ id: "f1", dateISO: "2026-06-20", time: "09:00", opponent: "Wests" }],
      sessions: [{ id: "s1", title: "Training", recur: "weekly", weekday: 2, time: "17:00" }],
      players: []
    };
    const items = upcomingItems(data, "2026-06-18", 7); // 18th–24th; the season starts on the 22nd
    expect(items.map((i) => i.title)).toEqual(["vs Wests", "Training"]);
    expect(items[1].dateISO).toBe("2026-06-23"); // Tuesday the 16th is gone, the 23rd stays
    const none = upcomingItems({ ...data, team: { season: { startISO: "2026-07-01", endISO: "2026-12-31" } } }, "2026-06-18", 7);
    expect(none.map((i) => i.title)).toEqual(["vs Wests"]);
  });
});

describe("carnivals", () => {
  const carnival = (over = {}) => ({
    id: "c1", kind: "carnival", recur: "once", title: "Winter carnival", dateISO: "2026-06-13", time: "08:00", endTime: "14:00",
    location: "Perry Park", notes: "Bring a chair",
    games: [{ id: "g2", time: "09:30", opponent: "Oxley United", pitch: "4" }, { id: "g1", time: "08:30", opponent: "Zebras FC", pitch: "Pitch 2" }, { id: "g3", time: "10:30", opponent: "  ", pitch: "" }],
    availability: {}, ...over
  });
  it("appears in monthItems and upcomingItems as kind carnival on its date, with the occurrence set", () => {
    const data = { fixtures: [], sessions: [carnival()], players: [] };
    const m = monthItems(data, 2026, 5).filter((i) => i.kind === "carnival");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ dateISO: "2026-06-13", occ: "2026-06-13", time: "08:00", title: "Winter carnival" });
    expect(m[0].ref.games).toHaveLength(3);
    expect(monthItems(data, 2026, 6).filter((i) => i.kind === "carnival")).toEqual([]);
    const u = upcomingItems(data, "2026-06-10", 7);
    expect(u.map((i) => i.kind)).toEqual(["carnival"]);
    expect(upcomingItems(data, "2026-06-14", 7)).toEqual([]);
  });
  it("is an explicit date like a fixture: the season window does not hide it", () => {
    const data = { team: { season: { startISO: "2026-03-01", endISO: "2026-05-31" } }, fixtures: [], sessions: [carnival()], players: [] };
    expect(monthItems(data, 2026, 5).map((i) => i.kind)).toEqual(["carnival"]);
    expect(upcomingItems(data, "2026-06-12", 7).map((i) => i.kind)).toEqual(["carnival"]);
  });
  it("carnivalGames sorts by time and drops rows without an opponent", () => {
    expect(carnivalGames(carnival()).map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(carnivalGames(carnival({ games: undefined }))).toEqual([]);
    expect(carnivalGames(null)).toEqual([]);
  });
  it("pitchLabel prefixes a bare number and leaves typed labels alone", () => {
    expect(pitchLabel("4")).toBe("Pitch 4");
    expect(pitchLabel("4a")).toBe("Pitch 4a");
    expect(pitchLabel("Pitch 2")).toBe("Pitch 2");
    expect(pitchLabel("Main oval")).toBe("Main oval");
    expect(pitchLabel("")).toBe("");
  });
  it("carnivalMeta reads '{N} games · location · window', or 'Games to be announced' with no games", () => {
    expect(carnivalMeta(carnival())).toBe("2 games · Perry Park · 08:00–14:00");
    expect(carnivalMeta(carnival({ games: [{ id: "g", time: "09:00", opponent: "Wests" }] }))).toBe("1 game · Perry Park · 08:00–14:00");
    expect(carnivalMeta(carnival({ games: [] }))).toBe("Games to be announced · Perry Park · 08:00–14:00");
    expect(carnivalMeta(carnival({ games: [], location: "", endTime: "" }))).toBe("Games to be announced · 08:00");
  });
  it("carnivalDescription lists the games in time order, then the notes", () => {
    expect(carnivalDescription(carnival())).toBe("08:30 vs Zebras FC (Pitch 2)\n09:30 vs Oxley United (Pitch 4)\n\nBring a chair");
    expect(carnivalDescription(carnival({ notes: "" }))).toBe("08:30 vs Zebras FC (Pitch 2)\n09:30 vs Oxley United (Pitch 4)");
    expect(carnivalDescription(carnival({ games: [] }))).toBe("Bring a chair");
    expect(carnivalDescription(carnival({ games: [], notes: "" }))).toBe("");
  });

  // Carnival games are fixtures linked by carnivalId.
  const cg = (over = {}) => ({ id: "cg1", carnivalId: "c1", status: "upcoming", dateISO: "2026-06-13", time: "09:30", opponent: "Oxley United", homeAway: "H", venue: "Perry Park", ...over });
  const league = (over = {}) => ({ id: "f1", round: 7, status: "upcoming", dateISO: "2026-06-20", time: "09:00", opponent: "Wests", homeAway: "H", ...over });
  const linkedData = (over = {}) => ({
    players: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }],
    sessions: [carnival({ games: undefined })],
    fixtures: [
      league(),
      cg(),
      cg({ id: "cg2", time: "08:30", opponent: "Zebras FC", pitch: "2" }),
      cg({ id: "cg3", time: "08:30", opponent: "Bears" })
    ],
    ...over
  });

  it("carnivalOf / isCarnivalGame: a fixture whose carnivalId names a carnival session; a dangling or missing id is a normal fixture", () => {
    const data = linkedData();
    expect(carnivalOf(data, cg()).id).toBe("c1");
    expect(isCarnivalGame(data, cg())).toBe(true);
    expect(carnivalOf(data, league())).toBeNull();
    expect(carnivalOf(data, cg({ carnivalId: "gone" }))).toBeNull();
    expect(isCarnivalGame(data, cg({ carnivalId: "gone" }))).toBe(false);
    // The id has to be a carnival: a training session with that id doesn't count.
    expect(carnivalOf({ sessions: [{ id: "c1", kind: "training" }] }, cg())).toBeNull();
    expect(carnivalOf({}, cg())).toBeNull();
    expect(carnivalOf(data, null)).toBeNull();
  });

  it("carnivalFixtures: the linked fixtures by time, then opponent; carnivalGameRows prefers them to the old list", () => {
    const data = linkedData();
    expect(carnivalFixtures(data, data.sessions[0]).map((f) => f.id)).toEqual(["cg3", "cg2", "cg1"]);
    expect(carnivalFixtures(data, null)).toEqual([]);
    expect(carnivalFixtures({}, data.sessions[0])).toEqual([]);
    const rows = carnivalGameRows(carnival(), data); // has an old games list too — the fixtures win
    expect(rows.map((r) => [r.id, r.time, r.opponent, r.pitch])).toEqual([["cg3", "08:30", "Bears", ""], ["cg2", "08:30", "Zebras FC", "2"], ["cg1", "09:30", "Oxley United", ""]]);
    expect(rows[0].fixture.id).toBe("cg3");
    // No linked fixtures: the old hand-typed list, read-only (no fixture on the row).
    const legacy = carnivalGameRows(carnival(), { fixtures: [league()], sessions: [carnival()] });
    expect(legacy.map((r) => r.id)).toEqual(["g1", "g2"]);
    expect(legacy[0].fixture).toBeUndefined();
    expect(carnivalGameRows(carnival({ games: [] }), { fixtures: [] })).toEqual([]);
  });

  it("carnivalMeta counts the linked fixtures (falling back to the old list); carnivalDescription lists them with pitch and, once played, the score", () => {
    const data = linkedData();
    const c = data.sessions[0];
    expect(carnivalMeta(c, data)).toBe("3 games · Perry Park · 08:00–14:00");
    expect(carnivalMeta(carnival(), { fixtures: [] })).toBe("2 games · Perry Park · 08:00–14:00");
    expect(carnivalMeta(carnival({ games: [] }), { fixtures: [] })).toBe("Games to be announced · Perry Park · 08:00–14:00");
    const played = linkedData({ fixtures: [cg({ status: "played", us: 3, them: 1 }), cg({ id: "cg2", time: "08:30", opponent: "Zebras FC", pitch: "2" })] });
    expect(carnivalDescription(played.sessions[0], played)).toBe("08:30 vs Zebras FC (Pitch 2)\n09:30 vs Oxley United · 3–1\n\nBring a chair");
    expect(carnivalDescription(carnival({ games: undefined, notes: "" }), { fixtures: [cg({ time: "" })] })).toBe("Time TBC vs Oxley United");
  });

  it("nextFixture skips carnival games: the next league game is next, and the carnival game alone leaves nothing", () => {
    const data = linkedData(); // carnival games 13 Jun, league 20 Jun (now is 18 Jun — use later dates)
    data.fixtures = [league({ dateISO: "2026-07-04" }), cg({ dateISO: "2026-06-27" })];
    data.sessions = [carnival({ dateISO: "2026-06-27", games: undefined })];
    expect(nextFixture(data).id).toBe("f1");
    expect(nextFixture({ ...data, fixtures: [cg({ dateISO: "2026-06-27" })] })).toBeNull();
    // A dangling carnivalId is a normal fixture again.
    expect(nextFixture({ ...data, fixtures: [cg({ dateISO: "2026-06-27", carnivalId: "gone" })] }).id).toBe("cg1");
  });

  it("computeStats leaves carnival games out of the record, form, goals, per-round series and scorers", () => {
    const data = {
      players: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }],
      sessions: [carnival({ dateISO: "2026-03-07", games: undefined })],
      fixtures: [
        { id: "r1", status: "played", round: 1, dateISO: "2026-03-01", us: 3, them: 1, goals: [{ pid: "p1", n: 2 }] },
        { id: "cg1", carnivalId: "c1", status: "played", dateISO: "2026-03-07", time: "08:30", us: 5, them: 0, goals: [{ pid: "p2", n: 4 }], assists: [{ pid: "p1", n: 1 }] },
        { id: "cg2", carnivalId: "c1", status: "played", dateISO: "2026-03-07", time: "09:30", us: 0, them: 2 }
      ]
    };
    const s = computeStats(data);
    expect(s).toMatchObject({ played: 1, w: 1, dr: 0, l: 0, gf: 3, ga: 1, pts: 3 });
    expect(s.form).toEqual(["W"]);
    expect(s.perRound).toEqual([{ round: "R1", GF: 3, GA: 1 }]);
    expect(s.scorers.map((p) => [p.id, p.goals, p.assists])).toEqual([["p1", 2, 0]]);
    // Without the carnival session the same fixtures are ordinary games again.
    const t = computeStats({ ...data, sessions: [] });
    expect(t).toMatchObject({ played: 3, w: 2, l: 1, gf: 8, ga: 3 });
  });

  it("monthItems / upcomingItems fold a carnival game into the carnival row: no game row of its own; a dangling id still lists", () => {
    const data = linkedData();
    const june = monthItems(data, 2026, 5);
    expect(june.map((i) => i.kind + ":" + i.title)).toEqual(["carnival:Winter carnival", "game:vs Wests"]);
    expect(upcomingItems(data, "2026-06-12", 7).map((i) => i.kind)).toEqual(["carnival"]);
    const dangling = { ...data, fixtures: [cg({ carnivalId: "gone" })] };
    expect(monthItems(dangling, 2026, 5).map((i) => i.kind)).toEqual(["carnival", "game"]);
  });
});

describe("nextBirthdays", () => {
  const data = { players: [
    { id: "p1", name: "Sam", dob: "2018-06-21" },   // soon
    { id: "p2", name: "Lee", dob: "2017-12-25" },    // later this year
    { id: "p3", name: "Mo", dob: "2019-01-05" }      // rolls to next year
  ] };
  it("returns the next n birthdays from a date, rolling past ones to next year", () => {
    const out = nextBirthdays(data, "2026-06-18", 3);
    expect(out.map(b => b.p.id)).toEqual(["p1", "p2", "p3"]);
    expect(out[0]).toMatchObject({ iso: "2026-06-21", age: 8 });
    expect(out[2].iso).toBe("2027-01-05"); // rolled into next year
  });
  it("respects the n limit and skips expired guests", () => {
    expect(nextBirthdays(data, "2026-06-18", 1).map(b => b.p.id)).toEqual(["p1"]);
    const guests = { players: [{ id: "g", name: "G", dob: "2018-07-01", guest: true, untilISO: "2026-06-01" }] };
    expect(nextBirthdays(guests, "2026-06-18", 2)).toEqual([]);
  });
});

// The full name a coach or the player's own family sees: the display name
// with its initial swapped for the stored last name.
describe("playerFullName", () => {
  it("swaps the trailing initial for the last name", async () => {
    const { playerFullName } = await import("@/lib/dashboardData");
    expect(playerFullName({ name: "Levi H.", surname: "Harris" })).toBe("Levi Harris");
    expect(playerFullName({ name: "Levi H", surname: "Harris" })).toBe("Levi Harris");
    expect(playerFullName({ name: "Mary Jane O.", surname: "O'Brien" })).toBe("Mary Jane O'Brien");
    expect(playerFullName({ name: "Ana v.", surname: "van Dyk" })).toBe("Ana van Dyk");
    expect(playerFullName({ name: "  Levi   H.  ", surname: "  Harris " })).toBe("Levi Harris");
  });

  it("with no last name it is just the display name", async () => {
    const { playerFullName } = await import("@/lib/dashboardData");
    expect(playerFullName({ name: "Levi H." })).toBe("Levi H.");
    expect(playerFullName({ name: "Levi", surname: "" })).toBe("Levi");
    expect(playerFullName({ name: "Levi", surname: "   " })).toBe("Levi");
    expect(playerFullName(null)).toBe("");
    expect(playerFullName({})).toBe("");
  });

  it("adds the last name to a bare first name, and never says it twice", async () => {
    const { playerFullName } = await import("@/lib/dashboardData");
    expect(playerFullName({ name: "Levi", surname: "Harris" })).toBe("Levi Harris");
    expect(playerFullName({ name: "Levi Harris", surname: "Harris" })).toBe("Levi Harris");
    expect(playerFullName({ name: "levi harris", surname: "Harris" })).toBe("levi harris");
    expect(playerFullName({ name: "", surname: "Harris" })).toBe("Harris");
  });

  it("an initial that is not this last name's is part of the name and stays", async () => {
    const { playerFullName } = await import("@/lib/dashboardData");
    // "Levi J." with last name Harris: J is a middle initial, not the surname's.
    expect(playerFullName({ name: "Levi J.", surname: "Harris" })).toBe("Levi J. Harris");
    // A one-word name that happens to be a single letter is not an initial.
    expect(playerFullName({ name: "H.", surname: "Harris" })).toBe("H. Harris");
  });
});


describe("twinOf: the other game of a paired round", () => {
  const carnival = { id: "c1", kind: "carnival", recur: "once", dateISO: "2026-07-04", title: "Winter carnival" };
  const fx = (id, round, side, over = {}) => ({ id, round, ...(side ? { side } : {}), opponent: "Wests", ...over });
  const data = {
    team: { name: "U9 Academy", sides: ["McKay", "McKain"] },
    sessions: [carnival],
    fixtures: [
      fx("a1", 1, "McKay"), fx("b1", 1, "McKain"),
      fx("a2", 2, "McKay"),                                  // McKain has a bye in round 2
      fx("c1a", 1, "McKay", { carnivalId: "c1" }),           // carnival games never pair
      fx("x3", 3), fx("y3", 3),                              // no side: a single-feed team
      fx("a4", 4, "McKay"), fx("a4b", 4, "McKay")            // same side twice is not a pair
    ]
  };
  const byId = (id) => data.fixtures.find((f) => f.id === id);
  it("is the fixture with the same round and a different side, both ways", () => {
    expect(twinOf(data, byId("a1")).id).toBe("b1");
    expect(twinOf(data, byId("b1")).id).toBe("a1");
  });
  it("is null for a bye round, a fixture with no side, the same side and missing input", () => {
    expect(twinOf(data, byId("a2"))).toBeNull();
    expect(twinOf(data, byId("x3"))).toBeNull();
    expect(twinOf(data, byId("a4"))).toBeNull();
    expect(twinOf(data, null)).toBeNull();
    expect(twinOf({}, byId("a1"))).toBeNull();
  });
  it("leaves carnival games out: one is never a twin and never has one", () => {
    expect(twinOf(data, byId("c1a"))).toBeNull();
    const only = { ...data, fixtures: [byId("b1"), byId("c1a")] };
    expect(twinOf(only, byId("b1"))).toBeNull();
  });
  it("never pairs across draws: another competition has its own Round 1", () => {
    // A game that carries a side and has since come back in another competition's draw.
    const winter = fx("w1", 1, "McKain", { comp: "cwinter", compName: "Winterfest" });
    const mixed = { ...data, fixtures: [byId("a1"), winter] };
    expect(twinOf(mixed, byId("a1"))).toBeNull();
    expect(twinOf(mixed, winter)).toBeNull();
    expect(sideOf(mixed, byId("a1"))).toBe("");
    // The season's own pair is untouched by it.
    const both = { ...data, fixtures: [byId("a1"), byId("b1"), winter] };
    expect(twinOf(both, byId("a1")).id).toBe("b1");
  });

  it("sideOf and sideName name the side only on a paired round", () => {
    expect(sideOf(data, byId("a1"))).toBe("McKay");
    expect(sideOf(data, byId("a2"))).toBe("");
    expect(sideName(data, byId("b1"))).toBe("U9 Academy McKain");
    expect(sideName(data, byId("a2"))).toBe("U9 Academy");
    expect(sideName(data, byId("x3"), "Us")).toBe("Us");
  });
  it("teamSides is team.sides, else the order the fixtures first name them", () => {
    expect(teamSides(data)).toEqual(["McKay", "McKain"]);
    expect(teamSides({ fixtures: [fx("b", 1, "McKain"), fx("a", 1, "McKay"), fx("b2", 2, "McKain")] })).toEqual(["McKain", "McKay"]);
    expect(teamSides({ fixtures: [fx("x", 1)] })).toEqual([]);
  });
});

// A team's other competitions (lib/competitions.js): a game synced from one
// carries its id and name. It is labelled, and it is not a season game.
describe("competitions — games outside the season", () => {
  const season = (over = {}) => ({ id: "s5", round: 5, status: "played", dateISO: "2026-06-06", us: 3, them: 1, goals: [{ pid: "p1", n: 3 }], assists: [], ...over });
  const winter = (over = {}) => ({ id: "w1", round: 1, status: "played", dateISO: "2026-06-13", us: 6, them: 0, goals: [{ pid: "p2", n: 4 }], assists: [{ pid: "p1", n: 2 }], comp: "cwinter", compName: "Winterfest", ...over });
  const players = [{ id: "p1", name: "Sam" }, { id: "p2", name: "Alex" }];
  const data = (fixtures, sessions = []) => ({ team: {}, players, fixtures, sessions });

  it("competitionOf reads the game's own tag, and is null for a season game", () => {
    expect(competitionOf(winter())).toEqual({ id: "cwinter", name: "Winterfest" });
    expect(competitionOf(season())).toBeNull();
    expect(competitionOf({ comp: "cx" })).toEqual({ id: "cx", name: "Competition" }); // tagged but unnamed
    expect(competitionOf({ comp: "cx", compName: "   " })).toEqual({ id: "cx", name: "Competition" });
    expect(competitionOf({ compName: "Winterfest" })).toBeNull(); // a name alone is not a tag
    expect(competitionOf(null)).toBeNull();
    expect(competitionOf(undefined)).toBeNull();
  });

  it("roundLabel: 'Round 5' in the season, the competition's name with the round elsewhere", () => {
    expect(roundLabel(season())).toBe("Round 5");
    expect(roundLabel(winter())).toBe("Winterfest · Round 1");
    expect(roundLabel(winter({ round: null }))).toBe("Winterfest");
    // A round with no number is named as its draw names it.
    expect(roundLabel(winter({ round: null, roundName: "Semi Finals" }))).toBe("Winterfest · Semi Finals");
    expect(roundLabel(season({ round: null, roundName: "Grand Final" }))).toBe("Grand Final");
    expect(roundLabel(winter({ round: 3, roundName: "Semi Finals" }))).toBe("Winterfest · Round 3");
    expect(roundLabel(winter({ round: null, roundName: "Round 9" }))).toBe("Winterfest");
    expect(roundLabel(season({ round: null }))).toBe("");
    expect(roundLabel(season({ round: 0 }))).toBe("");
    expect(roundLabel(null)).toBe("");
  });

  it("countsForSeason: only an untagged game that is not part of a carnival", () => {
    const carnival = { id: "c1", kind: "carnival", recur: "once", dateISO: "2026-06-20", title: "Winter carnival" };
    const d = data([season(), winter(), season({ id: "cg", carnivalId: "c1" }), season({ id: "dangling", carnivalId: "gone" })], [carnival]);
    expect(d.fixtures.map((f) => countsForSeason(d, f))).toEqual([true, false, false, true]);
    expect(countsForSeason(d, null)).toBe(true); // nothing to exclude it by
  });

  it("computeStats leaves another competition's games out of the record, form, goals, rounds and scorers", () => {
    const stats = computeStats(data([season(), winter()]));
    expect(stats).toMatchObject({ played: 1, w: 1, dr: 0, l: 0, gf: 3, ga: 1, pts: 3, form: ["W"] });
    expect(stats.perRound).toEqual([{ round: "R5", GF: 3, GA: 1 }]);
    expect(stats.scorers.map((p) => [p.name, p.goals, p.assists])).toEqual([["Sam", 3, 0]]);
    // With only the other competition played, the season has no record at all.
    expect(computeStats(data([winter()]))).toMatchObject({ played: 0, w: 0, pts: 0, form: [], scorers: [], perRound: [] });
  });

  it("hasSeveralDraws: true once games come from more than one draw", () => {
    expect(hasSeveralDraws([season(), season({ id: "s6", round: 6 })])).toBe(false);
    expect(hasSeveralDraws([season(), winter()])).toBe(true);
    expect(hasSeveralDraws([winter(), winter({ id: "w2" })])).toBe(false); // one competition, no season games
    expect(hasSeveralDraws([winter(), winter({ id: "c1", comp: "ccup", compName: "Cup" })])).toBe(true);
    expect(hasSeveralDraws([])).toBe(false);
    expect(hasSeveralDraws(undefined)).toBe(false);
  });

  it("byKickOff orders by date, then kick-off, then round, with undated games last", () => {
    const g = (id, dateISO, time, round) => ({ id, dateISO, time, round });
    const list = [g("tbc", "", "09:00", 1), g("late", "2026-07-05", "10:30", 1), g("early", "2026-07-05", "08:00", 4), g("first", "2026-06-20", "17:00", 9), g("r2", "2026-07-05", "10:30", 2)];
    expect([...list].sort(byKickOff).map((x) => x.id)).toEqual(["first", "early", "late", "r2", "tbc"]);
  });

  it("nextFixture is the soonest upcoming game whatever its competition", () => {
    const up = (over) => ({ status: "upcoming", time: "09:00", ...over });
    const d = data([up({ id: "s7", round: 7, dateISO: "2026-06-27" }), up({ id: "w2", round: 2, dateISO: "2026-06-20", comp: "cwinter", compName: "Winterfest" })]);
    expect(nextFixture(d).id).toBe("w2");
  });
});

// A competition's squad: the coach's pick of who is going to it, kept on the
// team document as data.competitionSquads[competitionId]. A game is for its competition's
// squad; with no pick, and always in the season, it is for everyone.
describe("competition squads", () => {
  const players = [{ id: "p1", name: "Sam" }, { id: "p2", name: "Alex" }, { id: "p3", name: "Kim" }];
  const season = { id: "s5", round: 5 };
  const winter = { id: "w1", round: 1, comp: "cwinter", compName: "Winterfest" };
  const cup = { id: "c1", round: 1, comp: "ccup", compName: "Cup" };
  const data = (competitionSquads) => ({ team: {}, players, fixtures: [season, winter, cup], ...(competitionSquads === undefined ? {} : { competitionSquads }) });

  it("competitionSquad is the picked players still on the team, in the team's own order, and null when nothing is picked", () => {
    const d = data({ cwinter: ["p3", "p1"] }); // stored in another order
    expect(competitionSquad(d, "cwinter")).toEqual(["p1", "p3"]);
    expect(competitionSquad(d, "ccup")).toBeNull(); // another competition, nothing picked for it
    expect(competitionSquad(data(), "cwinter")).toBeNull(); // no squads on the document at all
    // Each player once, and never an id that is not on the team.
    expect(competitionSquad(data({ cwinter: ["p2", "gone", "p2"] }), "cwinter")).toEqual(["p2"]);
  });

  it("a squad with nobody left on the team is everyone, never no one", () => {
    // Every pick deleted, or the players cleared and added again under new ids.
    expect(competitionSquad(data({ cwinter: ["gone", "also-gone"] }), "cwinter")).toBeNull();
    expect(competitionSquad(data({ cwinter: [] }), "cwinter")).toBeNull();
    expect(competitionSquad({ competitionSquads: { cwinter: ["p1"] } }, "cwinter")).toBeNull(); // no player list
    expect(competitionSquad({ players: "nope", competitionSquads: { cwinter: ["p1"] } }, "cwinter")).toBeNull();
    expect(competitionSquad({ players: [null, players[0], undefined], competitionSquads: { cwinter: ["p1"] } }, "cwinter")).toEqual(["p1"]);
  });

  it("competitionSquad never takes a squad from anything but a list under a real competition id", () => {
    for (const bad of ["p1", { p1: true }, 3, null, true]) expect(competitionSquad(data({ cwinter: bad }), "cwinter")).toBeNull();
    for (const bad of [null, "x", ["p1"], 7]) expect(competitionSquad({ players, competitionSquads: bad }, "cwinter")).toBeNull();
    // No competition id, no squad: an entry filed under "undefined", "null", "" or a number is never read.
    const odd = data({ undefined: ["p1"], null: ["p1"], "": ["p1"], 0: ["p1"], 7: ["p1"] });
    for (const id of [undefined, null, "", 0, 7, {}, ["cwinter"]]) expect(competitionSquad(odd, id)).toBeNull();
    expect(competitionSquad(null, "cwinter")).toBeNull();
    expect(competitionSquad(undefined, "cwinter")).toBeNull();
  });

  it("squadOf is the squad of the game's own competition; a season game is always for everyone", () => {
    const d = data({ cwinter: ["p1", "p3"], undefined: ["p1"] });
    expect(squadOf(d, winter)).toEqual(["p1", "p3"]);
    expect(squadOf(d, cup)).toBeNull();
    expect(squadOf(d, season)).toBeNull();
    expect(squadOf(d, null)).toBeNull();
    expect(squadOf(d, undefined)).toBeNull();
  });

  it("inSquad: everyone when nothing is picked, otherwise only the picked players", () => {
    const d = data({ cwinter: ["p1", "p3"] });
    expect(["p1", "p2", "p3"].map((id) => inSquad(d, winter, id))).toEqual([true, false, true]);
    expect(["p1", "p2", "p3"].map((id) => inSquad(d, season, id))).toEqual([true, true, true]);
    expect(["p1", "p2", "p3"].map((id) => inSquad(d, cup, id))).toEqual([true, true, true]);
    expect(["p1", "p2", "p3"].map((id) => inSquad(data(), winter, id))).toEqual([true, true, true]);
    // A squad nobody on the team is in any more: everyone again.
    expect(["p1", "p2", "p3"].map((id) => inSquad(data({ cwinter: ["gone"] }), winter, id))).toEqual([true, true, true]);
  });

  it("playersFor is the team's players the game is for, in the team's own order", () => {
    const d = data({ cwinter: ["p3", "p1"] });
    expect(playersFor(d, winter).map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(playersFor(d, winter)[0]).toBe(players[0]); // the player records themselves, not copies
    expect(playersFor(d, season)).toBe(players); // everyone: the list itself
    expect(playersFor(d, cup)).toBe(players);
    expect(playersFor(data({ cwinter: ["gone"] }), winter)).toBe(players);
    expect(playersFor(data({ cwinter: ["p2", "gone"] }), winter).map((p) => p.id)).toEqual(["p2"]);
  });

  it("playersFor survives a missing or broken player list", () => {
    expect(playersFor({ competitionSquads: { cwinter: ["p1"] } }, winter)).toEqual([]);
    expect(playersFor({ players: "nope", competitionSquads: { cwinter: ["p1"] } }, winter)).toEqual([]);
    expect(playersFor({ players: [null, players[0], undefined], competitionSquads: { cwinter: ["p1"] } }, winter).map((p) => p.id)).toEqual(["p1"]);
    expect(playersFor(null, winter)).toEqual([]);
    expect(playersFor(undefined, season)).toEqual([]);
  });

  // The Home card's game. Today is 2026-06-18 (pinned above).
  describe("nextFixtureFor — the next game for one family", () => {
    const up = (over) => ({ status: "upcoming", time: "09:00", ...over });
    const w1 = up({ id: "w1", round: 1, dateISO: "2026-06-20", comp: "cwinter", compName: "Winterfest" });
    const w2 = up({ id: "w2", round: 2, dateISO: "2026-06-21", comp: "cwinter", compName: "Winterfest" });
    const s7 = up({ id: "s7", round: 7, dateISO: "2026-06-27" });
    const d = { team: {}, players, fixtures: [s7, w2, w1], sessions: [], competitionSquads: { cwinter: ["p1", "p3"] } };

    it("with no players (a coach, a club admin, a guest) it is the soonest game of all", () => {
      expect(nextFixtureFor(d, []).id).toBe("w1");
      expect(nextFixtureFor(d, undefined).id).toBe("w1");
      expect(nextFixtureFor(d, null).id).toBe("w1");
      expect(nextFixtureFor(d, "p2").id).toBe("w1"); // not a list of players
      expect(nextFixtureFor(d, []).id).toBe(nextFixture(d).id);
    });

    it("a family whose child is in the squad gets the competition's game; one whose child is not gets the next game that is for them", () => {
      expect(nextFixtureFor(d, ["p1"]).id).toBe("w1");
      expect(nextFixtureFor(d, ["p2"]).id).toBe("s7"); // Alex is not going to Winterfest: both its games are skipped
      // Two children, one in the squad: the game one of them is part of.
      expect(nextFixtureFor(d, ["p2", "p3"]).id).toBe("w1");
    });

    it("falls back to the soonest game when nothing left is for any of their children", () => {
      const onlyWinter = { ...d, fixtures: [w2, w1] };
      expect(nextFixtureFor(onlyWinter, ["p2"]).id).toBe("w1");
      expect(nextFixtureFor({ ...d, fixtures: [] }, ["p2"])).toBeNull();
      expect(nextFixtureFor({ ...d, fixtures: [] }, [])).toBeNull();
    });

    it("with no squad picked every game is for everyone, so it is the soonest game for any family", () => {
      const open = { ...d, competitionSquads: {} };
      expect(nextFixtureFor(open, ["p2"]).id).toBe("w1");
      // A child who is not on the team at all is in no squad, but the season is for everyone.
      expect(nextFixtureFor(d, ["someone-else"]).id).toBe("s7");
    });

    it("keeps nextFixture's rules: played, past and carnival games are never next", () => {
      const carnival = { id: "c1", kind: "carnival", recur: "once", dateISO: "2026-06-19", title: "Winter carnival" };
      const fixtures = [
        { id: "old", round: 5, status: "upcoming", dateISO: "2026-06-06", time: "09:00" }, // date has passed
        { id: "done", round: 6, status: "played", dateISO: "2026-06-19", time: "09:00" },
        up({ id: "cg", dateISO: "2026-06-19", carnivalId: "c1" }),
        s7
      ];
      const dd = { ...d, fixtures, sessions: [carnival] };
      expect(nextFixtureFor(dd, ["p2"]).id).toBe("s7");
      expect(nextFixtureFor(dd, []).id).toBe("s7");
    });
  });
});

describe("inSideOrder — the two games of a round in wizard order", () => {
  const data = { team: { sides: ["McKay", "McKain"] }, fixtures: [] };
  const byRound = (a, b) => (a.round || 0) - (b.round || 0);
  const g = (id, round, side, over = {}) => ({ id, round, ...(side ? { side } : {}), ...over });
  const order = (list, d = data, cmp = byRound) => [...list].sort(inSideOrder(d, cmp)).map((f) => f.id);

  it("breaks a tie by team.sides, whichever game was stored first", () => {
    expect(order([g("b1", 1, "McKain"), g("a1", 1, "McKay"), g("b2", 2, "McKain"), g("a2", 2, "McKay")])).toEqual(["a1", "b1", "a2", "b2"]);
    // The list's own order always comes first: sides only settle ties.
    expect(order([g("a2", 2, "McKay"), g("b1", 1, "McKain")])).toEqual(["b1", "a2"]);
  });

  it("with kick-off order, the earlier game stays first even when it is the second side's", () => {
    const list = [g("a", 7, "McKay", { dateISO: "2026-06-21", time: "10:30" }), g("b", 7, "McKain", { dateISO: "2026-06-21", time: "09:00" }),
      g("c", 8, "McKain", { dateISO: "2026-06-28", time: "09:00" }), g("d", 8, "McKay", { dateISO: "2026-06-28", time: "09:00" })];
    expect(order(list, data, byKickOff)).toEqual(["b", "a", "d", "c"]);
  });

  it("a game with no side, or a side the team does not list, goes after the listed sides and is otherwise left alone", () => {
    expect(order([g("x", 1), g("b", 1, "McKain"), g("o", 1, "Other"), g("a", 1, "McKay")])).toEqual(["a", "b", "x", "o"]);
  });

  it("a team with no sides is ordered exactly as the list's own order says", () => {
    const list = [g("r2", 2), g("r1", 1), g("r1b", 1)];
    expect(order(list, { team: {}, fixtures: list })).toEqual(["r1", "r1b", "r2"]);
    expect(order(list, null)).toEqual(["r1", "r1b", "r2"]);
  });
});

describe("roundShort — the round where a narrow column shows it", () => {
  it("is R and the number, a named round's letters, or nothing", () => {
    expect(roundShort({ round: 7 })).toBe("R7");
    expect(roundShort({ round: null, roundName: "Semi Finals" })).toBe("SF");
    expect(roundShort({ round: 2, roundName: "Semi Finals" })).toBe("R2");
    expect(roundShort({ round: null })).toBe("");
    expect(roundShort(null)).toBe("");
  });
});

// What the squads card says once a save has been answered: nothing when what
// is stored is the pick that was sent, else why it is not. Names are made up.
describe("squadSaveNote", () => {
  const squad = [
    { id: "p1", name: "Sam S.", surname: "Smith" }, { id: "p2", name: "Alex S.", surname: "Smith" }, { id: "p3", name: "Milo P.", surname: "Park" },
    { id: "p4", name: "Kim L.", surname: "Lee" }, { id: "p5", name: "Jo" }, { id: "p6", name: "Ray T.", surname: "Tran" }
  ];
  const left = (text) => ({ text: `${text} left out. Reload to see the team as it is now.`, error: true, reload: true });

  it("says nothing when the pick is stored as sent, in any order, or was for everyone", () => {
    expect(squadSaveNote(["p1", "p2"], ["p1", "p2"], squad)).toBeNull();
    expect(squadSaveNote(["p2", "p1", "p1"], ["p1", "p2"], squad)).toBeNull();
    expect(squadSaveNote(null, null, squad)).toBeNull();
    expect(squadSaveNote(undefined, ["p1"], squad)).toBeNull();
  });

  it("nobody picked is everyone, said calmly; a pick with players in it stored as everyone means the page is out of date", () => {
    expect(squadSaveNote([], null, squad)).toEqual({ text: SQUAD_NEEDS_SOMEONE, error: false, reload: false });
    expect(squadSaveNote(["p1"], null, squad)).toEqual({ text: SQUAD_OUT_OF_DATE, error: true, reload: true });
    expect(SQUAD_NEEDS_SOMEONE).toBe("A squad needs at least one player, so everyone is in again.");
  });

  it("names whoever was left out: one, two, three, then how many more", () => {
    expect(squadSaveNote(["p1", "p3"], ["p1"], squad)).toEqual(left("Milo Park is no longer on the team and was"));
    expect(squadSaveNote(["p1", "p2", "p3"], ["p1"], squad)).toEqual(left("Alex Smith and Milo Park are no longer on the team and were"));
    expect(squadSaveNote(["p1", "p2", "p3", "p4"], ["p1"], squad)).toEqual(left("Alex Smith, Milo Park and Kim Lee are no longer on the team and were"));
    expect(squadSaveNote(["p1", "p2", "p3", "p4", "p5"], ["p1"], squad)).toEqual(left("Alex Smith, Milo Park, Kim Lee and 1 other are no longer on the team and were"));
    expect(squadSaveNote(["p1", "p2", "p3", "p4", "p5", "p6"], ["p1"], squad)).toEqual(left("Alex Smith, Milo Park, Kim Lee and 2 others are no longer on the team and were"));
    // Each once, however often the pick names them.
    expect(squadSaveNote(["p3", "p3", "p1"], ["p1"], squad)).toEqual(left("Milo Park is no longer on the team and was"));
  });

  it("counts anyone this page has no name for, rather than passing over them", () => {
    expect(squadSaveNote(["p1", "gone"], ["p1"], squad)).toEqual(left("1 player is no longer on the team and was"));
    expect(squadSaveNote(["p1", "gone", "also-gone"], ["p1"], squad)).toEqual(left("2 players are no longer on the team and were"));
    expect(squadSaveNote(["p1", "p3", "gone"], ["p1"], squad)).toEqual(left("Milo Park and 1 other are no longer on the team and were"));
    expect(squadSaveNote(["p1", "p3"], ["p1"], undefined)).toEqual(left("1 player is no longer on the team and was"));
  });

  // An answer to switches says who is on the team (onTeam), and whether a
  // switch emptied the squad. What is stored may differ from what the card
  // showed because another coach changed it since: that needs no word.
  describe("answering switches", () => {
    const team = ["p1", "p2", "p3", "p4", "p5", "p6"];
    const without = (...ids) => ({ onTeam: team.filter((id) => !ids.includes(id)) });

    it("says nothing about another coach's picks: players put in or taken out since this page was opened", () => {
      expect(squadSaveNote(["p1", "p3"], ["p2", "p3"], squad, { onTeam: team })).toBeNull();
      expect(squadSaveNote(["p1", "p3"], ["p1"], squad, { onTeam: team })).toBeNull();
      expect(squadSaveNote(["p1"], ["p1", "p2", "p3", "p4"], squad, { onTeam: team })).toBeNull();
      expect(squadSaveNote(null, null, squad, { onTeam: team })).toBeNull();
    });

    it("names the players this page had in the squad who are no longer on the team, however the squad is stored", () => {
      expect(squadSaveNote(["p1", "p3"], ["p1"], squad, without("p3"))).toEqual(left("Milo Park is no longer on the team and was"));
      expect(squadSaveNote(["p1", "p2", "p3"], ["p1"], squad, without("p2", "p3"))).toEqual(left("Alex Smith and Milo Park are no longer on the team and were"));
      // Taken out of the squad by another coach as well: still gone from the team.
      expect(squadSaveNote(["p3"], ["p2"], squad, without("p3"))).toEqual(left("Milo Park is no longer on the team and was"));
      expect(squadSaveNote(["p1", "p3"], null, squad, without("p3"))).toEqual(left("Milo Park is no longer on the team and was"));
      // A player this page shows as not going is no one's concern.
      expect(squadSaveNote(["p1"], ["p1"], squad, without("p3"))).toBeNull();
    });

    it("everyone because a switch emptied the squad: said calmly", () => {
      expect(squadSaveNote([], null, squad, { onTeam: team, emptied: true })).toEqual({ text: SQUAD_NEEDS_SOMEONE, error: false, reload: false });
      expect(squadSaveNote([], null, squad, { onTeam: team })).toEqual({ text: SQUAD_NEEDS_SOMEONE, error: false, reload: false });
      // Emptied where this page saw nobody left, but another coach had someone in it: a squad, and nothing to say.
      expect(squadSaveNote([], ["p2"], squad, { onTeam: team })).toBeNull();
    });

    it("a squad this page showed, put back to everyone elsewhere since: said calmly, never as a fault", () => {
      expect(squadSaveNote(["p1", "p2"], null, squad, { onTeam: team })).toEqual({ text: SQUAD_EVERYONE_NOW, error: false, reload: false });
      expect(SQUAD_EVERYONE_NOW).toBe("Everyone is in this squad: it was changed since this page was opened.");
    });

    it("players in the squad as stored who joined the team after this page was opened: it can't show them, so Reload", () => {
      const joined = { onTeam: [...team, "p7"] };
      const note = { text: SQUAD_NEW_PLAYERS, error: false, reload: true };
      expect(squadSaveNote([], ["p7"], squad, joined)).toEqual(note);
      expect(squadSaveNote(["p1"], ["p1", "p7"], squad, joined)).toEqual(note);
      expect(SQUAD_NEW_PLAYERS).toBe("This squad has players in it who joined the team after this page was opened. Reload to see it as it is now.");
      // One who joined but isn't in the squad changes nothing this page shows.
      expect(squadSaveNote(["p1"], ["p1"], squad, joined)).toBeNull();
    });
  });
});
