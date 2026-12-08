import { describe, it, expect } from "vitest";
import { CLUB_THEMES, DEFAULT_THEME, teamClubKey, teamColour, themeCss, themeTokens, contrast } from "@/lib/clubTheme";
import { CLUB_DIRECTORY } from "@/lib/clubDirectory";

describe("club colours", () => {
  it("every club colour carries white text (WCAG AA) and reads on its own tint", () => {
    for (const [key, c] of Object.entries(CLUB_THEMES)) {
      expect(contrast(c, "#FFFFFF"), key).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c, themeTokens(c)["--pitch-tint"]), key).toBeGreaterThanOrEqual(3.8);
    }
  });
  it("every club with a colour is a club the directory knows", () => {
    const keys = new Set(CLUB_DIRECTORY.map((c) => c.key));
    for (const key of Object.keys(CLUB_THEMES)) expect(keys.has(key), key).toBe(true);
  });
  it("finds the club from team setup, by key or by name", () => {
    expect(teamClubKey({ club: "eastern-suburbs", name: "U9 Tigers" })).toBe("eastern-suburbs");
    expect(teamClubKey({ club: "Easts", name: "U9" })).toBe("eastern-suburbs");
    expect(teamColour({ club: "brisbane-city" })).toBe(CLUB_THEMES["brisbane-city"]);
  });
  it("falls back to the team's name, and a coloured side wears its club's colour", () => {
    expect(teamClubKey({ name: "Lions FC U8 Orange Kangaroos" })).toBe("lions-fc");
    expect(teamClubKey({ name: "Olympic FC U10 Red" })).toBe("olympic-fc");
  });
  it("a club we don't know, or no club at all, keeps Olympic red with nothing added", () => {
    expect(teamColour({ club: "Nowhere FC", name: "Lions FC U8" })).toBe(DEFAULT_THEME);
    expect(teamColour({ name: "Under 9 Blue" })).toBe(DEFAULT_THEME);
    expect(themeCss({ name: "Olympic FC U9" })).toBe("");
    expect(themeCss(null)).toBe("");
  });
  it("writes the club's tokens over :root", () => {
    const css = themeCss({ club: "gold-coast-united" });
    expect(css).toContain(`--pitch:${CLUB_THEMES["gold-coast-united"]};`);
    expect(css).toMatch(/--pitch-d:#[0-9A-F]{6};/);
    expect(css).toMatch(/--pitch-tint:#[0-9A-F]{6};/);
    expect(css).toMatch(/--row-mine:#[0-9A-F]{6};/);
  });
});
