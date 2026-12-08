import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/team-settings writes ONLY the named team.* fields (parentsSee,
// matchFormat, rules) and nothing else — players/fixtures/sessions come from
// the fresh server-side read, so an RSVP that landed after the coach loaded
// the settings screen survives their save. Coach-gated in account mode; any
// code holder in legacy mode. AUTH_ON is module-load state, so each block
// re-imports the route.
const { auth, getData, setData, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), getData: vi.fn(), setData: vi.fn(),
  teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(),
  membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getData, setData, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

const PARENTS_SEE = { planBeforeKickoff: true, liveScore: false };
const DATA = () => ({
  team: {
    name: "A",
    ageGroup: "U8",
    logo: "data:image/png;base64,abc",
    features: { fruitDuty: true, jerseyDuty: true },
    parentsSee: { liveScore: true, liveLineup: true },
    matchFormat: { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 },
    rules: [{ id: "bi-period", text: "Everyone available plays in both halves", builtin: true }]
  },
  players: [
    { id: "p1", name: "Sam", number: 7, coach: { ratings: { GK: 3, DEF: null, MID: 4, FWD: 2 }, note: "Left footed" } },
    { id: "p2", name: "Ava", number: 9 }
  ],
  fixtures: [
    {
      id: "f1", round: 1, us: 3, them: 1, gk: "p1",
      availability: { p1: { status: "in", by: "coach@a.com", at: 1 } },
      plan: { subTimes: [10, 30], assignments: [{ GK: "p1" }], updatedAt: 1 }
    },
    { id: "f2", round: 2 }
  ],
  sessions: [{ id: "s1", kind: "training", weekday: 2, time: "17:00" }]
});

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  getData.mockResolvedValue(DATA());
  setData.mockResolvedValue();
  // clearAllMocks keeps return values, so a view-as test would otherwise
  // leak its impersonation into every later test.
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function loadRoute({ authOn }) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  return import("@/app/api/team-settings/route");
}

// The worn hat decides what a login may do (real lib/viewer + lib/hats over
// the mocked directory), so a session's intent lives in its membership roles.
function coachSession() {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "coach" }] });
  teamBySlug.mockReturnValue({ slug: "a" });
}
function parentSession() {
  auth.mockResolvedValue({ user: { email: "mum@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1", playerName: "Sam" }] });
  teamBySlug.mockReturnValue({ slug: "a" });
}
// A coach whose child plays on the same team: two hats, act_as picks one.
function coachParentSession() {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [
    { teamSlug: "a", role: "coach" },
    { teamSlug: "a", role: "parent", playerId: "p1", playerName: "Sam" }
  ] });
  teamBySlug.mockReturnValue({ slug: "a" });
}

// The untouched parts of the document must come back byte-identical.
function expectRestUntouched(saved, original) {
  expect(JSON.stringify(saved.players)).toBe(JSON.stringify(original.players));
  expect(JSON.stringify(saved.fixtures)).toBe(JSON.stringify(original.fixtures));
  expect(JSON.stringify(saved.sessions)).toBe(JSON.stringify(original.sessions));
}

describe("POST /api/team-settings — validation", () => {
  it("400s on malformed JSON", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({}));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad json" });
    expect(setData).not.toHaveBeenCalled();
  });

  it("400s when the body isn't an object or names none of the settings", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    for (const body of [null, "junk", 42, [], {}, { fixtureId: "f1", plan: {} }, { features: { fruitDuty: false } }]) {
      const res = await POST(fakeRequest({ body }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad request" });
    }
    expect(getData).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });

  it("404s when the team has no data document", async () => {
    coachSession();
    getData.mockResolvedValue(null);
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "no data" });
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/team-settings — account mode", () => {
  it("401s when not signed in", async () => {
    auth.mockResolvedValue(null);
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }))).status).toBe(401);
    expect(setData).not.toHaveBeenCalled();
  });

  it("401s a signed-in account with no memberships", async () => {
    auth.mockResolvedValue({ user: { email: "stranger@x.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }))).status).toBe(401);
    expect(setData).not.toHaveBeenCalled();
  });

  it("403s a parent (non-coach)", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    expect(setData).not.toHaveBeenCalled();
  });

  it("403s a coach-parent who is acting as the parent (the worn hat decides)", async () => {
    coachParentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE }, cookies: { act_as: "parent" } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    expect(setData).not.toHaveBeenCalled();
    // Without the act_as cookie the same login wears the coach hat and may write.
    expect((await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }))).status).toBe(200);
  });

  it("403s a write while a super admin is viewing as someone else", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/viewing as another user/);
    expect(membershipsForEmail).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });

  it("honours the team_slug cookie when the coach has several teams", async () => {
    coachSession();
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "coach" }, { teamSlug: "b", role: "coach" }] });
    teamBySlug.mockImplementation((slug) => ({ slug }));
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE }, cookies: { team_slug: "b" } }));
    expect(res.status).toBe(200);
    expect(teamBySlug).toHaveBeenCalledWith("b");
    expect(getData).toHaveBeenCalledWith("b");
    expect(setData.mock.calls[0][0]).toBe("b");
  });
});

describe("POST /api/team-settings — legacy team-code mode", () => {
  it("lets any code holder save settings without a session", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "a" });
    const { POST } = await loadRoute({ authOn: false });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE }, headers: { cookie: "site_auth=code" } }));
    expect(res.status).toBe(200);
    expect(auth).not.toHaveBeenCalled();
    expect(teamFromCookieHeader).toHaveBeenCalledWith("site_auth=code");
    expect(setData.mock.calls[0][1].team.parentsSee).toMatchObject({ planBeforeKickoff: true, liveScore: false });
  });

  it("401s without a valid team-code cookie", async () => {
    teamFromCookieHeader.mockReturnValue(null);
    const { POST } = await loadRoute({ authOn: false });
    expect((await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }))).status).toBe(401);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/team-settings — parentsSee", () => {
  it("saves the sanitised flags, keeps other team keys and echoes only what was saved", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({
      body: { parentsSee: { planBeforeKickoff: "yes", liveScore: 0, ownChildMinutes: 1, secretKey: true } }
    }));
    expect(res.status).toBe(200);
    const expected = { planBeforeKickoff: true, liveScore: false, liveLineup: true, ownChildMinutes: true, everyoneMinutes: false, unityTrophy: false };
    const [slug, saved] = setData.mock.calls[0];
    expect(slug).toBe("a");
    expect(saved.team.parentsSee).toEqual(expected);
    expect(saved.team.parentsSee).not.toHaveProperty("secretKey");
    // Every other team key survives untouched.
    const original = DATA();
    expect(saved.team).toEqual({ ...original.team, parentsSee: expected });
    expectRestUntouched(saved, original);
    // Response echoes exactly the saved value, and nothing the client didn't send.
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.team).toEqual({ parentsSee: expected });
  });

  it("takes the switches sent over those stored: one another coach flipped since this page loaded stays", async () => {
    coachSession();
    // Since this page loaded, another coach turned the live score off and the
    // plan before kick-off on. Only everyone's minutes is sent.
    getData.mockResolvedValue({ ...DATA(), team: { ...DATA().team, parentsSee: { liveScore: false, planBeforeKickoff: true } } });
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: { everyoneMinutes: true } } }));
    expect(res.status).toBe(200);
    const expected = { planBeforeKickoff: true, liveScore: false, liveLineup: true, ownChildMinutes: false, everyoneMinutes: true, unityTrophy: false };
    expect(setData.mock.calls[0][1].team.parentsSee).toEqual(expected);
    // The answer has every switch, as stored.
    expect((await res.json()).team).toEqual({ parentsSee: expected });
  });

  it("coerces a non-object parentsSee to the defaults rather than failing", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: "everything" } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.parentsSee).toEqual({
      planBeforeKickoff: false, liveScore: true, liveLineup: true, ownChildMinutes: false, everyoneMinutes: false, unityTrophy: false
    });
  });
});

describe("POST /api/team-settings — matchFormat", () => {
  it("saves the sanitised format on top of the age-group default; a bad formation falls back", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    // U8 => 7-a-side with a keeper => 6 outfield. "9-9-9" can't fit, so the
    // planner's default shape for 6 comes back; the numeric string is coerced
    // and the out-of-range period count is clamped.
    const res = await POST(fakeRequest({ body: { matchFormat: { gameLength: "50", periods: 9, formation: "9-9-9", bogus: "x" } } }));
    expect(res.status).toBe(200);
    const expected = { gameLength: 50, periods: 4, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
    const saved = setData.mock.calls[0][1];
    expect(saved.team.matchFormat).toEqual(expected);
    const original = DATA();
    expect(saved.team).toEqual({ ...original.team, matchFormat: expected });
    expectRestUntouched(saved, original);
    expect((await res.json()).team).toEqual({ matchFormat: expected });
  });

  it("keeps a formation that fits the outfield count", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { matchFormat: { playersOnField: 9, hasGK: true, formation: "4-3-1" } } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.matchFormat).toMatchObject({ playersOnField: 9, hasGK: true, formation: "4-3-1" });
  });

  it("uses the team's own age group for the defaults when the team has no format of its own", async () => {
    coachSession();
    const data = DATA();
    data.team.ageGroup = "U6";
    delete data.team.matchFormat;
    getData.mockResolvedValue(data);
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { matchFormat: { gameLength: 30 } } }));
    expect(res.status).toBe(200);
    // U6: 4-a-side, no keeper, 2-2.
    expect(setData.mock.calls[0][1].team.matchFormat).toEqual({ gameLength: 30, periods: 2, playersOnField: 4, hasGK: false, formation: "2-2", subInterval: 10 });
  });

  it("keeps the fields not sent as stored, so another coach's change to one of them stays", async () => {
    coachSession();
    const data = DATA();
    data.team.matchFormat = { gameLength: 50, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 8 };
    getData.mockResolvedValue(data);
    const { POST } = await loadRoute({ authOn: true });
    // From a page opened before the other coach's changes: one field, alone.
    const res = await POST(fakeRequest({ body: { matchFormat: { periods: 4 } } }));
    expect(res.status).toBe(200);
    const expected = { gameLength: 50, periods: 4, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 8 };
    expect(setData.mock.calls[0][1].team.matchFormat).toEqual(expected);
    expect((await res.json()).team).toEqual({ matchFormat: expected });
  });

  it("fits a shape sent alone to the size as stored", async () => {
    coachSession();
    const data = DATA();
    data.team.matchFormat = { gameLength: 50, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 };
    getData.mockResolvedValue(data);
    const { POST } = await loadRoute({ authOn: true });
    // A 7v7 shape from a page that still thinks the team plays 7v7.
    expect((await POST(fakeRequest({ body: { matchFormat: { formation: "3-2-1" } } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team.matchFormat).toMatchObject({ playersOnField: 9, hasGK: true, formation: "3-4-1" });
  });
});

describe("POST /api/team-settings — rules", () => {
  it("forces built-in text, keeps custom rules in order and re-seeds missing built-ins", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({
      body: {
        rules: [
          { id: "r_custom1", text: "  Sam always starts in goal  ", builtin: true, createdAt: 1700000000000 },
          { id: "bi-period", text: "hacked text", builtin: false, off: true },
          { id: "bi-weak-wide", text: "also hacked" }
        ]
      }
    }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1];
    expect(saved.team.rules).toEqual([
      { id: "r_custom1", text: "Sam always starts in goal", builtin: false, createdAt: 1700000000000 },
      { id: "bi-period", text: "Everyone available plays in every half", builtin: true, off: true },
      { id: "bi-weak-wide", text: "Less confident players start out wide, not through the middle", builtin: true },
      { id: "bi-gk-break", text: "Keeper changes only at the break", builtin: true },
      { id: "bi-rating-zero", text: "Nobody plays a spot they're rated 0 in", builtin: true },
      { id: "bi-no-double-bench", text: "Nobody sits out two blocks in a row", builtin: true },
      { id: "bi-sticky-positions", text: "Players come back on in the position they left", builtin: true }
    ]);
    const original = DATA();
    expect(saved.team).toEqual({ ...original.team, rules: saved.team.rules });
    expectRestUntouched(saved, original);
    expect((await res.json()).team).toEqual({ rules: saved.team.rules });
  });

  it("falls back to the default rule set when rules isn't an array", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { rules: "none" } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.rules.map((r) => r.id)).toEqual(["bi-period", "bi-gk-break", "bi-rating-zero", "bi-weak-wide", "bi-no-double-bench", "bi-sticky-positions"]);
  });
});

describe("POST /api/team-settings — rule changes, one at a time", () => {
  const STORED = () => [
    { id: "bi-period", text: "Everyone available plays in every half", builtin: true },
    { id: "bi-gk-break", text: "Keeper changes only at the break", builtin: true },
    { id: "bi-rating-zero", text: "Nobody plays a spot they're rated 0 in", builtin: true, off: true },
    { id: "bi-weak-wide", text: "Less confident players start out wide, not through the middle", builtin: true },
    { id: "bi-no-double-bench", text: "Nobody sits out two blocks in a row", builtin: true },
    { id: "bi-sticky-positions", text: "Players come back on in the position they left", builtin: true },
    { id: "r_twins", text: "Twins never on together", builtin: false, createdAt: 1700000000000 }
  ];
  const withRules = (rules) => getData.mockResolvedValue({ ...DATA(), team: { ...DATA().team, rules } });

  it("makes a page's change to the rules as stored: another coach's rule, and the one they switched off, stay", async () => {
    coachSession();
    withRules(STORED());
    const { POST } = await loadRoute({ authOn: true });
    // From a page opened before the other coach's changes: one switch, alone.
    const res = await POST(fakeRequest({ body: { ruleChanges: [{ id: "bi-gk-break", off: true }] } }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1].team.rules;
    expect(saved).toEqual(STORED().map((r) => (r.id === "bi-gk-break" ? { ...r, off: true } : r)));
    expect((await res.json()).team).toEqual({ rules: saved });
  });

  it("adds, removes and moves one rule at a time, in the order sent; a change to a rule that has gone is left out", async () => {
    coachSession();
    withRules(STORED());
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { ruleChanges: [
      { add: { id: "r_new", text: "  Sam starts in goal  ", builtin: false, createdAt: 1700000000001 } },
      { move: "r_new", before: "bi-period" },
      { remove: "bi-period" },           // built in: stays
      { remove: "r_gone" },              // already deleted by another coach
      { id: "r_gone", off: true },
      { move: "r_twins", before: "r_gone" }
    ] } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.rules.map((r) => r.id)).toEqual(
      ["r_new", "bi-period", "bi-gk-break", "bi-rating-zero", "bi-weak-wide", "bi-no-double-bench", "bi-sticky-positions", "r_twins"]);
    expect(setData.mock.calls[0][1].team.rules[0]).toEqual({ id: "r_new", text: "Sam starts in goal", builtin: false, createdAt: 1700000000001 });
  });

  it("leaves out a rule added with no room for it, and says so", async () => {
    coachSession();
    withRules([...STORED(), ...Array.from({ length: 13 }, (_, i) => ({ id: "r_" + i, text: "Rule " + i, builtin: false }))]);
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { ruleChanges: [{ add: { id: "r_21st", text: "One too many" } }, { id: "r_twins", off: true }] } }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.rulesFull).toBe(true);
    expect(json.team.rules).toHaveLength(20);
    expect(json.team.rules.some((r) => r.id === "r_21st")).toBe(false);
    expect(json.team.rules.find((r) => r.id === "r_twins").off).toBe(true);
  });

  it("refuses changes that aren't a list, and still takes a whole list from a page loaded before", async () => {
    coachSession();
    withRules(STORED());
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { ruleChanges: { id: "bi-gk-break", off: true } } }))).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
    const res = await POST(fakeRequest({ body: { rules: STORED().filter((r) => r.id !== "r_twins") } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.rules.some((r) => r.id === "r_twins")).toBe(false);
  });
});

describe("POST /api/team-settings — narrow write", () => {
  it("saves several settings in one request and echoes each", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({
      body: { parentsSee: PARENTS_SEE, matchFormat: { subInterval: 8 }, rules: [] }
    }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1];
    const json = await res.json();
    expect(Object.keys(json.team).sort()).toEqual(["matchFormat", "parentsSee", "rules"]);
    expect(json.team.parentsSee).toEqual(saved.team.parentsSee);
    expect(json.team.matchFormat).toEqual(saved.team.matchFormat);
    expect(json.team.rules).toEqual(saved.team.rules);
    expect(saved.team.matchFormat.subInterval).toBe(8);
    expect(saved.team).toMatchObject({ name: "A", ageGroup: "U8", logo: "data:image/png;base64,abc" });
    expectRestUntouched(saved, DATA());
  });

  it("never touches players, fixtures or sessions, whichever setting is saved", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const bodies = [{ parentsSee: PARENTS_SEE }, { matchFormat: { periods: 1 } }, { rules: [] }];
    for (const body of bodies) {
      setData.mockClear();
      const res = await POST(fakeRequest({ body }));
      expect(res.status).toBe(200);
      const saved = setData.mock.calls[0][1];
      expectRestUntouched(saved, DATA());
      // Coach-only fields and the fixture's plan/RSVPs ride along by reference.
      expect(saved.players[0].coach).toEqual({ ratings: { GK: 3, DEF: null, MID: 4, FWD: 2 }, note: "Left footed" });
      expect(saved.fixtures[0]).toMatchObject({ us: 3, them: 1, gk: "p1", plan: { subTimes: [10, 30] } });
    }
  });

  it("creates data.team when the document has none", async () => {
    coachSession();
    getData.mockResolvedValue({ players: [], fixtures: [{ id: "f1" }] });
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: PARENTS_SEE } }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1];
    expect(saved.team.parentsSee).toMatchObject({ planBeforeKickoff: true, liveScore: false });
    expect(saved.fixtures).toEqual([{ id: "f1" }]);
  });

  it("keeps an RSVP that landed after the coach loaded the settings screen", async () => {
    coachSession();
    // What the coach's browser loaded: no reply from Ava yet.
    const stale = DATA();
    expect(stale.fixtures[0].availability.p2).toBeUndefined();
    // What's actually in the store by the time the coach hits save: Ava's mum
    // has marked her out. The client never sent this; only the server has it.
    const fresh = DATA();
    const rsvp = { status: "out", reason: "Sick", by: "mum@a.com", at: 1720000000000 };
    fresh.fixtures[0].availability.p2 = rsvp;
    getData.mockResolvedValue(fresh);
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { parentsSee: { planBeforeKickoff: true } } }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1];
    // The setting went through...
    expect(saved.team.parentsSee).toEqual({ planBeforeKickoff: true, liveScore: true, liveLineup: true, ownChildMinutes: false, everyoneMinutes: false, unityTrophy: false });
    // ...and the late RSVP is still there, unchanged, alongside the earlier one.
    expect(saved.fixtures[0].availability.p2).toEqual(rsvp);
    expect(saved.fixtures[0].availability.p1).toEqual({ status: "in", by: "coach@a.com", at: 1 });
    expect(JSON.stringify(saved.fixtures)).toBe(JSON.stringify(fresh.fixtures));
    expect(JSON.stringify(saved.players)).toBe(JSON.stringify(fresh.players));
    expect(JSON.stringify(saved.sessions)).toBe(JSON.stringify(fresh.sessions));
  });
});

describe("POST /api/team-settings — season", () => {
  const SEASON = { startISO: "2027-02-01", endISO: "2027-11-30" };

  it("round-trips a valid window, keeping every other team key and the rest of the document", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { season: { ...SEASON, extra: 1 } } }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1];
    expect(saved.team).toEqual({ ...DATA().team, season: SEASON });
    expectRestUntouched(saved, DATA());
    expect(await res.json()).toEqual({ ok: true, team: { season: SEASON } });
  });

  it("null clears the window, and an invalid or inverted pair is stored as null too", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    getData.mockResolvedValue({ ...DATA(), team: { ...DATA().team, season: SEASON } });
    let res = await POST(fakeRequest({ body: { season: null } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.season).toBeNull();
    expect(await res.json()).toEqual({ ok: true, team: { season: null } });
    res = await POST(fakeRequest({ body: { season: { startISO: "2027-11-30", endISO: "2027-02-01" } } }));
    expect(setData.mock.calls[1][1].team.season).toBeNull();
    res = await POST(fakeRequest({ body: { season: "2027" } }));
    expect(setData.mock.calls[2][1].team.season).toBeNull();
  });

  it("a parent can't set the season", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { season: SEASON } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/team-settings — strip (the kit the team wears)", () => {
  it("saves the home or away kit, keeps every other team key and echoes only what was saved", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { strip: "Blue" } }));
    expect(res.status).toBe(200);
    const [, saved] = setData.mock.calls[0];
    const original = DATA();
    expect(saved.team).toEqual({ ...original.team, strip: "Blue" });
    expectRestUntouched(saved, original);
    expect(await res.json()).toEqual({ ok: true, team: { strip: "Blue" } });
  });

  it("takes only the club's two kits: anything else leaves the team with none set", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    for (const strip of ["Green", "red", "", null, 7, { colour: "Red" }]) {
      setData.mockClear();
      const res = await POST(fakeRequest({ body: { strip } }));
      expect(res.status).toBe(200);
      expect(setData.mock.calls[0][1].team.strip).toBe("");
    }
  });

  it("is a coach's to set, never a parent's", async () => {
    auth.mockResolvedValue({ user: { email: "mum@a.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "A", role: "parent", playerId: "p1", playerName: "Sam" }] });
    teamBySlug.mockResolvedValue({ slug: "a", name: "A" });
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { strip: "Blue" } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/team-settings — the team's own logo, its size in the circle and its website", () => {
  const NEW = "data:image/png;base64,TkVX";

  it("saves the logo, how far it is enlarged and the website it came from, and nothing else", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { logo: NEW, logoFill: 1.33, logoSite: "valleywanderers.example" } }));
    expect(res.status).toBe(200);
    const [, saved] = setData.mock.calls[0];
    const original = DATA();
    expect(saved.team).toEqual({ ...original.team, logo: NEW, logoFill: 1.35, logoSite: "https://valleywanderers.example/" });
    expectRestUntouched(saved, original);
    expect(await res.json()).toEqual({ ok: true, team: { logo: NEW, logoFill: 1.35, logoSite: "https://valleywanderers.example/" } });
  });

  it("resizes the logo there is without sending it again", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    await POST(fakeRequest({ body: { logoFill: 9 } }));
    expect(setData.mock.calls[0][1].team).toEqual({ ...DATA().team, logoFill: 1.6 });
  });

  it("going back to the club's crest takes the size with it", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { logo: "", logoFill: 1.4, logoSite: "" } }));
    expect(await res.json()).toEqual({ ok: true, team: { logo: "", logoFill: 1, logoSite: "" } });
    expect(setData.mock.calls[0][1].team).toMatchObject({ logo: "", logoFill: 1, logoSite: "" });
  });

  it("refuses what isn't a logo it can keep, rather than taking it as no logo", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    for (const logo of ["https://valleywanderers.example/crest.png", "javascript:alert(1)", "data:text/html;base64,PGI+", "data:image/png;base64," + "A".repeat(300000), 7]) {
      const res = await POST(fakeRequest({ body: { logo } }));
      expect([res.status, (await res.json()).error]).toEqual([400, "That picture can't be used as the logo. Try a smaller one."]);
    }
    expect(setData).not.toHaveBeenCalled();
  });

  it("keeps only a public https website, and nothing for anything else", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    for (const logoSite of ["http://192.168.1.4/", "javascript:alert(1)", "ftp://valleywanderers.example", "https://localhost/", 5]) {
      setData.mockClear();
      await POST(fakeRequest({ body: { logoSite } }));
      expect(setData.mock.calls[0][1].team.logoSite).toBe("");
    }
  });

  it("is a coach's to set, never a parent's", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { logo: NEW } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/team-settings — kit (the colours of the two kits)", () => {
  it("saves the home and away colours, keeps every other team key and echoes only what was saved", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { kitChanges: { home: "sky", away: "navy" } } }));
    expect(res.status).toBe(200);
    const [, saved] = setData.mock.calls[0];
    const original = DATA();
    expect(saved.team).toEqual({ ...original.team, kit: { home: "sky", away: "navy" } });
    expectRestUntouched(saved, original);
    expect(await res.json()).toEqual({ ok: true, team: { kit: { home: "sky", away: "navy" } } });
  });

  it("takes only colours of the palette: anything else is left out", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    for (const [kit, kept] of [[{ home: "teal", away: "navy" }, { away: "navy" }], [{ home: "Red" }, {}], ["sky", {}], [null, {}], [["sky"], {}]]) {
      setData.mockClear();
      const res = await POST(fakeRequest({ body: { kitChanges: kit } }));
      expect(res.status).toBe(200);
      expect(setData.mock.calls[0][1].team.kit).toEqual(kept);
    }
  });

  it("leaves the kit the team wears as it is, and the colours alone when only that is sent", async () => {
    coachSession();
    getData.mockResolvedValue({ ...DATA(), team: { ...DATA().team, strip: "Blue", kit: { home: "sky" } } });
    const { POST } = await loadRoute({ authOn: true });
    await POST(fakeRequest({ body: { kitChanges: { home: "green", away: "white" } } }));
    expect(setData.mock.calls[0][1].team).toMatchObject({ strip: "Blue", kit: { home: "green", away: "white" } });
    setData.mockClear();
    await POST(fakeRequest({ body: { strip: "Red" } }));
    expect(setData.mock.calls[0][1].team).toMatchObject({ strip: "Red", kit: { home: "sky" } });
  });

  it("goes kit by kit, over the colours as stored: a kit not sent keeps the colour another coach gave it", async () => {
    coachSession();
    // Another coach made the away kit white after this page loaded it as navy.
    getData.mockResolvedValue({ ...DATA(), team: { ...DATA().team, kit: { home: "sky", away: "white" } } });
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { kitChanges: { home: "green" } } }));
    expect(setData.mock.calls[0][1].team.kit).toEqual({ home: "green", away: "white" });
    // The answer is both kits as stored.
    expect(await res.json()).toEqual({ ok: true, team: { kit: { home: "green", away: "white" } } });
    // "" takes one kit's colour away and leaves the other.
    setData.mockClear();
    await POST(fakeRequest({ body: { kitChanges: { away: "" } } }));
    expect(setData.mock.calls[0][1].team.kit).toEqual({ home: "sky" });
  });

  it("both kits sent together, as a page opened before colours went kit by kit sends them, are refused with words to reload", async () => {
    coachSession();
    getData.mockResolvedValue({ ...DATA(), team: { ...DATA().team, kit: { home: "sky", away: "white" } } });
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { kit: { home: "green", away: "navy" } } }));
    expect(res.status).toBe(403); // the status whose words such a page shows
    expect(await res.json()).toEqual({ error: "Team settings has been updated. Reload the page, then change the colour again." });
    expect(setData).not.toHaveBeenCalled();
  });

  it("is a coach's to set, never a parent's", async () => {
    auth.mockResolvedValue({ user: { email: "mum@a.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "A", role: "parent", playerId: "p1", playerName: "Sam" }] });
    teamBySlug.mockResolvedValue({ slug: "a", name: "A" });
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { kitChanges: { home: "sky" } } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/team-settings — how each duty is filled", () => {
  it("a coach sets a duty to volunteers, over the others as stored; junk is left out", async () => {
    coachSession();
    const data = DATA();
    data.team.dutyModes = { gk: "volunteer" };
    getData.mockResolvedValue(data);
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { dutyModes: { fruit: "volunteer", jersey: "sometimes", snacks: "auto" } } }));
    expect(res.status).toBe(200);
    expect((await res.json()).team).toEqual({ dutyModes: { gk: "volunteer", fruit: "volunteer" } });
    const saved = setData.mock.calls[0][1];
    expect(saved.team.dutyModes).toEqual({ gk: "volunteer", fruit: "volunteer" });
    expectRestUntouched(saved, data);
  });

  it("a parent can't change it", async () => {
    parentSession();
    getData.mockResolvedValue(DATA());
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { dutyModes: { fruit: "volunteer" } } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});
