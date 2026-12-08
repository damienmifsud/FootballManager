import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Deleting and sign-in emails through an AI assistant (lib/mcp/tools/approve.js,
// lib/mcp/approvals.js): asked from the chat, nothing changes; the change
// waits for the person on /connect, and is made only when they approve it
// there, signed in as themselves, while the connection that asked is live
// and the thing is still as it was described. Names and addresses are made up.
const { files, times, nextAuthAuth, memberships, syncGet } = vi.hoisted(() => ({ files: new Map(), times: new Map(), nextAuthAuth: vi.fn(), memberships: new Map(), syncGet: vi.fn() }));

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
vi.mock("@/lib/teams", () => {
  const TEAMS = [{ slug: "u8", name: "U8 White" }, { slug: "u10", name: "U10 Red" }];
  return {
    teamBySlug: async (slug) => TEAMS.find((t) => t.slug === slug) || null,
    teamFromCookieHeader: async () => null,
    getTeams: async () => TEAMS
  };
});
vi.mock("@/lib/directory", () => ({
  membershipsForEmail: async (email) => ({ email, memberships: memberships.get(email) || [] }),
  isAdminEmail: () => false,
  isClubAdminEmail: async () => false,
  viewingAs: () => null
}));
vi.mock("@/app/api/sync/route", () => ({ GET: (...a) => syncGet(...a) }));
vi.mock("@/lib/clubLogoStore", () => ({ withCrestsSafely: async (d) => d, withoutCrests: (d) => d }));

const ORIGIN = "https://club.example.test";
const NOW = Date.parse("2026-12-10T00:00:00Z");


const U8 = () => ({
  team: { name: "U8 White", ageGroup: "U8", matchFormat: { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, subInterval: 5, formation: "2-3-1" }, strip: "Red" },
  players: [
    { id: "p1", name: "Sam S.", number: 7, parentEmails: ["mum@example.com"], coach: { ratings: { GK: 2, DEF: 3, MID: null, FWD: null }, note: "Quick" } },
    { id: "p2", name: "Mia T.", number: 3, parentEmails: ["dad@example.com"] },
    { id: "p3", name: "Levi H.", number: 9, parentEmails: [] },
    { id: "p4", name: "Sam K.", number: 4, parentEmails: [] }
  ],
  fixtures: [
    { id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", homeAway: "H", status: "upcoming", availability: { p1: { status: "in" } } },
    { id: "w1", dateISO: "2026-12-16", time: "18:00", opponent: "Redlands", homeAway: "H", status: "upcoming", comp: "wc", compName: "Winter Cup", availability: {} }
  ],
  sessions: [{ id: "s1", title: "Training", recur: "weekly", weekday: 2, time: "17:00", availability: {} }]
});

let env;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  files.clear();
  memberships.clear();
  memberships.set("mum@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }]);
  memberships.set("coach@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }]);
  memberships.set("both@example.com", [
    { teamSlug: "u8", teamName: "U8 White", role: "coach" },
    { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p2", playerName: "Mia T." }
  ]);
  nextAuthAuth.mockResolvedValue({ user: { email: "someone-else@example.com" } });
  syncGet.mockReset();
  syncGet.mockImplementation(async () => Response.json({ ok: true, changes: [] }));
  env = { ...process.env };
  Object.assign(process.env, { AUTH_SECRET: "test-secret", AUTH_URL: ORIGIN, MCP_ENABLED: "true" });
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});
afterEach(() => { vi.useRealTimers(); process.env = env; });

async function setup({ email = "coach@example.com", start = U8() } = {}) {
  const store = await import("@/lib/store");
  await store.setData("u8", start);
  const { createPersonalToken } = await import("@/lib/mcp/grants");
  const { token } = await createPersonalToken({ identity: { mode: "account", email }, name: "Test", scopes: ["read", "write"], days: 30 });
  const route = await import("@/app/api/mcp/route");
  let id = 0;
  const rpc = async (method, params) => {
    const res = await route.POST(new Request(ORIGIN + "/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })
    }));
    return JSON.parse(await res.text()).result;
  };
  const call = async (name, args) => {
    const result = await rpc("tools/call", { name, arguments: args });
    return { text: result?.content?.map((c) => c.text).join("\n") || "", isError: !!result?.isError };
  };
  const tools = async () => (await rpc("tools/list", {})).tools.map((t) => t.name);
  const doc = () => store.getData("u8");
  const page = async (method, url, body, { who = email, from = "same-origin" } = {}) => {
    nextAuthAuth.mockResolvedValue({ user: { email: who } });
    const mod = await import(url === "/api/mcp-approvals" ? "@/app/api/mcp-approvals/route" : "@/app/api/mcp-tokens/route");
    const res = await mod[method](new Request(ORIGIN + url, { method, headers: { "content-type": "application/json", "sec-fetch-site": from, origin: ORIGIN }, ...(body ? { body: JSON.stringify(body) } : {}) }));
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const waiting = async (who) => (await page("GET", "/api/mcp-tokens", null, { who })).data.approvals || [];
  const decide = (id, approve, opts) => page("POST", "/api/mcp-approvals", { id, approve }, opts);
  return { call, tools, doc, store, waiting, decide, token };
}

const codeIn = (text) => /confirm "([0-9a-f]{8})"/.exec(text)?.[1];

// Read back (nothing saved), then the same call with the code saves.
async function twoStep(h, tool, args, readBack) {
  const before = JSON.stringify(await h.doc());
  const first = await h.call(tool, args);
  expect(first.isError, first.text).toBe(true);
  expect(first.text).toContain("Not saved yet. On U8 White: ");
  if (readBack) expect(first.text).toContain(readBack);
  expect(JSON.stringify(await h.doc())).toBe(before);
  const code = codeIn(first.text);
  expect(code, first.text).toBeTruthy();
  const second = await h.call(tool, { ...args, confirm: code });
  expect(second.isError, second.text).toBe(false);
  expect(second.text).toMatch(/^Saved/);
  return { first, second, code };
}



async function asked(h, tool, args) {
  const before = JSON.stringify(await h.doc());
  const r = await h.call(tool, args);
  expect(r.isError, r.text).toBe(true);
  expect(r.text).toContain("Not done: this needs the person's own approval on the site.");
  expect(r.text).toContain(ORIGIN + "/connect#approve");
  expect(JSON.stringify(await h.doc())).toBe(before);
  const list = await h.waiting();
  expect(list.length).toBe(1);
  return list[0];
}

describe("who sees them", () => {
  it("a coach does, a family doesn't", async () => {
    expect(await (await setup()).tools()).toEqual(expect.arrayContaining(["delete_from_team", "set_login_email"]));
    const list = await (await setup({ email: "mum@example.com" })).tools();
    expect(list).not.toContain("delete_from_team");
    expect(list).not.toContain("set_login_email");
  });
});

describe("deleting a game", () => {
  it("waits for approval on /connect, then deletes it", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    expect(a.summary).toContain("Delete the game Round 9, vs Rovers, Sat 12 Dec 2026 8:30am from U8 White, with everyone's replies to it.");
    expect(a.team).toBe("U8 White");
    const r = await h.decide(a.id, true);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.text).toContain("Deleted the game");
    const d = await h.doc();
    expect(d.fixtures.map((f) => f.id)).toEqual(["w1"]);
    expect(await h.waiting()).toEqual([]);
    const { getMcpLog } = await import("@/lib/store");
    const log = await getMcpLog();
    expect(log.some((e) => e.event === "approved" && e.tool === "delete_from_team")).toBe(true);
    expect(log.some((e) => e.event === "change" && e.tool === "delete_from_team")).toBe(true);
  });
  it("declined, nothing changes", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "Saturday" });
    const r = await h.decide(a.id, false);
    expect(r.data.text).toContain("Declined");
    expect((await h.doc()).fixtures).toHaveLength(2);
    expect(await h.waiting()).toEqual([]);
  });
  it("approved twice, done once", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    expect((await h.decide(a.id, true)).status).toBe(200);
    expect((await h.decide(a.id, true)).status).toBe(404);
  });
  it("asked again, still one waiting", async () => {
    const h = await setup();
    await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    const r = await h.call("delete_from_team", { what: "game", which: "game:f1" });
    expect(r.text).toContain("already waiting");
    expect(await h.waiting()).toHaveLength(1);
  });
  it("a game from the league's draw is not deleted: it's cancelled", async () => {
    const start = U8();
    start.fixtures[0].squadiId = "sq1";
    const h = await setup({ start });
    const r = await h.call("delete_from_team", { what: "game", which: "game:f1" });
    expect(r.text).toContain("Cancel it instead");
    expect(await h.waiting()).toEqual([]);
  });
  it("changed since it was asked, nothing changes", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:w1" });
    const d = await h.doc();
    d.fixtures[1].availability = { p2: { status: "in" } };
    await h.store.setData("u8", d);
    const r = await h.decide(a.id, true);
    expect(r.status).toBe(409);
    expect(r.data.error).toContain("has changed since");
    expect((await h.doc()).fixtures).toHaveLength(2);
  });
  it("not once the connection has ended", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    const { listGrants, revokeGrant } = await import("@/lib/mcp/grants");
    for (const g of await listGrants({ mode: "account", email: "coach@example.com" })) await revokeGrant(g.id);
    const r = await h.decide(a.id, true);
    expect(r.status).toBe(410);
    expect((await h.doc()).fixtures).toHaveLength(2);
  });
  it("only the person it's for can answer, only from the site's page", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    expect(await h.waiting("both@example.com")).toEqual([]);
    expect((await h.decide(a.id, true, { who: "both@example.com" })).status).toBe(404);
    expect((await h.decide(a.id, true, { from: "cross-site" })).status).toBe(403);
    expect((await h.doc()).fixtures).toHaveLength(2);
    expect(await h.waiting()).toHaveLength(1);
  });
});

describe("the dashboard's count", () => {
  it("says how many are waiting, for the signed-in person only", async () => {
    const h = await setup();
    const count = async (who) => {
      nextAuthAuth.mockResolvedValue({ user: { email: who } });
      const { GET } = await import("@/app/api/mcp-approvals/route");
      const res = await GET(new Request(ORIGIN + "/api/mcp-approvals"));
      return (await res.json()).waiting;
    };
    expect(await count("coach@example.com")).toBe(0);
    await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    expect(await count("coach@example.com")).toBe(1);
    expect(await count("both@example.com")).toBe(0);
  });
});

describe("deleting training and players", () => {
  it("a weekly training goes for every week", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "training", which: "session:s1" });
    expect(a.summary).toContain("every week of it");
    expect((await h.decide(a.id, true)).status).toBe(200);
    expect((await h.doc()).sessions).toEqual([]);
  });
  it("removes a player", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "player", which: "Levi" });
    expect(a.summary).toContain('Remove "Levi H." (#9)');
    expect((await h.decide(a.id, true)).status).toBe(200);
    expect((await h.doc()).players.map((p) => p.id)).toEqual(["p1", "p2", "p4"]);
  });
});

describe("sign-in emails", () => {
  it("adds a parent's email once approved", async () => {
    const h = await setup();
    const a = await asked(h, "set_login_email", { player: "Levi", change: "add_parent", email: "Gran@Example.com", parent_name: "Gran" });
    expect(a.summary).toContain("Add gran@example.com");
    expect((await h.decide(a.id, true)).status).toBe(200);
    const p = (await h.doc()).players.find((x) => x.id === "p3");
    expect(p.parentEmails).toEqual(["gran@example.com"]);
    expect(p.guardians).toEqual([{ name: "Gran", mobile: "", email: "gran@example.com" }]);
  });
  it("removes one, and sets and clears a player's own", async () => {
    const h = await setup();
    let a = await asked(h, "set_login_email", { player: "Mia", change: "remove_parent", email: "dad@example.com" });
    await h.decide(a.id, true);
    expect((await h.doc()).players.find((x) => x.id === "p2").parentEmails).toEqual([]);
    a = await asked(h, "set_login_email", { player: "Mia", change: "set_own", email: "mia@example.com" });
    await h.decide(a.id, true);
    expect((await h.doc()).players.find((x) => x.id === "p2").email).toBe("mia@example.com");
    a = await asked(h, "set_login_email", { player: "Mia", change: "clear_own" });
    await h.decide(a.id, true);
    expect((await h.doc()).players.find((x) => x.id === "p2").email).toBeUndefined();
  });
  it("an address already a player's own is refused", async () => {
    const start = U8();
    start.players[2].email = "levi@example.com";
    const h = await setup({ start });
    const r = await h.call("set_login_email", { player: "Mia", change: "set_own", email: "levi@example.com" });
    expect(r.text).toContain('already "Levi H."\'s own sign-in');
  });
});

describe("what the reviewer found", () => {
  it("an older player record keeps every parent when one is added", async () => {
    const start = U8();
    start.players[2] = { id: "p3", name: "Levi H.", number: 9, parentName: "Jo", parentContact: "0400 000 000", parentEmails: ["jo@example.com", "kim@example.com"] };
    const h = await setup({ start });
    const a = await asked(h, "set_login_email", { player: "Levi", change: "add_parent", email: "new@example.com" });
    await h.decide(a.id, true);
    const p = (await h.doc()).players.find((x) => x.id === "p3");
    expect(p.guardians).toEqual([
      { name: "Jo", mobile: "0400 000 000", email: "jo@example.com" },
      { name: "", mobile: "", email: "kim@example.com" },
      { name: "", mobile: "", email: "new@example.com" }
    ]);
    expect(p.parentEmails).toEqual(["jo@example.com", "kim@example.com", "new@example.com"]);
    expect(p.parentName).toBe("Jo");
  });
  it("removing one from an older record keeps the others in guardians", async () => {
    const start = U8();
    start.players[2] = { id: "p3", name: "Levi H.", number: 9, parentName: "Jo", parentContact: "", parentEmails: ["jo@example.com", "kim@example.com"] };
    const h = await setup({ start });
    const a = await asked(h, "set_login_email", { player: "Levi", change: "remove_parent", email: "kim@example.com" });
    await h.decide(a.id, true);
    const p = (await h.doc()).players.find((x) => x.id === "p3");
    expect(p.guardians).toEqual([{ name: "Jo", mobile: "", email: "jo@example.com" }]);
    expect(p.parentEmails).toEqual(["jo@example.com"]);
  });
  it("runs with no more than the asking call could do", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    const { mcpGet, mcpPut } = await import("@/lib/store");
    const rec = await mcpGet("approval", a.id);
    await mcpPut("approval", a.id, { ...rec, scopes: ["read"] }, 600);
    const r = await h.decide(a.id, true);
    expect(r.status).toBe(409);
    expect((await h.doc()).fixtures).toHaveLength(2);
  });
  it("asked again after the team changed, the new wording replaces the old", async () => {
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:w1" });
    const d = await h.doc();
    d.fixtures[1].availability = { p2: { status: "in" } };
    await h.store.setData("u8", d);
    await h.call("delete_from_team", { what: "game", which: "game:w1" });
    const list = await h.waiting();
    expect(list).toHaveLength(1);
    expect(list[0].id).not.toBe(a.id);
    expect(list[0].summary).toContain("with everyone's replies to it");
    expect((await h.decide(list[0].id, true)).status).toBe(200);
  });
  it("asked before midnight, approved after", async () => {
    vi.setSystemTime(Date.parse("2026-12-11T13:55:00Z")); // 11:55pm Friday in Brisbane
    const h = await setup();
    const a = await asked(h, "delete_from_team", { what: "game", which: "game:f1" });
    vi.setSystemTime(Date.parse("2026-12-11T14:10:00Z")); // 12:10am Saturday, the game's day
    expect((await h.decide(a.id, true)).status).toBe(200);
  });
});
