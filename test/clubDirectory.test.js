import { describe, it, expect } from "vitest";
import { KIT_COLOURS, CLUB_DIRECTORY, kitColour, searchClubs, clubEntry, clubName, clubCrest, coloursClash } from "@/lib/clubDirectory";
import { CLUBS, clubByKey } from "@/lib/clubs";

// The clubs team setup offers by name and the colours a kit can be
// (lib/clubDirectory.js): what the list holds, how it is searched and matched,
// which clubs have a crest built in, and which colours are too alike.
describe("the kit palette", () => {
  it("has the fifteen colours, each with a key, a name in words and a swatch", () => {
    expect(KIT_COLOURS.map((c) => c.key)).toEqual(["red", "maroon", "orange", "yellow", "green", "dark-green", "sky", "blue", "navy", "purple", "pink", "white", "grey", "black", "brown"]);
    for (const c of KIT_COLOURS) {
      expect(c.name).toMatch(/^[a-z]+( [a-z]+)?$/);
      expect(c.hex).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(new Set(KIT_COLOURS.map((c) => c.hex)).size).toBe(KIT_COLOURS.length);
    expect(Object.fromEntries(["dark-green", "sky", "blue"].map((k) => [k, kitColour(k).name]))).toEqual({ "dark-green": "dark green", sky: "sky blue", blue: "royal blue" });
  });

  it("keeps the red and blue the app has always drawn its kits in", () => {
    expect(kitColour("red").hex).toBe("#C8102E");
    expect(kitColour("blue").hex).toBe("#2857C4");
  });

  it("answers null for anything that is not a palette key", () => {
    for (const v of ["Red", "teal", "", null, undefined, 3, {}]) expect(kitColour(v)).toBeNull();
  });
});

describe("the club directory", () => {
  it("names every club once, with a key that is safe in a document", () => {
    const keys = CLUB_DIRECTORY.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(CLUB_DIRECTORY.map((c) => c.name.toLowerCase())).size).toBe(keys.length);
    for (const c of CLUB_DIRECTORY) {
      expect(c.key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(c.name.trim()).toBe(c.name);
      expect(c.name.length).toBeLessThanOrEqual(80);
    }
  });

  it("is in alphabetical order, so suggestions come in an order people expect", () => {
    const names = CLUB_DIRECTORY.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  });

  it("has every club with artwork under the same key, and none of its colour-named sides", () => {
    const sides = ["olympic-red", "springfield-strikers", "lions-orange", "lions-blue"];
    for (const c of CLUBS.filter((x) => !sides.includes(x.key))) {
      expect(CLUB_DIRECTORY.find((d) => d.key === c.key)?.name, c.key).toBe(c.name);
    }
    for (const key of sides) expect(CLUB_DIRECTORY.some((d) => d.key === key)).toBe(false);
  });

  it("has the clubs of Football Queensland's kit register, with the jersey colours read from it", () => {
    const kits = Object.fromEntries(CLUB_DIRECTORY.map((c) => [c.name, c.kit ? `${c.kit.home || "-"}/${c.kit.away || "-"}` : "-"]));
    expect(kits).toMatchObject({
      "Brisbane City FC": "sky/navy", "Eastern Suburbs FC": "brown/white", "Gold Coast Knights FC": "maroon/black",
      "Gold Coast United FC": "dark-green/sky", "Lions FC": "orange/white", "Logan Lightning FC": "maroon/white",
      "Moreton City Excelsior FC": "black/white", "Olympic FC": "red/navy", "Rochedale Rovers FC": "yellow/blue",
      "Wynnum Wolves FC": "yellow/white", "Brisbane Strikers": "-", "Caboolture Sports FC": "-",
      "Holland Park Hawks": "red/grey", "Ipswich Knights": "green/-", "Magic United": "blue/white",
      "Mitchelton FC": "dark-green/grey", "Peninsula Power": "blue/white", "Sunshine Coast Wanderers": "black/yellow",
      "Taringa Rovers": "blue/white", "Virginia United": "red/white", "Capalaba FC": "-", "Coomera": "maroon/sky",
      "Grange Thistle": "orange/sky", "Ipswich FC": "-", "North Lakes United": "blue/grey", "Redlands United": "red/black",
      "Samford Rangers": "sky/black", "The Gap FC": "yellow/pink", "Brighton Bulldogs": "white/red", "Noosa Lions": "-",
      "North Star FC": "-", "Pine Hills FC": "-", "Robina City": "navy/white", "Southside Eagles": "-",
      "Springfield United FC": "-", "SWQ Thunder": "-", "UQFC": "sky/white"
    });
  });

  it("only ever names palette colours, and leaves every Squadi organisation for later", () => {
    for (const c of CLUB_DIRECTORY) {
      for (const colour of Object.values(c.kit || {})) expect(kitColour(colour), `${c.name}: ${colour}`).toBeTruthy();
      expect(Object.keys(c.kit || {}).every((side) => side === "home" || side === "away")).toBe(true);
      expect(c.squadiOrg).toBeNull();
    }
  });
});

describe("searchClubs — what is offered as the admin types", () => {
  const names = (q, max) => searchClubs(q, max).map((c) => c.name);

  it("offers nothing for an empty box", () => {
    for (const q of ["", "   ", null, undefined]) expect(searchClubs(q)).toEqual([]);
  });

  it("puts names that start with what was typed first, then names that hold it", () => {
    expect(names("bris")).toEqual(["Brisbane City FC", "Brisbane Strikers"]);
    expect(names("united")).toEqual(["Gold Coast United FC", "Magic United", "North Lakes United", "Oxley United FC", "Redlands United", "Springfield United FC", "Virginia United"]);
    // "Lions FC" starts with it; Noosa Lions only holds it, though it comes first in the list.
    expect(names("lions")).toEqual(["Lions FC", "Noosa Lions"]);
    expect(names("ipswich k")).toEqual(["Ipswich Knights"]);
  });

  it("ignores case and extra spaces, and finds a club by another spelling", () => {
    expect(names("  BRISBANE   city ")).toEqual(["Brisbane City FC"]);
    expect(names("easts")).toEqual(["Eastern Suburbs FC"]);
    expect(names("moggill")).toEqual(["Moggill FC (MFC Kangaroos)"]);
    expect(names("university")).toEqual(["UQFC"]);
  });

  it("offers at most eight, or as many as asked for", () => {
    expect(searchClubs("fc")).toHaveLength(8);
    expect(searchClubs("fc", 3)).toHaveLength(3);
    expect(searchClubs("fc", 0)).toEqual([]);
    expect(names("zzz")).toEqual([]);
  });
});

describe("clubEntry, clubName and clubCrest — a team's club, from what its document holds", () => {
  it("finds a club by its key, or by its name written exactly, whatever the case and spacing", () => {
    expect(clubEntry("brisbane-city").name).toBe("Brisbane City FC");
    expect(clubEntry("Brisbane City FC").key).toBe("brisbane-city");
    expect(clubEntry("  brisbane   city fc ").key).toBe("brisbane-city");
    expect(clubEntry("BRISBANECITYFC").key).toBe("brisbane-city");
    expect(clubEntry("UQ FC").key).toBe("uqfc");
    expect(clubEntry("Easts").key).toBe("eastern-suburbs");
  });

  it("answers null for part of a name, a club that isn't listed, or nothing", () => {
    for (const v of ["Brisbane City", "Brisbane", "Valley Wanderers", "", "   ", null, undefined, 7, {}]) expect(clubEntry(v)).toBeNull();
  });

  it("says a club by the directory's name, else as it was typed", () => {
    expect(clubName("the-gap")).toBe("The Gap FC");
    expect(clubName("the gap fc")).toBe("The Gap FC");
    expect(clubName("  Valley Wanderers ")).toBe("Valley Wanderers");
    expect(clubName("")).toBe("");
    expect(clubName(null)).toBe("");
  });

  it("gives the built-in crest of a club that has artwork, and nothing otherwise", () => {
    expect(clubCrest("brisbane-city")).toBe(clubByKey("brisbane-city").crest);
    expect(clubCrest("Olympic FC")).toBe("/crests/olympic-fc.png");
    expect(clubCrest("the-gap")).toBe("");
    // "Knights" alone is Gold Coast's artwork for an opponent's name; Ipswich Knights has none of its own.
    expect(clubCrest("ipswich-knights")).toBe("");
    expect(clubCrest("Valley Wanderers")).toBe("");
    expect(clubCrest("")).toBe("");
  });
});

describe("coloursClash — two kits too alike to tell apart", () => {
  it("clashes a colour with itself", () => {
    for (const c of KIT_COLOURS) expect(coloursClash(c.key, c.key)).toBe(true);
  });

  it("clashes the close pairs, either way round", () => {
    const pairs = [["red", "maroon"], ["red", "orange"], ["maroon", "brown"], ["orange", "yellow"], ["green", "dark-green"],
      ["sky", "blue"], ["blue", "navy"], ["navy", "black"], ["navy", "purple"], ["white", "grey"]];
    for (const [a, b] of pairs) {
      expect(coloursClash(a, b), `${a} ${b}`).toBe(true);
      expect(coloursClash(b, a), `${b} ${a}`).toBe(true);
    }
  });

  it("does not clash colours that are plainly different", () => {
    for (const [a, b] of [["red", "blue"], ["sky", "navy"], ["white", "black"], ["yellow", "green"], ["maroon", "navy"], ["pink", "red"], ["grey", "black"]]) {
      expect(coloursClash(a, b), `${a} ${b}`).toBe(false);
    }
  });

  it("never clashes anything that is not a palette colour", () => {
    expect(coloursClash("teal", "teal")).toBe(false);
    expect(coloursClash("", "")).toBe(false);
    expect(coloursClash(undefined, undefined)).toBe(false);
    expect(coloursClash("red", null)).toBe(false);
  });
});
