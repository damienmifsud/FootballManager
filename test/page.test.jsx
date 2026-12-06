import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// app/page.jsx is an async server component: call the default export and
// inspect what it returns. Whether it renders DashboardHost or sends the
// person to My teams (/teams) is the whole which-team routing decision.
const { auth, membershipsForEmail, isAdminEmail, isClubAdminEmail, redirect, cookieJar, asked, teamFromCookieHeader } = vi.hoisted(() => ({
  auth: vi.fn(), membershipsForEmail: vi.fn(), isAdminEmail: vi.fn(), isClubAdminEmail: vi.fn(), redirect: vi.fn(), cookieJar: { values: {} },
  asked: { headers: {} }, teamFromCookieHeader: vi.fn()
}));
vi.mock("@/lib/teams", () => ({ teamFromCookieHeader }));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, isAdminEmail, isClubAdminEmail }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name) => (name in cookieJar.values ? { name, value: cookieJar.values[name] } : undefined) }),
  headers: async () => new Headers(asked.headers)
}));
function DashboardHostStub() { return null; }
vi.mock("@/components/DashboardHost", () => ({ default: DashboardHostStub }));
function SitePageStub() { return null; }
vi.mock("@/components/site/SitePage", () => ({ default: SitePageStub }));
// The sign-in page's card for an account on no team: what it shows is test/login.test.jsx's.
function SignInPageStub() { return null; }
vi.mock("@/components/site/SignInPage", () => ({ default: SignInPageStub }));

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  cookieJar.values = {};
  asked.headers = {};
  auth.mockResolvedValue({ user: { email: "me@a.com" } });
  isAdminEmail.mockReturnValue(false);
  isClubAdminEmail.mockResolvedValue(false);
  // next/navigation's redirect() throws to stop rendering; the page returns it, so a marker is enough here.
  redirect.mockImplementation((to) => ({ redirectedTo: to }));
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

// AUTH_ON is module-load state, so set the env and reload the page module.
async function loadPage({ authOn = true } = {}) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  return (await import("@/app/page")).default;
}

const A_COACH = { teamSlug: "a", teamName: "Team A", role: "coach" };
const A_PARENT = { teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" };
const B_COACH = { teamSlug: "b", teamName: "Team B", role: "coach" };
// Club-level access: a super admin on teams they hold no role on.
const A_CLUB = { teamSlug: "a", teamName: "Team A", role: "coach", admin: true, club: true };
const B_CLUB = { teamSlug: "b", teamName: "Team B", role: "coach", admin: true, club: true };
const C_CLUB = { teamSlug: "c", teamName: "Team C", role: "coach", admin: true, club: true };
const B_PARENT = { teamSlug: "b", teamName: "Team B", role: "parent", playerId: "p2", playerName: "Alex" };

describe("app/page (account mode)", () => {
  it("single team, single hat, no cookies -> DashboardHost with canSwitch false", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH] });
    const Page = await loadPage();
    const el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    expect(el.props.canSwitch).toBe(false);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("two teams of their own and no team_slug cookie -> My teams", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, B_COACH] });
    const Page = await loadPage();
    expect(await Page()).toEqual({ redirectedTo: "/teams" });
    expect(redirect).toHaveBeenCalledWith("/teams");
  });

  it("a team_slug cookie naming a team the email doesn't hold is ignored", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, B_COACH] });
    cookieJar.values.team_slug = "zzz";
    const Page = await loadPage();
    expect(await Page()).toEqual({ redirectedTo: "/teams" });
  });

  it("nobody is asked which role first: a coach-parent goes straight in, with or without act_as", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, A_PARENT] });
    const Page = await loadPage();
    // A lone team needs no team_slug cookie and no act_as: the server wears the strongest role.
    let el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    expect(el.props.canSwitch).toBe(true);
    // A forged act_as the email doesn't hold changes nothing here either.
    cookieJar.values.team_slug = "a";
    cookieJar.values.act_as = "viewer";
    el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    cookieJar.values.act_as = "parent";
    el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("a super admin with one team of their own opens it; the teams they can only open don't make it a choice", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_CLUB, B_CLUB, B_PARENT, C_CLUB] });
    const Page = await loadPage();
    const el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("a team opened from club admin stays open: the cookie may name a team they hold no role on", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_CLUB, B_CLUB, B_PARENT, C_CLUB] });
    cookieJar.values.team_slug = "c";
    const Page = await loadPage();
    expect((await Page()).type).toBe(DashboardHostStub);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("running the club but on no team themselves: several teams -> My teams, a single team -> straight in", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_CLUB, B_CLUB] });
    let Page = await loadPage();
    expect(await Page()).toEqual({ redirectedTo: "/teams" });
    membershipsForEmail.mockResolvedValue({ memberships: [A_CLUB] });
    Page = await loadPage();
    expect((await Page()).type).toBe(DashboardHostStub);
  });

  it("two single-hat teams with a valid team_slug -> DashboardHost, canSwitch true", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, B_COACH] });
    cookieJar.values.team_slug = "b";
    const Page = await loadPage();
    const el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    expect(el.props.canSwitch).toBe(true);
  });

  // An account on no team gets the sign-in page's card in this address's
  // version (components/site/SignInPage.jsx): `host` picks the version.
  it("empty club + super admin -> the card's 'No teams yet', for the super admin, at the address asked", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    isAdminEmail.mockImplementation((e) => e === "boss@dam.fund");
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    asked.headers = { host: "olympicfc.footballmgr.au" };
    const Page = await loadPage();
    const el = await Page();
    expect(el.type).toBe(SignInPageStub);
    expect(el.props).toEqual({ host: "olympicfc.footballmgr.au", screen: "noteams", admin: "super" });
  });

  it("empty club + club admin -> the same 'No teams yet' card, worded for a club admin", async () => {
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    isClubAdminEmail.mockResolvedValue(true);
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    const Page = await loadPage();
    const el = await Page();
    expect(el.type).toBe(SignInPageStub);
    expect(el.props).toMatchObject({ screen: "noteams", admin: "club" });
  });

  it("empty memberships for a plain user -> the card's 'No team for this email', with their email, on whichever address", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    for (const host of ["olympicfc.footballmgr.au", "team-dashboard-dev.onrender.com"]) {
      asked.headers = { host };
      const Page = await loadPage();
      const el = await Page();
      expect(el.type, host).toBe(SignInPageStub);
      expect(el.props, host).toEqual({ host, screen: "noteam", email: "me@a.com", viewAs: false });
    }
    expect(redirect).not.toHaveBeenCalled();
  });

  it("a super admin viewing as someone with no access gets the view-as card, not the admin's", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    isAdminEmail.mockImplementation((e) => e === "boss@dam.fund");
    cookieJar.values.view_as = encodeURIComponent("nobody@x.com");
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    const Page = await loadPage();
    const el = await Page();
    expect(membershipsForEmail).toHaveBeenCalledWith("nobody@x.com");
    expect(el.type).toBe(SignInPageStub);
    expect(el.props).toMatchObject({ screen: "noteam", email: "nobody@x.com", viewAs: true });
  });

  it("view-as resolves the other person's teams: two of theirs -> My teams", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    isAdminEmail.mockImplementation((e) => e === "boss@dam.fund");
    cookieJar.values.view_as = "mum@a.com";
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, B_COACH] });
    const Page = await loadPage();
    expect(await Page()).toEqual({ redirectedTo: "/teams" });
    expect(membershipsForEmail).toHaveBeenCalledWith("mum@a.com");
  });

  it("no session -> redirect to /login", async () => {
    auth.mockResolvedValue(null);
    redirect.mockImplementation(() => { throw new Error("NEXT_REDIRECT"); });
    const Page = await loadPage();
    await expect(Page()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/login");
  });
});

describe("app/page (legacy team-code mode)", () => {
  it("renders DashboardHost without touching auth or the directory", async () => {
    const Page = await loadPage({ authOn: false });
    const el = await Page();
    expect(el.type).toBe(DashboardHostStub);
    expect(el.props.canSwitch).toBeUndefined();
    expect(auth).not.toHaveBeenCalled();
    expect(membershipsForEmail).not.toHaveBeenCalled();
  });

  it("the page is for the team whose code was entered, and says so on every request", async () => {
    teamFromCookieHeader.mockImplementation(async (cookie) => (/site_auth=code-a/.test(cookie || "") ? { slug: "a", name: "Team A" } : null));
    asked.headers = { cookie: "site_auth=code-a" };
    const Page = await loadPage({ authOn: false });
    expect((await Page()).props.view).toEqual({ team: "a" });
    asked.headers = {};
    expect((await Page()).props.view).toBeUndefined();
  });
});

// The page keeps the team, hat and view-as it's opened with, and names them on
// every request (lib/pageView.js), so another tab can't move what it saves.
describe("app/page (account mode): the view the page is opened with", () => {
  it("the team and the hat worn: act_as when the login holds it, else the strongest", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH, A_PARENT, B_COACH] });
    cookieJar.values.team_slug = "a";
    const Page = await loadPage();
    expect((await Page()).props.view).toEqual({ team: "a", role: "coach" });
    cookieJar.values.act_as = "parent";
    expect((await Page()).props.view).toEqual({ team: "a", role: "parent" });
    cookieJar.values.act_as = "viewer"; // not held: the strongest, as the routes would wear
    expect((await Page()).props.view).toEqual({ team: "a", role: "coach" });
    cookieJar.values.team_slug = "b";
    expect((await Page()).props.view).toEqual({ team: "b", role: "coach" });
  });

  it("a super admin viewing as someone opens a read-only page, in that person's hat", async () => {
    auth.mockResolvedValue({ user: { email: "boss@club.test" } });
    isAdminEmail.mockImplementation((e) => e === "boss@club.test");
    cookieJar.values.view_as = "mum@a.com";
    membershipsForEmail.mockResolvedValue({ memberships: [A_PARENT] });
    const Page = await loadPage();
    expect((await Page()).props.view).toEqual({ team: "a", role: "parent", viewingAs: true });
  });
});

// FootballMGR's own address shows the page about the service at "/", whoever
// asks: nobody is looked up and nobody is sent to sign in. A club's address,
// a development site and the service's onrender.com address go on as before.
describe("app/page at FootballMGR's own address", () => {
  it("www.footballmgr.au and footballmgr.au get the page about the service, signed in or not, in either mode", async () => {
    for (const headers of [{ host: "www.footballmgr.au" }, { host: "footballmgr.au" }, { "x-forwarded-host": "WWW.FootballMGR.au:443", host: "srv-abc:10000" }]) {
      for (const authOn of [true, false]) {
        for (const session of [null, { user: { email: "me@a.com" } }]) {
          asked.headers = headers;
          auth.mockResolvedValue(session);
          const Page = await loadPage({ authOn });
          const el = await Page();
          expect(el.type, JSON.stringify(headers)).toBe(SitePageStub);
          expect(el.props.page.key).toBe("overview");
        }
      }
    }
    expect(auth).not.toHaveBeenCalled();
    expect(membershipsForEmail).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("a club's address, a development site and the onrender.com address keep the team at \"/\"", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [A_COACH] });
    for (const host of ["olympicfc.footballmgr.au", "team-dashboard-dev.onrender.com", "team-dashboard.onrender.com", "www.olympicfc.footballmgr.au", "footballmgr.au.evil.com"]) {
      asked.headers = { host };
      const Page = await loadPage();
      expect((await Page()).type, host).toBe(DashboardHostStub);
    }
  });
});
