import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/club-look: a club's logo and kit colours, written to every team of the
// club by the site's admin or the club's own admin, and to no other club's.
const { auth, getClubAccess, getData, setData, getStoredTeams } = vi.hoisted(() => ({
  auth: vi.fn(), getClubAccess: vi.fn(), getData: vi.fn(), setData: vi.fn(), getStoredTeams: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getClubAccess, getData, setData, getStoredTeams, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));

const KEYS = ["AUTH_SECRET", "ADMIN_EMAILS", "CLUB_ADMIN_EMAILS", "TEAMS"];
let saved, docs;
const load = async () => { vi.resetModules(); return import("@/app/api/club-look/route"); };
const as = (email) => auth.mockResolvedValue({ user: { email } });
beforeEach(() => {
  vi.clearAllMocks();
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.ADMIN_EMAILS = "boss@site.com";
  process.env.TEAMS = JSON.stringify([{ slug: "a", name: "A", password: "pa", coachEmails: ["coach@river.com"] }, { slug: "b", name: "B", password: "pb" }, { slug: "c", name: "C", password: "pc", coachEmails: ["coach@hill.com"] }]);
  docs = {
    a: { team: { name: "A", club: "Riverside FC", kit: { home: "sky" }, strip: "Red" }, players: [{ id: "p1" }] },
    b: { team: { name: "B", club: "Riverside FC", strip: "Blue" }, players: [] },
    c: { team: { name: "C", club: "Hilltop FC", kit: { home: "green" } }, players: [] }
  };
  getData.mockImplementation(async (slug) => docs[slug] || null);
  setData.mockImplementation(async (slug, d) => { docs[slug] = d; });
  getStoredTeams.mockResolvedValue([]);
  getClubAccess.mockResolvedValue({ clubAdmins: ["rita@riverside.com"], adminClubs: { "rita@riverside.com": "Riverside FC" } });
});
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe("/api/club-look", () => {
  it("is for admins: nobody signed out, no coach or parent", async () => {
    const { GET, POST } = await load();
    auth.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    as("coach@a.com");
    expect((await GET()).status).toBe(403);
    expect((await POST(fakeRequest({ body: { club: "Riverside FC", kit: { home: "navy" } } }))).status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });

  it("shows the site's admin every club, and says when a club's teams don't match yet", async () => {
    as("boss@site.com");
    const { GET } = await load();
    const { clubs } = await (await GET()).json();
    expect(clubs.map((c) => [c.name, c.teams, c.mixed])).toEqual([["Hilltop FC", 1, false], ["Riverside FC", 2, true]]);
    expect(clubs[1].kit).toEqual({ home: "sky" });
  });

  it("a club admin sees and saves only their own club; every team of it gets the look and keeps the rest", async () => {
    as("rita@riverside.com");
    const { GET, POST } = await load();
    expect((await (await GET()).json()).clubs.map((c) => c.name)).toEqual(["Riverside FC"]);
    expect((await POST(fakeRequest({ body: { club: "Hilltop FC", kit: { home: "navy" } } }))).status).toBe(404);
    expect(setData).not.toHaveBeenCalled();

    const res = await POST(fakeRequest({ body: { club: "Riverside FC", logo: "", kit: { home: "navy", away: "white", other: "x" } } }));
    expect(await res.json()).toEqual({ ok: true, teams: 2 });
    expect(docs.a.team).toMatchObject({ name: "A", club: "Riverside FC", strip: "Red", kit: { home: "navy", away: "white" }, logoFill: 1 });
    expect(docs.b.team).toMatchObject({ strip: "Blue", kit: { home: "navy", away: "white" } });
    expect(docs.a.players).toEqual([{ id: "p1" }]);
    expect(docs.c.team.kit).toEqual({ home: "green" });
    expect((await (await GET()).json()).clubs[0].mixed).toBe(false);
  });

  it("a coach stands in where the club has no club admin: their own team's club, and not a club that has one", async () => {
    const { GET, POST } = await load();
    as("coach@river.com");
    expect((await GET()).status).toBe(403);
    as("coach@hill.com");
    expect((await (await GET()).json()).clubs.map((c) => [c.name, c.teams])).toEqual([["Hilltop FC", 1]]);
    expect((await POST(fakeRequest({ body: { club: "Riverside FC", kit: { home: "navy" } } }))).status).toBe(404);
    expect(await (await POST(fakeRequest({ body: { club: "Hilltop FC", kit: { home: "navy" } } }))).json()).toEqual({ ok: true, teams: 1 });
    expect(docs.c.team.kit).toEqual({ home: "navy" });
    expect(docs.a.team.kit).toEqual({ home: "sky" });
  });

  it("refuses a picture that is not a logo", async () => {
    as("boss@site.com");
    const { POST } = await load();
    expect((await POST(fakeRequest({ body: { club: "Riverside FC", logo: "javascript:alert(1)", kit: {} } }))).status).toBe(400);
    expect(setData).not.toHaveBeenCalled();
  });
});
