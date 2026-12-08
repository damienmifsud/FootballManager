import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/plan writes ONE fixture's game plan and nothing else. Coach-gated in
// account mode; any code holder in legacy mode. AUTH_ON is module-load state,
// so each block re-imports the route. The optional gk field writes the plan's
// first-block keeper back to the fixture's in-goal duty in the same merge.
const { auth, getData, setData, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), getData: vi.fn(), setData: vi.fn(),
  teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(),
  membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getData, setData, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

const PLAN = { subTimes: [10, 30], assignments: [{ GK: "p1" }], updatedAt: 1 };
const DATA = () => ({
  team: { name: "A" },
  players: [{ id: "p1", name: "Sam" }, { id: "p2", name: "Ella" }],
  fixtures: [
    { id: "f1", round: 1, us: 3, them: 1, gk: "p1", availability: { p1: { status: "in" } } },
    { id: "f2", round: 2 }
  ]
});

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  getData.mockResolvedValue(DATA());
  setData.mockResolvedValue();
  // clearAllMocks keeps implementations, so undo the view-as test's stub.
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function loadRoute({ authOn }) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  return import("@/app/api/plan/route");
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

describe("POST /api/plan — validation", () => {
  it("400s on malformed JSON, a missing fixtureId or a non-object plan", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({}))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { plan: PLAN } }))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: "junk" } }))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: { assignments: "junk" } } }))).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });

  it("404s for an unknown fixture", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "ghost", plan: PLAN } }));
    expect(res.status).toBe(404);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/plan — account mode", () => {
  it("401s when not signed in", async () => {
    auth.mockResolvedValue(null);
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }))).status).toBe(401);
  });

  it("403s a parent (non-coach)", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }));
    expect(res.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });

  it("403s a coach-parent who is acting as the parent (the worn hat decides)", async () => {
    coachParentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN }, cookies: { act_as: "parent" } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    expect(setData).not.toHaveBeenCalled();
    // Without the act_as cookie the same login wears the coach hat and may write.
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }))).status).toBe(200);
  });

  it("writes only the target fixture's plan, preserving everything else", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }));
    expect(res.status).toBe(200);
    const [slug, saved] = setData.mock.calls[0];
    expect(slug).toBe("a");
    const f1 = saved.fixtures.find((f) => f.id === "f1");
    // Plan attached; scores and RSVPs on the same fixture untouched.
    expect(f1.plan).toEqual(PLAN);
    expect(f1).toMatchObject({ us: 3, them: 1, availability: { p1: { status: "in" } } });
    // The other fixture and the rest of the document are untouched.
    expect(saved.fixtures.find((f) => f.id === "f2")).toEqual({ id: "f2", round: 2 });
    expect(saved.team).toEqual({ name: "A" });
    expect(saved.players).toHaveLength(2);
  });

  it("keeps the opposition strength when it is one of the four, drops it otherwise", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    for (const opposition of ["weaker", "even", "stronger", "hardest"]) {
      setData.mockClear();
      await POST(fakeRequest({ body: { fixtureId: "f1", plan: { ...PLAN, opposition } } }));
      expect(setData.mock.calls[0][1].fixtures[0].plan.opposition).toBe(opposition);
    }
    for (const opposition of ["brutal", 3, null, ""]) {
      setData.mockClear();
      const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: { ...PLAN, opposition } } }));
      expect(res.status).toBe(200);
      expect(setData.mock.calls[0][1].fixtures[0].plan).toEqual(PLAN);
    }
  });
});

describe("POST /api/plan — shapes per period", () => {
  it("keeps valid shapes and their shapes (traits allowed for theirs), drops the rest", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    await POST(fakeRequest({ body: { fixtureId: "f1", plan: { ...PLAN,
      shapes: { 0: "2-3-1", 1: "t:bus", 9: "3-2-1" },
      theirShapes: { 0: "t:3fwd", 1: "3-2-1", 2: "t:nope", 3: "<b>" } } } }));
    const plan = setData.mock.calls[0][1].fixtures[0].plan;
    expect(plan.shapes).toEqual({ 0: "2-3-1" });
    expect(plan.theirShapes).toEqual({ 0: "t:3fwd", 1: "3-2-1" });
  });

  it("leaves a plan without shapes as it was sent", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }));
    expect(setData.mock.calls[0][1].fixtures[0].plan).toEqual(PLAN);
  });
});

describe("POST /api/plan — the live game (match log and score)", () => {
  const goal = (id, t, side) => ({ id, t, kind: "goal", side, text: "" });

  it("guards the match log and makes the score the goals in it, whatever score was sent", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    await POST(fakeRequest({ body: { fixtureId: "f1", plan: { ...PLAN,
      format: { gameLength: 40 },
      score: { us: 9, them: 9 },
      matchLog: [
        { ...goal("g1", 4, "us"), text: "Sam", pid: "p1" },
        { id: "n1", t: 6.54, kind: "note", side: "", text: "  Press higher  " },
        goal("g2", 55, "them"),
        { id: "bad id", t: 1, kind: "goal", side: "us" },
        { id: "c1", t: 1, kind: "card" }
      ] } } }));
    const f1 = setData.mock.calls[0][1].fixtures[0];
    expect(f1.plan.matchLog).toEqual([goal("g1", 4, "us"), { id: "n1", t: 6.5, kind: "note", side: "", text: "Press higher" }, goal("g2", 40, "them")]);
    expect(f1.plan.score).toEqual({ us: 1, them: 1 });
    // The live score never becomes the game's result.
    expect(f1).toMatchObject({ us: 3, them: 1 });
    expect(f1.status).toBeUndefined();
  });

  it("a log that isn't a list is an empty one; a score with no log is dropped", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    await POST(fakeRequest({ body: { fixtureId: "f1", plan: { ...PLAN, matchLog: "nope" } } }));
    expect(setData.mock.calls[0][1].fixtures[0].plan).toEqual({ ...PLAN, matchLog: [], score: { us: 0, them: 0 } });
    setData.mockClear();
    await POST(fakeRequest({ body: { fixtureId: "f1", plan: { ...PLAN, score: { us: 5, them: 0 } } } }));
    expect(setData.mock.calls[0][1].fixtures[0].plan).toEqual(PLAN);
  });
});

describe("POST /api/plan — legacy team-code mode", () => {
  it("lets a code holder save a plan without any session", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "a" });
    const { POST } = await loadRoute({ authOn: false });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN }, headers: { cookie: "site_auth=code" } }));
    expect(res.status).toBe(200);
    expect(auth).not.toHaveBeenCalled();
    expect(setData.mock.calls[0][1].fixtures[0].plan).toEqual(PLAN);
  });

  it("401s without a valid team-code cookie", async () => {
    teamFromCookieHeader.mockReturnValue(null);
    const { POST } = await loadRoute({ authOn: false });
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }))).status).toBe(401);
  });
});

describe("account mode — view as blocks plan saves", () => {
  it("403s a write while impersonating", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }));
    expect(res.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/plan — gk write-back to the in-goal duty", () => {
  it("writes gk when it differs from the fixture's current duty, alongside the plan", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: "p2" } }));
    expect(res.status).toBe(200);
    const saved = setData.mock.calls[0][1];
    const f1 = saved.fixtures.find((f) => f.id === "f1");
    expect(f1.gk).toBe("p2");
    expect(f1.plan).toEqual(PLAN);
    // Same-fixture fields and the other fixture are untouched.
    expect(f1).toMatchObject({ us: 3, them: 1, availability: { p1: { status: "in" } } });
    expect(saved.fixtures.find((f) => f.id === "f2")).toEqual({ id: "f2", round: 2 });
  });

  it("leaves gk alone when the body has no gk", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN } }));
    expect(res.status).toBe(200);
    const f1 = setData.mock.calls[0][1].fixtures.find((f) => f.id === "f1");
    expect(f1.gk).toBe("p1");
    expect(f1).toEqual({ ...DATA().fixtures[0], plan: PLAN });
  });

  it("leaves the fixture otherwise identical when gk equals the current duty", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: "p1" } }));
    expect(res.status).toBe(200);
    const f1 = setData.mock.calls[0][1].fixtures.find((f) => f.id === "f1");
    expect(f1).toEqual({ ...DATA().fixtures[0], plan: PLAN });
  });

  it("treats \"\" as no change for a fixture that never had a keeper", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f2", plan: PLAN, gk: "" } }));
    expect(res.status).toBe(200);
    const f2 = setData.mock.calls[0][1].fixtures.find((f) => f.id === "f2");
    expect(f2).toEqual({ id: "f2", round: 2, plan: PLAN });
    expect("gk" in f2).toBe(false);
  });

  it("400s for a player id not on the roster and writes nothing", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: "ghost" } }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "no such player" });
    expect(setData).not.toHaveBeenCalled();
  });

  it("400s for a non-string gk and writes nothing", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: 7 } }))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: null } }))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: ["p1"] } }))).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });

  it("clears the duty when gk is \"\"", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: "" } }));
    expect(res.status).toBe(200);
    const f1 = setData.mock.calls[0][1].fixtures.find((f) => f.id === "f1");
    expect(f1.gk).toBe("");
    expect(f1.plan).toEqual(PLAN);
  });

  it("honours gk in legacy team-code mode too", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "a" });
    const { POST } = await loadRoute({ authOn: false });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: "p2" }, headers: { cookie: "site_auth=code" } }));
    expect(res.status).toBe(200);
    expect(auth).not.toHaveBeenCalled();
    const f1 = setData.mock.calls[0][1].fixtures.find((f) => f.id === "f1");
    expect(f1.gk).toBe("p2");
    expect(f1.plan).toEqual(PLAN);
  });

  it("still refuses a non-coach even when gk is valid", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { fixtureId: "f1", plan: PLAN, gk: "p2" } }));
    expect(res.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});
