import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// A coach's changes to games, players and the team's details through an AI
// assistant (lib/mcp/tools/coachDoc.js), end to end through the MCP endpoint:
// read back first, saved only with the code; saved as the whole document
// with its number, so a page left open can't undo it, and replies that land
// meanwhile are kept. Names and addresses are made up.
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
  sessions: []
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
  return { call, tools, doc, store };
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


const fx = async (h, id) => (await h.doc()).fixtures.find((f) => f.id === id);

describe("who sees them", () => {
  const TOOLS = ["add_game", "update_game", "record_result", "add_player", "update_player", "update_team_details"];
  it("a coach does, a family doesn't", async () => {
    expect(await (await setup()).tools()).toEqual(expect.arrayContaining(TOOLS));
    const list = await (await setup({ email: "mum@example.com" })).tools();
    for (const t of TOOLS) expect(list).not.toContain(t);
  });
});

describe("add_game", () => {
  it("reads back, then adds the game with the code", async () => {
    const h = await setup();
    await twoStep(h, "add_game", { date: "2026-12-19", time: "6:15pm", opponent: "Lions", home_away: "away", venue: "Lions Park" }, "a new game: vs Lions, Sat 19 Dec, 6:15pm, away, at Lions Park.");
    const d = await h.doc();
    const g = d.fixtures.find((f) => f.opponent === "Lions");
    expect(g).toMatchObject({ dateISO: "2026-12-19", time: "18:15", homeAway: "A", venue: "Lions Park", status: "upcoming", us: null, them: null, goals: [], assists: [], manual: true });
    expect(g.id).toMatch(/^[0-9a-f]{7}$/);
    expect(Number.isInteger(d._rev)).toBe(true);
    expect(d._page).toMatch(/^mcp-/);
    // The other games and their replies are as they were.
    expect(d.fixtures.find((f) => f.id === "f1").availability).toEqual({ p1: { status: "in" } });
  });
  it("warns of a game already that day", async () => {
    const h = await setup();
    const r = await h.call("add_game", { date: "2026-12-12", time: "10:00", opponent: "Rovers", home_away: "home" });
    expect(r.text).toContain("already has");
    expect(r.text).toContain("game:f1");
  });
  it("a time it can't read is refused", async () => {
    const h = await setup();
    const r = await h.call("add_game", { date: "2026-12-19", time: "soon", opponent: "Lions", home_away: "home" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("isn't a time");
  });
});

describe("update_game", () => {
  it("moves a game the coach added", async () => {
    const h = await setup();
    await twoStep(h, "update_game", { game: "game:f1", time: "9:00am", venue: "Field 2" }, "kick-off 8:30am to 9am");
    expect(await fx(h, "f1")).toMatchObject({ time: "09:00", venue: "Field 2", availability: { p1: { status: "in" } } });
  });
  it("won't move a game from the league's draw, but cancels it", async () => {
    const start = U8();
    start.fixtures[0].squadiId = "sq1";
    const h = await setup({ start });
    const r = await h.call("update_game", { game: "game:f1", time: "09:00" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("league's draw");
    await twoStep(h, "update_game", { game: "game:f1", status: "cancelled" }, "cancelled");
    expect((await fx(h, "f1")).status).toBe("cancelled");
  });
  it("names a game in words, or asks", async () => {
    const h = await setup();
    const r = await h.call("update_game", { game: "Saturday", notes: "Bring water" });
    expect(r.text).toContain("Not saved yet");
    expect(r.text).toContain("game:f1");
  });
  it("sets the kit for one game and back", async () => {
    const h = await setup();
    await twoStep(h, "update_game", { game: "game:f1", kit: "away" }, "the team's usual kit to the away kit");
    expect((await fx(h, "f1")).strip).toBe("Blue");
    await twoStep(h, "update_game", { game: "game:f1", kit: "usual" });
    expect((await fx(h, "f1")).strip).toBeUndefined();
  });
});

describe("record_result", () => {
  const played = () => { const s = U8(); s.fixtures[0].dateISO = "2026-12-06"; return s; };
  it("records the score, scorers and assists", async () => {
    const h = await setup({ start: played() });
    await twoStep(h, "record_result", { game: "game:f1", us: 3, them: 1, scorers: [{ player: "Mia", count: 2 }, { player: "Levi", count: 1 }], assists: [{ player: "player:p1", count: 1 }] }, "the score no score to 3–1 (marked played)");
    expect(await fx(h, "f1")).toMatchObject({ status: "played", us: 3, them: 1, goals: [{ pid: "p2", n: 2 }, { pid: "p3", n: 1 }], assists: [{ pid: "p1", n: 1 }], availability: { p1: { status: "in" } } });
  });
  it("more goals by players than the score is refused", async () => {
    const h = await setup({ start: played() });
    const r = await h.call("record_result", { game: "game:f1", us: 1, them: 0, scorers: [{ player: "Mia", count: 2 }] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("more than the 1");
  });
  it("a game not yet played is refused", async () => {
    const h = await setup();
    const r = await h.call("record_result", { game: "game:f1", us: 1, them: 0 });
    expect(r.text).toContain("hasn't been played yet");
  });
});

describe("players", () => {
  it("adds a player", async () => {
    const h = await setup();
    await twoStep(h, "add_player", { name: "Ava", surname: "Q.", number: 11, position: "FWD" }, "a new player: Ava Q. #11, FWD.");
    const p = (await h.doc()).players.find((x) => x.name === "Ava");
    expect(p).toMatchObject({ surname: "Q.", number: 11, position: "FWD", parentEmails: [] });
  });
  it("warns of a shirt number taken", async () => {
    const h = await setup();
    const r = await h.call("add_player", { name: "Zoe", number: 7 });
    expect(r.text).toContain("#7 is already Sam S.'s");
  });
  it("changes a number and position, keeping ratings and emails", async () => {
    const h = await setup();
    await twoStep(h, "update_player", { player: "Mia", number: 5, position: "DEF" }, "number 3 to 5; position not set to DEF");
    const p = (await h.doc()).players.find((x) => x.id === "p2");
    expect(p).toMatchObject({ number: 5, position: "DEF", parentEmails: ["dad@example.com"] });
    expect((await h.doc()).players[0].coach.note).toBe("Quick");
  });
});

describe("update_team_details", () => {
  it("sets the WhatsApp link and refuses one that isn't", async () => {
    const h = await setup();
    const bad = await h.call("update_team_details", { whatsapp: "https://evil.example/x" });
    expect(bad.isError).toBe(true);
    await twoStep(h, "update_team_details", { whatsapp: "https://chat.whatsapp.com/AbC123", division: "Div 2" });
    expect((await h.doc()).team).toMatchObject({ whatsapp: "https://chat.whatsapp.com/AbC123", division: "Div 2", name: "U8 White", strip: "Red" });
  });
});

describe("saving alongside the site", () => {
  it("a page open from before can't undo it", async () => {
    const h = await setup();
    // A page loads the team (never saved with a number yet), then the
    // assistant adds a game, then the page saves its copy.
    const pageCopy = await h.store.getData("u8");
    await twoStep(h, "add_game", { date: "2026-12-19", time: "09:00", opponent: "Lions", home_away: "home" });
    // What the page sends (lib/clientStorage.js): the number it read, 0 for
    // none. The route refuses it (412) when isStale says so.
    const { isStale, saveMarks } = await import("@/lib/saveGuard");
    const stored = await h.doc();
    expect(stored._rev).toBe(1);
    expect(isStale(stored, saveMarks({ _rev: 0, ...pageCopy, _page: "page-1" }))).toBe(true);
    expect((await h.doc()).fixtures.some((f) => f.opponent === "Lions")).toBe(true);
  });
  it("a reply that lands between read-back and yes is kept", async () => {
    const h = await setup({ start: (() => { const s = U8(); s.fixtures[0].dateISO = "2026-12-06"; return s; })() });
    const first = await h.call("record_result", { game: "game:f1", us: 2, them: 2 });
    const d = await h.doc();
    d.fixtures[0].availability.p2 = { status: "out" };
    await h.store.setData("u8", d);
    const r = await h.call("record_result", { game: "game:f1", us: 2, them: 2, confirm: codeIn(first.text) });
    expect(r.isError, r.text).toBe(false);
    expect((await fx(h, "f1")).availability).toEqual({ p1: { status: "in" }, p2: { status: "out" } });
  });
});

describe("fixes from a Grok Bot test run", () => {
  const old = () => { const s = U8(); s.fixtures.push({ id: "o1", round: 1, dateISO: "2020-01-04", time: "09:00", opponent: "Test FC", homeAway: "H", status: "played", us: 3, them: 1, goals: [{ pid: "p2", n: 3 }], assists: [] }); return s; };
  it("a game dated outside the season isn't in its record or scorers, and is said to be left out", async () => {
    const h = await setup({ start: old() });
    const r = await h.call("get_stats", {});
    expect(r.text).toContain("No season results recorded yet.");
    expect(r.text).toContain("Not in the season record (dated outside the season, Thu 1 Jan 2026 to Thu 31 Dec 2026): 1 game, vs Test FC Sat 4 Jan 2020 3–1.");
    const { computeStats } = await import("@/lib/dashboardData");
    expect(computeStats(await h.doc()).scorers).toEqual([]);
  });
  it("adding a game outside the season says its result won't count", async () => {
    const h = await setup();
    const r = await h.call("add_game", { date: "2020-01-04", time: "09:00", opponent: "Test FC", home_away: "home" });
    expect(r.text).toContain("That day is outside the team's season (Thu 1 Jan 2026 to Thu 31 Dec 2026), so its result won't count in the season record.");
  });
  it("whoami says what a coach can change from the chat", async () => {
    const r = await (await setup()).call("whoami", {});
    expect(r.text).toContain("For a coach it can also add, change or cancel a game");
    expect(r.text).toContain("Never from the chat: deleting a game, training or player");
    expect(r.text).not.toContain("adding or changing games");
    const mum = await (await setup({ email: "mum@example.com" })).call("whoami", {});
    expect(mum.text).not.toContain("For a coach");
  });
  it("a number out of range is refused in words, never moved into range", async () => {
    const h = await setup();
    const r = await h.call("add_player", { name: "Zed", number: 150 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Shirt numbers go from 0 to 99.");
    expect((await h.doc()).players).toHaveLength(4);
    expect((await h.call("record_result", { game: "game:f1", us: -1, them: 0 })).text).toContain("Scores go from 0 to 99.");
  });
  it("a code lapses when the game changes after the read-back, or after half an hour", async () => {
    const h = await setup();
    const first = await h.call("update_game", { game: "game:f1", kit: "away" });
    const d = await h.doc();
    d.fixtures[0].venue = "Field 9";
    await h.store.setData("u8", d);
    const r = await h.call("update_game", { game: "game:f1", kit: "away", confirm: codeIn(first.text) });
    expect(r.text).toContain("That code doesn't match");
    expect((await fx(h, "f1")).strip).toBeUndefined();
    // Replies landing don't make it lapse.
    const again = await h.call("update_game", { game: "game:f1", kit: "away" });
    d.fixtures[0].availability = { p1: { status: "in" }, p2: { status: "out" } };
    await h.store.setData("u8", d);
    expect((await h.call("update_game", { game: "game:f1", kit: "away", confirm: codeIn(again.text) })).text).toMatch(/^Saved/);
    // Half an hour later, a code no longer saves.
    const late = await h.call("update_game", { game: "game:f1", kit: "home" });
    vi.setSystemTime(NOW + 31 * 60 * 1000);
    expect((await h.call("update_game", { game: "game:f1", kit: "home", confirm: codeIn(late.text) })).text).toContain("over 15 minutes old");
  });
  it("in goal: someone who replied Out is saved, and said so", async () => {
    const h = await setup();
    const d = await h.doc();
    d.team.features = { ...(d.team.features || {}), gkDuty: true };
    d.fixtures[0].availability = { p2: { status: "out", reason: "Sick" } };
    await h.store.setData("u8", d);
    const r = await h.call("set_duty", { event: "game:f1", duty: "gk", action: "assign", player: "Mia" });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain("Note: Mia T. has replied Out for this game.");
  });
  it("days the schedule can't read are said to be the default", async () => {
    const h = await setup();
    const r = await h.call("get_schedule", { when: "blorp" });
    expect(r.text).toContain(`the next 14 days (I couldn't read "blorp" as days, so this is the next 14 days)`);
    expect((await h.call("get_schedule", { when: "upcoming" })).text).not.toContain("couldn't read");
  });
  it("'last game' with none in the past year says how far it looked", async () => {
    const h = await setup({ start: old() });
    const r = await h.call("get_event", { event: "last game" });
    expect(r.text).toContain("Games more than a year old aren't looked through.");
  });
});
