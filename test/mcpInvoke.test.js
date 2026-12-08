import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// lib/mcp/invoke.js: an AI assistant's tool calls the site's own route, in
// process, as the person its token belongs to, so the route makes every
// permission decision as it does for a browser. The RSVP route here is the
// real one (and lib/viewer, lib/hats); the store, the team registry and the
// directory are stand-ins. /api/me is replaced by an echo, to see exactly the
// request a route is handed. Every name, address and code is made up.
const { nextAuthAuth, getData, setData, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  nextAuthAuth: vi.fn(), getData: vi.fn(), setData: vi.fn(), teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(),
  membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: nextAuthAuth, signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock("next-auth/providers/resend", () => ({ default: vi.fn() }));
vi.mock("@auth/upstash-redis-adapter", () => ({ UpstashRedisAdapter: vi.fn() }));
vi.mock("@/lib/store", async () => ({ getData, setData, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));
vi.mock("@/app/api/me/route", () => ({
  GET: async (req) => Response.json({
    url: req.url,
    cookie: req.headers.get("cookie"),
    authorization: req.headers.get("authorization"),
    host: req.headers.get("x-forwarded-host"),
    proto: req.headers.get("x-forwarded-proto"),
    teamSlug: req.cookies.get("team_slug")?.value ?? null,
    actAs: req.cookies.get("act_as")?.value ?? null,
    viewAs: req.cookies.get("view_as")?.value ?? null
  })
}));

const ORIGIN = "https://club.example.test";
const DOC = () => ({
  fixtures: [{ id: "f1", availability: {} }],
  players: [{ id: "p1", name: "Sam", parentEmails: ["mum@example.com"] }, { id: "p2", name: "Mia", parentEmails: ["dad@example.com"] }]
});
let saved, stored;
beforeEach(() => {
  vi.resetAllMocks();
  saved = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "test-secret";
  stored = DOC();
  getData.mockImplementation(async () => stored);
  setData.mockImplementation(async (slug, d) => { stored = d; });
  teamBySlug.mockImplementation(async (slug) => (slug === "a" ? { slug: "a", name: "Team A" } : null));
  viewingAs.mockReturnValue(null);
  nextAuthAuth.mockResolvedValue({ user: { email: "browser-cookie@example.com" } });
});
afterEach(() => { if (saved === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = saved; });

async function load() {
  vi.resetModules();
  const { callRoute, routeCookies } = await import("@/lib/mcp/invoke");
  const { runAsCaller } = await import("@/lib/mcp/caller");
  return { callRoute, routeCookies, runAsCaller };
}

describe("the request a route is handed", () => {
  it("carries the site's address, the team and hat, and nothing else", async () => {
    const { callRoute, runAsCaller } = await load();
    const r = await runAsCaller({ email: "mum@example.com" }, () => callRoute("me", { origin: ORIGIN, team: "a", as: "parent" }));
    expect(r.status).toBe(200);
    expect(r.data).toEqual({
      url: `${ORIGIN}/api/me`, cookie: "team_slug=a; act_as=parent", authorization: null,
      host: "club.example.test", proto: "https", teamSlug: "a", actAs: "parent", viewAs: null
    });
  });

  it("drops a team or hat that isn't a plain slug or a known hat, so no value can add a cookie", async () => {
    const { routeCookies } = await load();
    expect(routeCookies({ team: "a; view_as=boss@example.com", as: "coach; view_as=x" })).toBe("");
    expect(routeCookies({ as: "admin" })).toBe("");
  });

  it("never sets a team code or a whoami cookie, whatever it is handed", async () => {
    const { routeCookies } = await load();
    expect(routeCookies({ team: "a", code: "x", whoami: { kind: "parent", pid: "p1" }, site_auth: "x" })).toBe("team_slug=a");
  });

  it("never passes a query called key (the scheduled sync's secret)", async () => {
    const { callRoute, runAsCaller } = await load();
    const r = await runAsCaller({ email: "mum@example.com" }, () => callRoute("me", { origin: ORIGIN, query: { key: "guess", ifStale: 1 } }));
    expect(r.data.url).toBe(`${ORIGIN}/api/me?ifStale=1`);
  });

  it("only reaches the routes on its list, with their own methods", async () => {
    const { callRoute, runAsCaller } = await load();
    await runAsCaller({ email: "mum@example.com" }, async () => {
      await expect(callRoute("auth", { origin: ORIGIN })).rejects.toThrow(/no route/);
      await expect(callRoute("me", { method: "POST", origin: ORIGIN })).rejects.toThrow(/no POST/);
    });
  });

  it("refuses to run outside a tool call, where auth() would read the outer request", async () => {
    const { callRoute } = await load();
    await expect(callRoute("me", { origin: ORIGIN })).rejects.toThrow(/only inside a tool call/);
  });

  it("refuses an address that isn't plain http(s)", async () => {
    const { callRoute, runAsCaller } = await load();
    await runAsCaller({ email: "mum@example.com" }, async () => {
      await expect(callRoute("me", { origin: "javascript:alert(1)" })).rejects.toThrow(/bad origin/);
      await expect(callRoute("me", { origin: "https://user:pw@club.example.test" })).rejects.toThrow(/bad origin/);
    });
  });
});

describe("the site's own rules decide, as for a browser", () => {
  const reply = (playerId) => ({ method: "POST", origin: ORIGIN, team: "a", as: "parent", body: { kind: "game", id: "f1", playerId, status: "out", reason: "Sick" } });

  it("a parent's assistant replies for their own child, stamped as the website stamps it", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" }] });
    const { callRoute, runAsCaller } = await load();
    const r = await runAsCaller({ email: "mum@example.com" }, () => callRoute("rsvp", reply("p1")));
    expect(r.status).toBe(200);
    expect(stored.fixtures[0].availability.p1).toMatchObject({ status: "out", reason: "Sick", by: "Sam" });
    expect(membershipsForEmail).toHaveBeenCalledWith("mum@example.com");
    expect(nextAuthAuth).not.toHaveBeenCalled(); // the browser's cookie never counts
  });

  it("is refused for someone else's child, and nothing is saved", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" }] });
    const { callRoute, runAsCaller } = await load();
    const r = await runAsCaller({ email: "mum@example.com" }, () => callRoute("rsvp", reply("p2")));
    expect(r.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a team code can't be passed through: a call for nobody is refused", async () => {
    teamFromCookieHeader.mockImplementation(async () => ({ slug: "a", name: "Team A" }));
    const { callRoute, runAsCaller } = await load();
    const r = await runAsCaller({ email: null }, () => callRoute("rsvp", { ...reply("p2"), as: undefined, code: "right-code" }));
    expect(r.status).toBe(401);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a route that throws comes back as a 500 with its message", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" }] });
    setData.mockRejectedValue(new Error("Redis is down"));
    const { callRoute, runAsCaller } = await load();
    const r = await runAsCaller({ email: "mum@example.com" }, () => callRoute("rsvp", reply("p1")));
    expect(r).toEqual({ status: 500, ok: false, data: { error: "Redis is down" } });
  });
});
