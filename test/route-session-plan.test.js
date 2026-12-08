import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import path from "path";
import { fakeRequest } from "./helpers/fakeRequest";

// The session plan routes (app/api/session-plan): the site's library, a
// plan's pages, and the one narrow write that puts a plan on a training.
// Coaches only, on a team with Session plans switched on. The store is an
// in-memory stand-in with the real functions' names.
const { auth, db, who, claudeMessages, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), db: { data: {}, index: [], plans: {}, pages: {} }, who: { manager: false }, claudeMessages: vi.fn(),
  teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(), membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
const copy = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", () => ({
  getData: async (slug) => copy(db.data[slug]) ?? null,
  setData: async (slug, v) => { db.data[slug] = copy(v); },
  updateData: async (slug, change) => { const out = await change(copy(db.data[slug]) ?? null); if (out && out.write !== undefined) db.data[slug] = copy(out.write); return out; },
  getPlanIndex: async () => copy(db.index),
  setPlanIndex: async (v) => { db.index = copy(v); },
  getPlanDoc: async (id) => copy(db.plans[id]) ?? null,
  setPlanDoc: async (id, v) => { db.plans[id] = copy(v); },
  getPlanPage: async (id, n) => copy(db.pages[`${id}:${n}`]) ?? null,
  setPlanPage: async (id, n, v) => { db.pages[`${id}:${n}`] = copy(v); },
  deletePlanDoc: async (id, pages) => { delete db.plans[id]; for (let n = 1; n <= pages; n++) delete db.pages[`${id}:${n}`]; }
}));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
// Whoever is signed in looks after the club's plans when who.manager says so.
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs, isAdminEmail: () => false, isClubAdminEmail: async () => who.manager }));
vi.mock("@/lib/claude", () => ({ claudeMessages, replyText: (res) => res.text }));

const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8"));
const WEEK2 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week2.json"), "utf8"));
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
  db.data = { a: TEAM_DOC() }; db.index = []; db.plans = {}; db.pages = {}; who.manager = false;
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function load({ authOn = true } = {}) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  const [main, add, page, draft] = await Promise.all([import("@/app/api/session-plan/route"), import("@/app/api/session-plan/add/route"), import("@/app/api/session-plan/page/route"), import("@/app/api/session-plan/draft/route")]);
  return { main, add, page, draft };
}
function session(role = "coach", extra = {}, email = "coach@a.com") {
  who.manager = false;
  auth.mockResolvedValue({ user: { email } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", teamName: "A", role, ...(role === "parent" ? { playerId: "p1", playerName: "Sam" } : {}), ...extra }] });
  teamBySlug.mockReturnValue({ slug: "a", name: "A" });
}
// A club admin who also coaches the team.
const manager = () => { session("coach", {}, "td@club.com"); who.manager = true; };
const URL0 = "https://x.test/api/session-plan";
const get = (q = "") => fakeRequest({ url: URL0 + q });
const post = (body) => fakeRequest({ url: URL0, body });

// Add a club plan and all its pages, as whoever looks after the club's plans.
async function addPlan(r, plan = WEEK1) {
  const was = who.manager;
  who.manager = true;
  const res = await r.add.POST(post({ plan }));
  const { id, pages } = await res.json();
  for (let n = 1; n <= pages; n++) await r.page.POST(post({ id, n, type: "image/jpeg", w: 1600, h: 900, data: JPEG }));
  who.manager = was;
  return id;
}
// A coach's own: a PDF kept for reference, added by whoever is signed in.
const REF = { format: "footballmgr-session-plan", version: 1, title: "My rondo sheet", reference: true, source: { file: "rondo.pdf", pages: 2 }, focus: { skill: "Passing & receiving" } };
async function addOwn(r, plan = REF) {
  const res = await r.add.POST(post({ plan, owner: "coach" }));
  const { id, pages } = await res.json();
  for (let n = 1; n <= pages; n++) await r.page.POST(post({ id, n, type: "image/jpeg", w: 1600, h: 900, data: JPEG }));
  return id;
}

describe("adding a plan", () => {
  it("add, then its pages, then it is listed", async () => {
    manager();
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
    expect(plans[0]).toMatchObject({ id, title: "Cycle 1 · Week 1", weekOf: "2027-01-11", ages: "U9–U12", writtenFor: 12, pages: 5, skill: "Passing & receiving", principle: "Forward passing", addedBy: "td@club.com", owner: "club" });
    expect(plans[0].have).toBeUndefined();
    expect(plans[0].sessions.map((s) => [s.n, s.title, s.mins, s.blocks.length])).toEqual([[1, "Passing & receiving to play forward", 75, 3], [2, "Olympic Five, evasion & duels", 75, 4], [3, "Game day · Use it", 75, 4]]);
    const one = await (await r.main.GET(get("?id=" + id))).json();
    expect(one.plan).toEqual({ ...WEEK1, id, owner: "club" });
  });

  it("refuses what isn't a plan, and a plan already in the library", async () => {
    manager();
    const r = await load();
    expect((await r.add.POST(post({ plan: { title: "x" } }))).status).toBe(400);
    expect((await r.add.POST(post({}))).status).toBe(400);
    await addPlan(r);
    const again = await r.add.POST(post({ plan: WEEK1 }));
    expect(again.status).toBe(409);
    expect((await again.json()).error).toBe("Cycle 1 · Week 1 is already in the library.");
  });

  it("an add that was never finished is replaced by the next one", async () => {
    manager();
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
    manager();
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
    manager();
    const r = await load();
    const { id } = await (await r.add.POST(post({ plan: WEEK1 }))).json();
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(404);
  });
});

describe("deleting a plan", () => {
  it("takes the plan, its pages and its row, and leaves the others", async () => {
    manager();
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

describe("the club's plans are the club's", () => {
  it("a coach can use them but not add, hide or delete one", async () => {
    session();
    const r = await load();
    const id = await addPlan(r);
    const list = await (await r.main.GET(get())).json();
    expect(list.manage).toBe(false);
    expect(list.plans[0].mine).toBeUndefined();
    const add = await r.add.POST(post({ plan: WEEK2 }));
    expect(add.status).toBe(403);
    expect((await add.json()).error).toBe("Only a club admin can change the club's plans.");
    expect((await r.main.DELETE(get("?id=" + id))).status).toBe(403);
    expect((await r.main.POST(post({ action: "hide", id }))).status).toBe(403);
    expect((await r.main.GET(get("?manage=1"))).status).toBe(403);
    expect(db.index.map((p) => p.id)).toEqual([id]);
    expect(db.plans[id]).toEqual(WEEK1);
    // Still theirs to put on a training.
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(200);
  });

  it("a club admin with no team at all looks after them: list, hide, show, delete", async () => {
    const r = await load();
    session();
    const id = await addPlan(r);
    // No membership anywhere: /admin, not a team's page.
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    who.manager = true;
    expect((await (await r.main.GET(get("?manage=1"))).json()).plans.map((p) => [p.id, !!p.hidden])).toEqual([[id, false]]);
    expect((await r.main.POST(post({ action: "hide", id }))).status).toBe(200);
    expect((await (await r.main.GET(get("?manage=1"))).json()).plans.map((p) => [p.id, !!p.hidden])).toEqual([[id, true]]);
    expect(db.plans[id]).toEqual(WEEK1); // hidden, not deleted

    // Hidden from coaches: not listed, not opened, not put on a training.
    session();
    expect((await (await r.main.GET(get())).json()).plans).toEqual([]);
    expect((await r.main.GET(get("?id=" + id))).status).toBe(404);
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(404);

    who.manager = true;
    expect((await r.main.POST(post({ action: "show", id }))).status).toBe(200);
    expect(db.index[0].hidden).toBeUndefined();
    expect((await r.main.POST(post({ action: "hide", id: "p000000000000" }))).status).toBe(404);
    expect((await r.main.POST(post({ action: "hide", id: "nope" }))).status).toBe(400);
    membershipsForEmail.mockResolvedValue({ memberships: [] });
    expect((await r.main.DELETE(get("?id=" + id))).status).toBe(200);
    expect(db.index).toEqual([]);
  });

  it("a manager viewing as someone changes nothing", async () => {
    const r = await load();
    session();
    const id = await addPlan(r);
    who.manager = true;
    viewingAs.mockReturnValue("coach@a.com");
    expect((await r.main.POST(post({ action: "hide", id }))).status).toBe(403);
    expect((await r.add.POST(post({ plan: WEEK2 }))).status).toBe(403);
    expect(db.index[0].hidden).toBeUndefined();
  });
});

describe("a coach's own", () => {
  it("a PDF for reference: added by a coach, listed for every coach, and put on a training", async () => {
    session();
    const r = await load();
    const id = await addOwn(r);
    expect(db.plans[id]).toEqual({ format: "footballmgr-session-plan", version: 1, title: "My rondo sheet", reference: true, ages: "", kit: [],
      source: { file: "rondo.pdf", pages: 2 }, focus: { skill: "Passing & receiving", points: [] },
      sessions: [{ n: 1, kind: "Reference", title: "My rondo sheet", mins: 0, blocks: [] }] });
    const { plans } = await (await r.main.GET(get())).json();
    expect(plans[0]).toMatchObject({ id, owner: "coach", reference: true, pages: 2, skill: "Passing & receiving", addedBy: "coach@a.com", mine: true });
    expect((await (await r.main.GET(get("?id=" + id))).json()).plan.owner).toBe("coach");
    expect((await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }))).status).toBe(200);
    expect((await r.page.GET(get(`/page?id=${id}&n=2`))).status).toBe(200);
  });

  it("is deleted by the coach who added it, or a manager, and by no other coach", async () => {
    session();
    const r = await load();
    const id = await addOwn(r);
    session("coach", {}, "other@a.com");
    expect((await (await r.main.GET(get())).json()).plans[0].mine).toBeUndefined();
    const no = await r.main.DELETE(get("?id=" + id));
    expect(no.status).toBe(403);
    expect((await no.json()).error).toBe("Only the coach who added this plan can delete it.");
    session();
    expect((await r.main.DELETE(get("?id=" + id))).status).toBe(200);
    expect(db.plans[id]).toBeUndefined();
    expect(Object.keys(db.pages)).toEqual([]);

    const again = await addOwn(r);
    manager();
    expect((await r.main.DELETE(get("?id=" + again))).status).toBe(200);
  });

  it("a coach's plan with a club plan's title sits beside it, and a parent adds nothing", async () => {
    session();
    const r = await load();
    const club = await addPlan(r);
    const own = await addOwn(r, { ...REF, title: WEEK1.title });
    expect(db.index.map((p) => [p.id, p.owner])).toEqual([[club, "club"], [own, "coach"]]);
    session("parent");
    expect((await r.add.POST(post({ plan: REF, owner: "coach" }))).status).toBe(403);
  });
});

describe("the focus for the week", () => {
  it("is one of the club's, kept by the week's Monday, and nothing else in the document changes", async () => {
    session();
    const r = await load();
    await addPlan(r);
    await addPlan(r, WEEK2);
    const focus2 = db.index[1].skill;
    const res = await r.main.POST(post({ action: "focus", occ: "2027-01-14", focus: focus2 }));
    expect(res.status).toBe(200);
    expect((await res.json()).planFocus).toEqual({ "2027-01-11": focus2 });
    const { planFocus, ...rest } = db.data.a;
    expect(planFocus).toEqual({ "2027-01-11": focus2 });
    expect(rest).toEqual(TEAM_DOC());
    // Not one of the club's: refused. "" goes back to the club's own.
    expect((await r.main.POST(post({ action: "focus", occ: "2027-01-14", focus: "Juggling" }))).status).toBe(404);
    expect((await r.main.POST(post({ action: "focus", occ: "14 Jan", focus: focus2 }))).status).toBe(400);
    expect((await r.main.POST(post({ action: "focus", occ: "2027-01-17", focus: "" }))).status).toBe(200);
    expect(db.data.a.planFocus).toEqual({});
    session("parent");
    expect((await r.main.POST(post({ action: "focus", occ: "2027-01-14", focus: focus2 }))).status).toBe(403);
  });
});

describe("a session drafted from a coach's answers", () => {
  const ANSWERS = { focus: "Passing & receiving", players: 10, mins: 60, space: "Half a pitch", kit: ["Balls", "Cones"], level: "mixed", notes: "" };
  const block = (name, mins) => ({ tag: "Play", name, mins, area: "20 × 15m", players: "2 pitches of 3v2", markOut: "", rules: ["Play."], points: [{ word: "Scan", line: "Look before the ball comes." }], ask: "Where was the space?", easier: "Bigger area", harder: "Two touches" });
  let savedKey;
  beforeEach(() => { savedKey = process.env.ANTHROPIC_API_KEY; process.env.ANTHROPIC_API_KEY = "k"; });
  afterEach(() => { if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = savedKey; });

  it("sends the answers and the age group, never a player, and answers a plan that is not saved", async () => {
    session();
    const r = await load();
    claudeMessages.mockResolvedValue({ text: JSON.stringify({ title: "Find the free player", blocks: [block("Arrival game", 15), block("Rondo", 20), block("Game", 20)] }) });
    const res = await r.draft.POST(post({ answers: { ...ANSWERS, players: 10, extra: "x" } }));
    expect(res.status).toBe(200);
    const { plan } = await res.json();
    expect(plan.title).toBe("Find the free player");
    expect(plan.source.pages).toBe(0);
    expect(plan.focus.skill).toBe("Passing & receiving");
    // The last block takes up what is left of the hour.
    expect(plan.sessions[0].blocks.map((b) => [b.name, b.mins])).toEqual([["Arrival game", 15], ["Rondo", 20], ["Game", 25]]);
    expect(plan.sessions[0].mins).toBe(60);
    expect(plan.sessions[0].blocks[0].setup).toEqual([{ k: "Area", v: "20 × 15m" }, { k: "Players", v: "2 pitches of 3v2" }]);
    const sent = claudeMessages.mock.calls[0][0];
    const prompt = sent.messages[0].content;
    expect(prompt).toContain("Focus for the week: Passing & receiving");
    expect(prompt).toContain("Age group: U9");
    expect(prompt).toContain("Players expected: 10");
    expect(prompt).not.toContain("Sam");
    expect(sent.output_config.format.type).toBe("json_schema");
    expect(db.index).toEqual([]);
    expect(db.data.a).toEqual(TEAM_DOC());
  });

  it("refuses answers that aren't whole, a parent, and a site with no key; says so when the reply can't be used", async () => {
    session();
    const r = await load();
    expect((await r.draft.POST(post({ answers: { ...ANSWERS, players: 0 } }))).status).toBe(400);
    expect((await r.draft.POST(post({}))).status).toBe(400);
    claudeMessages.mockResolvedValue({ text: "not json" });
    expect((await r.draft.POST(post({ answers: ANSWERS }))).status).toBe(502);
    claudeMessages.mockRejectedValue(Object.assign(new Error("api 429"), { status: 429 }));
    expect((await (await r.draft.POST(post({ answers: ANSWERS }))).json()).error).toBe("The assistant is busy. Try again in a minute.");
    delete process.env.ANTHROPIC_API_KEY;
    expect((await r.draft.POST(post({ answers: ANSWERS }))).status).toBe(503);
    session("parent");
    expect((await r.draft.POST(post({ answers: ANSWERS }))).status).toBe(403);
    expect(claudeMessages).toHaveBeenCalledTimes(2);
  });
});

describe("a drafted session changed after it was kept", () => {
  const blockOf = (n, name, mins) => ({ n, tag: "Play", name, mins, setup: [{ k: "Area", v: "20 × 15m" }], rules: ["Play."] });
  const MINE = { format: "footballmgr-session-plan", version: 1, title: "Find the free player", ages: "U9", kit: [], source: { file: "", pages: 0 }, focus: { skill: "Passing & receiving" },
    sessions: [{ n: 1, kind: "Coach's own", title: "Find the free player", mins: 60, blocks: [blockOf(1, "Arrival game", 25), blockOf(2, "Rondo", 35)] }] };
  const edited = { ...MINE, title: "Find the free player 2", sessions: [{ ...MINE.sessions[0], title: "Find the free player 2", mins: 50, blocks: [blockOf(1, "Gates game", 20), blockOf(2, "Rondo", 30)] }] };
  const make = async (r) => (await (await r.add.POST(post({ plan: MINE, owner: "coach", made: "ai" }))).json()).id;

  it("the coach who added it saves over it: same id, so a training it is on shows the new lines", async () => {
    session();
    const r = await load();
    const id = await make(r);
    await r.main.POST(post({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: id, session: 1 }));
    expect((await (await r.main.GET(get("?id=" + id))).json()).plan.canEdit).toBe(true);
    const addedAt = db.index[0].addedAt;
    const res = await r.add.POST(post({ plan: { ...edited, hack: 1 }, owner: "coach", id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, pages: 0 });
    expect(db.index).toHaveLength(1);
    expect(db.index[0]).toMatchObject({ id, title: "Find the free player 2", owner: "coach", made: "ai", addedBy: "coach@a.com", addedAt });
    expect(db.index[0].sessions[0].blocks.map((b) => [b.name, b.mins])).toEqual([["Gates game", 20], ["Rondo", 30]]);
    expect(db.plans[id].sessions[0].blocks[0].name).toBe("Gates game");
    expect(db.plans[id].hack).toBeUndefined();
    expect(db.data.a.sessions[0].plans).toEqual({ "2027-01-12": { plan: id, session: 1 } });
    expect((await (await r.main.GET(get())).json()).plans).toHaveLength(1);
  });

  it("another coach cannot, a manager can, and a parent cannot", async () => {
    session();
    const r = await load();
    const id = await make(r);
    session("coach", {}, "other@a.com");
    expect((await (await r.main.GET(get("?id=" + id))).json()).plan.canEdit).toBeUndefined();
    const no = await r.add.POST(post({ plan: edited, owner: "coach", id }));
    expect(no.status).toBe(403);
    expect((await no.json()).error).toBe("Only the coach who added this session can change it.");
    expect(db.plans[id].title).toBe("Find the free player");
    session("parent");
    expect((await r.add.POST(post({ plan: edited, owner: "coach", id }))).status).toBe(403);
    manager();
    expect((await r.add.POST(post({ plan: edited, owner: "coach", id }))).status).toBe(200);
    expect(db.index[0].addedBy).toBe("coach@a.com"); // still the coach's
  });

  it("only a drafted session: never the club's plan, a reference PDF or a plan that isn't there", async () => {
    session();
    const r = await load();
    const club = await addPlan(r);
    const ref = await addOwn(r);
    who.manager = true;
    expect((await r.add.POST(post({ plan: edited, owner: "coach", id: club }))).status).toBe(404);
    expect((await r.add.POST(post({ plan: edited, owner: "club", id: club }))).status).toBe(400);
    expect((await r.add.POST(post({ plan: edited, owner: "coach", id: ref }))).status).toBe(400);
    expect((await r.add.POST(post({ plan: edited, owner: "coach", id: "p000000000000" }))).status).toBe(404);
    expect((await r.add.POST(post({ plan: edited, owner: "coach", id: 7 }))).status).toBe(400);
    expect(db.plans[club]).toEqual(WEEK1);
    expect(db.plans[ref].reference).toBe(true);
    for (const id of [club, ref]) expect((await (await r.main.GET(get("?id=" + id))).json()).plan.canEdit).toBeUndefined();
  });
});
