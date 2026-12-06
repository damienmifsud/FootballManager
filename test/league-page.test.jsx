import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// app/league/page.jsx is an async server component: it works out the view the
// league page is opened with (lib/openedView.js), the team and hat the cookies
// choose as it renders, and hands it to the page (components/LeaguePage.jsx),
// which names it on every request it makes. Call the default export and
// inspect what it returns.
const { auth, membershipsForEmail, cookieJar, asked, teamFromCookieHeader } = vi.hoisted(() => {
  // A super admin, for lib/directory.js's own reading of the view_as cookie (used for real here).
  process.env.ADMIN_EMAILS = "boss@club.test";
  return { auth: vi.fn(), membershipsForEmail: vi.fn(), cookieJar: { values: {} }, asked: { headers: {} }, teamFromCookieHeader: vi.fn() };
});
vi.mock("@/lib/teams", () => ({ teamFromCookieHeader, getTeams: vi.fn(async () => []) }));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/directory", async (importOriginal) => ({ ...(await importOriginal()), membershipsForEmail }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name) => (name in cookieJar.values ? { name, value: cookieJar.values[name] } : undefined) }),
  headers: async () => new Headers(asked.headers)
}));
function LeaguePageStub() { return null; }
vi.mock("@/components/LeaguePage", () => ({ default: LeaguePageStub }));

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  cookieJar.values = {};
  asked.headers = {};
  auth.mockResolvedValue({ user: { email: "me@a.com" } });
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

// AUTH_ON is module-load state, so set the env and reload the page module.
async function viewOf({ authOn = true } = {}) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  const Page = (await import("@/app/league/page")).default;
  const el = await Page();
  expect(el.type).toBe(LeaguePageStub);
  return el.props.view;
}

const A_COACH = { teamSlug: "a", teamName: "Team A", role: "coach" };
const A_PARENT = { teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" };
const B_COACH = { teamSlug: "b", teamName: "Team B", role: "coach" };

describe("app/league/page: the view the league page is opened with", () => {
  it("the cookie's team, in the hat act_as asks for", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, A_PARENT, B_COACH] });
    cookieJar.values = { team_slug: "a", act_as: "parent" };
    expect(await viewOf()).toEqual({ team: "a", role: "parent" });
    expect(membershipsForEmail).toHaveBeenCalledWith("me@a.com");
  });

  it("a hat the login doesn't hold on that team gives the strongest it does", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_PARENT, B_COACH] });
    cookieJar.values = { team_slug: "a", act_as: "coach" };
    expect(await viewOf()).toEqual({ team: "a", role: "parent" });
  });

  it("the one team there is no choice about, without a team_slug cookie", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH] });
    expect(await viewOf()).toEqual({ team: "a", role: "coach" });
  });

  it("a choice of teams still to make: no view, so the page goes by the cookies and handles the 409 as before", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, B_COACH] });
    cookieJar.values = { team_slug: "zzz" };
    expect(await viewOf()).toBeUndefined();
  });

  it("signed out: no view, and nobody's teams are looked up", async () => {
    auth.mockResolvedValue(null);
    expect(await viewOf()).toBeUndefined();
    expect(membershipsForEmail).not.toHaveBeenCalled();
  });

  it("a super admin viewing as someone: that person's team and hat, read only", async () => {
    auth.mockResolvedValue({ user: { email: "boss@club.test" } });
    membershipsForEmail.mockResolvedValue({ memberships: [A_PARENT] });
    cookieJar.values = { view_as: encodeURIComponent("Mum@A.com") };
    expect(await viewOf()).toEqual({ team: "a", role: "parent", viewingAs: true });
    expect(membershipsForEmail).toHaveBeenCalledWith("mum@a.com");
  });

  it("a view_as cookie counts for a super admin only", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH] });
    cookieJar.values = { view_as: encodeURIComponent("mum@a.com") };
    expect(await viewOf()).toEqual({ team: "a", role: "coach" });
    expect(membershipsForEmail).toHaveBeenCalledWith("me@a.com");
  });

  it("team-code mode: the team whose code was entered", async () => {
    asked.headers = { cookie: "site_auth=u8code" };
    teamFromCookieHeader.mockResolvedValue({ slug: "u8-white" });
    expect(await viewOf({ authOn: false })).toEqual({ team: "u8-white" });
    expect(teamFromCookieHeader).toHaveBeenCalledWith("site_auth=u8code");
    expect(auth).not.toHaveBeenCalled();
  });

  it("team-code mode with no team's code: no view", async () => {
    teamFromCookieHeader.mockResolvedValue(null);
    expect(await viewOf({ authOn: false })).toBeUndefined();
  });
});
