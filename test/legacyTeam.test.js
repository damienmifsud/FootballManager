import { describe, it, expect } from "vitest";
import { legacySingleTeam } from "@/lib/legacyTeam";

// The original single team ("default") is there when the site names it by its
// calendar key, or still carries the code it once had. The code itself opens
// nothing. Whether TEAMS names teams instead is for the callers.
describe("legacySingleTeam", () => {
  it("is on for a site with a calendar key or the old code", () => {
    expect(legacySingleTeam({ CALENDAR_KEY: "k" })).toBe(true);
    expect(legacySingleTeam({ SITE_PASSWORD: "code" })).toBe(true);
    expect(legacySingleTeam({ CALENDAR_KEY: "k", SITE_PASSWORD: "code" })).toBe(true);
  });

  it("is off when nothing names the team", () => {
    expect(legacySingleTeam({})).toBe(false);
    expect(legacySingleTeam({ CALENDAR_KEY: "", SITE_PASSWORD: "" })).toBe(false);
    expect(legacySingleTeam({ TEAMS: "[]" })).toBe(false);
  });
});
