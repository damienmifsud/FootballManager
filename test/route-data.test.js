import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";
import { brisbaneTodayISO } from "@/lib/visibility";
import { READ_ONLY_MESSAGE } from "@/lib/viewer";

// /api/data: GET is any-member read, redacted server-side for parents and
// viewers by lib/visibility (real module, not mocked here); POST is the
// coach-hat-only whole-object write in account mode, with the fields owned by
// the narrow routes protected by lib/protect (real module). The route sits on
// the REAL lib/viewer and lib/hats: the worn hat (memberships + the act_as
// cookie) decides what a login may see and do, so intent lives in membership
// roles here. In legacy team-code mode the site_auth cookie maps to one team
// and everyone with the code can read AND write the full document (the
// original access model, no roles). AUTH_ON is read at module load, so each
// block re-imports the route with the right env.
const { auth, getData, setData, teamBySlug, teamFromCookieHeader, membershipsForEmail, viewingAs } = vi.hoisted(() => ({
  auth: vi.fn(), getData: vi.fn(), setData: vi.fn(),
  teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn(),
  membershipsForEmail: vi.fn(), viewingAs: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", async () => ({ getData, setData, updateData: (await import("./storeStandIn.js")).updateVia(getData, setData) }));
vi.mock("@/lib/teams", () => ({ teamBySlug, teamFromCookieHeader }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, viewingAs }));

let savedSecret;
beforeEach(() => {
  vi.clearAllMocks();
  savedSecret = process.env.AUTH_SECRET;
  // clearAllMocks keeps implementations, so undo the view-as tests' stub.
  viewingAs.mockReturnValue(null);
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = savedSecret;
});

async function loadRoute({ authOn }) {
  if (authOn) process.env.AUTH_SECRET = "test-secret"; else delete process.env.AUTH_SECRET;
  vi.resetModules();
  return import("@/app/api/data/route");
}

function signedIn({ email = "mum@a.com", slug = "a", role = "parent" } = {}) {
  auth.mockResolvedValue({ user: { email } });
  membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: slug, role, ...(role === "parent" ? { playerId: "p1" } : {}) }] });
  teamBySlug.mockReturnValue({ slug });
}

// A coach whose child plays on the same team: two hats, act_as picks one.
function coachParentSignedIn() {
  auth.mockResolvedValue({ user: { email: "coach@a.com" } });
  membershipsForEmail.mockResolvedValue({ memberships: [
    { teamSlug: "a", role: "coach" },
    { teamSlug: "a", role: "parent", playerId: "p1", playerName: "Sam" }
  ] });
  teamBySlug.mockReturnValue({ slug: "a" });
}

describe("account mode (AUTH_SECRET set)", () => {
  describe("GET /api/data", () => {
    it("401s when not signed in", async () => {
      auth.mockResolvedValue(null);
      const { GET } = await loadRoute({ authOn: true });
      expect((await GET(fakeRequest())).status).toBe(401);
    });

    it("401s when the caller has no memberships", async () => {
      auth.mockResolvedValue({ user: { email: "x@y.com" } });
      membershipsForEmail.mockResolvedValue({ memberships: [] });
      const { GET } = await loadRoute({ authOn: true });
      expect((await GET(fakeRequest())).status).toBe(401);
    });

    it("returns the team data to any member", async () => {
      signedIn();
      getData.mockResolvedValue({ team: { name: "A" } });
      const { GET } = await loadRoute({ authOn: true });
      const res = await GET(fakeRequest());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ team: { name: "A" } });
      expect(getData).toHaveBeenCalledWith("a");
    });

    it("sends each competition's format from the club's set-up with the document, to a parent too", async () => {
      signedIn();
      const FIVES = { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 };
      teamBySlug.mockReturnValue({ slug: "a", competitions: [{ id: "cfives", name: "Summer Fives", format: FIVES }, { id: "cwinter", name: "Winter Cup" }] });
      getData.mockResolvedValue({ team: { name: "A" }, fixtures: [{ id: "f1", comp: "cfives" }] });
      const { GET } = await loadRoute({ authOn: true });
      expect(await (await GET(fakeRequest())).json()).toEqual({ team: { name: "A" }, fixtures: [{ id: "f1", comp: "cfives" }], competitionFormats: { cfives: FIVES } });
    });

    it("resolves the team from the validated team_slug cookie", async () => {
      auth.mockResolvedValue({ user: { email: "mum@x.com" } });
      membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1" }, { teamSlug: "b", role: "parent", playerId: "p2" }] });
      teamBySlug.mockReturnValue({ slug: "b" });
      getData.mockResolvedValue({});
      const { GET } = await loadRoute({ authOn: true });
      await GET(fakeRequest({ cookies: { team_slug: "b" } }));
      expect(teamBySlug).toHaveBeenCalledWith("b");
    });

    it("names the team it answers for in X-Team-Slug, with a document or without one", async () => {
      // The cookie can be changed by another tab, so a page tells by this
      // header whether an answer is for the team it loaded.
      auth.mockResolvedValue({ user: { email: "mum@x.com" } });
      membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1" }, { teamSlug: "b", role: "parent", playerId: "p2" }] });
      teamBySlug.mockReturnValue({ slug: "b" });
      getData.mockResolvedValue({ team: { name: "B" } });
      const { GET } = await loadRoute({ authOn: true });
      const res = await GET(fakeRequest({ cookies: { team_slug: "b" } }));
      expect(res.headers.get("X-Team-Slug")).toBe("b");
      expect(await res.json()).toEqual({ team: { name: "B" } }); // the document itself is unchanged
      teamBySlug.mockReturnValue({ slug: "a" });
      getData.mockResolvedValue(null);
      const empty = await GET(fakeRequest({ cookies: { team_slug: "a" } }));
      expect(await empty.json()).toBeNull();
      expect(empty.headers.get("X-Team-Slug")).toBe("a");
      // An error names no team.
      auth.mockResolvedValue(null);
      expect((await GET(fakeRequest())).headers.get("X-Team-Slug")).toBeNull();
    });

    it("409s (pick a team) when the caller has several teams and no usable team_slug cookie", async () => {
      auth.mockResolvedValue({ user: { email: "mum@x.com" } });
      membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1" }, { teamSlug: "b", role: "parent", playerId: "p2" }] });
      const { GET, POST } = await loadRoute({ authOn: true });
      const res = await GET(fakeRequest());
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/pick a team/i);
      expect((await GET(fakeRequest({ cookies: { team_slug: "forged" } }))).status).toBe(409);
      expect((await POST(fakeRequest({ body: {} }))).status).toBe(409);
      expect(getData).not.toHaveBeenCalled();
      expect(setData).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/data", () => {
    it("403s for a non-coach member", async () => {
      signedIn();
      const { POST } = await loadRoute({ authOn: true });
      const res = await POST(fakeRequest({ body: { team: { name: "hacked" } } }));
      expect(res.status).toBe(403);
      expect(setData).not.toHaveBeenCalled();
    });

    it("writes the whole document for a coach", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      getData.mockResolvedValue(null);
      setData.mockResolvedValue();
      const { POST } = await loadRoute({ authOn: true });
      const body = { team: { name: "A" }, fixtures: [] };
      const res = await POST(fakeRequest({ body }));
      expect(res.status).toBe(200);
      expect(setData).toHaveBeenCalledWith("a", body);
    });

    // lib/saveGuard.js: each whole-document save is numbered and marked with
    // the page that made it; a page that loaded an older number is refused
    // unless the last save was its own.
    describe("a page out of date", () => {
      const stored = { team: { name: "A" }, fixtures: [{ id: "f1" }, { id: "f2" }], _rev: 4, _page: "pB" };
      it("is refused when another page saved since it loaded, and nothing is written", async () => {
        signedIn({ email: "coach@a.com", role: "coach" });
        getData.mockResolvedValue(stored);
        const { POST, STALE } = await loadRoute({ authOn: true });
        const res = await POST(fakeRequest({ body: { team: { name: "A" }, fixtures: [{ id: "f1" }], _rev: 3, _page: "pA" } }));
        expect(res.status).toBe(412);
        expect(await res.json()).toMatchObject({ stale: true });
        expect(setData).not.toHaveBeenCalled();
      });
      it("saves, numbered one on, when it loaded the latest", async () => {
        signedIn({ email: "coach@a.com", role: "coach" });
        getData.mockResolvedValue(stored);
        setData.mockResolvedValue();
        const { POST } = await loadRoute({ authOn: true });
        const res = await POST(fakeRequest({ body: { team: { name: "A" }, fixtures: [{ id: "f1" }], _rev: 4, _page: "pA" } }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true, rev: 5 });
        expect(setData.mock.calls[0][1]).toMatchObject({ fixtures: [{ id: "f1" }], _rev: 5, _page: "pA" });
      });
      it("its own saves one after another never refuse each other", async () => {
        signedIn({ email: "coach@a.com", role: "coach" });
        getData.mockResolvedValue(stored);
        setData.mockResolvedValue();
        const { POST } = await loadRoute({ authOn: true });
        const res = await POST(fakeRequest({ body: { team: { name: "A" }, fixtures: [], _rev: 2, _page: "pB" } }));
        expect(res.status).toBe(200);
      });
      it("a page that says no number is taken as before", async () => {
        signedIn({ email: "coach@a.com", role: "coach" });
        getData.mockResolvedValue(stored);
        setData.mockResolvedValue();
        const { POST } = await loadRoute({ authOn: true });
        expect((await POST(fakeRequest({ body: { team: { name: "A" }, fixtures: [] } }))).status).toBe(200);
      });
      it("a reader never gets which page saved", async () => {
        signedIn({ email: "coach@a.com", role: "coach" });
        getData.mockResolvedValue(stored);
        const { GET } = await loadRoute({ authOn: true });
        const got = await (await GET(fakeRequest())).json();
        expect(got._rev).toBe(4);
        expect("_page" in got).toBe(false);
      });
    });

    it("keeps an RSVP written between the coach's GET and their POST", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      // What is stored now: a parent replied to f1 after the coach's page loaded.
      getData.mockResolvedValue({
        team: { name: "A" },
        players: [{ id: "p1", name: "Sam" }],
        fixtures: [{ id: "f1", round: 1, availability: { p1: { status: "in", by: "Mum", at: 5 } } }]
      });
      setData.mockResolvedValue();
      const { POST } = await loadRoute({ authOn: true });
      // What the coach's tab posts: the same fixture with a score typed in and
      // the empty availability it loaded with.
      const body = {
        team: { name: "A" },
        players: [{ id: "p1", name: "Sam" }],
        fixtures: [{ id: "f1", round: 1, us: 2, them: 0, availability: {} }]
      };
      const res = await POST(fakeRequest({ body }));
      expect(res.status).toBe(200);
      const [slug, saved] = setData.mock.calls[0];
      expect(slug).toBe("a");
      expect(saved.fixtures[0]).toEqual({ id: "f1", round: 1, us: 2, them: 0, availability: { p1: { status: "in", by: "Mum", at: 5 } } });
      expect(body.fixtures[0].availability).toEqual({}); // the request body is not mutated
    });

    it("keeps a league set-up saved through /api/league after the coach's dashboard loaded", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      // What is stored now: the league page saved its set-up through its own route.
      const squadi = { mode: "url", url: "https://registration.squadi.com/liveScoreSeasonFixture?x=1", org: "o", yearId: "8", comp: "c", divisionId: "1", teamId: "2" };
      getData.mockResolvedValue({ team: { name: "A" }, fixtures: [{ id: "f1", round: 1 }], squadi });
      setData.mockResolvedValue();
      const { POST } = await loadRoute({ authOn: true });
      // What the dashboard tab posts: the copy it loaded before that, with a score typed in.
      const body = { team: { name: "A" }, fixtures: [{ id: "f1", round: 1, us: 2, them: 0 }] };
      const res = await POST(fakeRequest({ body }));
      expect(res.status).toBe(200);
      expect(setData.mock.calls[0][1]).toEqual({ ...body, squadi });
      expect("squadi" in body).toBe(false); // the request body is not mutated
    });

    it("never writes a league set-up itself: /api/league is the only way in, link check included", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      setData.mockResolvedValue();
      const { POST } = await loadRoute({ authOn: true });
      const stored = { mode: "url", url: "https://registration.squadi.com/liveScoreSeasonFixture?x=1", org: "o", yearId: "8", comp: "c", divisionId: "1", teamId: "2" };
      const hostile = { mode: "url", url: "https://evil.example/phish" };
      // A league tab left open from before /api/league existed posts the whole
      // document with the old hard-coded default (another team's draw) in it.
      const oldDefault = { mode: "builder", url: "", org: "b0e92958-980b-4da0-9ec9-a9c2597b06f0", yearId: "8", comp: "58ec2bda-ceed-48f2-a33e-5b9d13cc30e8", divisionId: "10661", teamId: "110013" };
      const doc = { team: { name: "A" }, fixtures: [{ id: "f1", round: 1 }] };

      // The team has no set-up: none is created, whatever is sent. The rest is saved.
      for (const squadi of [hostile, oldDefault]) {
        setData.mockClear();
        getData.mockResolvedValue(doc);
        expect((await POST(fakeRequest({ body: { ...doc, squadi } }))).status).toBe(200);
        expect(setData.mock.calls[0][1]).toEqual(doc);
      }
      // The team has one: it is kept.
      setData.mockClear();
      getData.mockResolvedValue({ ...doc, squadi: stored });
      expect((await POST(fakeRequest({ body: { ...doc, squadi: hostile } }))).status).toBe(200);
      expect(setData.mock.calls[0][1]).toEqual({ ...doc, squadi: stored });
      // Nothing usable is stored (no document yet, or one that is not an object): still none.
      for (const nothing of [null, []]) {
        setData.mockClear();
        getData.mockResolvedValue(nothing);
        expect((await POST(fakeRequest({ body: { ...doc, squadi: hostile } }))).status).toBe(200);
        expect(setData.mock.calls[0][1]).toEqual(doc);
      }
    });

    it("keeps the competition squads picked through /api/competition-squad, and never writes any itself", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      setData.mockResolvedValue();
      const { POST } = await loadRoute({ authOn: true });
      const competitionSquads = { cwinter: ["p1"] };
      const doc = { team: { name: "A" }, players: [{ id: "p1", name: "Sam" }, { id: "p2", name: "Ava" }], fixtures: [{ id: "f1", round: 1 }] };
      // A dashboard tab loaded before the coach picked the squad saves a score: the pick stays.
      getData.mockResolvedValue({ ...doc, competitionSquads });
      const body = { ...doc, fixtures: [{ id: "f1", round: 1, us: 2, them: 0 }] };
      expect((await POST(fakeRequest({ body }))).status).toBe(200);
      expect(setData.mock.calls[0][1]).toEqual({ ...body, competitionSquads });
      expect("competitionSquads" in body).toBe(false); // the request body is not mutated
      // A copy carrying squads of its own (older, or made up) cannot replace the stored ones...
      setData.mockClear();
      expect((await POST(fakeRequest({ body: { ...doc, competitionSquads: { cwinter: ["p2"], cother: ["p1"] } } }))).status).toBe(200);
      expect(setData.mock.calls[0][1]).toEqual({ ...doc, competitionSquads });
      // ...nor create any on a document that has none.
      setData.mockClear();
      getData.mockResolvedValue(doc);
      expect((await POST(fakeRequest({ body: { ...doc, competitionSquads: { cwinter: ["p2"] } } }))).status).toBe(200);
      expect(setData.mock.calls[0][1]).toEqual(doc);
    });

    it("never saves the competition formats a read added: they are the club's set-up, not the team's document", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      setData.mockResolvedValue();
      const doc = { team: { name: "A" }, fixtures: [{ id: "f1", round: 1 }] };
      getData.mockResolvedValue(doc);
      const { POST } = await loadRoute({ authOn: true });
      expect((await POST(fakeRequest({ body: { ...doc, competitionFormats: { cfives: { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 } } } }))).status).toBe(200);
      expect(setData.mock.calls[0][1]).toEqual(doc);
    });

    it("keeps the team's settings and details changed since the coach's page loaded, taking only what the page changes", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      setData.mockResolvedValue();
      // What is stored now: since the coach's page loaded, another coach added
      // an assistant to the staff and changed what parents see.
      const team = {
        name: "A", whatsapp: "https://chat.whatsapp.com/old",
        staff: [{ role: "Head coach", name: "Byron" }, { role: "Assistant coach", name: "Sam" }],
        parentsSee: { planBeforeKickoff: true }
      };
      getData.mockResolvedValue({ team, fixtures: [{ id: "f1", round: 1 }] });
      const { POST } = await loadRoute({ authOn: true });
      // What the page posts: the team as it loaded, with a new WhatsApp link,
      // and the list of what that changes.
      const body = {
        team: { name: "A", whatsapp: "https://chat.whatsapp.com/new", staff: [{ role: "Head coach", name: "Byron" }], parentsSee: {} },
        fixtures: [{ id: "f1", round: 1 }],
        teamChanged: ["whatsapp"]
      };
      expect((await POST(fakeRequest({ body }))).status).toBe(200);
      const saved = setData.mock.calls[0][1];
      expect(saved).toEqual({ team: { ...team, whatsapp: "https://chat.whatsapp.com/new" }, fixtures: [{ id: "f1", round: 1 }] });
      expect("teamChanged" in saved).toBe(false); // the list is not stored
      expect(body.teamChanged).toEqual(["whatsapp"]); // the request body is not mutated
      // A page loaded before pages sent the list: its details go in as they
      // always did, but what parents see stays as stored.
      setData.mockClear();
      const { teamChanged, ...old } = body;
      expect((await POST(fakeRequest({ body: old }))).status).toBe(200);
      expect(setData.mock.calls[0][1].team).toEqual({ ...old.team, parentsSee: { planBeforeKickoff: true } });
    });

    it("keeps the team's knowledge added since the coach's page loaded when that page saves a score", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      setData.mockResolvedValue();
      // Since the coach's page loaded (holding the by-laws), another coach
      // added the ground map in Team settings.
      const knowledge = [{ id: "k1", name: "Club by-laws" }, { id: "k2", name: "Ground map" }];
      getData.mockResolvedValue({ team: { name: "A" }, fixtures: [{ id: "f1", round: 1 }], knowledge });
      const { POST } = await loadRoute({ authOn: true });
      const body = {
        team: { name: "A" }, fixtures: [{ id: "f1", round: 1, us: 2, them: 1 }], knowledge: [knowledge[0]],
        docChanged: ["fixtures"], teamChanged: []
      };
      expect((await POST(fakeRequest({ body }))).status).toBe(200);
      const saved = setData.mock.calls[0][1];
      expect(saved).toEqual({ team: { name: "A" }, fixtures: [{ id: "f1", round: 1, us: 2, them: 1 }], knowledge });
      expect(body.docChanged).toEqual(["fixtures"]); // the request body is not mutated
      // The page's own paste goes in as sent.
      setData.mockClear();
      const pasted = { ...body, knowledge: [knowledge[0], { id: "k3", name: "Kit list" }], docChanged: ["knowledge"] };
      expect((await POST(fakeRequest({ body: pasted }))).status).toBe(200);
      expect(setData.mock.calls[0][1].knowledge).toEqual(pasted.knowledge);
      expect("docChanged" in setData.mock.calls[0][1]).toBe(false);
    });

    it("403s a coach-parent acting as the parent (the worn hat decides)", async () => {
      coachParentSignedIn();
      getData.mockResolvedValue(null);
      setData.mockResolvedValue();
      const { POST } = await loadRoute({ authOn: true });
      const res = await POST(fakeRequest({ body: { team: { name: "A" } }, cookies: { act_as: "parent" } }));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "forbidden" });
      expect(setData).not.toHaveBeenCalled();
      // Without the act_as cookie the same login wears the coach hat and may write.
      expect((await POST(fakeRequest({ body: { team: { name: "A" } } }))).status).toBe(200);
      expect(setData).toHaveBeenCalledTimes(1);
    });

    it("400s a coach on malformed JSON without writing", async () => {
      signedIn({ email: "coach@a.com", role: "coach" });
      const { POST } = await loadRoute({ authOn: true });
      const res = await POST(fakeRequest({})); // json() throws
      expect(res.status).toBe(400);
      expect(setData).not.toHaveBeenCalled();
    });
  });
});

describe("legacy team-code mode (no AUTH_SECRET)", () => {
  it("GET resolves the team from the site_auth cookie without a session", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "a" });
    getData.mockResolvedValue({ team: { name: "A" } });
    const { GET } = await loadRoute({ authOn: false });
    const res = await GET(fakeRequest({ headers: { cookie: "site_auth=team-code" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ team: { name: "A" } });
    expect(res.headers.get("X-Team-Slug")).toBe("a"); // the team the code opens
    expect(auth).not.toHaveBeenCalled(); // never touches the session machinery
  });

  it("GET 401s when the cookie matches no team", async () => {
    teamFromCookieHeader.mockReturnValue(null);
    const { GET } = await loadRoute({ authOn: false });
    expect((await GET(fakeRequest())).status).toBe(401);
  });

  it("POST lets anyone with the team code write, with no coach check", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "a" });
    setData.mockResolvedValue();
    const { POST } = await loadRoute({ authOn: false });
    const body = { team: { name: "A" }, fixtures: [] };
    const res = await POST(fakeRequest({ body, headers: { cookie: "site_auth=team-code" } }));
    expect(res.status).toBe(200);
    expect(setData).toHaveBeenCalledWith("a", body);
    expect(auth).not.toHaveBeenCalled();
    expect(membershipsForEmail).not.toHaveBeenCalled();
  });

  it("POST 401s without a valid team-code cookie", async () => {
    teamFromCookieHeader.mockReturnValue(null);
    const { POST } = await loadRoute({ authOn: false });
    const res = await POST(fakeRequest({ body: {} }));
    expect(res.status).toBe(401);
    expect(setData).not.toHaveBeenCalled();
  });
});

describe("account mode — view as (impersonation)", () => {
  it("GET reads as the impersonated user", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1" }] });
    teamBySlug.mockReturnValue({ slug: "a" });
    getData.mockResolvedValue({ team: { name: "A" } });
    const { GET } = await loadRoute({ authOn: true });
    expect((await GET(fakeRequest())).status).toBe(200);
    expect(membershipsForEmail).toHaveBeenCalledWith("mum@a.com");
  });

  it("POST is refused for a super admin viewing as a parent, with the read-only message", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "parent", playerId: "p1" }] });
    teamBySlug.mockReturnValue({ slug: "a" });
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { team: { name: "X" } } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: READ_ONLY_MESSAGE });
    expect(setData).not.toHaveBeenCalled();
  });

  it("POST is refused while viewing as someone (read-only impersonation)", async () => {
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: { team: { name: "X" } } }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/read only/i);
    expect(setData).not.toHaveBeenCalled();
  });
});

// GET runs the stored document through the REAL lib/visibility (not mocked)
// before it leaves the server. A parent gets a redacted copy shaped by the
// coach's "what parents see" switches; a coach gets the whole thing; a super
// admin viewing as a parent gets exactly what that parent would.
describe("account mode — visibility layer on GET", () => {
  // Pin the clock so Brisbane's "today" is deterministic: 15:30Z on the 5th is
  // 01:30 on the 6th in Brisbane, which is what the route must compute.
  const OTHER = "2026-09-13";
  let TODAY;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-05T15:30:00Z"));
    TODAY = brisbaneTodayISO();
    expect(TODAY).toBe("2026-09-06");
  });
  afterEach(() => vi.useRealTimers());

  const PLAN = () => ({
    subTimes: [10, 20, 30],
    assignments: [{ GK: "p1", DEF1: "p2" }],
    overrides: { p2: false },
    timer: { startedAt: 1 },
    hintSeen: true,
    updatedAt: 1
  });
  const RECORD = () => ({
    savedAt: 2, savedBy: "coach@a.com", auto: false, scoreUs: 3, scoreThem: 1,
    shapes: ["2-3-1"], theirShapes: ["3-3"], blocks: [{ start: 0, end: 10 }],
    minutes: [{ pid: "p1", min: 30 }, { pid: "p2", min: 20 }],
    matchLog: [{ at: 4, text: "Goal for us" }], oppNote: "Quick on the break",
    snapshot: { players: [] }
  });
  const fullDoc = (parentsSee = {}) => ({
    team: {
      name: "A",
      coachPin: "1234",
      parentsSee,
      rules: [{ id: "bi-period", text: "Everyone available plays in both halves", builtin: true }]
    },
    players: [
      { id: "p1", name: "Sam", coach: { ratings: { GK: 3, DEF: 4, MID: 2, FWD: 1 }, note: "Left foot only" } },
      { id: "p2", name: "Ava", coach: { ratings: { GK: null, DEF: 2, MID: 5, FWD: 4 }, note: "" } }
    ],
    fixtures: [
      { id: "f-today", dateISO: TODAY, us: 3, them: 1, plan: PLAN(), record: RECORD() },
      { id: "f-other", dateISO: OTHER, plan: PLAN(), record: RECORD() }
    ],
    sessions: []
  });
  const byId = (body, id) => body.fixtures.find((f) => f.id === id);

  function parentSession({ parentsSee = {}, memberships = [{ teamSlug: "a", role: "parent", playerId: "p1" }] } = {}) {
    auth.mockResolvedValue({ user: { email: "mum@a.com" } });
    membershipsForEmail.mockResolvedValue({ memberships });
    teamBySlug.mockReturnValue({ slug: "a" });
    const stored = fullDoc(parentsSee);
    getData.mockResolvedValue(stored);
    return stored;
  }

  async function get() {
    const { GET } = await loadRoute({ authOn: true });
    const res = await GET(fakeRequest());
    expect(res.status).toBe(200);
    return res.json();
  }

  it("with default switches: no rules, no coach fields, today's lineup only, no record", async () => {
    parentSession();
    const body = await get();

    expect(body.team.name).toBe("A");
    expect("rules" in body.team).toBe(false);
    expect("coachPin" in body.team).toBe(false);
    expect(body.players).toEqual([{ id: "p1", name: "Sam" }, { id: "p2", name: "Ava" }]);

    const today = byId(body, "f-today");
    expect(today).toMatchObject({ us: 3, them: 1 });
    expect(today.plan.assignments).toEqual([{ GK: "p1", DEF1: "p2" }]);
    expect(today.plan.timer).toEqual({ startedAt: 1 });
    expect("overrides" in today.plan).toBe(false);
    expect("hintSeen" in today.plan).toBe(false);
    expect("record" in today).toBe(false);

    const other = byId(body, "f-other");
    expect("plan" in other).toBe(false);
    expect("record" in other).toBe(false);
  });

  it("with planBeforeKickoff: every plan comes through in full", async () => {
    parentSession({ parentsSee: { planBeforeKickoff: true } });
    const body = await get();
    expect(byId(body, "f-today").plan).toEqual(PLAN());
    expect(byId(body, "f-other").plan).toEqual(PLAN());
    expect("rules" in body.team).toBe(false);
  });

  it("with liveScore off: today's lineup still comes, but without the match clock", async () => {
    parentSession({ parentsSee: { liveScore: false } });
    const body = await get();
    const today = byId(body, "f-today");
    expect(today.plan.assignments).toEqual([{ GK: "p1", DEF1: "p2" }]);
    expect("timer" in today.plan).toBe(false);
    expect("overrides" in today.plan).toBe(false);
    expect(today).toMatchObject({ us: 3, them: 1 });
  });

  it("with liveScore off and planBeforeKickoff on: every plan comes through minus the clock", async () => {
    parentSession({ parentsSee: { liveScore: false, planBeforeKickoff: true } });
    const body = await get();
    const { timer, ...noClock } = PLAN();
    expect(byId(body, "f-today").plan).toEqual(noClock);
    expect(byId(body, "f-other").plan).toEqual(noClock);
  });

  // The live game (lib/liveGame.js): the match log is the coach's, the live
  // score rides with the clock on the "Live score and clock" switch.
  const withLiveGame = (stored) => {
    stored.fixtures = stored.fixtures.map((f) => (f.plan ? { ...f, plan: { ...f.plan, score: { us: 1, them: 0 },
      matchLog: [{ id: "g1", t: 4, kind: "goal", side: "us", text: "" }, { id: "n1", t: 5, kind: "note", side: "", text: "Ava keeps drifting inside" }] } } : f));
    getData.mockResolvedValue(stored);
  };

  it("a parent gets the live score, never the coach's match log", async () => {
    withLiveGame(parentSession());
    const body = await get();
    const today = byId(body, "f-today").plan;
    expect(today.score).toEqual({ us: 1, them: 0 });
    expect("matchLog" in today).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/drifting inside/);
  });

  it("with liveScore off a parent gets neither, on any plan they can see", async () => {
    withLiveGame(parentSession({ parentsSee: { liveScore: false, planBeforeKickoff: true } }));
    const body = await get();
    for (const id of ["f-today", "f-other"]) {
      expect("score" in byId(body, id).plan).toBe(false);
      expect("matchLog" in byId(body, id).plan).toBe(false);
    }
    expect(JSON.stringify(body)).not.toMatch(/drifting inside/);
  });

  it("with liveLineup off: no plan even on game day", async () => {
    parentSession({ parentsSee: { liveLineup: false } });
    const body = await get();
    expect("plan" in byId(body, "f-today")).toBe(false);
    expect("plan" in byId(body, "f-other")).toBe(false);
  });

  it("with ownChildMinutes: record is just the parent's own child's minutes", async () => {
    parentSession({ parentsSee: { ownChildMinutes: true } });
    const body = await get();
    expect(byId(body, "f-today").record).toEqual({ minutes: [{ pid: "p1", min: 30 }] });
    expect(byId(body, "f-other").record).toEqual({ minutes: [{ pid: "p1", min: 30 }] });
  });

  it("with ownChildMinutes: a parent of two gets both, another team's child is ignored", async () => {
    parentSession({
      parentsSee: { ownChildMinutes: true },
      memberships: [
        { teamSlug: "a", role: "parent", playerId: "p1" },
        { teamSlug: "a", role: "parent", playerId: "p2" },
        { teamSlug: "b", role: "parent", playerId: "p9" }
      ]
    });
    const { GET } = await loadRoute({ authOn: true });
    const res = await GET(fakeRequest({ cookies: { team_slug: "a" } }));
    const body = await res.json();
    expect(byId(body, "f-today").record).toEqual({ minutes: [{ pid: "p1", min: 30 }, { pid: "p2", min: 20 }] });
  });

  it("with everyoneMinutes: record is everyone's minutes and nothing else", async () => {
    parentSession({ parentsSee: { everyoneMinutes: true } });
    const body = await get();
    const rec = byId(body, "f-today").record;
    expect(rec).toEqual({ minutes: [{ pid: "p1", min: 30 }, { pid: "p2", min: 20 }] });
    for (const k of ["snapshot", "matchLog", "oppNote", "shapes", "theirShapes", "blocks", "scoreUs", "scoreThem", "savedBy"]) {
      expect(k in rec).toBe(false);
    }
  });

  it("a viewer (no child on the team) with ownChildMinutes sees an empty minutes list", async () => {
    parentSession({ parentsSee: { ownChildMinutes: true }, memberships: [{ teamSlug: "a", role: "viewer" }] });
    const body = await get();
    expect(byId(body, "f-today").record).toEqual({ minutes: [] });
    expect("rules" in body.team).toBe(false);
    expect("coach" in body.players[0]).toBe(false);
  });

  it("a parent receives their own child's guardian contacts and PIN, not another family's", async () => {
    parentSession();
    getData.mockResolvedValue({
      team: { name: "A" },
      players: [
        { id: "p1", name: "Sam", guardians: [{ name: "Mum", mobile: "0400 000 001", email: "mum@a.com" }], parentName: "Mum", parentContact: "0400 000 001", parentEmails: ["mum@a.com"], pin: "1111" },
        { id: "p2", name: "Ava", guardians: [{ name: "Dad", mobile: "0400 000 002", email: "dad@b.com" }], parentName: "Dad", parentContact: "0400 000 002", parentEmails: ["dad@b.com"], pin: "2222" }
      ],
      fixtures: []
    });
    const body = await get();
    expect(body.players[0]).toMatchObject({ id: "p1", parentEmails: ["mum@a.com"], pin: "1111" });
    expect(body.players[0].guardians[0].mobile).toBe("0400 000 001");
    expect(body.players[1]).toEqual({ id: "p2", name: "Ava" });
    expect(JSON.stringify(body)).not.toMatch(/dad@b\.com|0400 000 002|2222/);
  });

  it("a player signed in with their own email receives their own record in full and no team-mate's email", async () => {
    parentSession({ memberships: [{ teamSlug: "a", role: "player", playerId: "p1", playerName: "Sam" }] });
    getData.mockResolvedValue({
      team: { name: "A", rules: [{ id: "r1" }], coachPin: "9999" },
      players: [
        { id: "p1", name: "Sam", email: "sam@example.com", coach: { note: "Left foot only" } },
        { id: "p2", name: "Ava", email: "ava@example.com", guardians: [{ name: "Dad", mobile: "0400 000 002", email: "dad@example.com" }], parentEmails: ["dad@example.com"] }
      ],
      fixtures: []
    });
    const body = await get();
    expect(body.players[0]).toEqual({ id: "p1", name: "Sam", email: "sam@example.com" }); // their own email, never the coach's note
    expect(body.players[1]).toEqual({ id: "p2", name: "Ava" });
    expect(JSON.stringify(body)).not.toMatch(/ava@example\.com|dad@example\.com|0400 000 002|Left foot|9999/);
    expect("rules" in body.team).toBe(false);
  });

  it("never mutates the stored document while redacting", async () => {
    const stored = parentSession({ parentsSee: { ownChildMinutes: true } });
    const before = JSON.parse(JSON.stringify(stored));
    await get();
    expect(stored).toEqual(before);
  });

  it("the same document reaches a coach in full", async () => {
    parentSession({ parentsSee: { ownChildMinutes: true } });
    auth.mockResolvedValue({ user: { email: "coach@a.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: [{ teamSlug: "a", role: "coach" }] });
    const body = await get();
    expect(body).toEqual(fullDoc({ ownChildMinutes: true }));
    expect(body.team.rules).toHaveLength(1);
    expect(body.players[0].coach.note).toBe("Left foot only");
    expect(byId(body, "f-other").plan).toEqual(PLAN());
    expect(byId(body, "f-today").record).toEqual(RECORD());
  });

  it("a coach-parent acting as the parent is redacted exactly like that parent", async () => {
    parentSession({ parentsSee: { ownChildMinutes: true } });
    coachParentSignedIn();
    const { GET } = await loadRoute({ authOn: true });
    const asParent = await (await GET(fakeRequest({ cookies: { act_as: "parent" } }))).json();
    expect("rules" in asParent.team).toBe(false);
    expect("coach" in asParent.players[0]).toBe(false);
    expect(byId(asParent, "f-today").record).toEqual({ minutes: [{ pid: "p1", min: 30 }] });
    expect("plan" in byId(asParent, "f-other")).toBe(false);
    // The same login with the coach hat on gets the whole document.
    const asCoach = await (await GET(fakeRequest())).json();
    expect(asCoach).toEqual(fullDoc({ ownChildMinutes: true }));
  });

  it("a super admin viewing as a parent is redacted exactly like that parent", async () => {
    parentSession({ parentsSee: { ownChildMinutes: true } });
    auth.mockResolvedValue({ user: { email: "boss@dam.fund" } });
    viewingAs.mockReturnValue("mum@a.com");
    const body = await get();
    expect(membershipsForEmail).toHaveBeenCalledWith("mum@a.com");
    expect("rules" in body.team).toBe(false);
    expect("coach" in body.players[0]).toBe(false);
    expect(byId(body, "f-today").record).toEqual({ minutes: [{ pid: "p1", min: 30 }] });
    expect("plan" in byId(body, "f-other")).toBe(false);
    expect("overrides" in byId(body, "f-today").plan).toBe(false);
  });

  it("returns null (not a redacted shell) when the team has no document yet", async () => {
    parentSession();
    getData.mockResolvedValue(null);
    const body = await get();
    expect(body).toBeNull();
  });
});

describe("legacy team-code mode — no roles, so no redaction", () => {
  it("serves the full document, coach-only fields included, to any code holder", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "a" });
    const stored = {
      team: { name: "A", rules: [{ id: "bi-period", text: "x", builtin: true }] },
      players: [{ id: "p1", name: "Sam", coach: { ratings: { GK: 3 }, note: "n" } }],
      fixtures: [{ id: "f1", dateISO: "2030-01-01", plan: { overrides: { p1: true }, hintSeen: true }, record: { oppNote: "secret", minutes: [] } }]
    };
    getData.mockResolvedValue(stored);
    const { GET } = await loadRoute({ authOn: false });
    const res = await GET(fakeRequest({ headers: { cookie: "site_auth=team-code" } }));
    expect(await res.json()).toEqual(stored);
    expect(membershipsForEmail).not.toHaveBeenCalled();
  });
});

// The save bug: a coach with team A open in one tab opened team B in another
// (My teams sets the team_slug cookie to B), then saved in the first tab, and
// team A's players, games and training replaced team B's. A team's page now
// names the team and hat it was opened with on every request (lib/pageView.js),
// and the route saves to that team in that hat, or refuses.
describe("account mode — a save from a page whose team another tab has since changed", () => {
  const TWO_TEAMS = [
    { teamSlug: "a", teamName: "Team A", role: "coach" },
    { teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" },
    { teamSlug: "b", teamName: "Team B", role: "coach" }
  ];
  const STORED = {
    a: { team: { name: "Team A" }, players: [{ id: "pa", name: "Ana" }], fixtures: [], sessions: [] },
    b: { team: { name: "Team B" }, players: [{ id: "pb", name: "Ben" }], fixtures: [], sessions: [] }
  };
  beforeEach(() => {
    auth.mockResolvedValue({ user: { email: "coach@a.com" } });
    membershipsForEmail.mockResolvedValue({ memberships: TWO_TEAMS });
    teamBySlug.mockImplementation((slug) => ({ slug, name: "Team " + slug.toUpperCase() }));
    getData.mockImplementation(async (slug) => structuredClone(STORED[slug] || null));
    setData.mockResolvedValue();
  });
  const page = (team, role, extra = {}) => ({ "X-Page-Team": team, "X-Page-Role": role, ...extra });

  it("goes to the page's team, and team B is left alone", async () => {
    const { POST } = await loadRoute({ authOn: true });
    const edited = { ...STORED.a, players: [...STORED.a.players, { id: "pn", name: "New" }] };
    const res = await POST(fakeRequest({ body: edited, cookies: { team_slug: "b", act_as: "coach" }, headers: page("a", "coach") }));
    expect(res.status).toBe(200);
    expect(setData).toHaveBeenCalledTimes(1);
    expect(setData.mock.calls[0][0]).toBe("a");
    expect(setData.mock.calls[0][1].players.map((p) => p.id)).toEqual(["pa", "pn"]);
  });

  it("a page opened as the parent never saves its document as the coach, whatever act_as says now", async () => {
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: STORED.a, cookies: { team_slug: "a", act_as: "coach" }, headers: page("a", "parent") }));
    expect(res.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a page opened as the coach while another tab now wears the parent hat still saves as the coach", async () => {
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: STORED.a, cookies: { team_slug: "a", act_as: "parent" }, headers: page("a", "coach") }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][0]).toBe("a");
  });

  it("a page for a team the login was taken off is refused, and says to reload", async () => {
    membershipsForEmail.mockResolvedValue({ memberships: TWO_TEAMS.filter((m) => m.teamSlug !== "a") });
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: STORED.a, cookies: { team_slug: "b" }, headers: page("a", "coach") }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/Reload the page/);
    expect(setData).not.toHaveBeenCalled();
  });

  it("reads the page's team too, in the page's hat, and says which team it is", async () => {
    const { GET } = await loadRoute({ authOn: true });
    const res = await GET(fakeRequest({ cookies: { team_slug: "b", act_as: "coach" }, headers: page("a", "coach") }));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Team-Slug")).toBe("a");
    expect((await res.json()).players.map((p) => p.id)).toEqual(["pa"]);
  });

  it("a save from a page opened viewing as someone is refused, though view-as has since ended", async () => {
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: STORED.a, cookies: { team_slug: "a" }, headers: page("a", "coach", { "X-Page-Viewing-As": "1" }) }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(READ_ONLY_MESSAGE);
    expect(setData).not.toHaveBeenCalled();
  });

  it("a page opened before pages named their team saves where the cookies say, as it always did", async () => {
    const { POST } = await loadRoute({ authOn: true });
    const res = await POST(fakeRequest({ body: STORED.b, cookies: { team_slug: "b", act_as: "coach" } }));
    expect(res.status).toBe(200);
    expect(setData.mock.calls[0][0]).toBe("b");
  });
});

describe("legacy team-code mode — a save from a page whose code another tab has since changed", () => {
  it("is refused, not saved over the other code's team", async () => {
    teamFromCookieHeader.mockReturnValue({ slug: "b" }); // the code entered since, in another tab
    const { POST } = await loadRoute({ authOn: false });
    const res = await POST(fakeRequest({ body: { team: { name: "A" } }, headers: { cookie: "site_auth=code-b", "X-Page-Team": "a" } }));
    expect(res.status).toBe(403);
    expect(setData).not.toHaveBeenCalled();
  });
});
