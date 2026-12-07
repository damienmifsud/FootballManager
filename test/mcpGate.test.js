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

describe("other words are read back with a ref, and the ref saves", () => {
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

// Sam's mum, whose Ava plays for U10 Red.
const family = () => memberships.set("mum@example.com", [
  { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." },
  { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }
]);

describe("a parent on two teams", () => {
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
    expect(r.text).toContain("\"vs Rovers\" beside from and to: from and to take no notice of those words. Sat 12 Dec to Sat 19 Dec covers every game then:");
    // Each game the span covers is named with its ref, and the words are
    // never dropped without the person agreeing.
    expect(r.text).toContain("(ref game:f1)");
    expect(r.text).toContain("If the person meant only some of them, name each on its own, by its day or its ref, without from and to. Send from and to alone only if the person says they mean all of them.");
    expect(await written()).toEqual([]);
    // So does a kind beside it that isn't the span's own.
    for (const [event, what] of [["training", "game"], ["training", "everything"]]) {
      const k = await call("set_availability", { replies: [{ player: "Sam", event, from: "Sat 12 Dec", to: "Sat 19 Dec", what, status: "out", reason: "Away" }] });
      expect(k.isError, `${event} ${what}`).toBe(true);
      expect(k.text).toContain("from and to take no notice of those words.");
    }
    expect(await written()).toEqual([]);
    // A day or the span's own kind said beside it is plain, as before.
    const same = await call("set_availability", { replies: [{ player: "Sam", event: "games", from: "Sat 12 Dec", to: "Sat 12 Dec", what: "game", status: "out", reason: "Away" }] });
    expect(same.isError, same.text).toBe(false);
    expect(await written()).toEqual(["u8:f1.p1"]);
  });
});

// Shared by the rounds of checks below.
// Brisbane's clock for the calls that follow ("2026-12-12T00:20").
const brisbane = (local) => vi.setSystemTime(Date.parse(`${local}:00+10:00`));
const plus = (doc, { fixtures = [], sessions = [] }) => ({ ...doc, fixtures: [...doc.fixtures, ...fixtures], sessions: [...doc.sessions, ...sessions] });
// A question or a read-back, with nothing saved by it.
async function asks(h, tool, args, text) {
  const before = await h.written();
  const r = await h.call(tool, args);
  expect(r.isError, `${JSON.stringify(args)}: ${r.text}`).toBe(true);
  if (text) expect(r.text, JSON.stringify(args)).toContain(text);
  expect(await h.written(), JSON.stringify(args)).toEqual(before);
  return r;
}
async function saves(h, tool, args, saved) {
  const r = await h.call(tool, args);
  expect(r.isError, `${JSON.stringify(args)}: ${r.text}`).toBe(false);
  expect(await h.written(), JSON.stringify(args)).toEqual(saved);
  return r;
}
const coachDuty = (args) => ({ action: "assign", duty: "fruit", player: "Sam", ...args });

// Round 2 of the gate's checks: each problem they confirmed, numbered as
// they were, with what it does now. Each once saved, or could save, a
// change to an event the person didn't mean, in one step.
describe("round 2: what the gate's checks found", () => {
  it("1. a span of days with words, a ref or a date beside it that pick some of its events asks", async () => {
    // A team that also trains on Tuesdays: "Thursday training" from Saturday
    // to the next Sunday once replied for Tuesday's training too.
    const tuesdays = { id: "s2", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31", availability: {} };
    const h = await setup({ docs: { u8: plus(U8(), { sessions: [tuesdays] }) } });
    const span = { player: "Sam", from: "Sat 12 Dec", to: "Sun 20 Dec", status: "out", reason: "Away" };
    for (const r of [
      { event: "Thursday training", what: "training" }, { event: "Thursdays", what: "training" }, { date: "Thursday", what: "training" },
      { event: "Saturday games", what: "game" }, { event: "the 8:30 game", what: "game" }, { event: "Round 10", what: "game" },
      { event: "next game", what: "game" }, { event: "game:fc", what: "game" }, { event: "Saturday", what: "everything" }
    ]) {
      await asks(h, "set_availability", { replies: [{ ...span, ...r }] }, "If the person meant only some of them, name each on its own, by its day or its ref, without from and to. Send from and to alone only if the person says they mean all of them.");
    }
    // Named on its own, the one meant saves.
    await saves(h, "set_availability", reply("game:fc"), ["u8:fc.p1"]);
  });

  it("2. words with nothing readable in them ask, and never take the next event", async () => {
    const h = await setup({ email: "coach@example.com" });
    for (const [r, said] of [
      [{ event: "星期六" }, "星期六"], [{ event: "суббота" }, "суббота"], [{ event: "⚽" }, "⚽"], [{ event: "-" }, "-"],
      [{ event: "星期六", what: "game" }, "星期六"], [{ date: "星期六" }, "星期六"]
    ]) {
      await asks(h, "set_availability", { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] }, `I couldn't read "${said}" as a day or an event.`);
    }
    await asks(h, "set_availability", reply("   "), "Which game or session? Say a day (\"Saturday\"), \"next game\" or \"training Thursday\", or send a ref from another answer.");
    await asks(h, "set_duty", coachDuty({ event: "星期六" }), "I couldn't read \"星期六\" as a day or an event.");
  });

  it("3. \"tomorrow\" or \"tonight\" just after midnight is read back with why, and the ref saves", async () => {
    // Sat 12 Dec, 12:20am: "tomorrow" is Sunday's carnival by the date, but
    // the person may still be thinking of Saturday's game.
    brisbane("2026-12-12T00:20");
    let h = await setup();
    const first = await asks(h, "set_availability", reply("tomorrow"));
    expect(first.text).toBe("Not saved yet. I read \"tomorrow\" as Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13). Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec. Ask the person if that's the one. If they say yes, call set_availability again with event \"session:c1@2026-12-13\"; if not, ask which one they mean.");
    await saves(h, "set_availability", reply("game:f1"), ["u8:f1.p1"]);
    // Thu 10 Dec, 12:20am: "tonight" may be the night just gone.
    brisbane("2026-12-10T00:20");
    h = await setup();
    const night = await asks(h, "set_availability", reply("tonight"));
    expect(night.text).toContain("I read \"tonight\" as Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10). Just after midnight, \"tonight\" may mean the night just gone, not Thu 10 Dec.");
    // A duty too: Fri 11 Dec, 12:20am.
    brisbane("2026-12-11T00:20");
    h = await setup({ email: "coach@example.com" });
    const duty = await asks(h, "set_duty", coachDuty({ event: "tomorrow" }));
    expect(duty.text).toContain("(ref game:f1). Just after midnight, \"tomorrow\" may mean today, Fri 11 Dec, not Sat 12 Dec. Ask the person if that's the one.");
    await saves(h, "set_duty", coachDuty({ event: "game:f1" }), ["u8:f1.fruit=p1"]);
    // Late in the evening before, and from 4am, "tomorrow" is plain.
    for (const [now, saved] of [["2026-12-11T23:50", ["u8:f1.p1"]], ["2026-12-12T04:00", ["u8:c1@2026-12-13.p1"]]]) {
      brisbane(now);
      h = await setup();
      await saves(h, "set_availability", reply("tomorrow"), saved);
    }
  });

  it("4. \"this Saturday\" on the Saturday, after its game has begun, asks today's or the next", async () => {
    brisbane("2026-12-12T19:00");
    let h = await setup();
    for (const event of ["this Saturday", "Saturday", "this Saturday's game"]) {
      const r = await asks(h, "set_availability", reply(event), "Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1) has already started today. Do you mean today's, or the next one:");
      expect(r.text, event).toContain("(ref game:f2)?");
    }
    h = await setup({ email: "coach@example.com" });
    await asks(h, "set_duty", coachDuty({ event: "this Saturday" }), "(ref game:f1) has already started today. Do you mean today's, or the next one:");
    // "next Saturday" said on a Saturday is the one after.
    h = await setup();
    await saves(h, "set_availability", reply("next Saturday"), ["u8:f2.p1", "u8:f3.p1"]);
    // Thu 10 Dec, 7:30pm, after training.
    brisbane("2026-12-10T19:30");
    h = await setup();
    for (const event of ["this Thursday", "training this Thursday"]) {
      await asks(h, "set_availability", reply(event), "Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10) has already finished today. Do you mean today's, or the next one: Training, Thu 17 Dec 5:30pm (ref session:s1@2026-12-17)?");
    }
    await saves(h, "set_availability", reply("session:s1@2026-12-17"), ["u8:s1@2026-12-17.p1"]);
  });

  it("5. a side's time that doesn't fit the only game the words name asks", async () => {
    const h = await setup({ email: "coach@example.com" });
    for (const [event, side, line, ref] of [
      ["next game", "10am", "Sat 12 Dec 8:30am (ref game:f1), the only game \"next game\" names.", "game:f1"],
      ["Saturday", "9:30", "Sat 12 Dec 8:30am (ref game:f1), the only game \"Saturday\" names.", "game:f1"],
      ["Wednesday", "9am", "Wed 16 Dec 6pm (ref game:fc), the only game \"Wednesday\" names.", "game:fc"]
    ]) {
      const r = await asks(h, "set_duty", coachDuty({ event, side }), `Not saved yet. The side "${side}" doesn't fit `);
      // Said as a read-back (round 3, 23): the person is asked first.
      expect(r.text).toContain(`${line} Ask the person which game they mean. If it's the one vs `);
      expect(r.text).toContain(`call set_duty again with event "${ref}" and no side.`);
    }
    // The time it does kick off at fits, and the ref saves.
    await saves(h, "set_duty", coachDuty({ event: "Saturday", side: "8:30" }), ["u8:f1.fruit=p1"]);
    await saves(h, "set_duty", coachDuty({ event: "game:fc", duty: "gk", player: "Levi" }), ["u8:f1.fruit=p1", "u8:fc.gk=p3"]);
  });

  it("6. a kind word with another event that day whose title has it asks, naming both", async () => {
    const friendly = once({ id: "fs", title: "Friendly match vs Sunnybank", kind: "event", dateISO: "2026-12-12", time: "15:00" });
    let h = await setup({ docs: { u8: plus(U8(), { sessions: [friendly] }) } });
    for (const event of ["the match on Saturday", "Saturday's match", "Saturday's game"]) {
      const r = await asks(h, "set_availability", reply(event));
      expect(r.text).toBe(`"${event}" could be 2 things on Sat 12 Dec: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Friendly match vs Sunnybank, Sat 12 Dec 3pm (ref session:fs@2026-12-12). Which one?`);
    }
    await saves(h, "set_availability", reply("session:fs@2026-12-12"), ["u8:fs@2026-12-12.p1"]);
    // A duty is only a game's, so it's read back, naming the other.
    h = await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { sessions: [friendly] }) } });
    const duty = await asks(h, "set_duty", coachDuty({ event: "Saturday's match" }), "(ref game:f1). Sat 12 Dec also has Friendly match vs Sunnybank, Sat 12 Dec 3pm, which isn't a game and has no duties. Ask the person if that's the one.");
    expect(duty.text).toMatch(/^Not saved yet\./);
    await saves(h, "set_duty", coachDuty({ event: "game:f1" }), ["u8:f1.fruit=p1"]);
  });

  it("7. words that only say the span again save with it", async () => {
    for (const [r, saved] of [
      [{ event: "this weekend", from: "Saturday", to: "Sunday", what: "everything" }, ["u8:c1@2026-12-13.p1", "u8:f1.p1"]],
      [{ event: "all games", from: "Saturday", to: "Sunday", what: "game" }, ["u8:f1.p1"]],
      [{ event: "games this weekend", from: "Saturday", to: "Sunday", what: "game" }, ["u8:f1.p1"]],
      [{ event: "every training over the next two weeks", from: "today", to: "23 Dec", what: "training" }, ["u8:s1@2026-12-10.p1", "u8:s1@2026-12-17.p1"]],
      [{ event: "all events", from: "Saturday", to: "Sunday", what: "everything" }, ["u8:c1@2026-12-13.p1", "u8:f1.p1"]],
      [{ event: "everything", from: "Saturday", to: "Sunday", what: "everything" }, ["u8:c1@2026-12-13.p1", "u8:f1.p1"]]
    ]) {
      const h = await setup();
      await saves(h, "set_availability", { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] }, saved);
    }
    // A span in words that isn't the span given is a question.
    const h = await setup();
    await asks(h, "set_availability", { replies: [{ player: "Sam", event: "next weekend", from: "Saturday", to: "Sunday", what: "everything", status: "out", reason: "Away" }] },
      "\"next weekend\" is Sat 19 Dec to Sun 20 Dec, but from and to say Sat 12 Dec to Sun 13 Dec. Which days?");
  });

  it("8. the afternoon and the arvo run to 6pm, so they take a 5:30pm training", async () => {
    for (const event of ["this afternoon", "this arvo", "training this arvo", "Thursday arvo training"]) {
      const h = await setup();
      await saves(h, "set_availability", reply(event), ["u8:s1@2026-12-10.p1"]);
    }
    const h = await setup();
    await saves(h, "set_availability", reply("Friday 18 Dec arvo"), ["u8:ev@2026-12-18.p1"]);
  });

  it("9. a question between a day's games names each with its ref, and the ref saves", async () => {
    const h = await setup({ email: "coach@example.com" });
    const round = await asks(h, "set_duty", coachDuty({ event: "Round 10" }));
    expect(round.text).toBe("Sat 19 Dec has 2 games: McKay vs Lions at 8:30am (ref game:f2) and McKain vs Tigers at 9:30am (ref game:f3). Which one? Say the side or the kick-off time, or send its ref.");
    const carnival = await asks(h, "set_duty", coachDuty({ event: "Sunday", duty: "gk", player: "Levi" }));
    expect(carnival.text).toBe("Sun 13 Dec has 2 games: vs Ipswich at 9am (ref game:k1) and vs Logan at 10:30am (ref game:k2). Which one? Say the kick-off time, or send its ref.");
    await saves(h, "set_duty", coachDuty({ event: "game:f3" }), ["u8:f3.fruit=p1"]);
    // Asked which event at all, it names only what may be said: plain words or a ref.
    const none = await asks(h, "set_availability", reply(""));
    expect(none.text).toBe("Which game or session? Say a day (\"Saturday\"), \"next game\" or \"training Thursday\", or send a ref from another answer.");
    expect(none.text).not.toContain("opponent");
  });

  it("10. a weekday's short form beside a written date it falls on is plain", async () => {
    for (const r of [{ event: "Sat", date: "2026-12-12" }, { event: "Sat game", date: "12 Dec" }, { event: "on Sat", date: "12/12" }]) {
      const h = await setup();
      await saves(h, "set_availability", { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] }, ["u8:f1.p1"]);
    }
    // Beside a date it isn't, it may be a name's ("Sun Valley"): never saved at once.
    const h = await setup();
    const r = await h.call("set_availability", { replies: [{ player: "Sam", event: "Sun", date: "2026-12-12", status: "out", reason: "Away" }] });
    expect(r.isError).toBe(true);
    expect(await h.written()).toEqual([]);
  });

  it("11. a ref in quote marks is the ref", async () => {
    for (const [event, saved] of [
      ["\"game:f1\"", ["u8:f1.p1"]], ["'game:fc'", ["u8:fc.p1"]],
      ["“session:c1@2026-12-13”", ["u8:c1@2026-12-13.p1"]], ["‘session:s1@2026-12-17’", ["u8:s1@2026-12-17.p1"]]
    ]) {
      const h = await setup();
      await saves(h, "set_availability", reply(event), saved);
    }
    const h = await setup({ email: "coach@example.com" });
    await saves(h, "set_duty", coachDuty({ event: "\"game:f1\"" }), ["u8:f1.fruit=p1"]);
  });

  it("12. \"the Ipswich Cup\" is the Ipswich Cup, not the Summer Cup's game against Ipswich", async () => {
    const ipswichCup = once({ id: "ic", title: "Ipswich Cup", kind: "carnival", dateISO: "2027-01-10", time: "08:00", endTime: "13:00" });
    const h = await setup({ docs: { u8: plus(U8(), { sessions: [ipswichCup] }) } });
    await twoStep(h, "set_availability", reply("the Ipswich Cup"), "session:ic@2027-01-10", ["u8:ic@2027-01-10.p1"]);
    const summer = await setup({ docs: { u8: plus(U8(), { sessions: [ipswichCup] }) } });
    await twoStep(summer, "set_availability", reply("the Summer Cup"), "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]);
  });

  it("13. a duty for a named child on one of two teams goes to that child's team", async () => {
    family();
    let h = await setup({ docs: { u8: U8(), u10: U10() } });
    await saves(h, "set_duty", { event: "Saturday", duty: "fruit", action: "take", player: "Ava" }, ["u10:g1.fruit=q2"]);
    brisbane("2026-12-11T19:00");
    h = await setup({ docs: { u8: U8(), u10: U10() } });
    await saves(h, "set_duty", { event: "tomorrow", duty: "fruit", action: "take", player: "Sam" }, ["u8:f1.fruit=p1"]);
    // With no child named, the day is on both teams: which one?
    await asks(h, "set_duty", { event: "next game", duty: "jersey", action: "take" }, "Which team?");
  });

  it("14. one child's ref with \"my kids\" saves that child's reply and says the other's wasn't", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    const r = await saves(h, "set_availability", { replies: [{ player: "my kids", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p1"]);
    expect(r.text).toBe("Sam: out (Away) for Round 9 vs Rovers, Sat 12 Dec 8:30am (U8 White).\nAva (U10 Red): not saved. That ref is U8 White's event, not U10 Red's; for Ava, send Ava's own event's ref with player \"Ava\".");
    await saves(h, "set_availability", { replies: [{ player: "Ava", event: "game:g1", status: "out", reason: "Away" }] }, ["u10:g1.q2", "u8:f1.p1"]);
  });

  it("15. \"Sun\" of \"Sun Valley\" beside a ref isn't a Sunday", async () => {
    const sunValley = game({ id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Sun Valley", venue: "Perry Park" });
    for (const event of ["Round 13 vs Sun Valley (game:f6)", "Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6)"]) {
      const h = await setup({ docs: { u8: plus(U8(), { fixtures: [sunValley] }) } });
      await saves(h, "set_availability", reply(event), ["u8:f6.p1"]);
    }
    const h = await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { fixtures: [sunValley] }) } });
    await saves(h, "set_duty", coachDuty({ event: "the Sun Valley game (game:f6)" }), ["u8:f6.fruit=p1"]);
  });

  it("16. \"this week\", \"the 19th\", \"Friday week\" and \"arvo's\" are read, and read back with refs", async () => {
    // A span of days said in words is day-based, as from and to are (round
    // 3, 14): every training that week, which is this one.
    for (const [event, saved] of [
      ["training this week", ["u8:s1@2026-12-10.p1"]],
      ["this week's training", ["u8:s1@2026-12-10.p1"]],
      ["training next week", ["u8:s1@2026-12-17.p1"]]
    ]) {
      const h = await setup();
      await saves(h, "set_availability", reply(event), saved);
    }
    for (const [event, ref, saved] of [
      ["the game on the 19th", "game:f2", ["u8:f2.p1", "u8:f3.p1"]],
      ["the 12th", "game:f1", ["u8:f1.p1"]],
      ["Friday week", "session:ev@2026-12-18", ["u8:ev@2026-12-18.p1"]]
    ]) {
      const h = await setup();
      await twoStep(h, "set_availability", reply(event), ref, saved);
    }
    // Mon 14 Dec: "Sunday arvo's match" is the afternoon of Sun 20 Dec.
    brisbane("2026-12-14T10:00");
    const h = await setup();
    const r = await asks(h, "set_availability", reply("Sunday arvo's match"));
    expect(r.text).toContain("(ref session:cw@2026-12-20)");
  });
});

// Round 3 of the gate's checks: each problem they confirmed, numbered as
// they were. Each once saved a change to an event the person may not have
// meant in one step, or let an assistant save one without asking them.
describe("round 3: what the gate's checks found", () => {
  it("1. a duty's question names each game of a paired round by its own ref", async () => {
    family();
    const u10 = plus(U10(), { fixtures: [game({ id: "g2", round: 4, dateISO: "2026-12-19", time: "10:00", opponent: "Hawks", venue: "Perry Park – Field 2" })] });
    const h = await setup({ docs: { u8: U8(), u10 } });
    const r = await asks(h, "set_duty", { action: "take", duty: "fruit", event: "Sat 19 Dec" }, "That matches on more than one team:");
    expect(r.text).toContain("(ref game:f2) or ");
    expect(r.text).toContain("(ref game:f3)");
    expect(r.text).toContain("(ref game:g2)");
    // The McKain game's own ref puts the fruit on the McKain game.
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:f3" }, ["u8:f3.fruit=p1"]);
    // So does a schedule's answer: each side's duties with its game's ref.
    const ev = await h.call("get_event", { event: "Round 10", team: "U8 White" });
    expect(ev.text).toContain("(McKay game's ref game:f2)");
    expect(ev.text).toContain("(McKain game's ref game:f3)");
  });

  it("2. \"tonight\" is today's evening, not today's morning game", async () => {
    const morning = game({ id: "f9", dateISO: "2026-12-10", time: "11:00", opponent: "Bayside", venue: "Perry Park" });
    let h = await setup({ docs: { u8: plus(U8(), { fixtures: [morning] }) } });
    await saves(h, "set_availability", reply("tonight"), ["u8:s1@2026-12-10.p1"]);
    // A duty is a game's, and today's game is in the morning: asked.
    h = await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { fixtures: [morning] }) } });
    await asks(h, "set_duty", coachDuty({ event: "tonight" }));
  });

  it("3. \"next Saturday\" said on another day is read back naming both Saturdays", async () => {
    let h = await setup();
    const r = await asks(h, "set_availability", reply("next Saturday"));
    expect(r.text).toBe("Not saved yet. I read \"next Saturday\" as Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). \"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec. If they meant Sat 19 Dec, that's Round 10, Sat 19 Dec: McKay vs Lions 8:30am and McKain vs Tigers 9:30am (ref game:f2). Ask the person which they mean, then call set_availability again with that one's ref as the event.");
    await saves(h, "set_availability", reply("game:f2"), ["u8:f2.p1", "u8:f3.p1"]);
    h = await setup({ email: "coach@example.com" });
    const duty = await asks(h, "set_duty", coachDuty({ event: "next Saturday" }), "(ref game:f1). \"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec. If they meant Sat 19 Dec, that's ");
    expect(duty.text).toContain("(ref game:f2) or ");
    expect(duty.text).toContain("(ref game:f3). Ask the person which they mean, then call set_duty again with that one's ref as the event.");
  });

  it("4. \"Saturday next\" is \"next Saturday\", and \"next\" beside a day is read back", async () => {
    let h = await setup();
    await asks(h, "set_availability", reply("Saturday next"), "\"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec.");
    await asks(h, "set_availability", reply("Saturday next game"), "Not saved yet.");
    // Said on a Saturday, it's the one after.
    brisbane("2026-12-12T07:00");
    h = await setup();
    await saves(h, "set_availability", reply("Saturday next"), ["u8:f2.p1", "u8:f3.p1"]);
  });

  it("5. a span's first or last day said with a time asks about that day's events", async () => {
    const h = await setup();
    const span = { player: "Sam", what: "game", status: "out", reason: "Away" };
    const r = await asks(h, "set_availability", { replies: [{ ...span, from: "Saturday arvo", to: "Sun 20 Dec" }] }, "Not saved yet. \"Saturday arvo\": from and to take whole days, so Sat 12 Dec's Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1) would be replied for too.");
    expect(r.text).toContain("If not, start the span on Sun 13 Dec");
    await asks(h, "set_availability", { replies: [{ ...span, from: "Sat 12 Dec", to: "Wednesday 5pm" }] }, "(ref game:fc) would be replied for too.");
    // Whole days save.
    await saves(h, "set_availability", { replies: [{ ...span, from: "Sun 13 Dec", to: "Wed 16 Dec" }] }, ["u8:fc.p1"]);
  });

  it("6. letters of another script, or fullwidth ones, are never dropped as no words", async () => {
    const h = await setup();
    await asks(h, "set_availability", reply("星期六 game"), "Not saved yet.");
    await asks(h, "set_availability", reply("Ｒｏｖｅｒｓ"), "Not saved yet.");
  });

  it("7. one game said beside a span that holds several asks which", async () => {
    const h = await setup();
    const span = { player: "Sam", from: "Sat 12 Dec", to: "Sun 20 Dec", what: "game", status: "out", reason: "Away" };
    for (const event of ["the game", "a match", "one game"]) {
      const r = await asks(h, "set_availability", { replies: [{ ...span, event }] }, `"${event}" is one game, but Sat 12 Dec to Sun 20 Dec has 3 of them:`);
      expect(r.text).toContain("(ref game:fc)");
    }
    await asks(h, "set_availability", { replies: [{ ...span, event: "an event", what: "everything" }] }, "\"an event\" is one event, but");
    // A span with one game in it: "the game" is that one.
    await saves(h, "set_availability", { replies: [{ ...span, event: "the game", to: "Sat 12 Dec" }] }, ["u8:f1.p1"]);
  });

  it("8. the instructions and the tool say from and to are for every event, never in place of the one named", async () => {
    const { instructionsFor } = await import("@/lib/mcp/server");
    const text = instructionsFor({ teams: [{ teamName: "U8 White", hats: [{ role: "parent", playerName: "Sam S." }] }] }, ["read", "write"]);
    expect(text).toContain("use it only when the person means all of them, and never drop words they said to make one fit; if a tool lists events with refs, ask the person which they mean.");
    expect(text).toContain("Pass days as the person said them");
    expect(text).not.toContain("takes only its days and what");
    const { FAMILY_TOOLS } = await import("@/lib/mcp/tools/family");
    expect(FAMILY_TOOLS.find((t) => t.name === "set_availability").description).toContain("use them only when the person means all of them, never in place of the event they named.");
  });

  it("9. \"tomorrow\" as a span's first day just after midnight asks which days", async () => {
    brisbane("2026-12-12T00:20");
    const h = await setup();
    const span = { player: "Sam", what: "game", status: "out", reason: "Away" };
    const r = await asks(h, "set_availability", { replies: [{ ...span, from: "tomorrow", to: "Sun 20 Dec" }] });
    expect(r.text).toBe("Not saved yet. Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec. Which days: Sun 13 Dec to Sun 20 Dec, or Sat 12 Dec to Sun 20 Dec? Ask the person, then send from and to as dates.");
    await saves(h, "set_availability", { replies: [{ ...span, from: "2026-12-12", to: "2026-12-20" }] }, ["u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
  });

  it("10. a part of the day with no day is read back", async () => {
    const h = await setup();
    await asks(h, "set_availability", reply("in the morning"), "Not saved yet.");
    // Asked by the finder too: no game is in the afternoon.
    await asks(h, "set_availability", reply("the arvo game"));
  });

  it("11. a weekly session's ref with only a weekday beside it is read back; with a written date it saves", async () => {
    const h = await setup();
    await asks(h, "set_availability", reply("session:s1", { date: "Thu" }));
    await asks(h, "set_availability", reply("session:s1 Thursday"));
    await saves(h, "set_availability", reply("session:s1", { date: "17 Dec" }), ["u8:s1@2026-12-17.p1"]);
  });

  it("12. \"training\" isn't asked about beside a title that has only \"session\" in it", async () => {
    const photo = once({ id: "ph", title: "Team photo session", kind: "event", dateISO: "2026-12-10", time: "16:30" });
    const h = await setup({ docs: { u8: plus(U8(), { sessions: [photo] }) } });
    await saves(h, "set_availability", reply("training Thursday"), ["u8:s1@2026-12-10.p1"]);
  });

  it("13. a span in words beside from and to is compared by the events they cover", async () => {
    const span = { player: "Sam", status: "out", reason: "Away" };
    let h = await setup();
    await saves(h, "set_availability", { replies: [{ ...span, event: "the next two weeks", from: "Thu 10 Dec", to: "Wed 23 Dec", what: "game" }] }, ["u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    h = await setup();
    await saves(h, "set_availability", { replies: [{ ...span, event: "every week", from: "Thu 10 Dec", to: "Thu 17 Dec", what: "training" }] }, ["u8:s1@2026-12-10.p1", "u8:s1@2026-12-17.p1"]);
    // Three weeks from today cover no other game than two weeks do.
    h = await setup();
    await saves(h, "set_availability", { replies: [{ ...span, event: "the next three weeks", from: "Thu 10 Dec", to: "Wed 23 Dec", what: "game" }] }, ["u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    // Words that cover other games than from and to ask which days.
    for (const event of ["the next two weeks", "next week"]) {
      await asks(h, "set_availability", { replies: [{ ...span, event, from: "Thu 10 Dec", to: "Sun 13 Dec", what: "game" }] }, `"${event}" is `);
    }
  });

  it("14. a span said only in the event is read as from and to", async () => {
    let h = await setup();
    await saves(h, "set_availability", reply("the next two weeks", { what: "game" }), ["u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    h = await setup();
    await asks(h, "set_availability", reply("the next two weeks"), "say what for");
  });

  it("15. pronouns, \"footy\" and the player's own name with 's are plain", async () => {
    let h = await setup();
    await saves(h, "set_availability", reply("his footy game on Saturday"), ["u8:f1.p1"]);
    h = await setup();
    await saves(h, "set_availability", reply("Sam's game Saturday"), ["u8:f1.p1"]);
    h = await setup();
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "Sam's game on Saturday" }, ["u8:f1.fruit=p1"]);
    // Another child's name is a name.
    h = await setup();
    await asks(h, "set_availability", reply("Mia's game"));
  });

  it("16. a ref in backticks, in capitals or with a space after the colon is a ref", async () => {
    for (const event of ["`game:f1`", "Game:f1", "game: f1"]) {
      const h = await setup();
      await saves(h, "set_availability", reply(event), ["u8:f1.p1"]);
    }
  });

  it("17. another child's team's ref says whose it is", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    const text = "Nothing was saved. That ref is U10 Red's game (Round 3, vs Bulls, Sat 12 Dec 10am); Sam is on U8 White. Send Sam's own game's ref, or name Ava as the player.";
    await asks(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:g1" }, text);
    await asks(h, "set_availability", reply("game:g1"), text);
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Ava", event: "game:g1" }, ["u10:g1.fruit=q2"]);
  });

  it("18. a cancelled game's duty names it, and the next game still on", async () => {
    const doc = U8();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "f1" ? { ...f, status: "cancelled" } : f));
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    const r = await asks(h, "set_duty", coachDuty({ event: "Saturday" }), "Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1) is cancelled, so its duties can't change. The next game still on is ");
    expect(r.text).toContain("(ref game:fc). Ask the person if they mean that one; if they do, call set_duty again with event \"game:fc\".");
  });

  it("19. two days in one event name what's on each, and how to send them", async () => {
    let h = await setup();
    const r = await asks(h, "set_availability", reply("Saturday and Sunday"), "\"Saturday and Sunday\" names 2 days, and a reply is for one event.");
    expect(r.text).toContain("Sat 12 Dec: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Sun 13 Dec: Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13).");
    expect(r.text).toContain("or one reply with from 2026-12-12 and to 2026-12-13 and what");
    h = await setup({ email: "coach@example.com" });
    await asks(h, "set_duty", coachDuty({ event: "Saturday and Wednesday" }), "Which one? Call set_duty once for each game the person means, with its ref as the event.");
  });

  it("20. a kick-off time with ordinary words beside it is a plain side", async () => {
    const h = await setup({ email: "coach@example.com" });
    await saves(h, "set_duty", coachDuty({ event: "Round 10", side: "the 9:30 game" }), ["u8:f3.fruit=p1"]);
  });

  it("21. two refs in one event save nothing", async () => {
    const h = await setup();
    await asks(h, "set_availability", reply("game:f1 game:fc"), "That names more than one event");
  });

  it("22. a day of the month alone is the next one, for a change", async () => {
    const later = game({ id: "f7", dateISO: "2027-01-05", time: "18:00", opponent: "Souths", venue: "Perry Park" });
    // Thu 10 Dec: the 5th just gone had a game played; the next 5th is
    // Tue 5 Jan, whose game is the one read, and its ref saves.
    let h = await setup({ docs: { u8: plus(U8(), { fixtures: [later] }) } });
    await twoStep(h, "set_availability", reply("the game on the 5th"), "game:f7", ["u8:f7.p1"]);
    h = await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { fixtures: [later] }) } });
    await twoStep(h, "set_duty", coachDuty({ event: "the 5th" }), "game:f7", ["u8:f7.fruit=p1"]);
  });

  it("23. a side that fits no game named is read back, naming that side's next game", async () => {
    const h = await setup({ email: "coach@example.com" });
    const r = await asks(h, "set_duty", coachDuty({ event: "Saturday", side: "McKain" }));
    expect(r.text).toBe("Not saved yet. The side \"McKain\" doesn't fit vs Rovers, Sat 12 Dec 8:30am (ref game:f1), the only game \"Saturday\" names. McKain's next game is McKain vs Tigers, Sat 19 Dec 9:30am (ref game:f3). Ask the person which game they mean. If it's the one vs Rovers, call set_duty again with event \"game:f1\" and no side; if it's McKain's, call set_duty again with event \"game:f3\" and no side.");
    await saves(h, "set_duty", coachDuty({ event: "game:f3" }), ["u8:f3.fruit=p1"]);
  });

  it("a round in two competitions asks which, naming each", async () => {
    const cup = game({ id: "j9", round: 9, dateISO: "2027-01-09", time: "09:00", opponent: "Easts", venue: "Perry Park", compName: "Junior Cup" });
    const h = await setup({ docs: { u8: plus(U8(), { fixtures: [cup] }) } });
    const r = await asks(h, "set_availability", reply("Round 9"), "Round 9 is in 2 draws:");
    expect(r.text).toContain("(ref game:f1)");
    expect(r.text).toContain("Junior Cup:");
    expect(r.text).toContain("(ref game:j9)");
  });
});
