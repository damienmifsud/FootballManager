// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { CLUB_THEMES, DEFAULT_THEME, teamClubKey, teamColour, themeCss, themeTokens, contrast, themeKey, pageThemeCss, rememberClub, THEME_COOKIE, adminClubKey, adminThemeCss } from "@/lib/clubTheme";
import { signInSite } from "@/lib/signInSite";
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
  it("a club we don't know, or no club at all, keeps Olympic red", () => {
    expect(teamColour({ club: "Nowhere FC", name: "Lions FC U8" })).toBe(DEFAULT_THEME);
    expect(teamColour({ name: "Under 9 Blue" })).toBe(DEFAULT_THEME);
    // Written even so, over another club's colours from the cookie.
    expect(themeCss({ name: "Olympic FC U9" })).toContain(`--pitch:${DEFAULT_THEME};`);
  });
  it("writes the club's tokens over :root", () => {
    const css = themeCss({ club: "gold-coast-united" });
    expect(css).toContain(`--pitch:${CLUB_THEMES["gold-coast-united"]};`);
    expect(css).toMatch(/--pitch-d:#[0-9A-F]{6};/);
    expect(css).toMatch(/--pitch-tint:#[0-9A-F]{6};/);
    expect(css).toMatch(/--row-mine:#[0-9A-F]{6};/);
  });
});

describe("club colours around the dashboard", () => {
  it("the cookie holds only a club with colours of its own", () => {
    expect(themeKey("eastern-suburbs")).toBe("eastern-suburbs");
    expect(themeKey("lions-orange")).toBe("lions-fc");
    expect(themeKey("ripley-valley")).toBe(null);
    expect(themeKey("x;}body{display:none")).toBe(null);
    expect(themeKey("constructor")).toBe(null);
    expect(themeKey(undefined)).toBe(null);
  });
  it("club admin, My teams and the splash pages get the club's tokens; Olympic and nothing get none", () => {
    const css = pageThemeCss("brisbane-city");
    expect(css.startsWith("html:root,html .auth,html .adm{")).toBe(true);
    expect(css).toContain(`--pitch:${CLUB_THEMES["brisbane-city"]};`);
    expect(pageThemeCss("olympic-fc")).toBe("");
    expect(pageThemeCss("")).toBe("");
    expect(pageThemeCss("nonsense")).toBe("");
  });
  it("the dashboard keeps its team's club, and forgets one without colours", () => {
    rememberClub({ club: "gold-coast-knights", name: "U10" });
    expect(document.cookie).toContain(`${THEME_COOKIE}=gold-coast-knights`);
    rememberClub({ name: "Under 9 Blue" });
    expect(document.cookie).not.toContain(THEME_COOKIE + "=");
  });
  it("a club's own sign-in card is in its colours", () => {
    const site = signInSite({ host: "olympicfc.footballmgr.au", env: {} });
    expect(site.club.colour).toBe(CLUB_THEMES["olympic-fc"]);
  });
});

describe("club admin's own club", () => {
  const teams = [
    { slug: "a", team: { name: "U9 Tigers", club: "eastern-suburbs" } },
    { slug: "b", team: { name: "U10 Tigers", club: "eastern-suburbs" } },
    { slug: "c", team: { name: "Lions FC U8 Orange" } },
    { slug: "d", team: { name: "Under 7", club: "Nowhere FC" } }
  ];
  it("is the club of the teams they have a role of their own on", () => {
    const memberships = [
      { teamSlug: "a", role: "viewer", club: true }, { teamSlug: "b", role: "viewer", club: true },
      { teamSlug: "c", role: "coach" }
    ];
    expect(adminClubKey(memberships, teams)).toBe("lions-fc");
  });
  it("else the club most of the site's teams belong to", () => {
    const memberships = teams.map((t) => ({ teamSlug: t.slug, role: "viewer", club: true }));
    expect(adminClubKey(memberships, teams)).toBe("eastern-suburbs");
    expect(adminClubKey([], teams)).toBe("eastern-suburbs");
  });
  it("none when no team names a club with colours", () => {
    expect(adminClubKey([], [{ slug: "d", team: { name: "Under 7", club: "Nowhere FC" } }])).toBe(null);
    expect(adminClubKey([], [])).toBe(null);
  });
  it("its stylesheet is written even for Olympic, over the cookie's; nothing for no club", () => {
    expect(adminThemeCss("olympic-fc")).toContain(`--pitch:${CLUB_THEMES["olympic-fc"]};`);
    expect(adminThemeCss("rochedale-rovers")).toContain(`--pitch:${CLUB_THEMES["rochedale-rovers"]};`);
    expect(adminThemeCss(null)).toBe("");
  });
});
