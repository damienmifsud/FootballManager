import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/duty writes ONE fixture's fruit / gk / jersey duty and nothing else
// (S7, D6). The worn hat decides: a coach hat may set or clear any duty, a
// parent hat may claim or release fruit and jersey for their own child only,
// a viewer nothing. D4: setting
// the keeper also fills the plan's block-1 GK slot when the plan has one.
const { auth, getData, setData, teamBySlug, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), getData: vi.fn(), setData: vi.fn(),
  teamBySlug: vi.fn(),
  membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getData, setData, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));
vi.mock("@/lib/teams", () => ({ teamBySlug }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

const DATA = () => ({
  team: { name: "A" },
  players: [{ id: "p1", name: "Sam" }, { id: "p2", name: "Ella" }, { id: "p3", name: "Leo" }],
  fixtures: [
    // f1: fruit taken by p2 (another family), keeper p1, a plan with a GK slot.
    { id: "f1", round: 1, us: 3, them: 1, fruit: "p2", gk: "p1", availability: { p1: { status: "in" } }, plan: { subTimes: [10], assignments: [{ GK: "p1", DEF1: "p2" }, { GK: "p2" }], updatedAt: 1 } },
    // f2: nothing assigned, no plan.
    { id: "f2", round: 2 },
    // f3: fruit held by p1 (Sam's family), plan whose first block has no GK key.
    { id: "f3", round: 3, fruit: "p1", plan: { assignments: [{ DEF1: "p2" }] } }
  ]
});

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  getData.mockResolvedValue(DATA());
  setData.mockResolvedValue();
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function loadRoute({ authOn }) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  return import("@/app/api/duty/route");
}

function coachSession() {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "coach" }] });
  teamBySlug.mockReturnValue({ slug: "a" });
}
// Sam's parent (p1 only).
function parentSession() {
  auth.mockResolvedValue({ user: { email: "mum@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1", playerName: "Sam" }] });
  teamBySlug.mockReturnValue({ slug: "a" });
}
function viewerSession() {
  auth.mockResolvedValue({ user: { email: "td@club.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "viewer" }] });
  teamBySlug.mockReturnValue({ slug: "a" });
}
function coachParentSession() {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [
    { teamSlug: "a", role: "coach" },
    { teamSlug: "a", role: "parent", playerId: "p1", playerName: "Sam" }
  ] });
  teamBySlug.mockReturnValue({ slug: "a" });
}

const post = (POST, body, extra = {}) => POST(fakeRequest({ body, ...extra }));
const savedFixture = (id) => setData.mock.calls[0][1].fixtures.find((f) => f.id === id);

describe("POST /api/duty — validation", () => {
  it("400s on malformed JSON, a missing fixtureId, an unknown duty or a non-string playerId", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await POST(fakeRequest({}))).status).toBe(400);
    expect((await post(POST, { duty: "fruit", playerId: "p1" })).status).toBe(400);
    expect((await post(POST, { fixtureId: "f1", duty: "snacks", playerId: "p1" })).status).toBe(400);
    expect((await post(POST, { fixtureId: "f1", duty: "fruit" })).status).toBe(400);
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: null })).status).toBe(400);
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: 7 })).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });

  it("404s for an unknown fixture, and when there is no team document", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "ghost", duty: "fruit", playerId: "p1" })).status).toBe(404);
    getData.mockResolvedValue(null);
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p1" })).status).toBe(404);
    expect(setData).not.toHaveBeenCalled();
  });

  it("400s for a player who is not on the roster", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "ghost" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "no such player" });
    expect(setData).not.toHaveBeenCalled();
  });

  it("400s when that duty is turned off for the team (even for a coach)", async () => {
    coachSession();
    const data = DATA();
    data.team.features = { fruitDuty: true, gkDuty: true, jerseyDuty: false };
    getData.mockResolvedValue(data);
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "jersey", playerId: "p1" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "duty turned off" });
    expect(setData).not.toHaveBeenCalled();
    // Jersey duty is off by default too.
    getData.mockResolvedValue(DATA());
    expect((await post(POST, { fixtureId: "f2", duty: "jersey", playerId: "p1" })).status).toBe(400);
  });

  it("401s when not signed in", async () => {
    auth.mockResolvedValue(null);
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p1" })).status).toBe(401);
  });

  it("403s a write while a super admin is viewing as someone", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p1" })).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/duty — coach hat", () => {
  it("assigns any duty to any player and clears it, answering with the fixture's three duties", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    let res = await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p3" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, fixture: { id: "f1", fruit: "p3", gk: "p1", jersey: "" } });
    expect(savedFixture("f1").fruit).toBe("p3");

    setData.mockClear();
    res = await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, fixture: { id: "f1", fruit: "", gk: "p1", jersey: "" } });
    expect(savedFixture("f1").fruit).toBe("");
  });

  it("sets the goalkeeper, overriding another family's fruit claim as well", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p2" })).status).toBe(200);
    expect(savedFixture("f2")).toEqual({ id: "f2", round: 2, gk: "p2" });
    setData.mockClear();
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p1" })).status).toBe(200);
    expect(savedFixture("f1").fruit).toBe("p1");
  });

  it("writes the whole document with only that fixture's field changed", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p1" });
    expect(res.status).toBe(200);
    const [slug, saved] = setData.mock.calls[0];
    expect(slug).toBe("a");
    expect(saved.fixtures.find((f) => f.id === "f2")).toEqual({ id: "f2", round: 2, fruit: "p1" });
    // Everything else — the other fixtures, the team, the roster — as it was.
    expect(saved.fixtures.find((f) => f.id === "f1")).toEqual(DATA().fixtures[0]);
    expect(saved.fixtures.find((f) => f.id === "f3")).toEqual(DATA().fixtures[2]);
    expect(saved.team).toEqual({ name: "A" });
    expect(saved.players).toEqual(DATA().players);
    expect(Object.keys(saved).sort()).toEqual(["fixtures", "players", "team"]);
  });

  it("a coach-parent acting as the parent gets the parent's powers (the worn hat decides)", async () => {
    coachParentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" }, { cookies: { act_as: "parent" } });
    expect(res.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
    // Without the act_as cookie the same login wears the coach hat and may set the keeper.
    expect((await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" })).status).toBe(200);
  });
});

describe("POST /api/duty — parent hat", () => {
  it("claims fruit for their own child on an empty slot", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p1" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, fixture: { id: "f2", fruit: "p1", gk: "", jersey: "" } });
    expect(savedFixture("f2")).toEqual({ id: "f2", round: 2, fruit: "p1" });
  });

  it("claims jersey duty too when the team has it switched on", async () => {
    parentSession();
    const data = DATA();
    data.team.features = { jerseyDuty: true };
    getData.mockResolvedValue(data);
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "jersey", playerId: "p1" })).status).toBe(200);
    expect(savedFixture("f2").jersey).toBe("p1");
  });

  it("403s for the goalkeeper, even for their own child", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Only coaches can assign the goalkeeper." });
    expect(setData).not.toHaveBeenCalled();
  });

  it("403s for another family's child", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p2" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can only claim a duty for your own family." });
    expect(setData).not.toHaveBeenCalled();
  });

  it("403s when the slot is already taken by someone else", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p1" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "That duty is already taken." });
    expect(setData).not.toHaveBeenCalled();
  });

  it("cannot clear another family's claim", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You can only claim a duty for your own family." });
    expect(setData).not.toHaveBeenCalled();
  });

  it("releases their own claim", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f3", duty: "fruit", playerId: "" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, fixture: { id: "f3", fruit: "", gk: "", jersey: "" } });
    expect(savedFixture("f3")).toEqual({ ...DATA().fixtures[2], fruit: "" });
  });
});

describe("POST /api/duty — viewer hat", () => {
  it("403s every write", async () => {
    viewerSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p1" })).status).toBe(403);
    expect((await post(POST, { fixtureId: "f3", duty: "fruit", playerId: "" })).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/duty — D4: the keeper is one field with the planner's block-1 GK", () => {
  it("setting gk also fills plan.assignments[0].GK when the plan has that slot; other blocks and fields untouched", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f1", duty: "gk", playerId: "p3" })).status).toBe(200);
    const f1 = savedFixture("f1");
    expect(f1.gk).toBe("p3");
    expect(f1.plan).toEqual({ subTimes: [10], assignments: [{ GK: "p3", DEF1: "p2" }, { GK: "p2" }], updatedAt: 1 });
    expect(f1).toMatchObject({ us: 3, them: 1, fruit: "p2", availability: { p1: { status: "in" } } });
  });

  it("clearing gk leaves the plan alone", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f1", duty: "gk", playerId: "" })).status).toBe(200);
    const f1 = savedFixture("f1");
    expect(f1.gk).toBe("");
    expect(f1.plan).toEqual(DATA().fixtures[0].plan);
  });

  it("never invents a GK slot: no plan, or a first block without a GK key, stays as it was", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" })).status).toBe(200);
    expect(savedFixture("f2")).toEqual({ id: "f2", round: 2, gk: "p1" });
    setData.mockClear();
    expect((await post(POST, { fixtureId: "f3", duty: "gk", playerId: "p1" })).status).toBe(200);
    expect(savedFixture("f3")).toEqual({ ...DATA().fixtures[2], gk: "p1" });
  });

  it("a fruit or jersey write never touches the plan", async () => {
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p1" })).status).toBe(200);
    expect(savedFixture("f1").plan).toEqual(DATA().fixtures[0].plan);
  });
});

// A player signed in with their own email wears the family hat over their own
// record, so the parent rules apply to them unchanged.
describe("POST /api/duty — a player signed in with their own email", () => {
  function playerSession() {
    auth.mockResolvedValue({ user: { email: "sam@example.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "player", playerId: "p1", playerName: "Sam" }] });
    teamBySlug.mockReturnValue({ slug: "a" });
  }

  it("claims fruit for themselves on an empty slot, and hands it back", async () => {
    playerSession();
    const { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p1" })).status).toBe(200);
    expect(savedFixture("f2").fruit).toBe("p1");
    expect((await post(POST, { fixtureId: "f3", duty: "fruit", playerId: "" })).status).toBe(200); // f3 is theirs
  });

  it("cannot claim for a team-mate, take a slot someone holds, or put anyone in goal", async () => {
    playerSession();
    const { POST } = await loadRoute({ authOn: true });
    const other = await post(POST, { fixtureId: "f2", duty: "fruit", playerId: "p2" });
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ error: "You can only claim a duty for your own family." });
    expect((await post(POST, { fixtureId: "f1", duty: "fruit", playerId: "p1" })).status).toBe(403); // p2 holds it
    const gk = await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" });
    expect(gk.status).toBe(403);
    expect(await gk.json()).toEqual({ error: "Only coaches can assign the goalkeeper." });
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/duty — auto-assign", () => {
  const AUTO = () => ({
    team: { name: "A" },
    players: [{ id: "p3", name: "Leo", number: 3 }, { id: "p1", name: "Sam", number: 1 }, { id: "p2", name: "Ella", number: 2 }],
    fixtures: [
      { id: "f1", dateISO: "2027-04-01", fruit: "", availability: {} },
      { id: "f2", dateISO: "2027-04-08", fruit: "p3" },
      { id: "f3", dateISO: "2027-04-15", availability: { p1: { status: "out" } } },
      { id: "f4", dateISO: "2027-04-22", us: 1, them: 1 },
      { id: "f5", dateISO: "2027-04-29", dutyMoved: { fruit: { from: "p2", to: "", at: 1 } } }
    ]
  });

  it("fills the empty slots of the games named in squad order, keeping taken ones and skipping Out", async () => {
    coachSession();
    getData.mockResolvedValue(AUTO());
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { duty: "fruit", auto: true, fixtureIds: ["f1", "f2", "f3", "f4", "f5"] });
    expect(res.status).toBe(200);
    const body = await res.json();
    // f1 → p1; f2 keeps p3; f3: after p3 wraps to p1, who is Out, so p2; f4 is scored; f5 → p3? p1 has 1, p2 1, p3 1: after p2 comes p3.
    expect(body.assigned).toEqual([{ fixtureId: "f1", playerId: "p1" }, { fixtureId: "f3", playerId: "p2" }, { fixtureId: "f5", playerId: "p3" }]);
    expect(savedFixture("f2").fruit).toBe("p3");
    expect(savedFixture("f4").fruit).toBeUndefined();
    expect(savedFixture("f5").dutyMoved).toBeUndefined();
  });

  it("is refused for a parent, and 400s on a bad list", async () => {
    parentSession();
    getData.mockResolvedValue(AUTO());
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { duty: "fruit", auto: true, fixtureIds: ["f1"] });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/Only coaches/);
    coachSession();
    expect((await post(POST, { duty: "fruit", auto: true, fixtureIds: "f1" })).status).toBe(400);
    expect((await post(POST, { duty: "snacks", auto: true, fixtureIds: [] })).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });

  it("writes nothing when every slot is already taken", async () => {
    coachSession();
    getData.mockResolvedValue(AUTO());
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { duty: "fruit", auto: true, fixtureIds: ["f2"] });
    expect(await res.json()).toEqual({ ok: true, assigned: [] });
    expect(setData).not.toHaveBeenCalled();
  });

  it("a coach's own choice clears the handed-on flag", async () => {
    coachSession();
    getData.mockResolvedValue(AUTO());
    const { POST } = await loadRoute({ authOn: true });
    await post(POST, { fixtureId: "f5", duty: "fruit", playerId: "p1" });
    expect(savedFixture("f5").dutyMoved).toBeUndefined();
    expect(savedFixture("f5").fruit).toBe("p1");
  });
});

describe("POST /api/duty — in goal asked of volunteers", () => {
  it("a parent may put their own child in goal only when the coach asks for volunteers", async () => {
    parentSession();
    const { POST } = await loadRoute({ authOn: true });
    let res = await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" });
    expect(res.status).toBe(403);
    const data = DATA();
    data.team.dutyModes = { gk: "volunteer" };
    getData.mockResolvedValue(data);
    res = await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" });
    expect(res.status).toBe(200);
    expect(savedFixture("f2").gk).toBe("p1");
    // Taken by another family's child: nobody else can.
    getData.mockResolvedValue({ ...data, fixtures: data.fixtures.map((f) => (f.id === "f2" ? { ...f, gk: "p2" } : f)) });
    res = await post(POST, { fixtureId: "f2", duty: "gk", playerId: "p1" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("That duty is already taken.");
  });
});

// A keeper each half or third (team.dutyModes.keeper): the in-goal duty has
// a slot per period, written as "gk", "gk2", ... (lib/dutyRotation.js).
describe("POST /api/duty — a keeper each half or third", () => {
  const HALVES = { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
  const split = (dutyModes = { keeper: "period" }) => { const d = DATA(); d.team = { name: "A", matchFormat: HALVES, dutyModes }; getData.mockResolvedValue(d); };

  it("a coach sets the second half's keeper, and it is told back", async () => {
    split();
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { fixtureId: "f2", duty: "gk2", playerId: "p3" });
    expect(res.status).toBe(200);
    expect((await res.json()).fixture).toEqual({ id: "f2", fruit: "", gk: "", jersey: "", gk2: "p3" });
    expect(savedFixture("f2")).toMatchObject({ gk2: "p3" });
    expect(savedFixture("f2").gk).toBeUndefined();
  });

  it("refuses a period the game doesn't have, and any later period for a team with one keeper a game", async () => {
    split();
    coachSession();
    let { POST } = await loadRoute({ authOn: true });
    expect((await post(POST, { fixtureId: "f2", duty: "gk3", playerId: "p3" })).status).toBe(400);
    getData.mockResolvedValue(DATA());
    ({ POST } = await loadRoute({ authOn: true }));
    expect((await post(POST, { fixtureId: "f2", duty: "gk2", playerId: "p3" })).status).toBe(400);
    expect((await post(POST, { fixtureId: "f2", duty: "gk9", playerId: "p3" })).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a parent may take a half only when the coach asks for volunteers", async () => {
    split();
    parentSession();
    let { POST } = await loadRoute({ authOn: true });
    let res = await post(POST, { fixtureId: "f2", duty: "gk2", playerId: "p1" });
    expect(res.status).toBe(403);
    split({ keeper: "period", gk: "volunteer" });
    ({ POST } = await loadRoute({ authOn: true }));
    res = await post(POST, { fixtureId: "f2", duty: "gk2", playerId: "p1" });
    expect(res.status).toBe(200);
    expect(savedFixture("f2")).toMatchObject({ gk2: "p1" });
  });

  it("auto-assign fills both halves of each game, a different player each", async () => {
    const d = DATA();
    d.team = { name: "A", matchFormat: HALVES, dutyModes: { keeper: "period" } };
    d.fixtures[1].dateISO = "2099-05-01"; d.fixtures[2].dateISO = "2099-05-08";
    getData.mockResolvedValue(d);
    coachSession();
    const { POST } = await loadRoute({ authOn: true });
    const res = await post(POST, { duty: "gk", auto: true, fixtureIds: ["f2", "f3"] });
    expect(res.status).toBe(200);
    const { assigned } = await res.json();
    expect(assigned.filter((a) => a.fixtureId === "f2").map((a) => a.slot || "gk")).toEqual(["gk", "gk2"]);
    const f2 = savedFixture("f2");
    expect(f2.gk).toBeTruthy();
    expect(f2.gk2).toBeTruthy();
    expect(f2.gk2).not.toBe(f2.gk);
  });
});
