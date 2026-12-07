import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The gate (lib/mcp/plain.js), end to end through the MCP endpoint as
// test/mcpEndpoint.test.js drives it: a change is saved in one step only
// when its event was named by a ref or by plain words (a day, "next", one
// kind, a time or part of the day, a round). Any other words are read back
// with the event's ref, and nothing is saved until that ref is sent back.
// Names and addresses are made up.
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
vi.mock("@/app/api/sync/route", () => ({ GET: async () => Response.json({ ok: true }) }));
vi.mock("@/lib/clubLogoStore", () => ({ withCrestsSafely: async (d) => d, withoutCrests: (d) => d }));

const ORIGIN = "https://club.example.test";
// Thursday 10 December 2026, 10am in Brisbane.
const NOW = Date.parse("2026-12-10T00:00:00Z");

const game = (g) => ({ homeAway: "H", status: "upcoming", us: null, them: null, goals: [], assists: [], fruit: "", gk: "", availability: {}, ...g });
const once = (s) => ({ recur: "once", location: "Perry Park", availability: {}, ...s });
// U8 White: Round 8 played; Round 9 vs Rovers on Sat 12 Dec; the Summer Cup
// carnival on Sun 13 Dec; a Junior Cup game on Wed 16 Dec; Parents vs Kids
// on Fri 18 Dec; Round 10 paired on Sat 19 Dec (McKay vs Lions, McKain vs
// Tigers); the Charity match vs Wolves on Sun 20 Dec; training Thursdays.
const U8 = () => ({
  team: { name: "U8 White", ageGroup: "U8", features: { fruitDuty: true, jerseyDuty: false, gkDuty: true }, sides: ["McKay", "McKain"] },
  players: [
    { id: "p1", name: "Sam S.", number: 7, parentEmails: ["mum@example.com"] },
    { id: "p2", name: "Mia T.", number: 3, parentEmails: ["dad@example.com"] },
    { id: "p3", name: "Levi H.", number: 9, parentEmails: [] }
  ],
  fixtures: [
    game({ id: "f0", round: 8, dateISO: "2026-12-05", time: "08:30", opponent: "Wolves", venue: "Perry Park", status: "played", us: 3, them: 2 }),
    game({ id: "f1", round: 9, dateISO: "2026-12-12", time: "08:30", opponent: "Rovers", venue: "Perry Park – Field 4C" }),
    game({ id: "k1", dateISO: "2026-12-13", time: "09:00", opponent: "Ipswich", carnivalId: "c1" }),
    game({ id: "k2", dateISO: "2026-12-13", time: "10:30", opponent: "Logan", carnivalId: "c1" }),
    game({ id: "fc", dateISO: "2026-12-16", time: "18:00", opponent: "Redlands", venue: "Redlands Park", compName: "Junior Cup" }),
    game({ id: "f2", round: 10, side: "McKay", dateISO: "2026-12-19", time: "08:30", opponent: "Lions", venue: "Oxley – Field 1", homeAway: "A" }),
    game({ id: "f3", round: 10, side: "McKain", dateISO: "2026-12-19", time: "09:30", opponent: "Tigers", venue: "Oxley – Field 2", homeAway: "A" })
  ],
  sessions: [
    { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 4, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31", availability: {} },
    once({ id: "c1", title: "Summer Cup", kind: "carnival", dateISO: "2026-12-13", time: "08:00", endTime: "13:00" }),
    once({ id: "ev", title: "Parents vs Kids", kind: "event", dateISO: "2026-12-18", time: "17:00" }),
    once({ id: "cw", title: "Charity match vs Wolves", kind: "event", dateISO: "2026-12-20", time: "14:00" })
  ]
});
// U10 Red: Round 3 vs Bulls on Sat 12 Dec at 10am, also at Perry Park.
const U10 = () => ({
  team: { name: "U10 Red", ageGroup: "U10", features: { fruitDuty: true, jerseyDuty: false, gkDuty: false } },
  players: [{ id: "q2", name: "Ava K.", number: 5, parentEmails: ["mum@example.com"] }],
  fixtures: [game({ id: "g1", round: 3, dateISO: "2026-12-12", time: "10:00", opponent: "Bulls", venue: "Perry Park – Field 2" })],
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
  nextAuthAuth.mockResolvedValue({ user: { email: "someone-else@example.com" } });
  env = { ...process.env };
  Object.assign(process.env, { AUTH_SECRET: "test-secret", AUTH_URL: ORIGIN, MCP_ENABLED: "true" });
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});
afterEach(() => { vi.useRealTimers(); process.env = env; });

async function setup({ email = "mum@example.com", docs = { u8: U8() } } = {}) {
  const store = await import("@/lib/store");
  for (const [slug, doc] of Object.entries(docs)) await store.setData(slug, doc);
  const { createPersonalToken } = await import("@/lib/mcp/grants");
  const { token } = await createPersonalToken({ identity: { mode: "account", email }, name: "Test", scopes: ["read", "write"], days: 30 });
  const route = await import("@/app/api/mcp/route");
  let id = 0;
  const call = async (name, args) => {
    const res = await route.POST(new Request(ORIGIN + "/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } })
    }));
    const result = JSON.parse(await res.text()).result;
    return { text: result?.content?.map((c) => c.text).join("\n") || "", isError: !!result?.isError };
  };
  // Every reply and duty on the person's teams, as "slug:event.player" and
  // "slug:game.duty=player".
  const written = async () => {
    const out = [];
    for (const slug of Object.keys(docs)) {
      const d = await store.getData(slug);
      for (const f of d.fixtures) {
        for (const pid of Object.keys(f.availability || {})) out.push(`${slug}:${f.id}.${pid}`);
        for (const k of ["fruit", "gk"]) if (f[k]) out.push(`${slug}:${f.id}.${k}=${f[k]}`);
      }
      for (const s of d.sessions) for (const [occ, m] of Object.entries(s.availability || {})) for (const pid of Object.keys(m || {})) out.push(`${slug}:${s.id}@${occ}.${pid}`);
    }
    return out.sort();
  };
  return { call, written };
}

const reply = (event, more = {}) => ({ replies: [{ player: "Sam", event, status: "out", reason: "Away", ...more }] });

describe("plain words save in one step", () => {
  it.each([
    ["Saturday", ["u8:f1.p1"]],
    ["Saturday's game", ["u8:f1.p1"]],
    ["the game on Saturday", ["u8:f1.p1"]],
    ["this Saturday", ["u8:f1.p1"]],
    ["next game", ["u8:f1.p1"]],
    ["the next match", ["u8:f1.p1"]],
    ["Round 9", ["u8:f1.p1"]],
    ["Rd 10", ["u8:f2.p1", "u8:f3.p1"]],
    ["R10 game", ["u8:f2.p1", "u8:f3.p1"]],
    ["the 8:30 game", ["u8:f1.p1"]],
    ["Saturday 8:30", ["u8:f1.p1"]],
    ["Sat 19 Dec", ["u8:f2.p1", "u8:f3.p1"]],
    ["training Thursday", ["u8:s1@2026-12-10.p1"]],
    ["tonight's training", ["u8:s1@2026-12-10.p1"]],
    ["Thursday 17 December training", ["u8:s1@2026-12-17.p1"]],
    ["the carnival", ["u8:c1@2026-12-13.p1"]],
    ["gala day", ["u8:c1@2026-12-13.p1"]],
    ["Sunday", ["u8:c1@2026-12-13.p1"]],
    ["Wednesday's game", ["u8:fc.p1"]],
    ["the event on 18/12", ["u8:ev@2026-12-18.p1"]],
    ["Sun 20 Dec afternoon", ["u8:cw@2026-12-20.p1"]]
  ])("%s", async (event, saved) => {
    const { call, written } = await setup();
    const r = await call("set_availability", reply(event));
    expect(r.isError, r.text).toBe(false);
    expect(r.text).not.toContain("Not saved yet");
    expect(await written()).toEqual(saved);
  });

  it("a date or a kind given apart from the event is plain too", async () => {
    for (const [r, saved] of [
      [{ event: "game", date: "2026-12-12" }, ["u8:f1.p1"]],
      [{ date: "2026-12-17", what: "training" }, ["u8:s1@2026-12-17.p1"]],
      [{ event: "Saturday", what: "game" }, ["u8:f1.p1"]]
    ]) {
      const { call, written } = await setup();
      const res = await call("set_availability", { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] });
      expect(res.isError, JSON.stringify(r)).toBe(false);
      expect(await written(), JSON.stringify(r)).toEqual(saved);
    }
  });

  it("a duty: a plain day or round, and a side label or kick-off time", async () => {
    for (const [args, saved] of [
      [{ event: "Saturday", duty: "fruit", player: "Sam" }, ["u8:f1.fruit=p1"]],
      [{ event: "next game", duty: "gk", player: "Levi" }, ["u8:f1.gk=p3"]],
      [{ event: "Round 10", side: "McKain", duty: "gk", player: "Levi" }, ["u8:f3.gk=p3"]],
      [{ event: "Sat 19 Dec", side: "the McKay side", duty: "fruit", player: "Mia" }, ["u8:f2.fruit=p2"]],
      [{ event: "Round 10", side: "9:30", duty: "fruit", player: "Sam" }, ["u8:f3.fruit=p1"]]
    ]) {
      const { call, written } = await setup({ email: "coach@example.com" });
      const r = await call("set_duty", { action: "assign", ...args });
      expect(r.isError, `${JSON.stringify(args)}: ${r.text}`).toBe(false);
      expect(await written(), JSON.stringify(args)).toEqual(saved);
    }
  });
});

describe("other words are read back with a ref, and the ref saves", () => {
  // The first call saves nothing and names the event with its ref; sending
  // the ref back saves exactly that event.
  async function twoStep(h, tool, args, ref, saved) {
    const first = await h.call(tool, args);
    expect(first.isError, first.text).toBe(true);
    expect(first.text).toMatch(/^Not saved yet\. I read "/);
    expect(first.text).toContain(`(ref ${ref}). Ask the person if that's the one. If they say yes, call ${tool} again with event "${ref}"`);
    expect(await h.written()).toEqual([]);
    const again = tool === "set_availability" ? { ...args, replies: args.replies.map((r) => ({ ...r, event: ref })) } : { ...args, event: ref };
    const second = await h.call(tool, again);
    expect(second.isError, second.text).toBe(false);
    expect(await h.written()).toEqual(saved);
    return first;
  }

  it.each([
    ["vs Rovers", "game:f1", ["u8:f1.p1"]],
    ["against Rovers", "game:f1", ["u8:f1.p1"]],
    ["playing Rovers", "game:f1", ["u8:f1.p1"]],
    ["the Rovers game", "game:f1", ["u8:f1.p1"]],
    ["Saturday vs Rovers", "game:f1", ["u8:f1.p1"]],
    ["the Sat Rovers game", "game:f1", ["u8:f1.p1"]],
    ["Rovers", "game:f1", ["u8:f1.p1"]],
    ["the Junior Cup game", "game:fc", ["u8:fc.p1"]],
    ["vs Redlands", "game:fc", ["u8:fc.p1"]],
    ["the Summer Cup", "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]],
    ["Parents vs Kids", "session:ev@2026-12-18", ["u8:ev@2026-12-18.p1"]],
    ["kids vs parents", "session:ev@2026-12-18", ["u8:ev@2026-12-18.p1"]],
    ["the charity match", "session:cw@2026-12-20", ["u8:cw@2026-12-20.p1"]],
    ["Charity match vs Wolves", "session:cw@2026-12-20", ["u8:cw@2026-12-20.p1"]],
    ["vs Wolves", "session:cw@2026-12-20", ["u8:cw@2026-12-20.p1"]],
    ["Thursday at Oxley", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
    // A ground alone is a guess between what's there: read back, never saved.
    ["Oxley", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
    ["Perry Park", "game:f1", ["u8:f1.p1"]],
    ["the practice match on Saturday", null, null]
  ])("%s", async (event, ref, saved) => {
    const h = await setup();
    if (!ref) {
      // Two kinds said together find nothing to read back: it's said, and
      // nothing is saved.
      const r = await h.call("set_availability", reply(event));
      expect(r.isError).toBe(true);
      expect(r.text).not.toContain("Not saved yet");
      expect(await h.written()).toEqual([]);
      return;
    }
    await twoStep(h, "set_availability", reply(event), ref, saved);
  });

  it("names what was said and what it was read as, so the person can say yes or no", async () => {
    const h = await setup();
    const first = await twoStep(h, "set_availability", reply("vs Rovers"), "game:f1", ["u8:f1.p1"]);
    expect(first.text).toBe("Not saved yet. I read \"vs Rovers\" as Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person if that's the one. If they say yes, call set_availability again with event \"game:f1\"; if not, ask which one they mean.");
  });

  it("a duty named by a club, or with a side that isn't a label or time", async () => {
    for (const [args, ref, saved] of [
      [{ event: "vs Rovers", duty: "fruit", player: "Sam" }, "game:f1", ["u8:f1.fruit=p1"]],
      [{ event: "the Tigers game", duty: "gk", player: "Levi" }, "game:f3", ["u8:f3.gk=p3"]],
      [{ event: "Round 10", side: "Tigers", duty: "fruit", player: "Mia" }, "game:f3", ["u8:f3.fruit=p2"]],
      [{ event: "the Lions game", duty: "fruit", player: "Mia" }, "game:f2", ["u8:f2.fruit=p2"]]
    ]) {
      const h = await setup({ email: "coach@example.com" });
      await twoStep(h, "set_duty", { action: "assign", ...args }, ref, saved);
    }
  });

  it("a question is still a question: words that fit two events save nothing and name both", async () => {
    const h = await setup();
    const r = await h.call("set_availability", reply("the Cup"));
    expect(r.isError).toBe(true);
    expect(r.text).toContain("That could be 2 things: Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13); vs Redlands, Wed 16 Dec 6pm (ref game:fc). Which one?");
    expect(await h.written()).toEqual([]);
    await twoStep(h, "set_availability", reply("the Summer Cup"), "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]);
  });
});

describe("a parent on two teams", () => {
  const family = () => memberships.set("mum@example.com", [
    { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." },
    { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }
  ]);

  it("plain words save both children's replies at once", async () => {
    family();
    const { call, written } = await setup({ docs: { u8: U8(), u10: U10() } });
    const r = await call("set_availability", { replies: [{ player: "my kids", event: "Saturday", status: "out", reason: "Away" }] });
    expect(r.isError, r.text).toBe(false);
    expect(await written()).toEqual(["u10:g1.q2", "u8:f1.p1"]);
  });

  it("other words read back one line per child with its team and ref; each ref then saves only that child's", async () => {
    family();
    const { call, written } = await setup({ docs: { u8: U8(), u10: U10() } });
    const first = await call("set_availability", { replies: [{ player: "my kids", event: "Saturday at Perry Park", status: "out", reason: "Away" }] });
    expect(first.isError).toBe(true);
    expect(first.text).toContain("Not saved yet. I read \"Saturday at Perry Park\" as for Sam (U8 White), Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); for Ava (U10 Red), Round 3 vs Bulls, Sat 12 Dec 10am (ref game:g1).");
    expect(first.text).toContain("call set_availability again once per ref: player \"Sam\" with event \"game:f1\"; player \"Ava\" with event \"game:g1\".");
    expect(await written()).toEqual([]);
    expect((await call("set_availability", { replies: [{ player: "Sam", event: "game:f1", status: "out", reason: "Away" }] })).isError).toBe(false);
    expect(await written()).toEqual(["u8:f1.p1"]);
    expect((await call("set_availability", { replies: [{ player: "Ava", event: "game:g1", status: "out", reason: "Away" }] })).isError).toBe(false);
    expect(await written()).toEqual(["u10:g1.q2", "u8:f1.p1"]);
  });

  it("a duty named by a club is read back naming the team", async () => {
    family();
    const { call, written } = await setup({ docs: { u8: U8(), u10: U10() } });
    const first = await call("set_duty", { event: "Saturday vs Bulls", duty: "fruit", action: "take" });
    expect(first.isError).toBe(true);
    expect(first.text).toContain("(U10 Red) (ref game:g1). Ask the person if that's the one. If they say yes, call set_duty again with event \"game:g1\" and team \"U10 Red\"");
    expect(await written()).toEqual([]);
    expect((await call("set_duty", { event: "game:g1", team: "U10 Red", duty: "fruit", action: "take" })).isError).toBe(false);
    expect(await written()).toEqual(["u10:g1.fruit=q2"]);
  });

  it("one plain reply and one that isn't: nothing is saved until both are sure", async () => {
    family();
    const { call, written } = await setup({ docs: { u8: U8(), u10: U10() } });
    const first = await call("set_availability", { replies: [
      { player: "Ava", event: "Saturday", status: "out", reason: "Away" },
      { player: "Sam", event: "vs Rovers", status: "out", reason: "Away" }
    ] });
    expect(first.isError).toBe(true);
    expect(first.text).toContain("(ref game:f1)");
    expect(first.text).toContain("Nothing else in this request was saved either, so send the other replies again with it.");
    expect(await written()).toEqual([]);
  });
});

describe("a span of days", () => {
  it("saves at once when said with days and what alone", async () => {
    const { call, written } = await setup();
    const r = await call("set_availability", { replies: [{ player: "Sam", from: "Sat 12 Dec", to: "Sat 19 Dec", what: "game", status: "out", reason: "Away" }] });
    expect(r.isError, r.text).toBe(false);
    // The carnival's day is a carnival, not a game; the Junior Cup game and
    // both of Round 10's are.
    expect(await written()).toEqual(["u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
  });

  it("asks when a name is said to narrow it, and saves nothing", async () => {
    const { call, written } = await setup();
    const r = await call("set_availability", { replies: [{ player: "Sam", event: "vs Rovers", from: "Sat 12 Dec", to: "Sat 19 Dec", what: "game", status: "out", reason: "Away" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("\"vs Rovers\" can't narrow a span of days.");
    expect(await written()).toEqual([]);
    // So does a kind beside it that isn't the span's own.
    for (const [event, what] of [["training", "game"], ["training", "everything"]]) {
      const k = await call("set_availability", { replies: [{ player: "Sam", event, from: "Sat 12 Dec", to: "Sat 19 Dec", what, status: "out", reason: "Away" }] });
      expect(k.isError, `${event} ${what}`).toBe(true);
      expect(k.text).toContain("can't narrow a span of days.");
    }
    expect(await written()).toEqual([]);
    // A day or the span's own kind said beside it is plain, as before.
    const same = await call("set_availability", { replies: [{ player: "Sam", event: "games", from: "Sat 12 Dec", to: "Sat 12 Dec", what: "game", status: "out", reason: "Away" }] });
    expect(same.isError, same.text).toBe(false);
    expect(await written()).toEqual(["u8:f1.p1"]);
  });
});
