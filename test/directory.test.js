import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// directory.js reads ADMIN_EMAILS / CLUB_ADMIN_EMAILS at module load and pulls
// team data + the club access doc from the store, so we mock the store and
// (re)import the module per test after setting the relevant env. getTeams is
// the real implementation, driven by TEAMS.
const { getData, getClubAccess, getStoredTeams } = vi.hoisted(() => ({ getData: vi.fn(), getClubAccess: vi.fn(), getStoredTeams: vi.fn() }));
vi.mock("@/lib/store", () => ({ getData, getClubAccess, getStoredTeams }));

const KEYS = ["TEAMS", "ADMIN_EMAILS", "CLUB_ADMIN_EMAILS"];
let saved;
beforeEach(() => {
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  getData.mockReset();
  getClubAccess.mockReset();
  getClubAccess.mockResolvedValue({});
  getStoredTeams.mockResolvedValue([]);
});
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

// Re-evaluate directory.js so its module-load env lists reflect current env.
async function loadDir() {
  vi.resetModules();
  return import("@/lib/directory");
}

const TWO_TEAMS = JSON.stringify([
  { slug: "a", name: "Team A", password: "pa", coachEmails: ["coach@a.com"] },
  { slug: "b", name: "Team B", password: "pb" }
]);

// getData returns per-slug team documents with player rosters.
function withRosters(rosters) {
  getData.mockImplementation(async (slug) => rosters[slug] ?? null);
}

describe("membershipsForEmail", () => {
  beforeEach(() => { process.env.TEAMS = TWO_TEAMS; });

  it("returns no memberships for an empty email without hitting the store", async () => {
    const { membershipsForEmail } = await loadDir();
    const res = await membershipsForEmail("");
    expect(res).toEqual({ email: "", memberships: [] });
    expect(getData).not.toHaveBeenCalled();
  });

  it("matches a parent by their child's parentEmails (case/space-insensitive)", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["Mum@A.com"] }] },
      b: { players: [] }
    });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("  mum@a.com ");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Sam" }]);
  });

  it("matches a coach by the team's coachEmails", async () => {
    withRosters({ a: { players: [] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("coach@a.com");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "coach" }]);
  });

  it("gives a coach whose child plays in the team BOTH hats: coach and parent of that child", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Kid", parentEmails: ["coach@a.com"] }] },
      b: { players: [] }
    });
    const { membershipsForEmail, isCoachForTeam } = await loadDir();
    const { memberships } = await membershipsForEmail("coach@a.com");
    expect(memberships).toEqual([
      { teamSlug: "a", teamName: "Team A", role: "coach" },
      { teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p1", playerName: "Kid" }
    ]);
    expect(await isCoachForTeam("coach@a.com", "a")).toBe(true); // capability, whatever hat is worn
  });

  it("a staff row with an email is a coach-level login carrying the row's title", async () => {
    withRosters({
      a: { team: { staff: [{ role: "Manager", name: "Dee", mobile: "", email: "Dee@Club.com" }, { role: "Assistant coach", name: "Ali", email: "" }] }, players: [] },
      b: { players: [] }
    });
    const { membershipsForEmail, isCoachForTeam } = await loadDir();
    const { memberships } = await membershipsForEmail("dee@club.com");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "coach", staffRole: "Manager" }]);
    expect(await isCoachForTeam("dee@club.com", "a")).toBe(true);
    // A staff row without an email grants nothing, and the title is only a label.
    expect((await membershipsForEmail("ali@club.com")).memberships).toEqual([]);
  });

  it("coachEmails and a staff row for the same email give one coach membership, titled", async () => {
    withRosters({
      a: { team: { staff: [{ role: "Head coach", name: "C", email: "coach@a.com" }] }, players: [] },
      b: { players: [] }
    });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("coach@a.com");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "coach", staffRole: "Head coach" }]);
  });

  it("gives a parent one membership per team their kids are in", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@x.com"] }] },
      b: { players: [{ id: "p2", name: "Lee", parentEmails: ["mum@x.com"] }] }
    });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("mum@x.com");
    expect(memberships.map((m) => m.teamSlug).sort()).toEqual(["a", "b"]);
  });

  it("gives a parent one membership per child within the same team", async () => {
    withRosters({
      a: { players: [
        { id: "p1", name: "Sam", parentEmails: ["mum@x.com"] },
        { id: "p2", name: "Alex", parentEmails: ["mum@x.com"] }
      ] },
      b: { players: [] }
    });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("mum@x.com");
    expect(memberships.map((m) => m.playerId).sort()).toEqual(["p1", "p2"]);
  });

  it("returns no memberships for an unknown email", async () => {
    withRosters({ a: { players: [] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("stranger@nowhere.com");
    expect(memberships).toEqual([]);
  });

  it("grants a super admin coach access to every team with admin flagged", async () => {
    process.env.ADMIN_EMAILS = "boss@dam.fund";
    withRosters({ a: { players: [] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("boss@dam.fund");
    expect(memberships).toHaveLength(2);
    expect(memberships.every((m) => m.role === "coach" && m.admin === true)).toBe(true);
  });
});

describe("personal or club-level", () => {
  beforeEach(() => { process.env.TEAMS = TWO_TEAMS; });
  const flagsBySlug = (memberships) => memberships.map((m) => [m.teamSlug, m.role, !!m.club]);

  it("a super admin's access to a team they hold no role on is club-level", async () => {
    process.env.ADMIN_EMAILS = "owner@example.com";
    withRosters({ a: { players: [] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("owner@example.com");
    expect(flagsBySlug(memberships)).toEqual([["a", "coach", true], ["b", "coach", true]]);
    expect(memberships.every((m) => m.admin === true)).toBe(true);
  });

  it("a super admin in a team's coachEmails, or on its staff, holds that coach role personally", async () => {
    process.env.ADMIN_EMAILS = "coach@a.com"; // listed in Team A's coachEmails
    withRosters({ a: { players: [] }, b: { players: [], team: { staff: [{ role: "Assistant coach", name: "Sam", email: "Coach@A.com" }] } } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("coach@a.com");
    expect(memberships).toEqual([
      { teamSlug: "a", teamName: "Team A", role: "coach", admin: true },
      { teamSlug: "b", teamName: "Team B", role: "coach", staffRole: "Assistant coach", admin: true }
    ]);
  });

  it("a super admin whose child plays in a team is its parent personally, with club-level coach access beside it", async () => {
    process.env.ADMIN_EMAILS = "owner@example.com";
    withRosters({ a: { players: [{ id: "p1", name: "Sam", parentEmails: ["owner@example.com"] }] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("owner@example.com");
    expect(flagsBySlug(memberships)).toEqual([["a", "coach", true], ["a", "parent", false], ["b", "coach", true]]);
  });

  it("a club admin's default view of a team is club-level; a role given by override is their own", async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@example.com";
    withRosters({ a: { players: [] }, b: { players: [] } });
    let { membershipsForEmail } = await loadDir();
    expect(flagsBySlug((await membershipsForEmail("td@example.com")).memberships)).toEqual([["a", "viewer", true], ["b", "viewer", true]]);
    getClubAccess.mockResolvedValue({ overrides: { "td@example.com": { a: "viewer", b: "coach" } } });
    ({ membershipsForEmail } = await loadDir());
    expect(flagsBySlug((await membershipsForEmail("td@example.com")).memberships)).toEqual([["a", "viewer", false], ["b", "coach", false]]);
  });

  it("nobody else ever gets the flag: coaches, staff, parents and overridden roles are personal", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@example.com"] }], team: { staff: [{ role: "Manager", name: "Kim", email: "kim@example.com" }] } },
      b: { players: [] }
    });
    getClubAccess.mockResolvedValue({ overrides: { "aunt@example.com": { b: "viewer" }, "helper@example.com": { b: "coach" } } });
    const { membershipsForEmail } = await loadDir();
    for (const email of ["coach@a.com", "kim@example.com", "mum@example.com", "aunt@example.com", "helper@example.com"]) {
      const { memberships } = await membershipsForEmail(email);
      expect(memberships.length, email).toBeGreaterThan(0);
      expect(memberships.some((m) => "club" in m), email).toBe(false);
    }
  });
});

describe("club admins (view-only everywhere)", () => {
  beforeEach(() => {
    process.env.TEAMS = TWO_TEAMS;
    withRosters({ a: { players: [] }, b: { players: [] } });
  });

  it("a CLUB_ADMIN_EMAILS email gets a viewer membership on every team", async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("td@club.com");
    expect(memberships).toHaveLength(2);
    expect(memberships.every((m) => m.role === "viewer" && m.clubAdmin === true)).toBe(true);
  });

  it("a club admin added in the stored access doc works the same", async () => {
    getClubAccess.mockResolvedValue({ clubAdmins: ["TD@club.com"] });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("td@club.com");
    expect(memberships.map((m) => m.role)).toEqual(["viewer", "viewer"]);
  });

  it("a club admin given a club is a viewer on that club's teams only", async () => {
    getClubAccess.mockResolvedValue({ clubAdmins: ["td@club.com"], adminClubs: { "td@club.com": "Riverside FC" } });
    withRosters({ a: { team: { club: "riverside fc" }, players: [] }, b: { team: { club: "Hillside FC" }, players: [] } });
    const { membershipsForEmail, emailCanAccessTeam, clubAdminClub, clubPeople } = await loadDir();
    const { memberships } = await membershipsForEmail("td@club.com");
    expect(memberships.map((m) => [m.teamSlug, m.role, m.clubAdmin])).toEqual([["a", "viewer", true]]);
    expect(await emailCanAccessTeam("td@club.com", "b")).toBe(false);
    expect(await clubAdminClub("td@club.com")).toBe("Riverside FC");
    // The people list resolves them the same way, and says which club they run.
    const td = (await clubPeople()).people.find((p) => p.email === "td@club.com");
    expect(td.adminClub).toBe("Riverside FC");
    expect(td.memberships.map((m) => m.teamSlug)).toEqual(["a"]);
  });

  it("a club admin given a club keeps their own child's team in another club, as a parent", async () => {
    getClubAccess.mockResolvedValue({ clubAdmins: ["td@club.com"], adminClubs: { "td@club.com": "Riverside FC" } });
    withRosters({ a: { team: { club: "Riverside FC" }, players: [] }, b: { team: { club: "Hillside FC" }, players: [{ id: "p1", name: "Sam", parentEmails: ["td@club.com"] }] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("td@club.com");
    expect(memberships.map((m) => [m.teamSlug, m.role])).toEqual([["a", "viewer"], ["b", "parent"]]);
  });

  it("a team with no club is nobody's but an every-club admin's; clubAdminClub is null for someone who is no club admin", async () => {
    getClubAccess.mockResolvedValue({ clubAdmins: ["td@club.com", "all@club.com"], adminClubs: { "td@club.com": "Riverside FC" } });
    withRosters({ a: { players: [] }, b: { players: [] } });
    const { membershipsForEmail, clubAdminClub } = await loadDir();
    expect((await membershipsForEmail("td@club.com")).memberships).toEqual([]);
    expect((await membershipsForEmail("all@club.com")).memberships.map((m) => m.teamSlug)).toEqual(["a", "b"]);
    expect(await clubAdminClub("all@club.com")).toBe("");
    expect(await clubAdminClub("parent@example.com")).toBeNull();
  });

  it("viewers are never coaches", async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    const { isCoachForTeam } = await loadDir();
    expect(await isCoachForTeam("td@club.com", "a")).toBe(false);
  });

  it("a club admin who is also a parent keeps the parent role for that team", async () => {
    process.env.CLUB_ADMIN_EMAILS = "td@club.com";
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["td@club.com"] }] },
      b: { players: [] }
    });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("td@club.com");
    const roleBySlug = Object.fromEntries(memberships.map((m) => [m.teamSlug, m.role]));
    expect(roleBySlug).toEqual({ a: "parent", b: "viewer" });
  });
});

describe("per-team overrides (set by the super admin)", () => {
  beforeEach(() => {
    process.env.TEAMS = TWO_TEAMS;
  });

  it("demotes a would-be coach to parent on a team where their kid plays", async () => {
    // coach@a.com also coaches team B via env config, but the super admin
    // wants them parent-only on B.
    process.env.TEAMS = JSON.stringify([
      { slug: "a", name: "Team A", password: "pa", coachEmails: ["coach@a.com"] },
      { slug: "b", name: "Team B", password: "pb", coachEmails: ["coach@a.com"] }
    ]);
    withRosters({
      a: { players: [] },
      b: { players: [{ id: "p9", name: "Kid", parentEmails: ["coach@a.com"] }] }
    });
    getClubAccess.mockResolvedValue({ overrides: { "coach@a.com": { b: "parent" } } });
    const { membershipsForEmail, isCoachForTeam } = await loadDir();
    const { memberships } = await membershipsForEmail("coach@a.com");
    const roleBySlug = Object.fromEntries(memberships.map((m) => [m.teamSlug, m.role]));
    expect(roleBySlug).toEqual({ a: "coach", b: "parent" });
    expect(memberships.find((m) => m.teamSlug === "b")).toMatchObject({ playerId: "p9", overridden: true });
    expect(await isCoachForTeam("coach@a.com", "a")).toBe(true);
    expect(await isCoachForTeam("coach@a.com", "b")).toBe(false); // revoked without env changes
  });

  it("a 'viewer' override strips every other hat, including the parent one", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@x.com"] }] },
      b: { players: [] }
    });
    getClubAccess.mockResolvedValue({ overrides: { "mum@x.com": { a: "viewer" } } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("mum@x.com");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "viewer", overridden: true }]);
  });

  it("a 'coach' override forces the coach hat but leaves the parent hat for their kids", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@x.com"] }] },
      b: { players: [] }
    });
    getClubAccess.mockResolvedValue({ overrides: { "mum@x.com": { a: "coach" } } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("mum@x.com");
    expect(memberships.map((m) => m.role)).toEqual(["coach", "parent"]);
    expect(memberships[1]).toMatchObject({ playerId: "p1", overridden: true });
  });

  it("can force coach access for someone not in coachEmails", async () => {
    withRosters({ a: { players: [] }, b: { players: [] } });
    getClubAccess.mockResolvedValue({ overrides: { "helper@x.com": { a: "coach" } } });
    const { membershipsForEmail, isCoachForTeam } = await loadDir();
    const { memberships } = await membershipsForEmail("helper@x.com");
    expect(memberships).toEqual([expect.objectContaining({ teamSlug: "a", role: "coach", overridden: true })]);
    expect(await isCoachForTeam("helper@x.com", "a")).toBe(true);
  });

  it("blocks access to one team while leaving the other untouched", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@x.com"] }] },
      b: { players: [{ id: "p2", name: "Lee", parentEmails: ["mum@x.com"] }] }
    });
    getClubAccess.mockResolvedValue({ overrides: { "mum@x.com": { b: "blocked" } } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("mum@x.com");
    expect(memberships.map((m) => m.teamSlug)).toEqual(["a"]);
  });

  it("forcing parent with no child on that roster falls back to view-only", async () => {
    withRosters({ a: { players: [] }, b: { players: [] } });
    getClubAccess.mockResolvedValue({ overrides: { "aunt@x.com": { a: "parent" } } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("aunt@x.com");
    expect(memberships).toEqual([expect.objectContaining({ teamSlug: "a", role: "viewer" })]);
  });

  it("never limits the super admin", async () => {
    process.env.ADMIN_EMAILS = "boss@dam.fund";
    withRosters({ a: { players: [] }, b: { players: [] } });
    getClubAccess.mockResolvedValue({ overrides: { "boss@dam.fund": { a: "blocked", b: "viewer" } } });
    const { membershipsForEmail, isCoachForTeam } = await loadDir();
    const { memberships } = await membershipsForEmail("boss@dam.fund");
    expect(memberships.every((m) => m.role === "coach")).toBe(true);
    expect(await isCoachForTeam("boss@dam.fund", "a")).toBe(true);
  });

  it("survives a broken access doc read", async () => {
    withRosters({ a: { players: [] }, b: { players: [] } });
    getClubAccess.mockRejectedValue(new Error("redis down"));
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("coach@a.com");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "coach" }]);
  });
});

describe("clubPeople (everyone with a login, resolved from one load of the club)", () => {
  beforeEach(() => { process.env.TEAMS = TWO_TEAMS; });
  const CLUB = {
    a: {
      team: { staff: [{ role: "Head coach", name: "Pat Lane", email: "coach@a.com" }, { role: "Manager", name: "Kim Rowe", email: "Kim@Example.com" }, { role: "Trainer", name: "No Login", email: "" }] },
      players: [
        { id: "p1", name: "Leo K.", guardians: [{ name: "Sam Kelly", email: "sam@example.com" }, { name: "Rita Kelly", email: "rita@example.com" }], parentEmails: ["sam@example.com", "rita@example.com"] },
        { id: "p2", name: "Ana R.", guardians: [{ name: "Kim Rowe (mum)", email: "kim@example.com" }], parentEmails: ["kim@example.com"] },
        { id: "p3", name: "Old S.", parentName: "Jo Smith", parentEmails: ["jo@example.com", "second@example.com"] },
        { id: "p4", name: "Not A Login", guardians: [{ name: "Gran", email: "gran@example.com" }], parentEmails: [] }
      ]
    },
    b: { players: [{ id: "p9", name: "Mia K.", guardians: [{ name: "Sam Kelly", email: "sam@example.com" }], parentEmails: ["sam@example.com"] }] }
  };
  const byEmail = (people) => Object.fromEntries(people.map((p) => [p.email, p]));
  const roles = (person) => person.memberships.map((m) => [m.teamSlug, m.role, m.staffRole || m.playerName || ""]);

  it("lists each person once with the name the club's records give, sorted by name", async () => {
    withRosters(CLUB);
    const { clubPeople } = await loadDir();
    const { teams, people } = await clubPeople();
    expect(teams).toEqual([{ slug: "a", name: "Team A" }, { slug: "b", name: "Team B" }]);
    expect(people.map((p) => [p.name, p.email])).toEqual([
      ["Jo Smith", "jo@example.com"],       // an older record: one parent named beside the first email
      ["Kim Rowe", "kim@example.com"],      // the staff list's name wins over the squad list's
      ["Pat Lane", "coach@a.com"],
      ["Rita Kelly", "rita@example.com"],
      ["Sam Kelly", "sam@example.com"],
      ["", "second@example.com"]            // no name on record: sorted by the email
    ]);
    // A guardian whose email is not a login is nobody here.
    expect(people.some((p) => p.email === "gran@example.com")).toBe(false);
  });

  it("gives ordinary capitals to a name typed all in capitals or all in lower case, and leaves any other spelling alone", async () => {
    withRosters({
      a: { players: [
        { id: "p1", name: "A", guardians: [{ name: "PAT  LANE", email: "caps@example.com" }, { name: "jo o'brien-smith", email: "lower@example.com" }], parentEmails: ["caps@example.com", "lower@example.com"] },
        { id: "p2", name: "B", guardians: [{ name: "Rita van Dyk", email: "mixed@example.com" }, { name: "  Ewan McKay ", email: "mc@example.com" }], parentEmails: ["mixed@example.com", "mc@example.com"] }
      ] },
      b: { players: [] }
    });
    const { clubPeople } = await loadDir();
    const who = byEmail((await clubPeople()).people);
    expect(who["caps@example.com"].name).toBe("Pat Lane");
    expect(who["lower@example.com"].name).toBe("Jo O'Brien-Smith");
    expect(who["mixed@example.com"].name).toBe("Rita van Dyk");
    expect(who["mc@example.com"].name).toBe("Ewan McKay");
  });

  it("gives each person exactly what signing in would", async () => {
    withRosters(CLUB);
    const { clubPeople, membershipsForEmail } = await loadDir();
    const { people } = await clubPeople();
    const who = byEmail(people);
    expect(roles(who["kim@example.com"])).toEqual([["a", "coach", "Manager"], ["a", "parent", "Ana R."]]);
    expect(roles(who["sam@example.com"])).toEqual([["a", "parent", "Leo K."], ["b", "parent", "Mia K."]]);
    expect(roles(who["coach@a.com"])).toEqual([["a", "coach", "Head coach"]]);
    for (const p of people) expect((await membershipsForEmail(p.email)).memberships, p.email).toEqual(p.memberships);
  });

  it("reads each team's document once however many people there are", async () => {
    withRosters(CLUB);
    const { clubPeople } = await loadDir();
    await clubPeople();
    expect(getData.mock.calls.map((c) => c[0]).sort()).toEqual(["a", "b"]);
    expect(getClubAccess).toHaveBeenCalledTimes(1);
  });

  it("includes the people who run the club, marked, with club-level access flagged as such", async () => {
    process.env.ADMIN_EMAILS = "owner@example.com";
    process.env.CLUB_ADMIN_EMAILS = "td@example.com";
    getClubAccess.mockResolvedValue({ clubAdmins: ["Stored@Example.com", "sam@example.com"] });
    withRosters(CLUB);
    const { clubPeople } = await loadDir();
    const who = byEmail((await clubPeople()).people);
    expect(who["owner@example.com"]).toMatchObject({ superAdmin: true, clubAdmin: null, overrides: {} });
    expect(who["owner@example.com"].memberships.every((m) => m.role === "coach" && m.admin && m.club)).toBe(true);
    expect(who["td@example.com"]).toMatchObject({ superAdmin: false, clubAdmin: "env" });
    expect(who["td@example.com"].memberships.every((m) => m.role === "viewer" && m.club)).toBe(true);
    expect(who["stored@example.com"].clubAdmin).toBe("stored");
    // A club admin who is also a parent keeps their own role where they have one.
    expect(who["sam@example.com"].clubAdmin).toBe("stored");
    expect(who["sam@example.com"].memberships.map((m) => [m.teamSlug, m.role, !!m.club])).toEqual([["a", "parent", false], ["b", "parent", false]]);
  });

  it("carries each person's overrides, including a team they are shut out of, and applies them", async () => {
    getClubAccess.mockResolvedValue({ overrides: {
      "sam@example.com": { b: "blocked" },
      "helper@example.com": { b: "coach", gone: "viewer" }, // "gone" is a team that no longer exists
      "shut@example.com": { a: "blocked" }
    } });
    withRosters(CLUB);
    const { clubPeople } = await loadDir();
    const who = byEmail((await clubPeople()).people);
    expect(who["sam@example.com"].overrides).toEqual({ b: "blocked" });
    expect(roles(who["sam@example.com"])).toEqual([["a", "parent", "Leo K."]]);
    expect(who["helper@example.com"].overrides).toEqual({ b: "coach" });
    expect(roles(who["helper@example.com"])).toEqual([["b", "coach", ""]]);
    // Someone with nothing but a block is still listed, so the block can be seen and lifted.
    expect(who["shut@example.com"]).toMatchObject({ memberships: [], overrides: { a: "blocked" } });
  });

  it("an empty or broken club is an empty list, not an error", async () => {
    getData.mockRejectedValue(new Error("store down"));
    getClubAccess.mockRejectedValue(new Error("store down"));
    const { clubPeople } = await loadDir();
    expect(await clubPeople()).toEqual({ teams: [{ slug: "a", name: "Team A" }, { slug: "b", name: "Team B" }], people: [{
      email: "coach@a.com", name: "", superAdmin: false, clubAdmin: null, overrides: {},
      memberships: [{ teamSlug: "a", teamName: "Team A", role: "coach" }]
    }] });
    delete process.env.TEAMS;
    expect(await (await loadDir()).clubPeople()).toEqual({ teams: [], people: [] });
  });
});

describe("a player's own email is their login", () => {
  beforeEach(() => { process.env.TEAMS = TWO_TEAMS; });
  const JO = { id: "p7", name: "Jo P.", surname: "Park", email: "Jo@Example.com" };

  it("matches a player by the email on their own record (case/space-insensitive)", async () => {
    withRosters({ a: { players: [JO, { id: "p8", name: "Max" }] }, b: { players: [] } });
    const { membershipsForEmail, emailCanAccessTeam, isCoachForTeam } = await loadDir();
    const { memberships } = await membershipsForEmail("  jo@example.com ");
    expect(memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "player", playerId: "p7", playerName: "Jo P." }]);
    expect(await emailCanAccessTeam("jo@example.com", "a")).toBe(true);
    expect(await emailCanAccessTeam("jo@example.com", "b")).toBe(false);
    expect(await isCoachForTeam("jo@example.com", "a")).toBe(false);
  });

  it("a record with no email of its own, a blank one or one that is not text is nobody's login", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "None" }, { id: "p2", name: "Blank", email: "  " }, { id: "p3", name: "Odd", email: 42 }, null, "junk", { id: "p4", name: "Listed", parentEmails: "mum@a.com" }] },
      b: { players: [] }
    });
    const { membershipsForEmail } = await loadDir();
    expect((await membershipsForEmail("anyone@example.com")).memberships).toEqual([]);
    expect((await membershipsForEmail("42")).memberships).toEqual([]);
    expect((await membershipsForEmail("mum@a.com")).memberships).toEqual([]); // parentEmails must be a list
  });

  it("someone who plays alongside their child is the player on their own record and the parent on the child's, own record first", async () => {
    withRosters({
      a: { players: [{ id: "p8", name: "Leo P.", parentEmails: ["jo@example.com"] }, JO] },
      b: { players: [] }
    });
    const { membershipsForEmail } = await loadDir();
    expect((await membershipsForEmail("jo@example.com")).memberships).toEqual([
      { teamSlug: "a", teamName: "Team A", role: "player", playerId: "p7", playerName: "Jo P." },
      { teamSlug: "a", teamName: "Team A", role: "parent", playerId: "p8", playerName: "Leo P." }
    ]);
  });

  it("a record that names the email both ways counts once, as the person's own", async () => {
    withRosters({ a: { players: [{ ...JO, parentEmails: ["jo@example.com"] }] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    expect((await membershipsForEmail("jo@example.com")).memberships).toEqual([
      { teamSlug: "a", teamName: "Team A", role: "player", playerId: "p7", playerName: "Jo P." }
    ]);
  });

  it("a player on the staff list is coach and player; a player in two teams is a player in both", async () => {
    withRosters({
      a: { team: { staff: [{ role: "Manager", name: "Jo Park", email: "jo@example.com" }] }, players: [JO] },
      b: { players: [{ id: "p9", name: "Jo P.", email: "jo@example.com" }] }
    });
    const { membershipsForEmail } = await loadDir();
    expect((await membershipsForEmail("jo@example.com")).memberships).toEqual([
      { teamSlug: "a", teamName: "Team A", role: "coach", staffRole: "Manager" },
      { teamSlug: "a", teamName: "Team A", role: "player", playerId: "p7", playerName: "Jo P." },
      { teamSlug: "b", teamName: "Team B", role: "player", playerId: "p9", playerName: "Jo P." }
    ]);
  });

  it("is personal, never club-level, including for a super admin who plays", async () => {
    process.env.ADMIN_EMAILS = "jo@example.com";
    withRosters({ a: { players: [JO] }, b: { players: [] } });
    const { membershipsForEmail } = await loadDir();
    const { memberships } = await membershipsForEmail("jo@example.com");
    expect(memberships.find((m) => m.role === "player")).toEqual({ teamSlug: "a", teamName: "Team A", role: "player", playerId: "p7", playerName: "Jo P.", admin: true });
    expect(memberships.filter((m) => m.teamSlug === "a" && m.role === "coach")).toEqual([{ teamSlug: "a", teamName: "Team A", role: "coach", club: true, admin: true }]);
  });

  it("overrides treat a player's own record as they treat a parent's children", async () => {
    const rosters = { a: { team: { staff: [{ role: "Manager", name: "Jo Park", email: "jo@example.com" }] }, players: [JO] }, b: { players: [] } };
    const rolesWith = async (role) => {
      withRosters(rosters);
      getClubAccess.mockResolvedValue({ overrides: { "jo@example.com": { a: role } } });
      const { membershipsForEmail } = await loadDir();
      return (await membershipsForEmail("jo@example.com")).memberships.map((m) => m.role);
    };
    expect(await rolesWith("parent")).toEqual(["player"]);          // no coach hat; their own record stays
    expect(await rolesWith("coach")).toEqual(["coach", "player"]);
    expect(await rolesWith("viewer")).toEqual(["viewer"]);
    expect(await rolesWith("blocked")).toEqual([]);
  });

  it("the people list names them by the player's own name, with what signing in gives them", async () => {
    withRosters({
      a: { players: [
        JO,
        { id: "p8", name: "KIM", surname: "LANE", email: "kim@example.com" },
        // A parent's address typed in as the player's own too: the parent's name stays.
        { id: "p9", name: "Leo K.", surname: "Kelly", email: "sam@example.com", guardians: [{ name: "Sam Kelly", email: "sam@example.com" }], parentEmails: ["sam@example.com"] }
      ] },
      b: { players: [] }
    });
    const { clubPeople, membershipsForEmail } = await loadDir();
    const { people } = await clubPeople();
    expect(people.map((p) => [p.name, p.email])).toEqual([
      ["", "coach@a.com"],                  // Team A's coach, from the team's own list
      ["Jo Park", "jo@example.com"],
      ["Kim Lane", "kim@example.com"],      // typed in capitals on the record
      ["Sam Kelly", "sam@example.com"]
    ]);
    for (const person of people) {
      expect(person.memberships, person.email).toEqual((await membershipsForEmail(person.email)).memberships);
    }
    const who = Object.fromEntries(people.map((p) => [p.email, p]));
    expect(who["jo@example.com"].memberships).toEqual([{ teamSlug: "a", teamName: "Team A", role: "player", playerId: "p7", playerName: "Jo P." }]);
    expect(who["sam@example.com"].memberships.map((m) => m.role)).toEqual(["player"]);
  });
});

describe("emailCanAccessTeam / isCoachForTeam / isAdminEmail", () => {
  beforeEach(() => { process.env.TEAMS = TWO_TEAMS; });

  it("emailCanAccessTeam reflects any-role membership", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@a.com"] }] },
      b: { players: [] }
    });
    const { emailCanAccessTeam } = await loadDir();
    expect(await emailCanAccessTeam("mum@a.com", "a")).toBe(true);
    expect(await emailCanAccessTeam("mum@a.com", "b")).toBe(false);
  });

  it("isCoachForTeam is true for a coach, false for a parent", async () => {
    withRosters({
      a: { players: [{ id: "p1", name: "Sam", parentEmails: ["mum@a.com"] }] },
      b: { players: [] }
    });
    const { isCoachForTeam } = await loadDir();
    expect(await isCoachForTeam("coach@a.com", "a")).toBe(true);
    expect(await isCoachForTeam("mum@a.com", "a")).toBe(false);
  });

  it("isCoachForTeam short-circuits true for an admin on any team", async () => {
    process.env.ADMIN_EMAILS = "boss@dam.fund";
    const { isCoachForTeam } = await loadDir();
    expect(await isCoachForTeam("boss@dam.fund", "b")).toBe(true);
    expect(getData).not.toHaveBeenCalled(); // admin path avoids a roster lookup
  });

  it("isAdminEmail normalises and matches the configured list", async () => {
    process.env.ADMIN_EMAILS = "boss@dam.fund, Other@X.com";
    const { isAdminEmail } = await loadDir();
    expect(isAdminEmail("BOSS@dam.fund")).toBe(true);
    expect(isAdminEmail(" other@x.com ")).toBe(true);
    expect(isAdminEmail("nobody@x.com")).toBe(false);
  });
});

describe("viewingAs (super-admin impersonation)", () => {
  const { fakeRequest } = require("./helpers/fakeRequest");

  it("honours the cookie only for a super admin, normalising the email", async () => {
    process.env.TEAMS = TWO_TEAMS;
    process.env.ADMIN_EMAILS = "boss@dam.fund";
    const { viewingAs } = await loadDir();
    const req = fakeRequest({ cookies: { view_as: "Mum%40A.com" } });
    expect(viewingAs(req, "boss@dam.fund")).toBe("mum@a.com");
    expect(viewingAs(req, "coach@a.com")).toBeNull(); // not an admin
    expect(viewingAs(fakeRequest(), "boss@dam.fund")).toBeNull(); // no cookie
    expect(viewingAs(fakeRequest({ cookies: { view_as: "junk" } }), "boss@dam.fund")).toBeNull(); // not an email
  });
});

describe("clubHasAdmin — has the club signed up", () => {
  it("is true for a club one admin was given, and for any club when an admin runs every club", async () => {
    const saved = process.env.CLUB_ADMIN_EMAILS;
    delete process.env.CLUB_ADMIN_EMAILS;
    vi.resetModules();
    const store = await import("@/lib/store");
    const { clubHasAdmin } = await import("@/lib/directory");
    store.getClubAccess.mockResolvedValue({ clubAdmins: ["rita@riverside.com"], adminClubs: { "rita@riverside.com": "Riverside FC" } });
    expect(await clubHasAdmin("Riverside FC")).toBe(true);
    expect(await clubHasAdmin("Hilltop FC")).toBe(false);
    expect(await clubHasAdmin("")).toBe(false);
    store.getClubAccess.mockResolvedValue({ clubAdmins: ["any@site.com"] });
    expect(await clubHasAdmin("Hilltop FC")).toBe(true);
    store.getClubAccess.mockResolvedValue({});
    expect(await clubHasAdmin("Hilltop FC")).toBe(false);
    if (saved !== undefined) process.env.CLUB_ADMIN_EMAILS = saved;
  });
});
