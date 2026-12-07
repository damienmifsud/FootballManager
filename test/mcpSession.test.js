import { describe, it, expect, vi, beforeEach } from "vitest";

// lib/mcp/session.js: which team and which hat an assistant's tool call is
// for. Unlike the site's cookies, a team or hat that was asked for and isn't
// held is refused, never swapped for another. The directory and the team
// registry are stand-ins; lib/hats is real. Every name is made up.
const { membershipsForEmail, isAdminEmail, isClubAdminEmail, teamBySlug } = vi.hoisted(() => ({
  membershipsForEmail: vi.fn(), isAdminEmail: vi.fn(), isClubAdminEmail: vi.fn(), teamBySlug: vi.fn()
}));
vi.mock("@/lib/directory", () => ({ membershipsForEmail, isAdminEmail, isClubAdminEmail }));
vi.mock("@/lib/teams", () => ({ teamBySlug }));

import { loadPerson, chooseTeam, matchTeams } from "@/lib/mcp/session";

const COACH_WHITE = { teamSlug: "u8-white", teamName: "Olympic FC U8 Kangaroos White", role: "coach", staffRole: "Head coach" };
const PARENT_WHITE = { teamSlug: "u8-white", teamName: "Olympic FC U8 Kangaroos White", role: "parent", playerId: "p1", playerName: "Leo" };
const PARENT_RED = { teamSlug: "u10-red", teamName: "Olympic FC U10 Red", role: "parent", playerId: "p9", playerName: "Ava" };
const CLUB_VIEW = { teamSlug: "u12-blue", teamName: "Olympic FC U12 Blue", role: "viewer", clubAdmin: true, club: true };

beforeEach(() => {
  vi.resetAllMocks();
  isAdminEmail.mockReturnValue(false);
  isClubAdminEmail.mockResolvedValue(false);
});

const person = async (memberships) => {
  membershipsForEmail.mockResolvedValue({ email: "me@example.com", memberships });
  return loadPerson({ mode: "account", email: "me@example.com" });
};

describe("loadPerson", () => {
  it("works out a person's teams and hats from the site's own rules", async () => {
    const p = await person([COACH_WHITE, PARENT_WHITE, PARENT_RED]);
    expect(p.mode).toBe("account");
    expect(p.teams.map((t) => [t.teamSlug, t.hats.map((h) => h.role)])).toEqual([["u8-white", ["coach", "parent"]], ["u10-red", ["parent"]]]);
  });

  it("nobody, for a team code: assistants act for a signed-in person only", async () => {
    expect(await loadPerson({ mode: "code", teamSlug: "u8-white" })).toBeNull();
  });

  it("nobody, for an identity that names no one", async () => {
    expect(await loadPerson({ mode: "account" })).toBeNull();
    teamBySlug.mockResolvedValue(null);
    expect(await loadPerson({ mode: "code", teamSlug: "gone" })).toBeNull();
  });
});

describe("chooseTeam", () => {
  it("the only team needs no asking", async () => {
    const p = await person([PARENT_RED]);
    expect(chooseTeam(p, {})).toMatchObject({ slug: "u10-red", hat: { role: "parent", playerIds: ["p9"] } });
  });

  it("with several teams, asks which, naming each with its role", async () => {
    const p = await person([COACH_WHITE, PARENT_WHITE, PARENT_RED]);
    const r = chooseTeam(p, {});
    expect(r.error).toMatch(/^Which team\?/);
    expect(r.error).toContain("Olympic FC U10 Red (Parent of Ava)");
    expect(r.choices).toEqual(["Olympic FC U8 Kangaroos White", "Olympic FC U10 Red"]);
  });

  it("finds a team from a few words of its name", async () => {
    const p = await person([COACH_WHITE, PARENT_RED]);
    expect(chooseTeam(p, { team: "u8 white" }).slug).toBe("u8-white");
    expect(chooseTeam(p, { team: "U10" }).slug).toBe("u10-red");
    expect(chooseTeam(p, { team: "u10-red" }).slug).toBe("u10-red");
  });

  it("asks back when the words fit two teams, and refuses a team the login isn't on", async () => {
    const p = await person([COACH_WHITE, PARENT_RED]);
    expect(chooseTeam(p, { team: "olympic" }).error).toMatch(/could be .* or .*Which one\?/);
    const r = chooseTeam(p, { team: "U14 Green" });
    expect(r.error).toMatch(/No team called "U14 Green"/);
    expect(r.slug).toBeUndefined();
  });

  it("takes the strongest hat by default, as the site does", async () => {
    const p = await person([COACH_WHITE, PARENT_WHITE]);
    expect(chooseTeam(p, {}).hat.role).toBe("coach");
  });

  it("acts as a parent when asked, and refuses a hat the login doesn't hold instead of falling back", async () => {
    const p = await person([COACH_WHITE, PARENT_WHITE, PARENT_RED]);
    expect(chooseTeam(p, { team: "white", as: "parent" }).hat).toMatchObject({ role: "parent", playerIds: ["p1"] });
    const r = chooseTeam(p, { team: "red", as: "coach" });
    expect(r.error).toMatch(/On Olympic FC U10 Red this login is Parent of Ava, not coach/);
    expect(r.hat).toBeUndefined();
  });

  it("remembers the team and hat chosen for the connection, while they are still held", async () => {
    const p = await person([COACH_WHITE, PARENT_WHITE, PARENT_RED]);
    expect(chooseTeam(p, { prefs: { team: "u8-white", as: "parent" } })).toMatchObject({ slug: "u8-white", hat: { role: "parent" } });
    expect(chooseTeam(p, { prefs: { team: "u14-gone" } }).error).toMatch(/^Which team\?/);
    // A team named in the call wins over the saved one.
    expect(chooseTeam(p, { team: "red", prefs: { team: "u8-white" } }).slug).toBe("u10-red");
  });

  it("a club admin with no team of their own is asked which of the club's teams", async () => {
    isClubAdminEmail.mockResolvedValue(true);
    const p = await person([CLUB_VIEW, { ...CLUB_VIEW, teamSlug: "u9", teamName: "U9" }]);
    expect(p.clubAdmin).toBe(true);
    expect(chooseTeam(p, {}).error).toMatch(/^Which team\?/);
    expect(chooseTeam(p, { team: "u12" }).hat).toMatchObject({ role: "viewer", clubAdmin: true });
  });

  it("a login on no team is told so", async () => {
    const p = await person([]);
    expect(chooseTeam(p, {}).error).toBe("This login isn't on any team yet.");
  });
});

describe("matchTeams", () => {
  it("ignores case, accents and punctuation", () => {
    const teams = [{ teamSlug: "a", teamName: "Olympic FC — U8 Kängaroos White" }];
    expect(matchTeams(teams, "kangaroos white")).toHaveLength(1);
    expect(matchTeams(teams, "")).toEqual([]);
  });
});
