import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The MCP endpoint end to end, in process: a personal token made the way
// /connect makes one, then JSON-RPC requests to app/api/mcp as an MCP client
// sends them. Everything behind it is the real code (grants, the tool
// framework, lib/viewer, the /api/data, /api/rsvp and /api/duty routes,
// lib/store over an in-memory file system); only sign-in, the team registry,
// the directory and the fixture sync are stand-ins. Names and addresses are
// made up.
const { files, times, nextAuthAuth, memberships } = vi.hoisted(() => ({ files: new Map(), times: new Map(), nextAuthAuth: vi.fn(), memberships: new Map() }));

vi.mock("fs", () => ({
  promises: {
    readFile: async (p) => { if (!files.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return files.get(p); },
    writeFile: async (p, v) => { files.set(p, v); },
    mkdir: async () => {},
    unlink: async (p) => { files.delete(p); },
    rm: async (p) => { files.delete(p); },
    stat: async (p) => { if (!files.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return { mtimeMs: times.get(p) || 0 }; },
    open: async (p, flag) => {
      if (flag === "wx" && files.has(p)) { const e = new Error("EEXIST"); e.code = "EEXIST"; throw e; }
      files.set(p, ""); times.set(p, Date.now());
      return { close: async () => {} };
    }
  }
}));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: nextAuthAuth, signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock("next-auth/providers/resend", () => ({ default: vi.fn() }));
vi.mock("@auth/upstash-redis-adapter", () => ({ UpstashRedisAdapter: vi.fn() }));
vi.mock("@/lib/teams", () => ({
  teamBySlug: async (slug) => (slug === "u8" ? { slug: "u8", name: "U8 White" } : slug === "u10" ? { slug: "u10", name: "U10 Red" } : null),
  teamFromCookieHeader: async () => null,
  getTeams: async () => [{ slug: "u8", name: "U8 White" }, { slug: "u10", name: "U10 Red" }]
}));
vi.mock("@/lib/directory", () => ({
  membershipsForEmail: async (email) => ({ email, memberships: memberships.get(email) || [] }),
  isAdminEmail: () => false,
  isClubAdminEmail: async () => false,
  viewingAs: () => null
}));
vi.mock("@/app/api/sync/route", () => ({ GET: async () => Response.json({ ok: true }) }));
vi.mock("@/lib/clubLogoStore", () => ({ withCrestsSafely: async (d) => d, withoutCrests: (d) => d }));

const ORIGIN = "https://club.example.test";
// Thursday 10 December 2026, 10am in Brisbane.
const NOW = Date.parse("2026-12-10T00:00:00Z");

const U8 = () => ({
  team: { name: "U8 White", ageGroup: "U8", strip: "Red", features: { fruitDuty: true, jerseyDuty: false, gkDuty: true }, sides: ["McKay", "McKain"] },
  players: [
    { id: "p1", name: "Sam S.", number: 7, parentEmails: ["mum@example.com"], guardians: [{ name: "Jo", mobile: "0400 000 001" }] },
    { id: "p2", name: "Mia T.", number: 3, parentEmails: ["dad@example.com"] },
    { id: "p3", name: "Levi H.", number: 9, parentEmails: [] }
  ],
  fixtures: [
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 4C", homeAway: "H", status: "upcoming", us: null, them: null, goals: [], assists: [], fruit: "", gk: "", availability: {} },
    { id: "f2", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1", homeAway: "A", status: "upcoming", us: null, them: null, goals: [], assists: [], fruit: "", gk: "", availability: {} },
    { id: "f3", round: 10, side: "McKain", dateISO: "2026-12-19", time: "09:30", opponent: "Tigers", venue: "Oxley – Field 2", homeAway: "A", status: "upcoming", us: null, them: null, goals: [], assists: [], fruit: "", gk: "", availability: {} },
    { id: "f0", round: 8, dateISO: "2026-12-05", time: "08:30", opponent: "Wolves", venue: "Perry Park", homeAway: "H", status: "played", us: 3, them: 2, goals: [{ pid: "p3", n: 2 }, { pid: "p1", n: 1 }], assists: [], fruit: "", gk: "" }
  ],
  sessions: [{ id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2026-12-31", availability: {} }]
});

let env;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  files.clear();
  memberships.clear();
  memberships.set("mum@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }]);
  memberships.set("coach@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }]);
  nextAuthAuth.mockResolvedValue({ user: { email: "someone-else@example.com" } });
  env = { ...process.env };
  Object.assign(process.env, { AUTH_SECRET: "test-secret", AUTH_URL: ORIGIN, MCP_ENABLED: "true" });
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});
afterEach(() => { vi.useRealTimers(); process.env = env; });

async function setup({ email = "mum@example.com", scopes = ["read", "write"] } = {}) {
  const store = await import("@/lib/store");
  await store.setData("u8", U8());
  const { createPersonalToken } = await import("@/lib/mcp/grants");
  const { token } = await createPersonalToken({ identity: { mode: "account", email }, name: "Test", scopes, days: 30 });
  const route = await import("@/app/api/mcp/route");
  let id = 0;
  const rpc = async (method, params, { auth = `Bearer ${token}`, accept = "application/json" } = {}) => {
    const res = await route.POST(new Request(ORIGIN + "/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept, ...(auth ? { authorization: auth } : {}), cookie: "authjs.session-token=someone-elses" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })
    }));
    const text = await res.text();
    return { res, status: res.status, body: text ? JSON.parse(text) : null };
  };
  const call = async (name, args) => {
    const r = await rpc("tools/call", { name, arguments: args });
    const result = r.body.result;
    return { text: result?.content?.map((c) => c.text).join("\n") || "", isError: !!result?.isError, error: r.body.error };
  };
  return { rpc, call, store, token };
}

describe("the MCP endpoint", () => {
  it("asks for sign-in without a token, and points the client at the site's metadata", async () => {
    const { rpc } = await setup();
    const r = await rpc("initialize", {}, { auth: null });
    expect(r.status).toBe(401);
    expect(r.res.headers.get("www-authenticate")).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`);
    const bad = await rpc("initialize", {}, { auth: "Bearer fmgr_pat_nope" });
    expect(bad.status).toBe(401);
    expect(bad.res.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  it("answers initialize with who the connection is for, even to a client that only accepts JSON", async () => {
    const { rpc } = await setup();
    const r = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(r.status).toBe(200);
    expect(r.body.result.serverInfo.name).toBe("football-mgr");
    expect(r.body.result.instructions).toContain("U8 White (Parent of Sam)");
    expect(r.body.result.instructions).toContain("Thu 10 Dec 2026");
    expect(r.res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("lists what a family can do, and only reads for a read-only token", async () => {
    const { rpc } = await setup();
    const names = (await rpc("tools/list", {})).body.result.tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["whoami", "get_schedule", "get_event", "set_availability", "set_duty"]));
    const ro = await setup({ scopes: ["read"] });
    const roNames = (await ro.rpc("tools/list", {})).body.result.tools.map((t) => t.name);
    expect(roNames).toContain("get_schedule");
    expect(roNames).not.toContain("set_availability");
    const tried = await ro.call("set_availability", { replies: [{ player: "Sam", event: "Saturday", status: "out" }] });
    expect(tried.isError || !!tried.error).toBe(true);
    expect((await ro.store.getData("u8")).fixtures[0].availability).toEqual({});
  });

  it("tells a family what's on, in Brisbane time, with their own replies only", async () => {
    const { call } = await setup();
    const r = await call("get_schedule", { when: "next 10 days" });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Sat 12 Dec");
    expect(r.text).toContain("Round 9 vs Rovers (home)");
    expect(r.text).toContain("kick-off 8:30am");
    expect(r.text).toContain("arrive by 8am");
    expect(r.text).toContain("home kit (red)");
    expect(r.text).toContain("today (Thu 10 Dec): Training, 5:30–6:30pm at Oxley Common");
    expect(r.text).toContain("Sam: no reply yet");
    expect(r.text).not.toMatch(/Replies: \d+ in/);
    expect(r.text).not.toContain("0400");
  });

  it("marks a family's own child out, through the site's own route", async () => {
    const { call, store } = await setup();
    const r = await call("set_availability", { replies: [{ player: "Sam", event: "Saturday", status: "out", reason: "Away at Nan's" }] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Sam: out (Away at Nan's) for Round 9 vs Rovers, Sat 12 Dec");
    const f1 = (await store.getData("u8")).fixtures.find((f) => f.id === "f1");
    expect(f1.availability.p1).toMatchObject({ status: "out", reason: "Away at Nan's", by: "Sam S." });
  });

  it("answers once for both games of a paired round", async () => {
    const { call, store } = await setup();
    const r = await call("set_availability", { replies: [{ player: "my kids", event: "19 Dec", status: "in" }] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("covers both the McKay and McKain games");
    const doc = await store.getData("u8");
    expect(doc.fixtures.find((f) => f.id === "f2").availability.p1.status).toBe("in");
    expect(doc.fixtures.find((f) => f.id === "f3").availability.p1.status).toBe("in");
  });

  it("replies to one week of a weekly training, by weekday", async () => {
    const { call, store } = await setup();
    const r = await call("set_availability", { replies: [{ player: "Sam", event: "training thursday", status: "out", reason: "Sick" }] });
    expect(r.isError).toBe(false);
    expect(r.text).toContain("Thu 10 Dec");
    expect((await store.getData("u8")).sessions[0].availability["2026-12-10"].p1.status).toBe("out");
  });

  it("won't let a family answer for someone else's child, and changes nothing", async () => {
    const { call, store } = await setup();
    const r = await call("set_availability", { replies: [{ player: "Mia", event: "Saturday", status: "out" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("You can only answer for your own child");
    expect((await store.getData("u8")).fixtures[0].availability).toEqual({});
  });

  it("won't reply to a game already played", async () => {
    const { call } = await setup();
    const r = await call("set_availability", { replies: [{ player: "Sam", event: "vs Wolves", status: "in" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/already happened|been played/);
  });

  it("lets a coach mark anyone, and see who's in with reasons and a reminder", async () => {
    const { call } = await setup({ email: "coach@example.com" });
    const w = await call("set_availability", { replies: [{ player: "Mia", event: "next game", status: "out", reason: "Sick" }] });
    expect(w.isError).toBe(false);
    const r = await call("get_event", { event: "Saturday" });
    expect(r.text).toContain("Out (1): Mia T. (Sick)");
    expect(r.text).toContain("Still to reply (2): Sam S., Levi H.");
    expect(r.text).toContain('Still need In or Out from Sam and Levi');
  });

  it("takes fruit for the family's child, and refuses the in-goal duty to a family", async () => {
    const { call, store } = await setup();
    const fruit = await call("set_duty", { event: "Saturday", duty: "fruit", action: "take" });
    expect(fruit.isError).toBe(false);
    expect(fruit.text).toContain("is now Sam S.'s family");
    expect((await store.getData("u8")).fixtures.find((f) => f.id === "f1").fruit).toBe("p1");
    const gk = await call("set_duty", { event: "Saturday", duty: "gk", action: "take" });
    expect(gk.isError).toBe(true);
    expect((await store.getData("u8")).fixtures.find((f) => f.id === "f1").gk).toBe("");
  });

  it("asks which side for a duty in a paired round", async () => {
    const { call } = await setup();
    const r = await call("set_duty", { event: "19 Dec", duty: "fruit", action: "take" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("McKay vs Lions at 8:30am and McKain vs Tigers at 9:30am");
  });

  it("gives the season record and a player's goals, counted as the site counts them", async () => {
    const { call } = await setup();
    expect((await call("get_stats", {})).text).toContain("played 1, won 1, drew 0, lost 0");
    const p = await call("get_squad", { player: "Levi" });
    expect(p.text).toContain("Goals: 2 this season (league)");
  });

  it("never reads the browser's cookies: the token alone says who is asking", async () => {
    const { call } = await setup();
    const r = await call("whoami", {});
    expect(r.text).toContain("Signed in as mum@example.com");
    expect(r.text).not.toContain("someone-else");
  });
});
