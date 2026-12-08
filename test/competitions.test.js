import { describe, it, expect } from "vitest";
import { sanitizeSquadiIds, squadiReady, sanitizeCompetitions, squadiSources, squadiFeeds, knownCompetitions, sanitizeSquad, MAX_COMPETITIONS, competitionsError, driblSources, websiteLink, websiteLinkProblem, websiteLinksError, LINK_MAX, NOT_A_WEBSITE_LINK, LINK_TOO_LONG, majestriSources, drawLinks, seasonNameOf, sanitizeSeasonName } from "@/lib/competitions";
import { sanitizeGround, GROUND_MAX, sanitizeCompFormat, formatWords, competitionFormats, withCompetitionFormats, withoutCompetitionFormats } from "@/lib/competitions";
import { applySquadChanges } from "@/lib/competitions";
import { NOT_A_DRIBL_REQUEST, ONE_SOURCE } from "@/lib/dribl";

// lib/competitions: a team's competitions beyond its season (a winter
// tournament, an invitational league). Each has a permanent id, a name and,
// once its draw is published, Squadi ids. /api/teams stores them through
// sanitizeCompetitions; /api/sync asks squadiSources what to pull.

// Ids are made by the caller (the route uses random ones); a counter here.
const counter = () => { let n = 0; return () => `cnew${++n}`; };

describe("sanitizeSquadiIds", () => {
  it("keeps the three ids as two trimmed strings and a number", () => {
    expect(sanitizeSquadiIds({ competitionId: " 1439 ", divisionId: 10661, teamId: "110013" })).toEqual({ competitionId: "1439", divisionId: "10661", teamId: 110013 });
    expect(sanitizeSquadiIds({ competitionId: "1439", divisionId: "10661", teamId: 110013, extra: "x" })).toEqual({ competitionId: "1439", divisionId: "10661", teamId: 110013 });
  });

  it("keeps a half-filled set as it is (the rest comes later)", () => {
    expect(sanitizeSquadiIds({ competitionId: "1500" })).toEqual({ competitionId: "1500", divisionId: "", teamId: 0 });
    expect(sanitizeSquadiIds({ teamId: "42" })).toEqual({ competitionId: "", divisionId: "", teamId: 42 });
  });

  it("is null when nothing was entered", () => {
    for (const input of [undefined, null, {}, { competitionId: "", divisionId: "  ", teamId: "" }, { teamId: "abc" }, "1439", 7, []]) {
      expect(sanitizeSquadiIds(input)).toBeNull();
    }
  });
});

describe("squadiReady", () => {
  it("needs all three ids", () => {
    expect(squadiReady({ competitionId: "1", divisionId: "2", teamId: 3 })).toBe(true);
    expect(squadiReady({ competitionId: "1", divisionId: "2", teamId: 0 })).toBe(false);
    expect(squadiReady({ competitionId: "1", divisionId: "", teamId: 3 })).toBe(false);
    expect(squadiReady({ competitionId: "", divisionId: "2", teamId: 3 })).toBe(false);
    expect(squadiReady(null)).toBe(false);
    expect(squadiReady(undefined)).toBe(false);
  });
});

describe("sanitizeCompetitions", () => {
  it("gives each new row an id and keeps its name and ids", () => {
    const out = sanitizeCompetitions([
      { name: "  Winterfest ", squadi: { competitionId: "1750", divisionId: "20001", teamId: "300123" } },
      { name: "Premier Invitational" }
    ], counter());
    expect(out).toEqual([
      { id: "cnew1", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } },
      { id: "cnew2", name: "Premier Invitational" }
    ]);
  });

  it("a competition whose draw is not published yet is kept with just its name", () => {
    const out = sanitizeCompetitions([{ name: "Winterfest", squadi: { competitionId: "", divisionId: "", teamId: "" } }], counter());
    expect(out).toEqual([{ id: "cnew1", name: "Winterfest" }]);
    expect("squadi" in out[0]).toBe(false);
  });

  it("keeps the id a row came with, so a rename or new ids never orphan its games", () => {
    const out = sanitizeCompetitions([
      { id: "c1a2b3c4d", name: "Winterfest 2027", squadi: { competitionId: "1900", divisionId: "22000", teamId: 400000 } },
      { id: "c5e6f7a8b", name: "Premier Invitational" }
    ], counter());
    expect(out.map((c) => c.id)).toEqual(["c1a2b3c4d", "c5e6f7a8b"]);
    expect(out[0]).toMatchObject({ name: "Winterfest 2027", squadi: { competitionId: "1900" } });
  });

  it("replaces an id that is missing, malformed or already used", () => {
    const out = sanitizeCompetitions([
      { id: "same", name: "A" },
      { id: "same", name: "B" },
      { id: "Not An Id!", name: "C" },
      { id: 42, name: "D" },
      { id: "x", name: "E" } // too short
    ], counter());
    expect(out.map((c) => c.id)).toEqual(["same", "cnew1", "cnew2", "cnew3", "cnew4"]);
    expect(new Set(out.map((c) => c.id)).size).toBe(5);
  });

  it("never reuses an id the maker hands out twice, and drops the row if it cannot get one", () => {
    let n = 0;
    const sticky = () => (++n < 3 ? "cdup" : "cfresh");
    expect(sanitizeCompetitions([{ name: "A" }, { name: "B" }], sticky).map((c) => c.id)).toEqual(["cdup", "cfresh"]);
    // A maker that only ever returns something unusable: the row is dropped, not stored without an id.
    expect(sanitizeCompetitions([{ name: "A" }], () => "NOT VALID")).toEqual([]);
  });

  it("drops rows nobody filled in and anything that is not a row", () => {
    const out = sanitizeCompetitions([
      { name: "", squadi: { competitionId: "", divisionId: "", teamId: "" } },
      { name: "   " }, {}, null, "Winterfest", 7, ["x"],
      { name: "Real" }
    ], counter());
    expect(out).toEqual([{ id: "cnew1", name: "Real" }]);
  });

  it("names a row that has ids but no name by its place", () => {
    const out = sanitizeCompetitions([{ name: "First" }, { squadi: { competitionId: "9", divisionId: "8", teamId: 7 } }], counter());
    expect(out[1]).toEqual({ id: "cnew2", name: "Competition 2", squadi: { competitionId: "9", divisionId: "8", teamId: 7 } });
  });

  it("caps the name and the list, keeps the order, and stores only the known keys", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Comp ${i + 1}`, secret: "x", players: ["p1"] }));
    const out = sanitizeCompetitions(many, counter());
    expect(out).toHaveLength(MAX_COMPETITIONS);
    expect(MAX_COMPETITIONS).toBe(8);
    expect(out.map((c) => c.name)).toEqual(many.slice(0, 8).map((c) => c.name));
    expect(Object.keys(out[0])).toEqual(["id", "name"]);
    expect(sanitizeCompetitions([{ name: "x".repeat(100) }], counter())[0].name).toHaveLength(40);
  });

  it("is an empty list for anything that is not a list, and never mutates its input", () => {
    for (const input of [undefined, null, "Winterfest", 7, {}, { 0: { name: "A" } }]) expect(sanitizeCompetitions(input, counter())).toEqual([]);
    const input = [{ id: "ckeep", name: " A ", squadi: { competitionId: " 1 ", divisionId: "2", teamId: "3" } }];
    const before = JSON.stringify(input);
    sanitizeCompetitions(input, counter());
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("squadiFeeds — the season's one or two feeds", () => {
  it("is the one definition, whichever module it is imported from", async () => {
    const competitions = await import("@/lib/competitions");
    expect(typeof competitions.squadiFeeds).toBe("function");
    expect(competitions.squadiFeeds({ squadi: { competitionId: " 1 ", divisionId: "2", teamId: "3" } })).toEqual([{ competitionId: "1", divisionId: "2", teamId: 3 }]);
    expect(competitions.squadiFeeds({})).toEqual([]);
  });
});

describe("squadiSources", () => {
  const SEASON = { competitionId: "1439", divisionId: "10661", teamId: 110013 };
  const WINTER = { competitionId: "1750", divisionId: "20001", teamId: 300123 };

  it("the season first, then every other competition whose ids are complete", () => {
    const team = { slug: "a", squadi: SEASON, competitions: [
      { id: "c1", name: "Winterfest", squadi: WINTER },
      { id: "c2", name: "Premier Invitational" }, // not published yet
      { id: "c3", name: "Half", squadi: { competitionId: "5", divisionId: "", teamId: 0 } }
    ] };
    expect(squadiSources(team)).toEqual([
      { comp: null, squadi: SEASON },
      { comp: { id: "c1", name: "Winterfest" }, squadi: WINTER }
    ]);
  });

  it("a team with only its season has one source, as it always did", () => {
    expect(squadiSources({ slug: "a", squadi: SEASON })).toEqual([{ comp: null, squadi: SEASON }]);
    // The season is attempted as soon as it has a competition id (a half-filled one is reported, not skipped).
    expect(squadiSources({ squadi: { competitionId: "1", divisionId: "", teamId: 0 } })).toHaveLength(1);
  });

  it("a two-team squad's season is two sources, each with its side, ahead of any other competition", () => {
    const REDS = { label: "Reds", competitionId: "1844", divisionId: "12962", teamId: 133944 };
    const BLUES = { label: "Blues", competitionId: "1844", divisionId: "12960", teamId: 133943 };
    const team = { slug: "u9", squadi: [REDS, BLUES], competitions: [{ id: "c1", name: "Winterfest", squadi: WINTER }] };
    expect(squadiSources(team)).toEqual([
      { comp: null, side: "Reds", squadi: REDS },
      { comp: null, side: "Blues", squadi: BLUES },
      { comp: { id: "c1", name: "Winterfest" }, squadi: WINTER }
    ]);
    // Ids are tidied on the way (strings trimmed, the team id a number), as the registry keeps them.
    expect(squadiSources({ squadi: [{ ...REDS, label: " Reds ", teamId: "133944" }, BLUES] })[0]).toEqual({ comp: null, side: "Reds", squadi: REDS });
  });

  it("a pair with one row filled in is a single season source with no side", () => {
    const one = { competitionId: "1844", divisionId: "12962", teamId: 133944 };
    expect(squadiSources({ squadi: [{ label: "Reds", ...one }, { label: "", competitionId: "", divisionId: "", teamId: "" }] })).toEqual([{ comp: null, squadi: one }]);
    expect(squadiSources({ squadi: [] })).toEqual([]);
  });

  it("the same draw entered for both sides is one source: it would otherwise retag its games on every run", () => {
    const REDS = { label: "Reds", competitionId: "1844", divisionId: "12962", teamId: 133944 };
    const out = squadiSources({ squadi: [REDS, { ...REDS, label: "Blues" }], competitions: [{ id: "c1", name: "Copy", squadi: { competitionId: "1844", divisionId: "12962", teamId: 133944 } }] });
    expect(out).toEqual([{ comp: null, side: "Reds", squadi: REDS }]);
  });

  it("another competition can be the only source: the season's draw is not out yet", () => {
    expect(squadiSources({ slug: "a", competitions: [{ id: "c1", name: "Winterfest", squadi: WINTER }] }))
      .toEqual([{ comp: { id: "c1", name: "Winterfest" }, squadi: WINTER }]);
  });

  it("nothing to pull when no draw has its ids, or the entry is malformed", () => {
    expect(squadiSources({ slug: "a" })).toEqual([]);
    expect(squadiSources({ slug: "a", squadi: {}, competitions: [{ id: "c1", name: "W" }] })).toEqual([]);
    expect(squadiSources({ competitions: "Winterfest" })).toEqual([]);
    expect(squadiSources({ competitions: [null, "x", { name: "No id", squadi: WINTER }, { id: "", name: "Blank id", squadi: WINTER }] })).toEqual([]);
    expect(squadiSources(null)).toEqual([]);
    expect(squadiSources(undefined)).toEqual([]);
  });

  it("one draw is one source: the same three ids listed twice are pulled once, by whoever lists them first", () => {
    // The season's ids copied into a competition row: the games stay the season's.
    expect(squadiSources({ squadi: SEASON, competitions: [{ id: "c1", name: "Copy", squadi: { ...SEASON } }] })).toEqual([{ comp: null, squadi: SEASON }]);
    // The same ids as strings and numbers are the same draw.
    expect(squadiSources({ squadi: SEASON, competitions: [{ id: "c1", name: "Copy", squadi: { competitionId: " 1439", divisionId: "10661", teamId: "110013" } }] })).toHaveLength(1);
    // Two competition rows with one draw: the first keeps it.
    const twice = squadiSources({ competitions: [{ id: "c1", name: "Winterfest", squadi: WINTER }, { id: "c2", name: "Winterfest again", squadi: { ...WINTER } }] });
    expect(twice.map((x) => x.comp.id)).toEqual(["c1"]);
    // Sharing a competition and division with another team id is a different draw.
    expect(squadiSources({ squadi: SEASON, competitions: [{ id: "c1", name: "Other team", squadi: { ...SEASON, teamId: 110012 } }] })).toHaveLength(2);
  });

  it("falls back to a plain label when a stored entry has no name", () => {
    expect(squadiSources({ competitions: [{ id: "c1", squadi: WINTER }] })[0].comp).toEqual({ id: "c1", name: "Competition" });
  });
});

// ---- Squads ----------------------------------------------------------------
// A competition's squad is the coach's pick of who is going to it
// (data.competitionSquads[competitionId]); /api/competition-squad lists a team's competitions with
// knownCompetitions and stores a pick through sanitizeSquad.

describe("knownCompetitions", () => {
  const team = { slug: "a", competitions: [{ id: "c1", name: "Winterfest", squadi: { competitionId: "1", divisionId: "2", teamId: 3 } }, { id: "c2", name: "Premier Invitational" }] };

  it("the registry's competitions in order, with or without a draw yet, and nothing but id and name", () => {
    expect(knownCompetitions(team, { fixtures: [] })).toEqual([{ id: "c1", name: "Winterfest" }, { id: "c2", name: "Premier Invitational" }]);
    // The document is not needed to know them.
    expect(knownCompetitions(team, null)).toEqual([{ id: "c1", name: "Winterfest" }, { id: "c2", name: "Premier Invitational" }]);
    expect(knownCompetitions(team, undefined)).toHaveLength(2);
  });

  it("a competition that only survives on the team's games is still known, after the registry's, once", () => {
    const data = { fixtures: [
      { id: "f1", round: 1 }, // a season game adds nothing
      { id: "f2", comp: "cold", compName: "Summer Cup" },
      { id: "f3", comp: "cold", compName: "Summer Cup (renamed)" },
      { id: "f4", comp: "c1", compName: "Winterfest as the game remembers it" }
    ] };
    expect(knownCompetitions(team, data)).toEqual([
      { id: "c1", name: "Winterfest" }, // the registry's name wins
      { id: "c2", name: "Premier Invitational" },
      { id: "cold", name: "Summer Cup" } // the first game's name
    ]);
    // With no registry list at all, the games are all there is to go on.
    expect(knownCompetitions({ slug: "a" }, data)).toEqual([{ id: "cold", name: "Summer Cup" }, { id: "c1", name: "Winterfest as the game remembers it" }]);
    expect(knownCompetitions(null, data)).toHaveLength(2);
  });

  it("falls back to a plain label for an unnamed competition, and skips anything without a usable id", () => {
    expect(knownCompetitions({ competitions: [{ id: "c1" }, { id: "c2", name: "" }] }, null)).toEqual([{ id: "c1", name: "Competition" }, { id: "c2", name: "Competition" }]);
    expect(knownCompetitions(null, { fixtures: [{ comp: "cx" }, { comp: "cy", compName: "   " }, { comp: "cz", compName: 7 }] }))
      .toEqual([{ id: "cx", name: "Competition" }, { id: "cy", name: "Competition" }, { id: "cz", name: "7" }]);
    const junk = { competitions: [null, "c9", { name: "No id" }, { id: "", name: "Blank" }, { id: 5, name: "Number" }, { id: "c1", name: "Kept" }, { id: "c1", name: "Repeat" }] };
    expect(knownCompetitions(junk, { fixtures: [null, "x", { comp: "" }, { comp: 5 }, { compName: "Name only" }] })).toEqual([{ id: "c1", name: "Kept" }]);
    expect(knownCompetitions({ competitions: "Winterfest" }, { fixtures: "nope" })).toEqual([]);
    expect(knownCompetitions(null, null)).toEqual([]);
    expect(knownCompetitions(undefined, undefined)).toEqual([]);
  });
});

describe("sanitizeSquad", () => {
  const players = [{ id: "p1", name: "Sam" }, { id: "p2", name: "Alex" }, { id: "p3", name: "Kim" }];

  it("null means everyone, and comes back as null", () => {
    expect(sanitizeSquad(null, players)).toBeNull();
    expect(sanitizeSquad(undefined, players)).toBeNull();
  });

  it("a list is cut to the team's own players, each once, in the team's order", () => {
    expect(sanitizeSquad(["p3", "p1"], players)).toEqual(["p1", "p3"]);
    expect(sanitizeSquad(["p2", "p2", "p2"], players)).toEqual(["p2"]);
    expect(sanitizeSquad(["p1", "p2", "p3"], players)).toEqual(["p1", "p2", "p3"]);
    // A player who is not on this team (another team's id, a deleted player) is dropped.
    expect(sanitizeSquad(["p1", "other-team-player", "gone"], players)).toEqual(["p1"]);
    // Only strings are ids: nothing is coerced into matching one.
    expect(sanitizeSquad([1, null, { id: "p1" }, ["p2"], true, "p3"], [{ id: 1 }, ...players])).toEqual(["p3"]);
  });

  it("a list that leaves nobody is everyone: a competition is never for no one", () => {
    expect(sanitizeSquad([], players)).toBeNull();
    expect(sanitizeSquad(["gone"], players)).toBeNull();
    expect(sanitizeSquad([7, null], players)).toBeNull();
    expect(sanitizeSquad(["p1"], [])).toBeNull();
    expect(sanitizeSquad(["p1"], undefined)).toBeNull();
    expect(sanitizeSquad(["p1"], "nope")).toBeNull();
    expect(sanitizeSquad(["p1"], [null, undefined, players[0]])).toEqual(["p1"]);
  });

  it("anything that is neither a list nor null is not a squad", () => {
    for (const bad of ["p1", "everyone", 0, 3, true, false, {}, { p1: true }, { length: 1, 0: "p1" }]) expect(sanitizeSquad(bad, players)).toBeUndefined();
  });

  it("never changes what it was given", () => {
    const sent = ["p3", "p1", "p3"];
    sanitizeSquad(sent, players);
    expect(sent).toEqual(["p3", "p1", "p3"]);
    expect(players.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });
});

// The squads card sends the switches a coach flipped, and the route puts them
// over the squad as stored, so another coach's picks since the page was opened
// stand.
describe("applySquadChanges", () => {
  const players = [{ id: "p1", name: "Sam" }, { id: "p2", name: "Alex" }, { id: "p3", name: "Kim" }, { id: "p4", name: "Jo" }];
  const apply = (stored, ...changes) => applySquadChanges(stored, changes, players);
  const on = (id) => ({ player: id, in: true });
  const off = (id) => ({ player: id, in: false });
  const squad = (playerIds, extra = {}) => ({ playerIds, emptied: false, stale: false, ...extra });

  it("puts a player in or takes one out of the squad as stored, leaving the rest as they are, in the team's order", () => {
    expect(apply(["p3", "p1"], on("p2"))).toEqual(squad(["p1", "p2", "p3"]));
    expect(apply(["p1", "p2", "p3"], off("p2"))).toEqual(squad(["p1", "p3"]));
    // In the order flipped: in, out and in again.
    expect(apply(["p1"], on("p2"), off("p1"), on("p4"), off("p2"), on("p1"))).toEqual(squad(["p1", "p4"]));
    // Again, the same: nothing more.
    expect(apply(["p1", "p2"], on("p2"), on("p2"))).toEqual(squad(["p1", "p2"]));
    expect(apply(["p1", "p2"], off("p3"))).toEqual(squad(["p1", "p2"]));
  });

  it("everyone in: a player taken out leaves every other player in; one put in changes nothing", () => {
    expect(apply(undefined, off("p2"))).toEqual(squad(["p1", "p3", "p4"]));
    expect(apply(null, off("p2"), off("p4"))).toEqual(squad(["p1", "p3"]));
    expect(apply(undefined, on("p2"))).toEqual(squad(null));
  });

  it("Everyone on is everyone; Everyone off keeps a squad already picked, or starts one with every player", () => {
    expect(apply(["p1", "p2"], { everyone: true })).toEqual(squad(null));
    expect(apply(["p1", "p2"], { everyone: false })).toEqual(squad(["p1", "p2"]));
    expect(apply(undefined, { everyone: false })).toEqual(squad(["p1", "p2", "p3", "p4"]));
    expect(apply(["p1"], { everyone: true }, { everyone: false }, off("p3"))).toEqual(squad(["p1", "p2", "p4"]));
  });

  it("the last player taken out is everyone again, and says the switch emptied it", () => {
    expect(apply(["p2"], off("p2"))).toEqual(squad(null, { emptied: true }));
    expect(applySquadChanges(undefined, [off("p1")], [players[0]])).toEqual(squad(null, { emptied: true }));
    // A later switch that puts nobody in leaves it so; Everyone, or a player put back, does not.
    expect(apply(["p2"], off("p2"), on("gone"))).toEqual(squad(null, { emptied: true }));
    expect(apply(["p2"], off("p2"), { everyone: true })).toEqual(squad(null));
    expect(apply(["p2"], off("p2"), { everyone: false })).toEqual(squad(["p1", "p2", "p3", "p4"]));
    // Taken out when the squad as stored has someone else in it (another coach's pick): not emptied.
    expect(apply(["p2", "p3"], off("p2"))).toEqual(squad(["p3"]));
  });

  it("passes over players not on the team, and changes of any other shape", () => {
    expect(apply(["p1"], on("gone"), off("p1"), on("p2"))).toEqual(squad(["p2"]));
    expect(apply(["p1"], null, "p2", 7, [], {}, { player: "p2" }, { player: "p2", in: "yes" }, { player: 2, in: true }, { everyone: "yes" }, { in: true })).toEqual(squad(["p1"]));
    for (const changes of [undefined, null, "p1", { player: "p2", in: true }]) expect(applySquadChanges(["p1"], changes, players)).toEqual(squad(["p1"]));
  });

  it("a stored squad nobody on the team is in any more starts again with the player put in, rather than vanishing into everyone", () => {
    expect(apply(["gone"], on("p2"))).toEqual(squad(["p2"]));
    expect(apply(["gone", 7, null], on("p2"))).toEqual(squad(["p2"]));
    // With nothing put in it is everyone, as sanitizeSquad has it.
    expect(apply(["gone"], off("p2"))).toEqual(squad(null, { emptied: true }));
    expect(apply(["gone"], { everyone: false })).toEqual(squad(["p1", "p2", "p3", "p4"]));
    // A stored entry that is not a list is everyone.
    expect(apply("p1", off("p2"))).toEqual(squad(["p1", "p3", "p4"]));
  });

  it("switches that put players in, naming nobody on the team, are stale: a page opened before they left", () => {
    expect(apply(["p1"], on("gone"))).toEqual(squad(["p1"], { stale: true }));
    expect(apply(["p1"], on("gone"), off("also-gone"))).toEqual(squad(["p1"], { stale: true }));
    expect(apply(undefined, { everyone: false }, on("gone"))).toEqual(squad(["p1", "p2", "p3", "p4"], { stale: true }));
    // Taking out a player who has left does no harm, and is not stale.
    expect(apply(["p1"], off("gone"))).toEqual(squad(["p1"]));
    // One player on the team named is enough.
    expect(apply(["p1"], on("gone"), on("p2"))).toEqual(squad(["p1", "p2"]));
    expect(apply(["p1"], on("gone"), off("p1"))).toEqual(squad(null, { emptied: true }));
    // A team with nobody on it knows nobody.
    expect(applySquadChanges(["p1"], [on("p1")], [])).toEqual(squad(null, { stale: true }));
  });

  it("never changes what it was given", () => {
    const stored = ["p3", "p1"];
    const changes = [off("p1"), on("p2")];
    apply(stored, ...changes);
    applySquadChanges(stored, changes, players);
    expect(stored).toEqual(["p3", "p1"]);
    expect(changes).toEqual([off("p1"), on("p2")]);
    expect(players.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4"]);
  });
});

// ---- Website links ----------------------------------------------------------
// A draw can carry the address of its page on the web: a copy for people,
// kept beside the ids the sync uses. It is shown as a link, so it is only
// ever a plain https address.
const FQ = "https://footballqueensland.com.au/competitions/fq-academy/?tab=fixtures";
const SQUADI_PAGE = "https://registration.squadi.com/liveScoreSeasonFixture?organisationKey=b0e92958-980b-4da0-9ec9-a9c2597b06f0&yearId=9&competitionUniqueKey=4a2f&divisionId=12962&teamId=133944";
const DRIBL_PAGE = "https://premierinvitational.dribl.com/fixtures?season=RwNlzVMdjr&club=PydoO0nJdD";

describe("websiteLink", () => {
  it("keeps a full https address, trimmed, whichever site it is", () => {
    for (const link of [FQ, SQUADI_PAGE, DRIBL_PAGE]) {
      expect(websiteLink(link)).toBe(link);
      expect(websiteLink("  " + link + " \n")).toBe(link);
      expect(websiteLinkProblem(link)).toBe("");
    }
    // Square brackets, as Squadi writes a list of teams, are left as they are.
    expect(websiteLink("https://api.squadi.com/livescores/round/matches?teamIds=[133944]")).toBe("https://api.squadi.com/livescores/round/matches?teamIds=[133944]");
    // A bare site gets the slash every browser gives it.
    expect(websiteLink("https://footballqueensland.com.au")).toBe("https://footballqueensland.com.au/");
  });

  it("nothing entered is no link and no problem", () => {
    for (const empty of ["", "   ", null, undefined, 7, {}, [FQ]]) {
      expect(websiteLink(empty)).toBe("");
      expect(websiteLinkProblem(empty)).toBe("");
    }
  });

  it("is only ever a plain https address: anything else is not stored, and says why", () => {
    for (const bad of [
      "http://footballqueensland.com.au/draw",            // not https
      "footballqueensland.com.au/draw",                    // no scheme
      "www.footballqueensland.com.au",
      "//footballqueensland.com.au/draw",
      "javascript:alert(1)", "data:text/html,<p>x</p>", "ftp://footballqueensland.com.au/draw", "mailto:coach@example.com",
      "https://user:pass@footballqueensland.com.au/draw",  // credentials
      "https://user@footballqueensland.com.au/draw",
      "https://fixtures", "https://localhost/draw",        // not a site on the web
      "https://", "not a link", "Winterfest draw"
    ]) {
      expect(websiteLink(bad), bad).toBe("");
      expect(websiteLinkProblem(bad), bad).toBe(NOT_A_WEBSITE_LINK);
    }
    expect(NOT_A_WEBSITE_LINK).toBe("A website link should be a full address starting with https://");
  });

  it("has a length it will keep, and says so past it", () => {
    const base = "https://footballqueensland.com.au/draw?x=";
    const longest = base + "a".repeat(LINK_MAX - base.length);
    expect(longest).toHaveLength(LINK_MAX);
    expect(websiteLink(longest)).toBe(longest);
    expect(websiteLink(longest + "a")).toBe("");
    expect(websiteLinkProblem(longest + "a")).toBe(LINK_TOO_LONG);
    expect(LINK_TOO_LONG).toBe("A website link can be at most 1000 characters");
  });
});

describe("a draw's website link on the registry", () => {
  const IDS = { competitionId: "1844", divisionId: "12962", teamId: 133944 };

  it("a competition keeps its link beside its name and ids, in the stored form", () => {
    const [winter, premier] = sanitizeCompetitions([
      { name: "Winterfest", squadi: IDS, link: "  " + FQ + " " },
      { name: "Premier Invitational", link: DRIBL_PAGE }
    ], counter());
    expect(winter).toEqual({ id: "cnew1", name: "Winterfest", squadi: IDS, link: FQ });
    expect(premier).toEqual({ id: "cnew2", name: "Premier Invitational", link: DRIBL_PAGE });
  });

  it("a row with only a link is kept and named by its place; a link that is not one is not stored", () => {
    expect(sanitizeCompetitions([{ link: FQ }], counter())).toEqual([{ id: "cnew1", name: "Competition 1", link: FQ }]);
    expect(sanitizeCompetitions([{ name: "Winterfest", link: "javascript:alert(1)" }], counter())).toEqual([{ id: "cnew1", name: "Winterfest" }]);
    expect(sanitizeCompetitions([{ name: "", link: "not a link" }, { name: "Cup", link: "" }], counter())).toEqual([{ id: "cnew1", name: "Cup" }]);
  });

  it("the season's feed carries its link through squadiFeeds, and has none when none was given", () => {
    expect(squadiFeeds({ squadi: { ...IDS, link: " " + SQUADI_PAGE } })).toEqual([{ ...IDS, link: SQUADI_PAGE }]);
    expect(squadiFeeds({ squadi: IDS })).toEqual([IDS]);
    expect(squadiFeeds({ squadi: { ...IDS, link: "http://not-https.example/x" } })).toEqual([IDS]);
    expect(squadiFeeds({ squadi: { ...IDS, link: 7 } })).toEqual([IDS]);
  });

  it("each of two feeds has its own", () => {
    const two = [{ label: "McKay", ...IDS, link: SQUADI_PAGE }, { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }];
    expect(squadiFeeds({ squadi: two })).toEqual([
      { label: "McKay", ...IDS, link: SQUADI_PAGE },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }
    ]);
  });

  it("a season with a link and no ids yet is a feed (the page is often known first), and nothing to sync", () => {
    const team = { squadi: { competitionId: "", divisionId: "", teamId: "", link: FQ } };
    expect(squadiFeeds(team)).toEqual([{ competitionId: "", divisionId: "", teamId: 0, link: FQ }]);
    expect(squadiSources(team)).toEqual([]);
    // A row with nothing at all, or only a link that is not one, is still no feed.
    expect(squadiFeeds({ squadi: { competitionId: "", divisionId: "", teamId: "", link: "" } })).toEqual([]);
    expect(squadiFeeds({ squadi: { link: "not a link" } })).toEqual([]);
  });

  it("the link changes nothing about what is synced", () => {
    const plain = { squadi: IDS, competitions: [{ id: "cwinter", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } }] };
    const linked = { squadi: { ...IDS, link: SQUADI_PAGE }, competitions: [{ ...plain.competitions[0], link: FQ }, { id: "cprem", name: "Premier Invitational", link: DRIBL_PAGE }] };
    const ids = (sources) => sources.map((s) => [s.comp && s.comp.id, s.squadi.competitionId, s.squadi.divisionId, s.squadi.teamId]);
    expect(ids(squadiSources(linked))).toEqual(ids(squadiSources(plain)));
    expect(squadiSources(linked)).toHaveLength(2);
    // Two labelled feeds, one with a link: the same two season sources, sides intact.
    const pair = [{ label: "McKay", ...IDS, link: SQUADI_PAGE }, { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }];
    expect(squadiSources({ squadi: pair }).map((s) => s.side)).toEqual(["McKay", "McKain"]);
  });
});

describe("websiteLinksError — why a save's links cannot be stored", () => {
  it("is null when every link is fine or empty, whatever the shapes", () => {
    expect(websiteLinksError({})).toBeNull();
    expect(websiteLinksError()).toBeNull();
    expect(websiteLinksError({ squadi: null, competitions: null })).toBeNull();
    expect(websiteLinksError({ squadi: { competitionId: "1", link: FQ }, competitions: [{ name: "Winterfest", link: "" }, { name: "Cup" }, null, "x"] })).toBeNull();
    expect(websiteLinksError({ squadi: [{ label: "McKay", link: SQUADI_PAGE }, { label: "McKain" }] })).toBeNull();
  });

  it("names the row whose link is not one", () => {
    expect(websiteLinksError({ squadi: { competitionId: "1", link: "fq.com.au/draw" } })).toBe("Main league: " + NOT_A_WEBSITE_LINK);
    expect(websiteLinksError({ squadi: [{ label: "McKay", link: FQ }, { label: " McKain ", link: "http://x.example/y" }] })).toBe("McKain: " + NOT_A_WEBSITE_LINK);
    expect(websiteLinksError({ competitions: [{ name: "Winterfest", link: FQ }, { name: " Premier Invitational ", link: "premierinvitational.dribl.com" }] }))
      .toBe("Premier Invitational: " + NOT_A_WEBSITE_LINK);
    expect(websiteLinksError({ competitions: [{ name: "", link: "x" }] })).toBe("Competition: " + NOT_A_WEBSITE_LINK);
    expect(websiteLinksError({ competitions: [{ name: "Cup", link: "https://x.example/" + "a".repeat(LINK_MAX) }] })).toBe("Cup: " + LINK_TOO_LONG);
  });

  it("the season is checked before the competitions, and the first problem is the one reported", () => {
    expect(websiteLinksError({ squadi: { link: "nope" }, competitions: [{ name: "Cup", link: "nope" }] })).toBe("Main league: " + NOT_A_WEBSITE_LINK);
  });
});

// A competition's draw comes from Squadi (three ids) or from Dribl (a fixtures
// request: lib/dribl.js). One source each; the wizard's save is refused, with
// a sentence, when a row has a bad Dribl link or both.
describe("a competition whose draw is on Dribl", () => {
  const REQUEST = "https://mc-api.dribl.com/api/fixtures?date_range=all&season=S1&competition=C1&league=L1&club=CL1&tenant=T1&timezone=Australia%2FBrisbane";
  const IDS = { competitionId: "1750", divisionId: "20001", teamId: 300123 };
  const counter = () => { let n = 0; return () => `cnew${++n}`; };

  it("sanitizeCompetitions keeps the Dribl source, tidied, beside the name", () => {
    expect(sanitizeCompetitions([{ name: "Premier Invitational", dribl: { url: REQUEST + "&cursor=x", team: " Olympic  FC U9 " } }], counter()))
      .toEqual([{ id: "cnew1", name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9" } }]);
    // No team name given: none stored.
    expect(sanitizeCompetitions([{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST } }], counter()))
      .toEqual([{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST } }]);
    // A row with only its Dribl request is a row: it is kept and given a name.
    expect(sanitizeCompetitions([{ dribl: { url: REQUEST } }], counter())).toEqual([{ id: "cnew1", name: "Competition 1", dribl: { url: REQUEST } }]);
  });

  it("never stores a link that is not a Dribl request, and never two sources on one competition", () => {
    // (The save is refused before this by competitionsError; this is the second line of defence.)
    expect(sanitizeCompetitions([{ name: "Bad link", dribl: { url: "https://evil.example/api/fixtures?tenant=T1" } }], counter())).toEqual([{ id: "cnew1", name: "Bad link" }]);
    expect(sanitizeCompetitions([{ name: "Both", squadi: IDS, dribl: { url: REQUEST } }], counter())).toEqual([{ id: "cnew1", name: "Both", squadi: IDS }]);
    // A blank Dribl field beside Squadi ids is just a Squadi competition.
    expect(sanitizeCompetitions([{ name: "Winterfest", squadi: IDS, dribl: { url: "", team: "" } }], counter())).toEqual([{ id: "cnew1", name: "Winterfest", squadi: IDS }]);
    // A bad link alone, with no name, is nothing at all.
    expect(sanitizeCompetitions([{ dribl: { url: "not a link" } }], counter())).toEqual([]);
  });

  it("competitionsError says why a list cannot be saved, naming the competition", () => {
    expect(competitionsError([{ name: "Premier Invitational", dribl: { url: "https://premierinvitational.dribl.com/fixtures?season=x" } }])).toBe(`Premier Invitational: ${NOT_A_DRIBL_REQUEST}`);
    expect(competitionsError([{ name: "", dribl: { url: "not a link" } }])).toBe(NOT_A_DRIBL_REQUEST);
    expect(competitionsError([{ name: "Both", squadi: IDS, dribl: { url: REQUEST } }])).toBe(`Both: ${ONE_SOURCE}`);
    expect(competitionsError([{ squadi: { competitionId: "1" }, dribl: { url: REQUEST } }])).toBe(ONE_SOURCE);
    expect(ONE_SOURCE).toBe("A competition gets its draw from one place: Squadi, Dribl or Majestri.");
    // The first problem in the list is the one reported.
    expect(competitionsError([{ name: "Fine", dribl: { url: REQUEST } }, { name: "Second", dribl: { url: "x" } }, { name: "Third", squadi: IDS, dribl: { url: REQUEST } }])).toBe(`Second: ${NOT_A_DRIBL_REQUEST}`);
  });

  it("competitionsError has nothing to say about a list that can be saved", () => {
    expect(competitionsError([{ name: "Winterfest", squadi: IDS }, { name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic" } }, { name: "Later" }])).toBeNull();
    expect(competitionsError([{ name: "Winterfest", squadi: IDS, dribl: { url: "  ", team: "left over" } }])).toBeNull();
    for (const none of [undefined, null, [], "x", {}, [null, "x", 7, []]]) expect(competitionsError(none)).toBeNull();
  });

  it("driblSources: the competitions a browser should fetch, with their own id and name", () => {
    const team = { slug: "a", squadi: { competitionId: "1439", divisionId: "10661", teamId: 110013 }, competitions: [
      { id: "cw", name: "Winterfest", squadi: IDS },
      { id: "cp", name: "Premier Invitational", dribl: { url: REQUEST } },
      { id: "cc", name: "Cup", dribl: { url: REQUEST.replace("L1", "L2"), team: "Olympic FC U9 White" } },
      { id: "cl", name: "Not published" }
    ] };
    expect(driblSources(team)).toEqual([
      { comp: { id: "cp", name: "Premier Invitational" }, dribl: { url: REQUEST } },
      { comp: { id: "cc", name: "Cup" }, dribl: { url: REQUEST.replace("L1", "L2"), team: "Olympic FC U9 White" } }
    ]);
    // And Squadi's list is unchanged by them: the season and Winterfest.
    expect(squadiSources(team).map((x) => x.comp?.id || "season")).toEqual(["season", "cw"]);
  });

  it("driblSources leaves out anything that cannot be fetched or is already Squadi's", () => {
    const comps = [
      null, "x", { name: "No id", dribl: { url: REQUEST } }, { id: "", name: "Blank id", dribl: { url: REQUEST } },
      { id: "c1", name: "Tampered", dribl: { url: "https://evil.example/api/fixtures?tenant=T1" } },
      { id: "c2", name: "No url", dribl: { team: "Olympic" } },
      { id: "c3", name: "Both stored", squadi: IDS, dribl: { url: REQUEST } },
      { id: "c4", dribl: { url: REQUEST } }
    ];
    expect(driblSources({ competitions: comps })).toEqual([{ comp: { id: "c4", name: "Competition" }, dribl: { url: REQUEST } }]);
    for (const none of [null, undefined, {}, { competitions: "x" }]) expect(driblSources(none)).toEqual([]);
  });
});

// A competition whose draw is on a club's Majestri site (lib/majestriDraw.js):
// its source is the competition's page and our team there.
describe("a competition whose draw is on Majestri", () => {
  const MCOMP = "https://riversidefc.majestri.com.au/comp-summary?compID=9001";
  const MTEAM = "https://riversidefc.majestri.com.au/team-summary?teamID=7001&compID=9001";
  const makeId = (() => { let n = 0; return () => `cm${String(++n).padStart(6, "0")}`; })();

  it("is kept as the competition's page in its stored form with our team, or the team's number from a team's own page", () => {
    const [a, b] = sanitizeCompetitions([
      { name: "Winter Fives", majestri: { url: `${MCOMP}&x=1`, team: " Riverside  Rockets " } },
      { name: "Gala Fives", majestri: { url: MTEAM } }
    ], makeId);
    expect(a).toMatchObject({ name: "Winter Fives", majestri: { url: MCOMP, team: "Riverside Rockets" } });
    expect(b).toMatchObject({ name: "Gala Fives", majestri: { url: MCOMP, teamId: "7001" } });
    expect("squadi" in a || "dribl" in a).toBe(false);
  });

  it("is one source to a row: Squadi ids, then a Dribl request, win over it; one that names no team is not kept", () => {
    const [withIds, withDribl, noTeam] = sanitizeCompetitions([
      { name: "Ids", squadi: { competitionId: "1", divisionId: "2", teamId: 3 }, majestri: { url: MCOMP, team: "Riverside Rockets" } },
      { name: "Request", dribl: { url: "https://mc-api.dribl.com/api/fixtures?club=CL1&tenant=T1" }, majestri: { url: MCOMP, team: "Riverside Rockets" } },
      { name: "No team", majestri: { url: MCOMP } }
    ], makeId);
    expect(withIds.majestri).toBeUndefined();
    expect([withDribl.dribl?.url ? "dribl" : "", withDribl.majestri]).toEqual(["dribl", undefined]);
    expect(noTeam).toMatchObject({ name: "No team" });
    expect(noTeam.majestri).toBeUndefined();
  });

  it("competitionsError says why a row cannot be saved: not a Majestri link, no team chosen, or two sources", () => {
    expect(competitionsError([{ name: "Fives", majestri: { url: "https://example.com/x", team: "A" } }])).toBe("Fives: That is not a Majestri link. Open the competition on Majestri, copy the page's address and paste it here.");
    expect(competitionsError([{ name: "Fives", majestri: { url: "https://riversidefc.majestri.com.au/", team: "A" } }])).toMatch(/^Fives: That Majestri link does not name a competition\./);
    expect(competitionsError([{ name: "Fives", majestri: { url: MCOMP } }])).toBe("Fives: Choose your team from the names on the Majestri page.");
    expect(competitionsError([{ name: "Both", squadi: { competitionId: "1" }, majestri: { url: MCOMP, team: "A" } }])).toBe(`Both: ${ONE_SOURCE}`);
    expect(competitionsError([{ dribl: { url: "https://mc-api.dribl.com/api/fixtures?club=CL1&tenant=T1" }, majestri: { url: MCOMP, team: "A" } }])).toBe(ONE_SOURCE);
    expect(competitionsError([{ name: "Fine", majestri: { url: MCOMP, team: "A" } }, { name: "Also", majestri: { url: MTEAM } }])).toBeNull();
  });

  it("majestriSources lists the competitions the server reads from Majestri, and no other", () => {
    const team = { competitions: [
      { id: "c1", name: "Winter Fives", majestri: { url: MCOMP, team: "Riverside Rockets" } },
      { id: "c2", name: "No team", majestri: { url: MCOMP } },
      { id: "c3", name: "Squadi", squadi: { competitionId: "1", divisionId: "2", teamId: 3 }, majestri: { url: MCOMP, team: "A" } },
      { id: "c4", name: "Dribl", dribl: { url: "https://mc-api.dribl.com/api/fixtures?club=CL1&tenant=T1" }, majestri: { url: MCOMP, team: "A" } },
      { id: "", name: "No id", majestri: { url: MCOMP, team: "A" } },
      { id: "c5", majestri: { url: MTEAM } }
    ] };
    expect(majestriSources(team)).toEqual([
      { comp: { id: "c1", name: "Winter Fives" }, majestri: { url: MCOMP, team: "Riverside Rockets" } },
      { comp: { id: "c5", name: "Competition" }, majestri: { url: MCOMP, teamId: "7001" } }
    ]);
    expect(majestriSources(null)).toEqual([]);
    expect(driblSources(team).map((s) => s.comp.id)).toEqual(["c4"]);
  });

  it("keeps the set-up's choice to take a competition's scores from its draw, wherever that is, and only for a competition with a draw", () => {
    const ids = { competitionId: "1", divisionId: "All", teamId: 3 };
    const rows = sanitizeCompetitions([
      { name: "Winter Fives", majestri: { url: MCOMP, team: "Riverside Rockets" }, scores: true },
      { name: "Winter Cup", squadi: ids, scores: true },
      { name: "Spring Fives", majestri: { url: MCOMP, team: "Riverside Rockets" }, scores: false },
      { name: "Gala Fives", majestri: { url: MCOMP, team: "Riverside Rockets" }, scores: "yes" },
      { name: "Invitational", dribl: { url: "https://mc-api.dribl.com/api/fixtures?club=CL1&tenant=T1" }, scores: true },
      { name: "Not yet", scores: true }
    ], makeId);
    expect(rows.map((r) => r.scores ?? false)).toEqual([true, true, false, false, true, false]);
    expect(rows[0].majestri).toEqual({ url: MCOMP, team: "Riverside Rockets" });
    const team = { squadi: ids, competitions: [{ id: "c1", ...rows[0] }, { id: "c2", ...rows[1] }, { id: "c3", ...rows[2] }] };
    expect(majestriSources(team)).toEqual([
      { comp: { id: rows[0].id, name: "Winter Fives" }, majestri: { url: MCOMP, team: "Riverside Rockets" }, scores: true },
      { comp: { id: rows[2].id, name: "Spring Fives" }, majestri: { url: MCOMP, team: "Riverside Rockets" } }
    ]);
    // The season's draw never carries the choice, even with the same ids as a competition that does.
    expect(squadiSources({ ...team, squadi: { competitionId: "9", divisionId: "8", teamId: 7 } }).map((s) => [s.comp?.name ?? "Season", !!s.scores])).toEqual([["Season", false], ["Winter Cup", true]]);
  });

  it("the season is listed by the name the club gives it, each side of a two-team squad under it; without one it is Season", () => {
    const SQ = "https://registration.squadi.com/liveScoreSeasonFixture?x=1";
    expect(drawLinks({ seasonName: " Academy  League ", squadi: { competitionId: "1", divisionId: "2", teamId: 3, link: SQ } }).map((d) => d.name)).toEqual(["Academy League"]);
    expect(drawLinks({ seasonName: "Academy League", squadi: [{ label: "Reds", competitionId: "1", divisionId: "2", teamId: 3, link: SQ }, { label: "Blues", competitionId: "1", divisionId: "4", teamId: 5, link: SQ }] }).map((d) => d.name))
      .toEqual(["Academy League · Reds", "Academy League · Blues"]);
    expect(drawLinks({ seasonName: "  ", squadi: { competitionId: "1", divisionId: "2", teamId: 3, link: SQ } }).map((d) => d.name)).toEqual(["Season"]);
    expect([seasonNameOf({}), seasonNameOf(null), seasonNameOf({ seasonName: 7 }), sanitizeSeasonName("y".repeat(50)).length]).toEqual(["Season", "Season", "Season", 40]);
  });

  it("its page is listed on the league page as being on Majestri", () => {
    expect(drawLinks({ competitions: [{ id: "c1", name: "Winter Fives", majestri: { url: MCOMP, team: "A" }, link: MTEAM }] })).toEqual([{ name: "Winter Fives", provider: "majestri", link: MTEAM }]);
  });
});

// Where a competition is played, and how: what the set-up keeps beside its draw.
describe("a competition's ground", () => {
  it("is plain text, kept short", () => {
    expect(sanitizeGround("  Riverside   Park ")).toBe("Riverside Park");
    expect(sanitizeGround("x".repeat(120))).toHaveLength(GROUND_MAX);
    for (const v of [null, undefined, 7, ["Riverside Park"]]) expect(sanitizeGround(v)).toBe("");
  });

  it("is kept with the competition, and travels with its draw to the sync", () => {
    const [fives] = sanitizeCompetitions([{ name: "Summer Fives", ground: " Riverside Park ", majestri: { url: "https://riverside.majestri.com.au/comp-summary?compID=99", team: "Valley Vipers" } }], counter());
    expect(fives.ground).toBe("Riverside Park");
    expect(majestriSources({ competitions: [fives] })[0].comp).toEqual({ id: fives.id, name: "Summer Fives", ground: "Riverside Park" });
    const [plain] = sanitizeCompetitions([{ name: "Winter Cup", ground: "   ", squadi: { competitionId: "5", divisionId: "6", teamId: "7" } }], counter());
    expect(plain).not.toHaveProperty("ground");
    expect(squadiSources({ competitions: [plain] })[0].comp).toEqual({ id: plain.id, name: "Winter Cup" });
    expect(squadiSources({ competitions: [{ ...plain, ground: "Valley Oval" }] })[0].comp.ground).toBe("Valley Oval");
    expect(driblSources({ competitions: [{ id: "cd1", name: "Cup", ground: "Valley Oval", dribl: { url: "https://mc-api.dribl.com/api/fixtures?date_range=all&league=L1&tenant=T1" } }] })[0].comp.ground).toBe("Valley Oval");
  });

  it("is not a competition on its own", () => {
    expect(sanitizeCompetitions([{ ground: "Riverside Park" }], counter())).toEqual([]);
  });
});

describe("a competition's match format", () => {
  it("is players a side and keepers, the periods and the whole game's length, or none at all", () => {
    expect(sanitizeCompFormat({ playersOnField: 5, hasGK: true, periods: 2, gameLength: 30, formation: "2-2", extra: 1 })).toEqual({ playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 });
    expect(sanitizeCompFormat({ playersOnField: 4, hasGK: "yes", periods: 1, gameLength: 10 })).toEqual({ playersOnField: 4, hasGK: false, periods: 1, gameLength: 10 });
    for (const bad of [
      null, "7v7", [7, true, 2, 40], {},
      { playersOnField: 2, periods: 2, gameLength: 40 }, { playersOnField: 12, periods: 2, gameLength: 40 },
      { playersOnField: 7, periods: 0, gameLength: 40 }, { playersOnField: 7, periods: 5, gameLength: 40 },
      { playersOnField: 7, periods: 2, gameLength: 9 }, { playersOnField: 7, periods: 2, gameLength: 121 },
      { playersOnField: 7.5, periods: 2, gameLength: 40 }, { playersOnField: "7", periods: 2, gameLength: 40 }, { periods: 2, gameLength: 40 }
    ]) expect(sanitizeCompFormat(bad), JSON.stringify(bad)).toBeNull();
  });

  it("reads back in words, halves, thirds, quarters or straight through", () => {
    expect(formatWords({ playersOnField: 7, hasGK: true, periods: 2, gameLength: 40 })).toBe("7 a side with a keeper, 2 halves of 20 minutes");
    expect(formatWords({ playersOnField: 4, hasGK: false, periods: 4, gameLength: 40 })).toBe("4 a side, no keeper, 4 quarters of 10 minutes");
    expect(formatWords({ playersOnField: 9, hasGK: true, periods: 3, gameLength: 50 })).toBe("9 a side with a keeper, 3 thirds of 16.7 minutes");
    expect(formatWords({ playersOnField: 5, hasGK: true, periods: 1, gameLength: 20 })).toBe("5 a side with a keeper, 20 minutes straight through");
    expect(formatWords(null)).toBe("");
  });

  it("is kept with the competition when it is one, and dropped when it is not", () => {
    const [a, b] = sanitizeCompetitions([
      { name: "Summer Fives", format: { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 } },
      { name: "Winter Cup", format: { playersOnField: 5, periods: 2 } }
    ], counter());
    expect(a.format).toEqual({ playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 });
    expect(b).not.toHaveProperty("format");
  });

  it("goes out with the team's document for its games, and never back in", () => {
    const team = { competitions: [{ id: "cfives", name: "Summer Fives", format: { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 } }, { id: "cwinter", name: "Winter Cup" }, { id: "cbad", name: "Odd", format: { playersOnField: 40 } }] };
    expect(competitionFormats(team)).toEqual({ cfives: { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 } });
    expect(competitionFormats({ competitions: [{ id: "cwinter", name: "Winter Cup" }] })).toBeNull();
    expect(competitionFormats({})).toBeNull();
    const doc = { team: { name: "U10" }, fixtures: [] };
    const sent = withCompetitionFormats(doc, team);
    expect(sent).toEqual({ ...doc, competitionFormats: { cfives: { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 } } });
    // What a page sent back with it is not what the set-up says: replaced, or taken off.
    expect(withCompetitionFormats({ ...doc, competitionFormats: { cfives: { playersOnField: 11, hasGK: true, periods: 2, gameLength: 90 } } }, team).competitionFormats.cfives.playersOnField).toBe(5);
    expect(withCompetitionFormats({ ...doc, competitionFormats: { x: 1 } }, {})).toEqual(doc);
    expect(withoutCompetitionFormats(sent)).toEqual(doc);
    expect(withoutCompetitionFormats(doc)).toBe(doc);
    expect(withCompetitionFormats(null, team)).toBeNull();
  });
});
