import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// A coach's changes through an AI assistant (lib/mcp/tools/coach.js), end to
// end through the MCP endpoint: each is read back first and saves nothing;
// the same call with the code it gave saves exactly that; a code for other
// details, or for a team that has changed since, saves nothing. Families
// never see these tools, and a coach-parent's parent hat can't use them.
// Names and addresses are made up.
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

describe("who sees the coach tools", () => {
  const COACH_TOOLS = ["rate_player", "set_competition_squad", "update_team_settings", "set_league_link", "sync_fixtures"];
  it("a coach does, a family doesn't", async () => {
    const coach = await setup();
    expect(await coach.tools()).toEqual(expect.arrayContaining(COACH_TOOLS));
    const mum = await setup({ email: "mum@example.com" });
    const list = await mum.tools();
    for (const t of COACH_TOOLS) expect(list).not.toContain(t);
    const r = await mum.call("rate_player", { player: "Sam", ratings: { gk: 5 } });
    // Not a tool this connection has: no answer, and nothing changed.
    expect(r.text).toBe("");
    expect((await mum.doc()).players[0].coach.ratings.GK).toBe(2);
  });
});

describe("rate_player", () => {
  it("reads back from and to, then saves only that with the code", async () => {
    const h = await setup();
    await twoStep(h, "rate_player", { player: "Sam S.", ratings: { gk: 4, mid: 3 } }, "Sam S. (player:p1): GK rating from 2 to 4; MID rating from none to 3.");
    const p = (await h.doc()).players.find((x) => x.id === "p1");
    expect(p.coach).toEqual({ ratings: { GK: 4, DEF: 3, MID: 3, FWD: null }, note: "Quick" });
    // Replies are untouched.
    expect((await h.doc()).fixtures[0].availability).toEqual({ p1: { status: "in" } });
  });
  it("a name that could be two players asks", async () => {
    const h = await setup();
    const r = await h.call("rate_player", { player: "Sam", ratings: { gk: 4 } });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Which one?");
    expect(r.text).not.toContain("confirm");
  });
  it("a code for other details saves nothing", async () => {
    const h = await setup();
    const first = await h.call("rate_player", { player: "Sam S.", ratings: { gk: 4 } });
    const r = await h.call("rate_player", { player: "Sam S.", ratings: { gk: 5 }, confirm: codeIn(first.text) });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("That code doesn't match");
    expect(r.text).toContain("GK rating from 2 to 5");
    expect((await h.doc()).players[0].coach.ratings.GK).toBe(2);
  });
  it("a code from before another coach changed it saves nothing", async () => {
    const h = await setup();
    const first = await h.call("rate_player", { player: "Sam S.", ratings: { gk: 4 } });
    const d = await h.doc();
    d.players[0].coach = { ratings: { GK: 1, DEF: 3, MID: null, FWD: null }, note: "Quick" };
    await h.store.setData("u8", d);
    const r = await h.call("rate_player", { player: "Sam S.", ratings: { gk: 4 }, confirm: codeIn(first.text) });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("GK rating from 1 to 4");
    expect((await h.doc()).players[0].coach.ratings.GK).toBe(1);
  });
  it("the note: changed and cleared", async () => {
    const h = await setup();
    await twoStep(h, "rate_player", { player: "player:p1", note: "", clear: ["gk"] }, "GK rating from 2 to none; note cleared");
    expect((await h.doc()).players[0].coach).toEqual({ ratings: { GK: null, DEF: 3, MID: null, FWD: null }, note: "" });
  });
  it("nothing to change says so", async () => {
    const h = await setup();
    const r = await h.call("rate_player", { player: "Sam S.", ratings: { gk: 2 } });
    expect(r.text).toBe("Sam S. (player:p1) already has GK 2. Nothing to save.");
  });
  it("the audit log records the change", async () => {
    const h = await setup();
    await twoStep(h, "rate_player", { player: "Mia", ratings: { fwd: 5 } });
    const { getMcpLog } = await import("@/lib/store");
    const log = await getMcpLog();
    expect(log.some((e) => e.tool === "rate_player" && e.event === "change" && e.team === "u8" && e.who === "coach@example.com")).toBe(true);
  });
});

describe("set_competition_squad", () => {
  it("picks a squad and sets it back to everyone", async () => {
    const h = await setup();
    await twoStep(h, "set_competition_squad", { competition: "winter", remove: ["Levi"] }, "Winter Cup's squad changes from everyone on the team to 3 players: Sam S., Mia T. and Sam K. Read");
    expect((await h.doc()).competitionSquads).toEqual({ wc: ["p1", "p2", "p4"] });
    await twoStep(h, "set_competition_squad", { competition: "Winter Cup", everyone: true }, "to everyone on the team");
    expect((await h.doc()).competitionSquads).toEqual({});
  });
  it("a stored squad naming only players who have left reads back as the route saves it", async () => {
    const h = await setup({ start: { ...U8(), competitionSquads: { wc: ["gone1"] } } });
    const r = await h.call("set_competition_squad", { competition: "winter", remove: ["Levi"] });
    expect(r.text).toContain("already everyone on the team. Nothing to save.");
    await twoStep(h, "set_competition_squad", { competition: "winter", add: ["Levi"] }, "from everyone on the team to 1 player: Levi H.");
    expect((await h.doc()).competitionSquads).toEqual({ wc: ["p3"] });
  });
  it("an unknown competition is refused with the list", async () => {
    const h = await setup();
    const r = await h.call("set_competition_squad", { competition: "Spring Shield", add: ["Mia"] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Winter Cup");
  });
});

describe("update_team_settings", () => {
  it("what parents see, switch by switch", async () => {
    const h = await setup();
    await twoStep(h, "update_team_settings", { parents_see: { plan_before_kickoff: true } }, "parents will see lineup and sub plan before kick-off.");
    expect((await h.doc()).team.parentsSee.planBeforeKickoff).toBe(true);
    expect((await h.doc()).team.parentsSee.liveScore).toBe(true);
  });
  it("the match format, and a formation that doesn't fit is refused", async () => {
    const h = await setup();
    const bad = await h.call("update_team_settings", { match_format: { formation: "3-3-3" } });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("doesn't fit 6 outfield players");
    await twoStep(h, "update_team_settings", { match_format: { game_length: 50, formation: "3-2-1" } }, "game length (minutes) 40 to 50; formation 2-3-1 to 3-2-1.");
    expect((await h.doc()).team.matchFormat).toMatchObject({ gameLength: 50, formation: "3-2-1", playersOnField: 7 });
  });
  it("the season and the usual kit", async () => {
    const h = await setup();
    await twoStep(h, "update_team_settings", { season: { start: "2027-02-01", end: "2027-09-30" }, kit: "away" }, "the usual kit changes from the home kit to the away kit");
    const t = (await h.doc()).team;
    expect(t.season).toEqual({ startISO: "2027-02-01", endISO: "2027-09-30" });
    expect(t.strip).toBe("Blue");
  });
  it("an old season missing its last day doesn't break a change", async () => {
    const h = await setup({ start: { ...U8(), team: { ...U8().team, season: { startISO: "2026-01-01" } } } });
    await twoStep(h, "update_team_settings", { season: { start: "2027-01-01", end: "2027-06-30" } }, "the season to ");
  });
  it("a bad season is refused", async () => {
    const h = await setup();
    const r = await h.call("update_team_settings", { season: { start: "2027-09-30", end: "2027-02-01" } });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("the first not after the last");
  });
});

describe("set_league_link", () => {
  it("reads back and saves a Squadi link; refuses anything else", async () => {
    const h = await setup();
    const bad = await h.call("set_league_link", { url: "https://example.com/draw" });
    expect(bad.isError).toBe(true);
    const url = "https://registration.squadi.com/competitions?organisationKey=abc&yearId=7";
    expect(bad.text).toContain("not a Squadi link");
    expect((await h.doc()).squadi).toBeUndefined();
    const first = await h.call("set_league_link", { url });
    expect(first.text).toContain(`the league page will show the draw at ${url}.`);
    expect((await h.doc()).squadi).toBeUndefined();
    const second = await h.call("set_league_link", { url, confirm: codeIn(first.text) });
    expect(second.isError, second.text).toBe(false);
    expect((await h.doc()).squadi.mode).toBe("url");
  });
});

describe("sync_fixtures", () => {
  it("fetches at once and reports the changes", async () => {
    syncGet.mockImplementation(async () => Response.json({ ok: true, matchesSeen: 12, created: 1, changes: ["NEW — Round 11 vs Hawks: Sat 9 Jan 8:30am @ Perry Park"], checked: ["Squadi"] }));
    const h = await setup();
    const r = await h.call("sync_fixtures", {});
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain("checked 12 games on Squadi. 1 change:");
    expect(r.text).toContain("Round 11 vs Hawks");
    expect(syncGet).toHaveBeenCalledTimes(1);
    expect(new URL(syncGet.mock.calls[0][0].url).searchParams.get("ifStale")).toBe(null);
  });
  it("says when the team has nothing to fetch", async () => {
    syncGet.mockImplementation(async () => Response.json({ ok: true, changes: [], skipped: "no squadi config" }));
    const h = await setup();
    expect((await h.call("sync_fixtures", {})).text).toContain("has no draw the site can fetch");
  });
});
