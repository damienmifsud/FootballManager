import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The rule, end to end through the MCP endpoint as test/mcpEndpoint.test.js
// drives it: THE SERVER NEVER SAVES FROM WORDS. A change saves only when its
// event is a ref as the tools print them (game:<id>, session:<id>@<date>).
// Anything else (a day, "next game", a club, a time, a span of days) saves
// nothing and is read back with each event's ref, for the person to confirm;
// sending those refs back saves exactly those events for exactly the
// players named. Questions are still questions. Names and addresses are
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
const coachDuty = (args) => ({ action: "assign", duty: "fruit", player: "Sam", ...args });
// Brisbane's clock for the calls that follow ("2026-12-12T00:20").
const brisbane = (local) => vi.setSystemTime(Date.parse(`${local}:00+10:00`));
const plus = (doc, { fixtures = [], sessions = [] }) => ({ ...doc, fixtures: [...doc.fixtures, ...fixtures], sessions: [...doc.sessions, ...sessions] });
// Sam's mum, whose Ava plays for U10 Red.
const family = () => memberships.set("mum@example.com", [
  { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." },
  { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }
]);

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
// One event: the first call saves nothing and names it with its ref; the
// ref sent back as the read-back says (with no date, from or to, and the
// player or team it names) saves exactly that. Returns the read-back.
async function twoStep(h, tool, args, ref, saved) {
  const first = await asks(h, tool, args, "Not saved yet. I read ");
  expect(first.text).toContain(`(ref ${ref}).`);
  expect(first.text).toContain(`Ask the person if that's the one. If they say yes, call ${tool} again with `);
  const how = first.text.match(new RegExp(`again with (?:player "([^"]+)" and )?event "${ref}"(?: and team "([^"]+)")?`));
  expect(how, first.text).toBeTruthy();
  const [, player, team] = how;
  const again = tool === "set_availability"
    ? { ...args, replies: args.replies.map((r) => ({ ...r, ...(player ? { player } : {}), event: ref, date: undefined, from: undefined, to: undefined })) }
    : { ...args, ...(team ? { team } : {}), event: ref, date: undefined };
  await saves(h, tool, again, saved);
  return first;
}
// Several events (a span, several children, two teams): each named with
// its ref and whose it is; one reply per ref, as the read-back says, saves
// exactly those. `refs`: [player, ref]. Returns the read-back.
async function twoStepAll(h, args, refs, saved) {
  const first = await asks(h, "set_availability", args, "Not saved yet. I read ");
  expect(first.text).toContain("Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref");
  for (const [player, ref] of refs) expect(first.text).toContain(`player "${player}" with event "${ref}"`);
  expect((first.text.match(/ with event "/g) || []).length, first.text).toBe(refs.length);
  const [r] = args.replies;
  await saves(h, "set_availability", { ...args, replies: refs.map(([player, ref]) => ({ ...r, player, event: ref, date: undefined, from: undefined, to: undefined })) }, saved);
  return first;
}

describe("words never save: each is read back with its ref, and the ref saves exactly that", () => {
  it.each([
    // Words that once saved at once: a day, "next", a round, a time, a kind.
    ["Saturday", "game:f1", ["u8:f1.p1"]],
    ["Saturday's game", "game:f1", ["u8:f1.p1"]],
    ["the game on Saturday", "game:f1", ["u8:f1.p1"]],
    ["this Saturday", "game:f1", ["u8:f1.p1"]],
    ["next game", "game:f1", ["u8:f1.p1"]],
    ["the next match", "game:f1", ["u8:f1.p1"]],
    ["Round 9", "game:f1", ["u8:f1.p1"]],
    ["Rd 10", "round:f2", ["u8:f2.p1", "u8:f3.p1"]],
    ["R10 game", "round:f2", ["u8:f2.p1", "u8:f3.p1"]],
    ["the 8:30 game", "game:f1", ["u8:f1.p1"]],
    ["Saturday 8:30", "game:f1", ["u8:f1.p1"]],
    ["Sat 19 Dec", "round:f2", ["u8:f2.p1", "u8:f3.p1"]],
    ["training Thursday", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
    ["tonight's training", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
    ["Thursday 17 December training", "session:s1@2026-12-17", ["u8:s1@2026-12-17.p1"]],
    ["the carnival", "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]],
    ["gala day", "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]],
    ["Sunday", "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]],
    ["Wednesday's game", "game:fc", ["u8:fc.p1"]],
    ["the event on 18/12", "session:ev@2026-12-18", ["u8:ev@2026-12-18.p1"]],
    ["Sun 20 Dec afternoon", "session:cw@2026-12-20", ["u8:cw@2026-12-20.p1"]],
    ["in 3 days", "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]],
    // Names: a club, a title, a ground.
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
    ["Oxley", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
    ["Perry Park", "game:f1", ["u8:f1.p1"]]
  ])("%s", async (event, ref, saved) => {
    await twoStep(await setup(), "set_availability", reply(event), ref, saved);
  });

  it("says what was said and what it was read as, so the person can say yes or no", async () => {
    const h = await setup();
    const first = await twoStep(h, "set_availability", reply("Saturday"), "game:f1", ["u8:f1.p1"]);
    expect(first.text).toBe("Not saved yet. I read \"Saturday\" as Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person if that's the one. If they say yes, call set_availability again with event \"game:f1\"; if not, ask which one they mean.");
  });

  it("a date or a kind given apart from the event is read back the same way", async () => {
    for (const [r, ref, saved] of [
      [{ event: "game", date: "2026-12-12" }, "game:f1", ["u8:f1.p1"]],
      [{ date: "2026-12-17", what: "training" }, "session:s1@2026-12-17", ["u8:s1@2026-12-17.p1"]],
      [{ event: "Saturday", what: "game" }, "game:f1", ["u8:f1.p1"]],
      [{ event: "Sat", date: "2026-12-12" }, "game:f1", ["u8:f1.p1"]],
      [{ event: "Sat game", date: "12 Dec" }, "game:f1", ["u8:f1.p1"]]
    ]) {
      await twoStep(await setup(), "set_availability", { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] }, ref, saved);
    }
    // A weekday's short form beside a date it isn't may be a name's ("Sun Valley").
    await asks(await setup(), "set_availability", { replies: [{ player: "Sam", event: "Sun", date: "2026-12-12", status: "out", reason: "Away" }] });
  });

  it("a ref, as the tools print it, saves at once alone or quoted; in a printed name, or a weekly session's without its date, it's read back", async () => {
    const sunValley = game({ id: "f6", round: 13, dateISO: "2027-01-23", time: "08:00", opponent: "Sun Valley", venue: "Perry Park" });
    for (const [event, saved, more] of [
      ["game:f1", ["u8:f1.p1"]], ["\"game:f1\"", ["u8:f1.p1"]], ["'game:fc'", ["u8:fc.p1"]], ["`game:f1`", ["u8:f1.p1"]],
      ["Game:f1", ["u8:f1.p1"]], ["game: f1", ["u8:f1.p1"]],
      ["“session:c1@2026-12-13”", ["u8:c1@2026-12-13.p1"]], ["‘session:s1@2026-12-17’", ["u8:s1@2026-12-17.p1"]],
    ]) {
      const h = await setup({ docs: { u8: plus(U8(), { fixtures: [sunValley] }) } });
      await saves(h, "set_availability", reply(event, more), saved);
    }
    // Anything beside the ref, or a weekly session's ref with its week only
    // in a date beside it, is read back with the ref alone; that saves.
    for (const [event, ref, saved, more] of [
      ["Round 13 vs Sun Valley (game:f6)", "game:f6", ["u8:f6.p1"]], ["Round 13 vs Sun Valley, Sat 23 Jan 2027 8am (ref game:f6)", "game:f6", ["u8:f6.p1"]],
      ["session:s1", "session:s1@2026-12-17", ["u8:s1@2026-12-17.p1"], { date: "17 Dec" }]
    ]) {
      const h = await setup({ docs: { u8: plus(U8(), { fixtures: [sunValley] }) } });
      await twoStep(h, "set_availability", { replies: [{ player: "Sam", status: "in", event, ...(more || {}) }] }, ref, saved);
    }
    const coach = await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { fixtures: [sunValley] }) } });
    await twoStep(coach, "set_duty", coachDuty({ event: "the Sun Valley game (game:f6)" }), "game:f6", ["u8:f6.fruit=p1"]);
    await saves(coach, "set_duty", coachDuty({ event: "\"game:f1\"" }), ["u8:f1.fruit=p1", "u8:f6.fruit=p1"]);
    // Two refs joined, with no space, save neither: both are named.
    for (const event of ["game:f1,game:fc", "game:f1;game:fc"]) await asks(await setup(), "set_availability", reply(event));
    // Words beside a weekly session's ref never pick its week.
    for (const event of ["session:s1 next Thursday", "session:s1 today"]) await asks(await setup(), "set_availability", reply(event));
    // A weekly session's ref with only a weekday beside it says no one week.
    const h = await setup();
    await asks(h, "set_availability", reply("session:s1", { date: "Thu" }));
    await asks(h, "set_availability", reply("session:s1 Thursday"));
  });

  it("a ref in another letter case is never taken: the ref that is, is asked about", async () => {
    const h = await setup();
    for (const event of ["GAME:F1", "game:F1"]) {
      const r = await asks(h, "set_availability", reply(event));
      expect(r.text).toBe("There's no game with that ref on the team's schedule. Did you mean Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1)?");
    }
    await asks(h, "set_availability", reply("game:zz"), "There's no game with that ref on the team's schedule.");
    // A day and a time after "game:" aren't a ref.
    await asks(h, "set_availability", reply("Saturday game: 9am"), "There's no game at 9am on Sat 12 Dec");
    await saves(h, "set_availability", reply("game:f1"), ["u8:f1.p1"]);
  });

  it("words that only point (\"it\", \"this one\") name nothing, and are asked about", async () => {
    const h = await setup({ email: "coach@example.com" });
    for (const event of ["it", "this one", "the one", "her one", "the"]) {
      const r = await asks(h, "set_availability", reply(event));
      expect(r.text).toBe(`I couldn't read "${event}" as a day or an event. Which game or session? Say a day ("Saturday"), "next game" or "training Thursday", or send a ref from another answer.`);
      await asks(h, "set_duty", coachDuty({ event }), `I couldn't read "${event}" as a day or an event. Which game? Say a day ("Saturday"), "next game", or send a ref from another answer.`);
    }
    // "The next one" says something: the next event.
    await twoStep(h, "set_availability", reply("the next one"), "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]);
  });

  it("a day or a week some way off is one event, read back, never a span", async () => {
    await twoStep(await setup(), "set_availability", reply("training a week away"), "session:s1@2026-12-17", ["u8:s1@2026-12-17.p1"]);
    await twoStep(await setup(), "set_availability", reply("in a fortnight"), "session:s1@2026-12-24", ["u8:s1@2026-12-24.p1"]);
    await twoStep(await setup(), "set_availability", reply("training two weeks from now"), "session:s1@2026-12-24", ["u8:s1@2026-12-24.p1"]);
    const h = await setup();
    await asks(h, "set_availability", reply("the game in two weeks"), "There's no game in two weeks (Mon 21 Dec to Sun 27 Dec) on the team's schedule.");
    // A week with several events in it asks which one.
    const r = await asks(h, "set_availability", reply("in a week"), "Which one?");
    expect(r.text).toContain("(ref game:fc)");
    expect(r.text).not.toContain("Not saved yet. I read");
  });

  it("an event of today's that has begun is said back as under way, or finished earlier today", async () => {
    brisbane("2026-12-12T08:45");
    for (const event of ["today", "vs Rovers"]) {
      const r = await twoStep(await setup(), "set_availability", reply(event), "game:f1", ["u8:f1.p1"]);
      expect(r.text).toContain(`I read "${event}" as Round 9 vs Rovers, Sat 12 Dec 8:30am, which is under way now (ref game:f1).`);
    }
    brisbane("2026-12-12T13:00");
    const r = await twoStep(await setup(), "set_availability", reply("this morning's game"), "game:f1", ["u8:f1.p1"]);
    expect(r.text).toContain("as Round 9 vs Rovers, Sat 12 Dec 8:30am, which finished earlier today (ref game:f1).");
    const duty = await twoStep(await setup({ email: "coach@example.com" }), "set_duty", coachDuty({ event: "vs Rovers" }), "game:f1", ["u8:f1.fruit=p1"]);
    expect(duty.text).toContain("Sat 12 Dec 8:30am, which finished earlier today (ref game:f1).");
  });

  it("a question is still a question: words that fit two events save nothing and name both", async () => {
    const h = await setup();
    await asks(h, "set_availability", reply("the Cup"), "That could be 2 things: Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13); vs Redlands, Wed 16 Dec 6pm (ref game:fc). Which one?");
    // Two kinds said together find nothing to read back: it's said.
    const r = await asks(h, "set_availability", reply("the practice match on Saturday"));
    expect(r.text).not.toContain("Not saved yet");
    await twoStep(h, "set_availability", reply("the Summer Cup"), "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]);
  });

  it("a request with several replies saves none of them until each event is a ref", async () => {
    const h = await setup();
    const both = { replies: [{ player: "Sam", event: "Saturday", status: "out", reason: "Away" }, { player: "Sam", event: "game:fc", status: "in" }] };
    const r = await asks(h, "set_availability", both, "Not saved yet. I read \"Saturday\" as Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1).");
    // Whose reply it is, and how it was sent (round 2's P19).
    expect(r.text).toContain("call set_availability again with the reply for player \"Sam\" (status \"out\" and reason \"Away\") changed to event \"game:f1\", and the other replies as they were; if not, ask which one they mean. Nothing else in this request was saved either.");
    await saves(h, "set_availability", { replies: [{ ...both.replies[0], event: "game:f1" }, both.replies[1]] }, ["u8:f1.p1", "u8:fc.p1"]);
  });
});

describe("set_duty saves only by a game's ref", () => {
  it("no event at all is the next game, read back with its ref", async () => {
    const h = await setup({ email: "coach@example.com" });
    const first = await twoStep(h, "set_duty", coachDuty({}), "game:f1", ["u8:f1.fruit=p1"]);
    expect(first.text).toBe("Not saved yet. I read \"next game\" as Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person if that's the one. If they say yes, call set_duty again with event \"game:f1\"; if not, ask which one they mean.");
    // A family taking fruit for "the next game" too.
    await twoStep(await setup(), "set_duty", { action: "take", duty: "fruit" }, "game:f1", ["u8:f1.fruit=p1"]);
  });

  it("words, plain or not, are read back with the game's ref", async () => {
    for (const [args, ref, saved] of [
      [{ event: "Saturday", duty: "fruit", player: "Sam" }, "game:f1", ["u8:f1.fruit=p1"]],
      [{ event: "next game", duty: "gk", player: "Levi" }, "game:f1", ["u8:f1.gk=p3"]],
      [{ event: "vs Rovers", duty: "fruit", player: "Sam" }, "game:f1", ["u8:f1.fruit=p1"]],
      [{ event: "the Tigers game", duty: "gk", player: "Levi" }, "game:f3", ["u8:f3.gk=p3"]],
      [{ event: "the Lions game", duty: "fruit", player: "Mia" }, "game:f2", ["u8:f2.fruit=p2"]],
      [{ event: "Sam's game on Saturday", duty: "fruit", player: "Sam" }, "game:f1", ["u8:f1.fruit=p1"]]
    ]) {
      await twoStep(await setup({ email: "coach@example.com" }), "set_duty", { action: "assign", ...args }, ref, saved);
    }
  });

  it("a side, by its label, kick-off time or club, is read back as that side's game", async () => {
    for (const [args, ref, saved] of [
      [{ event: "Round 10", side: "McKain", duty: "gk", player: "Levi" }, "game:f3", ["u8:f3.gk=p3"]],
      [{ event: "Sat 19 Dec", side: "the McKay side", duty: "fruit", player: "Mia" }, "game:f2", ["u8:f2.fruit=p2"]],
      [{ event: "Round 10", side: "9:30", duty: "fruit", player: "Sam" }, "game:f3", ["u8:f3.fruit=p1"]],
      [{ event: "Round 10", side: "the 9:30 game", duty: "fruit", player: "Sam" }, "game:f3", ["u8:f3.fruit=p1"]],
      [{ event: "Round 10", side: "Tigers", duty: "fruit", player: "Mia" }, "game:f3", ["u8:f3.fruit=p2"]]
    ]) {
      const h = await setup({ email: "coach@example.com" });
      const first = await twoStep(h, "set_duty", { action: "assign", ...args }, ref, saved);
      expect(first.text).toContain(`I read "${args.event}" with side "${args.side}" as Round 10, `);
    }
  });

  it("a kick-off said as \"kick-off\", \"kick off\" or \"kickoff\" picks the game by its time", async () => {
    for (const [args, ref, saved] of [
      [{ event: "Round 10", side: "9:30 kick-off" }, "game:f3", ["u8:f3.fruit=p1"]],
      [{ event: "Round 10", side: "the 8:30 kick off" }, "game:f2", ["u8:f2.fruit=p1"]],
      [{ event: "the 8:30 kick-off Saturday 19 Dec" }, "game:f2", ["u8:f2.fruit=p1"]],
      [{ event: "the 9:30 kickoff on the 19th" }, "game:f3", ["u8:f3.fruit=p1"]]
    ]) {
      await twoStep(await setup({ email: "coach@example.com" }), "set_duty", coachDuty(args), ref, saved);
    }
    // A reply is the round's: "the 9:30 kick off" is that round's one reply.
    await twoStep(await setup(), "set_availability", reply("the 9:30 kick off on Sat 19 Dec"), "round:f2", ["u8:f2.p1", "u8:f3.p1"]);
  });

  it("a game's ref saves at once, the side it names agreeing", async () => {
    const h = await setup({ email: "coach@example.com" });
    await saves(h, "set_duty", coachDuty({ event: "game:f3" }), ["u8:f3.fruit=p1"]);
    await saves(h, "set_duty", coachDuty({ event: "game:f2", side: "McKay", duty: "gk", player: "Levi" }), ["u8:f2.gk=p3", "u8:f3.fruit=p1"]);
    await asks(h, "set_duty", coachDuty({ event: "game:f2", side: "McKain", duty: "gk", player: "Levi" }), "Which one?");
    // A session's ref is no game's.
    await asks(h, "set_duty", coachDuty({ event: "session:c1@2026-12-13" }));
  });

  it("a cancelled game's duty names it, and the next game still on", async () => {
    const doc = U8();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "f1" ? { ...f, status: "cancelled" } : f));
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    const r = await asks(h, "set_duty", coachDuty({ event: "Saturday" }), "Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1) is cancelled, so its duties can't change. The next game still on is ");
    // Sunday's carnival games take duties, so they come first (round 2's P14).
    expect(r.text).toContain("The next game still on is Summer Cup, vs Ipswich, Sun 13 Dec 9am (ref game:k1). Ask the person if they mean that one; if they do, call set_duty again with event \"game:k1\".");
  });

  it("a cancelled game's duty names it, and the same round's other game before any later one", async () => {
    const doc = U8();
    doc.fixtures = doc.fixtures.map((f) => (f.id === "f2" ? { ...f, status: "cancelled" } : f));
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    for (const args of [{ event: "game:f2" }, { event: "Round 10", side: "McKay" }]) {
      const r = await asks(h, "set_duty", coachDuty(args));
      expect(r.text).toBe("Round 10, McKay vs Lions, Sat 19 Dec 8:30am (ref game:f2) is cancelled, so its duties can't change. The same round's other game is still on: Round 10, McKain vs Tigers, Sat 19 Dec 9:30am (ref game:f3). Ask the person if they mean that one; if they do, call set_duty again with event \"game:f3\".");
    }
    // Looked for from the cancelled game's day, not today's: a game on a
    // later day is offered, never one before it.
    const sat = U8();
    sat.fixtures = sat.fixtures.map((f) => (f.round === 10 ? { ...f, status: "cancelled" } : f));
    sat.fixtures.push(game({ id: "f8", round: 11, dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", venue: "Perry Park" }));
    const later = await setup({ email: "coach@example.com", docs: { u8: sat } });
    const r = await asks(later, "set_duty", coachDuty({ event: "game:f3" }), "(ref game:f3) is cancelled, so its duties can't change. The next game still on is ");
    expect(r.text).toContain("(ref game:f8)");
    expect(r.text).not.toContain("game:f1");
    expect(r.text).not.toContain("game:fc");
  });
});

describe("a span of days is read back event by event, and saved by refs", () => {
  it("from and to with what list each event with its ref; one reply per ref saves exactly those", async () => {
    const h = await setup();
    const first = await twoStepAll(h, { replies: [{ player: "Sam", from: "Sat 12 Dec", to: "Sat 19 Dec", what: "game", status: "out", reason: "Away" }] },
      [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"], ["Sam", "game:fc"], ["Sam", "round:f2"]],
      ["u8:c1@2026-12-13.p1", "u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    // A carnival's day has games, so it's among a span's games; and the
    // refs go back with no from or to, with the same status and reason.
    expect(first.text).toBe("Not saved yet. I read \"from Sat 12 Dec to Sat 19 Dec\" as: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13); vs Redlands, Wed 16 Dec 6pm (ref game:fc); Round 10, Sat 19 Dec: McKay vs Lions 8:30am and McKain vs Tigers 9:30am (ref round:f2). Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref and no from or to, each with status \"out\" and reason \"Away\": player \"Sam\" with event \"game:f1\"; player \"Sam\" with event \"session:c1@2026-12-13\"; player \"Sam\" with event \"game:fc\"; player \"Sam\" with event \"round:f2\". If not, ask which ones they mean.");
  });

  it("only the refs sent back are saved, when the person meant some of them", async () => {
    const h = await setup();
    await asks(h, "set_availability", { replies: [{ player: "Sam", from: "Sat 12 Dec", to: "Sat 19 Dec", what: "game", status: "out", reason: "Away" }] }, "(ref game:fc)");
    await saves(h, "set_availability", { replies: [{ player: "Sam", event: "game:f1", status: "out", reason: "Away" }, { player: "Sam", event: "game:f2", status: "out", reason: "Away" }] }, ["u8:f1.p1", "u8:f2.p1", "u8:f3.p1"]);
  });

  it("words that only say the span again are read back with it", async () => {
    for (const [r, refs, saved] of [
      [{ event: "this weekend", from: "Saturday", to: "Sunday", what: "everything" }, ["game:f1", "session:c1@2026-12-13"], ["u8:c1@2026-12-13.p1", "u8:f1.p1"]],
      [{ event: "all games", from: "Saturday", to: "Sunday", what: "game" }, ["game:f1", "session:c1@2026-12-13"], ["u8:c1@2026-12-13.p1", "u8:f1.p1"]],
      [{ event: "games this weekend", from: "Saturday", to: "Sunday", what: "game" }, ["game:f1", "session:c1@2026-12-13"], ["u8:c1@2026-12-13.p1", "u8:f1.p1"]],
      [{ event: "all events", from: "Saturday", to: "Sunday", what: "everything" }, ["game:f1", "session:c1@2026-12-13"], ["u8:c1@2026-12-13.p1", "u8:f1.p1"]],
      [{ event: "every training over the next two weeks", from: "today", to: "23 Dec", what: "training" }, ["session:s1@2026-12-10", "session:s1@2026-12-17"], ["u8:s1@2026-12-10.p1", "u8:s1@2026-12-17.p1"]],
      [{ event: "everything", from: "Saturday", to: "Sunday", what: "everything" }, ["game:f1", "session:c1@2026-12-13"], ["u8:c1@2026-12-13.p1", "u8:f1.p1"]]
    ]) {
      await twoStepAll(await setup(), { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] }, refs.map((ref) => ["Sam", ref]), saved);
    }
    // A span in words that isn't the span given is a question.
    await asks(await setup(), "set_availability", { replies: [{ player: "Sam", event: "next weekend", from: "Saturday", to: "Sunday", what: "everything", status: "out", reason: "Away" }] },
      "\"next weekend\" is Sat 19 Dec to Sun 20 Dec, but from and to say Sat 12 Dec to Sun 13 Dec. Which days?");
  });

  it("a span said only in the event is read back the same way", async () => {
    await twoStepAll(await setup(), reply("the next two weeks", { what: "game" }), [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"], ["Sam", "game:fc"], ["Sam", "round:f2"]],
      ["u8:c1@2026-12-13.p1", "u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    // One event in it is read back as one.
    await twoStep(await setup(), "set_availability", reply("training next week"), "session:s1@2026-12-17", ["u8:s1@2026-12-17.p1"]);
    await asks(await setup(), "set_availability", reply("the next two weeks"), "say what for");
  });

  it("names, a ref or one game beside a span still ask, and save nothing", async () => {
    const h = await setup();
    const span = { player: "Sam", from: "Sat 12 Dec", to: "Sat 19 Dec", what: "game", status: "out", reason: "Away" };
    const r = await asks(h, "set_availability", { replies: [{ ...span, event: "vs Rovers" }] }, "\"vs Rovers\" beside from and to: from and to take no notice of those words. Sat 12 Dec to Sat 19 Dec covers every game then:");
    // Each event the span covers is named with its ref, and the words are
    // never dropped without the person agreeing.
    expect(r.text).toContain("(ref game:f1)");
    expect(r.text).toContain("If the person meant only some of them, name each on its own, by its day or its ref, without from and to. Send from and to alone only if the person says they mean all of them.");
    for (const [event, what] of [["training", "game"], ["training", "everything"]]) {
      await asks(h, "set_availability", { replies: [{ ...span, event, what }] }, "from and to take no notice of those words.");
    }
    // A team that also trains on Tuesdays: "Thursday training" from Saturday
    // to the next Sunday once replied for Tuesday's training too.
    const tuesdays = { id: "s2", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "17:30", endTime: "18:30", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31", availability: {} };
    const t = await setup({ docs: { u8: plus(U8(), { sessions: [tuesdays] }) } });
    const wide = { player: "Sam", from: "Sat 12 Dec", to: "Sun 20 Dec", status: "out", reason: "Away" };
    for (const more of [
      { event: "Thursday training", what: "training" }, { event: "Thursdays", what: "training" }, { date: "Thursday", what: "training" },
      { event: "Saturday games", what: "game" }, { event: "the 8:30 game", what: "game" }, { event: "Round 10", what: "game" },
      { event: "next game", what: "game" }, { event: "game:fc", what: "game" }, { event: "Saturday", what: "everything" }
    ]) {
      await asks(t, "set_availability", { replies: [{ ...wide, ...more }] }, "If the person meant only some of them, name each on its own, by its day or its ref, without from and to. Send from and to alone only if the person says they mean all of them.");
    }
    // One game said beside a span that holds several asks which.
    for (const event of ["the game", "a match", "one game"]) {
      const one = await asks(h, "set_availability", { replies: [{ ...span, to: "Sun 20 Dec", event }] }, `"${event}" is one game, but Sat 12 Dec to Sun 20 Dec has `);
      expect(one.text).toContain("(ref game:fc)");
    }
    await asks(h, "set_availability", { replies: [{ ...span, to: "Sun 20 Dec", event: "an event", what: "everything" }] }, "\"an event\" is one event, but");
    // A span with one game in it: "the game", or the span's own kind, is that one, read back.
    await twoStep(h, "set_availability", { replies: [{ ...span, event: "the game", to: "Sat 12 Dec" }] }, "game:f1", ["u8:f1.p1"]);
    await twoStep(await setup(), "set_availability", { replies: [{ ...span, event: "games", to: "Sat 12 Dec" }] }, "game:f1", ["u8:f1.p1"]);
  });

  it("a span's first or last day said with a time leaves out, by name and ref, what's on the other side of it", async () => {
    const h = await setup();
    const span = { player: "Sam", what: "game", status: "out", reason: "Away" };
    const from = await twoStepAll(h, { replies: [{ ...span, from: "Saturday arvo", to: "Sun 20 Dec" }] },
      [["Sam", "session:c1@2026-12-13"], ["Sam", "game:fc"], ["Sam", "round:f2"]], ["u8:c1@2026-12-13.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    expect(from.text).toContain("Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1) starts before \"Saturday arvo\", so it's left out. If the person means it too, add a reply with its ref.");
    const to = await asks(await setup(), "set_availability", { replies: [{ ...span, from: "Sat 12 Dec", to: "Wednesday 5pm" }] });
    expect(to.text).toContain("vs Redlands, Wed 16 Dec 6pm (ref game:fc) starts after \"Wednesday 5pm\", so it's left out.");
    expect(to.text).not.toContain("event \"game:fc\"");
  });

  it("\"tomorrow\" as a span's first day just after midnight asks which days", async () => {
    brisbane("2026-12-12T00:20");
    const h = await setup();
    const span = { player: "Sam", what: "game", status: "out", reason: "Away" };
    const r = await asks(h, "set_availability", { replies: [{ ...span, from: "tomorrow", to: "Sun 20 Dec" }] });
    expect(r.text).toBe("Not saved yet. Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec. Which days: Sun 13 Dec to Sun 20 Dec, or Sat 12 Dec to Sun 20 Dec? Ask the person, then send from and to as dates.");
    await twoStepAll(h, { replies: [{ ...span, from: "2026-12-12", to: "2026-12-20" }] }, [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"], ["Sam", "game:fc"], ["Sam", "round:f2"]],
      ["u8:c1@2026-12-13.p1", "u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
  });

  it("a span in words beside from and to is compared by the events they cover", async () => {
    const span = { player: "Sam", status: "out", reason: "Away" };
    const games = [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"], ["Sam", "game:fc"], ["Sam", "round:f2"]];
    const saved = ["u8:c1@2026-12-13.p1", "u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"];
    await twoStepAll(await setup(), { replies: [{ ...span, event: "the next two weeks", from: "Thu 10 Dec", to: "Wed 23 Dec", what: "game" }] }, games, saved);
    await twoStepAll(await setup(), { replies: [{ ...span, event: "every week", from: "Thu 10 Dec", to: "Thu 17 Dec", what: "training" }] }, [["Sam", "session:s1@2026-12-10"], ["Sam", "session:s1@2026-12-17"]], ["u8:s1@2026-12-10.p1", "u8:s1@2026-12-17.p1"]);
    await twoStepAll(await setup(), { replies: [{ ...span, event: "the next three weeks", from: "Thu 10 Dec", to: "Wed 23 Dec", what: "game" }] }, games, saved);
    const h = await setup();
    for (const event of ["the next two weeks", "next week"]) {
      await asks(h, "set_availability", { replies: [{ ...span, event, from: "Thu 10 Dec", to: "Sun 13 Dec", what: "game" }] }, `"${event}" is `);
    }
  });
});

describe("a parent on two teams", () => {
  it("one reply for \"my kids\" is read back one line per child, with its team and ref; one reply per ref saves each child's", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    const first = await twoStepAll(h, { replies: [{ player: "my kids", event: "Saturday", status: "out", reason: "Away" }] }, [["Sam", "game:f1"], ["Ava", "game:g1"]], ["u10:g1.q2", "u8:f1.p1"]);
    expect(first.text).toContain("I read \"Saturday\" as: for Sam (U8 White), Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); for Ava (U10 Red), Round 3 vs Bulls, Sat 12 Dec 10am (ref game:g1).");
  });

  it("each child's ref, sent on its own, saves only that child's", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    await asks(h, "set_availability", { replies: [{ player: "my kids", event: "Saturday at Perry Park", status: "out", reason: "Away" }] }, "(ref game:g1)");
    await saves(h, "set_availability", { replies: [{ player: "Sam", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p1"]);
    await saves(h, "set_availability", { replies: [{ player: "Ava", event: "game:g1", status: "out", reason: "Away" }] }, ["u10:g1.q2", "u8:f1.p1"]);
  });

  it("one child's ref with \"my kids\" saves that child's reply, and asks about the other's own event that day", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    const r = await saves(h, "set_availability", { replies: [{ player: "my kids", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p1"]);
    expect(r.text).toBe("Sam: out (Away) for Round 9 vs Rovers, Sat 12 Dec 8:30am (U8 White).\nAva (U10 Red): not saved. That ref is U8 White's event, not U10 Red's. Ava's own game that day is Round 3 vs Bulls, Sat 12 Dec 10am (ref game:g1): ask the person if they mean that for Ava too.");
  });

  it("another child's team's ref for a named child is a question naming that child's own event that day", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    await asks(h, "set_availability", reply("game:g1"), "Nothing was saved. That ref is U10 Red's game (Round 3 vs Bulls, Sat 12 Dec 10am); Sam is on U8 White, whose game that day is Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person whether they mean Sam's game, or Ava's (the U10 Red one), then call again with that one's player and ref.");
    await asks(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:g1" }, "Sam is on U8 White, whose game that day is Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person whether they mean Sam's game, or Ava's (the U10 Red one)");
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Ava", event: "game:g1" }, ["u10:g1.fruit=q2"]);
  });

  it("a duty in words is read back naming the team, and its ref with that team saves", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    const first = await twoStep(h, "set_duty", { event: "Saturday vs Bulls", duty: "fruit", action: "take" }, "game:g1", ["u10:g1.fruit=q2"]);
    expect(first.text).toContain("(U10 Red) (ref game:g1). Ask the person if that's the one. If they say yes, call set_duty again with event \"game:g1\" and team \"U10 Red\"");
    // A named child's team is the one: Ava's Saturday, and Sam's "tomorrow" on Friday evening.
    await twoStep(await setup({ docs: { u8: U8(), u10: U10() } }), "set_duty", { event: "Saturday", duty: "fruit", action: "take", player: "Ava" }, "game:g1", ["u10:g1.fruit=q2"]);
    brisbane("2026-12-11T19:00");
    const fri = await setup({ docs: { u8: U8(), u10: U10() } });
    await twoStep(fri, "set_duty", { event: "tomorrow", duty: "fruit", action: "take", player: "Sam" }, "game:f1", ["u8:f1.fruit=p1"]);
    // With no child named, the day is on both teams: which one?
    await asks(fri, "set_duty", { event: "next game", duty: "jersey", action: "take" }, "Which team?");
  });

  it("two replies in one request are each read back, and nothing is saved until both are refs", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    const r = await asks(h, "set_availability", { replies: [
      { player: "Ava", event: "Saturday", status: "out", reason: "Away" },
      { player: "Sam", event: "vs Rovers", status: "out", reason: "Away" }
    ] });
    expect(r.text).toBe("Not saved yet. I read \"Saturday\" as for Ava (U10 Red), Round 3 vs Bulls, Sat 12 Dec 10am (ref game:g1). I read \"vs Rovers\" as for Sam (U8 White), Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref, each with status \"out\" and reason \"Away\": player \"Ava\" with event \"game:g1\"; player \"Sam\" with event \"game:f1\". If not, ask which ones they mean.");
    await saves(h, "set_availability", { replies: [{ player: "Ava", event: "game:g1", status: "out", reason: "Away" }, { player: "Sam", event: "game:f1", status: "out", reason: "Away" }] }, ["u10:g1.q2", "u8:f1.p1"]);
  });
});

describe("several children on one team", () => {
  const twoKids = () => memberships.set("mum@example.com", [
    { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." },
    { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p3", playerName: "Levi H." }
  ]);

  it("one event for all of them is one ref, sent back for all of them", async () => {
    twoKids();
    const h = await setup();
    const first = await twoStep(h, "set_availability", { replies: [{ player: "my kids", event: "next game", status: "in" }] }, "game:f1", ["u8:f1.p1", "u8:f1.p3"]);
    expect(first.text).toContain("call set_availability again with event \"game:f1\";");
  });

  it("a span for both lists each event once, for both", async () => {
    twoKids();
    const h = await setup();
    await twoStepAll(h, { replies: [{ player: "Sam and Levi", what: "training", from: "today", to: "Thu 17 Dec", status: "out", reason: "Away" }] },
      [["Sam and Levi", "session:s1@2026-12-10"], ["Sam and Levi", "session:s1@2026-12-17"]],
      ["u8:s1@2026-12-10.p1", "u8:s1@2026-12-10.p3", "u8:s1@2026-12-17.p1", "u8:s1@2026-12-17.p3"]);
  });

  it("an event that's a different one for each child is a question", async () => {
    twoKids();
    const doc = U8();
    doc.players = doc.players.map((p) => (p.id === "p3" ? { ...p, guest: true, fromISO: "2026-12-14" } : p));
    const h = await setup({ docs: { u8: doc } });
    await asks(h, "set_availability", { replies: [{ player: "my kids", event: "next game", status: "out" }] }, "\"next game\" isn't the same event for each of them");
  });
});

// Each problem an earlier check found, with what it does now that words
// never save. Each once saved, or could save, a change to an event the
// person didn't mean.
describe("what earlier checks found", () => {
  it("words with nothing readable in them ask, and never take the next event", async () => {
    const h = await setup({ email: "coach@example.com" });
    for (const [r, said] of [
      [{ event: "星期六" }, "星期六"], [{ event: "суббота" }, "суббота"], [{ event: "⚽" }, "⚽"], [{ event: "-" }, "-"],
      [{ event: "星期六", what: "game" }, "星期六"], [{ date: "星期六" }, "星期六"]
    ]) {
      await asks(h, "set_availability", { replies: [{ player: "Sam", status: "out", reason: "Away", ...r }] }, `I couldn't read "${said}" as a day or an event.`);
    }
    await asks(h, "set_availability", reply("   "), "Which game or session? Say a day (\"Saturday\"), \"next game\" or \"training Thursday\", or send a ref from another answer.");
    const none = await asks(h, "set_availability", reply(""));
    expect(none.text).toBe("Which game or session? Say a day (\"Saturday\"), \"next game\" or \"training Thursday\", or send a ref from another answer.");
    await asks(h, "set_duty", coachDuty({ event: "星期六" }), "I couldn't read \"星期六\" as a day or an event.");
    await asks(h, "set_availability", reply("星期六 game"), "Not saved yet.");
    await asks(h, "set_availability", reply("Ｒｏｖｅｒｓ"), "Not saved yet.");
  });

  it("\"tomorrow\" or \"tonight\" just after midnight is read back with why", async () => {
    brisbane("2026-12-12T00:20");
    let h = await setup();
    // What's on the day it may mean is named too, by ref (round 2's P17).
    const first = await asks(h, "set_availability", reply("tomorrow"));
    expect(first.text).toBe("Not saved yet. I read \"tomorrow\" as Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13). Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec. If they meant Sat 12 Dec, that's Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person which they mean, then call set_availability again with that one's ref as the event.");
    await saves(h, "set_availability", reply("game:f1"), ["u8:f1.p1"]);
    brisbane("2026-12-10T00:20");
    h = await setup();
    const night = await asks(h, "set_availability", reply("tonight"));
    expect(night.text).toContain("I read \"tonight\" as Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10). Just after midnight, \"tonight\" may mean the night just gone, not Thu 10 Dec. Wed 9 Dec has nothing on. Ask the person if that's the one.");
    brisbane("2026-12-11T00:20");
    h = await setup({ email: "coach@example.com" });
    const duty = await asks(h, "set_duty", coachDuty({ event: "tomorrow" }));
    expect(duty.text).toContain("(ref game:f1). Just after midnight, \"tomorrow\" may mean today, Fri 11 Dec, not Sat 12 Dec. Fri 11 Dec has no game. Ask the person if that's the one.");
    await saves(h, "set_duty", coachDuty({ event: "game:f1" }), ["u8:f1.fruit=p1"]);
    // Late in the evening before, and from 4am, nothing extra is said.
    for (const [now, ref, saved] of [["2026-12-11T23:50", "game:f1", ["u8:f1.p1"]], ["2026-12-12T04:00", "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]]]) {
      brisbane(now);
      const r = await twoStep(await setup(), "set_availability", reply("tomorrow"), ref, saved);
      expect(r.text).not.toContain("Just after midnight");
    }
  });

  it("\"this Saturday\" on the Saturday, after its game has begun, asks today's or the next", async () => {
    brisbane("2026-12-12T19:00");
    let h = await setup();
    for (const event of ["this Saturday", "Saturday", "this Saturday's game"]) {
      const r = await asks(h, "set_availability", reply(event), "Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1) has already started today. Do you mean today's, or the next one:");
      expect(r.text, event).toContain("(ref round:f2)?");
    }
    h = await setup({ email: "coach@example.com" });
    await asks(h, "set_duty", coachDuty({ event: "this Saturday" }), "(ref game:f1) has already started today. Do you mean today's, or the next one:");
    // "next Saturday" said on a Saturday is the one after.
    await twoStep(await setup(), "set_availability", reply("next Saturday"), "round:f2", ["u8:f2.p1", "u8:f3.p1"]);
    brisbane("2026-12-10T19:30");
    h = await setup();
    for (const event of ["this Thursday", "training this Thursday"]) {
      await asks(h, "set_availability", reply(event), "Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10) has already finished today. Do you mean today's, or the next one: Training, Thu 17 Dec 5:30pm (ref session:s1@2026-12-17)?");
    }
    await saves(h, "set_availability", reply("session:s1@2026-12-17"), ["u8:s1@2026-12-17.p1"]);
  });

  it("a side's time that doesn't fit the only game the words name is read back with both", async () => {
    const h = await setup({ email: "coach@example.com" });
    for (const [event, side, line, ref] of [
      ["next game", "10am", "Sat 12 Dec 8:30am (ref game:f1), the only game \"next game\" names.", "game:f1"],
      ["Saturday", "9:30", "Sat 12 Dec 8:30am (ref game:f1), the only game \"Saturday\" names.", "game:f1"],
      ["Wednesday", "9am", "Wed 16 Dec 6pm (ref game:fc), the only game \"Wednesday\" names.", "game:fc"]
    ]) {
      const r = await asks(h, "set_duty", coachDuty({ event, side }), `Not saved yet. The side "${side}" doesn't fit `);
      expect(r.text).toContain(`${line} Ask the person which game they mean. If it's the one vs `);
      expect(r.text).toContain(`call set_duty again with event "${ref}" and no side.`);
    }
    // The time it does kick off at is read back, and its ref saves.
    await twoStep(h, "set_duty", coachDuty({ event: "Saturday", side: "8:30" }), "game:f1", ["u8:f1.fruit=p1"]);
    // A side that fits no game named names that side's next game.
    const r = await asks(h, "set_duty", coachDuty({ event: "Saturday", side: "McKain" }));
    expect(r.text).toBe("Not saved yet. The side \"McKain\" doesn't fit vs Rovers, Sat 12 Dec 8:30am (ref game:f1), the only game \"Saturday\" names. McKain's next game is McKain vs Tigers, Sat 19 Dec 9:30am (ref game:f3). Ask the person which game they mean. If it's the one vs Rovers, call set_duty again with event \"game:f1\" and no side; if it's McKain's, call set_duty again with event \"game:f3\" and no side.");
    await saves(h, "set_duty", coachDuty({ event: "game:f3" }), ["u8:f1.fruit=p1", "u8:f3.fruit=p1"]);
  });

  it("a kind word with another event that day whose title has it asks, naming both", async () => {
    const friendly = once({ id: "fs", title: "Friendly match vs Sunnybank", kind: "event", dateISO: "2026-12-12", time: "15:00" });
    let h = await setup({ docs: { u8: plus(U8(), { sessions: [friendly] }) } });
    for (const event of ["the match on Saturday", "Saturday's match", "Saturday's game"]) {
      const r = await asks(h, "set_availability", reply(event));
      expect(r.text).toBe(`"${event}" could be 2 things on Sat 12 Dec: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Friendly match vs Sunnybank, Sat 12 Dec 3pm (ref session:fs@2026-12-12). Which one?`);
    }
    await saves(h, "set_availability", reply("session:fs@2026-12-12"), ["u8:fs@2026-12-12.p1"]);
    // A duty is only a game's, so it's read back, naming the other.
    h = await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { sessions: [friendly] }) } });
    await twoStep(h, "set_duty", coachDuty({ event: "Saturday's match" }), "game:f1", ["u8:f1.fruit=p1"]).then((first) => {
      expect(first.text).toContain("(ref game:f1). Sat 12 Dec also has Friendly match vs Sunnybank, Sat 12 Dec 3pm, which isn't a game and has no duties. Ask the person if that's the one.");
    });
  });

  it("the afternoon and the arvo run to 6pm, so they take a 5:30pm training", async () => {
    for (const event of ["this afternoon", "this arvo", "training this arvo", "Thursday arvo training"]) {
      await twoStep(await setup(), "set_availability", reply(event), "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]);
    }
    await twoStep(await setup(), "set_availability", reply("Friday 18 Dec arvo"), "session:ev@2026-12-18", ["u8:ev@2026-12-18.p1"]);
  });

  it("a question between a day's games names each with its ref, and the ref saves", async () => {
    const h = await setup({ email: "coach@example.com" });
    const round = await asks(h, "set_duty", coachDuty({ event: "Round 10" }));
    expect(round.text).toBe("Sat 19 Dec has 2 games: McKay vs Lions at 8:30am (ref game:f2) and McKain vs Tigers at 9:30am (ref game:f3). Which one? Say the side or the kick-off time, or send its ref.");
    const carnival = await asks(h, "set_duty", coachDuty({ event: "Sunday", duty: "gk", player: "Levi" }));
    expect(carnival.text).toBe("Sun 13 Dec has 2 games: vs Ipswich at 9am (ref game:k1) and vs Logan at 10:30am (ref game:k2). Which one? Say the kick-off time, or send its ref.");
    await saves(h, "set_duty", coachDuty({ event: "game:f3" }), ["u8:f3.fruit=p1"]);
  });

  it("a duty's question across two teams names each game of a pair by its own ref, as a schedule does", async () => {
    family();
    const u10 = plus(U10(), { fixtures: [game({ id: "g2", round: 4, dateISO: "2026-12-19", time: "10:00", opponent: "Hawks", venue: "Perry Park – Field 2" })] });
    const h = await setup({ docs: { u8: U8(), u10 } });
    const r = await asks(h, "set_duty", { action: "take", duty: "fruit", event: "Sat 19 Dec" }, "That matches on more than one team:");
    expect(r.text).toContain("(ref game:f2) or ");
    expect(r.text).toContain("(ref game:f3)");
    expect(r.text).toContain("(ref game:g2)");
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:f3" }, ["u8:f3.fruit=p1"]);
    // Each side's duties end with that side's own ref.
    const ev = await h.call("get_event", { event: "Round 10", team: "U8 White" });
    expect(ev.text).toContain("McKay duties: Fruit: nobody yet; In goal: nobody yet. (ref game:f2)");
    expect(ev.text).toContain("McKain duties: Fruit: Sam S.'s family; In goal: nobody yet. (ref game:f3)");
  });

  it("\"the Ipswich Cup\" is the Ipswich Cup, not the Summer Cup's game against Ipswich", async () => {
    const ipswichCup = once({ id: "ic", title: "Ipswich Cup", kind: "carnival", dateISO: "2027-01-10", time: "08:00", endTime: "13:00" });
    await twoStep(await setup({ docs: { u8: plus(U8(), { sessions: [ipswichCup] }) } }), "set_availability", reply("the Ipswich Cup"), "session:ic@2027-01-10", ["u8:ic@2027-01-10.p1"]);
    await twoStep(await setup({ docs: { u8: plus(U8(), { sessions: [ipswichCup] }) } }), "set_availability", reply("the Summer Cup"), "session:c1@2026-12-13", ["u8:c1@2026-12-13.p1"]);
  });

  it("\"this week\", \"the 19th\", \"Friday week\" and \"arvo's\" are read, and read back with refs", async () => {
    for (const [event, ref, saved] of [
      ["training this week", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
      ["this week's training", "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]],
      ["the game on the 19th", "round:f2", ["u8:f2.p1", "u8:f3.p1"]],
      ["the 12th", "game:f1", ["u8:f1.p1"]],
      ["Friday week", "session:ev@2026-12-18", ["u8:ev@2026-12-18.p1"]]
    ]) {
      await twoStep(await setup(), "set_availability", reply(event), ref, saved);
    }
    brisbane("2026-12-14T10:00");
    const r = await asks(await setup(), "set_availability", reply("Sunday arvo's match"));
    expect(r.text).toContain("(ref session:cw@2026-12-20)");
  });

  it("\"next Saturday\" said on another day is read back naming both Saturdays", async () => {
    let h = await setup();
    const r = await asks(h, "set_availability", reply("next Saturday"));
    expect(r.text).toBe("Not saved yet. I read \"next Saturday\" as Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1). \"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec. If they meant Sat 19 Dec, that's Round 10, Sat 19 Dec: McKay vs Lions 8:30am and McKain vs Tigers 9:30am (ref round:f2). Ask the person which they mean, then call set_availability again with that one's ref as the event.");
    await saves(h, "set_availability", reply("game:f2"), ["u8:f2.p1", "u8:f3.p1"]);
    await asks(h, "set_availability", reply("Saturday next"), "\"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec.");
    await asks(h, "set_availability", reply("Saturday next game"), "Not saved yet.");
    h = await setup({ email: "coach@example.com" });
    const duty = await asks(h, "set_duty", coachDuty({ event: "next Saturday" }), "(ref game:f1). \"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec. If they meant Sat 19 Dec, that's ");
    expect(duty.text).toContain("(ref game:f3). Ask the person which they mean, then call set_duty again with that one's ref as the event.");
  });

  it("\"tonight\" is today's evening, not today's morning game", async () => {
    const morning = game({ id: "f9", dateISO: "2026-12-10", time: "11:00", opponent: "Bayside", venue: "Perry Park" });
    await twoStep(await setup({ docs: { u8: plus(U8(), { fixtures: [morning] }) } }), "set_availability", reply("tonight"), "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]);
    await asks(await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { fixtures: [morning] }) } }), "set_duty", coachDuty({ event: "tonight" }));
  });

  it("pronouns, \"footy\" and the player's own name with 's are read back; another child's name asks", async () => {
    await twoStep(await setup(), "set_availability", reply("his footy game on Saturday"), "game:f1", ["u8:f1.p1"]);
    await twoStep(await setup(), "set_availability", reply("Sam's game Saturday"), "game:f1", ["u8:f1.p1"]);
    await twoStep(await setup(), "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "Sam's game on Saturday" }, "game:f1", ["u8:f1.fruit=p1"]);
    await asks(await setup(), "set_availability", reply("Mia's game"));
  });

  it("\"training\" isn't asked about beside a title that has only \"session\" in it", async () => {
    const photo = once({ id: "ph", title: "Team photo session", kind: "event", dateISO: "2026-12-10", time: "16:30" });
    await twoStep(await setup({ docs: { u8: plus(U8(), { sessions: [photo] }) } }), "set_availability", reply("training Thursday"), "session:s1@2026-12-10", ["u8:s1@2026-12-10.p1"]);
  });

  it("two days in one event are read back like a span, each event with its ref", async () => {
    // Round 2's P3: worded like every other read-back, with "Not saved yet".
    const r = await twoStepAll(await setup(), reply("Saturday and Sunday"), [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"]], ["u8:c1@2026-12-13.p1", "u8:f1.p1"]);
    expect(r.text).toBe("Not saved yet. I read \"Saturday and Sunday\" as: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13). Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref, each with status \"out\" and reason \"Away\": player \"Sam\" with event \"game:f1\"; player \"Sam\" with event \"session:c1@2026-12-13\". If not, ask which ones they mean.");
    const duty = await asks(await setup({ email: "coach@example.com" }), "set_duty", coachDuty({ event: "Saturday and Wednesday" }));
    expect(duty.text).toBe("Not saved yet. I read \"Saturday and Wednesday\" as 2 days, and a duty is for one game. Sat 12 Dec: Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Wed 16 Dec: vs Redlands, Wed 16 Dec 6pm (ref game:fc). Ask the person which game they mean, then call set_duty again with its ref as the event (once for each game, if they mean more than one).");
  });

  it("a part of the day with no day is read back, or asked about", async () => {
    const h = await setup();
    await asks(h, "set_availability", reply("in the morning"), "Not saved yet.");
    // Asked by the finder: no game is in the afternoon.
    await asks(h, "set_availability", reply("the arvo game"));
  });

  it("two refs in one event save nothing", async () => {
    await asks(await setup(), "set_availability", reply("game:f1 game:fc"), "That names more than one event");
  });

  it("a day of the month alone is the next one", async () => {
    const later = game({ id: "f7", dateISO: "2027-01-05", time: "18:00", opponent: "Souths", venue: "Perry Park" });
    await twoStep(await setup({ docs: { u8: plus(U8(), { fixtures: [later] }) } }), "set_availability", reply("the game on the 5th"), "game:f7", ["u8:f7.p1"]);
    await twoStep(await setup({ email: "coach@example.com", docs: { u8: plus(U8(), { fixtures: [later] }) } }), "set_duty", coachDuty({ event: "the 5th" }), "game:f7", ["u8:f7.fruit=p1"]);
  });

  it("a round in two competitions asks which, naming each", async () => {
    const cup = game({ id: "j9", round: 9, dateISO: "2027-01-09", time: "09:00", opponent: "Easts", venue: "Perry Park", compName: "Junior Cup" });
    const r = await asks(await setup({ docs: { u8: plus(U8(), { fixtures: [cup] }) } }), "set_availability", reply("Round 9"), "Round 9 is in 2 draws:");
    expect(r.text).toContain("(ref game:f1)");
    expect(r.text).toContain("(ref game:j9)");
  });
});

describe("what the assistant is told", () => {
  it("the instructions and the tools say a change saves only by a ref, said back to the person first", async () => {
    const { instructionsFor } = await import("@/lib/mcp/server");
    const text = instructionsFor({ teams: [{ teamName: "U8 White", hats: [{ role: "parent", playerName: "Sam S." }] }] }, ["read", "write"]);
    expect(text).toContain("A change saves only when its event is a ref sent alone, exactly as printed");
    expect(text).toContain("say the event back to the person in a few words (its name, day and time, never the ref) and wait for a yes, then call again with that ref");
    expect(text).toContain("use it only when the person means all of them, and never drop words they said to make one fit.");
    expect(text).toContain("Pass days as the person said them");
    expect(text).not.toContain("saves at once");
    const { FAMILY_TOOLS } = await import("@/lib/mcp/tools/family");
    const tool = (name) => FAMILY_TOOLS.find((t) => t.name === name).description;
    expect(tool("set_availability")).toContain("A reply saves only when its event is a ref from another answer.");
    expect(tool("set_availability")).toContain("use them only when the person means all of them, never in place of the event they named.");
    expect(tool("set_duty")).toContain("Saved only when the event is a game's ref from another answer.");
    for (const name of ["set_availability", "set_duty"]) expect(tool(name)).toContain("never the ref");
  });
});

describe("what round 2's checks found that was serious", () => {
  // A coach of U10 Red who is also Sam S.'s parent on U8 White.
  const U10c = () => ({
    team: { name: "U10 Red", ageGroup: "U10", features: { fruitDuty: true, jerseyDuty: false, gkDuty: false } },
    players: [
      { id: "q2", name: "Noah P.", number: 5, parentEmails: [] },
      { id: "q3", name: "Sam K.", number: 8, parentEmails: [] },
      { id: "q4", name: "Ava S.", number: 2, parentEmails: [] }
    ],
    fixtures: [game({ id: "g1", round: 3, dateISO: "2026-12-12", time: "10:00", opponent: "Bulls", venue: "Perry Park – Field 2" })],
    sessions: [{ id: "t1", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "17:00", endTime: "18:00", location: "Oxley Common", startISO: "2026-11-01", untilISO: "2027-01-31", availability: {} }]
  });
  const coachParent = () => {
    memberships.set("cm@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }, { teamSlug: "u10", teamName: "U10 Red", role: "coach" }]);
    const u8 = U8();
    u8.players[0].parentEmails = ["cm@example.com"];
    return setup({ email: "cm@example.com", docs: { u8, u10: U10c() } });
  };

  it("H1: a ref the strict reader can't take, with a name that isn't found, is the ordinary question, not a site error", async () => {
    family();
    for (const event of ["game:f1!", "**game:f1**", "{game:f1}", "ref=game:f1", "session:s1@2026-12-17T17:30"]) {
      const r = await asks(await setup({ docs: { u8: U8(), u10: U10() } }), "set_availability", { replies: [{ player: "Sma", event, status: "out", reason: "Away" }] }, "There's no player called \"Sma\"");
      expect(r.text).not.toContain("Something went wrong");
    }
  });

  it("H2: a read-back names a player so that no other team of the login's reads it as someone else, and sent back it saves that player", async () => {
    await twoStepAll(await coachParent(), { replies: [{ player: "Sam K. and Noah", event: "Saturday and Tuesday", status: "out", reason: "Away" }] },
      [["Sam K. and Noah", "game:g1"], ["Sam K. and Noah", "session:t1@2026-12-15"]], ["u10:g1.q2", "u10:g1.q3", "u10:t1@2026-12-15.q2", "u10:t1@2026-12-15.q3"]);
    await twoStepAll(await coachParent(), { replies: [{ player: "Sam K.", from: "Saturday", to: "Tuesday", what: "everything", status: "out", reason: "Away" }] },
      [["Sam K.", "game:g1"], ["Sam K.", "session:t1@2026-12-15"]], ["u10:g1.q3", "u10:t1@2026-12-15.q3"]);
    // Each Sam by a name that comes back to that Sam: "Sam" alone is the family's own.
    const both = await coachParent();
    const two = await asks(both, "set_availability", { replies: [{ player: "Sam K.", event: "next game", status: "out", reason: "Away" }, { player: "Sam S.", event: "next game", status: "in" }] }, "Not saved yet.");
    expect(two.text).toContain("player \"Sam K.\" with event \"game:g1\"");
    expect(two.text).toContain("player \"Sam\" with event \"game:f1\"");
    await saves(both, "set_availability", { replies: [{ player: "Sam K.", event: "game:g1", status: "out", reason: "Away" }, { player: "Sam", event: "game:f1", status: "in" }] }, ["u10:g1.q3", "u8:f1.p1"]);
    // "Sam" with the coached team's ref could be either Sam: a question, naming both.
    const h = await coachParent();
    const r = await asks(h, "set_availability", { replies: [{ player: "Sam", event: "game:g1", status: "out", reason: "Away" }] }, "Nothing was saved. \"Sam\" could be player \"Sam K.\" on U10 Red, whose game that ref is, or player \"Sam S.\" on U8 White.");
    expect(r.text).not.toContain("ref game:f1");
    await saves(h, "set_availability", { replies: [{ player: "Sam K.", event: "game:g1", status: "out", reason: "Away" }] }, ["u10:g1.q3"]);
    await saves(h, "set_availability", { replies: [{ player: "Sam", event: "game:f1", status: "out", reason: "Away" }] }, ["u10:g1.q3", "u8:f1.p1"]);
  });

  it("H3: a note copied without its closing bracket keeps the ref after it, and is read back by it", async () => {
    memberships.set("dad@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p2", playerName: "Mia T." }]);
    const dad = () => setup({ email: "dad@example.com" });
    const r = await asks(await dad(), "set_availability", { replies: [{ player: "Mia", event: "(one reply covers this and McKay vs Lions, Sat 19 Dec 8:30am (ref game:f3)", status: "out", reason: "Sick" }] }, "Not saved yet.");
    expect(r.text).toContain("Round 10, Sat 19 Dec");
    expect(r.text).not.toContain("Training");
    await asks(await dad(), "set_availability", { replies: [{ player: "Mia", event: "Round 9 vs Rovers (one reply covers this and game:fc", status: "out", reason: "Sick" }] }, "don't fit its game, vs Redlands, Wed 16 Dec 6pm (ref game:fc)");
  });

  it("H4: a read-back never prints a name two players on its own team fit, and each name sent back saves the player it was printed for", async () => {
    memberships.set("cp@example.com", [
      { teamSlug: "u8", teamName: "U8 White", role: "coach" },
      { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p5", playerName: "Sam S." },
      { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }
    ]);
    const docs = () => {
      const u8 = U8();
      u8.players = [
        { id: "p1", name: "Sam S.", number: 7, parentEmails: [] },
        { id: "p5", name: "Sam S.", number: 4, parentEmails: ["cp@example.com"] },
        { id: "p3", name: "Levi H.", number: 9, parentEmails: [] }
      ];
      const u10 = U10();
      u10.players = [{ id: "q2", name: "Ava K.", number: 5, parentEmails: ["cp@example.com"] }, { id: "q7", name: "Sam S.", number: 7, parentEmails: [] }];
      return { u8, u10 };
    };
    const back = (text) => [...text.matchAll(/player "([^"]+)" with event "([^"]+)"(?: and status "(\w+)"(?: and reason "([^"]+)")?)?/g)].map((m) => ({ player: m[1], event: m[2], status: m[3] || "out", reason: m[4] || "Away" }));
    let h = await setup({ email: "cp@example.com", docs: docs() });
    // "Sam S. #7" alone could be the other team's Sam S. #7 too: asked. With the team named it is read back,
    // and what the read-back prints, sent back with no team, is still that Sam.
    await asks(h, "set_availability", { replies: [{ player: "Sam S. #7", event: "Saturday", status: "out", reason: "Injured" }] }, "could be Sam S. (U8 White) or Sam S. (U10 Red");
    const first = await asks(h, "set_availability", { team: "U8 White", replies: [{ player: "Sam S. #7", event: "Saturday", status: "out", reason: "Injured" }, { player: "Levi", event: "Saturday", status: "out", reason: "Away" }] }, "Not saved yet.");
    await saves(h, "set_availability", { replies: back(first.text) }, ["u8:f1.p1", "u8:f1.p3"]);
    h = await setup({ email: "cp@example.com", docs: docs() });
    const two = await asks(h, "set_availability", { team: "U8 White", replies: [{ player: "Sam S. #7 and Sam S. #4", event: "Saturday and Sunday", status: "out", reason: "Away" }] }, "Not saved yet.");
    await saves(h, "set_availability", { replies: back(two.text) }, ["u8:c1@2026-12-13.p1", "u8:c1@2026-12-13.p5", "u8:f1.p1", "u8:f1.p5"]);
  });

  it("H5: the question for a name two teams read as two players names each so it reads back as that one, and either way out saves", async () => {
    const setupIt = (number8 = 8) => {
      memberships.set("cm@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }, { teamSlug: "u10", teamName: "U10 Red", role: "coach" }]);
      const u8 = U8();
      u8.players[0].parentEmails = ["cm@example.com"];
      const u10 = U10c();
      u10.players[1] = { id: "q3", name: "Sam S.", ...(number8 ? { number: number8 } : {}), parentEmails: [] };
      if (!number8) u8.players[0] = { ...u8.players[0], number: undefined };
      return setup({ email: "cm@example.com", docs: { u8, u10 } });
    };
    let h = await setupIt();
    const r = await asks(h, "set_availability", { replies: [{ player: "Sam", event: "game:g1", status: "out", reason: "Away" }] }, "Nothing was saved. \"Sam\" could be player \"Sam S. #8\" on U10 Red, whose game that ref is, or player \"Sam S. #7\" on U8 White.");
    expect(r.text).toContain("or with team \"U10 Red\" for the one on U10 Red");
    await saves(h, "set_availability", { replies: [{ player: "Sam S. #8", event: "game:g1", status: "out", reason: "Away" }] }, ["u10:g1.q3"]);
    // With no numbers to tell them apart, each is named by its ref; and the team settles it too.
    h = await setupIt(0);
    const q = await asks(h, "set_availability", { replies: [{ player: "Sam S.", event: "game:g1", status: "out", reason: "Away" }] }, "player \"Sam S. (player:q3)\" on U10 Red");
    expect(q.text).toContain("player \"Sam S. (player:p1)\" on U8 White");
    await saves(h, "set_availability", { replies: [{ player: "Sam S. (player:q3)", event: "game:g1", status: "out", reason: "Away" }] }, ["u10:g1.q3"]);
    h = await setupIt(0);
    await saves(h, "set_availability", { replies: [{ player: "Sam S.", event: "game:g1", status: "out", reason: "Away" }], team: "U10 Red" }, ["u10:g1.q3"]);
  });

  it("H6: a player that is no name (\"and\", \"⚽\") is asked about, never read as anyone", async () => {
    for (const player of ["and", "&", "⚽", "?"]) {
      const r = await asks(await coachParent(), "set_availability", { replies: [{ player, event: "game:g1", status: "out", reason: "Away" }] });
      expect(r.text, player).toMatch(/^(Who for\?|There's no player called)/);
    }
    family();
    await asks(await setup({ docs: { u8: U8(), u10: U10() } }), "set_availability", { replies: [{ player: "⚽", event: "game:f1", status: "out", reason: "Away" }] }, "There's no player called");
  });

  it("H7: a duty assigned by a coach who is also a parent on another team is read on the team they coach", async () => {
    const h = await coachParent();
    await twoStep(h, "set_duty", { action: "assign", duty: "fruit", player: "Sam", event: "Saturday" }, "game:g1", ["u10:g1.fruit=q3"]);
    await saves(await coachParent(), "set_duty", { action: "assign", duty: "fruit", player: "Sam K.", event: "game:g1" }, ["u10:g1.fruit=q3"]);
    // A family's take, with the coached team's ref and a name both teams read as their own: which one?
    await asks(await coachParent(), "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:g1" }, "\"Sam\" could be player \"Sam K.\" on U10 Red");
  });

  it("H9: a duty assigned or cleared with the ref of a team where the login is only a parent answers that only a coach can, and never says the player is on a team they aren't", async () => {
    for (const [action, player] of [["assign", "Sam"], ["assign", "Levi"], ["clear", "Levi"], ["assign", "Sam S."]]) {
      const r = await asks(await coachParent(), "set_duty", { action, duty: "fruit", player, event: "game:f1" }, `Only a coach can ${action} a duty.`);
      expect(r.text).not.toContain("is on U10 Red");
    }
    // A coach of U8 White whose own child Ava plays for U10 Red: Ava's duty is U10 Red's, where only a coach clears it.
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }]);
    const u10 = U10();
    u10.players[0].parentEmails = ["cp@example.com"];
    for (const event of ["Saturday", "game:g1"]) {
      await asks(await setup({ email: "cp@example.com", docs: { u8: U8(), u10: JSON.parse(JSON.stringify(u10)) } }), "set_duty", { action: "clear", duty: "fruit", player: "Ava", event }, "Only a coach can clear a duty.");
    }
  });

  it("H10: a coach of two teams assigning a duty by a name one team has exactly and the other only loosely reads the exact one", async () => {
    memberships.set("coach@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "coach" }]);
    const u10 = U10();
    u10.players = [...u10.players, { id: "q5", name: "Sam", surname: "Smith", number: 6, parentEmails: [] }];
    await twoStep(await setup({ email: "coach@example.com", docs: { u8: U8(), u10 } }), "set_duty", { action: "assign", duty: "fruit", player: "Sam S.", event: "Saturday" }, "game:f1", ["u8:f1.fruit=p1"]);
  });

  it("H11: a name written in a script the finder can't fold is read as written", async () => {
    memberships.set("li@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p4", playerName: "李明" }]);
    const doc = U8();
    doc.players = [...doc.players, { id: "p4", name: "李明", number: 11, parentEmails: ["li@example.com"] }];
    const h = await setup({ email: "li@example.com", docs: { u8: doc } });
    await saves(h, "set_availability", { replies: [{ player: "李明", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p4"]);
    await asks(h, "set_availability", { replies: [{ player: "⚽", event: "game:f1", status: "out", reason: "Away" }] }, "There's no player called");
  });

  it("H12: a clear that names a player takes the duty off that player only, and a ref of another team for them is asked about", async () => {
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }]);
    const docs = (withAva) => {
      const u8 = U8();
      u8.fixtures = u8.fixtures.map((f) => (f.id === "f1" ? { ...f, fruit: "p2" } : f));
      if (withAva) u8.players = [...u8.players, { id: "p7", name: "Ava S.", number: 14, parentEmails: [] }];
      const u10 = U10();
      u10.players[0].parentEmails = ["cp@example.com"];
      u10.fixtures = u10.fixtures.map((f) => ({ ...f, fruit: "q2" }));
      return { u8, u10 };
    };
    const held = ["u10:g1.fruit=q2", "u8:f1.fruit=p2"];
    let h = await setup({ email: "cp@example.com", docs: docs(false) });
    expect(await h.written()).toEqual(held);
    await asks(h, "set_duty", { action: "clear", duty: "fruit", player: "Ava", event: "game:f1" }, "Ava is on U10 Red");
    h = await setup({ email: "cp@example.com", docs: docs(true) });
    await asks(h, "set_duty", { action: "clear", duty: "fruit", player: "Ava", event: "game:f1" }, "could be player \"Ava S.\" on U8 White");
    await asks(h, "set_duty", { action: "clear", duty: "fruit", player: "Ava S.", event: "game:f1" }, "is Mia T.'s family's, not Ava S.'s. To empty it anyway, clear it with no player named.");
    await saves(h, "set_duty", { action: "clear", duty: "fruit", player: "Mia", event: "game:f1" }, ["u10:g1.fruit=q2"]);
  });

  it("H13: an assign by a coach of two teams with one team's ref, for a name the other team has exactly, asks which player", async () => {
    memberships.set("coach@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "coach" }]);
    const u10 = U10();
    u10.players = [...u10.players, { id: "q5", name: "Sam", surname: "Smith", number: 6, parentEmails: [] }];
    const h = await setup({ email: "coach@example.com", docs: { u8: U8(), u10 } });
    await asks(h, "set_duty", { action: "assign", duty: "fruit", player: "Sam S.", event: "game:g1" }, "could be player");
    await asks(h, "set_availability", { replies: [{ player: "Sam S.", event: "game:g1", status: "out", reason: "Away" }] }, "could be player");
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Sam S.", event: "game:f1" }, ["u8:f1.fruit=p1"]);
  });

  it("H14: a name in another script is found by its first word, and with a number only when it's theirs", async () => {
    memberships.set("li@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p4", playerName: "Анна К." }]);
    const doc = U8();
    doc.players = [...doc.players, { id: "p4", name: "Анна К.", number: 11, parentEmails: ["li@example.com"] }];
    const h = await setup({ email: "li@example.com", docs: { u8: doc } });
    await asks(h, "set_availability", { replies: [{ player: "Анна #7", event: "game:f1", status: "out", reason: "Away" }] }, "Nobody called \"Анна\" wears 7.");
    await asks(h, "set_availability", { replies: [{ player: "Сэм #7", event: "game:f1", status: "out", reason: "Away" }] }, "Nobody called \"Сэм\" wears 7.");
    await saves(h, "set_availability", { replies: [{ player: "Анна", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p4"]);
  });

  it("H15: a clear naming the holder works when they're no longer playing, and a brother's name clears his sister's fruit but not her goal", async () => {
    const doc = U8();
    doc.players = [...doc.players,
      { id: "p6", name: "Zoe G.", number: 20, guest: true, fromISO: "2026-11-01", untilISO: "2026-12-01", parentEmails: [] },
      { id: "p7", name: "Ella S.", number: 21, parentEmails: ["MUM@example.com"] }];
    doc.fixtures = doc.fixtures.map((f) => (f.id === "f1" ? { ...f, fruit: "p6" } : f.id === "fc" ? { ...f, fruit: "p7", gk: "p7" } : f));
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    expect(await h.written()).toEqual(["u8:f1.fruit=p6", "u8:fc.fruit=p7", "u8:fc.gk=p7"]);
    await saves(h, "set_duty", { action: "clear", duty: "fruit", player: "Zoe", event: "game:f1" }, ["u8:fc.fruit=p7", "u8:fc.gk=p7"]);
    await asks(h, "set_duty", { action: "clear", duty: "gk", player: "Sam", event: "game:fc" }, "In goal for Wed 16 Dec vs Redlands 6pm is Ella S.'s, not Sam S.'s. To empty it anyway, clear it with no player named.");
    await saves(h, "set_duty", { action: "clear", duty: "fruit", player: "Sam", event: "game:fc" }, ["u8:fc.gk=p7"]);
    await asks(h, "set_duty", { action: "clear", duty: "fruit", player: "Levi", event: "game:f1" }, "Nobody has fruit for Sat 12 Dec vs Rovers 8:30am yet.");
    await asks(h, "set_duty", { action: "clear", duty: "gk", player: "Levi", event: "game:f1" }, "Nobody is in goal for Sat 12 Dec vs Rovers 8:30am yet.");
    await asks(h, "set_duty", { action: "clear", duty: "gk", player: "Zed", event: "game:fc" }, "In goal for Wed 16 Dec vs Redlands 6pm is Ella S.'s. There's no player called \"Zed\" on the team. To empty it anyway");
  });

  it("H16: a refusal to clear tells two players shown alike apart", async () => {
    const doc = U8();
    doc.players = [...doc.players, { id: "p6", name: "Sam S.", number: 8, parentEmails: [] }];
    doc.fixtures = doc.fixtures.map((f) => (f.id === "f1" ? { ...f, fruit: "p6" } : f));
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    await asks(h, "set_duty", { action: "clear", duty: "fruit", player: "Sam S. #7", event: "game:f1" }, "is Sam S. #8's family's, not Sam S. #7's.");
    await saves(h, "set_duty", { action: "clear", duty: "fruit", player: "Sam S. #8", event: "game:f1" }, []);
  });

  it("H17: names alike only once their accents are off are asked about when typed plain, and are the one written so when typed with them", async () => {
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "José S." }]);
    const doc = U8();
    doc.players = [{ ...doc.players[0], name: "José S.", parentEmails: ["cp@example.com"] }, ...doc.players.slice(1), { id: "p6", name: "Jose S.", number: 8, parentEmails: [] }];
    const h = await setup({ email: "cp@example.com", docs: { u8: doc } });
    // Typed plain, "Jose S." may be the family's own José: asked, with
    // names that each come back as one player.
    const q = await asks(h, "set_duty", { action: "assign", duty: "fruit", player: "Jose S.", event: "game:f1" }, "José S. #7");
    expect(q.text).toContain("Jose S. #8");
    await asks(h, "set_duty", { action: "assign", duty: "fruit", player: "Jose", event: "game:f1" });
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Jose S. #8", event: "game:f1" }, ["u8:f1.fruit=p6"]);
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "José S. #7", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "José", event: "game:fc" }, ["u8:f1.fruit=p1", "u8:fc.fruit=p1"]);
    // A coach with no child among them: asked too, never a guess.
    const coach = await setup({ email: "coach@example.com", docs: { u8: doc } });
    await asks(coach, "set_duty", { action: "assign", duty: "fruit", player: "Jose S.", event: "game:f2" }, "Jose S. #8");
    await saves(coach, "set_duty", { action: "assign", duty: "fruit", player: "José S.", event: "game:f2" }, ["u8:f2.fruit=p1"]);
    // Zoë, the family's own, and another family's Zoe B.: "Zoe" is asked
    // about; the done line prints a name that, accents off, is still Zoë's.
    const zoe = U8();
    zoe.players = [{ ...zoe.players[0], name: "Zoë", surname: "Kim", parentEmails: ["cp@example.com"] }, ...zoe.players.slice(1), { id: "p6", name: "Zoe", surname: "Brown", number: 8, parentEmails: [] }];
    const z = await setup({ email: "cp@example.com", docs: { u8: zoe } });
    await asks(z, "set_availability", { replies: [{ player: "Zoe", event: "game:f1", status: "out", reason: "Away" }] }, "Which one?");
    const done = await saves(z, "set_availability", { replies: [{ player: "Zoë Kim", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p1"]);
    expect(done.text).not.toMatch(/(^|\n)Zoë: /);
  });

  it("H18: a first name with a surname in another alphabet is only the start of that name: the family's own Sam, or a question, never another family's Sam 王 unsaid", async () => {
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }]);
    const doc = U8();
    doc.players = [{ ...doc.players[0], parentEmails: ["cp@example.com"] }, ...doc.players.slice(1), { id: "p6", name: "Sam 王.", number: 8, parentEmails: [] }];
    const h = await setup({ email: "cp@example.com", docs: { u8: doc } });
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    const coach = await setup({ email: "coach@example.com", docs: { u8: doc } });
    await asks(coach, "set_duty", { action: "assign", duty: "fruit", player: "Sam", event: "game:f1" }, "\"Sam\" could be Sam S. or Sam 王.");
    await asks(coach, "set_availability", { replies: [{ player: "Sam", event: "game:f1", status: "out", reason: "Away" }] }, "Which one?");
    await saves(coach, "set_duty", { action: "assign", duty: "fruit", player: "Sam 王.", event: "game:f1" }, ["u8:f1.fruit=p6"]);
    // A player entered as just "Sam", beside Sam 王: each name as printed
    // is that one player.
    const two = U8();
    two.players = [{ ...two.players[0], name: "Sam 王" }, ...two.players.slice(1), { id: "p6", name: "Sam", number: 8, parentEmails: [] }];
    const c2 = await setup({ email: "coach@example.com", docs: { u8: two } });
    await saves(c2, "set_duty", { action: "assign", duty: "fruit", player: "Sam", event: "game:f1" }, ["u8:f1.fruit=p6"]);
    await saves(c2, "set_duty", { action: "assign", duty: "fruit", player: "Sam 王", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    // The family's own Sam 王 beside another family's Sam 李, both written
    // "Sam" first: their own, as for any two Sams.
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam 王" }]);
    const three = U8();
    three.players = [{ ...three.players[0], name: "Sam 王", parentEmails: ["cp@example.com"] }, ...three.players.slice(1), { id: "p6", name: "Sam 李", number: 8, parentEmails: [] }];
    const c3 = await setup({ email: "cp@example.com", docs: { u8: three } });
    await saves(c3, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    await saves(c3, "set_duty", { action: "assign", duty: "fruit", player: "Sam 李", event: "game:f1" }, ["u8:f1.fruit=p6"]);
  });

  it("H19: letters with no accent to take off are their plain letter: Duc finds Đức, Lukasz Łukasz, Soren Søren", async () => {
    const doc = U8();
    doc.players = [...doc.players,
      { id: "p6", name: "Đức N.", number: 20, parentEmails: [] },
      { id: "p7", name: "Łukasz W.", number: 21, parentEmails: [] },
      { id: "p8", name: "Søren B.", number: 22, parentEmails: [] }];
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Duc", event: "game:f1" }, ["u8:f1.fruit=p6"]);
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Lukasz", event: "game:fc" }, ["u8:f1.fruit=p6", "u8:fc.fruit=p7"]);
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Soren B.", event: "game:f2" }, ["u8:f1.fruit=p6", "u8:f2.fruit=p8", "u8:fc.fruit=p7"]);
  });

  it("H20: a line copied with another team's ref says whose game it is, as the ref alone does", async () => {
    family();
    const line = "Round 3 vs Bulls, Sat 12 Dec 10am (ref game:g1)";
    for (const [tool, args] of [
      ["set_availability", { replies: [{ player: "Sam", event: line, status: "out", reason: "Away" }] }],
      ["set_availability", { team: "U8 White", replies: [{ player: "Sam", event: line, status: "out", reason: "Away" }] }],
      ["set_duty", { action: "take", duty: "fruit", player: "Sam", event: line }]
    ]) {
      const r = await asks(await setup({ docs: { u8: U8(), u10: U10() } }), tool, args, "That ref is U10 Red's game (Round 3 vs Bulls, Sat 12 Dec 10am); Sam is on U8 White");
      expect(r.text).not.toContain("no game with that ref");
    }
    await twoStep(await setup({ docs: { u8: U8(), u10: U10() } }), "set_availability", { replies: [{ player: "Ava", event: line, status: "out", reason: "Away" }] }, "game:g1", ["u10:g1.q2"]);
  });

  it("H21: across teams, a name typed plain that fits the family's own child and another family's only once folded is asked about, never another family's child unsaid", async () => {
    // A coach of U8 White with another family's Zoe K., and parent of Zoë S. on U10 Red.
    const zoes = () => {
      memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Zoë S." }]);
      const u8 = U8();
      u8.players = [...u8.players, { id: "p6", name: "Zoe K.", number: 20, parentEmails: [] }];
      const u10 = U10();
      u10.players[0] = { ...u10.players[0], name: "Zoë S.", parentEmails: ["cp@example.com"] };
      return setup({ email: "cp@example.com", docs: { u8, u10 } });
    };
    await asks(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "Saturday", status: "out", reason: "Sick" }] }, "\"Zoe\" could be");
    await asks(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "next game", status: "out", reason: "Sick" }] }, "\"Zoe\" could be");
    await asks(await zoes(), "set_duty", { action: "take", duty: "fruit", player: "Zoe", event: "Saturday" }, "\"Zoe\" could be");
    await asks(await zoes(), "set_duty", { action: "take", duty: "fruit", player: "Zoe" }, "\"Zoe\" could be");
    // Typed as either team has it, it is that child; with a game's ref, the
    // Zoe of that game's team.
    await twoStep(await zoes(), "set_availability", { replies: [{ player: "Zoë", event: "Saturday", status: "out", reason: "Sick" }] }, "game:g1", ["u10:g1.q2"]);
    await saves(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "game:g1", status: "out", reason: "Sick" }] }, ["u10:g1.q2"]);
    await saves(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.p6"]);
    // A coach of both teams, Zoë K. on one and Zoe B. on the other: a ref
    // still says which.
    memberships.set("coach@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "coach" }]);
    const u8 = U8(), u10 = U10();
    u8.players = [...u8.players, { id: "p6", name: "Zoë K.", number: 20, parentEmails: [] }];
    u10.players = [...u10.players, { id: "q6", name: "Zoe B.", number: 21, parentEmails: [] }];
    const coach = await setup({ email: "coach@example.com", docs: { u8, u10 } });
    await saves(coach, "set_availability", { replies: [{ player: "Zoe", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.p6"]);
    await asks(coach, "set_availability", { replies: [{ player: "Zoe", event: "Saturday", status: "out", reason: "Sick" }] }, "\"Zoe\" could be");
  });

  it("H22: a hand_back names whose duty it is, and family words clear nothing on a team where the duty isn't the family's", async () => {
    // A coach of U8 White whose own Ava K. plays for U10 Red.
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." }]);
    const docs = () => {
      const u8 = U8();
      u8.fixtures = u8.fixtures.map((f) => (f.id === "f1" ? { ...f, fruit: "p2", gk: "p3" } : f));
      const u10 = U10();
      u10.players = [{ ...u10.players[0], parentEmails: ["cp@example.com"] }, { id: "q3", name: "Noah P.", number: 6, parentEmails: [] }];
      u10.fixtures = u10.fixtures.map((f) => ({ ...f, fruit: "q2" }));
      return { u8, u10 };
    };
    const h = await setup({ email: "cp@example.com", docs: docs() });
    for (const player of ["my kids", "us", "we", "my family", "me"]) {
      await asks(h, "set_duty", { action: "clear", duty: "fruit", player, event: "game:f1" }, "Fruit for Sat 12 Dec vs Rovers 8:30am is Mia T.'s family's, not yours. To empty it anyway, clear it with no player named.");
    }
    await asks(h, "set_duty", { action: "clear", duty: "gk", player: "my kids", event: "game:f1" }, "In goal for Sat 12 Dec vs Rovers 8:30am is Levi H.'s, not yours.");
    // Handing back the family's own names the child whose it is.
    await asks(h, "set_duty", { action: "hand_back", duty: "fruit", player: "Noah", event: "game:g1" }, "is Ava K.'s family's. You can only answer for your own child on that team: Ava K.");
    await asks(h, "set_duty", { action: "hand_back", duty: "fruit", player: "Zed", event: "game:g1" }, "There's no player called \"Zed\"");
    await saves(h, "set_duty", { action: "hand_back", duty: "fruit", player: "Ava", event: "game:g1" }, ["u8:f1.fruit=p2", "u8:f1.gk=p3"]);
    // A family's goal is the keeper's own: a sister can't hand it back.
    memberships.set("mum@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p4", playerName: "Ella S." }]);
    const u8 = U8();
    u8.players = [...u8.players, { id: "p4", name: "Ella S.", number: 4, parentEmails: ["mum@example.com"] }];
    u8.fixtures = u8.fixtures.map((f) => (f.id === "f2" ? { ...f, gk: "p1", fruit: "p1" } : f));
    const mum = await setup({ docs: { u8 } });
    await asks(mum, "set_duty", { action: "hand_back", duty: "gk", player: "Ella", event: "game:f2" }, "In goal for Sat 19 Dec vs Lions (McKay) 8:30am is Sam S.'s, not Ella S.'s.");
    await saves(mum, "set_duty", { action: "hand_back", duty: "fruit", player: "Ella", event: "game:f2" }, ["u8:f2.gk=p1"]);
  });

  it("H23: names in every alphabet are matched with their accents and stops off, and \"and\" inside a name joins nothing", async () => {
    const doc = U8();
    doc.players = [...doc.players,
      { id: "p4", name: "Анна К.", number: 11, parentEmails: [] },
      { id: "p5", name: "Ελένη Π.", number: 12, parentEmails: [] },
      { id: "p6", name: "Алёна К.", number: 13, parentEmails: [] },
      { id: "p7", name: "Анна-Мария В.", number: 14, parentEmails: [] },
      { id: "p8", name: "Anděla K.", number: 15, parentEmails: [] },
      { id: "p9", name: "Ela S.", number: 16, parentEmails: [] },
      { id: "pa", name: "Yuki Andō", number: 17, parentEmails: [] },
      { id: "pb", name: "Ō Chen", number: 18, parentEmails: [] }];
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    const one = (player, id) => saves(h, "set_duty", { action: "assign", duty: "fruit", player, event: "game:f1" }, [`u8:f1.fruit=${id}`]);
    await one("Анна К", "p4");
    await one("Ελενη", "p5");
    await one("Алена", "p6");
    await one("Анна Мария", "p7");
    await one("Anděla", "p8");
    await one("Anděla K.", "p8");
    await one("Yuki Andō", "pa");
    await saves(h, "set_availability", { replies: [{ player: "Anděla and Ela", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.fruit=pa", "u8:f1.p8", "u8:f1.p9"]);
  });

  it("H24: a question tells apart names alike once their stops and accents are off", async () => {
    const doc = U8();
    doc.players = [...doc.players, { id: "p6", name: "Sam S", number: 8, parentEmails: [] }];
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    const q = await asks(h, "set_duty", { action: "assign", duty: "fruit", player: "Sam", event: "game:f1" }, "Sam S. #7");
    expect(q.text).toContain("Sam S #8");
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Sam S #8", event: "game:f1" }, ["u8:f1.fruit=p6"]);
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Sam S. #7", event: "game:f1" }, ["u8:f1.fruit=p1"]);
  });

  it("H25: a family hands a duty back by the name it took it with, and its own child written as typed is theirs", async () => {
    // A parent of Sam S., beside another family's player entered as just "Sam".
    const doc = U8();
    doc.players = [...doc.players, { id: "p6", name: "Sam", number: 8, parentEmails: [] }];
    const h = await setup({ docs: { u8: doc } });
    await saves(h, "set_duty", { action: "take", duty: "fruit", player: "Sam", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    await saves(h, "set_duty", { action: "hand_back", duty: "fruit", player: "Sam", event: "game:f1" }, []);
    // Zoe S., theirs, beside another family's Zoë K.
    const zoe = U8();
    zoe.players = [{ ...zoe.players[0], name: "Zoe S." }, ...zoe.players.slice(1), { id: "p6", name: "Zoë K.", number: 8, parentEmails: [] }];
    const z = await setup({ docs: { u8: zoe } });
    await saves(z, "set_duty", { action: "take", duty: "fruit", player: "Zoe", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    await twoStep(z, "set_duty", { action: "hand_back", duty: "fruit", player: "Zoe", event: "Saturday" }, "game:f1", []);
    // A coach who is that parent: "Zoe" is their own Zoe S. too.
    memberships.set("mum@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Zoe S." }]);
    const cz = await setup({ docs: { u8: zoe } });
    await saves(cz, "set_availability", { replies: [{ player: "Zoe", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p1"]);
    // A parent's name for two other families' children alike once folded
    // is refused as someone else's child, not as nobody.
    memberships.set("dad@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p2", playerName: "Mia T." }]);
    const jose = U8();
    jose.players = [...jose.players, { id: "p6", name: "José", number: 8, parentEmails: [] }, { id: "p7", name: "Jose", number: 9, parentEmails: [] }];
    const dad = await setup({ email: "dad@example.com", docs: { u8: jose } });
    await asks(dad, "set_duty", { action: "take", duty: "fruit", player: "Jose", event: "game:f1" }, "You can only answer for your own child on that team");
  });

  it("H26: a coach who is also a parent reads a name one way in every tool: their clear of \"Sam\" is the other family's Sam, and their replies print their own Sam S. so", async () => {
    memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }]);
    const doc = U8();
    doc.players = [{ ...doc.players[0], parentEmails: ["cp@example.com"] }, ...doc.players.slice(1), { id: "p6", name: "Sam", number: 8, parentEmails: ["kay@example.com"] }];
    doc.fixtures = doc.fixtures.map((f) => (f.id === "f1" ? { ...f, fruit: "p1", gk: "p1" } : f));
    const h = await setup({ email: "cp@example.com", docs: { u8: doc } });
    const held = ["u8:f1.fruit=p1", "u8:f1.gk=p1"];
    expect(await h.written()).toEqual(held);
    await asks(h, "set_duty", { action: "clear", duty: "fruit", player: "Sam", event: "game:f1" }, "is Sam S.'s family's, not Sam's.");
    await asks(h, "set_duty", { action: "clear", duty: "gk", player: "Sam", event: "game:f1" }, "is Sam S.'s, not Sam's.");
    await saves(h, "set_duty", { action: "clear", duty: "gk", player: "Sam S.", event: "game:f1" }, ["u8:f1.fruit=p1"]);
    const ev = await h.call("get_event", { event: "game:f1" });
    expect(ev.text).toContain("Sam S.: no reply yet");
    // Out for a game they're on fruit for: the duty passes to the end of the
    // rotation (Sam, #8, with no turn ahead), and the reply says so.
    const out = await saves(h, "set_availability", { replies: [{ player: "Sam S.", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.fruit=p6", "u8:f1.p1"]);
    expect(out.text).toContain("Fruit duty went to Sam's family");
    // Their own Zoe S. beside another family's Zoë K.: "Zoë" is asked about.
    const zoe = U8();
    zoe.players = [{ ...zoe.players[0], name: "Zoe S.", parentEmails: ["cp@example.com"] }, ...zoe.players.slice(1), { id: "p6", name: "Zoë K.", number: 8, parentEmails: [] }];
    zoe.fixtures = zoe.fixtures.map((f) => (f.id === "f1" ? { ...f, fruit: "p1" } : f));
    await asks(await setup({ email: "cp@example.com", docs: { u8: zoe } }), "set_duty", { action: "clear", duty: "fruit", player: "Zoë", event: "game:f1" }, "Which one?");
  });

  it("H27: one child on two teams, written with an accent on one and without on the other, is asked about, and each game's ref saves that team's", async () => {
    const zoes = () => {
      family();
      const u8 = U8(), u10 = U10();
      u8.players[0] = { ...u8.players[0], name: "Zoë S." };
      u10.players[0] = { ...u10.players[0], name: "Zoe S." };
      return setup({ docs: { u8, u10 } });
    };
    await asks(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "Saturday", status: "out", reason: "Sick" }] }, "\"Zoe\" could be");
    await saves(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.p1"]);
    await saves(await zoes(), "set_availability", { replies: [{ player: "Zoe", event: "game:g1", status: "out", reason: "Sick" }] }, ["u10:g1.q2"]);
    await saves(await zoes(), "set_duty", { action: "take", duty: "fruit", player: "Zoe", event: "game:f1" }, ["u8:f1.fruit=p1"]);
  });

  it("H28: an okina is an apostrophe, two children of one family are asked about, and vowel signs tell names apart", async () => {
    const doc = U8();
    doc.players = [...doc.players,
      { id: "p4", name: "ʻOfa T.", number: 11, parentEmails: [] },
      { id: "p5", name: "Siʻosaia F.", number: 12, parentEmails: [] }];
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Ofa", event: "game:f1" }, ["u8:f1.fruit=p4"]);
    await saves(h, "set_duty", { action: "assign", duty: "fruit", player: "Si'osaia", event: "game:f1" }, ["u8:f1.fruit=p5"]);
    // Two of the family's own children the name fits alike: which one.
    const two = U8();
    two.players = [{ ...two.players[0], name: "María José R." }, ...two.players.slice(1), { id: "p4", name: "María Fernanda R.", number: 4, parentEmails: ["mum@example.com"] }];
    memberships.set("mum@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "María José R." }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p4", playerName: "María Fernanda R." }]);
    const mum = await setup({ docs: { u8: two } });
    const r = await asks(mum, "set_availability", { replies: [{ player: "María", event: "game:f1", status: "out", reason: "Away" }] });
    expect(r.text).not.toContain("You can only answer");
    // मीना and मनु are two names.
    const hi = U8();
    hi.players = [{ ...hi.players[0], name: "मीना" }, ...hi.players.slice(1), { id: "p6", name: "मनु", number: 8, parentEmails: [] }];
    const p = await setup({ docs: { u8: hi } });
    await asks(p, "set_availability", { replies: [{ player: "मनु", event: "game:f1", status: "out", reason: "Away" }] }, "You can only answer for your own child");
    await saves(p, "set_availability", { replies: [{ player: "मीना", event: "game:f1", status: "out", reason: "Away" }] }, ["u8:f1.p1"]);
  });

  it("H29: Arabic and Hebrew names are found without their optional marks, and a parent's own child found only by surname, beside another child of that name, is not picked unsaid", async () => {
    const doc = U8();
    doc.players = [...doc.players,
      { id: "p4", name: "أحمد", number: 11, parentEmails: [] },
      { id: "p5", name: "آدم", number: 12, parentEmails: [] },
      { id: "p6", name: "שָׂרָה", number: 13, parentEmails: [] },
      { id: "p7", name: "が子", number: 14, parentEmails: [] },
      { id: "p8", name: "か子", number: 15, parentEmails: [] }];
    const h = await setup({ email: "coach@example.com", docs: { u8: doc } });
    const one = (player, id) => saves(h, "set_duty", { action: "assign", duty: "fruit", player, event: "game:f1" }, [`u8:f1.fruit=${id}`]);
    await one("احمد", "p4");
    await one("ادم", "p5");
    await one("שרה", "p6");
    await one("が子", "p7");
    await one("か子", "p8");
    // Ava J., surname Jackson, beside another family's Jackson P.
    const jj = U8();
    jj.players = [{ ...jj.players[0], name: "Ava J.", surname: "Jackson" }, ...jj.players.slice(1), { id: "p6", name: "Jackson P.", number: 8, parentEmails: [] }];
    const mum = await setup({ docs: { u8: jj } });
    await asks(mum, "set_availability", { replies: [{ player: "Jackson", event: "game:f1", status: "out", reason: "Sick" }] }, "You can only answer for your own child on that team: Ava J. \"Jackson\" is closer to another player's name");
    await asks(mum, "set_availability", { replies: [{ player: "Ava and Jackson", event: "game:f1", status: "out", reason: "Sick" }] }, "You can only answer");
    await saves(mum, "set_availability", { replies: [{ player: "Ava", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.p1"]);
    // Their own child by surname, with no one else of that name, still is.
    const lone = U8();
    lone.players = [{ ...lone.players[0], name: "Ava J.", surname: "Jackson" }, ...lone.players.slice(1)];
    await saves(await setup({ docs: { u8: lone } }), "set_availability", { replies: [{ player: "Jackson", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.p1"]);
  });

  it("H30: a name typed with its marks that fits one child only once they're off, and another written just so, is asked about", async () => {
    for (const [own, bare, typed] of [["أحمد K.", "احمد", "أحمد"], ["José K.", "Jose", "José"], ["שָׂרָה K.", "שרה", "שָׂרָה"]]) {
      memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: own }]);
      const doc = U8();
      doc.players = [{ ...doc.players[0], name: own, parentEmails: ["cp@example.com"] }, ...doc.players.slice(1), { id: "p4", name: bare, number: 4, parentEmails: [] }];
      const coach = await setup({ email: "coach@example.com", docs: { u8: doc } });
      await asks(coach, "set_duty", { action: "assign", duty: "fruit", player: typed, event: "game:f1" }, "Which one?");
      await saves(coach, "set_duty", { action: "assign", duty: "fruit", player: own, event: "game:f1" }, ["u8:f1.fruit=p1"]);
      await saves(coach, "set_duty", { action: "assign", duty: "fruit", player: bare, event: "game:f1" }, ["u8:f1.fruit=p4"]);
      await asks(await setup({ email: "cp@example.com", docs: { u8: doc } }), "set_availability", { replies: [{ player: typed, event: "game:f1", status: "out", reason: "Sick" }] }, "Which one?");
    }
    // One child on two teams, written with the marks on one and without on
    // the other: the whole name as one team has it is that team's.
    family();
    const u8 = U8(), u10 = U10();
    u8.players[0] = { ...u8.players[0], name: "أحمد س." };
    u10.players[0] = { ...u10.players[0], name: "احمد س." };
    const both = () => setup({ docs: { u8, u10 } });
    await asks(await both(), "set_availability", { replies: [{ player: "احمد", event: "Saturday", status: "out", reason: "Sick" }] }, "could be");
    await twoStep(await both(), "set_availability", { replies: [{ player: "أحمد س.", event: "Saturday", status: "out", reason: "Sick" }] }, "game:f1", ["u8:f1.p1"]);
    await twoStep(await both(), "set_availability", { replies: [{ player: "احمد س.", event: "Saturday", status: "out", reason: "Sick" }] }, "game:g1", ["u10:g1.q2"]);
  });

  it("H31: a whole name typed plain, written so for another family's child on one team, never passes over the family's own child on the other team", async () => {
    for (const [other, mine] of [["Zoe S.", "Zoë S."], ["احمد", "أحمد"], ["احمد س.", "أحمد س."], ["שרה כ.", "שָׂרָה כ."]]) {
      memberships.set("cp@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "coach" }, { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: mine }]);
      const u8 = U8(), u10 = U10();
      u8.players = [...u8.players, { id: "p6", name: other, number: 20, parentEmails: [] }];
      u10.players[0] = { ...u10.players[0], name: mine, parentEmails: ["cp@example.com"] };
      const h = () => setup({ email: "cp@example.com", docs: { u8, u10 } });
      await asks(await h(), "set_availability", { replies: [{ player: other, event: "Saturday", status: "out", reason: "Sick" }] }, "could be");
      await asks(await h(), "set_duty", { action: "take", duty: "fruit", player: other, event: "Saturday" }, "could be");
      // Naming the team settles it.
      await twoStep(await h(), "set_availability", { team: "U8 White", replies: [{ player: other, event: "Saturday", status: "out", reason: "Sick" }] }, "game:f1", ["u8:f1.p6"]);
    }
    // One child on two teams, spelt as the other team has it, with this
    // team's ref: this team's.
    family();
    const u8 = U8(), u10 = U10();
    u8.players[0] = { ...u8.players[0], name: "Zoë S." };
    u10.players[0] = { ...u10.players[0], name: "Zoe S." };
    await saves(await setup({ docs: { u8, u10 } }), "set_availability", { replies: [{ player: "Zoe S.", event: "game:f1", status: "out", reason: "Sick" }] }, ["u8:f1.p1"]);
    await saves(await setup({ docs: { u8, u10 } }), "set_availability", { replies: [{ player: "Zoë S.", event: "game:g1", status: "out", reason: "Sick" }] }, ["u10:g1.q2"]);
  });

  it("H8: a copied line missing only its note's closing bracket is read back by the ref in it, and without one by the game it names", async () => {
    const split = () => { const d = U8(); d.fixtures = d.fixtures.map((f) => (f.id === "f3" ? { ...f, dateISO: "2026-12-20" } : f)); return { u8: d }; };
    const r = await asks(await setup({ docs: split() }), "set_availability", reply("Round 10, McKain vs Tigers, Sun 20 Dec 9:30am (one reply covers this and McKay vs Lions, Sat 19 Dec 8:30am (ref game:f3)"), "Not saved yet.");
    expect(r.text).toContain("call set_availability again with event \"game:f3\"");
    expect(r.text).not.toMatch(/Which day/);
    const n = await asks(await setup({ docs: split() }), "set_availability", reply("McKain vs Tigers (one reply covers this and McKay vs Lions, Sat 19 Dec 8:30am"), "Not saved yet.");
    expect(n.text).toContain("McKain vs Tigers");
    expect(n.text).not.toMatch(/Which day/);
    await asks(await setup({ email: "coach@example.com", docs: split() }), "set_duty", coachDuty({ player: "Mia", event: "Round 10, McKain vs Tigers, Sun 20 Dec 9:30am (one reply covers this and McKay vs Lions, Sat 19 Dec 8:30am (ref game:f3)" }), "(ref game:f3)");
  });
});

describe("what round 2's checks found", () => {
  it("P1: refs joined by a comma, semicolon, slash or plus name more than one event, and save nothing", async () => {
    family();
    const h = await setup({ docs: { u8: U8(), u10: U10() } });
    for (const event of ["game:f1,game:k1", "game:f1;game:k1", "session:c1@2026-12-13,game:f1", "game:f1/game:fc", "game:f1+game:fc", "(ref game:f1),(ref game:fc)"]) {
      await asks(h, "set_availability", reply(event), "That names more than one event");
    }
    await asks(h, "set_availability", { replies: [{ player: "my kids", event: "game:f1,game:g1", status: "out", reason: "Away" }] }, "That names more than one event");
    await asks(h, "set_availability", reply("game:f1", { date: "game:fc" }), "That names more than one event");
    const coach = await setup({ email: "coach@example.com" });
    for (const event of ["game:f2,game:f3", "game:f2;game:f3", "game:f2&game:f3"]) await asks(coach, "set_duty", coachDuty({ event }), "That names more than one event");
    // One ref with words after it is that ref read back; the ref alone saves.
    await twoStep(h, "set_availability", reply("game:f1, please"), "game:f1", ["u8:f1.p1"]);
  });

  it("P2: a session's ref without its date is read back with its dated ref, saying why the words may mean another day", async () => {
    memberships.set("dad@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p2", playerName: "Mia T." }]);
    const mia = (event, more = {}) => ({ replies: [{ player: "Mia", event, status: "out", reason: "Away", ...more }] });
    brisbane("2026-12-14T10:00");
    for (const args of [mia("session:s1", { date: "next Thursday" }), mia("session:s1 next Thursday")]) {
      const r = await asks(await setup({ email: "dad@example.com" }), "set_availability", args);
      expect(r.text).toBe(`Not saved yet. I read "${[args.replies[0].event, args.replies[0].date].filter(Boolean).join(" ")}" as Training, Thu 17 Dec 5:30pm (ref session:s1@2026-12-17). "Next Thursday" may mean Thu 17 Dec or Thu 24 Dec. If they meant Thu 24 Dec, that's Training, Thu 24 Dec 5:30pm (ref session:s1@2026-12-24). Ask the person which they mean, then call set_availability again with that one's ref as the event${args.replies[0].date ? " and no date" : ""}.`);
    }
    await twoStep(await setup({ email: "dad@example.com" }), "set_availability", mia("session:s1", { date: "Thursday week" }), "session:s1@2026-12-24", ["u8:s1@2026-12-24.p2"]);
    brisbane("2026-12-10T10:00");
    for (const [date, ref] of [["today", "session:s1@2026-12-10"], ["the 17th", "session:s1@2026-12-17"], ["in 7 days", "session:s1@2026-12-17"]]) {
      await twoStep(await setup({ email: "dad@example.com" }), "set_availability", mia("session:s1", { date }), ref, [`u8:${ref.slice(8)}.p2`]);
    }
    brisbane("2026-12-16T00:30");
    const late = await asks(await setup({ email: "dad@example.com" }), "set_availability", mia("session:s1", { date: "tomorrow" }));
    expect(late.text).toContain("as Training, Thu 17 Dec 5:30pm (ref session:s1@2026-12-17). Just after midnight, \"tomorrow\" may mean today, Wed 16 Dec, not Thu 17 Dec. Wed 16 Dec has no training.");
    brisbane("2026-12-17T00:20");
    await asks(await setup({ email: "dad@example.com" }), "set_availability", mia("session:s1", { date: "next Thursday" }), "(ref session:s1@2026-12-24)");
  });

  it("P3: days joined in one event are read back like any other, with why a day may mean another and what's on it", async () => {
    const h = await setup();
    const r = await asks(h, "set_availability", reply("next Saturday and Sunday"));
    expect(r.text).toBe("Not saved yet. I read \"next Saturday and Sunday\" as: Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13). \"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec. If they meant Sat 19 Dec and Sun 20 Dec, that's Round 10, Sat 19 Dec: McKay vs Lions 8:30am and McKain vs Tigers 9:30am (ref round:f2); Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20). Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref, each with status \"out\" and reason \"Away\": player \"Sam\" with event \"game:f1\"; player \"Sam\" with event \"session:c1@2026-12-13\". If not, ask which ones they mean.");
    expect(r.text).not.toContain("covers every one");
    await saves(h, "set_availability", { replies: [{ player: "Sam", event: "round:f2", status: "out", reason: "Away" }, { player: "Sam", event: "session:cw@2026-12-20", status: "out", reason: "Away" }] }, ["u8:cw@2026-12-20.p1", "u8:f2.p1", "u8:f3.p1"]);
    // "My kids": each child's events, with whose they are.
    family();
    await twoStepAll(await setup({ docs: { u8: U8(), u10: U10() } }), { replies: [{ player: "my kids", event: "Saturday and Sunday", status: "out", reason: "Away" }] },
      [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"], ["Ava", "game:g1"]], ["u10:g1.q2", "u8:c1@2026-12-13.p1", "u8:f1.p1"]);
    // Just after midnight, "tomorrow" may start today.
    brisbane("2026-12-12T00:20");
    const late = await asks(await setup(), "set_availability", reply("tomorrow and Monday"));
    expect(late.text).toContain("I read \"tomorrow and Monday\" as Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13). Just after midnight, \"tomorrow\" may mean today, Sat 12 Dec, not Sun 13 Dec. If they meant Sat 12 Dec and Mon 14 Dec, that's Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1).");
    // A duty: the same, worded as a read-back.
    brisbane("2026-12-10T10:00");
    const duty = await asks(await setup({ email: "coach@example.com" }), "set_duty", coachDuty({ event: "next Saturday and Sunday" }));
    expect(duty.text).toBe("Not saved yet. I read \"next Saturday and Sunday\" as 2 days, and a duty is for one game. Sat 12 Dec: Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Sun 13 Dec: Summer Cup, vs Ipswich, Sun 13 Dec 9am (ref game:k1); Summer Cup, vs Logan, Sun 13 Dec 10:30am (ref game:k2). \"Next Saturday\" may mean Sat 12 Dec or Sat 19 Dec. If they meant Sat 19 Dec and Sun 20 Dec, that's Round 10, McKay vs Lions, Sat 19 Dec 8:30am (ref game:f2); Round 10, McKain vs Tigers, Sat 19 Dec 9:30am (ref game:f3). Ask the person which game they mean, then call set_duty again with its ref as the event (once for each game, if they mean more than one).");
  });

  it("P4: a span or day of games names a carnival with no games yet, and an event titled as a match, by ref", async () => {
    const noGames = U8();
    noGames.fixtures = noGames.fixtures.filter((f) => !f.carnivalId);
    const h = await setup({ docs: { u8: noGames } });
    for (const args of [reply("this weekend's games"), reply("this weekend", { what: "game" }), reply(undefined, { what: "game", from: "Saturday", to: "Sunday" })]) {
      const r = await asks(h, "set_availability", args, "(ref game:f1)");
      expect(r.text).toContain("Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13) is a carnival with no games entered yet, so it's not in the list. If the person means it too, add a reply with its ref.");
    }
    const sunday = await asks(h, "set_availability", reply("Sunday's game"), "There's no game on Sun 13 Dec on the team's schedule.");
    expect(sunday.text).toContain("Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13)");
    brisbane("2026-12-14T10:00");
    for (const event of ["this weekend's matches", "all the matches this weekend"]) {
      const r = await asks(await setup(), "set_availability", reply(event), "(ref round:f2)");
      expect(r.text).toContain("Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20) is an event, not a game, so it's not in the list. If the person means it too, add a reply with its ref.");
    }
  });

  it("P5: the other reading of \"next Sunday\" lists what's on it of the kind said, not the kind found", async () => {
    let r = await asks(await setup(), "set_availability", reply("next Sunday", { reason: "Sick" }));
    expect(r.text).toContain("as Summer Cup, Sun 13 Dec 8am (ref session:c1@2026-12-13). \"Next Sunday\" may mean Sun 13 Dec or Sun 20 Dec. If they meant Sun 20 Dec, that's Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20).");
    expect(r.text).not.toContain("no carnival");
    // With what "game", an event titled as a match is still named.
    for (const args of [reply("next Sunday", { what: "game" }), reply("next Sunday's game")]) {
      r = await asks(await setup(), "set_availability", args);
      expect(r.text).toContain("If they meant Sun 20 Dec, that's Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20).");
    }
    // Nothing on: said once, as nothing.
    brisbane("2026-12-14T10:00");
    family();
    r = await asks(await setup({ docs: { u8: U8(), u10: U10() } }), "set_availability", { replies: [{ player: "my kids", event: "next Sunday", what: "everything", status: "out" }] });
    expect(r.text.match(/Sun 27 Dec has nothing on\./g)).toHaveLength(1);
  });

  it("P6: a round's two games on one day have a ref of their own: a duty by it asks which side; a reply by it covers both", async () => {
    const coach = await setup({ email: "coach@example.com" });
    const ev = await coach.call("get_event", { event: "Round 10" });
    expect(ev.text).toContain("(ref round:f2)");
    expect(ev.text).toContain("McKay duties: Fruit: nobody yet; In goal: nobody yet. (ref game:f2)");
    for (const event of ["round:f2", "Round 10, Sat 19 Dec: McKay vs Lions 8:30am and McKain vs Tigers 9:30am (ref round:f2)"]) {
      await asks(coach, "set_duty", coachDuty({ event }), "Sat 19 Dec has 2 games: McKay vs Lions at 8:30am (ref game:f2) and McKain vs Tigers at 9:30am (ref game:f3). Which one?");
    }
    // A side named with it is read back as that side's game, never saved.
    await twoStep(coach, "set_duty", coachDuty({ event: "round:f2", side: "McKain" }), "game:f3", ["u8:f3.fruit=p1"]);
    await saves(coach, "set_duty", coachDuty({ event: "game:f2" }), ["u8:f2.fruit=p1", "u8:f3.fruit=p1"]);
    const h = await setup();
    await twoStep(h, "set_availability", reply("Round 10"), "round:f2", ["u8:f2.p1", "u8:f3.p1"]);
  });

  it("P7: a span names a round with no date yet that it may cover, by ref", async () => {
    const u = (id, side, opponent) => game({ id, round: 11, side, dateISO: "", time: "", opponent, venue: "TBC" });
    const doc = plus(U8(), { fixtures: [u("u1", "McKay", "Oxley"), u("u2", "McKain", "Eagles"), game({ id: "f9", round: 12, side: "McKay", dateISO: "2027-01-09", time: "08:30", opponent: "Bulls", venue: "Perry Park" })] });
    const note = "Round 11, date to be confirmed: McKay vs Oxley and McKain vs Eagles (ref round:u1) has no date yet, so it's not in the list. If the person means it too, add a reply with its ref.";
    const r = await asks(await setup({ docs: { u8: doc } }), "set_availability", reply(undefined, { what: "game", from: "today", to: "31 Jan", reason: "Injured" }), "(ref game:f9)");
    expect(r.text).toContain(note);
    // Between two dated rounds it lists, though the span ends before the season does.
    const season = { ...doc, team: { ...doc.team, season: { startISO: "2026-09-01", endISO: "2027-03-31" } } };
    const mid = await asks(await setup({ docs: { u8: season } }), "set_availability", reply(undefined, { what: "game", from: "today", to: "10 Jan" }));
    expect(mid.text).toContain(note);
    // Not when the span holds no later round, nor for training.
    const short = await asks(await setup({ docs: { u8: season } }), "set_availability", reply(undefined, { what: "game", from: "today", to: "20 Dec" }));
    expect(short.text).not.toContain("has no date yet");
    await saves(await setup({ docs: { u8: doc } }), "set_availability", reply("round:u1"), ["u8:u1.p1", "u8:u2.p1"]);
  });

  it("P8: words beside a game's ref that don't fit its game are asked about, naming the game they fit; its own name is read back as its ref", async () => {
    const coach = await setup({ email: "coach@example.com" });
    for (const event of ["game:f2 McKain", "McKain game:f2", "game:f2 9:30", "game:f2 vs Tigers"]) {
      const r = await asks(coach, "set_duty", coachDuty({ event }), "don't fit its game");
      expect(r.text, event).toContain("(ref game:f3)");
    }
    for (const event of ["game:f2@2026-12-20", "game:f1 next week"]) await asks(coach, "set_duty", coachDuty({ event }));
    await twoStep(coach, "set_duty", coachDuty({ event: "Round 10, McKay vs Lions, Sat 19 Dec 8:30am (ref game:f2)" }), "game:f2", ["u8:f2.fruit=p1"]);
    const h = await setup();
    for (const event of ["game:f1 next week", "game:f1@2026-12-19", "game:f1 vs Tigers"]) await asks(h, "set_availability", reply(event));
    // A reply for one game of a pair is the round's one reply: the other side's name fits it.
    await twoStep(h, "set_availability", reply("game:f2 McKain"), "round:f2", ["u8:f2.p1", "u8:f3.p1"]);
    await twoStep(await setup(), "set_availability", reply("Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1)"), "game:f1", ["u8:f1.p1"]);
  });

  it("P9: a ref sent back with a name the read-back printed is for that ref's team, when the name is the family's on both", async () => {
    family();
    const both = () => ({ u8: U8(), u10: { ...U10(), players: [...U10().players, { id: "q9", name: "Sam S.", number: 4, parentEmails: ["mum@example.com"] }] } });
    memberships.set("mum@example.com", [
      { teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." },
      { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q2", playerName: "Ava K." },
      { teamSlug: "u10", teamName: "U10 Red", role: "parent", playerId: "q9", playerName: "Sam S." }
    ]);
    const first = await asks(await setup({ docs: both() }), "set_availability", { replies: [{ player: "my kids", event: "Saturday", status: "out", reason: "Away" }] }, "Not saved yet.");
    // Each Sam as "Sam": sent back with its line's ref, it is that team's Sam.
    expect(first.text).toContain("player \"Sam\" with event \"game:f1\"");
    expect(first.text).toContain("player \"Ava and Sam\" with event \"game:g1\"");
    expect(first.text).toContain("with event \"game:g1\"");
    const h = await setup({ docs: both() });
    await saves(h, "set_availability", { replies: [{ player: "Sam", event: "game:f1", status: "out", reason: "Away" }, { player: "Ava and Sam", event: "game:g1", status: "out", reason: "Away" }] }, ["u10:g1.q2", "u10:g1.q9", "u8:f1.p1"]);
    // Words, not a ref, still ask which Sam.
    await asks(await setup({ docs: both() }), "set_availability", reply("Saturday"), "could be");
  });

  it("P10: a read-back shortens a name only when the team has no other player it could mean", async () => {
    const doc = U8();
    doc.players = [...doc.players, { id: "p5", name: "Mia-Rose K.", number: 12, parentEmails: [] }];
    const coach = () => setup({ email: "coach@example.com", docs: { u8: doc } });
    await twoStepAll(await coach(), { replies: [{ player: "Mia T.", event: "this weekend", what: "everything", status: "out", reason: "Injured" }] },
      [["Mia T.", "game:f1"], ["Mia T.", "session:c1@2026-12-13"]], ["u8:c1@2026-12-13.p2", "u8:f1.p2"]);
    const two = await asks(await coach(), "set_availability", { replies: [{ player: "Mia T.", event: "Saturday", status: "out" }, { player: "Sam", event: "Saturday", status: "in" }] });
    expect(two.text).toContain("player \"Mia T.\" with event \"game:f1\"");
    expect(two.text).toContain("player \"Sam\" with event \"game:f1\"");
  });

  it("P11: more than 20 changes is counted as players at events, and the read-back says how to send them in parts", async () => {
    const coach = await setup({ email: "coach@example.com" });
    const r = await asks(coach, "set_availability", { replies: [{ player: "Sam, Mia and Levi", from: "Friday", to: "9 Jan", what: "everything", status: "out", reason: "Away" }] }, "Not saved yet.");
    expect(r.text).toContain("That's 27 changes (one for each player at each event), more than 20 in one call, so send the replies in 2 calls, in the order listed: the first 6, then the other 3.");
    const refs = ["game:f1", "session:c1@2026-12-13", "game:fc", "round:f2", "session:s1@2026-12-10", "session:s1@2026-12-17", "session:ev@2026-12-18", "session:cw@2026-12-20"];
    const many = refs.map((event) => ({ player: "Sam, Mia and Levi", event, status: "out" }));
    await asks(coach, "set_availability", { replies: many }, "That's 24 changes (one for each player at each event), more than 20 in one call. Nothing was saved: send fewer events in each call, up to 20 changes each.");
  });

  it("P12: a round over two days is one reply: a guest's or a past half points to the half still on", async () => {
    const split = () => {
      const d = U8();
      d.fixtures = d.fixtures.map((f) => (f.id === "f3" ? { ...f, dateISO: "2026-12-20" } : f));
      d.players = [...d.players, { id: "p4", name: "Zoe G.", number: 14, guest: true, fromISO: "2026-12-20", untilISO: "2027-01-10", parentEmails: [] }];
      return d;
    };
    const coach = await setup({ email: "coach@example.com", docs: { u8: split() } });
    await twoStep(coach, "set_availability", { replies: [{ player: "Zoe", event: "Round 10", status: "in" }] }, "game:f3", ["u8:f2.p4", "u8:f3.p4"]);
    const off = await asks(await setup({ email: "coach@example.com", docs: { u8: split() } }), "set_availability", { replies: [{ player: "Zoe", event: "game:f2", status: "in" }] });
    expect(off.text).toContain("(ref game:f3)");
    brisbane("2026-12-20T08:00");
    const past = await asks(await setup({ docs: { u8: split() } }), "set_availability", reply("game:f2"), "has already happened");
    expect(past.text).toContain("The same reply is kept on Round 10, McKain vs Tigers, Sun 20 Dec 9:30am (ref game:f3), still to come");
  });

  it("P13: a cancelled game named for a reply offers the next game still on, and a cancelled half the other half", async () => {
    const off = U8();
    off.fixtures = off.fixtures.map((f) => (f.id === "f1" ? { ...f, status: "cancelled" } : f));
    for (const event of ["next game", "Saturday"]) {
      const r = await asks(await setup({ docs: { u8: off } }), "set_availability", reply(event));
      expect(r.text, event).toContain("The next game still on is Summer Cup");
      expect(r.text, event).toContain("(ref session:c1@2026-12-13)");
    }
    const half = U8();
    half.fixtures = half.fixtures.map((f) => (f.id === "f2" ? { ...f, status: "cancelled" } : f.id === "f3" ? { ...f, dateISO: "2026-12-20" } : f));
    const r = await asks(await setup({ docs: { u8: half } }), "set_availability", reply("game:f2"));
    expect(r.text).toContain("(ref game:f3)");
    await twoStep(await setup({ docs: { u8: half } }), "set_availability", reply("Round 10"), "game:f3", ["u8:f2.p1", "u8:f3.p1"]);
  });

  it("P14: the next game still on, after a cancelled one, counts a carnival's games", async () => {
    const off = U8();
    off.fixtures = off.fixtures.map((f) => (f.id === "f1" ? { ...f, status: "cancelled" } : f));
    const h = await setup({ email: "coach@example.com", docs: { u8: off } });
    const r = await asks(h, "set_duty", coachDuty({ event: "Saturday" }), "(ref game:f1) is cancelled, so its duties can't change.");
    expect(r.text).toContain("The next game still on is Summer Cup, vs Ipswich, Sun 13 Dec 9am (ref game:k1).");
    expect(r.text).not.toContain("game:fc");
    await saves(h, "set_duty", coachDuty({ event: "game:k1" }), ["u8:k1.fruit=p1"]);
  });

  it("P15: a round with a weekday, a round with a kind, and a match's title for a game are each answered with refs", async () => {
    const split = U8();
    split.fixtures = split.fixtures.map((f) => (f.id === "f3" ? { ...f, dateISO: "2026-12-20" } : f));
    const h = await setup({ docs: { u8: split } });
    await asks(h, "set_availability", reply("Round 10 Sunday"), "Do you mean Round 10, McKain vs Tigers, Sun 20 Dec 9:30am (one reply covers this and McKay vs Lions, Sat 19 Dec 8:30am) (ref game:f3)?");
    await saves(h, "set_availability", reply("game:f3"), ["u8:f2.p1", "u8:f3.p1"]);
    const training = await asks(await setup(), "set_availability", reply("Round 9 training"));
    expect(training.text).toBe("There's no training in Round 9 on the team's schedule. Do you mean Round 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1); Training, Thu 10 Dec 5:30pm (ref session:s1@2026-12-10)?");
    brisbane("2026-12-14T10:00");
    const charity = await asks(await setup(), "set_availability", reply("Charity match vs Wolves", { what: "game" }));
    expect(charity.text).toContain("Charity match vs Wolves, Sun 20 Dec 2pm (ref session:cw@2026-12-20), an event");
    const wolves = await asks(await setup(), "set_availability", reply("the Wolves game"));
    expect(wolves.text).toContain("(ref session:cw@2026-12-20)");
  });

  it("P16: a span with no end day said (\"the rest of the season\", \"until Christmas\") is read back as one", async () => {
    await twoStepAll(await setup(), reply("the rest of the season", { what: "game", reason: "Injured" }), [["Sam", "game:f1"], ["Sam", "session:c1@2026-12-13"], ["Sam", "game:fc"], ["Sam", "round:f2"]],
      ["u8:c1@2026-12-13.p1", "u8:f1.p1", "u8:f2.p1", "u8:f3.p1", "u8:fc.p1"]);
    for (const event of ["rest of the season", "until Christmas", "till the end of the season", "the rest of the year"]) {
      const r = await asks(await setup(), "set_availability", reply(event, { what: "game" }), `Not saved yet. I read "${event}" as: Round 9 vs Rovers`);
      expect(r.text).toContain("(ref round:f2)");
    }
    const until = await asks(await setup(), "set_availability", reply("until Wednesday", { what: "game" }), "(ref game:fc)");
    expect(until.text).toContain("\"Until\" may or may not take in Wed 16 Dec itself.");
    await asks(await setup(), "set_availability", reply("the rest of the season"), "say what for");
    await asks(await setup(), "set_availability", reply("until she's better"), "Not saved yet. I can't tell which days \"until she's better\" takes in. Ask the person for the first day and the last");
  });

  it("P17: another day plain words may mean is listed with its events' refs", async () => {
    memberships.set("dad@example.com", [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p2", playerName: "Mia T." }]);
    const mia = (event) => ({ replies: [{ player: "Mia", event, status: "out" }] });
    const r = await asks(await setup({ email: "dad@example.com" }), "set_availability", mia("next Friday"));
    expect(r.text).toContain("(ref session:ev@2026-12-18)");
    brisbane("2026-12-12T00:20");
    const late = await asks(await setup({ email: "dad@example.com" }), "set_availability", mia("tomorrow"));
    expect(late.text).toContain("(ref game:f1)");
    const duty = await asks(await setup({ email: "coach@example.com" }), "set_duty", coachDuty({ event: "tomorrow" }));
    expect(duty.text).toContain("(ref game:f1)");
  });

  it("P18: a ref picked from the other reading of \"next Saturday\" saves, and the read-back says to send it with no date", async () => {
    const r = await asks(await setup(), "set_availability", reply("game", { date: "next Saturday" }));
    expect(r.text).toContain("with that one's ref as the event and no date");
    await saves(await setup(), "set_availability", reply("round:f2", { date: "next Saturday" }), ["u8:f2.p1", "u8:f3.p1"]);
    await saves(await setup({ email: "coach@example.com" }), "set_duty", coachDuty({ event: "game:f3", date: "next Saturday" }), ["u8:f3.fruit=p1"]);
  });

  it("P19: with other replies in the request, a read-back names whose reply it is and how it was sent", async () => {
    const coach = await setup({ email: "coach@example.com" });
    const r = await asks(coach, "set_availability", { replies: [{ player: "Sam", event: "game:fc", status: "in" }, { player: "Mia", event: "Saturday", status: "out", reason: "Sick" }] });
    expect(r.text).toContain("with the reply for player \"Mia\" (status \"out\" and reason \"Sick\") changed to event \"game:f1\", and the other replies as they were");
  });

  it("P20: a blank event or date for a duty is read as the next game, never quoted as empty or saved", async () => {
    const h = await setup({ email: "coach@example.com" });
    for (const args of [{ event: "  " }, { event: "", date: " " }]) {
      const r = await asks(h, "set_duty", coachDuty(args));
      expect(r.text).toBe("Not saved yet. I read \"next game\" as Round 9, vs Rovers, Sat 12 Dec 8:30am (ref game:f1). Ask the person if that's the one. If they say yes, call set_duty again with event \"game:f1\"; if not, ask which one they mean.");
    }
  });

  it("P21: a duty's question about a round over two days names each game, with no reply note", async () => {
    const split = U8();
    split.fixtures = split.fixtures.map((f) => (f.id === "f3" ? { ...f, dateISO: "2026-12-20" } : f));
    const r = await asks(await setup({ email: "coach@example.com", docs: { u8: split } }), "set_duty", coachDuty({ event: "Round 10" }), "(ref game:f3)");
    expect(r.text).toContain("(ref game:f2)");
    expect(r.text).not.toContain("one reply covers");
  });
});
