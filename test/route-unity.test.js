import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// The Unity Trophy route (app/api/unity): the narrow writes that make a
// training's games, record a result, draw rounds again, change bibs, delete a
// day and bring days in. Coaches only, on a team with Unity Trophy switched
// on. The store is an in-memory stand-in with the real functions' names.
const { auth, db, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), db: { data: {} }, teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(), membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
const copy = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", () => ({
  getData: async (slug) => copy(db.data[slug]) ?? null,
  updateData: async (slug, change) => { const out = await change(copy(db.data[slug]) ?? null); if (out && out.write !== undefined) db.data[slug] = copy(out.write); return out; }
}));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs, isAdminEmail: () => false, isClubAdminEmail: async () => false }));

const KIDS = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];
const TEAM_DOC = (on = true) => ({
  team: { name: "U9 Academy", features: { unityTrophy: on } },
  players: KIDS.map((id) => ({ id, name: `Kid ${id}` })),
  fixtures: [{ id: "f1", opponent: "Wests" }],
  sessions: [
    { id: "tue", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "16:30", availability: { "2027-01-12": { p1: { status: "in" } } } },
    { id: "once", title: "Training", kind: "training", recur: "once", dateISO: "2027-01-16", time: "08:00" }
  ]
});
const ROUND = (a, b) => ({ games: [{ a, b }] });
const DAY = () => ({ mode: "mix", pitches: 1, present: KIDS, rounds: [ROUND(["p1", "p2", "p3", "p4"], ["p5", "p6", "p7", "p8"]), ROUND(["p1", "p5", "p2", "p6"], ["p3", "p7", "p4", "p8"])], bibs: [{ a: "orange", b: "blue" }] });

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  db.data = { a: TEAM_DOC() };
  viewingAs.mockReturnValue(null);
});
afterEach(() => { if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret; });

async function load() {
  process.env.AUTH_SECRET = "test-secret";
  vi.resetModules();
  return import("@/app/api/unity/route");
}
function session(role = "coach") {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "A", role, ...(role === "parent" ? { playerId: "p1", playerName: "Kid p1" } : {}) }] });
  teamBySlug.mockReturnValue({ slug: "a", name: "A" });
}
const post = (r, body) => r.POST(fakeRequest({ url: "https://x.test/api/unity", body }));
const make = async (r, extra = {}) => (await post(r, { action: "make", sessionId: "tue", occ: "2027-01-12", day: DAY(), ...extra })).json();
const days = () => db.data.a.unity.days;

describe("who may use it", () => {
  it("a parent, a viewer and a signed-out visitor are refused, and nothing is written", async () => {
    const r = await load();
    for (const role of ["parent", "viewer"]) {
      session(role);
      expect((await post(r, { action: "make", sessionId: "tue", occ: "2027-01-12", day: DAY() })).status).toBe(403);
    }
    auth.mockResolvedValue(null);
    expect((await post(r, { action: "make", sessionId: "tue", occ: "2027-01-12", day: DAY() })).status).toBe(401);
    expect("unity" in db.data.a).toBe(false);
  });
  it("a coach is refused while Unity Trophy is switched off for the team", async () => {
    db.data.a = TEAM_DOC(false);
    session();
    const res = await post(await load(), { action: "make", sessionId: "tue", occ: "2027-01-12", day: DAY() });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/isn't switched on/);
  });
  it("an action it doesn't know is a bad request", async () => {
    session();
    expect((await post(await load(), { action: "wipe" })).status).toBe(400);
  });
});

describe("making a training's games", () => {
  it("keeps the day on that training's date, with no results, and touches nothing else in the document", async () => {
    session();
    const before = copy(db.data.a);
    const j = await make(await load(), { day: { ...DAY(), results: { "0_0": "A" }, junk: true } });
    expect(j.ok).toBe(true);
    expect(j.id).toMatch(/^u20270112-[a-z0-9]{5}$/);
    expect(days()).toHaveLength(1);
    expect(days()[0]).toMatchObject({ id: j.id, dateISO: "2027-01-12", sessionId: "tue", mode: "mix", present: KIDS, rounds: DAY().rounds, results: {}, bibs: [{ a: "orange", b: "blue" }] });
    expect("junk" in days()[0]).toBe(false);
    const { unity, ...rest } = db.data.a;
    expect(rest).toEqual(before);
    expect(j.unity).toEqual(unity);
  });
  it("refuses a date that isn't the training's, a training that isn't there, and a second set for the same training", async () => {
    session();
    const r = await load();
    expect((await post(r, { action: "make", sessionId: "tue", occ: "2027-01-13", day: DAY() })).status).toBe(404);
    expect((await post(r, { action: "make", sessionId: "nope", occ: "2027-01-12", day: DAY() })).status).toBe(404);
    expect((await post(r, { action: "make", sessionId: "once", occ: "2027-01-16", day: DAY() })).status).toBe(200);
    await make(r);
    const again = await post(r, { action: "make", sessionId: "tue", occ: "2027-01-12", day: DAY() });
    expect(again.status).toBe(409);
    expect((await again.json()).unity.days).toHaveLength(2);
    expect(days()).toHaveLength(2);
  });
  it("refuses teams with someone who isn't in the squad, a player twice, or fewer than four", async () => {
    session();
    const r = await load();
    for (const rounds of [[ROUND(["p1", "p2"], ["p3", "stranger"])], [ROUND(["p1", "p2"], ["p2", "p3"])], [ROUND(["p1"], ["p2", "p3"])]]) {
      expect((await post(r, { action: "make", sessionId: "tue", occ: "2027-01-12", day: { ...DAY(), rounds } })).status).toBe(400);
    }
    expect("unity" in db.data.a).toBe(false);
  });
});

describe("results", () => {
  it("records one game's result, changes it, and takes it off again", async () => {
    session();
    const r = await load();
    const { id } = await make(r);
    await post(r, { action: "result", id, round: 0, game: 0, value: "A" });
    await post(r, { action: "result", id, round: 1, game: 0, value: "D" });
    expect(days()[0].results).toEqual({ "0_0": "A", "1_0": "D" });
    await post(r, { action: "result", id, round: 0, game: 0, value: "B" });
    await post(r, { action: "result", id, round: 1, game: 0, value: null });
    expect(days()[0].results).toEqual({ "0_0": "B" });
  });
  it("refuses a game that isn't there, a result that isn't one, and a day that has gone", async () => {
    session();
    const r = await load();
    const { id } = await make(r);
    expect((await post(r, { action: "result", id, round: 5, game: 0, value: "A" })).status).toBe(404);
    expect((await post(r, { action: "result", id, round: 0, game: 0, value: "W" })).status).toBe(400);
    expect((await post(r, { action: "result", id: "u20270112-zzzzz", round: 0, game: 0, value: "A" })).status).toBe(404);
    expect(days()[0].results).toEqual({});
  });
});

describe("drawing rounds again", () => {
  const fresh = ROUND(["p1", "p8", "p3", "p6"], ["p2", "p7", "p4", "p5"]);
  it("replaces rounds from an unplayed one on, keeps the played ones and their results, and can add or remove a round", async () => {
    session();
    const r = await load();
    const { id } = await make(r);
    await post(r, { action: "result", id, round: 0, game: 0, value: "A" });
    expect((await post(r, { action: "redraw", id, from: 1, rounds: [fresh], present: KIDS.slice(0, 8) })).status).toBe(200);
    expect(days()[0].rounds).toEqual([DAY().rounds[0], fresh]);
    expect(days()[0].results).toEqual({ "0_0": "A" });
    await post(r, { action: "redraw", id, from: 2, rounds: [DAY().rounds[1]] });
    expect(days()[0].rounds).toHaveLength(3);
    await post(r, { action: "redraw", id, from: 2, rounds: [] });
    expect(days()[0].rounds).toEqual([DAY().rounds[0], fresh]);
  });
  it("never touches a round that has a result, even one that went in a moment ago", async () => {
    session();
    const r = await load();
    const { id } = await make(r);
    await post(r, { action: "result", id, round: 1, game: 0, value: "D" });
    const res = await post(r, { action: "redraw", id, from: 0, rounds: [fresh, fresh] });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Round 2 has a result/);
    expect(days()[0].rounds).toEqual(DAY().rounds);
    // Nor can the last round be removed, or the day left with none or with more than eight.
    expect((await post(r, { action: "redraw", id, from: 1, rounds: [] })).status).toBe(409);
    expect((await post(r, { action: "redraw", id, from: 2, rounds: Array.from({ length: 7 }, () => fresh) })).status).toBe(400);
  });
  it("a day on the deck's table becomes a mixed one when its teams are drawn again, and loses its numbers", async () => {
    session();
    const r = await load();
    const { id } = await make(r, { day: { ...DAY(), mode: "deck", nums: { p1: 1, p2: 2 } } });
    expect(days()[0]).toMatchObject({ mode: "deck", nums: { p1: 1, p2: 2 } });
    await post(r, { action: "redraw", id, from: 1, rounds: [fresh], mix: true });
    expect(days()[0].mode).toBe("mix");
    expect("nums" in days()[0]).toBe(false);
  });
});

describe("bibs, deleting and bringing days in", () => {
  it("changes the day's bib colours and nothing else", async () => {
    session();
    const r = await load();
    const { id } = await make(r);
    await post(r, { action: "bibs", id, bibs: [{ a: "yellow", b: "red" }] });
    expect(days()[0].bibs).toEqual([{ a: "yellow", b: "red" }]);
    expect(days()[0].rounds).toEqual(DAY().rounds);
  });
  it("deletes only the day named", async () => {
    session();
    const r = await load();
    const { id } = await make(r);
    await post(r, { action: "make", sessionId: "once", occ: "2027-01-16", day: DAY() });
    await post(r, { action: "delete", id });
    expect(days().map((d) => d.dateISO)).toEqual(["2027-01-16"]);
  });
  it("brings in days with their own ids, dates and results, once: a second go adds nothing", async () => {
    session();
    const r = await load();
    const old = { id: "s20261118-52fym", dateISO: "2026-11-18", createdAt: 5, ...DAY(), bibs: undefined, results: { "0_0": "A", "1_0": "D", "7_0": "B" } };
    const first = await (await post(r, { action: "import", days: [old] })).json();
    expect(first.added).toBe(1);
    expect(days()[0]).toMatchObject({ id: "s20261118-52fym", dateISO: "2026-11-18", createdAt: 5, results: { "0_0": "A", "1_0": "D" } });
    expect("bibs" in days()[0]).toBe(false);      // made before bib colours: it still reads Red v Navy
    expect("sessionId" in days()[0]).toBe(false);
    expect((await (await post(r, { action: "import", days: [old] })).json()).added).toBe(0);
    expect(days()).toHaveLength(1);
    expect((await post(r, { action: "import", days: [{ ...old, id: "../x" }] })).status).toBe(400);
    expect((await post(r, { action: "import", days: [{ ...old, id: "s20261119-abcde", rounds: [ROUND(["p1"], ["nobody"])] }] })).status).toBe(400);
  });
});
