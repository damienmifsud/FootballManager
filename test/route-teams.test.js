import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";
import { defaultFormatForAgeGroup } from "@/lib/planner";

// /api/teams powers the /admin team wizard: create/edit/remove teams live,
// no env edits. Uses the REAL lib/teams merge (TEAMS env + mocked store) so
// uniqueness checks span both sources. Super admin and club admins only.
// A team has no code any more: one an older entry carries, or one a page still
// sends, is neither kept nor answered.
const { auth, getStoredTeams, setStoredTeams, getData, setData, deleteData, getClubAccess } = vi.hoisted(() => ({
  auth: vi.fn(), getStoredTeams: vi.fn(), setStoredTeams: vi.fn(), getData: vi.fn(), setData: vi.fn(), deleteData: vi.fn(), getClubAccess: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getStoredTeams, setStoredTeams, getData, setData, deleteData, getClubAccess, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData), updateStoredTeams: (await import("./storeStandIn.js")).updateVia(getStoredTeams, setStoredTeams), StoreBusyError: (await import("./storeStandIn.js")).StoreBusyError }));

const KEYS = ["AUTH_SECRET", "ADMIN_EMAILS", "CLUB_ADMIN_EMAILS", "TEAMS", "SITE_PASSWORD"];
let saved;
beforeEach(() => {
  vi.clearAllMocks();
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.TEAMS = JSON.stringify([{ slug: "env-a", name: "Env A", password: "code-a", calendarKey: "key-a", coachEmails: ["coach@a.com"] }]);
  getStoredTeams.mockResolvedValue([]);
  setStoredTeams.mockResolvedValue();
  getData.mockResolvedValue(null);
  setData.mockResolvedValue();
  getClubAccess.mockResolvedValue({});
});
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

async function loadRoute({ authOn = true, admin = "boss@dam.fund" } = {}) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  if (admin) process.env.ADMIN_EMAILS = admin;
  vi.resetModules();
  return import("@/app/api/teams/route");
}
const asAdmin = async () => {
  const route = await loadRoute();
  auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
  return route;
};

describe("gates", () => {
  it("401s signed-out, 403s non-admins", async () => {
    const { GET } = await loadRoute();
    auth.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    auth.mockResolvedValue({ user: { email: "parent@a.com" } });
    expect((await GET()).status).toBe(403);
  });
});

// A coach reaches this from their team's Settings (Fixtures): their own team
// alone, and of it only where its fixtures come from.
describe("a coach sets up their own team's fixtures and nothing else", () => {
  // `signedUp`: the club has a club admin, so the coach has the fixtures alone.
  const asCoach = async ({ signedUp = true } = {}) => {
    if (signedUp) process.env.CLUB_ADMIN_EMAILS = "club@club.com"; else delete process.env.CLUB_ADMIN_EMAILS;
    process.env.TEAMS = JSON.stringify([
      { slug: "env-a", name: "Env A", calendarKey: "key-a", coachEmails: ["coach@a.com"] },
      { slug: "env-b", name: "Env B", calendarKey: "key-b", coachEmails: ["other@b.com"] }
    ]);
    const route = await loadRoute();
    auth.mockResolvedValue({ user: { email: "coach@a.com" } });
    return route;
  };

  it("lists only the team they coach, without its calendar key", async () => {
    const { GET } = await asCoach();
    const j = await (await GET()).json();
    expect(j.teams.map((t) => t.slug)).toEqual(["env-a"]);
    expect(j.teams[0].calendarKey).toBeUndefined();
  });

  it("can change where their team's fixtures come from", async () => {
    const { PATCH } = await asCoach();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", seasonName: "FQ Season" } }));
    expect(res.status).toBe(200);
    expect(setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "env-a").seasonName).toBe("FQ Season");
  });

  it("can't change anything else of their team, change another team, or create one", async () => {
    const { PATCH, POST, DELETE } = await asCoach();
    for (const body of [{ name: "Renamed" }, { features: { fruit: false } }, { coachEmails: ["me@x.com"] }, { club: "Other FC" }, { rotateCalendarKey: true }, { calendarKey: "mine" }]) {
      const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", ...body } }));
      expect(res.status, JSON.stringify(body)).toBe(403);
    }
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-b", seasonName: "Mine now" } }))).status).toBe(404);
    expect((await POST(fakeRequest({ body: { name: "My own team" } }))).status).toBe(403);
    expect((await DELETE(fakeRequest({ body: { slug: "env-a" } }))).status).toBe(403);
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });
});

// Before a club comes on board there is no club admin: the coach of a team
// stands in for one, for their own team and no other.
describe("a coach whose club has no club admin has the club admin's part for their own team", () => {
  it("can change the team's details and features, never its calendar key, another team, or the list of teams", async () => {
    process.env.CLUB_ADMIN_EMAILS = "";
    process.env.TEAMS = JSON.stringify([]);
    getStoredTeams.mockResolvedValue([
      { slug: "new-a", name: "New A", calendarKey: "key-a", coachEmails: ["coach@a.com"] },
      { slug: "new-b", name: "New B", calendarKey: "key-b", coachEmails: ["other@b.com"] }
    ]);
    const { PATCH, POST, DELETE } = await loadRoute();
    auth.mockResolvedValue({ user: { email: "coach@a.com" } });
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "new-a", name: "Renamed", calendarKey: "mine" } }))).status).toBe(200);
    const kept = setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "new-a");
    expect(kept.name).toBe("Renamed");
    expect(kept.calendarKey).toBe("key-a");
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "new-b", name: "Mine now" } }))).status).toBe(404);
    expect((await POST(fakeRequest({ body: { name: "My own team" } }))).status).toBe(403);
    expect((await DELETE(fakeRequest({ body: { slug: "new-a" } }))).status).toBe(403);
    expect(setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "new-b").name).toBe("New B");
  });
});

describe("viewing as someone is read only here too", () => {
  it("the super admin's save and new team are refused while viewing as someone", async () => {
    const { PATCH, POST } = await asAdmin();
    const viewing = (body) => fakeRequest({ body, cookies: { view_as: "mum@example.com" } });
    expect((await PATCH(viewing({ changedOnly: true, slug: "env-a", seasonName: "X" }))).status).toBe(403);
    expect((await POST(viewing({ name: "New while viewing" }))).status).toBe(403);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });
});

describe("club admins can run the wizard but not delete", () => {
  const asClubAdmin = async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    const route = await loadRoute();
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    return route;
  };
  afterEach(() => { delete process.env.CLUB_ADMIN_EMAILS; });

  it("a CLUB_ADMIN_EMAILS email can list, create and edit teams", async () => {
    const { GET, POST, PATCH } = await asClubAdmin();
    expect((await GET()).status).toBe(200);
    const created = await POST(fakeRequest({ body: { name: "Club Made", password: "made-code" } }));
    expect(created.status).toBe(200);
    expect(setStoredTeams).toHaveBeenCalled();
    getStoredTeams.mockResolvedValue([{ slug: "club-made", name: "Club Made", password: "made-code", calendarKey: "k" }]);
    const edited = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "club-made", name: "Club Made 2" } }));
    expect(edited.status).toBe(200);
  });

  it("a club admin added in the stored access doc works the same", async () => {
    getClubAccess.mockResolvedValue({ clubAdmins: ["TD2@club.com"] });
    const { GET } = await loadRoute();
    auth.mockResolvedValue({ user: { email: "td2@club.com" } });
    expect((await GET()).status).toBe(200);
  });

  it("deleting a team stays super-admin only", async () => {
    const { DELETE } = await asClubAdmin();
    getStoredTeams.mockResolvedValue([{ slug: "club-made", name: "Club Made", password: "made-code", calendarKey: "k" }]);
    const res = await DELETE(fakeRequest({ body: { slug: "club-made" } }));
    expect(res.status).toBe(403);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });
});

// A club admin given a club (the access doc's adminClubs) runs that club's
// teams and no others: the list, a team's logo, a new team and an edit.
describe("a club admin runs their own club's teams only", () => {
  const TEAMS = [
    { slug: "river-u9", name: "Riverside U9", calendarKey: "k1" },
    { slug: "hill-u9", name: "Hillside U9", calendarKey: "k2" }
  ];
  const DOCS = { "river-u9": { team: { club: "Riverside FC", logo: "data:image/png;base64,AAAA" } }, "hill-u9": { team: { club: "Hillside FC", logo: "data:image/png;base64,BBBB" } } };
  const asRiverside = async () => {
    process.env.TEAMS = "[]";
    getClubAccess.mockResolvedValue({ clubAdmins: ["td@club.com"], adminClubs: { "td@club.com": "Riverside FC" } });
    getStoredTeams.mockResolvedValue(TEAMS);
    getData.mockImplementation(async (slug) => DOCS[slug] || null);
    const route = await loadRoute();
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    return route;
  };

  it("lists only their club's teams, and says which club that is", async () => {
    const { GET } = await asRiverside();
    const j = await (await GET()).json();
    expect(j.teams.map((t) => t.slug)).toEqual(["river-u9"]);
    expect(j.club).toBe("Riverside FC");
  });

  it("the super admin still lists every club's teams", async () => {
    await asRiverside();
    const { GET } = await loadRoute();
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    const j = await (await GET()).json();
    expect(j.teams.map((t) => t.slug)).toEqual(["river-u9", "hill-u9"]);
    expect(j.club).toBeUndefined();
  });

  it("another club's logo is answered as a team that isn't there", async () => {
    const { GET } = await asRiverside();
    expect((await GET(fakeRequest({ url: "http://x/api/teams?logo=river-u9" }))).status).toBe(200);
    expect((await GET(fakeRequest({ url: "http://x/api/teams?logo=hill-u9" }))).status).toBe(404);
  });

  it("a new team is made in their club, whatever club was sent", async () => {
    const { POST } = await asRiverside();
    const res = await POST(fakeRequest({ body: { name: "Riverside U10", club: "Hillside FC" } }));
    expect(res.status).toBe(200);
    const doc = setData.mock.calls.find(([slug]) => slug === "riverside-u10")?.[1];
    expect(doc.team.club).toBe("Riverside FC");
    // It starts with the club's logo, as its other team has it.
    expect(doc.team.logo).toBe("data:image/png;base64,AAAA");
  });

  it("can edit their own club's team but not another club's, and can't move a team to another club", async () => {
    const { PATCH } = await asRiverside();
    const other = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "hill-u9", name: "Taken over" } }));
    expect(other.status).toBe(404);
    expect(setStoredTeams).not.toHaveBeenCalled();
    setData.mockClear();
    const own = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "river-u9", division: "Div 2", club: "Hillside FC" } }));
    expect(own.status).toBe(200);
    for (const [, doc] of setData.mock.calls) expect(doc.team.club).toBe("Riverside FC");
  });
});


// Suggest (the AI lineup, which the site's owner pays for), the team code and
// the calendar key are the super admin's: a club admin's save never changes
// them, and a club admin's list never shows the code, the key or the coach PIN.
describe("club admins: Suggest and the calendar key stay the super admin's", () => {
  const asClubAdmin = async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    const route = await loadRoute();
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    return route;
  };
  const stored = () => getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
  const ASKS_FOR_SUGGEST = { name: "Club Made", features: { suggest: true, jerseyDuty: true, focus: false }, suggestCoaches: ["Dee@A.com"] };

  it("a club admin's new team starts with Suggest off and nobody ticked for it; its other features are as sent", async () => {
    const { POST } = await asClubAdmin();
    const res = await POST(fakeRequest({ body: ASKS_FOR_SUGGEST }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.features).toEqual({ fruitDuty: true, jerseyDuty: true, gkDuty: true, focus: false, suggest: false, sessionPlans: false, unityTrophy: false });
    expect(doc.team.suggestCoaches).toEqual([]);
  });

  it("the super admin's new team keeps Suggest on, with the coaches ticked for it", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: ASKS_FOR_SUGGEST }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.features).toEqual({ fruitDuty: true, jerseyDuty: true, gkDuty: true, focus: false, suggest: true, sessionPlans: false, unityTrophy: false });
    expect(doc.team.suggestCoaches).toEqual(["dee@a.com"]);
  });

  it("a club admin's edit leaves Suggest and its coaches as they were: on stays on, off stays off", async () => {
    stored();
    getData.mockResolvedValue({ team: { name: "Wiz B", features: { suggest: true, gkDuty: true }, suggestCoaches: ["dee@a.com"] }, players: [{ id: "p1" }] });
    const { PATCH } = await asClubAdmin();
    let res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", features: { suggest: false, gkDuty: false }, suggestCoaches: [] } }));
    expect(res.status).toBe(200);
    expect((await res.json()).docUpdated).toBe(true);
    let team = setData.mock.calls[0][1].team;
    // The other switches are the club admin's to change.
    expect(team.features).toEqual({ fruitDuty: true, jerseyDuty: false, gkDuty: false, focus: true, suggest: true, sessionPlans: false, unityTrophy: false });
    expect(team.suggestCoaches).toEqual(["dee@a.com"]);
    expect(setData.mock.calls[0][1].players).toEqual([{ id: "p1" }]);

    setData.mockClear();
    getData.mockResolvedValue({ team: { name: "Wiz B" }, players: [] });
    res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", features: { suggest: true }, suggestCoaches: ["td@club.com"] } }));
    expect(res.status).toBe(200);
    team = setData.mock.calls[0][1].team;
    expect(team.features.suggest).toBe(false);
    expect(team).not.toHaveProperty("suggestCoaches");
  });

  it("a club admin's edit can't change the calendar key, or rotate it; the super admin's can", async () => {
    stored();
    const { PATCH } = await asClubAdmin();
    // Even a key another team has is simply left out.
    for (const change of [{ calendarKey: "new-key" }, { calendarKey: "key-a" }, { rotateCalendarKey: true }, { calendarKey: "new-key", rotateCalendarKey: true }]) {
      setStoredTeams.mockClear();
      const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ...change } }));
      expect(res.status, JSON.stringify(change)).toBe(200);
      expect(setStoredTeams.mock.calls[0][0][0], JSON.stringify(change)).toMatchObject({ slug: "wiz-b", calendarKey: "key-b" });
    }

    setStoredTeams.mockClear();
    const { PATCH: superPatch } = await asAdmin();
    expect((await superPatch(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", calendarKey: "new-key" } }))).status).toBe(200);
    expect(setStoredTeams.mock.calls[0][0][0]).toMatchObject({ calendarKey: "new-key" });
  });

  // Teams had a shared code once, and a coach PIN. Neither opens anything now,
  // and neither is kept or sent: an edit of a team that still carries a code
  // saves it without, whoever makes the edit and whatever the page sends.
  it("a team code is never taken, kept or answered: an edit drops the one an older team carries", async () => {
    for (const as of [asClubAdmin, asAdmin]) {
      stored();
      setStoredTeams.mockClear();
      const { PATCH, POST } = await as();
      const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", password: "new-code" } }));
      expect(res.status).toBe(200);
      expect(JSON.stringify(await res.json())).not.toMatch(/new-code|code-b/);
      const kept = setStoredTeams.mock.calls[0][0].find((t) => t.slug === "wiz-b");
      expect(kept).toMatchObject({ slug: "wiz-b", calendarKey: "key-b" });
      expect(kept).not.toHaveProperty("password");
      // A new team has none either, sent or not, and one another team once had is no clash.
      for (const [name, body] of [["Made One", {}], ["Made Two", { password: "my-own-code" }], ["Made Three", { password: "code-a" }], ["Made Four", { password: "ab" }]]) {
        const made = await POST(fakeRequest({ body: { name, ...body } }));
        expect(made.status, name).toBe(200);
        expect((await made.json()).team, name).not.toHaveProperty("password");
        expect(setStoredTeams.mock.calls.at(-1)[0].find((t) => t.name === name), name).not.toHaveProperty("password");
      }
    }
  });

  it("GET leaves out every team's calendar key for a club admin; the super admin sees it. Nobody is sent a team code or a coach PIN", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", coachPin: "2468" }, players: [] } : null));
    const club = await (await (await asClubAdmin()).GET()).json();
    expect(club.teams.map((t) => t.slug).sort()).toEqual(["env-a", "wiz-b"]);
    for (const t of club.teams) {
      for (const key of ["password", "calendarKey", "coachPin"]) expect(t, `${t.slug} ${key}`).not.toHaveProperty(key);
    }
    expect(JSON.stringify(club)).not.toMatch(/code-a|key-a|code-b|key-b|2468/);
    // Everything else is listed as before.
    const clubBySlug = Object.fromEntries(club.teams.map((t) => [t.slug, t]));
    expect(clubBySlug["env-a"]).toMatchObject({ name: "Env A", source: "env", coachEmails: ["coach@a.com"] });
    expect(clubBySlug["wiz-b"]).toMatchObject({ name: "Wiz B", source: "stored", hasData: true });

    const owner = await (await (await asAdmin()).GET()).json();
    const bySlug = Object.fromEntries(owner.teams.map((t) => [t.slug, t]));
    expect(bySlug["env-a"]).toMatchObject({ calendarKey: "key-a" });
    expect(bySlug["wiz-b"]).toMatchObject({ calendarKey: "key-b" });
    for (const t of owner.teams) for (const key of ["password", "coachPin"]) expect(t, `${t.slug} ${key}`).not.toHaveProperty(key);
    expect(JSON.stringify(owner)).not.toMatch(/code-a|code-b|2468/);
  });

  it("a club admin's new team is answered without its calendar key", async () => {
    const { POST } = await asClubAdmin();
    const made = await POST(fakeRequest({ body: { name: "Club Made" } }));
    expect(made.status).toBe(200);
    const madeBody = await made.json();
    // The new team still gets a key of its own: it is stored, not sent back.
    const kept = setStoredTeams.mock.calls[0][0].find((t) => t.slug === "club-made");
    expect(kept.calendarKey).toMatch(/^[0-9a-f]{32}$/);
    expect(madeBody.team).toMatchObject({ slug: "club-made", name: "Club Made" });
    expect(madeBody.team).not.toHaveProperty("password");
    expect(madeBody.team).not.toHaveProperty("calendarKey");
  });

  it("a club admin's new team never takes a calendar key they send, nor is told whether another team has it", async () => {
    const { POST } = await asClubAdmin();
    for (const [name, calendarKey] of [["Kids U9", "u9"], ["Kids U10", "key-a"]]) {
      const made = await POST(fakeRequest({ body: { name, calendarKey } }));
      expect(made.status, calendarKey).toBe(200);
      const kept = setStoredTeams.mock.calls.at(-1)[0].find((t) => t.name === name);
      expect(kept.calendarKey).toMatch(/^[0-9a-f]{32}$/);
    }
    // The super admin's is taken as sent.
    const { POST: superPost } = await asAdmin();
    await superPost(fakeRequest({ body: { name: "Owner Made", calendarKey: "owner-key" } }));
    expect(setStoredTeams.mock.calls.at(-1)[0].find((t) => t.name === "Owner Made").calendarKey).toBe("owner-key");
  });

  it("a club admin's edit of any team is answered without its code or calendar key", async () => {
    stored();
    const { PATCH } = await asClubAdmin();
    const edited = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", division: "K1" } }));
    expect(edited.status).toBe(200);
    const editedBody = await edited.json();
    expect(editedBody.team).toMatchObject({ slug: "wiz-b", name: "Wiz B" });
    expect(JSON.stringify(editedBody)).not.toMatch(/code-b|key-b/);
  });
});

describe("GET", () => {
  it("lists env and stored teams with source flags", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    const { GET } = await asAdmin();
    const body = await (await GET()).json();
    const bySlug = Object.fromEntries(body.teams.map((t) => [t.slug, t]));
    expect(bySlug["env-a"]).toMatchObject({ source: "env", calendarKey: "key-a", coachEmails: ["coach@a.com"] });
    expect(bySlug["wiz-b"]).toMatchObject({ source: "stored", calendarKey: "key-b" });
  });

  it("flags a team whose document couldn't be read, and only that one", async () => {
    // The wizard won't open its form: it would show the team's settings empty
    // and save the empties over the real ones.
    getStoredTeams.mockResolvedValue([
      { slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" },
      { slug: "wiz-c", name: "Wiz C", password: "code-c", calendarKey: "key-c" }
    ]);
    getData.mockImplementation(async (slug) => {
      if (slug === "wiz-b") throw new Error("store unavailable");
      if (slug === "wiz-c") return null; // a team with no document yet
      return { team: { name: "Env A", division: "K1 Central", staff: [{ role: "Head coach", name: "Byron" }] } };
    });
    const { GET } = await asAdmin();
    const res = await GET();
    expect(res.status).toBe(200);
    const bySlug = Object.fromEntries((await res.json()).teams.map((t) => [t.slug, t]));
    expect(bySlug["wiz-b"]).toMatchObject({ readFailed: true, hasData: false });
    for (const slug of ["env-a", "wiz-c"]) expect("readFailed" in bySlug[slug]).toBe(false);
    expect(bySlug["env-a"]).toMatchObject({ hasData: true, division: "K1 Central", staff: [{ role: "Head coach", name: "Byron" }] });
    expect(bySlug["wiz-c"]).toMatchObject({ hasData: false });
  });

  it("gives no list when the stored teams can't be read, rather than one without them", async () => {
    // Club admin has edited env-a, so it is stored: a list without the stored
    // teams would show it as its env copy, for an edit to be saved over.
    getStoredTeams.mockRejectedValue(new Error("store unavailable"));
    const { GET } = await asAdmin();
    const res = await GET();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("Couldn't load the teams. Try again.");
  });
});

describe("POST — create", () => {
  it("creates a team with derived slug, generated calendar key and a starter doc", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "Olympic FC U9 Wallabies Blue", ageGroup: "U9", password: "gold-roo-42", coachEmails: "Coach@B.com, junk" } }));
    expect(res.status).toBe(200);
    const { team } = await res.json();
    expect(team).toMatchObject({ slug: "olympic-fc-u9-wallabies-blue", name: "Olympic FC U9 Wallabies Blue", ageGroup: "U9", coachEmails: ["coach@b.com"] });
    expect(team.calendarKey).toMatch(/^[0-9a-f]{32}$/);
    expect(setStoredTeams).toHaveBeenCalledWith([team]);
    // Starter document seeded with the age-group match format (U9 -> 7v7).
    const [slug, doc] = setData.mock.calls[0];
    expect(slug).toBe(team.slug);
    expect(doc.team).toMatchObject({ name: team.name, ageGroup: "U9", matchFormat: expect.objectContaining({ playersOnField: 7 }) });
    expect(doc.players).toEqual([]);
  });

  it("a new team of an older age group starts with that age group's format: 9 a side at U12, 11 a side from U13", async () => {
    const { POST } = await asAdmin();
    const SEASON = { startISO: "2027-01-01", endISO: "2027-12-31" };
    for (const [ageGroup, format] of [
      ["U12", { gameLength: 60, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 }],
      ["U13", { gameLength: 60, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 }],
      ["U14", { gameLength: 60, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 }],
      ["U15", { gameLength: 80, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 }],
      ["U16", { gameLength: 80, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 }]
    ]) {
      // As the setup sends it: this year's season and a division.
      const res = await POST(fakeRequest({ body: { name: `Riverside ${ageGroup}`, ageGroup, season: SEASON, division: "FQA2" } }));
      expect(res.status, ageGroup).toBe(200);
      expect(setData.mock.calls.at(-1)[1].team, ageGroup).toMatchObject({ ageGroup, matchFormat: format, season: SEASON, division: "FQA2" });
    }
  });

  it("seeds an imported Majestri roster (sanitized) into the starter doc", async () => {
    const { POST } = await asAdmin();
    const players = [
      { name: "Spencer M.", number: 1, position: "MID", dob: "2018-03-12", parentName: "Damien Mifsud", parentContact: "0400123456", parentEmails: ["damien@dam.fund"], guardians: [{ name: "Damien Mifsud", email: "damien@dam.fund", mobile: "0400123456" }] },
      { name: "", parentEmails: ["junk"] } // dropped by the sanitizer
    ];
    const res = await POST(fakeRequest({ body: { name: "Wiz C", ageGroup: "U8", password: "gold-roo-77", players } }));
    expect(res.status).toBe(200);
    expect((await res.json()).playersImported).toBe(1);
    const [, doc] = setData.mock.calls[0];
    expect(doc.players).toHaveLength(1);
    expect(doc.players[0]).toMatchObject({ name: "Spencer M.", parentEmails: ["damien@dam.fund"], parentName: "Damien Mifsud" });
    expect(doc.players[0].id).toBeTruthy();
  });

  it("keeps each imported player's last name beside the short display name", async () => {
    const { POST } = await asAdmin();
    const players = [
      { name: "Leo K.", surname: "  Kelly ", number: 1, position: "MID" },
      { name: "Billie", surname: "", number: 2, position: "MID" }
    ];
    const res = await POST(fakeRequest({ body: { name: "Wiz D", ageGroup: "U9", password: "gold-roo-78", players } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.players.map((p) => [p.name, p.surname])).toEqual([["Leo K.", "Kelly"], ["Billie", undefined]]);
    expect("surname" in doc.players[1]).toBe(false);
  });

  it("seeds the training schedule, features, division and WhatsApp into the starter doc", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "Wiz D", ageGroup: "U8", password: "swift-roo-33",
      division: "Kangaroos K1 Central Hub", whatsapp: "https://chat.whatsapp.com/xyz",
      features: { jerseyDuty: true, focus: false },
      training: [{ weekday: 2, time: "17:00", endTime: "18:00", location: "Perry Park" }, { weekday: 9, time: "17:00" }]
    } }));
    expect(res.status).toBe(200);
    expect((await res.json()).trainingSeeded).toBe(1); // invalid row dropped
    const [, doc] = setData.mock.calls[0];
    expect(doc.team).toMatchObject({
      division: "Kangaroos K1 Central Hub",
      whatsapp: "https://chat.whatsapp.com/xyz",
      features: { fruitDuty: true, jerseyDuty: true, gkDuty: true, focus: false, suggest: false, sessionPlans: false, unityTrophy: false }
    });
    expect(doc.sessions).toHaveLength(1);
    expect(doc.sessions[0]).toMatchObject({ recur: "weekly", weekday: 2, time: "17:00", endTime: "18:00", location: "Perry Park", kind: "training" });
  });

  it("seeds logo and staff into the starter doc, and no coach PIN", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "Wiz E", password: "brave-boot-19",
      logo: "data:image/png;base64,AAA", coachPin: "2468",
      staff: [{ role: "Head coach", name: "Byron", mobile: "0400 111 222" }, { role: "Manager", name: "" }]
    } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team).toMatchObject({ logo: "data:image/png;base64,AAA" });
    expect(doc.team).not.toHaveProperty("coachPin");
    expect(doc.team.staff).toEqual([{ role: "Head coach", name: "Byron", mobile: "0400111222", email: "", photo: "" }]);
  });

  it("does not overwrite existing data when re-adding a known slug: only the team step's answers go on it", async () => {
    getData.mockResolvedValue({ team: { name: "Old" }, players: [{ id: "p1" }] });
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "Wiz B", password: "code-b2", division: "New", staff: [{ role: "Head coach", name: "Byron" }] } }));
    expect(res.status).toBe(200);
    expect(setData).toHaveBeenCalledTimes(1);
    const [slug, doc] = setData.mock.calls[0];
    expect(slug).toBe("wiz-b");
    expect(doc.players).toEqual([{ id: "p1" }]);
    expect(doc.team).toEqual({ name: "Wiz B" });
  });

  it("rejects a duplicate slug across BOTH sources", async () => {
    const { POST } = await asAdmin();
    expect((await POST(fakeRequest({ body: { name: "Env A" } }))).status).toBe(409); // slug clash with env
    expect(setStoredTeams).not.toHaveBeenCalled();
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", calendarKey: "key-b" }]);
    expect((await POST(fakeRequest({ body: { name: "Wiz B" } }))).status).toBe(409); // and with a stored team
    expect(setStoredTeams).not.toHaveBeenCalled();
  });

  it("creates nothing when the stored teams can't be read, rather than taking a stored team's slug or code as free", async () => {
    getStoredTeams.mockRejectedValueOnce(new Error("store unavailable")).mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "Wiz B", password: "fresh-code" } }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("Couldn't read the club's teams just now, so nothing was saved. Try again.");
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
    // Read again, it works: the slug is taken.
    expect((await POST(fakeRequest({ body: { name: "Wiz B", password: "fresh-code" } }))).status).toBe(409);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });

  it("validates name, slug shape and code length", async () => {
    const { POST } = await asAdmin();
    expect((await POST(fakeRequest({ body: { password: "long-enough" } }))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { name: "X", slug: "Bad Slug!", password: "long-enough" } }))).status).toBe(400);
    expect((await POST(fakeRequest({ body: { name: "X", password: "abc" } }))).status).toBe(400);
  });

  it("a team set up again under a name whose data was kept gets that data back: restored, nothing seeded over it", async () => {
    getData.mockResolvedValue({ team: { name: "Wiz R", division: "Old" }, players: [{ id: "p1" }], sessions: [{ id: "s1" }] });
    const { POST } = await asAdmin();
    const body = { name: "Wiz R", players: [{ name: "Leo K.", number: 1, position: "MID" }], training: [{ weekday: 2, time: "17:00" }] };
    const res = await POST(fakeRequest({ body }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, restored: true, playersImported: 0, trainingSeeded: 0 });
    expect(json.team).toMatchObject({ slug: "wiz-r", name: "Wiz R" });
    expect(setStoredTeams).toHaveBeenCalledWith([json.team]);
    // The kept players, training and settings stay: none of what was sent for them is used.
    expect(setData).toHaveBeenCalledTimes(1);
    expect(setData.mock.calls[0][1]).toEqual({ team: { name: "Wiz R", division: "Old" }, players: [{ id: "p1" }], sessions: [{ id: "s1" }] });
    setData.mockClear();

    // A name never used before is set up fresh, and says nothing of restoring.
    getData.mockResolvedValue(null);
    const fresh = await (await POST(fakeRequest({ body: { ...body, name: "Wiz New" } }))).json();
    expect(fresh).toMatchObject({ ok: true, playersImported: 1, trainingSeeded: 1 });
    expect(fresh).not.toHaveProperty("restored");
    expect(setData).toHaveBeenCalledTimes(1);
  });
});

// The ID comes from the name, cut to 40 characters. Two names that differ
// only after the cut, or a team renamed since, are different teams: the new
// one takes the next free ID with a number on the end.
describe("POST — where a new team goes", () => {
  const LONG = "Olympic FC Under 9 Kangaroos White Division";
  const CUT = "olympic-fc-under-9-kangaroos-white-divis"; // 40 characters
  const storedTeams = () => setStoredTeams.mock.calls.at(-1)[0];

  it("a name that makes no ID is said as a name, pointing at the team step", async () => {
    const { POST } = await asAdmin();
    for (const name of ["A", "7", "!!", "東京"]) {
      const res = await POST(fakeRequest({ body: { name } }));
      expect(res.status, name).toBe(400);
      expect(await res.json()).toEqual({ error: "Give the team a name with at least two letters or numbers (A to Z, 0 to 9) in it.", at: "team" });
    }
    // An ID the super admin chose is still checked as an ID.
    const res = await POST(fakeRequest({ body: { name: "Fine", slug: "Bad Slug!" } }));
    expect(await res.json()).toEqual({ error: "bad slug (lowercase letters, numbers, dashes)", at: "team" });
    expect(setStoredTeams).not.toHaveBeenCalled();
  });

  it("two long names the same for their first 40 characters are two teams: the second takes the ID with -2", async () => {
    getStoredTeams.mockResolvedValue([{ slug: CUT, name: `${LONG} One`, password: "code-one", calendarKey: "key-one" }]);
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: `${LONG} Two` } }));
    expect(res.status).toBe(200);
    const { team } = await res.json();
    expect(team.slug).toBe("olympic-fc-under-9-kangaroos-white-di-2");
    expect(team.slug.length).toBeLessThanOrEqual(40);
    expect(storedTeams().map((t) => t.slug)).toEqual([CUT, team.slug]);
    // The same long name again is the team already set up.
    getStoredTeams.mockResolvedValue(storedTeams());
    const again = await POST(fakeRequest({ body: { name: `${LONG} Two` } }));
    expect(again.status).toBe(409);
    expect((await again.json()).error).toContain(`(its ID is ${team.slug})`);
  });

  it("a long name never brings back another team's kept data: only its own", async () => {
    getData.mockImplementation(async (slug) => (slug === CUT ? { team: { name: `${LONG} One` }, players: [{ id: "p1" }] } : null));
    const { POST } = await asAdmin();
    const other = await (await POST(fakeRequest({ body: { name: `${LONG} Two` } }))).json();
    expect(other).not.toHaveProperty("restored");
    expect(other.team.slug).toBe("olympic-fc-under-9-kangaroos-white-di-2");
    expect(setData.mock.calls.at(-1)[0]).toBe(other.team.slug);
    expect(setData.mock.calls.at(-1)[1].players).toEqual([]);

    getStoredTeams.mockResolvedValue([]);
    const own = await (await POST(fakeRequest({ body: { name: `${LONG} One` } }))).json();
    expect(own).toMatchObject({ restored: true, team: { slug: CUT } });
    expect(setData.mock.calls.at(-1)[1].players).toEqual([{ id: "p1" }]);
  });

  it("a team renamed since keeps its ID; a new team under its old name takes the next one", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9-blue", name: "U9 Sharks", password: "code-s", calendarKey: "key-s" }]);
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "U9 Blue" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).team.slug).toBe("u9-blue-2");
  });

  it("a short name brings back whatever was kept under its ID, as it always has, even renamed by its coach", async () => {
    getData.mockImplementation(async (slug) => (slug === "u9-blue" ? { team: { name: "U9 Blue Sharks" }, players: [{ id: "p1" }] } : null));
    const { POST } = await asAdmin();
    const res = await (await POST(fakeRequest({ body: { name: "U9 Blue" } }))).json();
    expect(res).toMatchObject({ restored: true, team: { slug: "u9-blue" } });
  });

  it("a team put at another name's ID with a number on the end says whose it is: never brought back for a name that makes that ID, always for its own", async () => {
    // "U9 Blue" is placed at u9-blue-2 (u9-blue being a renamed team's): its document says for whom.
    getStoredTeams.mockResolvedValue([{ slug: "u9-blue", name: "U9 Sharks", password: "code-s", calendarKey: "key-s" }]);
    const { POST: first } = await asAdmin();
    await first(fakeRequest({ body: { name: "U9 Blue" } }));
    expect(setData.mock.calls.at(-1)[0]).toBe("u9-blue-2");
    expect(setData.mock.calls.at(-1)[1].team.numberedFor).toBe("u9-blue");
    setData.mockClear();
    // Then renamed by its coach, and removed with its data kept.
    getStoredTeams.mockResolvedValue([{ slug: "u9-blue", name: "U9 Sharks", password: "code-s", calendarKey: "key-s" }]);
    getData.mockImplementation(async (slug) => (slug === "u9-blue-2" ? { team: { name: "U9 Blue Sharks", numberedFor: "u9-blue" }, players: [{ id: "p1", parentEmails: ["mum@x.com"] }] } : null));
    const { POST } = await asAdmin();
    const other = await (await POST(fakeRequest({ body: { name: "U9 Blue 2" } }))).json();
    expect(other).not.toHaveProperty("restored");
    expect(other.team.slug).toBe("u9-blue-2-2");
    expect(setData.mock.calls.at(-1)[1].players).toEqual([]);
    // The name it was placed for brings it back, whatever its coach called it since.
    getStoredTeams.mockResolvedValue([{ slug: "u9-blue", name: "U9 Sharks", password: "code-s", calendarKey: "key-s" }]);
    const own = await (await POST(fakeRequest({ body: { name: "U9 Blue" } }))).json();
    expect(own).toMatchObject({ restored: true, team: { slug: "u9-blue-2" } });
    expect(setData.mock.calls.at(-1)[1].players).toEqual([{ id: "p1", parentEmails: ["mum@x.com"] }]);
    // A team kept at its own name's ID is still that name's, whatever its coach renamed it.
    getStoredTeams.mockResolvedValue([]);
    getData.mockImplementation(async (slug) => (slug === "tigers-2025" ? { team: { name: "Tigers" }, players: [{ id: "p2" }] } : null));
    const plain = await (await POST(fakeRequest({ body: { name: "Tigers 2025" } }))).json();
    expect(plain).toMatchObject({ restored: true, team: { slug: "tigers-2025" } });
  });

  it("a team at the ID its own name makes isn't marked", async () => {
    const { POST } = await asAdmin();
    await POST(fakeRequest({ body: { name: "U9 Blue" } }));
    expect(setData.mock.calls.at(-1)[1].team).not.toHaveProperty("numberedFor");
  });

  it("a numbered team renamed in the setup to the name its ID makes is that name's from then on", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9-blue-2", name: "U9 Blue", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "U9 Blue", numberedFor: "u9-blue" }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9-blue-2", name: "U9 Blue Rockets" } }));
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "U9 Blue Rockets", numberedFor: "u9-blue" });
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9-blue-2", name: "U9 Blue 2" } }));
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "U9 Blue 2" });
    // Kept after a coach's rename, "U9 Blue 2" brings it back.
    getStoredTeams.mockResolvedValue([]);
    getData.mockImplementation(async (slug) => (slug === "u9-blue-2" ? { team: { name: "Blue Sharks" }, players: [{ id: "p1" }] } : null));
    const { POST } = await asAdmin();
    expect(await (await POST(fakeRequest({ body: { name: "U9 Blue 2" } }))).json()).toMatchObject({ restored: true, team: { slug: "u9-blue-2" } });
  });
});

// A team set up again under a name whose data was kept comes back with that
// data, and takes the team step's answers: its name, age group and season.
describe("POST — a team brought back", () => {
  const U8 = defaultFormatForAgeGroup("U8"), U10 = defaultFormatForAgeGroup("U10");
  const SEASON = { startISO: "2027-01-01", endISO: "2027-12-31" };
  const keptDoc = (team) => getData.mockResolvedValue({ team: { name: "Riverside U9", ...team }, players: [{ id: "p1" }] });

  it("takes the age group (its format with it, unless the coach made one of their own) and a season chosen", async () => {
    keptDoc({ ageGroup: "U8", matchFormat: { ...U8 }, season: { startISO: "2026-01-01", endISO: "2026-12-31" }, division: "K1" });
    const { POST } = await asAdmin();
    const res = await (await POST(fakeRequest({ body: { name: "Riverside U9", ageGroup: "U10", season: SEASON, division: "K9" } }))).json();
    expect(res.restored).toBe(true);
    expect(setData.mock.calls[0][1]).toEqual({ team: { name: "Riverside U9", ageGroup: "U10", matchFormat: U10, season: SEASON, division: "K1" }, players: [{ id: "p1" }] });
    expect(setStoredTeams.mock.calls[0][0][0].ageGroup).toBe("U10");

    setData.mockClear();
    const own = { ...U8, gameLength: 30 };
    keptDoc({ ageGroup: "U8", matchFormat: own, season: { startISO: "2026-01-01", endISO: "2026-12-31" } });
    await POST(fakeRequest({ body: { name: "Riverside U9", ageGroup: "U10", season: null } }));
    // No season chosen: the kept one stays.
    expect(setData.mock.calls[0][1].team).toEqual({ name: "Riverside U9", ageGroup: "U10", matchFormat: own, season: { startISO: "2026-01-01", endISO: "2026-12-31" } });
  });

  it("brought back by a club admin, the team has Suggest off and nobody ticked for it; by the super admin, as it was", async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    const kept = { ageGroup: "U8", features: { suggest: true, gkDuty: false }, suggestCoaches: ["old@x.com"] };
    keptDoc(kept);
    let route = await loadRoute();
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    expect((await (await route.POST(fakeRequest({ body: { name: "Riverside U9", ageGroup: "U8" } }))).json()).restored).toBe(true);
    expect(setData.mock.calls[0][1].team).toMatchObject({ features: { suggest: false, gkDuty: false }, suggestCoaches: [] });

    setData.mockClear();
    keptDoc(kept);
    route = await asAdmin();
    await route.POST(fakeRequest({ body: { name: "Riverside U9", ageGroup: "U8" } }));
    expect(setData.mock.calls[0][1].team).toMatchObject({ features: { suggest: true, gkDuty: false }, suggestCoaches: ["old@x.com"] });
    delete process.env.CLUB_ADMIN_EMAILS;
  });
});

describe("PATCH — edit", () => {
  it("edits a stored team in place", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", coachEmails: "new@b.com" } }));
    expect(res.status).toBe(200);
    const savedList = setStoredTeams.mock.calls[0][0];
    expect(savedList).toHaveLength(1);
    expect(savedList[0]).toMatchObject({ slug: "wiz-b", coachEmails: ["new@b.com"], calendarKey: "key-b" });
  });

  it("takes over an env team into the store", async () => {
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", coachEmails: "extra@a.com" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).tookOver).toBe(true);
    const savedList = setStoredTeams.mock.calls[0][0];
    // Env fields carried over, patch applied, stored copy now wins on slug.
    expect(savedList[0]).toMatchObject({ slug: "env-a", name: "Env A", calendarKey: "key-a", coachEmails: ["extra@a.com"] });
    expect(savedList[0]).not.toHaveProperty("password");
  });

  it("updates the doc-held fields (features/division) on an existing team document", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", coachPin: "9" }, players: [{ id: "p1" }], fixtures: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", division: "K2 South", features: { gkDuty: false } } }));
    expect(res.status).toBe(200);
    expect((await res.json()).docUpdated).toBe(true);
    const [, doc] = setData.mock.calls[0];
    // Existing doc content preserved; only the team fields updated.
    expect(doc.players).toEqual([{ id: "p1" }]);
    expect(doc.team).toMatchObject({ coachPin: "9", division: "K2 South", features: expect.objectContaining({ gkDuty: false, fruitDuty: true }) });
  });

  it("turns Suggest on for a team and stores the ticked coaches, tidied", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B" }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", features: { suggest: true }, suggestCoaches: [" Dee@A.com ", "not an email", "dee@a.com"] } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.features.suggest).toBe(true);
    expect(doc.team.suggestCoaches).toEqual(["dee@a.com"]);
  });

  it("updates identity fields on the doc, preserving dashboard-added staff photos", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b" }]);
    getData.mockResolvedValue({
      team: { name: "Wiz B", logo: "data:image/png;base64,OLD", staff: [{ role: "Head coach", name: "Byron", mobile: "", email: "", photo: "data:image/jpeg;base64,PIC" }] },
      players: []
    });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", coachPin: "1357", staff: [{ role: "Head coach", name: "Byron", mobile: "0400111222" }] } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team).not.toHaveProperty("coachPin"); // a PIN a page still sends is not kept
    expect(doc.team.logo).toBe("data:image/png;base64,OLD"); // untouched — no new logo sent
    expect(doc.team.staff[0]).toMatchObject({ name: "Byron", mobile: "0400111222", photo: "data:image/jpeg;base64,PIC" });
  });

  it("rotates the calendar key on request", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", rotateCalendarKey: true } }));
    expect(res.status).toBe(200);
    const savedList = setStoredTeams.mock.calls[0][0];
    expect(savedList[0].calendarKey).toMatch(/^[0-9a-f]{32}$/);
    expect(savedList[0].calendarKey).not.toBe("key-b");
  });

  it("404s unknown slugs", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b" }]);
    const { PATCH } = await asAdmin();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "ghost", name: "X" } }))).status).toBe(404);
  });

  it("asks a page that still sends the whole form to reload, and saves nothing from it; rotating the key is never refused", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", staff: [{ role: "Head coach", name: "Dee" }], parentsSee: { liveScore: false } }, players: [] });
    const { PATCH } = await asAdmin();
    // A Club admin page opened before the form sent only what was changed:
    // its whole form, staff and settings as its list had them.
    const old = { slug: "wiz-b", name: "Wiz B", password: "code-b", division: "K2", staff: [], parentsSee: { liveScore: true }, features: {}, coachPin: "" };
    const res = await PATCH(fakeRequest({ body: old }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Club admin has been updated. Reload the page, then make your change again.");
    expect((await PATCH(fakeRequest({ body: { ...old, changedOnly: "yes" } }))).status).toBe(409);
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
    // Rotate calendar key sends the slug alone with it, then and now.
    expect((await PATCH(fakeRequest({ body: { slug: "wiz-b", rotateCalendarKey: true } }))).status).toBe(200);
    expect(setStoredTeams.mock.calls[0][0][0].calendarKey).not.toBe("key-b");
  });

  // env-a as Club admin has made it: taken over into the store with a new
  // code, a second coach login, its season's name and a competition.
  const withoutCode = ({ password, ...t }) => t;
  const takenOver = () => ({
    slug: "env-a", name: "Env A", password: "code-z", calendarKey: "key-z", coachEmails: ["coach@a.com", "second@a.com"],
    seasonName: "FQ Season", competitions: [{ id: "c1", name: "Winterfest" }]
  });

  it("saves nothing when the stored teams can't be read, rather than starting from the env copy", async () => {
    getStoredTeams.mockRejectedValue(new Error("store unavailable"));
    const { PATCH } = await asAdmin();
    for (const body of [{ changedOnly: true, slug: "env-a", division: "K2" }, { changedOnly: true, slug: "env-a" }, { slug: "env-a", rotateCalendarKey: true }]) {
      const res = await PATCH(fakeRequest({ body }));
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe("Couldn't read the club's teams just now, so nothing was saved. Try again.");
    }
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });

  it("reads the stored teams once: a read that fails and one that works after it can't write the env copy over the stored team", async () => {
    getStoredTeams.mockRejectedValueOnce(new Error("store unavailable")).mockResolvedValue([takenOver()]);
    const { PATCH } = await asAdmin();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", division: "K2" } }))).status).toBe(503);
    expect(setStoredTeams).not.toHaveBeenCalled();
    // Read again, it works: the edit starts from the stored team.
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", coachEmails: "coach@a.com, second@a.com, third@a.com" } }));
    expect(res.status).toBe(200);
    expect(setStoredTeams.mock.calls[0][0]).toEqual([{ ...withoutCode(takenOver()), coachEmails: ["coach@a.com", "second@a.com", "third@a.com"] }]);
  });

});

// The name and age group the team shows are its document's, which its coach
// can also change (Team settings). The setup always sends both, so they are
// written only when they differ from the registry's; the match format follows
// a new age group unless the coach made it the team's own.
describe("PATCH — the name and age group the team shows", () => {
  const U8 = defaultFormatForAgeGroup("U8"), U9 = defaultFormatForAgeGroup("U9"), U10 = defaultFormatForAgeGroup("U10"), U11 = defaultFormatForAgeGroup("U11");

  it("a team with no age group of its own in the setup (one set in the environment) shows its document's, and saving it back changes nothing", async () => {
    getData.mockResolvedValue({ team: { name: "Env A", ageGroup: "U10", matchFormat: { ...U10 } }, players: [] });
    const { GET, PATCH } = await asAdmin();
    const listed = (await (await GET()).json()).teams.find((t) => t.slug === "env-a");
    expect(listed.ageGroup).toBe("U10");
    // An edit of something else sends back the age group it was shown.
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", name: "Env A", ageGroup: "U10", whatsapp: "https://chat.whatsapp.com/x" } }));
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "Env A", ageGroup: "U10", matchFormat: U10, whatsapp: "https://chat.whatsapp.com/x" });
    expect(setStoredTeams.mock.calls.at(-1)[0][0].ageGroup).toBe("U10");
  });

  it("an age group sent empty leaves the one the team has; one chosen is written, and a format of the coach's own is kept", async () => {
    const own = { ...U10, gameLength: 44 };
    getData.mockResolvedValue({ team: { name: "Env A", ageGroup: "U10", matchFormat: own }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", name: "Env A", ageGroup: "" } }));
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "Env A", ageGroup: "U10", matchFormat: own });
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", name: "Env A", ageGroup: "U8" } }));
    // Not the default of any age group the team was: the coach's, so kept.
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "Env A", ageGroup: "U8", matchFormat: own });
  });

  it("a save as the setup sends it leaves the calendar key as it is, for the super admin too", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", ageGroup: "U8", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U8", matchFormat: { ...U8 } }, players: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B Blue", ageGroup: "U8", division: "K1", season: null } }));
    expect(res.status).toBe(200);
    expect(setStoredTeams.mock.calls.at(-1)[0][0]).toMatchObject({ slug: "wiz-b", name: "Wiz B Blue", calendarKey: "key-b" });
    expect(setData.mock.calls.at(-1)[1].team).toMatchObject({ name: "Wiz B Blue", division: "K1" });
  });

  it("a team saved as U12+ is written as U12 when the setup saves it so; a format that is U12's default stays, and so does one from before", async () => {
    const U12 = defaultFormatForAgeGroup("U12");
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", ageGroup: "U12+", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U12+", matchFormat: { ...U12 } }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U12" } }));
    expect(setStoredTeams.mock.calls.at(-1)[0][0].ageGroup).toBe("U12");
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "Wiz B", ageGroup: "U12", matchFormat: U12 });
    // The 7 a side format a U12+ team was given before is no age group's default now: it is kept as the team's own.
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U12+", matchFormat: { ...U8 } }, players: [] });
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U12" } }));
    expect(setData.mock.calls.at(-1)[1].team).toEqual({ name: "Wiz B", ageGroup: "U12", matchFormat: U8 });
  });

  it("a format still the default of the age group the setup knew moves too, when the coach had changed only the age group", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", ageGroup: "U8", password: "code-b", calendarKey: "key-b" }]);
    // Set up as U8 (7v7); the coach then made it U10 in Team details, which leaves the format.
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U10", matchFormat: { ...U8 } }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U11" } }));
    expect(setData.mock.calls.at(-1)[1].team).toMatchObject({ ageGroup: "U11", matchFormat: U11 });
  });
  const stored = () => getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", ageGroup: "U9", password: "code-b", calendarKey: "key-b" }]);
  const docTeam = () => setData.mock.calls.at(-1)[1].team;

  it("a new age group goes on the document, and a match format still the old age group's moves to the new one's", async () => {
    stored();
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U9", matchFormat: { ...U9 } }, players: [{ id: "p1" }], fixtures: [{ id: "f1" }] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U10" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).docUpdated).toBe(true);
    expect(setStoredTeams.mock.calls[0][0][0].ageGroup).toBe("U10");
    expect(docTeam()).toEqual({ name: "Wiz B", ageGroup: "U10", matchFormat: U10 });
    expect(U10).not.toEqual(U9); // (it did move)
    // The rest of the document is untouched.
    expect(setData.mock.calls[0][1]).toMatchObject({ players: [{ id: "p1" }], fixtures: [{ id: "f1" }] });
  });

  it("a team with no match format yet gets the new age group's, from an edit that sends only the age group", async () => {
    stored();
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U9" }, players: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", ageGroup: "U10" } }));
    expect((await res.json()).docUpdated).toBe(true);
    expect(docTeam()).toMatchObject({ ageGroup: "U10", matchFormat: U10 });
  });

  it("a match format the coach made the team's own stays when the age group changes", async () => {
    stored();
    const own = { ...U9, gameLength: 50, formation: "3-2-1" };
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U9", matchFormat: own }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U10" } }));
    expect(docTeam()).toMatchObject({ ageGroup: "U10", matchFormat: own });
  });

  it("the age group the setup showed, sent back unchanged, leaves the document's alone: a coach's change stays", async () => {
    stored();
    // The coach made it U8, with a format of their own, in Team settings.
    const own = { ...U9, gameLength: 30 };
    getData.mockResolvedValue({ team: { name: "Wiz B", ageGroup: "U8", matchFormat: own }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U9", division: "K3" } }));
    expect(docTeam()).toEqual({ name: "Wiz B", ageGroup: "U8", matchFormat: own, division: "K3" });
  });

  it("a new name goes on the document; the name the setup showed, sent back unchanged, leaves a coach's own alone", async () => {
    stored();
    getData.mockResolvedValue({ team: { name: "Wiz B Wallabies", ageGroup: "U9" }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B", ageGroup: "U9", division: "K3" } }));
    expect(docTeam()).toMatchObject({ name: "Wiz B Wallabies", ageGroup: "U9", division: "K3" });
    expect(setStoredTeams.mock.calls.at(-1)[0][0].name).toBe("Wiz B");

    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "  Wiz Bees  ", ageGroup: "U9" } }));
    expect((await res.json()).docUpdated).toBe(true);
    expect(docTeam().name).toBe("Wiz Bees");
    expect(setStoredTeams.mock.calls.at(-1)[0][0].name).toBe("Wiz Bees");
  });
});

describe("parentsSee — what parents see of match day", () => {
  const DEFAULTS = { planBeforeKickoff: false, liveScore: true, liveLineup: true, ownChildMinutes: false, everyoneMinutes: false, unityTrophy: false };

  it("POST without parentsSee seeds the defaults into the starter doc", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "Wiz F", password: "lucky-goal-51" } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.parentsSee).toEqual(DEFAULTS);
  });

  it("POST with a partial object seeds it sanitised (unknown key dropped, values coerced)", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "Wiz G", password: "mighty-boot-62",
      parentsSee: { planBeforeKickoff: "yes", liveScore: 0, secretFlag: true }
    } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.parentsSee).toEqual({ ...DEFAULTS, planBeforeKickoff: true, liveScore: false });
    expect(doc.team.parentsSee).not.toHaveProperty("secretFlag");
  });

  it("PATCH updates only parentsSee on the doc, the switches sent over those stored, preserving other team keys and players", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({
      team: { name: "Wiz B", coachPin: "9", division: "K1", features: { gkDuty: false }, parentsSee: { ...DEFAULTS, liveScore: false } },
      players: [{ id: "p1" }], fixtures: [{ id: "f1" }]
    });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", parentsSee: { ownChildMinutes: true, everyoneMinutes: "1" } } }));
    expect(res.status).toBe(200);
    expect((await res.json()).docUpdated).toBe(true);
    const [slug, doc] = setData.mock.calls[0];
    expect(slug).toBe("wiz-b");
    // The live score a coach switched off stays off: it wasn't sent.
    expect(doc.team.parentsSee).toEqual({ ...DEFAULTS, liveScore: false, ownChildMinutes: true, everyoneMinutes: true, unityTrophy: false });
    // Untouched team keys and the rest of the document survive the write.
    expect(doc.team).toMatchObject({ name: "Wiz B", coachPin: "9", division: "K1", features: { gkDuty: false } });
    expect(doc.players).toEqual([{ id: "p1" }]);
    expect(doc.fixtures).toEqual([{ id: "f1" }]);
  });

  it("PATCH sends the features switch by switch too: those not sent stay as stored", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", features: { fruitDuty: false, jerseyDuty: true } }, players: [] });
    const { PATCH } = await asAdmin();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", features: { gkDuty: false } } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team.features).toEqual({ fruitDuty: false, jerseyDuty: true, gkDuty: false, focus: true, suggest: false, sessionPlans: false, unityTrophy: false });
    // Anything sent that isn't switches is made the defaults, as it always was.
    setData.mockClear();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", features: "all" } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team.features).toEqual({ fruitDuty: true, jerseyDuty: false, gkDuty: true, focus: true, suggest: false, sessionPlans: false, unityTrophy: false });
  });

  it("GET reports parentsSee merged with defaults for a team whose doc has none", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", parentsSee: { liveLineup: false } }, players: [] } : null));
    const { GET } = await asAdmin();
    const body = await (await GET()).json();
    const bySlug = Object.fromEntries(body.teams.map((t) => [t.slug, t]));
    expect(bySlug["env-a"].parentsSee).toEqual(DEFAULTS);                        // no doc at all
    expect(bySlug["wiz-b"].parentsSee).toEqual({ ...DEFAULTS, liveLineup: false }); // partial doc value merged over defaults
  });
});

describe("strip — the kit the team wears", () => {
  it("POST seeds the kit into the starter doc, and none when it isn't one of the club's two", async () => {
    const { POST } = await asAdmin();
    expect((await POST(fakeRequest({ body: { name: "Wiz K", password: "swift-kick-71", strip: "Blue" } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team.strip).toBe("Blue");
    setData.mockClear();
    getData.mockResolvedValue(null);
    expect((await POST(fakeRequest({ body: { name: "Wiz L", password: "quick-pass-72", strip: "Green" } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team).not.toHaveProperty("strip");
  });

  it("PATCH sets or clears only the kit on the doc, and a PATCH without it leaves the kit alone", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", division: "K1", strip: "Red" }, players: [{ id: "p1" }], fixtures: [{ id: "f1", strip: "Blue" }] });
    const { PATCH } = await asAdmin();
    let res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", strip: "Blue" } }));
    expect((await res.json()).docUpdated).toBe(true);
    let doc = setData.mock.calls[0][1];
    expect(doc.team).toEqual({ name: "Wiz B", division: "K1", strip: "Blue" });
    expect(doc.fixtures).toEqual([{ id: "f1", strip: "Blue" }]);
    setData.mockClear();
    res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", strip: "" } }));
    doc = setData.mock.calls[0][1];
    expect(doc.team).not.toHaveProperty("strip");
    setData.mockClear();
    res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", password: "code-b2" } }));
    expect((await res.json()).docUpdated).toBe(false);
    expect(setData).not.toHaveBeenCalled();
  });

  it("GET reports each team's kit, \"\" when none is set", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", strip: "Blue" }, players: [] } : null));
    const { GET } = await asAdmin();
    const bySlug = Object.fromEntries((await (await GET()).json()).teams.map((t) => [t.slug, t]));
    expect(bySlug["wiz-b"].strip).toBe("Blue");
    expect(bySlug["env-a"].strip).toBe("");
  });
});

describe("club and kit — the team's club and the colours of its two kits", () => {
  const asClubAdmin = async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    const route = await loadRoute();
    auth.mockResolvedValue({ user: { email: "td@club.com" } });
    return route;
  };
  afterEach(() => { delete process.env.CLUB_ADMIN_EMAILS; });
  const WIZ = [{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }];

  it("POST seeds the club and the kit colours into the starter doc, for the site's owner and for a club admin", async () => {
    for (const as of [asAdmin, asClubAdmin]) {
      setData.mockClear();
      const { POST } = await as();
      const res = await POST(fakeRequest({ body: { name: "City U10", club: "brisbane-city", kit: { home: "sky", away: "navy" }, strip: "Red" } }));
      expect(res.status).toBe(200);
      expect(setData.mock.calls[0][1].team).toMatchObject({ name: "City U10", club: "brisbane-city", kit: { home: "sky", away: "navy" }, strip: "Red" });
    }
  });

  it("POST keeps a directory club as its key however it was written, and any other club as typed", async () => {
    const { POST } = await asAdmin();
    await POST(fakeRequest({ body: { name: "City U11", club: "  brisbane city fc " } }));
    expect(setData.mock.calls[0][1].team.club).toBe("brisbane-city");
    setData.mockClear();
    await POST(fakeRequest({ body: { name: "Valley U11", club: "  Valley   Wanderers FC  " } }));
    expect(setData.mock.calls[0][1].team.club).toBe("Valley Wanderers FC");
    setData.mockClear();
    await POST(fakeRequest({ body: { name: "Long U11", club: "x".repeat(200) } }));
    expect(setData.mock.calls[0][1].team.club).toHaveLength(80);
  });

  it("POST with no club, or colours that aren't in the palette, seeds neither", async () => {
    const { POST } = await asAdmin();
    await POST(fakeRequest({ body: { name: "Plain U9", club: "  ", kit: { home: "teal", away: 7 } } }));
    const team = setData.mock.calls[0][1].team;
    expect(team).not.toHaveProperty("club");
    expect(team).not.toHaveProperty("kit");
    setData.mockClear();
    await POST(fakeRequest({ body: { name: "Half U9", kit: { home: "green", away: "teal" } } }));
    expect(setData.mock.calls[0][1].team.kit).toEqual({ home: "green" });
  });

  it("a team brought back takes the club given, and keeps the kit colours it had", async () => {
    getData.mockResolvedValue({ team: { name: "Back U9", kit: { home: "green", away: "white" } }, players: [{ id: "p1" }], fixtures: [] });
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "Back U9", club: "the-gap", kit: { home: "sky", away: "navy" } } }));
    expect((await res.json()).restored).toBe(true);
    expect(setData.mock.calls[0][1].team).toMatchObject({ club: "the-gap", kit: { home: "green", away: "white" } });
    // Brought back with no club given, the club it had stays.
    setData.mockClear();
    getStoredTeams.mockResolvedValue([]);
    getData.mockResolvedValue({ team: { name: "Kept U9", club: "olympic-fc" }, players: [], fixtures: [] });
    await POST(fakeRequest({ body: { name: "Kept U9", club: "" } }));
    expect(setData.mock.calls[0][1].team.club).toBe("olympic-fc");
  });

  it("PATCH sets the club and the kit colours on the doc, for the site's owner and for a club admin, and leaves the rest", async () => {
    for (const as of [asAdmin, asClubAdmin]) {
      setData.mockClear();
      getStoredTeams.mockResolvedValue(WIZ);
      getData.mockResolvedValue({ team: { name: "Wiz B", division: "K1", strip: "Blue" }, players: [{ id: "p1" }], fixtures: [{ id: "f1", strip: "Red" }] });
      const { PATCH } = await as();
      const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", club: "Olympic FC", kitChanges: { home: "red", away: "navy" } } }));
      expect((await res.json()).docUpdated).toBe(true);
      const doc = setData.mock.calls[0][1];
      expect(doc.team).toEqual({ name: "Wiz B", division: "K1", strip: "Blue", club: "olympic-fc", kit: { home: "red", away: "navy" } });
      expect(doc.players).toEqual([{ id: "p1" }]);
      expect(doc.fixtures).toEqual([{ id: "f1", strip: "Red" }]);
    }
  });

  it("PATCH sent an empty club or a kit's colour as \"\" takes them off; colours go kit by kit; a PATCH without them leaves them alone", async () => {
    getStoredTeams.mockResolvedValue(WIZ);
    getData.mockResolvedValue({ team: { name: "Wiz B", club: "olympic-fc", kit: { home: "red", away: "navy" } }, players: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", division: "K2" } }));
    expect(setData.mock.calls[0][1].team).toEqual({ name: "Wiz B", club: "olympic-fc", kit: { home: "red", away: "navy" }, division: "K2" });
    setData.mockClear();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", club: "", kitChanges: { home: "", away: null } } }));
    expect(setData.mock.calls[0][1].team).toEqual({ name: "Wiz B" });
    setData.mockClear();
    // A kit sent with no colour of the palette keeps its own.
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", kitChanges: { home: "teal", away: "white" } } }));
    expect(setData.mock.calls[0][1].team.kit).toEqual({ home: "red", away: "white" });
    setData.mockClear();
    // One kit sent: the other keeps the colour stored (another coach's since the page loaded).
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", kitChanges: { home: "white" } } }));
    expect(setData.mock.calls[0][1].team.kit).toEqual({ home: "white", away: "navy" });
    setData.mockClear();
    // Nothing sent for either kit changes neither.
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", kitChanges: {} } }));
    expect(setData.mock.calls[0][1].team.kit).toEqual({ home: "red", away: "navy" });
  });

  it("PATCH with both kits' colours together, as a form opened before colours went kit by kit sends them, is refused with words to reload", async () => {
    getStoredTeams.mockResolvedValue(WIZ);
    getData.mockResolvedValue({ team: { name: "Wiz B", kit: { home: "red", away: "white" } }, players: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", kit: { home: "green", away: "navy" } } }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Club admin has been updated. Reload the page, then make your change again.");
    expect(setData).not.toHaveBeenCalled();
    expect(setStoredTeams).not.toHaveBeenCalled();
  });

  it("GET reports each team's club and kit colours, none when not set, to the site's owner and to a club admin", async () => {
    for (const as of [asAdmin, asClubAdmin]) {
      getStoredTeams.mockResolvedValue(WIZ);
      getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", club: "brisbane-city", kit: { home: "sky", away: "navy", third: "red" } }, players: [] } : null));
      const { GET } = await as();
      const bySlug = Object.fromEntries((await (await GET()).json()).teams.map((t) => [t.slug, t]));
      expect(bySlug["wiz-b"]).toMatchObject({ club: "brisbane-city", kit: { home: "sky", away: "navy" } });
      expect(bySlug["wiz-b"].kit).toEqual({ home: "sky", away: "navy" });
      expect(bySlug["env-a"]).toMatchObject({ club: "", kit: {} });
    }
  });
});

describe("a competition's ground and match format", () => {
  it("PATCH keeps each competition's ground and confirmed format; GET gives the team's own format for a new one to start from", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", matchFormat: { gameLength: 50, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 } }, players: [] } : null));
    const { PATCH, GET } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", competitions: [
      { name: "Summer Fives", ground: " Riverside   Park ", format: { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 }, majestri: { url: "https://riverside.majestri.com.au/comp-summary?compID=99", team: "Valley Vipers" } },
      { name: "Winter Cup", ground: 42, format: { playersOnField: 50, periods: 2, gameLength: 40 } }
    ] } }));
    expect(res.status).toBe(200);
    const [fives, winter] = setStoredTeams.mock.calls[0][0][0].competitions;
    expect([fives.name, fives.ground, fives.format]).toEqual(["Summer Fives", "Riverside Park", { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 }]);
    expect(winter).not.toHaveProperty("ground");
    expect(winter).not.toHaveProperty("format");
    const bySlug = Object.fromEntries((await (await GET()).json()).teams.map((t) => [t.slug, t]));
    expect(bySlug["wiz-b"].matchFormat).toMatchObject({ playersOnField: 9, gameLength: 50 });
    expect(bySlug["env-a"].matchFormat).toBeNull();
  });
});

describe("staff emails — coach-level login from the staff list", () => {
  const stored = () => getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);

  it("POST stores staff emails (lower-cased) and a custom title", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "Wiz H", password: "rapid-eagle-28",
      staff: [
        { role: "Head coach", name: "Byron", mobile: "0400 111 222", email: "  Byron@Club.COM " },
        { role: "Manager", name: "Alex", email: "not-an-email" },
        { role: "Goalkeeper coach", name: "Sam", email: "sam@club.com" }
      ]
    } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.staff).toEqual([
      { role: "Head coach", name: "Byron", mobile: "0400111222", email: "byron@club.com", photo: "" },
      { role: "Manager", name: "Alex", mobile: "", email: "", photo: "" },
      { role: "Goalkeeper coach", name: "Sam", mobile: "", email: "sam@club.com", photo: "" }
    ]);
  });

  it("PATCH from a client that omits emails keeps the stored email for the same-named row", async () => {
    stored();
    getData.mockResolvedValue({
      team: { name: "Wiz B", staff: [
        { role: "Head coach", name: "Byron", mobile: "", email: "byron@club.com", photo: "data:image/jpeg;base64,PIC" },
        { role: "Manager", name: "Alex", mobile: "", email: "alex@club.com", photo: "" }
      ] },
      players: []
    });
    const { PATCH } = await asAdmin();
    // Older wizard payload: role/name/mobile only, and Alex renamed away.
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [
      { role: "Head coach", name: "Byron", mobile: "0400111222" },
      { role: "Manager", name: "Alexandra" }
    ] } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.staff).toEqual([
      { role: "Head coach", name: "Byron", mobile: "0400111222", email: "byron@club.com", photo: "data:image/jpeg;base64,PIC" },
      { role: "Manager", name: "Alexandra", mobile: "", email: "", photo: "" } // no same-named row to inherit from
    ]);
  });

  it("PATCH with a new email replaces the stored one, and an explicit empty email clears it", async () => {
    stored();
    getData.mockResolvedValue({
      team: { name: "Wiz B", staff: [
        { role: "Head coach", name: "Byron", mobile: "", email: "byron@club.com", photo: "" },
        { role: "Manager", name: "Alex", mobile: "", email: "alex@club.com", photo: "" }
      ] },
      players: []
    });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [
      { role: "Head coach", name: "Byron", email: "NEW@club.com" },
      { role: "Manager", name: "Alex", email: "" }
    ] } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.staff.map((s) => [s.name, s.email])).toEqual([["Byron", "new@club.com"], ["Alex", ""]]);
  });

  it("PATCH round-trips a custom-titled row alongside the standard ones", async () => {
    stored();
    getData.mockResolvedValue({
      team: { name: "Wiz B", staff: [{ role: "Goalkeeper coach", name: "Sam", mobile: "", email: "sam@club.com", photo: "data:image/jpeg;base64,SAM" }] },
      players: []
    });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [
      { role: "Goalkeeper coach", name: "Sam", mobile: "", email: "sam@club.com" },
      { role: "Head coach", name: "Byron", mobile: "", email: "byron@club.com" }
    ] } }));
    expect(res.status).toBe(200);
    const [, doc] = setData.mock.calls[0];
    expect(doc.team.staff).toEqual([
      { role: "Goalkeeper coach", name: "Sam", mobile: "", email: "sam@club.com", photo: "data:image/jpeg;base64,SAM" },
      { role: "Head coach", name: "Byron", mobile: "", email: "byron@club.com", photo: "" }
    ]);
  });

  it("GET exposes staff emails (not photos) to the super admin", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? {
      team: { name: "Wiz B", staff: [
        { role: "Head coach", name: "Byron", mobile: "0400111222", email: "byron@club.com", photo: "data:image/jpeg;base64,PIC" },
        { role: "Goalkeeper coach", name: "Sam", mobile: "", email: "sam@club.com", photo: "" }
      ] },
      players: []
    } : null));
    const { GET } = await asAdmin();
    const body = await (await GET()).json();
    const bySlug = Object.fromEntries(body.teams.map((t) => [t.slug, t]));
    expect(bySlug["wiz-b"].staff).toEqual([
      { role: "Head coach", name: "Byron", mobile: "0400111222", email: "byron@club.com" },
      { role: "Goalkeeper coach", name: "Sam", mobile: "", email: "sam@club.com" }
    ]);
    expect(bySlug["env-a"].staff).toEqual([]); // no doc
  });
});

describe("staff — teams from before the staff list, and the most a team can have", () => {
  const stored = () => getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
  const coaches = (n) => Array.from({ length: n }, (_, k) => ({ role: "Coach", name: `Coach ${k + 1}`, mobile: "", email: "" }));
  const older = () => ({ name: "Wiz B", headCoach: "Byron", headCoachContact: "0400111222", assistantCoach: "Ash", manager: "Alex", managerContact: "0400333444" });

  it("GET lists the head coach, assistant and manager of a team that still keeps them the older way", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: older(), players: [] } : null));
    const { GET } = await asAdmin();
    const body = await (await GET()).json();
    expect(body.teams.find((t) => t.slug === "wiz-b").staff).toEqual([
      { role: "Head coach", name: "Byron", mobile: "0400111222", email: "" },
      { role: "Assistant coach", name: "Ash", mobile: "", email: "" },
      { role: "Manager", name: "Alex", mobile: "0400333444", email: "" }
    ]);
  });

  it("adding a staff member to such a team in Club admin keeps the ones it had", async () => {
    stored();
    let doc = { team: older(), players: [] };
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? doc : null));
    setData.mockImplementation(async (slug, next) => { if (slug === "wiz-b") doc = next; });
    const { GET, PATCH } = await asAdmin();
    const listed = (await (await GET()).json()).teams.find((t) => t.slug === "wiz-b").staff;
    // What the form sends: the rows it was given, and the one added.
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [...listed, { role: "Physio", name: "Pat", mobile: "", email: "" }] } }));
    expect(res.status).toBe(200);
    expect(doc.team.staff.map((s) => [s.role, s.name, s.mobile])).toEqual([
      ["Head coach", "Byron", "0400111222"], ["Assistant coach", "Ash", ""], ["Manager", "Alex", "0400333444"], ["Physio", "Pat", ""]
    ]);
  });

  it("keeps every staff member up to twenty, where it used to keep only the first six", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", staff: coaches(3) }, players: [] } : null));
    const { POST, PATCH } = await asAdmin();
    expect((await POST(fakeRequest({ body: { name: "Wiz H", password: "rapid-eagle-28", staff: coaches(8) } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team.staff.map((s) => s.name)).toEqual(coaches(8).map((s) => s.name));
    setData.mockClear();
    // Twenty named, after the empty slots the form still had: all twenty.
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [{ role: "Assistant coach", name: "" }, { role: "Manager", name: "  " }, ...coaches(20)] } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.staff.map((s) => s.name)).toEqual(coaches(20).map((s) => s.name));
  });

  it("keeps a staff member's photo and email when the name was stored with a stray space", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", staff: [
      { role: "Head coach", name: "Byron Smith ", mobile: "", email: "byron@club.com", photo: "data:image/jpeg;base64,PIC" },
      { role: "Manager", name: " Alex", mobile: "", email: "", photo: "data:image/jpeg;base64,ALEX" }
    ] }, players: [] } : null));
    const { PATCH } = await asAdmin();
    // Alex's email added; Byron's row back as it was listed, from a client that sends no emails.
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [
      { role: "Head coach", name: "Byron Smith ", mobile: "" },
      { role: "Manager", name: " Alex", mobile: "", email: "alex@club.com" }
    ] } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.staff).toEqual([
      { role: "Head coach", name: "Byron Smith", mobile: "", email: "byron@club.com", photo: "data:image/jpeg;base64,PIC" },
      { role: "Manager", name: "Alex", mobile: "", email: "alex@club.com", photo: "data:image/jpeg;base64,ALEX" }
    ]);
  });

  it("two staff rows with one name each keep their own photo, and neither is given the other's", async () => {
    stored();
    const pic = (who) => "data:image/jpeg;base64," + who;
    // One person in two roles, the photo on the second row; two people called Sam; a name stored with a stray space.
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", staff: [
      { role: "Head coach", name: "Dave Brown", mobile: "", email: "", photo: "" },
      { role: "Manager", name: "Dave Brown", mobile: "", email: "", photo: pic("DAVE") },
      { role: "Head coach", name: "Sam", mobile: "", email: "", photo: pic("SAM") },
      { role: "Manager", name: "Sam", mobile: "", email: "", photo: "" },
      { role: "Assistant coach", name: "Jo ", mobile: "", email: "", photo: "" },
      { role: "Physio", name: "Jo", mobile: "", email: "", photo: pic("JO") }
    ] }, players: [] } : null));
    const { PATCH } = await asAdmin();
    // Club admin's round trip: the rows as listed, a Trainer added.
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [
      { role: "Head coach", name: "Dave Brown", mobile: "", email: "" },
      { role: "Manager", name: "Dave Brown", mobile: "", email: "" },
      { role: "Head coach", name: "Sam", mobile: "", email: "" },
      { role: "Manager", name: "Sam", mobile: "", email: "" },
      { role: "Assistant coach", name: "Jo ", mobile: "", email: "" },
      { role: "Physio", name: "Jo", mobile: "", email: "" },
      { role: "Trainer", name: "Pat", mobile: "", email: "" }
    ] } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.staff.map((s) => [s.role, s.name, s.photo])).toEqual([
      ["Head coach", "Dave Brown", ""],
      ["Manager", "Dave Brown", pic("DAVE")],
      ["Head coach", "Sam", pic("SAM")],
      ["Manager", "Sam", ""],
      ["Assistant coach", "Jo", ""],
      ["Physio", "Jo", pic("JO")],
      ["Trainer", "Pat", ""]
    ]);
  });

  it("a staff member whose role changed keeps their photo and email", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", staff: [
      { role: "Assistant coach", name: "Sam", mobile: "", email: "sam@club.com", photo: "data:image/jpeg;base64,SAM" }
    ] }, players: [] } : null));
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", staff: [{ role: "Head coach", name: "Sam", mobile: "" }] } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.staff).toEqual([
      { role: "Head coach", name: "Sam", mobile: "", email: "sam@club.com", photo: "data:image/jpeg;base64,SAM" }
    ]);
  });

  it("refuses more than twenty, saying so, and saves nothing", async () => {
    stored();
    getData.mockImplementation(async (slug) => (slug === "wiz-b" ? { team: { name: "Wiz B", staff: coaches(3) }, players: [] } : null));
    const { POST, PATCH } = await asAdmin();
    const posted = await POST(fakeRequest({ body: { name: "Wiz H", password: "rapid-eagle-28", staff: coaches(21) } }));
    const patched = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B2", staff: coaches(21) } }));
    for (const res of [posted, patched]) {
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("A team can have at most 20 staff members.");
    }
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  it("removes a stored team but refuses env teams", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b" }]);
    const { DELETE } = await asAdmin();
    expect((await DELETE(fakeRequest({ body: { slug: "wiz-b" } }))).status).toBe(200);
    expect(setStoredTeams).toHaveBeenCalledWith([]);
    expect(deleteData).not.toHaveBeenCalled(); // data kept by default
    expect((await DELETE(fakeRequest({ body: { slug: "env-a" } }))).status).toBe(400);
  });

  it("purgeData: true also wipes the team's document so re-creating the slug seeds fresh", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b" }]);
    deleteData.mockResolvedValue();
    const { DELETE } = await asAdmin();
    const res = await DELETE(fakeRequest({ body: { slug: "wiz-b", purgeData: true } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, purged: true });
    expect(deleteData).toHaveBeenCalledWith("wiz-b");
    // Env teams are still refused, data untouched.
    expect((await DELETE(fakeRequest({ body: { slug: "env-a", purgeData: true } }))).status).toBe(400);
    expect(deleteData).toHaveBeenCalledTimes(1);
  });
});

describe("season — the team's window", () => {
  const SEASON = { startISO: "2027-02-01", endISO: "2027-11-30" };

  it("POST seeds season into the starter doc, and stores null when omitted or invalid", async () => {
    const { POST } = await asAdmin();
    expect((await POST(fakeRequest({ body: { name: "Wiz S", password: "swift-roo-44", season: SEASON } }))).status).toBe(200);
    expect(setData.mock.calls[0][1].team.season).toEqual(SEASON);
    getStoredTeams.mockResolvedValue([]);
    expect((await POST(fakeRequest({ body: { name: "Wiz T", password: "swift-roo-45" } }))).status).toBe(200);
    expect(setData.mock.calls[1][1].team.season).toBeNull();
    expect((await POST(fakeRequest({ body: { name: "Wiz U", password: "swift-roo-46", season: { startISO: "2027-11-30", endISO: "2027-02-01" } } }))).status).toBe(200);
    expect(setData.mock.calls[2][1].team.season).toBeNull(); // inverted → unset
    // Seeded training stays unbounded: the window clamps it, so moving the season later moves the training.
    expect((await POST(fakeRequest({ body: { name: "Wiz V", password: "swift-roo-47", season: SEASON, training: [{ weekday: 2, time: "17:00" }] } }))).status).toBe(200);
    const doc = setData.mock.calls[3][1];
    expect(doc.sessions[0]).not.toHaveProperty("startISO");
    expect(doc.sessions[0]).not.toHaveProperty("untilISO");
  });

  it("PATCH updates the doc's season, clears it with null and leaves it alone when the key is absent", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b", calendarKey: "key-b" }]);
    getData.mockResolvedValue({ team: { name: "Wiz B", division: "K2" }, players: [{ id: "p1" }], fixtures: [], sessions: [{ id: "s1" }] });
    const { PATCH } = await asAdmin();
    let res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", season: SEASON } }));
    expect(res.status).toBe(200);
    expect((await res.json()).docUpdated).toBe(true);
    expect(setData.mock.calls[0][1].team).toMatchObject({ division: "K2", season: SEASON });
    expect(setData.mock.calls[0][1].sessions).toEqual([{ id: "s1" }]);

    getData.mockResolvedValue({ team: { name: "Wiz B", season: SEASON }, players: [], fixtures: [] });
    res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", season: null } }));
    expect((await res.json()).docUpdated).toBe(true);
    expect(setData.mock.calls[1][1].team.season).toBeNull();

    res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", season: { startISO: "nope", endISO: "2027-11-30" } } }));
    expect(setData.mock.calls[2][1].team.season).toBeNull(); // invalid → unset

    setData.mockClear();
    res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-b", name: "Wiz B2" } }));
    expect(setData.mock.calls[0][1].team.season).toEqual(SEASON); // untouched
  });

  it("GET returns the sanitised season, or null", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "wiz-b", name: "Wiz B", password: "code-b" }, { slug: "wiz-c", name: "Wiz C", password: "code-c" }]);
    getData.mockImplementation(async (slug) => slug === "wiz-b"
      ? { team: { name: "Wiz B", season: SEASON } }
      : slug === "wiz-c" ? { team: { name: "Wiz C", season: { startISO: "2027-11-30", endISO: "2027-02-01" } } } : null);
    const { GET } = await asAdmin();
    const body = await (await GET()).json();
    const bySlug = Object.fromEntries(body.teams.map((t) => [t.slug, t]));
    expect(bySlug["wiz-b"].season).toEqual(SEASON);
    expect(bySlug["wiz-c"].season).toBeNull();
    expect(bySlug["env-a"].season).toBeNull();
  });
});

describe("two Squadi feeds on one squad", () => {
  const McKay = { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944 };
  const McKain = { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 };
  const one = { competitionId: "1439", divisionId: "10661", teamId: 110013 };
  const create = async (squadi) => {
    const { POST } = await asAdmin();
    return POST(fakeRequest({ body: { name: "U9 Academy", ageGroup: "U9", password: "gold-roo-99", ...(squadi !== undefined ? { squadi } : {}) } }));
  };

  it("POST stores two feeds as an array (ids normalised, labels trimmed) and writes team.sides in wizard order", async () => {
    const res = await create([{ ...McKay, label: " McKay ", teamId: "133944" }, McKain]);
    expect(res.status).toBe(200);
    expect((await res.json()).team.squadi).toEqual([McKay, McKain]);
    expect(setData.mock.calls[0][1].team.sides).toEqual(["McKay", "McKain"]);
  });

  it("POST keeps one feed in today's object shape, with no sides on the document", async () => {
    const res = await create({ ...one, teamId: "110013" });
    expect((await res.json()).team.squadi).toEqual(one);
    expect("sides" in setData.mock.calls[0][1].team).toBe(false);
    // An array with only one filled row is still a single feed (its label is dropped).
    const res2 = await (await asAdmin()).POST(fakeRequest({ body: { name: "U9 Other", password: "gold-roo-98", squadi: [{ label: "McKay", ...one }, { label: "", competitionId: "", divisionId: "", teamId: "" }] } }));
    expect((await res2.json()).team.squadi).toEqual(one);
  });

  it("label rules for two feeds: required, at most 12 characters, different from each other; ids complete", async () => {
    const bad = async (squadi, re) => {
      const res = await create(squadi);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(re);
    };
    await bad([{ ...McKay, label: "  " }, McKain], /needs a label/);
    await bad([McKay, { ...McKain, label: "Thirteen chars" }], /at most 12 characters/);
    await bad([McKay, { ...McKain, label: " mckay " }], /must be different/);
    await bad([McKay, { ...McKain, divisionId: "" }], /competition ID, division ID and team ID/);
    await bad([McKay, McKain, { ...McKain, label: "Third" }], /at most two/);
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect((await create([McKay, { ...McKain, label: "Twelve chars" }])).status).toBe(200);
  });

  it("GET returns both shapes through squadiFeeds", async () => {
    getStoredTeams.mockResolvedValue([
      { slug: "two", name: "Two", password: "code-two", squadi: [McKay, McKain] },
      { slug: "one", name: "One", password: "code-one", squadi: one },
      { slug: "none", name: "None", password: "code-none" }
    ]);
    const { GET } = await asAdmin();
    const bySlug = Object.fromEntries((await (await GET()).json()).teams.map((t) => [t.slug, t.squadi]));
    expect(bySlug.two).toEqual([McKay, McKain]);
    expect(bySlug.one).toEqual(one);
    expect(bySlug.none).toBeNull();
  });

  it("PATCH to two feeds writes team.sides; back to one feed removes it and restores the object shape", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", squadi: one }]);
    getData.mockResolvedValue({ team: { name: "U9 Academy" }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", squadi: [McKay, McKain] } }));
    expect(res.status).toBe(200);
    expect(setStoredTeams.mock.calls[0][0][0].squadi).toEqual([McKay, McKain]);
    expect(setData.mock.calls[0][1].team.sides).toEqual(["McKay", "McKain"]);

    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", squadi: [McKay, McKain] }]);
    getData.mockResolvedValue({ team: { name: "U9 Academy", sides: ["McKay", "McKain"] }, players: [], fixtures: [] });
    const back = await (await asAdmin()).PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", squadi: one } }));
    expect(back.status).toBe(200);
    expect(setStoredTeams.mock.calls.at(-1)[0][0].squadi).toEqual(one);
    expect("sides" in setData.mock.calls.at(-1)[1].team).toBe(false);
  });

  it("PATCH refuses bad labels and changes nothing; an edit that does not touch Squadi leaves sides alone", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", squadi: [McKay, McKain] }]);
    getData.mockResolvedValue({ team: { name: "U9 Academy", sides: ["McKay", "McKain"] }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", squadi: [McKay, { ...McKain, label: "McKay" }] } }))).status).toBe(400);
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", division: "FQA 1" } }))).status).toBe(200);
    expect(setStoredTeams.mock.calls[0][0][0].squadi).toEqual([McKay, McKain]);
    expect(setData.mock.calls[0][1].team.sides).toEqual(["McKay", "McKain"]);
  });
});

describe("two teams by name, before either has a draw", () => {
  const McKay = { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944 };
  const McKain = { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 };
  const stored = (over = {}) => [{ slug: "u9", name: "U9 Academy", password: "code-u9", ...over }];

  it("POST with two names and no feeds writes team.sides, and GET gives them back", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "U9 Academy", ageGroup: "U9", sides: [" McKay ", "McKain"] } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][1].team.sides).toEqual(["McKay", "McKain"]);
    getStoredTeams.mockResolvedValue(stored({ sides: ["McKay", "McKain"] }));
    const { GET } = await asAdmin();
    expect((await (await GET()).json()).teams.find((t) => t.slug === "u9").sides).toEqual(["McKay", "McKain"]);
  });

  it("the names follow the same rules as two feeds' labels", async () => {
    const { POST } = await asAdmin();
    const bad = async (sides, re) => {
      const res = await POST(fakeRequest({ body: { name: "U9 Academy", sides } }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(re);
    };
    await bad(["McKay"], /a name for each/);
    await bad(["McKay", " "], /a name for each/);
    await bad(["McKay", "Thirteen chars"], /at most 12 characters/);
    await bad(["McKay", "mckay"], /must be different/);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });

  it("PATCH adds the names, renames a side everywhere it is written, and takes them away", async () => {
    getStoredTeams.mockResolvedValue(stored());
    getData.mockResolvedValue({ team: { name: "U9 Academy" }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", sides: ["McKay", "McKain"] } }))).status).toBe(200);
    expect(setStoredTeams.mock.calls.at(-1)[0][0].sides).toEqual(["McKay", "McKain"]);
    expect(setData.mock.calls.at(-1)[1].team.sides).toEqual(["McKay", "McKain"]);

    getStoredTeams.mockResolvedValue(stored({ sides: ["McKay", "McKain"] }));
    getData.mockResolvedValue({
      team: { name: "U9 Academy", sides: ["McKay", "McKain"], staff: [{ role: "Coach", name: "Kay", email: "", photo: "", side: "McKay" }] },
      players: [{ id: "p1", name: "Sam", side: "McKain" }], fixtures: [{ id: "a", side: "McKay" }, { id: "b", side: "McKain" }, { id: "c" }]
    });
    expect((await (await asAdmin()).PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", sides: ["Reds", "McKain"] } }))).status).toBe(200);
    const doc = setData.mock.calls.at(-1)[1];
    expect(doc.team.sides).toEqual(["Reds", "McKain"]);
    expect(doc.team.staff[0].side).toBe("Reds");
    expect(doc.fixtures.map((f) => f.side)).toEqual(["Reds", "McKain", undefined]);
    expect(doc.players[0].side).toBe("McKain");

    getData.mockResolvedValue({ team: { name: "U9 Academy", sides: ["McKay", "McKain"] }, players: [], fixtures: [] });
    expect((await (await asAdmin()).PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", sides: [] } }))).status).toBe(200);
    expect("sides" in setStoredTeams.mock.calls.at(-1)[0][0]).toBe(false);
    expect("sides" in setData.mock.calls.at(-1)[1].team).toBe(false);
  });

  it("two feeds' labels are the names once the draws are linked, and a staff save keeps a coach's own team", async () => {
    getStoredTeams.mockResolvedValue(stored({ sides: ["McKay", "McKain"] }));
    getData.mockResolvedValue({ team: { name: "U9 Academy", sides: ["McKay", "McKain"], staff: [{ role: "Coach", name: "Kay", email: "kay@a.com", photo: "", side: "McKay" }] }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", squadi: [McKay, McKain], sides: [], staff: [{ role: "Coach", name: "Kay", mobile: "", email: "kay@a.com" }] } }));
    expect(res.status).toBe(200);
    const doc = setData.mock.calls.at(-1)[1];
    expect(doc.team.sides).toEqual(["McKay", "McKain"]);
    expect(doc.team.staff[0].side).toBe("McKay");
  });
});

// A team's competitions beyond its season (lib/competitions.js, the real
// module): each has a permanent id, a name and, once its draw is published,
// Squadi ids. They live on the team's registry entry beside the season's ids.
describe("competitions — the team's other draws", () => {
  const WINTER = { competitionId: "1750", divisionId: "20001", teamId: "300123" };
  const ID = /^c[0-9a-f]{8}$/;

  it("POST stores them on the registry entry: an id each, ids as numbers, a name-only one kept", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "U10 Red", password: "red-code-1",
      squadi: { competitionId: "1439", divisionId: "10661", teamId: "110020" },
      competitions: [{ name: " Winterfest ", squadi: WINTER }, { name: "Premier Invitational" }, { name: "" }, { name: "  ", squadi: {} }]
    } }));
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0][0];
    expect(stored.squadi).toEqual({ competitionId: "1439", divisionId: "10661", teamId: 110020 });
    expect(stored.competitions).toHaveLength(2);
    expect(stored.competitions[0]).toEqual({ id: expect.stringMatching(ID), name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } });
    expect(stored.competitions[1]).toEqual({ id: expect.stringMatching(ID), name: "Premier Invitational" });
    expect(stored.competitions[0].id).not.toBe(stored.competitions[1].id);
    // The response carries the stored team, ids included.
    expect((await res.json()).team.competitions).toEqual(stored.competitions);
    // Competitions are registry-only: nothing about them goes into the starter document.
    expect(JSON.stringify(setData.mock.calls[0][1])).not.toMatch(/Winterfest|competitions/);
  });

  it("POST with none stores no competitions key at all", async () => {
    const { POST } = await asAdmin();
    await POST(fakeRequest({ body: { name: "Plain", password: "plain-code" } }));
    expect("competitions" in setStoredTeams.mock.calls[0][0][0]).toBe(false);
    setStoredTeams.mockClear();
    await POST(fakeRequest({ body: { name: "Plain Two", password: "plain-code-2", competitions: [] } }));
    expect("competitions" in setStoredTeams.mock.calls[0][0][0]).toBe(false);
  });

  it("PATCH replaces the list: ids kept, a rename and new ids applied, a missing row removed, a new row given an id", async () => {
    const existing = {
      slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k",
      squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020 },
      competitions: [
        { id: "c1a2b3c4d", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } },
        { id: "c5e6f7a8b", name: "Premier Invitational" },
        { id: "c9d8e7f6a", name: "Old Cup", squadi: { competitionId: "9", divisionId: "8", teamId: 7 } }
      ]
    };
    getStoredTeams.mockResolvedValue([existing]);
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", competitions: [
      { id: "c1a2b3c4d", name: "Winterfest 2027", squadi: { competitionId: "1900", divisionId: "22000", teamId: "400000" } },
      { id: "c5e6f7a8b", name: "Premier Invitational", squadi: { competitionId: "1800", divisionId: "21000", teamId: 310000 } },
      { name: "Spring Cup" }
    ] } }));
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0][0];
    expect(stored.competitions).toEqual([
      { id: "c1a2b3c4d", name: "Winterfest 2027", squadi: { competitionId: "1900", divisionId: "22000", teamId: 400000 } },
      { id: "c5e6f7a8b", name: "Premier Invitational", squadi: { competitionId: "1800", divisionId: "21000", teamId: 310000 } },
      { id: expect.stringMatching(ID), name: "Spring Cup" }
    ]);
    // The season's ids were not sent, so they are as they were.
    expect(stored.squadi).toEqual(existing.squadi);
  });

  it("PATCH without the key leaves them alone; an empty list removes them all", async () => {
    const existing = { slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k", competitions: [{ id: "c1a2b3c4d", name: "Winterfest" }] };
    getStoredTeams.mockResolvedValue([existing]);
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", name: "U10 Red Renamed" } }));
    expect(setStoredTeams.mock.calls[0][0][0].competitions).toEqual(existing.competitions);
    setStoredTeams.mockClear();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", competitions: [] } }));
    expect("competitions" in setStoredTeams.mock.calls[0][0][0]).toBe(false);
  });

  it("PATCH on an env-defined team takes it over with its competitions, and never touches the team document for them", async () => {
    getData.mockResolvedValue({ team: { name: "Env A" }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "env-a", competitions: [{ name: "Winterfest", squadi: WINTER }] } }));
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0][0];
    expect(stored).toMatchObject({ slug: "env-a", name: "Env A", calendarKey: "key-a" });
    expect(stored.competitions).toEqual([{ id: expect.stringMatching(ID), name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } }]);
    expect((await res.json()).docUpdated).toBe(false);
    expect(setData).not.toHaveBeenCalled();
  });

  it("caps the list at eight and refuses nothing: junk is dropped, not an error", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "Many", password: "many-code",
      competitions: [...Array.from({ length: 12 }, (_, i) => ({ name: `Comp ${i + 1}` })), "junk", null, 7]
    } }));
    expect(res.status).toBe(200);
    expect(setStoredTeams.mock.calls[0][0][0].competitions.map((c) => c.name)).toEqual(Array.from({ length: 8 }, (_, i) => `Comp ${i + 1}`));
    setStoredTeams.mockClear();
    const odd = await POST(fakeRequest({ body: { name: "Odd", password: "odd-code-1", competitions: "Winterfest" } }));
    expect(odd.status).toBe(200);
    expect("competitions" in setStoredTeams.mock.calls[0][0][0]).toBe(false);
  });

  it("GET lists each team's competitions, an empty list when it has none", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k", competitions: [{ id: "c1a2b3c4d", name: "Winterfest" }] }]);
    const { GET } = await asAdmin();
    const { teams } = await (await GET()).json();
    expect(teams.find((t) => t.slug === "u10-red").competitions).toEqual([{ id: "c1a2b3c4d", name: "Winterfest" }]);
    expect(teams.find((t) => t.slug === "env-a").competitions).toEqual([]);
  });

  it("the season's ids are sanitised as before: partial ids kept, an all-blank set removes them", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k", squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020 } }]);
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", squadi: { competitionId: " 1500 ", divisionId: "", teamId: "" } } }));
    expect(setStoredTeams.mock.calls[0][0][0].squadi).toEqual({ competitionId: "1500", divisionId: "", teamId: 0 });
    setStoredTeams.mockClear();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", squadi: { competitionId: "", divisionId: "", teamId: "" } } }));
    expect("squadi" in setStoredTeams.mock.calls[0][0][0]).toBe(false);
  });
});

// Both on one registry entry: a season with two feeds, and other competitions
// beside it. Neither is stored at the other's expense.
describe("two Squadi feeds and other competitions on one team", () => {
  const McKay = { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944 };
  const McKain = { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 };
  const WINTER = { competitionId: "1750", divisionId: "20001", teamId: 300123 };

  it("POST stores the two feeds, the competitions (each with an id of its own) and the document's sides together", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "U9 Academy", ageGroup: "U9", password: "gold-roo-99", squadi: [McKay, McKain],
      competitions: [{ name: "Winterfest", squadi: { ...WINTER, teamId: "300123" } }, { name: "Premier Invitational" }]
    } }));
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0][0];
    expect(stored.squadi).toEqual([McKay, McKain]);
    expect(stored.competitions.map((c) => [c.name, c.squadi || null])).toEqual([["Winterfest", WINTER], ["Premier Invitational", null]]);
    expect(stored.competitions.every((c) => /^c[0-9a-f]{8}$/.test(c.id))).toBe(true);
    expect(setData.mock.calls[0][1].team.sides).toEqual(["McKay", "McKain"]);
    // A competition is not a side: nothing of it is written to the document.
    expect(JSON.stringify(setData.mock.calls[0][1])).not.toMatch(/Winterfest/);
  });

  it("GET returns both, and an edit to one leaves the other as it was", async () => {
    const comps = [{ id: "cwinter01", name: "Winterfest", squadi: WINTER }];
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", squadi: [McKay, McKain], competitions: comps }]);
    getData.mockResolvedValue({ team: { name: "U9 Academy", sides: ["McKay", "McKain"] }, players: [], fixtures: [] });
    const { GET, PATCH } = await asAdmin();
    const listed = (await (await GET()).json()).teams.find((t) => t.slug === "u9");
    expect(listed.squadi).toEqual([McKay, McKain]);
    expect(listed.competitions).toEqual(comps);
    // Rename the competition: the two feeds and the sides are untouched.
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", competitions: [{ id: "cwinter01", name: "Winterfest 2027", squadi: WINTER }] } }))).status).toBe(200);
    const stored = () => setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "u9");
    let saved = stored();
    expect(saved.squadi).toEqual([McKay, McKain]);
    expect(saved.competitions).toEqual([{ id: "cwinter01", name: "Winterfest 2027", squadi: WINTER }]);
    expect(setData).not.toHaveBeenCalled(); // nothing document-held changed
    // Go back to one season feed: the competitions stay, the sides go.
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", squadi: { competitionId: "1844", divisionId: "12962", teamId: 133944 } } }))).status).toBe(200);
    saved = stored();
    expect(saved.squadi).toEqual({ competitionId: "1844", divisionId: "12962", teamId: 133944 });
    expect(saved.competitions).toEqual(comps);
    expect("sides" in setData.mock.calls.at(-1)[1].team).toBe(false);
  });

  it("a bad label refuses the whole save: the competitions sent with it are not stored either", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", squadi: [McKay, McKain] }]);
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", squadi: [McKay, { ...McKain, label: "" }], competitions: [{ name: "Winterfest", squadi: WINTER }] } }));
    expect(res.status).toBe(400);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });
});

// A draw's website link: a copy of the page it is on, stored beside its ids
// on the registry entry (the season's feed, or the competition).
describe("website links — a copy of each draw's page", () => {
  const SEASON = "https://registration.squadi.com/liveScoreSeasonFixture?organisationKey=b0e92958&competitionUniqueKey=4a2f&divisionId=10661&teamId=110020";
  const WINTER = "https://footballqueensland.com.au/winterfest/draw/";
  const PREMIER = "https://premierinvitational.dribl.com/fixtures?season=RwNlzVMdjr&club=PydoO0nJdD";
  const IDS = { competitionId: "1439", divisionId: "10661", teamId: "110020" };
  const NOT_ONE = "A website link should be a full address starting with https://";
  const stored = () => setStoredTeams.mock.calls[0][0][0];

  it("POST stores the season's link on its feed and each competition's on its entry", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: {
      name: "U10 Red", password: "red-code-1", squadi: { ...IDS, link: "  " + SEASON + " " },
      competitions: [{ name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: "300123" }, link: WINTER }, { name: "Premier Invitational", link: PREMIER }, { name: "Cup" }]
    } }));
    expect(res.status).toBe(200);
    expect(stored().squadi).toEqual({ competitionId: "1439", divisionId: "10661", teamId: 110020, link: SEASON });
    expect(stored().competitions.map((c) => [c.name, c.link])).toEqual([["Winterfest", WINTER], ["Premier Invitational", PREMIER], ["Cup", undefined]]);
    expect("link" in stored().competitions[2]).toBe(false);
    // Links live on the registry only: none of them goes into the team's document.
    expect(JSON.stringify(setData.mock.calls[0][1])).not.toMatch(/squadi\.com|footballqueensland|dribl/);
  });

  it("POST with two feeds stores each one's link with it", async () => {
    const { POST } = await asAdmin();
    await POST(fakeRequest({ body: { name: "U9 Academy", password: "u9-code-1", squadi: [
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: "133944", link: SEASON },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: "133943" }
    ] } }));
    expect(stored().squadi).toEqual([
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944, link: SEASON },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }
    ]);
    expect(setData.mock.calls[0][1].team.sides).toEqual(["McKay", "McKain"]);
  });

  it("a season's link can be saved before its ids are known, and is nothing to sync", async () => {
    const { POST, GET } = await asAdmin();
    await POST(fakeRequest({ body: { name: "U11 Blue", password: "blue-code-1", squadi: { competitionId: "", divisionId: "", teamId: "", link: SEASON } } }));
    expect(stored().squadi).toEqual({ competitionId: "", divisionId: "", teamId: 0, link: SEASON });
    getStoredTeams.mockResolvedValue([stored()]);
    const listed = (await (await GET()).json()).teams.find((t) => t.slug === "u11-blue");
    expect(listed.squadi).toEqual({ competitionId: "", divisionId: "", teamId: 0, link: SEASON });
  });

  it("refuses a link that is not a plain https address, naming its row, and stores nothing", async () => {
    const { POST, PATCH } = await asAdmin();
    for (const [body, sentence] of [
      [{ squadi: { ...IDS, link: "registration.squadi.com/liveScoreSeasonFixture" } }, "Main league: " + NOT_ONE],
      [{ squadi: { ...IDS, link: "http://registration.squadi.com/x" } }, "Main league: " + NOT_ONE],
      [{ squadi: IDS, competitions: [{ name: "Winterfest", link: "javascript:alert(1)" }] }, "Winterfest: " + NOT_ONE],
      [{ competitions: [{ name: "Premier Invitational", link: "https://user:pw@premierinvitational.dribl.com/fixtures" }] }, "Premier Invitational: " + NOT_ONE],
      [{ competitions: [{ name: "Cup", link: "https://x.example/" + "a".repeat(1000) }] }, "Cup: A website link can be at most 1000 characters"]
    ]) {
      const res = await POST(fakeRequest({ body: { name: "U10 Red", password: "red-code-1", ...body } }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: sentence, at: "fixtures" });
    }
    getStoredTeams.mockResolvedValue([{ slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k", squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020, link: SEASON } }]);
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", name: "Renamed", competitions: [{ name: "Winterfest", link: "www.fq.com.au" }] } }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Winterfest: " + NOT_ONE, at: "fixtures" });
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });

  it("PATCH adds, changes and removes links; one that is not sent goes with its row", async () => {
    const existing = {
      slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k",
      squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020, link: SEASON },
      competitions: [{ id: "cwinter01", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } }, { id: "cprem0001", name: "Premier Invitational", link: PREMIER }]
    };
    getStoredTeams.mockResolvedValue([existing]);
    const { PATCH } = await asAdmin();
    // Winterfest gains a link, Premier's changes, the season's is removed (its row is sent without one).
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020 },
      competitions: [{ id: "cwinter01", name: "Winterfest", squadi: existing.competitions[0].squadi, link: WINTER }, { id: "cprem0001", name: "Premier Invitational", link: PREMIER + "&league=RNEQXMoZNv" }] } }));
    expect(stored().squadi).toEqual({ competitionId: "1439", divisionId: "10661", teamId: 110020 });
    expect(stored().competitions).toEqual([
      { id: "cwinter01", name: "Winterfest", squadi: existing.competitions[0].squadi, link: WINTER },
      { id: "cprem0001", name: "Premier Invitational", link: PREMIER + "&league=RNEQXMoZNv" }
    ]);
  });

  it("PATCH that touches neither list leaves every link where it was", async () => {
    const existing = {
      slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k",
      squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020, link: SEASON },
      competitions: [{ id: "cprem0001", name: "Premier Invitational", link: PREMIER }]
    };
    getStoredTeams.mockResolvedValue([existing]);
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", name: "U10 Reds" } }));
    expect(stored().squadi).toEqual(existing.squadi);
    expect(stored().competitions).toEqual(existing.competitions);
  });

  it("a season sent empty is removed, link and all; the document's sides go with it", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u10-red", name: "U10 Red", password: "red-code-1", calendarKey: "k", squadi: { competitionId: "", divisionId: "", teamId: 0, link: SEASON } }]);
    getData.mockResolvedValue({ team: { name: "U10 Red", sides: ["McKay", "McKain"] }, players: [], fixtures: [] });
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10-red", squadi: {} } }));
    expect("squadi" in stored()).toBe(false);
    expect("sides" in setData.mock.calls[0][1].team).toBe(false);
  });

  it("GET lists each draw's link with its ids, for one feed or two", async () => {
    getStoredTeams.mockResolvedValue([
      { slug: "one", name: "One", password: "one-code-1", squadi: { competitionId: "1439", divisionId: "10661", teamId: 110020, link: SEASON }, competitions: [{ id: "cprem0001", name: "Premier Invitational", link: PREMIER }] },
      { slug: "two", name: "Two", password: "two-code-1", squadi: [{ label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944, link: SEASON }, { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943, link: WINTER }] }
    ]);
    const { GET } = await asAdmin();
    const teams = (await (await GET()).json()).teams;
    const one = teams.find((t) => t.slug === "one"), two = teams.find((t) => t.slug === "two");
    expect(one.squadi.link).toBe(SEASON);
    expect(one.competitions).toEqual([{ id: "cprem0001", name: "Premier Invitational", link: PREMIER }]);
    expect(two.squadi.map((f) => [f.label, f.link])).toEqual([["McKay", SEASON], ["McKain", WINTER]]);
  });

  it("two rows still need their ids: a second row with only a link is refused, as a second row with nothing else is", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "U9 Academy", password: "u9-code-1", squadi: [
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: "133944" },
      { label: "McKain", competitionId: "", divisionId: "", teamId: "", link: WINTER }
    ] } }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "each Squadi team needs its competition ID, division ID and team ID", at: "fixtures" });
    expect(setStoredTeams).not.toHaveBeenCalled();
  });
});

// A competition whose draw is on Dribl: its fixtures request is stored on the
// registry entry (lib/dribl.js, the real module). A link that is not one, or a
// competition given both sources, refuses the save with a sentence.
describe("a competition on Dribl", () => {
  const REQUEST = "https://mc-api.dribl.com/api/fixtures?date_range=all&season=S1&competition=C1&league=L1&club=CL1&tenant=T1&timezone=Australia%2FBrisbane";
  const IDS = { competitionId: "1750", divisionId: "20001", teamId: 300123 };
  const create = async (competitions) => {
    const { POST } = await asAdmin();
    return POST(fakeRequest({ body: { name: "U9 Academy", ageGroup: "U9", password: "gold-roo-99", competitions } }));
  };

  it("POST stores the request tidied, with the team's name when one is given, beside a Squadi competition", async () => {
    const res = await create([
      { name: "Winterfest", squadi: IDS },
      { name: "Premier Invitational", dribl: { url: "  " + REQUEST + "&cursor=abc  ", team: " Olympic FC U9 " } }
    ]);
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0].find((t) => t.name === "U9 Academy");
    expect(stored.competitions.map(({ id: _id, ...rest }) => rest)).toEqual([
      { name: "Winterfest", squadi: IDS },
      { name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9" } }
    ]);
    // The draw's source is registry-only: nothing of it goes on the team document.
    expect(JSON.stringify(setData.mock.calls[0][1])).not.toMatch(/dribl/i);
  });

  it("POST refuses a link that is not a Dribl fixtures request, and a competition with both sources; nothing is stored", async () => {
    let res = await create([{ name: "Premier Invitational", dribl: { url: "https://premierinvitational.dribl.com/fixtures?season=S1" } }]);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Premier Invitational: That is not a Dribl fixtures request. It should start with https://mc-api.dribl.com/api/fixtures?");
    res = await create([{ name: "Both", squadi: IDS, dribl: { url: REQUEST } }]);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Both: A competition gets its draw from one place: Squadi, Dribl or Majestri.");
    expect(setStoredTeams).not.toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });

  it("GET returns it for the edit form, and PATCH can add, change and take it away", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", competitions: [{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST } }] }]);
    const { GET, PATCH } = await asAdmin();
    const listed = (await (await GET()).json()).teams.find((t) => t.slug === "u9");
    expect(listed.competitions).toEqual([{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST } }]);
    const stored = () => setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "u9").competitions;
    // Add the team's name.
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", competitions: [{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9 White" } }] } }))).status).toBe(200);
    expect(stored()).toEqual([{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9 White" } }]);
    // Clear the request: the competition stays, with no source, under the same id.
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", competitions: [{ id: "cprem", name: "Premier Invitational", dribl: { url: "", team: "" } }] } }))).status).toBe(200);
    expect(stored()).toEqual([{ id: "cprem", name: "Premier Invitational" }]);
    // Swap it for Squadi ids.
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", competitions: [{ id: "cprem", name: "Premier Invitational", squadi: IDS }] } }))).status).toBe(200);
    expect(stored()).toEqual([{ id: "cprem", name: "Premier Invitational", squadi: IDS }]);
  });

  it("PATCH refuses a bad link and changes nothing", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", competitions: [{ id: "cprem", name: "Premier Invitational", dribl: { url: REQUEST } }] }]);
    const { PATCH } = await asAdmin();
    const res = await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", name: "Renamed", competitions: [{ id: "cprem", name: "Premier Invitational", dribl: { url: "https://evil.example/api/fixtures?tenant=T1" } }] } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/^Premier Invitational: That is not a Dribl fixtures request\./);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });
});

describe("a competition on Majestri", () => {
  const MCOMP = "https://riversidefc.majestri.com.au/comp-summary?compID=9001";
  const create = async (competitions) => {
    const { POST } = await asAdmin();
    return POST(fakeRequest({ body: { name: "U9 Academy", ageGroup: "U9", password: "gold-roo-99", competitions } }));
  };

  it("POST stores the competition's page with our team, and its website link, on the registry only", async () => {
    const res = await create([{ name: "Winter Fives", majestri: { url: `${MCOMP}&x=1`, team: " Riverside Rockets " }, link: "https://riversidefc.majestri.com.au/team-summary?teamID=7001&compID=9001" }]);
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0].find((t) => t.name === "U9 Academy");
    expect(stored.competitions.map(({ id: _id, ...rest }) => rest)).toEqual([
      { name: "Winter Fives", majestri: { url: MCOMP, team: "Riverside Rockets" }, link: "https://riversidefc.majestri.com.au/team-summary?teamID=7001&compID=9001" }
    ]);
    expect(JSON.stringify(setData.mock.calls[0][1])).not.toMatch(/majestri/i);
  });

  it("POST refuses one with no team chosen, or with another source beside it, and stores nothing", async () => {
    let res = await create([{ name: "Winter Fives", majestri: { url: MCOMP } }]);
    expect([res.status, (await res.json()).error]).toEqual([400, "Winter Fives: Choose your team from the names on the Majestri page."]);
    res = await create([{ name: "Both", squadi: { competitionId: "1", divisionId: "2", teamId: 3 }, majestri: { url: MCOMP, team: "A" } }]);
    expect([res.status, (await res.json()).error]).toEqual([400, "Both: A competition gets its draw from one place: Squadi, Dribl or Majestri."]);
    expect(setStoredTeams).not.toHaveBeenCalled();
  });

  it("GET returns it for the edit form, and PATCH can change its team and take it away", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u9", name: "U9 Academy", password: "code-u9", competitions: [{ id: "cfives", name: "Winter Fives", majestri: { url: MCOMP, team: "Riverside Rockets" } }] }]);
    const { GET, PATCH } = await asAdmin();
    expect((await (await GET()).json()).teams.find((t) => t.slug === "u9").competitions).toEqual([{ id: "cfives", name: "Winter Fives", majestri: { url: MCOMP, team: "Riverside Rockets" } }]);
    const stored = () => setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "u9").competitions;
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", competitions: [{ id: "cfives", name: "Winter Fives", majestri: { url: MCOMP, team: "Hilltop Hawks" } }] } }))).status).toBe(200);
    expect(stored()).toEqual([{ id: "cfives", name: "Winter Fives", majestri: { url: MCOMP, team: "Hilltop Hawks" } }]);
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u9", competitions: [{ id: "cfives", name: "Winter Fives" }] } }))).status).toBe(200);
    expect(stored()).toEqual([{ id: "cfives", name: "Winter Fives" }]);
  });
});

describe("the season's own name", () => {
  it("POST keeps the name the club calls the season, tidied and cut to size, on the registry only", async () => {
    const { POST } = await asAdmin();
    const res = await POST(fakeRequest({ body: { name: "U10 Academy", ageGroup: "U10", password: "gold-roo-77", seasonName: "  Academy   League  " } }));
    expect(res.status).toBe(200);
    const stored = setStoredTeams.mock.calls[0][0].find((t) => t.name === "U10 Academy");
    expect(stored.seasonName).toBe("Academy League");
    expect(JSON.stringify(setData.mock.calls[0][1])).not.toMatch(/Academy League/);
    const long = await (await asAdmin()).POST(fakeRequest({ body: { name: "U11 Academy", ageGroup: "U11", password: "gold-roo-78", seasonName: "x".repeat(60) } }));
    expect(long.status).toBe(200);
    expect(setStoredTeams.mock.calls.at(-1)[0].find((t) => t.name === "U11 Academy").seasonName).toHaveLength(40);
  });

  it("GET returns it for the edit form, and PATCH changes it or, sent empty, takes it away", async () => {
    getStoredTeams.mockResolvedValue([{ slug: "u10", name: "U10 Academy", password: "code-u10", seasonName: "Academy League" }]);
    const { GET, PATCH } = await asAdmin();
    expect((await (await GET()).json()).teams.find((t) => t.slug === "u10").seasonName).toBe("Academy League");
    const stored = () => setStoredTeams.mock.calls.at(-1)[0].find((t) => t.slug === "u10");
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10", seasonName: "Spring League" } }))).status).toBe(200);
    expect(stored().seasonName).toBe("Spring League");
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10", seasonName: "  " } }))).status).toBe(200);
    expect(stored()).not.toHaveProperty("seasonName");
    // Not sent at all, it is left as it was.
    getStoredTeams.mockResolvedValue([{ slug: "u10", name: "U10 Academy", password: "code-u10", seasonName: "Academy League" }]);
    expect((await PATCH(fakeRequest({ body: { changedOnly: true, slug: "u10", name: "U10 Academy Blue" } }))).status).toBe(200);
    expect(stored().seasonName).toBe("Academy League");
  });
});

describe("the team's own logo: its size in the circle and the website it came from", () => {
  const LOGO = "data:image/png;base64,TE9HTw==";
  const stored = [{ slug: "wiz-l", name: "Wiz L", password: "code-l" }];

  it("lists each team's logo size and website, but never the picture, which ?logo=<slug> sends on its own", async () => {
    getStoredTeams.mockResolvedValue(stored);
    getData.mockImplementation(async (slug) => (slug === "wiz-l" ? { team: { name: "Wiz L", logo: LOGO, logoFill: 1.3, logoSite: "https://valleywanderers.example/" } } : null));
    const { GET } = await asAdmin();
    const listed = (await (await GET(fakeRequest({ url: "http://localhost/api/teams" }))).json()).teams.find((t) => t.slug === "wiz-l");
    expect(listed).toMatchObject({ hasLogo: true, logoFill: 1.3, logoSite: "https://valleywanderers.example/" });
    expect(JSON.stringify(listed)).not.toContain(LOGO);
    let res = await GET(fakeRequest({ url: "http://localhost/api/teams?logo=wiz-l" }));
    expect(await res.json()).toEqual({ logo: LOGO });
    res = await GET(fakeRequest({ url: "http://localhost/api/teams?logo=env-a" }));
    expect(await res.json()).toEqual({ logo: "" });
    res = await GET(fakeRequest({ url: "http://localhost/api/teams?logo=nobody" }));
    expect(res.status).toBe(404);
  });

  it("only someone who runs the team gets its logo", async () => {
    const { GET } = await loadRoute();
    auth.mockResolvedValue({ user: { email: "parent@a.com" } });
    expect((await GET(fakeRequest({ url: "http://localhost/api/teams?logo=env-a" }))).status).toBe(403);
  });

  it("a new team keeps its logo's size and website, and none without a logo", async () => {
    const { POST } = await asAdmin();
    await POST(fakeRequest({ body: { name: "Wiz M", password: "brave-boot-20", logo: LOGO, logoFill: 1.22, logoSite: "valleywanderers.example" } }));
    expect(setData.mock.calls[0][1].team).toMatchObject({ logo: LOGO, logoFill: 1.2, logoSite: "https://valleywanderers.example/" });
    setData.mockClear();
    await POST(fakeRequest({ body: { name: "Wiz N", password: "brave-boot-21", logoFill: 1.4, logoSite: "valleywanderers.example" } }));
    expect(setData.mock.calls[0][1].team.logo).toBe("");
    expect("logoFill" in setData.mock.calls[0][1].team).toBe(false);
  });

  it("an edit resizes the logo there is, changes its website, or takes the logo away", async () => {
    getStoredTeams.mockResolvedValue(stored);
    const doc = () => ({ team: { name: "Wiz L", logo: LOGO, logoFill: 1.3, logoSite: "https://old.example/" }, players: [] });
    getData.mockImplementation(async () => doc());
    const { PATCH } = await asAdmin();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-l", logoFill: 1.5, logoSite: "https://valleywanderers.example/club" } }));
    expect(setData.mock.calls[0][1].team).toMatchObject({ logo: LOGO, logoFill: 1.5, logoSite: "https://valleywanderers.example/club" });
    setData.mockClear();
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-l", logo: "", logoFill: 1.5, logoSite: "" } }));
    const team = setData.mock.calls[0][1].team;
    expect("logo" in team).toBe(false);
    expect([team.logoFill, team.logoSite]).toEqual([1, ""]);
    setData.mockClear();
    // Anything else that isn't a logo leaves the one there alone.
    await PATCH(fakeRequest({ body: { changedOnly: true, slug: "wiz-l", logo: "https://valleywanderers.example/crest.png" } }));
    expect(setData.mock.calls[0][1].team).toMatchObject({ logo: LOGO, logoFill: 1.3 });
  });
});
