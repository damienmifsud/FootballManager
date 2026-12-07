import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/session-plans: the club's session plans. Coaches of the club's teams
// and club admins read them; families and view-only logins never do.
const { auth, getData, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), getData: vi.fn(), teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(),
  membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", () => ({ getData }));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  getData.mockResolvedValue({ team: { name: "U10 Reds", club: "olympic-fc" } });
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function loadRoute({ authOn = true } = {}) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  return import("@/app/api/session-plans/route");
}
function session(membership) {
  auth.mockResolvedValue({ user: { email: "x@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "A", ...membership }] });
  teamBySlug.mockReturnValue({ slug: "a", name: "A" });
}
const list = () => fakeRequest({ url: "https://x.test/api/session-plans" });
const one = (key) => fakeRequest({ url: "https://x.test/api/session-plans?key=" + key });

describe("who reads the session plans", () => {
  it("a coach gets the club's plans, oldest week first", async () => {
    session({ role: "coach" });
    const { GET } = await loadRoute();
    const res = await GET(list());
    expect(res.status).toBe(200);
    const { plans } = await res.json();
    expect(plans.map((p) => p.key)).toEqual(["cycle1-week1", "cycle1-week2", "cycle1-week3", "cycle1-week4", "cycle1-week5"]);
    expect(plans[0]).toMatchObject({ title: "Cycle 1 · Week 1", weekOf: "2027-01-11", weekEnds: "2027-01-17" });
    // The list is the summary only: a plan's blocks come when it is opened.
    expect(plans[0].sessions[0].blocks).toBeUndefined();
  });

  it("a coach opens one plan in full", async () => {
    session({ role: "coach" });
    const { GET } = await loadRoute();
    const res = await GET(one("cycle1-week5"));
    expect(res.status).toBe(200);
    const { plan } = await res.json();
    expect(plan.title).toBe("Cycle 1 · Week 5");
    expect(plan.sessions[0].blocks[0].name).toBe("Arrival Games · King of the Court");
  });

  it("a club admin looking at the team reads them too", async () => {
    session({ role: "viewer", clubAdmin: true });
    const { GET } = await loadRoute();
    expect((await GET(list())).status).toBe(200);
    expect((await GET(one("cycle1-week1"))).status).toBe(200);
  });

  it("a parent, a player and a view-only login are refused", async () => {
    const { GET } = await loadRoute();
    session({ role: "parent", playerId: "p1", playerName: "Sam" });
    expect((await GET(list())).status).toBe(403);
    expect((await GET(one("cycle1-week1"))).status).toBe(403);
    session({ role: "viewer" });
    expect((await GET(list())).status).toBe(403);
  });

  it("a coach who is wearing the parent hat is refused", async () => {
    auth.mockResolvedValue({ user: { email: "x@a.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [
      { teamSlug: "a", teamName: "A", role: "coach" },
      { teamSlug: "a", teamName: "A", role: "parent", playerId: "p1", playerName: "Sam" }
    ] });
    teamBySlug.mockReturnValue({ slug: "a", name: "A" });
    const { GET } = await loadRoute();
    const req = fakeRequest({ url: "https://x.test/api/session-plans", headers: { "x-page-team": "a", "x-page-role": "parent" } });
    expect((await GET(req)).status).toBe(403);
  });

  it("nobody signed in is refused", async () => {
    auth.mockResolvedValue(null);
    const { GET } = await loadRoute();
    expect((await GET(list())).status).toBe(401);
  });
});

describe("which plans", () => {
  it("a team with no club set gets Olympic FC's", async () => {
    session({ role: "coach" });
    getData.mockResolvedValue({ team: { name: "U10 Reds" } });
    const { GET } = await loadRoute();
    expect((await (await GET(list())).json()).plans).toHaveLength(5);
  });

  it("another club's team gets none, and cannot open one by its key", async () => {
    session({ role: "coach" });
    getData.mockResolvedValue({ team: { name: "Lions U10", club: "lions-fc" } });
    const { GET } = await loadRoute();
    expect((await (await GET(list())).json()).plans).toEqual([]);
    expect((await GET(one("cycle1-week1"))).status).toBe(404);
  });

  it("a key no plan has is not found", async () => {
    session({ role: "coach" });
    const { GET } = await loadRoute();
    expect((await GET(one("cycle1-week9"))).status).toBe(404);
  });

  it("team-code mode, with no roles, reads them", async () => {
    teamFromCookieHeader.mockResolvedValue({ slug: "a", name: "A" });
    const { GET } = await loadRoute({ authOn: false });
    expect((await GET(list())).status).toBe(200);
  });
});
