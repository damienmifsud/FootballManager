import { describe, it, expect } from "vitest";
import { preserveNarrowFields } from "@/lib/protect";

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

// Suggest calls the model the site's owner pays for. Only the super admin's
// team setup (/api/teams) switches it on and says which coaches may use it, so
// a coach's whole-document save can't change either: not by a request made
// by hand, and not from a tab opened before the super admin changed it.
describe("Suggest stays the super admin's", () => {
  const withTeam = (team) => ({ ...stored(), team: { name: "A", ...team } });
  const ON = { features: { suggest: true, gkDuty: true }, suggestCoaches: ["dee@a.com"] };

  it("a coach's save can't switch it on, or tick themself for it", () => {
    const out = preserveNarrowFields(withTeam({ features: { suggest: false, gkDuty: true } }),
      withTeam({ features: { suggest: true, gkDuty: false }, suggestCoaches: ["coach@a.com"] }));
    // The other switches are as sent.
    expect(out.team).toEqual({ name: "A", features: { suggest: false, gkDuty: false } });
  });

  it("a tab opened before it was switched on can't switch it off again, or untick anyone", () => {
    let out = preserveNarrowFields(withTeam(ON), withTeam({ features: { suggest: false, gkDuty: true }, suggestCoaches: [] }));
    expect(out.team).toEqual({ name: "A", ...ON });
    // Nor by leaving the settings out altogether.
    out = preserveNarrowFields(withTeam(ON), withTeam({}));
    expect(out.team).toEqual({ name: "A", features: { suggest: true }, suggestCoaches: ["dee@a.com"] });
  });

  it("the first save of a new document never brings Suggest with it", () => {
    const incoming = withTeam({ features: { suggest: true, focus: true }, suggestCoaches: ["coach@a.com"] });
    const out = preserveNarrowFields(null, incoming);
    expect(out.team).toEqual({ name: "A", features: { focus: true } });
    expect(incoming.team.features.suggest).toBe(true); // not mutated
  });

  it("a save that carries Suggest as it is stored comes back as it was sent", () => {
    const incoming = withTeam(ON);
    const out = preserveNarrowFields(withTeam(ON), incoming);
    expect(out.team).toBe(incoming.team);
  });
});
