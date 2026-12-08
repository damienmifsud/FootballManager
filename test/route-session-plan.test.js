import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import path from "path";
import { fakeRequest } from "./helpers/fakeRequest";

// The session plan routes (app/api/session-plan): the site's library, a
// plan's pages, and the one narrow write that puts a plan on a training.
// Coaches only, on a team with Session plans switched on. The store is an
// in-memory stand-in with the real functions' names.
const { auth, db, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), db: { data: {}, index: [], plans: {}, pages: {} },
  teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(), membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
const copy = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", () => ({
  getData: async (slug) => copy(db.data[slug]) ?? null,
  setData: async (slug, v) => { db.data[slug] = copy(v); },
  getPlanIndex: async () => copy(db.index),
  setPlanIndex: async (v) => { db.index = copy(v); },
  getPlanDoc: async (id) => copy(db.plans[id]) ?? null,
  setPlanDoc: async (id, v) => { db.plans[id] = copy(v); },
  getPlanPage: async (id, n) => copy(db.pages[`${id}:${n}`]) ?? null,
  setPlanPage: async (id, n, v) => { db.pages[`${id}:${n}`] = copy(v); },
  deletePlanDoc: async (id, pages) => { delete db.plans[id]; for (let n = 1; n <= pages; n++) delete db.pages[`${id}:${n}`]; }
}));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "test", "fixtures", "session-plan-cycle1-week1.json"), "utf8"));
const WEEK2 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "test", "fixtures", "session-plan-cycle1-week2.json"), "utf8"));
// The smallest thing that passes for a JPEG in base64.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]).toString("base64");

const TEAM_DOC = () => ({
  team: { name: "U9 Academy", ageGroup: "U9", features: { sessionPlans: true } },
  players: [{ id: "p1", name: "Sam" }],
  fixtures: [{ id: "f1", opponent: "Wests" }],
  sessions: [
    { id: "tue", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "16:30", availability: { "2027-01-12": { p1: { status: "in" } } } },
    { id: "once", title: "Training", kind: "training", recur: "once", dateISO: "2027-01-16", time: "08:00" }
  ]
});

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  db.data = { a: TEAM_DOC() }; db.index = []; db.plans = {}; db.pages = {};
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function load({ authOn = true } = {}) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  const [main, add, page] = await Promise.all([import("@/app/api/session-plan/route"), import("@/app/api/session-plan/add/route"), import("@/app/api/session-plan/page/route")]);
  return { main, add, page };
}
function session(role = "coach", extra = {}) {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "A", role, ...(role === "parent" ? { playerId: "p1", playerName: "Sam" } : {}), ...extra }] });
  teamBySlug.mockReturnValue({ slug: "a", name: "A" });
}
const URL0 = "https://x.test/api/session-plan";
const get = (q = "") => fakeRequest({ url: URL0 + q });
const post = (body) => fakeRequest({ url: URL0, body });

// Add a plan and all its pages, as the Add a plan sheet does.
async function addPlan(r, plan = WEEK1) {
  const res = await r.add.POST(post({ plan }));
  const { id, pages } = await res.json();
  for (let n = 1; n <= pages; n++) await r.page.POST(post({ id, n, type: "image/jpeg", w: 1600, h: 900, data: JPEG }));
  return id;
}

describe("adding a plan", () => {
  it("add, then its pages, then it is listed", async () => {
    session();
    const r = await load();
    const res = await r.add.POST(post({ plan: { ...WEEK1, hack: true } }));
    expect(res.status).toBe(200);
    const { id, pages } = await res.json();
    expect(id).toMatch(/^p[0-9a-f]{12}$/);
    expect(pages).toBe(5);
    expect(db.plans[id]).toEqual(WEEK1); // through sanitizePlan: the unknown key is gone
    // Not listed, and not opened, until every page has arrived.
    expect((await (await r.main.GET(get())).json()).plans).toEqual([]);
    expect((await r.main.GET(get("?id=" + id))).status).toBe(404);
    for (let n = 1; n <= 5; n++) {
      const pr = await r.page.POST(post({ id, n, type: "image/jpeg", w: 1600, h: 900, data: JPEG }));
      expect(pr.status).toBe(200);
      expect((await pr.json()).listed).toBe(n === 5);
    }
    const { plans } = await (await r.main.GET(get())).json();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ id, title: "Cycle 1 · Week 1", weekOf: "2027-01-11", ages: "U9–U12", writtenFor: 12, pages: 5, skill: "Passing & receiving", principle: "Forward passing", addedBy: "coach@a.com" });
    expect(plans[0].have).toBeUndefined();
    expect(plans[0].sessions.map((s) => [s.n, s.title, s.mins, s.blocks.length])).toEqual([[1, "Passing & receiving to play forward", 75, 3], [2, "Olympic Five, evasion & duels", 75, 4], [3, "Game day · Use it", 75, 4]]);
    const one = await (await r.main.GET(get("?id=" + id))).json();
    expect(one.plan).toEqual({ ...WEEK1, id });
  });

  it("refuses what isn't a plan, and a plan already in the library", async () => {
    session();
    const r = await load();
    expect((await r.add.POST(post({ plan: { title: "x" } }))).status).toBe(400);
    expect((await r.add.POST(post({}))).status).toBe(400);
    await addPlan(r);
    const again = await r.add.POST(post({ plan: WEEK1 }));
    expect(again.status).toBe(409);
    expect((await again.json()).error).toBe("Cycle 1 · Week 1 is already in the library.");
  });

  it("an add that was never finished is replaced by the next one", async () => {
    session();
    const r = await load();
    const first = (await (await r.add.POST(post({ plan: WEEK1 }))).json()).id;
    await r.page.POST(post({ id: first, n: 1, type: "image/jpeg", w: 1600, h: 900, data: JPEG }));
    const id = await addPlan(r);
    expect(id).not.toBe(first);
    expect(db.plans[first]).toBeUndefined();
    expect(db.pages[`${first}:1`]).toBeUndefined();
    expect(db.index.map((p) => p.id)).toEqual([id]);
  });

  it("a page must be a JPEG of a sensible size, for a page the plan has", async () => {
    session();
    const r = await load();
    const { id } = await (await r.add.POST(post({ plan: WEEK1 }))).json();
    const page = { id, n: 1, type: "image/jpeg", w: 1600, h: 900, data: JPEG };
    for (const bad of [{ type: "image/png" }, { data: "PHN2Zz4=" }, { data: JPEG + "!" }, { data: "/9j/" + "A".repeat(500_000) }, { w: 0 }, { h: 99999 }, { id: "../x" }]) {
      expect((await r.page.POST(post({ ...page, ...bad }))).status).toBe(400);
    }
    expect((await r.page.POST(post({ ...page, n: 6 }))).status).toBe(404);
    expect((await r.page.POST(post({ ...page, id: "p000000000000" }))).status).toBe(404);
    expect(Object.keys(db.pages)).toEqual([]);
  });
});

describe("a page as it was sent", () => {
  it("comes back as the picture's bytes, kept for good by the phone", async () => {
    session();
    const r = await load();
    const id = await addPlan(r);
    const res = await r.page.GET(get(`/page?id=${id}&n=2`));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
    expect(res.headers.get("X-Page-Width")).toBe("1600");
    expect(Buffer.from(await res.arrayBuffer()).toString("base64")).toBe(JPEG);
  });

  it("404 for a page or a plan that isn't there", async () => {
    session();
    const r = await load();
    const id = await addPlan(r);
    expect((await r.page.GET(get(`/page?id=${id}&n=6`))).status).toBe(404);
    expect((await r.page.GET(get(`/page?id=${id}&n=x`))).status).toBe(404);
    expect((await r.page.GET(get("/page?id=p000000000000&n=1"))).status).toBe(404);
  });
});

describe("a plan on a training", () => {
  it("attach and detach change that training's plans and nothing else in the document", async () => {
    session();
    const r = await load();
    const id = await addPlan(r);
    const before = TEAM_DOC();
    const res = await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 2 }));
    expect(res.status).toBe(200);
    expect((await res.json()).plans).toEqual({ "2027-01-12": { plan: id, session: 2 } });
    const after = db.data.a;
    expect(after.sessions[0].plans).toEqual({ "2027-01-12": { plan: id, session: 2 } });
    const { plans, ...rest } = after.sessions[0];
    expect({ ...after, sessions: [rest, after.sessions[1]] }).toEqual(before);

    // A second week, and the one-off training, each sit beside it.
    await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-19", plan: id, session: 1 }));
    await r.main.POST(post({ action: "attach", sessionId: "once", occ: "2027-01-16", plan: id, session: 3 }));
    expect(Object.keys(db.data.a.sessions[0].plans)).toEqual(["2027-01-12", "2027-01-19"]);
    expect(db.data.a.sessions[1].plans).toEqual({ "2027-01-16": { plan: id, session: 3 } });

    const off = await r.main.POST(post({ action: "detach", sessionId: "tue", occ: "2027-01-12" }));
    expect(off.status).toBe(200);
    expect(db.data.a.sessions[0].plans).toEqual({ "2027-01-19": { plan: id, session: 1 } });
    expect(db.data.a.sessions[0].availability).toEqual(before.sessions[0].availability);
    expect(db.data.a.fixtures).toEqual(before.fixtures);
  });

  it("404 for a training, a date, a plan or a session number that doesn't exist", async () => {
    session();
    const r = await load();
    const id = await addPlan(r);
    const ok = { action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 };
    for (const bad of [{ sessionId: "nope" }, { plan: "p000000000000" }, { session: 9 }, { occ: "2027-01-13" }, { sessionId: "once", occ: "2027-01-12" }]) {
      expect((await r.main.POST(post({ ...ok, ...bad }))).status).toBe(404);
    }
    for (const bad of [{ action: "groups" }, { occ: "12 Jan" }, { occ: "2027-02-30" }, { session: "1" }, { sessionId: "" }]) {
      expect((await r.main.POST(post({ ...ok, ...bad }))).status).toBe(400);
    }
    expect(db.data.a).toEqual(TEAM_DOC());
  });

  it("a plan still being added can't be put on a training", async () => {
    session();
    const r = await load();
    const { id } = await (await r.add.POST(post({ plan: WEEK1 }))).json();
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(404);
  });
});

describe("deleting a plan", () => {
  it("takes the plan, its pages and its row, and leaves the others", async () => {
    session();
    const r = await load();
    const id = await addPlan(r);
    const other = await addPlan(r, WEEK2);
    const res = await r.main.DELETE(get("?id=" + id));
    expect(res.status).toBe(200);
    expect(db.plans[id]).toBeUndefined();
    expect(Object.keys(db.pages).filter((k) => k.startsWith(id))).toEqual([]);
    expect(Object.keys(db.pages).filter((k) => k.startsWith(other))).toHaveLength(5);
    expect((await (await r.main.GET(get())).json()).plans.map((p) => p.id)).toEqual([other]);
    expect((await r.main.DELETE(get("?id=" + id))).status).toBe(404);
    expect((await r.main.DELETE(get("?id=nope"))).status).toBe(404);
  });
});

describe("who may use them", () => {
  it("a parent, a view-only login and a club admin get 403 on every route", async () => {
    const r = await load();
    session();
    const id = await addPlan(r);
    for (const who of [["parent"], ["viewer"], ["viewer", { clubAdmin: true }]]) {
      session(...who);
      const calls = [
        r.main.GET(get()), r.main.GET(get("?id=" + id)), r.page.GET(get(`/page?id=${id}&n=1`)),
        r.add.POST(post({ plan: WEEK2 })), r.page.POST(post({ id, n: 1, type: "image/jpeg", w: 1600, h: 900, data: JPEG })),
        r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 })),
        r.main.POST(post({ action: "detach", sessionId: "tue", occ: "2027-01-12" })), r.main.DELETE(get("?id=" + id))
      ];
      for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
    }
    expect(db.index).toHaveLength(1);
    expect(db.data.a).toEqual(TEAM_DOC());
  });

  it("a coach on a team with Session plans off is refused, and told why", async () => {
    const r = await load();
    session();
    const id = await addPlan(r);
    db.data.a.team.features = {};
    const res = await r.main.GET(get());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Session plans aren't switched on for this team.");
    expect((await r.page.GET(get(`/page?id=${id}&n=1`))).status).toBe(403);
    expect((await r.add.POST(post({ plan: WEEK2 }))).status).toBe(403);
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(403);
    expect((await r.main.DELETE(get("?id=" + id))).status).toBe(403);
  });

  it("a super admin viewing as someone can read but not write", async () => {
    const r = await load();
    session();
    const id = await addPlan(r);
    viewingAs.mockReturnValue("coach@a.com");
    expect((await r.main.GET(get())).status).toBe(200);
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(403);
    expect((await r.add.POST(post({ plan: WEEK2 }))).status).toBe(403);
    expect((await r.main.DELETE(get("?id=" + id))).status).toBe(403);
  });

  it("nobody signed in gets 401", async () => {
    const r = await load();
    auth.mockResolvedValue(null);
    expect((await r.main.GET(get())).status).toBe(401);
  });

  it("team-code mode, with no roles, behaves as /api/plan does: anyone with the code", async () => {
    teamFromCookieHeader.mockResolvedValue({ slug: "a", name: "A" });
    const r = await load({ authOn: false });
    const id = await addPlan(r);
    expect((await (await r.main.GET(get())).json()).plans).toHaveLength(1);
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(200);
  });
});
