import { describe, it, expect } from "vitest";
import { preserveNarrowFields, changedKeys, undoChanges } from "@/lib/protect";

// The dashboard posts its whole in-memory copy to /api/data. Everything the
// narrow routes write (RSVPs, plans, duties, ratings) is missing from that copy if it
// landed after the page loaded, so preserveNarrowFields makes the stored
// document the source of truth for exactly those fields.

const stored = () => ({
  team: { name: "A" },
  players: [
    { id: "p1", name: "Sam", coach: { ratings: { GK: 3, DEF: 4, MID: 2, FWD: 1 }, note: "Left foot only" } },
    { id: "p2", name: "Ava" }
  ],
  fixtures: [
    {
      id: "f1", round: 1,
      availability: {
        p1: { status: "in", by: "Mum", at: 1 }, p2: { status: "out", reason: "Away", by: "Dad", at: 2 },
        p3: { status: "in", by: "Nan", at: 3 }, p4: { status: "in", by: "Mum", at: 4 },
        p5: { status: "out", reason: "Sick", by: "Dad", at: 5 }, p6: { status: "in", by: "Mum", at: 6 }
      },
      plan: { subTimes: [10, 20], assignments: [{ GK: "p1" }], updatedAt: 9 },
      record: { savedAt: 10, scoreUs: 2, scoreThem: 1, minutes: [{ pid: "p1", min: 30 }] },
      fruit: "p2", gk: "p1", jersey: "p3"
    },
    { id: "f2", round: 2 }
  ],
  sessions: [
    { id: "s1", kind: "training", availability: { "2026-09-08": { p1: { status: "in", by: "Mum", at: 7 } } } },
    { id: "s2", kind: "training" }
  ]
});

// What the coach's tab held: it loaded before any reply, then they typed in
// a score for f1.
const stale = () => ({
  team: { name: "A" },
  players: [
    { id: "p1", name: "Sam" },
    { id: "p2", name: "Ava" }
  ],
  fixtures: [
    { id: "f1", round: 1, us: 2, them: 1, availability: {}, fruit: "", gk: "p2", jersey: "" },
    { id: "f2", round: 2 }
  ],
  sessions: [
    { id: "s1", kind: "training", availability: {} },
    { id: "s2", kind: "training" }
  ]
});

describe("preserveNarrowFields", () => {
  it("keeps the six RSVPs that landed after the coach's page loaded when they save a score", () => {
    const out = preserveNarrowFields(stored(), stale());
    const f1 = out.fixtures.find((f) => f.id === "f1");
    expect(f1).toMatchObject({ us: 2, them: 1 });
    expect(Object.keys(f1.availability)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(f1.availability).toEqual(stored().fixtures[0].availability);
  });

  it("takes the fixture's plan and record from the stored document", () => {
    const out = preserveNarrowFields(stored(), stale());
    const f1 = out.fixtures.find((f) => f.id === "f1");
    expect(f1.plan).toEqual(stored().fixtures[0].plan);
    expect(f1.record).toEqual(stored().fixtures[0].record);
  });

  it("keeps the fixture's duties (fruit, gk, jersey) from the stored document — a parent's claim outlives the coach's stale copy", () => {
    const out = preserveNarrowFields(stored(), stale());
    const f1 = out.fixtures.find((f) => f.id === "f1");
    expect(f1).toMatchObject({ fruit: "p2", gk: "p1", jersey: "p3", us: 2, them: 1 });
  });

  it("drops stale duties the stored fixture no longer has, and never invents them", () => {
    const incoming = stale();
    incoming.fixtures[1] = { id: "f2", round: 2, fruit: "p1", gk: "p1", jersey: "p1" };
    const out = preserveNarrowFields(stored(), incoming);
    expect(out.fixtures.find((f) => f.id === "f2")).toEqual({ id: "f2", round: 2 });
    // A stored fixture with the duties cleared ("") wins over a stale assignment too.
    const s = stored();
    s.fixtures[0] = { ...s.fixtures[0], fruit: "", gk: "" };
    const stale2 = stale();
    stale2.fixtures[0] = { ...stale2.fixtures[0], fruit: "p1", gk: "p1" };
    const f1 = preserveNarrowFields(s, stale2).fixtures.find((f) => f.id === "f1");
    expect(f1).toMatchObject({ fruit: "", gk: "", jersey: "p3" });
  });

  it("drops a stale plan or record the stored fixture no longer has", () => {
    const incoming = stale();
    incoming.fixtures[1] = { id: "f2", round: 2, plan: { assignments: [] }, record: { scoreUs: 0 }, availability: { p9: { status: "in" } } };
    const out = preserveNarrowFields(stored(), incoming);
    const f2 = out.fixtures.find((f) => f.id === "f2");
    expect(f2).toEqual({ id: "f2", round: 2 });
  });

  it("keeps a session occurrence's availability from the stored document", () => {
    const out = preserveNarrowFields(stored(), stale());
    const s1 = out.sessions.find((s) => s.id === "s1");
    expect(s1.availability).toEqual({ "2026-09-08": { p1: { status: "in", by: "Mum", at: 7 } } });
    expect(out.sessions.find((s) => s.id === "s2")).toEqual({ id: "s2", kind: "training" });
  });

  it("keeps a player's coach block from the stored document", () => {
    const incoming = stale();
    incoming.players[1] = { id: "p2", name: "Ava", coach: { ratings: { GK: 5 }, note: "stale" } };
    const out = preserveNarrowFields(stored(), incoming);
    expect(out.players[0].coach).toEqual(stored().players[0].coach);
    expect(out.players[0].name).toBe("Sam");
    // p2 has no coach block in the store, so the stale one is not written.
    expect(out.players[1]).toEqual({ id: "p2", name: "Ava" });
  });

  it("keeps records that exist only in the incoming document exactly as sent", () => {
    const incoming = stale();
    const newFixture = { id: "f3", round: 3, availability: { p1: { status: "in" } }, plan: { assignments: [] }, fruit: "", gk: "p1" };
    const newSession = { id: "s3", kind: "training", availability: { "2026-09-09": {} } };
    const newPlayer = { id: "p3", name: "Leo", coach: { ratings: { GK: 1 }, note: "" } };
    incoming.fixtures.push(newFixture);
    incoming.sessions.push(newSession);
    incoming.players.push(newPlayer);
    const out = preserveNarrowFields(stored(), incoming);
    expect(out.fixtures.find((f) => f.id === "f3")).toEqual(newFixture);
    expect(out.sessions.find((s) => s.id === "s3")).toEqual(newSession);
    expect(out.players.find((p) => p.id === "p3")).toEqual(newPlayer);
  });

  it("honours deletions: records only in the stored document stay deleted", () => {
    const incoming = stale();
    incoming.fixtures = incoming.fixtures.filter((f) => f.id !== "f1");
    incoming.players = incoming.players.filter((p) => p.id !== "p1");
    incoming.sessions = incoming.sessions.filter((s) => s.id !== "s1");
    const out = preserveNarrowFields(stored(), incoming);
    expect(out.fixtures.map((f) => f.id)).toEqual(["f2"]);
    expect(out.players.map((p) => p.id)).toEqual(["p2"]);
    expect(out.sessions.map((s) => s.id)).toEqual(["s2"]);
  });

  it("returns the incoming document unchanged when nothing is stored yet", () => {
    const incoming = stale();
    expect(preserveNarrowFields(null, incoming)).toBe(incoming);
    expect(preserveNarrowFields(undefined, incoming)).toBe(incoming);
    expect(preserveNarrowFields("junk", incoming)).toBe(incoming);
  });

  it("never mutates either input", () => {
    const s = stored();
    const i = stale();
    const sBefore = JSON.stringify(s);
    const iBefore = JSON.stringify(i);
    const out = preserveNarrowFields(s, i);
    expect(JSON.stringify(s)).toBe(sBefore);
    expect(JSON.stringify(i)).toBe(iBefore);
    expect(out).not.toBe(i);
    expect(out.fixtures).not.toBe(i.fixtures);
  });

  it("never invents a key the stored record lacks", () => {
    const s = stored();
    s.fixtures[0] = { id: "f1", round: 1 };
    s.sessions[0] = { id: "s1", kind: "training" };
    const out = preserveNarrowFields(s, stale());
    const f1 = out.fixtures.find((f) => f.id === "f1");
    expect("availability" in f1).toBe(false);
    expect("plan" in f1).toBe(false);
    expect("record" in f1).toBe(false);
    expect("fruit" in f1).toBe(false);
    expect("gk" in f1).toBe(false);
    expect("jersey" in f1).toBe(false);
    expect("availability" in out.sessions.find((x) => x.id === "s1")).toBe(false);
    expect("coach" in out.players.find((p) => p.id === "p2")).toBe(false);
  });

  it("leaves the rest of the document alone", () => {
    const incoming = { ...stale(), team: { name: "Renamed" }, extra: 1 };
    const out = preserveNarrowFields(stored(), incoming);
    expect(out.team).toEqual({ name: "Renamed" });
    expect(out.extra).toBe(1);
  });
});

// squadi (the league page's set-up) has one writer, /api/league, which is
// also the only place a pasted link is checked. The whole-document save never
// writes the key: the stored set-up wins, and a document without one stays
// without one whatever is sent.
describe("preserveNarrowFields — the league set-up (squadi)", () => {
  const SETUP = { mode: "url", url: "https://registration.squadi.com/liveScoreSeasonFixture?x=1", org: "o", yearId: "8", comp: "c", divisionId: "1", teamId: "2" };
  const OLD = { ...SETUP, url: "https://registration.squadi.com/liveScoreSeasonFixture?old=1" };
  // What a league tab left open from before /api/league existed posts for a
  // team that never saved a set-up: the whole document plus the old hard-coded
  // default, another team's draw.
  const OLD_DEFAULT = { mode: "builder", url: "", org: "b0e92958-980b-4da0-9ec9-a9c2597b06f0", yearId: "8", comp: "58ec2bda-ceed-48f2-a33e-5b9d13cc30e8", divisionId: "10661", teamId: "110013" };

  it("keeps the stored set-up when a stale copy that never had one saves a score", () => {
    const out = preserveNarrowFields({ ...stored(), squadi: SETUP }, stale());
    expect(out.squadi).toEqual(SETUP);
    expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
  });

  it("keeps the stored set-up over a different one in the incoming copy", () => {
    expect(preserveNarrowFields({ ...stored(), squadi: SETUP }, { ...stale(), squadi: OLD }).squadi).toEqual(SETUP);
    expect(preserveNarrowFields({ ...stored(), squadi: SETUP }, { ...stale(), squadi: { mode: "url", url: "https://evil.example/x" } }).squadi).toEqual(SETUP);
  });

  it("keeps the stored set-up through the dashboard's Clear everything", () => {
    const cleared = { team: { name: "Your Team Name" }, players: [], fixtures: [], sessions: [], isSample: false };
    const out = preserveNarrowFields({ ...stored(), squadi: SETUP }, cleared);
    expect(out).toEqual({ ...cleared, squadi: SETUP });
  });

  it("a stored set-up that was saved empty still wins (empty is how a coach clears the draw)", () => {
    const empty = { mode: "url", url: "", org: "", yearId: "", comp: "", divisionId: "", teamId: "" };
    const out = preserveNarrowFields({ ...stored(), squadi: empty }, { ...stale(), squadi: OLD });
    expect(out.squadi).toEqual(empty);
  });

  it("never takes a set-up from a whole-document save: a document without one stays without one", () => {
    for (const sent of [OLD, OLD_DEFAULT, { mode: "url", url: "https://evil.example/phish" }, "junk", null]) {
      const out = preserveNarrowFields(stored(), { ...stale(), squadi: sent });
      expect("squadi" in out).toBe(false);
      // The rest of the save still goes through.
      expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
    }
    expect("squadi" in preserveNarrowFields(stored(), stale())).toBe(false);
  });

  it("the first save of a new document drops it too, and is otherwise kept exactly as sent", () => {
    const incoming = { ...stale(), squadi: OLD_DEFAULT };
    for (const nothingStored of [null, undefined, "junk", []]) {
      const out = preserveNarrowFields(nothingStored, incoming);
      expect(out).toEqual(stale());
      expect("squadi" in out).toBe(false);
    }
    // With nothing to drop, the very same object comes back.
    const plain = stale();
    expect(preserveNarrowFields(null, plain)).toBe(plain);
    expect(preserveNarrowFields([], plain)).toBe(plain);
  });

  it("does not mutate either input", () => {
    const s = { ...stored(), squadi: SETUP };
    const i = { ...stale(), squadi: OLD };
    const sBefore = JSON.stringify(s);
    const iBefore = JSON.stringify(i);
    preserveNarrowFields(s, i);
    preserveNarrowFields(stored(), i);
    preserveNarrowFields(null, i);
    expect(JSON.stringify(s)).toBe(sBefore);
    expect(JSON.stringify(i)).toBe(iBefore);
  });
});

// competitionSquads (who is in each competition's squad) has one writer too,
// /api/competition-squad.
// A dashboard tab opened before the coach picked a squad knows nothing of it,
// and would otherwise put everyone back in with its next whole-document save.
describe("preserveNarrowFields — competition squads (competitionSquads)", () => {
  const SQUADS = { cwinter: ["p1"], ccup: ["p1", "p2"] };

  it("keeps the stored squads when a stale copy that never had any saves a score", () => {
    const out = preserveNarrowFields({ ...stored(), competitionSquads: SQUADS }, stale());
    expect(out.competitionSquads).toEqual(SQUADS);
    expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
  });

  it("keeps the stored squads over different ones in the incoming copy", () => {
    for (const sent of [{ cwinter: ["p1", "p2"] }, {}, { cwinter: [] }, null, "junk"]) {
      expect(preserveNarrowFields({ ...stored(), competitionSquads: SQUADS }, { ...stale(), competitionSquads: sent }).competitionSquads).toEqual(SQUADS);
    }
  });

  it("a stored empty set of squads still wins: that is everyone back in every competition", () => {
    const out = preserveNarrowFields({ ...stored(), competitionSquads: {} }, { ...stale(), competitionSquads: { cwinter: ["p1"] } });
    expect(out.competitionSquads).toEqual({});
  });

  it("never takes squads from a whole-document save: a document without any stays without any", () => {
    for (const sent of [SQUADS, { cwinter: [] }, "junk", null]) {
      const out = preserveNarrowFields(stored(), { ...stale(), competitionSquads: sent });
      expect("competitionSquads" in out).toBe(false);
      expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
    }
    expect("competitionSquads" in preserveNarrowFields(stored(), stale())).toBe(false);
  });

  it("the first save of a new document drops them too, and is otherwise kept exactly as sent", () => {
    for (const nothingStored of [null, undefined, "junk", []]) {
      const out = preserveNarrowFields(nothingStored, { ...stale(), competitionSquads: SQUADS });
      expect(out).toEqual(stale());
      expect("competitionSquads" in out).toBe(false);
    }
  });

  it("the league set-up and the squads are kept independently of each other", () => {
    const SETUP = { mode: "url", url: "https://registration.squadi.com/liveScoreSeasonFixture?x=1", org: "o", yearId: "8", comp: "c", divisionId: "1", teamId: "2" };
    // Stored has squads but no set-up; the stale copy carries a set-up and other squads.
    let out = preserveNarrowFields({ ...stored(), competitionSquads: SQUADS }, { ...stale(), squadi: SETUP, competitionSquads: { cwinter: [] } });
    expect(out.competitionSquads).toEqual(SQUADS);
    expect("squadi" in out).toBe(false);
    // And the other way round.
    out = preserveNarrowFields({ ...stored(), squadi: SETUP }, { ...stale(), squadi: null, competitionSquads: SQUADS });
    expect(out.squadi).toEqual(SETUP);
    expect("competitionSquads" in out).toBe(false);
    // Nothing stored at all: both go.
    out = preserveNarrowFields(null, { ...stale(), squadi: SETUP, competitionSquads: SQUADS });
    expect(out).toEqual(stale());
  });

  it("does not mutate either input", () => {
    const s = { ...stored(), competitionSquads: SQUADS };
    const i = { ...stale(), competitionSquads: { cwinter: ["p2"] } };
    const sBefore = JSON.stringify(s);
    const iBefore = JSON.stringify(i);
    preserveNarrowFields(s, i);
    preserveNarrowFields(stored(), i);
    preserveNarrowFields(null, i);
    expect(JSON.stringify(s)).toBe(sBefore);
    expect(JSON.stringify(i)).toBe(iBefore);
  });
});

// The team's own settings (data.team). Those with writers of their own (Team
// settings' cards through /api/team-settings, Club admin's team form through
// /api/teams) are never taken from a whole-document save. The team's details
// are, but only those the page says its save changes (teamChanged), so a page
// opened earlier doesn't put back what another coach or Club admin changed.
describe("preserveNarrowFields — the team", () => {
  const SETTINGS = {
    parentsSee: { planBeforeKickoff: true, liveScore: false },
    matchFormat: { playersOnField: 9, hasGK: true, periods: 2, gameLength: 50 },
    rules: [{ id: "bi-period", builtin: true }],
    season: { startISO: "2027-02-01", endISO: "2027-11-30" },
    strip: "away",
    kit: { home: "sky", away: "white" },
    logo: "data:image/png;base64,AAAA",
    logoFill: 1.2,
    logoSite: "https://club.example",
    features: { fruitDuty: true, jerseyDuty: false, gkDuty: true, focus: true, suggest: true },
    suggestCoaches: ["coach@a.com"],
    sides: ["Blues", "Whites"]
  };
  // What is stored now. Since the coach's page loaded, another coach saved a
  // new staff list and WhatsApp link, and the settings above were changed on
  // Team settings' cards and in Club admin.
  const storedTeam = () => ({
    name: "Olympic FC U8 White", ageGroup: "U8", division: "K1 Central",
    whatsapp: "https://chat.whatsapp.com/new", coachPin: "1234",
    staff: [{ role: "Head coach", name: "Byron" }, { role: "Assistant coach", name: "Sam" }],
    ...SETTINGS
  });
  // What the coach's page holds: the team as it was when it loaded.
  const pageTeam = () => ({
    name: "Olympic FC U8 White", ageGroup: "U8", division: "K1 Central",
    whatsapp: "https://chat.whatsapp.com/old", coachPin: "1234",
    staff: [{ role: "Head coach", name: "Byron" }],
    parentsSee: { planBeforeKickoff: false, liveScore: true },
    matchFormat: { playersOnField: 7, hasGK: true, periods: 2, gameLength: 40 },
    rules: [],
    strip: "home",
    kit: { home: "sky", away: "navy" }
  });
  const storedDoc = () => ({ ...stored(), team: storedTeam() });
  // The page's save: the score it typed in (stale()), its team, and the list
  // of the team's keys it changes when it sends one.
  const save = (team, teamChanged) => ({ ...stale(), team, ...(teamChanged ? { teamChanged } : {}) });

  it("a save that changes nothing on the team (a score, say) leaves the team exactly as stored", () => {
    const out = preserveNarrowFields(storedDoc(), save(pageTeam(), []));
    expect(out.team).toEqual(storedTeam());
    // The score is still saved.
    expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
  });

  it("takes only the details the page says it changes, and keeps every other one as stored", () => {
    const out = preserveNarrowFields(storedDoc(), save({ ...pageTeam(), division: "K2 Central" }, ["division"]));
    expect(out.team).toEqual({ ...storedTeam(), division: "K2 Central" });
    // Two at once, one of them new to the team.
    const two = preserveNarrowFields(storedDoc(), save({ ...pageTeam(), name: "Olympic FC U8 Blue", headCoach: "Byron" }, ["name", "headCoach"]));
    expect(two.team).toEqual({ ...storedTeam(), name: "Olympic FC U8 Blue", headCoach: "Byron" });
  });

  it("removes a detail the page took off the team", () => {
    const s = storedDoc();
    s.team.headCoach = "Byron";
    const out = preserveNarrowFields(s, save(pageTeam(), ["headCoach"]));
    expect("headCoach" in out.team).toBe(false);
    expect(out.team).toEqual(storedTeam());
  });

  it("never takes a setting with a writer of its own, even when the page lists it, and a team without one stays without one", () => {
    const listed = Object.keys(SETTINGS);
    const page = { ...pageTeam(), ...Object.fromEntries(listed.map((k) => [k, "from the page"])) };
    expect(preserveNarrowFields(storedDoc(), save(page, listed)).team).toEqual(storedTeam());
    const bare = preserveNarrowFields({ ...stored(), team: { name: "A" } }, save(page, listed));
    expect(bare.team).toEqual({ name: "A" });
    for (const key of listed) expect(key in bare.team).toBe(false);
  });

  it("a page loaded before pages listed their changes: its details are taken as sent, the settings never", () => {
    const out = preserveNarrowFields(storedDoc(), save(pageTeam()));
    expect(out.team).toEqual({ ...pageTeam(), ...SETTINGS });
    // A stored team without the settings stays without them.
    const { parentsSee, matchFormat, rules, strip, kit, ...details } = pageTeam();
    const bare = preserveNarrowFields({ ...stored(), team: { name: "A" } }, save(pageTeam()));
    expect(bare.team).toEqual(details);
    for (const key of Object.keys(SETTINGS)) expect(key in bare.team).toBe(false);
  });

  it("anything sent as the list that isn't one is taken as no list", () => {
    for (const junk of ["name", { name: true }, null, 7]) {
      const out = preserveNarrowFields(storedDoc(), { ...save(pageTeam()), teamChanged: junk });
      expect(out.team).toEqual({ ...pageTeam(), ...SETTINGS });
      expect("teamChanged" in out).toBe(false);
    }
  });

  it("never stores the list, with a document stored or without one", () => {
    expect("teamChanged" in preserveNarrowFields(storedDoc(), save(pageTeam(), ["name"]))).toBe(false);
    // The first save of a new document is otherwise kept exactly as sent.
    for (const nothingStored of [null, undefined, "junk", []]) {
      const out = preserveNarrowFields(nothingStored, save(pageTeam(), ["name"]));
      expect("teamChanged" in out).toBe(false);
      expect(out).toEqual(save(pageTeam()));
    }
  });

  it("ignores entries in the list that can't be one of the team's own keys", () => {
    // A request body is parsed from JSON, which makes "__proto__" an own key.
    const body = JSON.parse(JSON.stringify(save(pageTeam(), [7, null, { k: 1 }, "__proto__", "division"])));
    body.team = JSON.parse('{"__proto__":{"polluted":true},"name":"Renamed","division":"K2 Central"}');
    const out = preserveNarrowFields(storedDoc(), body);
    expect(out.team).toEqual({ ...storedTeam(), division: "K2 Central" });
    expect(Object.getPrototypeOf(out.team)).toBe(Object.prototype);
    expect(out.team.polluted).toBeUndefined();
  });

  it("a save with a list and no team leaves the stored team as it is", () => {
    for (const team of [undefined, null, "junk", ["x"]]) {
      const body = save(team, ["name", "staff"]);
      if (team === undefined) delete body.team;
      expect(preserveNarrowFields(storedDoc(), body).team).toEqual(storedTeam());
    }
  });

  it("a stored document without a team takes the team as sent", () => {
    for (const team of [undefined, null, "junk", ["x"]]) {
      const s = { ...stored(), team };
      if (team === undefined) delete s.team;
      expect(preserveNarrowFields(s, save(pageTeam(), ["name"])).team).toEqual(pageTeam());
      expect(preserveNarrowFields(s, save(pageTeam())).team).toEqual(pageTeam());
    }
  });

  it("a save with no list whose team isn't a record, or that has none, leaves the stored team as it is", () => {
    for (const team of [undefined, null, "junk", ["x"]]) {
      const body = save(team);
      if (team === undefined) delete body.team;
      const out = preserveNarrowFields(storedDoc(), body);
      expect(out.team).toEqual(storedTeam());
      // So a second save can't then bring the settings only Club admin sets:
      // the stored team is still there to keep them from.
      const next = preserveNarrowFields(out, save({ ...pageTeam(), features: { suggest: true }, suggestCoaches: ["me@x.com"], sides: ["A", "B"] }));
      expect(next.team).toMatchObject({ features: SETTINGS.features, suggestCoaches: SETTINGS.suggestCoaches, sides: SETTINGS.sides });
    }
  });

  it("with no stored team to keep from, never takes what only Club admin sets: the features, who may use Suggest, the sides", () => {
    const page = { ...pageTeam(), features: { suggest: true }, suggestCoaches: ["me@x.com"], sides: ["A", "B"] };
    const nothingOf = (team) => {
      for (const key of ["features", "suggestCoaches", "sides"]) expect(key in team).toBe(false);
    };
    // The first save of a new document: the rest of the team as sent.
    for (const nothingStored of [null, undefined]) {
      for (const list of [undefined, ["name"]]) {
        const out = preserveNarrowFields(nothingStored, save(page, list));
        expect(out.team).toEqual(pageTeam());
        nothingOf(out.team);
        expect(out.players).toEqual(stale().players);
      }
    }
    // A stored document without a team.
    for (const team of [undefined, null, "junk", ["x"]]) {
      const s = { ...stored(), team };
      if (team === undefined) delete s.team;
      for (const list of [undefined, ["name"]]) {
        const out = preserveNarrowFields(s, save(page, list));
        expect(out.team).toEqual(pageTeam());
        nothingOf(out.team);
      }
    }
  });

  it("does not mutate either input", () => {
    const s = storedDoc();
    const withList = save({ ...pageTeam(), division: "K2 Central", headCoach: undefined }, ["division", "parentsSee", "headCoach"]);
    const without = save(pageTeam());
    const before = [s, withList, without].map((x) => JSON.stringify(x));
    const a = preserveNarrowFields(s, withList);
    const b = preserveNarrowFields(s, without);
    expect([s, withList, without].map((x) => JSON.stringify(x))).toEqual(before);
    expect("teamChanged" in withList).toBe(true);
    for (const out of [a, b]) {
      expect(out.team).not.toBe(s.team);
      expect(out.team).not.toBe(withList.team);
      expect(out.team).not.toBe(without.team);
    }
  });
});

// Team knowledge (the documents Ask reads) is written by the whole-document
// save alone. A page says which of the document's keys its save changes
// (docChanged): one that doesn't list the knowledge leaves it as stored.
describe("preserveNarrowFields — the team's knowledge", () => {
  const k1 = { id: "k1", name: "Club by-laws", text: "…" };
  const k2 = { id: "k2", name: "Training ground map", text: "…" };
  // Since the coach's page loaded (holding k1), another coach added k2.
  const storedDoc = (knowledge = [k1, k2]) => ({ ...stored(), knowledge });
  // The page's save: the score it typed in (stale()), its knowledge, and the
  // document keys it says it changes when it sends a list.
  const save = (knowledge, docChanged) => ({
    ...stale(), ...(knowledge !== undefined ? { knowledge } : {}),
    ...(docChanged ? { docChanged, teamChanged: [] } : {})
  });

  it("a save that doesn't list it (a score, say) keeps the documents stored, added and removed since", () => {
    const out = preserveNarrowFields(storedDoc(), save([k1], ["fixtures"]));
    expect(out.knowledge).toEqual([k1, k2]);
    expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
    // Removed since: it stays removed, and none stored stays none.
    expect(preserveNarrowFields(storedDoc([k2]), save([k1, k2], ["fixtures"])).knowledge).toEqual([k2]);
    const none = preserveNarrowFields(stored(), save([k1], ["fixtures"]));
    expect("knowledge" in none).toBe(false);
  });

  it("a save that lists it takes it as sent: a document added, removed, or all of them gone", () => {
    expect(preserveNarrowFields(storedDoc([k1]), save([k1, k2], ["knowledge"])).knowledge).toEqual([k1, k2]);
    expect(preserveNarrowFields(storedDoc(), save([k2], ["knowledge"])).knowledge).toEqual([k2]);
    const gone = preserveNarrowFields(storedDoc(), save(undefined, ["knowledge", "players", "fixtures"]));
    expect("knowledge" in gone).toBe(false);
  });

  it("a page loaded before pages listed their changes: taken as sent", () => {
    expect(preserveNarrowFields(storedDoc(), save([k1])).knowledge).toEqual([k1]);
    expect("knowledge" in preserveNarrowFields(storedDoc(), save(undefined))).toBe(false);
    // Anything sent as the list that isn't one is taken as no list.
    for (const junk of ["knowledge", { knowledge: true }, null, 7]) {
      expect(preserveNarrowFields(storedDoc(), { ...save([k1]), docChanged: junk }).knowledge).toEqual([k1]);
    }
  });

  it("the list keeps nothing else: the rest of the save is taken as before", () => {
    const out = preserveNarrowFields(storedDoc(), save([k1], []));
    expect(out.knowledge).toEqual([k1, k2]);
    expect(out.players.map((p) => p.name)).toEqual(["Sam", "Ava"]);
    expect(out.fixtures.find((f) => f.id === "f1")).toMatchObject({ us: 2, them: 1 });
    expect(out.sessions).toHaveLength(2);
  });

  it("never stores the list, with a document stored or without one", () => {
    const out = preserveNarrowFields(storedDoc(), save([k1], ["knowledge"]));
    expect("docChanged" in out).toBe(false);
    expect("teamChanged" in out).toBe(false);
    for (const nothingStored of [null, undefined, "junk", []]) {
      const first = preserveNarrowFields(nothingStored, save([k1], ["knowledge"]));
      expect("docChanged" in first).toBe(false);
      expect(first).toEqual(save([k1]));
    }
  });

  it("is the list changedKeys gives: a page's score keeps another coach's document, its own paste goes in", () => {
    const loaded = { ...stale(), knowledge: [k1] };
    const scored = { ...loaded, fixtures: loaded.fixtures.map((f) => (f.id === "f2" ? { ...f, us: 1, them: 0 } : f)) };
    const a = preserveNarrowFields(storedDoc(), { ...scored, docChanged: changedKeys(loaded, scored) });
    expect(a.knowledge).toEqual([k1, k2]);
    const k3 = { id: "k3", name: "Kit list", text: "…" };
    const pasted = { ...loaded, knowledge: [k1, k3] };
    const b = preserveNarrowFields(storedDoc(), { ...pasted, docChanged: changedKeys(loaded, pasted) });
    expect(b.knowledge).toEqual([k1, k3]);
  });

  it("does not mutate either input", () => {
    const s = storedDoc();
    const body = save([k1], ["fixtures"]);
    const before = [s, body].map((x) => JSON.stringify(x));
    preserveNarrowFields(s, body);
    expect([s, body].map((x) => JSON.stringify(x))).toEqual(before);
    expect("docChanged" in body).toBe(true);
  });
});

describe("changedKeys", () => {
  const team = { name: "A", ageGroup: "U8", staff: [{ role: "Head coach", name: "Byron" }], parentsSee: { liveScore: true } };

  it("lists nothing for the same team, or the team rebuilt with the same values", () => {
    expect(changedKeys(team, team)).toEqual([]);
    expect(changedKeys(team, JSON.parse(JSON.stringify(team)))).toEqual([]);
    // As JSON sees it: a key set to undefined is not there.
    expect(changedKeys({ ...team, gone: undefined }, team)).toEqual([]);
  });

  it("lists the keys changed, added and removed", () => {
    const after = { ...team, name: "B", staff: [...team.staff, { role: "Assistant coach", name: "Sam" }], whatsapp: "https://chat.whatsapp.com/x" };
    delete after.ageGroup;
    expect(changedKeys(team, after).sort()).toEqual(["ageGroup", "name", "staff", "whatsapp"]);
  });

  it("takes a team that isn't a record as an empty one", () => {
    for (const nothing of [undefined, null, "junk", ["x"]]) {
      expect(changedKeys(nothing, team).sort()).toEqual(Object.keys(team).sort());
      expect(changedKeys(team, nothing).sort()).toEqual(Object.keys(team).sort());
      expect(changedKeys(nothing, nothing)).toEqual([]);
    }
  });

  it("is the list preserveNarrowFields takes: the page's change goes in, another coach's stays", () => {
    const loaded = { name: "A", division: "K1", staff: [{ role: "Head coach", name: "Byron" }] };
    const storedNow = { ...loaded, staff: [...loaded.staff, { role: "Assistant coach", name: "Sam" }] };
    const edited = { ...loaded, division: "K2" };
    const out = preserveNarrowFields({ ...stored(), team: storedNow }, { ...stale(), team: edited, teamChanged: changedKeys(loaded, edited) });
    expect(out.team).toEqual({ ...storedNow, division: "K2" });
  });
});

// A failed save is undone on the page: only what it changed, and only where
// the page still shows what it sent (components/Dashboard.jsx persist).
describe("undoChanges", () => {
  const before = () => ({
    team: { name: "Test FC", division: "K1", whatsapp: "https://chat.whatsapp.com/a" },
    fixtures: [{ id: "f1" }],
    knowledge: [{ id: "k1" }]
  });
  // A save that renamed the team and took the WhatsApp link off it.
  const renamed = (doc) => {
    const team = { ...doc.team, name: "Renamed FC" };
    delete team.whatsapp;
    return { ...doc, team };
  };

  it("puts back what the save changed, a key it removed included", () => {
    const was = before(), sent = renamed(was);
    const out = undoChanges(sent, was, sent, changedKeys(was, sent), changedKeys(was.team, sent.team));
    expect(out).toEqual(before());
  });

  it("leaves what has changed since: a later save's change, and a detail changed again", () => {
    const was = before(), sent = renamed(was);
    const docChanged = changedKeys(was, sent), teamChanged = changedKeys(was.team, sent.team);
    // While it was out: a document pasted, the division changed and saved.
    const now = { ...sent, knowledge: [{ id: "k1" }, { id: "k2" }], team: { ...sent.team, division: "K2" } };
    expect(undoChanges(now, was, sent, docChanged, teamChanged)).toEqual({
      ...before(), knowledge: [{ id: "k1" }, { id: "k2" }], team: { ...before().team, division: "K2" }
    });
    // The name changed again since this save was sent: that one is kept.
    const again = { ...sent, team: { ...sent.team, name: "Third FC" } };
    expect(undoChanges(again, was, sent, docChanged, teamChanged).team).toEqual({ ...before().team, name: "Third FC" });
  });

  it("puts back a whole key the page still shows as it was sent, and leaves one changed since", () => {
    const was = before();
    const sent = { ...was, fixtures: [{ id: "f1", us: 2, them: 1 }] };
    const docChanged = changedKeys(was, sent);
    expect(docChanged).toEqual(["fixtures"]);
    expect(undoChanges(sent, was, sent, docChanged, []).fixtures).toEqual([{ id: "f1" }]);
    const later = { ...sent, fixtures: [{ id: "f1", us: 3, them: 1 }] };
    expect(undoChanges(later, was, sent, docChanged, []).fixtures).toEqual([{ id: "f1", us: 3, them: 1 }]);
  });

  it("two saves out at once that both fail leave the page as it was, in either order", () => {
    const was = before();
    const a = renamed(was); // Save team details
    const b = { ...a, knowledge: [{ id: "k1" }, { id: "k2" }] }; // a document pasted while it was out
    const undoA = (now) => undoChanges(now, was, a, changedKeys(was, a), changedKeys(was.team, a.team));
    const undoB = (now) => undoChanges(now, a, b, changedKeys(a, b), changedKeys(a.team, b.team));
    expect(undoB(undoA(b))).toEqual(before());
    expect(undoA(undoB(b))).toEqual(before());
    // One goes through: the page shows that one.
    expect(undoB(b)).toEqual(a);
    expect(undoA(b)).toEqual({ ...b, team: before().team });
  });

  it("does not mutate its inputs, and takes a page with no document as the one before", () => {
    const was = before(), sent = renamed(was);
    const now = { ...sent, team: { ...sent.team } };
    const snapshot = [was, sent, now].map((x) => JSON.stringify(x));
    undoChanges(now, was, sent, changedKeys(was, sent), changedKeys(was.team, sent.team));
    expect([was, sent, now].map((x) => JSON.stringify(x))).toEqual(snapshot);
    expect(undoChanges(null, was, sent, ["team"], ["name"])).toBe(was);
  });
});

// Suggest calls the model the site's owner pays for. Only the super admin's
// team setup (/api/teams) switches it on and says which coaches may use it, so
// a coach's whole-document save can't change either: not by a request made
// by hand, and not from a tab opened before the super admin changed it. (No
// whole-document save changes any of the features: the team setup writes them.)
describe("Suggest stays the super admin's", () => {
  const withTeam = (team) => ({ ...stored(), team: { name: "A", ...team } });
  const ON = { features: { suggest: true, gkDuty: true }, suggestCoaches: ["dee@a.com"] };

  it("a coach's save can't switch it on, or tick themself for it", () => {
    const out = preserveNarrowFields(withTeam({ features: { suggest: false, gkDuty: true } }),
      withTeam({ features: { suggest: true, gkDuty: false }, suggestCoaches: ["coach@a.com"] }));
    // The other switches stay as stored too.
    expect(out.team).toEqual({ name: "A", features: { suggest: false, gkDuty: true } });
  });

  it("a tab opened before it was switched on can't switch it off again, or untick anyone", () => {
    let out = preserveNarrowFields(withTeam(ON), withTeam({ features: { suggest: false, gkDuty: true }, suggestCoaches: [] }));
    expect(out.team).toEqual({ name: "A", ...ON });
    // Nor by leaving the settings out altogether.
    out = preserveNarrowFields(withTeam(ON), withTeam({}));
    expect(out.team).toEqual({ name: "A", ...ON });
  });

  it("the first save of a new document never brings Suggest with it", () => {
    const incoming = withTeam({ features: { suggest: true, focus: true }, suggestCoaches: ["coach@a.com"] });
    const out = preserveNarrowFields(null, incoming);
    // Nor the other features: with none stored, the team has the defaults.
    expect(out.team).toEqual({ name: "A" });
    expect(incoming.team.features.suggest).toBe(true); // not mutated
  });

  it("a save that carries Suggest as it is stored comes back as it was sent", () => {
    const incoming = withTeam(ON);
    const out = preserveNarrowFields(withTeam(ON), incoming);
    expect(out.team).toEqual(incoming.team);
  });
});

// unity (the Unity Trophy's games and results) has one writer too, /api/unity.
describe("preserveNarrowFields — the Unity Trophy (unity)", () => {
  const UNITY = { days: [{ id: "u20270112-abcde", dateISO: "2027-01-12", rounds: [{ games: [{ a: ["p1"], b: ["p2"] }] }], results: { "0_0": "A" } }] };

  it("keeps the stored games and results when a stale copy saves a score, whatever it sends", () => {
    expect(preserveNarrowFields({ ...stored(), unity: UNITY }, stale()).unity).toEqual(UNITY);
    for (const sent of [{ days: [] }, null, "junk"]) {
      expect(preserveNarrowFields({ ...stored(), unity: UNITY }, { ...stale(), unity: sent }).unity).toEqual(UNITY);
    }
  });

  it("a whole-document save never starts one: a team with none stays without", () => {
    expect("unity" in preserveNarrowFields(stored(), { ...stale(), unity: UNITY })).toBe(false);
    expect("unity" in preserveNarrowFields(null, { ...stale(), unity: UNITY })).toBe(false);
  });
});
