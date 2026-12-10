import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/side-team writes ONE game's team (sidePlayers, sidePublished) on a
// paired round and nothing else. The coach hat's alone, and a coach with a
// team of their own writes only that team's game.
const { auth, getData, setData, teamBySlug, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), getData: vi.fn(), setData: vi.fn(), teamBySlug: vi.fn(), membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getData, setData, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));
vi.mock("@/lib/teams", () => ({ teamBySlug }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

const DATA = () => ({
  team: { name: "A", sides: ["McKay", "McKain"], staff: [{ role: "Coach", name: "Kay", email: "kay@a.com", side: "McKay" }, { role: "Coach", name: "Kain", email: "kain@a.com", side: "McKain" }] },
  players: [{ id: "p1", name: "Sam" }, { id: "p2", name: "Ella" }, { id: "p3", name: "Milo" }],
  fixtures: [
    { id: "a", round: 1, dateISO: "2027-01-17", side: "McKay", opponent: "Lions", availability: { p1: { status: "in" } } },
    { id: "b", round: 2, dateISO: "2027-01-17", side: "McKain", opponent: "Lions", sidePlayers: ["p2"] },
    { id: "z", round: 3, dateISO: "2027-01-24", opponent: "Wests" }
  ]
});

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "test-secret";
  getData.mockResolvedValue(DATA());
  setData.mockResolvedValue();
  viewingAs.mockReturnValue(null);
  teamBySlug.mockReturnValue({ slug: "a" });
});
afterEach(() => { if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret; });

async function route() { vi.resetModules(); return import("@/app/api/side-team/route"); }
const as = (email, role = "coach") => {
  auth.mockResolvedValue({ user: { email } });
  membershipsForEmail.mockResolvedValue({ memberships: [role === "coach" ? { teamSlug: "a", role } : { teamSlug: "a", role, playerId: "p1", playerName: "Sam" }] });
};
const post = async (body) => { const { POST } = await route(); return POST(fakeRequest({ body })); };
const written = () => setData.mock.calls.at(-1)[1];

describe("POST /api/side-team", () => {
  it("400s on a body that names no game, no change, or a list that is not ids", async () => {
    as("kay@a.com");
    expect((await post({ playerIds: ["p1"] })).status).toBe(400);
    expect((await post({ fixtureId: "a" })).status).toBe(400);
    expect((await post({ fixtureId: "a", playerIds: "p1" })).status).toBe(400);
    expect((await post({ fixtureId: "a", playerIds: [1] })).status).toBe(400);
    expect((await post({ fixtureId: "a", published: "yes" })).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a coach picks their own team's game: only players on the team, in the team's order, and nothing else changes", async () => {
    as("kay@a.com");
    const res = await post({ fixtureId: "a", playerIds: ["p3", "gone", "p1"], published: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, fixtureId: "a", playerIds: ["p1", "p3"], published: true });
    const doc = written();
    expect(doc.fixtures[0]).toEqual({ ...DATA().fixtures[0], sidePlayers: ["p1", "p3"], sidePublished: true });
    expect(doc.fixtures[1]).toEqual(DATA().fixtures[1]);
    expect(doc.players).toEqual(DATA().players);
  });

  it("the other team's game is refused, with why", async () => {
    as("kay@a.com");
    const { POST, OTHER_TEAM } = await route();
    const res = await POST(fakeRequest({ body: { fixtureId: "b", playerIds: ["p1"] } }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(OTHER_TEAM);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a coach with no team of their own picks either game", async () => {
    as("head@a.com");
    expect((await post({ fixtureId: "a", playerIds: ["p1"] })).status).toBe(200);
    expect((await post({ fixtureId: "b", playerIds: ["p3"] })).status).toBe(200);
  });

  it("showing families is its own change, and needs a team to show", async () => {
    as("kain@a.com");
    const res = await post({ fixtureId: "b", published: true });
    expect(await res.json()).toEqual({ ok: true, fixtureId: "b", playerIds: ["p2"], published: true });
    expect(written().fixtures[1]).toMatchObject({ sidePlayers: ["p2"], sidePublished: true });
    as("kay@a.com");
    const none = await post({ fixtureId: "a", published: true });
    expect(none.status).toBe(409);
  });

  it("an empty list takes the pick away, and what was shown with it", async () => {
    getData.mockResolvedValue({ ...DATA(), fixtures: DATA().fixtures.map((f) => (f.id === "b" ? { ...f, sidePublished: true } : f)) });
    as("kain@a.com");
    const res = await post({ fixtureId: "b", playerIds: [], published: true });
    expect(await res.json()).toEqual({ ok: true, fixtureId: "b", playerIds: null, published: false });
    expect("sidePlayers" in written().fixtures[1]).toBe(false);
    expect("sidePublished" in written().fixtures[1]).toBe(false);
  });

  it("a game that is not one of a pair has no teams, and an unknown game is not found", async () => {
    as("head@a.com");
    expect((await post({ fixtureId: "z", playerIds: ["p1"] })).status).toBe(409);
    expect((await post({ fixtureId: "nope", playerIds: ["p1"] })).status).toBe(404);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a parent is refused", async () => {
    as("mum@a.com", "parent");
    expect((await post({ fixtureId: "a", playerIds: ["p1"] })).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("POST /api/plan on a paired round", () => {
  it("the other team's coach cannot save its game plan", async () => {
    as("kay@a.com");
    vi.resetModules();
    const { POST } = await import("@/app/api/plan/route");
    const plan = { assignments: [{ GK: "p1" }] };
    expect((await POST(fakeRequest({ body: { fixtureId: "b", plan } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
    expect((await POST(fakeRequest({ body: { fixtureId: "a", plan } }))).status).toBe(200);
    expect((await POST(fakeRequest({ body: { fixtureId: "z", plan } }))).status).toBe(200);
  });
});
