import { describe, it, expect } from "vitest";
import { ageOf, genderOf, buildIndex, findTeams, findClubs, cleanQuery, FIND_MAX } from "@/lib/teamFinder";

// "Find your team" on the public site's register form (lib/teamFinder.js):
// an index of the teams and clubs seen in synced Squadi draws, searched by
// name. Every team and club here is made up but Olympic FC's.
const LIB = {
  clubs: {
    "squadi:org:1": { names: ["Seaside FC"], from: "Squadi", seen: "2026-12-01" },
    "squadi:org:2": { names: ["Hidden Hills SC"], from: "Squadi", seen: "2026-12-01" },
    "dribl:club:3": { names: ["Elsewhere United"], from: "Dribl", seen: "2026-12-01" }
  },
  teams: {
    "squadi:team:10": { name: "Seaside FC U9 Sharks", club: "squadi:org:1", from: "Squadi", seen: "2026-12-01" },
    "squadi:team:11": { name: "Seaside FC U10 Girls Pearl", club: "squadi:org:1", from: "Squadi", seen: "2026-12-01" },
    "squadi:team:12": { name: "Olympic FC U9 Reds", from: "Squadi", seen: "2026-12-01" },
    "squadi:team:13": { name: "Hidden Hills SC U9", club: "squadi:org:2", from: "Squadi", seen: "2026-12-01" },
    "dribl:team:14": { name: "Elsewhere United U9", from: "Dribl", seen: "2026-12-01" },
    "squadi:team:15": { name: "Bayside Rovers U-12 Boys", from: "Squadi", seen: "2026-12-01" }
  },
  manual: { "squadi:org:2": { hidden: true }, "squadi:team:13": { hidden: true } },
  named: {}
};

describe("reading a team's name", () => {
  it("finds the age group: a U and 6 to 18, as a whole word", () => {
    expect(["Olympic FC U9 Reds", "Bayside U-12 Boys", "Lions U09", "Lions U11B", "Lions FC (U14)"].map(ageOf)).toEqual(["U9", "U12", "U9", "U11", "U14"]);
    expect(["Olympic FC Reds", "Lions U5", "Lions U21", "Lions FCU9", "Open Men"].map(ageOf)).toEqual(["", "", "", "", ""]);
  });

  it("reads girls from Girls or Women, boys from Boys, and otherwise says nothing", () => {
    expect(["Lions U10 Girls", "Lions Womens", "Lions U12 Boys", "Lions U12 Blue"].map(genderOf)).toEqual(["Girls", "Girls", "Boys", ""]);
  });
});

describe("the index", () => {
  const index = buildIndex(LIB);

  it("holds only what came from Squadi and isn't hidden, with each team's club, age group and boys or girls", () => {
    expect(index.teams.map((t) => t.name)).toEqual(["Bayside Rovers U-12 Boys", "Olympic FC U9 Reds", "Seaside FC U9 Sharks", "Seaside FC U10 Girls Pearl"]);
    expect(index.teams.find((t) => t.name === "Seaside FC U10 Girls Pearl")).toEqual({ name: "Seaside FC U10 Girls Pearl", club: "Seaside FC", age: "U10", gender: "Girls", olympic: false });
    expect(index.teams.find((t) => t.name === "Bayside Rovers U-12 Boys")).toMatchObject({ club: "Bayside Rovers", age: "U12", gender: "Boys" });
    expect(index.teams.find((t) => t.name === "Olympic FC U9 Reds").olympic).toBe(true);
  });

  it("knows the clubs: the built-in ones, Squadi's, and each team's", () => {
    const names = index.clubs.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(["Olympic FC", "Lions FC", "Seaside FC", "Bayside Rovers"]));
    expect(names).not.toContain("Hidden Hills SC");
    expect(names).not.toContain("Elsewhere United");
    expect(names).not.toContain("Olympic FC Red");
  });

  it("reads a club's name from the team names it was seen with, as the library knows a club by those", () => {
    const seen = { clubs: { "squadi:org:9": { names: ["Bayview FC U10 Girls Pearl", "Bayview FC U9 Sharks"], from: "Squadi" } },
      teams: { "squadi:team:90": { name: "Bayview FC U9 Sharks", club: "squadi:org:9", from: "Squadi" } } };
    const idx = buildIndex(seen);
    expect(idx.teams[0].club).toBe("Bayview FC");
    expect(findClubs(idx, "bayview")).toEqual([{ name: "Bayview FC", olympic: false }]);
  });

  it("is empty with no library", () => {
    expect(buildIndex(undefined).teams).toEqual([]);
  });
});

describe("a search", () => {
  const index = buildIndex(LIB);

  it("needs 2 characters, and every word typed in the name, age group or boys or girls", () => {
    expect(findTeams(index, "s")).toEqual([]);
    expect(findTeams(index, "seaside u9").map((t) => t.name)).toEqual(["Seaside FC U9 Sharks"]);
    expect(findTeams(index, "seaside girls").map((t) => t.name)).toEqual(["Seaside FC U10 Girls Pearl"]);
    expect(findTeams(index, "u12").map((t) => t.name)).toEqual(["Bayside Rovers U-12 Boys"]);
    expect(findTeams(index, "hidden")).toEqual([]);
    expect(findClubs(index, "sea")).toEqual([{ name: "Seaside FC", olympic: false }]);
    expect(findClubs(index, "olymp")).toEqual([{ name: "Olympic FC", olympic: true }]);
  });

  it("gives at most 5, and only names, clubs, age groups and boys or girls", () => {
    const many = { clubs: {}, teams: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`squadi:team:${i}`, { name: `Seaside FC U${i + 6}`, from: "Squadi" }])) };
    const found = findTeams(buildIndex(many), "seaside");
    expect(found).toHaveLength(FIND_MAX);
    expect(Object.keys(found[0]).sort()).toEqual(["age", "club", "gender", "name", "olympic"]);
  });

  it("keeps a search to one short line", () => {
    expect(cleanQuery("  sea\nside " + "x".repeat(100))).toHaveLength(60);
  });
});
