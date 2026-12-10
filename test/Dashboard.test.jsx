// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import App from "@/components/Dashboard";
import { isoLocal, fmtDate } from "@/lib/dashboardData";
import { teamRules, sanitizeRules, applyRuleChanges, DEFAULT_RULES, sanitizeMatchFormat, formationFits } from "@/lib/teamSetup";
import { signOut } from "next-auth/react";
import { withCoach, signInAs, signInAsCoach, parentOf } from "./helpers/coachFetch";

// The Viewing-as sheet's Sign out calls Auth.js's signOut; under test it just records the call.
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

// "Today" is pinned for the whole file, before any date below is worked out:
// 17 June 2026, mid-season. Left to the real clock, the trainings and
// carnivals placed a few days ahead fell outside the calendar-year season
// from 22 December to 2 January, and a run that crossed midnight compared
// dates worked out on two different days. Only Date is pinned: waitFor, the save delays and every timer
// still run in real time.
vi.hoisted(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 5, 17, 12, 0, 0)); });
afterAll(() => { vi.useRealTimers(); });

// Component-level tests for the Dashboard App: data loading via window.storage,
// the sample-data fallback, tab navigation, and who gets coach mode. These
// render the real component in jsdom, so they exercise the wiring the pure-helper
// unit tests can't.

// Dates relative to "today" so the next-fixture cards (Home, Duties) keep
// finding an upcoming game no matter when the suite runs.
const daysFromNow = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };

function makeData(over = {}) {
  return {
    team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", headCoach: "Byron", assistantCoach: "Dee" },
    players: [{ id: "p1", name: "Sam Smith", number: 7, position: "FWD" }],
    fixtures: [{ id: "f1", status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {} }],
    sessions: [],
    isSample: false,
    ...over
  };
}

let storage;
beforeEach(() => {
  storage = { get: vi.fn(), set: vi.fn().mockResolvedValue({ ok: true }) };
  window.storage = storage;
  // AddToCalendarCard / AskTab fetch endpoints that don't exist under test.
  vi.stubGlobal("fetch", withCoach(vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

// The header hat chip (unique, only present once data has loaded) makes a
// reliable "loaded" anchor — the team name itself appears in multiple cards.
const waitForLoaded = () => screen.findByRole("button", { name: "Viewing as" });
const chip = () => screen.getByRole("button", { name: "Viewing as" });
const expectChip = (label) => waitFor(() => expect(chip().textContent).toBe(label));
// Tap the chip; resolves once the Viewing-as sheet is up.
const openChip = async () => { fireEvent.click(await waitForLoaded()); return screen.findByText("Viewing as", { selector: ".hs-title" }); };
const closeSheet = () => fireEvent.click(document.querySelector(".ov"));
// A signed-in coach (test/helpers/coachFetch.js): the chip says so once
// /api/me has answered.
const enterCoachMode = async () => {
  await waitForLoaded();
  signInAsCoach();
  await expectChip("Coach");
};
// Settings is a pushed sub-screen, reached only from the sheet (coach only).
const openSettings = async () => {
  await openChip();
  fireEvent.click(await screen.findByText("Team settings"));
  // Every group down the page, as the tests below look across them.
  fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
  await screen.findByText("Team details");
};
const headerTitle = () => document.querySelector(".head .hname")?.textContent;
const headerKicker = () => document.querySelector(".head .hkick")?.textContent;

describe("App — loading and data", () => {
  it("shows a loading state, then renders the team header from stored data", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    expect(screen.getByText("Loading…")).toBeTruthy(); // initial synchronous render
    await waitForLoaded();
    expect(headerTitle()).toBe("Test FC");
    expect(headerKicker()).toBe("Div 1 · U8");
    expect(screen.getAllByText("Test FC").length).toBeGreaterThan(0);
  });

  it("falls back to sample data (with banner) and persists it when storage is empty", async () => {
    storage.get.mockResolvedValue(null);
    render(<App />);
    expect(await screen.findByText(/example data/i)).toBeTruthy();
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
  });

  // It used to show the sample team and save it, over a document that was
  // there all along and only couldn't be read.
  it("a load that fails says so, and saves nothing in the team's place", async () => {
    storage.get.mockRejectedValue(new Error("offline"));
    render(<App />);
    expect(await screen.findByText("Couldn't load the team")).toBeTruthy();
    expect(document.body.textContent).toMatch(/Check your connection, then try again\./);
    expect(document.body.textContent).not.toMatch(/Olympic FC/); // sampleData team name
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("a page whose team the login can't open now says what the server said", async () => {
    storage.get.mockRejectedValue(Object.assign(new Error("This page is for a team or role you can't use now. Reload the page."), { status: 403 }));
    render(<App />);
    expect(await screen.findByText("This page is for a team or role you can't use now. Reload the page.")).toBeTruthy();
    expect(storage.set).not.toHaveBeenCalled();
  });

  // The page names its team on every request, so this is only ever an answer
  // that didn't; it must never be shown as, or saved over, the page's team.
  it("a load that answers for a team other than the page's is not taken, and nothing is saved", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()), shared: true, team: "b" });
    render(<App view={{ team: "a", role: "coach" }} />);
    expect(await screen.findByText("This page was opened for another team. Reload the page.")).toBeTruthy();
    expect(screen.queryByText("Sam Smith")).toBeNull();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("an empty team answered for a team other than the page's isn't seeded with the sample either", async () => {
    storage.get.mockResolvedValue({ value: null, team: "b" });
    render(<App view={{ team: "a", role: "coach" }} />);
    expect(await screen.findByText("This page was opened for another team. Reload the page.")).toBeTruthy();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("an empty team answered for the page's own team still starts from the sample", async () => {
    storage.get.mockResolvedValue({ value: null, team: "a" });
    render(<App view={{ team: "a", role: "coach" }} />);
    await waitFor(() => expect(storage.set).toHaveBeenCalledTimes(1));
    expect(JSON.parse(storage.set.mock.calls[0][1]).isSample).toBe(true);
  });
});

describe("App — tab navigation", () => {
  it("switches to the Squad tab and lists players", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitForLoaded();
    // The player isn't on the Home tab; it appears after navigating to Squad.
    fireEvent.click(screen.getByText("Squad"));
    expect(await screen.findByText("Sam Smith")).toBeTruthy();
  });
});

describe("App — coach mode comes from the sign-in alone", () => {
  it("a signed-in coach gets the chip and Team settings; there is no coach mode to switch on or leave", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "1234" } })) });
    render(<App />);
    await enterCoachMode();
    await openChip();
    expect(screen.getByText("Team settings")).toBeTruthy();
    expect(screen.queryByText("Coach mode")).toBeNull();
    expect(screen.queryByText("Leave coach mode")).toBeNull();
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    // A PIN an older team still holds is asked of nobody.
    expect(screen.queryByText("Coach PIN")).toBeNull();
  });

  it("when /api/me can't be read nobody is a coach: no coach mode, no way to say who is replying, and Sign out still works", async () => {
    fetch.mockImplementation((url) => (String(url).includes("/api/me") ? Promise.reject(new Error("down")) : Promise.resolve({ ok: false, json: async () => ({}) })));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "" } })) });
    render(<App />);
    await expectChip("Parent");
    await openChip();
    expect(screen.queryByText("Coach mode")).toBeNull();
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    expect(screen.queryByText("Team settings")).toBeNull();
    expect(document.querySelector(".disc")).toBeNull(); // no hat rows without an account
    expect(document.querySelectorAll(".hs-label").length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /Sign out/ }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/logout", { method: "POST" }));
  });
});

describe("App — account-mode roles (/api/me)", () => {
  const meFetch = (me) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  // /api/me payload builders in the hat-picker shape.
  const coachHat = { role: "coach", playerIds: [], playerNames: [] };
  const parentHat = (ids, names) => ({ role: "parent", playerIds: ids, playerNames: names });
  const viewerHat = { role: "viewer", playerIds: [], playerNames: [], clubAdmin: true };
  const account = (over = {}) => {
    const hats = over.hats || [coachHat];
    const worn = hats.find((h) => h.role === (over.role || "coach")) || hats[0];
    return {
      mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "coach",
      playerIds: worn.playerIds, playerNames: worn.playerNames, hats,
      teams: [{ teamSlug: "a", teamName: "Test FC", hats, mine: hats.some((h) => !h.club) }], canSwitch: false, memberships: [], ...over
    };
  };
  const threeKids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  // Home "Details" pushes Match detail; "See everyone's replies" pushes Who's in.
  const openMatch = async () => {
    fireEvent.click(await screen.findByText("Details"));
    fireEvent.click(await screen.findByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
  };
  const clearCookies = () => document.cookie.split(";").forEach((c) => {
    const k = c.split("=")[0].trim();
    if (k) document.cookie = `${k}=; path=/; max-age=0`;
  });
  const hatRow = (label) => screen.getByText(label, { selector: ".hs-row b" }).closest(".hs-row");
  // The sheet top to bottom: its row titles, and its section labels.
  const sheetRows = () => [...document.querySelectorAll(".hs-list .hs-row b")].map((b) => b.textContent);
  const sheetLabels = () => [...document.querySelectorAll(".hs-list .hs-label")].map((l) => l.textContent);
  const rowSub = (label) => hatRow(label).querySelector(".txt span")?.textContent;
  // Club-level hats: what a super admin or club admin wears on a team they hold no role on.
  const superHat = { role: "coach", playerIds: [], playerNames: [], admin: true, club: true };
  const clubHat = { role: "viewer", playerIds: [], playerNames: [], clubAdmin: true, club: true };
  const team = (slug, name, hats) => ({ teamSlug: slug, teamName: name, hats, mine: hats.some((h) => !h.club) });

  it("a parent gets the parent chip and a sheet with no coach mode, no settings and no legacy sign-in", async () => {
    meFetch(account({ email: "mum@a.com", role: "parent", hats: [parentHat(["p1"], ["Sam Smith"])] }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await screen.findByText(/Div 1 · U8/);
    await expectChip("Parent of Sam");
    await openChip();
    expect(screen.getByText("Your role on this team.")).toBeTruthy();
    // One team, nothing to manage: just the role and Sign out.
    expect(sheetRows()).toEqual(["Parent of Sam"]);
    expect(sheetLabels()).toEqual([]);
    expect(hatRow("Parent of Sam").querySelector(".disc.on").textContent).toBe("SS");
    expect(screen.getByText("Reply for Sam and see the team")).toBeTruthy();
    expect(screen.queryByText("Coach mode")).toBeNull();
    expect(screen.queryByText("Team settings")).toBeNull();
    expect(screen.queryByText(/Sign in to respond/)).toBeNull();
    expect(screen.getByRole("button", { name: /Sign out/ })).toBeTruthy();
  });

  it("a view-only club admin gets the read-only hat, a Club admin link and no coach or respond rows", async () => {
    meFetch(account({ email: "td@club.com", role: "viewer", hats: [viewerHat], clubAdmin: true }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await screen.findByText(/Div 1 · U8/);
    await expectChip("Club admin (view only)");
    await openChip();
    expect(screen.getByText("Read everything, change nothing")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Club admin/ }).getAttribute("href")).toBe("/admin");
    expect(rowSub("Club admin")).toBe("Every team");
    expect(screen.queryByText("Coach mode")).toBeNull();
    expect(screen.queryByText("Team settings")).toBeNull();
    expect(screen.queryByText(/Sign in to respond/)).toBeNull();
  });

  it("a server-verified coach is in coach mode automatically (no PIN, no toggle) and reaches Team settings from the sheet", async () => {
    meFetch(account({ email: "coach@a.com" }));
    // A coachPin is set, but the server-verified role never sees the PIN sheet.
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "1234" } })) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.queryByText("Coach mode")).toBeNull();
    expect(screen.queryByText("Leave coach mode")).toBeNull();
    fireEvent.click(screen.getByText("Team settings"));
    expect(await screen.findByText("Team details")).toBeTruthy();
    expect(screen.queryByText("Coach PIN")).toBeNull();
    expect(headerTitle()).toBe("Team settings");
    expect(headerKicker()).toBe("Test FC");
  });

  const settingsGroups = () => [...document.querySelectorAll("h2.set-h")].map((h) => h.textContent);
  const groupChips = () => within(screen.getByRole("group", { name: "Team settings sections" }));
  const chipNames = () => groupChips().getAllByRole("button").map((b) => b.textContent);
  const pressed = () => groupChips().getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
  const cards = () => [...document.querySelectorAll(".wrap .card > .label:first-child")].map((el) => el.textContent);
  const openFromHeader = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    await screen.findByText("Team details");
  };

  it("the header's Settings button opens Team settings on its first group, one group showing at a time", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openFromHeader();
    expect(headerTitle()).toBe("Team settings");
    // The button is the way in, so it is not offered again on the page it opens.
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
    expect(chipNames()).toEqual(["Team", "Match day", "Parents", "Fixtures", "All"]);
    expect(pressed()).toEqual(["Team"]);
    expect(cards()).toContain("Team details");
    expect(cards()).toContain("Team staff");
    expect(cards()).not.toContain("Import & data");
    expect(cards()).not.toContain("How sharing works");
    expect(settingsGroups()).toEqual([]);

    fireEvent.click(groupChips().getByRole("button", { name: "Fixtures" }));
    expect(pressed()).toEqual(["Fixtures"]);
    expect(cards()).toEqual(["Import & data"]);
    // The draw and ladder are in the same card, not a link out to another page.
    expect(screen.getByText("Draw and ladder")).toBeTruthy();
    expect(document.querySelector('a[href="/league"]')).toBeNull();
    // Where the games come from is here too: the team's own part of club admin's team form.
    expect(screen.getByRole("heading", { name: "League and fixtures" })).toBeTruthy();

    // The help is a link at the foot of each group, opened in place.
    fireEvent.click(screen.getByRole("button", { name: "How sharing, match videos and calendar sync work" }));
    expect(cards()).toEqual(["Import & data", "How sharing works", "Match videos", "Sync with Gmail / Microsoft 365"]);
  });

  it("All shows every group down the page under its heading, and the group chosen is kept when Settings is left and opened again", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openFromHeader();
    fireEvent.click(groupChips().getByRole("button", { name: "All" }));
    expect(settingsGroups()).toEqual(["Team", "Match day", "Parents", "Fixtures"]);
    const order = [...document.querySelectorAll("h2.set-h, .wrap .card > .label:first-child")].map((el) => el.textContent);
    const at = (t) => { const i = order.indexOf(t); expect(i, t).toBeGreaterThan(-1); return i; };
    expect(at("Team details")).toBeGreaterThan(at("Team"));
    expect(at("Team staff")).toBeLessThan(at("Match day"));
    expect(at("Team knowledge (for Ask)")).toBeGreaterThan(at("Parents"));
    expect(at("Import & data")).toBeGreaterThan(at("Fixtures"));
    expect(at("How sharing works")).toBeGreaterThan(at("Import & data"));

    fireEvent.click(groupChips().getByRole("button", { name: "Match day" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(pressed()).toEqual(["Match day"]);
  });

  it("a coach who is not an admin gets no Team and Club tabs", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openFromHeader();
    expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  });

  it("someone with nothing to set gets no Settings button", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitForLoaded();
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
  });

  it("how each duty is filled is set in Team settings itself, with no link out to the league page or the duties rota", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(document.querySelector('a[href="/league"]')).toBeNull();
    expect(screen.getByText("Draw and ladder")).toBeTruthy();
    const fruit = within(screen.getByRole("radiogroup", { name: "Fruit duty: how it's filled" }));
    expect(fruit.getByRole("radio", { name: "Auto-assign" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(fruit.getByRole("radio", { name: "Volunteers" }));
    expect(fruit.getByRole("radio", { name: "Volunteers" }).getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]).includes("/api/team-settings") && JSON.parse(c[1].body).dutyModes?.fruit === "volunteer")).toBe(true));
    expect(headerTitle()).toBe("Team settings");
  });

  it("one role, one team: the sheet shows the worn coach role with a check, Team settings, and nothing to switch to", async () => {
    meFetch(account({ email: "coach@a.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.getByText("Your role on this team.")).toBeTruthy();
    const row = hatRow("Coach");
    expect(row.querySelector(".disc.on").textContent).toBe("C");
    expect(row.querySelector('[aria-label="Current role"]')).toBeTruthy();
    expect(screen.getByText("Edit fixtures, scores and duties")).toBeTruthy();
    // One team of their own: nowhere to switch to, so no Switch team and no "You" section.
    expect(sheetRows()).toEqual(["Coach", "Team settings"]);
    expect(sheetLabels()).toEqual(["This team"]);
    expect(screen.queryByText("Other teams")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.querySelector(".whoami")).toBeNull();
  });

  it("two roles: the sheet lists both; tapping the parent role sets the team_slug and act_as cookies", async () => {
    clearCookies();
    const hats = [coachHat, parentHat(["p1"], ["Sam Smith"])];
    meFetch(account({
      email: "both@a.com", hats, canSwitch: true,
      teams: [team("a", "Test FC", hats), team("bees", "Bees FC", [coachHat])]
    }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.getByText("Your roles on this team. Tap one to switch.")).toBeTruthy();
    // Roles, then this team, then you. The other team is not listed: it is on My teams.
    expect(sheetRows()).toEqual(["Coach", "Parent of Sam", "Team settings", "Switch team"]);
    expect(sheetLabels()).toEqual(["This team", "You"]);
    expect(hatRow("Coach").querySelector(".disc.on")).toBeTruthy();
    expect(hatRow("Parent of Sam").querySelector(".disc.on")).toBeNull();
    expect(screen.queryByText("Other teams")).toBeNull();
    expect(screen.queryByText("Bees FC")).toBeNull();

    fireEvent.click(hatRow("Parent of Sam"));
    expect(document.cookie).toContain("team_slug=a");
    expect(document.cookie).toContain("act_as=parent");
    clearCookies();
  });

  it("Switch team leads to My teams and counts only the person's own teams", async () => {
    const hats = [coachHat, parentHat(["p1"], ["Sam Smith"])];
    meFetch(account({
      email: "both@a.com", hats, canSwitch: true,
      teams: [team("a", "Test FC", hats), team("b", "Bees FC", [parentHat(["p9"], ["Kai Lee"])]), team("c", "Cats FC", [parentHat(["p4"], ["Mia Lee"])])]
    }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    const link = screen.getByRole("link", { name: /^Switch team/ });
    expect(link.getAttribute("href")).toBe("/teams");
    expect(rowSub("Switch team")).toBe("My teams: 3");
    // No team is switched to from here, so no cookie is written by the sheet for another team.
    expect(screen.queryByText("Bees FC")).toBeNull();
    expect(screen.queryByText("Cats FC")).toBeNull();
  });

  it("a super admin on their own team reads as their role there, with the club one tap away", async () => {
    // Assistant coach and parent on this team; two more teams they can only open as the super admin.
    const hats = [{ role: "coach", playerIds: [], playerNames: [], staffRole: "Assistant coach", admin: true }, parentHat(["p1"], ["Sam Smith"])];
    meFetch(account({
      email: "owner@example.com", admin: true, staffRole: "Assistant coach", hats, canSwitch: true,
      teams: [team("a", "Test FC", hats), team("b", "Bees FC", [superHat]), team("c", "Cats FC", [superHat])]
    }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Assistant coach");
    await openChip();
    expect(screen.getByText("Your roles on this team. Tap one to switch.")).toBeTruthy();
    // One team of their own, so nothing to switch to: the other teams are reached through club admin.
    expect(sheetRows()).toEqual(["Assistant coach", "Parent of Sam", "Team settings", "Club admin"]);
    expect(sheetLabels()).toEqual(["This team", "Club"]);
    expect(rowSub("Club admin")).toBe("Every team, and who can do what");
    expect(document.querySelector(".sheet").textContent).not.toContain("Super admin");
    expect(screen.queryByText("Bees FC")).toBeNull();
  });

  it("a super admin in a team opened from club admin is told so, and can get back to their own teams", async () => {
    meFetch(account({
      email: "owner@example.com", admin: true, hats: [superHat], canSwitch: true, teamSlug: "b", teamName: "Bees FC",
      teams: [team("a", "Test FC", [parentHat(["p1"], ["Sam Smith"])]), team("b", "Bees FC", [superHat]), team("c", "Cats FC", [superHat])]
    }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Super admin");
    await openChip();
    expect(screen.getByText("You're not on this team yourself. You're here as the club's super admin.")).toBeTruthy();
    expect(sheetRows()).toEqual(["Super admin", "Team settings", "Club admin", "Switch team"]);
    expect(sheetLabels()).toEqual(["This team", "Club", "You"]);
    expect(rowSub("Switch team")).toBe("My teams: 1");
    expect(hatRow("Super admin").querySelector('[aria-label="Current role"]')).toBeTruthy();
  });

  it("a super admin's Settings has Team and Club tabs, with Club leading to club admin", async () => {
    meFetch(account({ email: "owner@example.com", admin: true, hats: [superHat], teams: [team("a", "Test FC", [superHat])] }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Super admin");
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const tabs = within(await screen.findByRole("navigation", { name: "Settings" }));
    expect(tabs.getByRole("button", { name: "Team" }).getAttribute("aria-current")).toBe("page");
    expect(tabs.getByRole("link", { name: "Club" }).getAttribute("href")).toBe("/admin");
    // No shortcut group into club admin's form: what a team needs is in its own groups.
    const chips = within(screen.getByRole("group", { name: "Team settings sections" }));
    expect(chips.getAllByRole("button").map((b) => b.textContent)).toEqual(["Team", "Match day", "Parents", "Fixtures", "All"]);
  });

  it("a super admin on no team themselves gets Club admin and no Switch team", async () => {
    meFetch(account({
      email: "owner@example.com", admin: true, hats: [superHat], canSwitch: true,
      teams: [team("a", "Test FC", [superHat]), team("b", "Bees FC", [superHat])]
    }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Super admin");
    await openChip();
    expect(sheetRows()).toEqual(["Super admin", "Team settings", "Club admin"]);
    expect(screen.queryByRole("link", { name: /^Switch team/ })).toBeNull();
  });

  it("a club admin in a team they are not on is told it is view only", async () => {
    meFetch(account({
      email: "td@example.com", role: "viewer", clubAdmin: true, hats: [clubHat],
      teams: [team("a", "Test FC", [clubHat]), team("b", "Bees FC", [clubHat])]
    }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Club admin (view only)");
    await openChip();
    expect(screen.getByText("You're not on this team yourself. You're here as a club admin, view only.")).toBeTruthy();
    expect(sheetRows()).toEqual(["Club admin (view only)", "Club admin"]);
    expect(sheetLabels()).toEqual(["Club"]);
    // Their Settings button goes straight to the club's page: they have no Team settings.
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/admin");
  });

  it("admins get a Club admin link in the sheet (creating a team lives there), plus Sign out", async () => {
    meFetch(account({ email: "admin@club.com", admin: true }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.queryByText(/Create a team/)).toBeNull();
    const link = screen.getByRole("link", { name: /^Club admin/ });
    expect(link.getAttribute("href")).toBe("/admin");
    expect(link.closest(".hs-list")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sign out/ }).closest(".sheet")).toBeTruthy();
    // The header carries nothing but crest, team and chip.
    expect(document.querySelector(".head").textContent).not.toContain("Club admin");
  });

  it("a club admin (not super admin) also gets the Club admin link", async () => {
    meFetch(account({ email: "club@club.com", clubAdmin: true }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.queryByText(/Create a team/)).toBeNull();
    expect(screen.getByRole("link", { name: /^Club admin/ }).getAttribute("href")).toBe("/admin");
  });

  it("a plain coach sees no Club admin link", async () => {
    meFetch(account({ email: "coach@a.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.queryByText(/Create a team/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Club admin/ })).toBeNull();
    expect(screen.getByText("Team settings")).toBeTruthy();
  });

  it("Sign out in the sheet clears the hat cookies, POSTs /api/logout and calls next-auth signOut", async () => {
    clearCookies();
    document.cookie = "team_slug=a; path=/";
    document.cookie = "act_as=coach; path=/";
    document.cookie = "whoami_a=device; path=/";
    meFetch(account({ email: "coach@a.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    signOut.mockClear();
    await openChip();
    fireEvent.click(screen.getByRole("button", { name: /Sign out/ }));
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/login" }));
    expect(fetch).toHaveBeenCalledWith("/api/logout", { method: "POST" });
    expect(document.cookie).not.toContain("team_slug=");
    expect(document.cookie).not.toContain("act_as=");
    expect(document.cookie).not.toContain("whoami_a=");
    clearCookies();
  });

  it("a coach-parent wearing the parent hat gets the parent experience: no coach mode, In/Out for both of their kids only", async () => {
    meFetch(account({ email: "both@a.com", role: "parent", hats: [coachHat, parentHat(["p1", "p2"], ["Sam Smith", "Alex Smith"])], canSwitch: true }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players: threeKids })) });
    render(<App />);
    await expectChip("Parent of Sam & Alex");
    await openChip();
    expect(hatRow("Parent of Sam & Alex").querySelector(".disc.on").textContent).toBe("SA");
    expect(hatRow("Coach").querySelector(".disc.on")).toBeNull();
    expect(screen.queryByText("Team settings")).toBeNull(); // parent hat: not coach mode
    closeSheet();
    await openMatch();
    // Their two children get the tinted row and a Reply pill (the sheet, D1 1a); no inline In / Out.
    expect(screen.getAllByRole("button", { name: "Reply" })).toHaveLength(2);
    expect(document.querySelectorAll(".av-row.mine")).toHaveLength(2);
    expect(document.querySelector(".av-seg")).toBeNull();
    // Milo's row is read-only (a status pill, not a button) and no legacy sign-in button appears.
    const milo = screen.getByText("Milo Park").closest(".av-row");
    expect(milo.querySelector("button")).toBeNull();
    expect(milo.querySelector(".st-pill").textContent).toBe("No reply");
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    expect(screen.getByText("You can reply for Sam & Alex. Coaches can reply for anyone.")).toBeTruthy();
  });

  it("a view-only club admin gets no In/Out buttons and no sign-in button in the match sheet", async () => {
    meFetch(account({ email: "td@club.com", role: "viewer", hats: [viewerHat] }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players: threeKids })) });
    render(<App />);
    await expectChip("Club admin (view only)");
    await openMatch();
    expect(screen.queryByRole("button", { name: "In" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Out" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    expect(document.querySelectorAll(".st-pill")).toHaveLength(3);
    expect(screen.getByText("Only coaches and families can reply.")).toBeTruthy();
  });

  it("until /api/me has answered the chip reads Parent and the sheet offers neither coach mode nor sign-in", async () => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return new Promise(() => {}); // never answers
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await screen.findByText(/Div 1 · U8/);
    expect(chip().textContent).toBe("Parent");
    await openChip();
    expect(screen.queryByText("Coach mode")).toBeNull();
    expect(screen.queryByText("Team settings")).toBeNull();
    expect(screen.queryByText(/Sign in to respond/)).toBeNull();
    expect(screen.getByRole("button", { name: /Sign out/ })).toBeTruthy();
  });

  it("viewingAs: the read-only bar sits above the header, not over it, so the role chip and its sheet still work", async () => {
    meFetch(account({ email: "mum@example.com", role: "parent", hats: [parentHat(["p1"], ["Sam Smith"])], realAdmin: true, viewingAs: "mum@example.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Parent of Sam");
    const bar = document.querySelector(".vabar");
    expect(bar.textContent).toBe("Viewing as mum@example.com — read onlyExit");
    // In the page's flow ahead of the header (which is told to stick below it), never laid over the top.
    expect(bar.style.position).toBe("");
    expect(bar.compareDocumentPosition(document.querySelector(".head")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".fqd").classList.contains("va")).toBe(true);
    await openChip();
    expect(sheetRows()).toEqual(["Parent of Sam"]);
  });

  it("no view-as, no bar", async () => {
    meFetch(account({ email: "coach@a.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    expect(document.querySelector(".vabar")).toBeNull();
    expect(document.querySelector(".fqd").classList.contains("va")).toBe(false);
  });

  it("viewingAs: a coach edit writes nothing and shows the read-only notice as a toast", async () => {
    meFetch(account({ email: "admin@club.com", admin: true, realAdmin: true, viewingAs: "coach@a.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(screen.getByRole("link", { name: /Club admin/ }).getAttribute("href")).toBe("/admin");
    fireEvent.click(screen.getByText("Team settings")); // proves coach mode
    await screen.findByText("Team details");
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(await screen.findByText("Add fixture"));
    fireEvent.click(await screen.findByRole("button", { name: "Save fixture" }));
    const toast = await screen.findByRole("status");
    expect(toast.className).toBe("toast");
    expect(toast.textContent).toBe("Read only while viewing as coach@a.com.");
    expect(document.querySelector(".banner")).toBeNull(); // the yellow banner is for sample data only
    expect(storage.set).not.toHaveBeenCalled();
    fireEvent.click(toast); // tap dismisses early
    expect(screen.queryByText(/Read only while viewing as/)).toBeNull();
  });

  it("has no Coach PIN field or PIN advice in Settings", async () => {
    meFetch(account({ email: "coach@a.com" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openSettings();
    expect(screen.queryByText("Coach PIN (guards editing)")).toBeNull();
    expect(screen.getByText(/Sign-in decides who can edit/)).toBeTruthy();
    expect(screen.queryByText(/set a PIN above/)).toBeNull();
  });

  // AI assistants (/connect): a row under "You" while they're on for this
  // site, and a notice when an assistant has asked for a change only the
  // person can approve. /api/mcp-approvals answers 404 while they're off.
  const aiFetch = (me, waiting) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/mcp-approvals")) return Promise.resolve(waiting === null ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ waiting }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  it("AI assistants on, nothing waiting: a row to /connect, no notice", async () => {
    aiFetch(account({ email: "coach@a.com" }), 0);
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    await waitFor(() => expect(sheetRows()).toEqual(["Coach", "Team settings", "AI assistant"]));
    expect(sheetLabels()).toEqual(["This team", "You"]);
    expect(hatRow("AI assistant").getAttribute("href")).toBe("/connect");
    expect(rowSub("AI assistant")).toBe("Connect Claude, ChatGPT or another assistant");
    expect(screen.queryByText(/Your AI assistant asked/)).toBeNull();
  });
  it("a change waiting: a notice with Review, and the row says so", async () => {
    aiFetch(account({ email: "mum@a.com", role: "parent", hats: [parentHat(["p1"], ["Sam Smith"])] }), 2);
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    const notice = await screen.findByText("Your AI assistant asked to make 2 changes. Nothing happens unless you approve.");
    expect(notice.closest(".banner").querySelector("a").getAttribute("href")).toBe("/connect#approve");
    await openChip();
    expect(hatRow("AI assistant").getAttribute("href")).toBe("/connect#approve");
    expect(rowSub("AI assistant")).toBe("2 changes are waiting for your approval");
  });
  it("AI assistants off: neither", async () => {
    aiFetch(account({ email: "coach@a.com" }), null);
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Coach");
    await openChip();
    expect(sheetRows()).toEqual(["Coach", "Team settings"]);
    expect(screen.queryByText(/Your AI assistant asked/)).toBeNull();
  });
});

describe("App — failed saves are undone", () => {
  it("reverts the data and shows the notice when window.storage.set rejects", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    storage.set.mockRejectedValue(new Error("quota"));
    const { container } = render(<App />);
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    await screen.findByText("Add fixture");
    expect(container.querySelectorAll(".mrow")).toHaveLength(1);
    fireEvent.click(screen.getByText("Add fixture"));
    fireEvent.click(await screen.findByRole("button", { name: "Save fixture" }));
    const toast = await screen.findByRole("status");
    expect(toast.className).toBe("toast");
    expect(toast.textContent).toMatch(/Couldn't save — your change was undone\. quota/);
    await waitFor(() => expect(container.querySelectorAll(".mrow")).toHaveLength(1));
  });

  // lib/saveGuard.js: another page (or an AI assistant) saved the team since
  // this one loaded, so its save was refused. The page loads the team again,
  // showing what was saved meanwhile, and says to make the change again.
  it("a save refused as out of date loads the team again and says so", async () => {
    const loaded = makeData();
    const meanwhile = makeData();
    meanwhile.fixtures = [...meanwhile.fixtures, { ...meanwhile.fixtures[0], id: "added-elsewhere", round: 99, opponent: "Added Elsewhere FC" }];
    storage.get.mockResolvedValueOnce({ value: JSON.stringify(loaded) }).mockResolvedValue({ value: JSON.stringify(meanwhile) });
    storage.set.mockRejectedValue(Object.assign(new Error("Someone else changed this team since this page was opened."), { stale: true }));
    const { container } = render(<App />);
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    await screen.findByText("Add fixture");
    fireEvent.click(screen.getByText("Add fixture"));
    fireEvent.click(await screen.findByRole("button", { name: "Save fixture" }));
    const toast = await screen.findByRole("status");
    expect(toast.textContent).toBe("Someone else changed this team since this page was opened.");
    await waitFor(() => expect(container.querySelectorAll(".mrow")).toHaveLength(2));
    expect(container.textContent).toContain("Added Elsewhere FC");
  });
});

describe("App — RSVP toggle (Who's in screen)", () => {
  // The three count tiles' numbers: [in, out, no reply].
  const tiles = () => [...document.querySelectorAll(".wi-tile .v")].map((e) => e.textContent);

  it("marks a player 'in' from the coach's inline control, updating the tiles and POSTing to /api/rsvp; Match detail shows the new count", async () => {
    // RSVP succeeds so the optimistic update sticks (a failed POST reverts it).
    fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode(); // coach can mark anyone

    // Home "Details" -> Match detail -> "See everyone's replies" -> Who's in.
    fireEvent.click(screen.getByText("Details"));
    expect(await screen.findByText("0 in · 0 out · 1 no reply")).toBeTruthy();
    fireEvent.click(screen.getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(tiles()).toEqual(["0", "0", "1"]);
    const inBtn = await screen.findByRole("button", { name: "In" });
    expect(inBtn.className).toBe("in");
    fireEvent.click(inBtn);

    // Optimistic update on the screen (selected class, tiles), and the RSVP POST.
    expect(screen.getByRole("button", { name: "In" }).className).toBe("in on");
    expect(tiles()).toEqual(["1", "0", "0"]);
    await waitFor(() => {
      const call = fetch.mock.calls.find(c => String(c[0]).includes("/api/rsvp"));
      expect(call).toBeTruthy();
      expect(JSON.parse(call[1].body)).toMatchObject({ kind: "game", id: "f1", playerId: "p1", status: "in" });
    });
    // The state lives on the fixture in data, so Match detail reads the same count.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("1 in · 0 out · 0 no reply")).toBeTruthy();
  });

  it("a refused RSVP reverts the row and the tiles, with a toast", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    fireEvent.click(screen.getByText("Details"));
    fireEvent.click(await screen.findByText("See everyone's replies"));
    fireEvent.click(await screen.findByRole("button", { name: "Out" }));
    expect(tiles()).toEqual(["0", "1", "0"]); // optimistic
    expect(screen.getByRole("button", { name: "Out" }).className).toBe("out on");
    await waitFor(() => expect(tiles()).toEqual(["0", "0", "1"])); // the default fetch stub answers ok:false
    expect(screen.getByRole("button", { name: "Out" }).className).toBe("out");
    expect(document.querySelector(".toast").textContent).toBe("Couldn't save Sam's reply — try again.");
  });
});

describe("App — per-team feature flags (duties)", () => {
  it("shows fruit + goalkeeper tiles by default, with jersey duty off", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitForLoaded();
    expect(screen.getByText("Fruit duty")).toBeTruthy();
    expect(screen.getByText("In goal")).toBeTruthy();
    expect(screen.queryByText("Jerseys")).toBeNull();
  });

  it("honours the flags: jersey on, fruit and goalkeeper off", async () => {
    const data = makeData();
    data.team.features = { fruitDuty: false, gkDuty: false, jerseyDuty: true };
    storage.get.mockResolvedValue({ value: JSON.stringify(data) });
    render(<App />);
    await waitForLoaded();
    expect(screen.getByText("Jerseys")).toBeTruthy();
    expect(screen.queryByText("Fruit duty")).toBeNull();
    expect(screen.queryByText("In goal")).toBeNull();
    // The Duties screen (pushed from the Home strip) shows only the jersey slot.
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    expect(await screen.findByText("One job each week: a family washes the jerseys.")).toBeTruthy();
    expect(screen.getByText("Jerseys")).toBeTruthy();
    expect(screen.queryByText("Fruit duty")).toBeNull();
    expect(screen.queryByText("In goal")).toBeNull();
    expect(headerKicker()).toBe("Jersey rota");
  });
});

describe("App — Squadi-style results rows", () => {
  const withFixtures = (fixtures) => makeData({ fixtures });

  it("renders crests from the local registry (never Squadi's hotlink) and an initials disc for unknown clubs", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(withFixtures([
      { id: "f1", round: 1, status: "played", dateISO: daysFromNow(-14), time: "09:00", opponent: "Oxley United FC U8 Eagles", opponentLogo: "https://squadi.example/oxley.png", homeAway: "H", venue: "X", us: 2, them: 1, availability: {} },
      { id: "f2", round: 2, status: "played", dateISO: daysFromNow(-7), time: "09:00", opponent: "Wests", opponentLogo: "https://squadi.example/wests.png", homeAway: "A", venue: "X", us: 1, them: 1, availability: {} }
    ])) });
    const { container } = render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByText("Results"));
    const srcs = [...container.querySelectorAll(".mrow img.mcrest")].map((i) => i.getAttribute("src"));
    expect(srcs).toContain("/crests/oxley-united.png");
    expect(srcs.filter((s) => s === "/crests/olympic-fc.png")).toHaveLength(2); // our side on both rows
    expect(srcs.some((s) => /^https?:/.test(s))).toBe(false);
    // Unknown club: initials disc, no image.
    const rows = container.querySelectorAll(".mrow");
    expect(rows[1].querySelector(".mcrest.ph").textContent).toBe("W");
    expect(container.querySelector('img[src^="http"]')).toBeNull();
  });

  it("flips an away game (home team left) but colours the score by our result", async () => {
    // Olympic away win 3–1 → rendered home-perspective as 1–3 in the win colour.
    storage.get.mockResolvedValue({ value: JSON.stringify(withFixtures([
      { id: "f1", round: 4, status: "played", dateISO: daysFromNow(-7), time: "09:00", opponent: "Wests", homeAway: "A", venue: "X", us: 3, them: 1, availability: {} }
    ])) });
    const { container } = render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByText("Results"));
    const row = container.querySelector(".mrow");
    expect(row.querySelector(".mscore").className).toContain("win");
    expect(row.querySelector(".mscore").textContent).toBe("1–3");
    // Away flip: opponent (home side) renders first, Olympic ringed on the right.
    const names = [...row.querySelectorAll(".mr-name")].map((n) => n.textContent);
    expect(names).toEqual(["Wests", "Test FC"]);
    expect(row.querySelector(".mr-side.away").className).toContain("ours");
    expect(row.querySelector(".mr-side:not(.away)").className).not.toContain("ours");
  });

  it("renders the non-score states (cancelled dims the row; upcoming shows the kick-off)", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(withFixtures([
      { id: "c1", round: 1, status: "cancelled", dateISO: daysFromNow(-21), opponent: "A", homeAway: "H", us: null, them: null, availability: {} },
      { id: "u1", round: 2, status: "upcoming", dateISO: daysFromNow(10), time: "09:00", opponent: "B", homeAway: "H", us: null, them: null, availability: {} },
      { id: "n1", round: 3, status: "played", dateISO: daysFromNow(-60), opponent: "C", homeAway: "H", us: null, them: null, availability: {} }
    ])) });
    const { container } = render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByText("Results"));
    expect(screen.getByText("Canc").className).toBe("mstate");
    expect(screen.getByText("09:00").className).toBe("mtime");
    expect(screen.getByText("No score").className).toBe("mstate none");
    expect(container.querySelector(".mrow.canc")).toBeTruthy();
  });
});

describe("App — coach edit-save (fixture)", () => {
  it("persists a new fixture via window.storage and clears the sample flag", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();

    fireEvent.click(screen.getByText("Results"));          // Results tab
    fireEvent.click(await screen.findByText("Add fixture")); // open the editor
    // Drive the segmented controls (robustly addressable by button text).
    fireEvent.click(await screen.findByRole("button", { name: "Away" }));
    fireEvent.click(screen.getByRole("button", { name: "Played" }));
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));

    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.isSample).toBe(false);
    const added = saved.fixtures.find(x => x.status === "played");
    expect(added).toBeTruthy();
    expect(added.homeAway).toBe("A");
  });
});

/* ---------------- Match-day slice ---------------- */

// Echo-style stub for the narrow settings routes: /api/team-settings and
// /api/player-coach answer like the real handlers (sanitised body echoed
// back); everything else stays "not found" as in the default harness.
// The settings route's stand-in answers as /api/team-settings does: the
// settings sent; for a page's rule changes, the rules once they are made to
// the team's as stored; and for the match format's fields, the whole format
// once they are put over the stored one (a shape sent that doesn't fit the
// size leaves the stored one, where that fits). The stored team is the page's
// own unless a test gives another: another coach's changes the page hasn't seen.
const stubNarrowRoutes = (serverTeam = makeData().team) => {
  let stored = JSON.parse(JSON.stringify(serverTeam));
  fetch.mockImplementation((url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(init.body) : {};
    if (u.includes("/api/team-settings")) {
      const { ruleChanges, ...team } = body;
      let full = false;
      if (Array.isArray(ruleChanges)) {
        const applied = applyRuleChanges(teamRules(stored), ruleChanges);
        stored = { ...stored, rules: sanitizeRules(applied.rules) };
        team.rules = stored.rules;
        full = applied.full;
      }
      if (body.matchFormat) {
        const sent = body.matchFormat, was = stored.matchFormat || {};
        const fmt = sanitizeMatchFormat({ ...was, ...sent }, stored.ageGroup);
        const outfield = fmt.playersOnField - (fmt.hasGK ? 1 : 0);
        if ("formation" in sent && fmt.formation !== sent.formation && typeof was.formation === "string" && formationFits(was.formation, outfield)) fmt.formation = was.formation;
        stored = { ...stored, matchFormat: fmt };
        team.matchFormat = stored.matchFormat;
      }
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, team, ...(full ? { rulesFull: true } : {}) }) });
    }
    if (u.includes("/api/player-coach")) {
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, playerId: body.playerId, coach: { ratings: body.ratings || { GK: null, DEF: null, MID: null, FWD: null }, note: body.note || "" } }) });
    }
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
};
const callTo = (path) => fetch.mock.calls.find((c) => String(c[0]).includes(path));
const bodyOf = (path) => JSON.parse(callTo(path)[1].body);

describe("Match day card (D2)", () => {
  const players = [
    { id: "p1", name: "Seyjan Lee", number: 7, position: "FWD" },
    { id: "p2", name: "Milo Park", number: 8, position: "MID" }
  ];
  const u7 = { gameLength: 40, periods: 2, playersOnField: 4, hasGK: false, formation: "2-2", subInterval: 10 };
  const four = [
    { id: "p1", name: "Seyjan Lee", number: 1, position: "DEF" },
    { id: "p2", name: "Milo Park", number: 2, position: "DEF" },
    { id: "p3", name: "Ada Chen", number: 3, position: "MID" },
    { id: "p4", name: "Remy Hall", number: 4, position: "FWD" }
  ];
  const fullBlock = { r0c0: "p1", r0c1: "p2", r1c0: "p3", r1c1: "p4" };
  const fixture = (over = {}) => ({ id: "f1", round: 3, status: "upcoming", dateISO: daysFromNow(5), time: "09:00", opponent: "Wests", homeAway: "H", venue: "X", availability: {}, ...over });

  // Coach mode -> Results tab -> tap the fixture row -> Match day card on Match detail.
  const openCard = async (container) => {
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(container.querySelector(".mrow"));
    return screen.findByRole("button", { name: "Match day" });
  };
  const val = (card) => card.querySelector(".dc-val").textContent;
  const meta = (card) => card.querySelector(".dc-meta").textContent;

  it("nobody replied: 'Plan not started' and the no-reply line names both kids; no stage strip, no coach-only pill", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture()] })) });
    const { container } = render(<App />);
    const card = await openCard(container);
    expect(card.className).toBe("card dutycard");
    expect(card.querySelector(".dc-ic.gk")).toBeTruthy();
    expect(card.querySelector(".dc-label").textContent).toBe("Match day");
    expect(val(card)).toBe("Plan not started");
    expect(meta(card)).toBe("Seyjan and Milo haven't replied. They're counted in until you mark them out.");
    expect(screen.queryByText("Coach only")).toBeNull();
    expect(screen.queryByText("Kick-off 09:00")).toBeNull();
    expect(document.querySelector(".stages")).toBeNull();
    expect(screen.queryByRole("button", { name: /Open the plan|Kick off/ })).toBeNull();
  });

  it("tapping the card opens the planner takeover", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture()] })) });
    const { container } = render(<App />);
    fireEvent.click(await openCard(container));
    expect(await screen.findByRole("button", { name: "Close" })).toBeTruthy();
    expect(document.querySelector(".mdp")).toBeTruthy();
  });

  it("one reply outstanding: a singular no-reply line", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture({ availability: { p1: { status: "in", by: "Coach", at: 1 } } })] })) });
    const { container } = render(<App />);
    const card = await openCard(container);
    expect(meta(card)).toBe("Milo hasn't replied. They're counted in until you mark them out.");
  });

  it("everyone replied: the meta line is the in/out tally", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture({ availability: { p1: { status: "in", by: "Coach", at: 1 }, p2: { status: "out", reason: "Sick", by: "Coach", at: 1 } } })] })) });
    const { container } = render(<App />);
    const card = await openCard(container);
    expect(meta(card)).toBe("1 in · 1 out");
    expect(screen.queryByText(/replied\. They're counted in/)).toBeNull();
  });

  it("a no-reply player the coach marked OUT in the planner is counted out", async () => {
    const f = fixture({
      availability: { p1: { status: "in", by: "Coach", at: 1 } }, // Milo: no reply
      plan: { subTimes: [], assignments: [], overrides: { p2: "out" }, updatedAt: 1 }
    });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [f] })) });
    const { container } = render(<App />);
    const card = await openCard(container);
    expect(meta(card)).toBe("1 in · 1 out");
  });

  it("a no-reply player the coach marked IN in the planner is counted in", async () => {
    const f = fixture({
      availability: { p1: { status: "in", by: "Coach", at: 1 } }, // Milo: no reply
      plan: { subTimes: [], assignments: [], overrides: { p2: "in" }, updatedAt: 1 }
    });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [f] })) });
    const { container } = render(<App />);
    const card = await openCard(container);
    expect(meta(card)).toBe("2 in · 0 out");
  });

  it("an override on one player leaves the other no-reply player named", async () => {
    const f = fixture({ plan: { subTimes: [], assignments: [], overrides: { p1: "in" }, updatedAt: 1 } }); // nobody RSVP'd
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [f] })) });
    const { container } = render(<App />);
    const card = await openCard(container);
    expect(meta(card)).toBe("Milo hasn't replied. They're counted in until you mark them out.");
  });

  it("half-filled plan: 'Gaps to fill'", async () => {
    const data = makeData({ players: four, fixtures: [fixture({ plan: { subTimes: [], assignments: [{ r0c0: "p1" }, {}], updatedAt: 1 } })] });
    data.team.matchFormat = u7;
    storage.get.mockResolvedValue({ value: JSON.stringify(data) });
    const { container } = render(<App />);
    expect(val(await openCard(container))).toBe("Gaps to fill");
  });

  it("complete plan: 'Lineup set' with the block count", async () => {
    // 4v4, no keeper, 2 halves and no extra subs -> 2 blocks, 4 spots each.
    const data = makeData({ players: four, fixtures: [fixture({ plan: { subTimes: [], assignments: [fullBlock, fullBlock], updatedAt: 1 } })] });
    data.team.matchFormat = u7;
    storage.get.mockResolvedValue({ value: JSON.stringify(data) });
    const { container } = render(<App />);
    expect(val(await openCard(container))).toBe("Lineup set · 2 blocks");
  });

  it("game day with a saved record: 'Record saved'", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture({ dateISO: isoLocal(new Date()), record: { savedAt: 1, savedBy: "Coach", minutes: [{ pid: "p1", min: 30 }] } })] })) });
    const { container } = render(<App />);
    expect(val(await openCard(container))).toBe("Record saved");
  });

  it("a played game has no Match day card, even for the coach", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture({ status: "played", dateISO: daysFromNow(-7), us: 2, them: 1 })] })) });
    const { container } = render(<App />);
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(container.querySelector(".mrow"));
    await waitFor(() => expect(headerTitle()).toBe("Round 3"));
    expect(screen.queryByRole("button", { name: "Match day" })).toBeNull();
  });

  it("parents never see the Match day card, but get the Live lineup link once a plan exists", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture({ plan: { subTimes: [], assignments: [{ r0c0: "p1" }, {}], updatedAt: 1 } })] })) });
    const { container } = render(<App />);
    await waitForLoaded(); // stay in view mode
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(container.querySelector(".mrow"));
    const link = await screen.findByText("Live lineup");
    expect(link.closest(".linkcard")).toBeTruthy();
    expect(screen.getByText("See who's on and when")).toBeTruthy();
    expect(screen.queryByText("Match day")).toBeNull();
    expect(screen.queryByText("Coach only")).toBeNull();
    fireEvent.click(link);
    expect(await screen.findByRole("button", { name: "Close" })).toBeTruthy(); // the read-only planner view
  });

  // A parent with the live lineup open follows the game: the dashboard
  // re-fetches the plan while it is open (lib/liveGame followPlans).
  describe("following a live game", () => {
    const plan = { subTimes: [], assignments: [{ r0c0: "p1" }, {}], timer: { running: false, elapsed: 300, anchorTs: null }, score: { us: 0, them: 0 }, updatedAt: 1 };
    const dataCalls = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/data")).length;
    const freshOf = (doc, score) => ({ ...doc, team: { ...doc.team, name: "RENAMED" }, fixtures: [{ ...doc.fixtures[0], plan: { ...plan, score, updatedAt: 2 } }] });
    const notData = { ok: false, json: async () => ({}) };
    const serve = (doc, score) => {
      const fresh = freshOf(doc, score);
      fetch.mockImplementation(async (url) => (String(url).includes("/api/data") ? { ok: true, json: async () => fresh } : notData));
    };
    // team: the team the page loaded, as the server named it (lib/clientStorage).
    const openLive = async (doc, team) => {
      storage.get.mockResolvedValue({ value: JSON.stringify(doc), ...(team ? { team } : {}) });
      const { container } = render(<App />);
      await waitForLoaded();
      signInAs(parentOf([], [])); // a parent: only a signed-in one follows the game
      fireEvent.click(screen.getByText("Results"));
      fireEvent.click(container.querySelector(".mrow"));
      fireEvent.click(await screen.findByText("Live lineup"));
    };

    it("keeps refreshing every 15 seconds while it is on screen, not while the page is hidden or after it closes", async () => {
      // The refresh runs on the test's clock. Date stays on it too, so "today"
      // is still the one pinned at the top of the file, and it is put back
      // exactly as it was afterwards: useRealTimers would unpin it for every
      // test after this one.
      const today = Date.now();
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      const hide = (hidden) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
      try {
        const doc = makeData({ players, fixtures: [fixture({ plan })] });
        serve(doc, { us: 1, them: 0 });
        await openLive(doc);
        expect(await screen.findByLabelText(/^Score: .* 1, .* 0$/)).toBeTruthy();
        expect(dataCalls()).toBe(1);
        serve(doc, { us: 2, them: 0 });
        await act(async () => { vi.advanceTimersByTime(15000); });
        expect(await screen.findByLabelText(/^Score: .* 2, .* 0$/)).toBeTruthy();
        expect(dataCalls()).toBe(2);
        hide(true);
        await act(async () => { vi.advanceTimersByTime(15000); });
        expect(dataCalls()).toBe(2);
        hide(false);
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        await act(async () => { vi.advanceTimersByTime(30000); });
        expect(dataCalls()).toBe(2);
      } finally {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(today);
        delete document.visibilityState;
      }
    });

    it("an answer for another team is never taken: another tab may have switched teams", async () => {
      // This page loaded team "a". Another tab has since opened team "b" (My
      // teams sets the browser's team cookie), so the refresh answers with
      // team b's document: none of its players, squads or plans may join
      // this page's.
      const doc = makeData({ players, fixtures: [fixture({ plan })] });
      const other = {
        ...makeData({ team: { name: "Other FC" }, players: [{ id: "q1", name: "Zara Quinn", number: 4, position: "MID" }], fixtures: [fixture({ id: "g7", opponent: "Souths" })] }),
        competitionSquads: { k3x9: ["q1"] }
      };
      let team = "b";
      fetch.mockImplementation(async (url) => {
        if (!String(url).includes("/api/data")) return notData;
        const body = team === "a" ? freshOf(doc, { us: 3, them: 0 }) : other;
        return { ok: true, headers: new Headers({ "X-Team-Slug": team }), json: async () => body };
      });
      const bench = () => screen.getByText("Bench:").parentElement.textContent;
      await openLive(doc, "a");
      await waitFor(() => expect(dataCalls()).toBe(1));
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(bench()).toBe("Bench: Milo");
      expect(screen.getByLabelText(/^Score: .* 0, .* 0$/)).toBeTruthy();
      team = "a"; // the browser is back on this page's team
      document.dispatchEvent(new Event("visibilitychange"));
      expect(await screen.findByLabelText(/^Score: .* 3, .* 0$/)).toBeTruthy();
      expect(bench()).toBe("Bench: Milo");
    });

    it("an older answer never replaces a newer one, and a failed one changes nothing", async () => {
      const doc = makeData({ players, fixtures: [fixture({ plan })] });
      let release;
      const slow = new Promise((r) => { release = r; });
      let n = 0;
      fetch.mockImplementation(async (url) => {
        if (!String(url).includes("/api/data")) return notData;
        n += 1;
        if (n === 1) { await slow; return { ok: true, json: async () => freshOf(doc, { us: 1, them: 0 }) }; } // opened on a weak signal
        if (n === 2) return { ok: true, json: async () => freshOf(doc, { us: 2, them: 0 }) };
        return { ok: false, json: async () => ({ error: "nope" }) };
      });
      await openLive(doc);
      document.dispatchEvent(new Event("visibilitychange")); // the second request answers first
      expect(await screen.findByLabelText(/^Score: .* 2, .* 0$/)).toBeTruthy();
      await act(async () => { release(); await new Promise((r) => setTimeout(r, 20)); });
      expect(screen.getByLabelText(/^Score: .* 2, .* 0$/)).toBeTruthy(); // the late 1-0 was dropped
      document.dispatchEvent(new Event("visibilitychange")); // this one fails
      await waitFor(() => expect(dataCalls()).toBe(3));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByLabelText(/^Score: .* 2, .* 0$/)).toBeTruthy();
    });

    it("re-fetches the plan when the view opens and when they come back to the page, and stops when it closes", async () => {
      const doc = makeData({ players, fixtures: [fixture({ plan })] });
      storage.get.mockResolvedValue({ value: JSON.stringify(doc) });
      serve(doc, { us: 2, them: 1 });
      const { container } = render(<App />);
      await waitForLoaded();
      signInAs(parentOf([], []));
      fireEvent.click(screen.getByText("Results"));
      fireEvent.click(container.querySelector(".mrow"));
      expect(dataCalls()).toBe(0); // nothing while the live lineup is closed
      fireEvent.click(await screen.findByText("Live lineup"));
      // The score they loaded with was 0-0; the coach has logged three goals since.
      expect(await screen.findByLabelText(/^Score: .* 2, .* 1$/)).toBeTruthy();
      expect(dataCalls()).toBe(1);
      expect(fetch.mock.calls.find((c) => String(c[0]).includes("/api/data"))[1]).toEqual({ cache: "no-store" });
      // Only the plan is taken: the rest of their screen is left alone.
      expect(screen.queryByText(/RENAMED/i)).toBeNull();
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() => expect(dataCalls()).toBe(2));
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => setTimeout(r, 50));
      expect(dataCalls()).toBe(2);
    });

    it("never refreshes a coach's planner from the server", async () => {
      const doc = makeData({ players, fixtures: [fixture({ plan })] });
      storage.get.mockResolvedValue({ value: JSON.stringify(doc) });
      serve(doc, { us: 2, them: 1 });
      const { container } = render(<App />);
      const card = await openCard(container);
      fireEvent.click(card);
      expect(await screen.findByRole("button", { name: "Close" })).toBeTruthy();
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => setTimeout(r, 50));
      expect(dataCalls()).toBe(0);
    });
  });

  it("parents get no link at all when there is no plan yet", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ players, fixtures: [fixture()] })) });
    const { container } = render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(container.querySelector(".mrow"));
    await waitFor(() => expect(headerTitle()).toBe("Round 3"));
    expect(screen.queryByText("Live lineup")).toBeNull();
    expect(screen.queryByText("Match day")).toBeNull();
  });
});

describe("Settings — parents can see", () => {
  it("toggles a switch, POSTs only parentsSee to /api/team-settings and flips aria-checked", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(await screen.findByText("Parents can see")).toBeTruthy();
    // Three groups, five switches, defaults applied.
    expect(screen.getByText("Before kick-off")).toBeTruthy();
    expect(screen.getByText("During the game")).toBeTruthy();
    expect(screen.getByText("After the game")).toBeTruthy();
    const sw = screen.getByRole("switch", { name: "Lineup and sub plan before kick-off" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "Live score and clock" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(sw);
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    const body = bodyOf("/api/team-settings");
    // The switch flipped, alone: the server keeps the others as stored.
    expect(body.parentsSee).toEqual({ planBeforeKickoff: true });
    expect(body.matchFormat).toBeUndefined();
    expect(body.rules).toBeUndefined();
    await waitFor(() => expect(screen.getByRole("switch", { name: "Lineup and sub plan before kick-off" }).getAttribute("aria-checked")).toBe("true"));
    // No whole-document write for this.
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("reverts the switch and shows an inline error when the save fails", async () => {
    // Default harness fetch: everything fails.
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const sw = await screen.findByRole("switch", { name: "Lineup and sub plan before kick-off" });
    fireEvent.click(sw);
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Lineup and sub plan before kick-off" }).getAttribute("aria-checked")).toBe("false");
  });
});

describe("Settings — Team staff", () => {
  it("stops offering staff rows at twenty, as Club admin does", async () => {
    const coaches = Array.from({ length: 19 }, (_, k) => ({ role: "Coach", name: `Coach ${k + 1}`, mobile: "", email: "", photo: "" }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: { ...makeData().team, staff: coaches } })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Add staff member" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Add staff member" })).toBeNull());
  });
});

describe("Settings — team details draft survives the settings cards", () => {
  const teamNameInput = () => screen.getByDisplayValue(/Test FC|Renamed FC/);

  it("an unsaved Team name edit is kept when a parents-see switch is flipped, and Save merges it over the live team", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Parents can see");
    fireEvent.change(teamNameInput(), { target: { value: "Renamed FC" } });
    expect(screen.getByDisplayValue("Renamed FC")).toBeTruthy();

    fireEvent.click(screen.getByRole("switch", { name: "Lineup and sub plan before kick-off" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Lineup and sub plan before kick-off" }).getAttribute("aria-checked")).toBe("true"));
    // The draft edit is still there after the narrow-route patch landed.
    expect(screen.getByDisplayValue("Renamed FC")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save team details" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.team.name).toBe("Renamed FC");
    // The narrow-route field keeps the value the card just saved, not a stale copy.
    expect(saved.team.parentsSee.planBeforeKickoff).toBe(true);
    // The save says it changes the name alone: the card saved its own.
    expect(saved.teamChanged).toEqual(["name"]);
    expect(screen.getByDisplayValue("Renamed FC")).toBeTruthy();
  });

  it("an unsaved Team name edit is kept when a format chip or a rule switch is used", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
    fireEvent.change(teamNameInput(), { target: { value: "Renamed FC" } });

    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    await screen.findByText("Saved");
    expect(screen.getByDisplayValue("Renamed FC")).toBeTruthy();

    const sw = screen.getByRole("switch", { name: "Keeper changes only at the break" });
    fireEvent.click(sw);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Keeper changes only at the break" }).getAttribute("aria-checked")).toBe("false"));
    expect(screen.getByDisplayValue("Renamed FC")).toBeTruthy();
    expect(storage.set).not.toHaveBeenCalled();
  });
});

// A whole-document save says which of the team's details it changes
// (teamChanged). The server takes only those from it and keeps the rest as
// stored, so this page doesn't put back what another coach has changed since
// it loaded (lib/protect.js).
describe("Saves say which of the team's details they change", () => {
  it("a save that doesn't touch the team (a new fixture) says it changes none of them", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(await screen.findByText("Add fixture"));
    fireEvent.click(await screen.findByRole("button", { name: "Away" }));
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.fixtures.some((x) => x.homeAway === "A")).toBe(true);
    expect(saved.teamChanged).toEqual([]);
    // Nor the team's knowledge: the documents stored stay as they are.
    expect(saved.docChanged).toEqual(["fixtures"]);
  });

  it("a document added in Team knowledge says it changes the knowledge, and none of the team's details", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ knowledge: [{ id: "k1", name: "Club by-laws", text: "x", chars: 1 }] })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByPlaceholderText("Document name"), { target: { value: "Ground map" } });
    fireEvent.change(screen.getByPlaceholderText("Paste the text…"), { target: { value: "Gate 2, field 4." } });
    fireEvent.click(screen.getByRole("button", { name: "Add document" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.knowledge.map((d) => d.name)).toEqual(["Club by-laws", "Ground map"]);
    expect(saved.docChanged).toEqual(["knowledge"]);
    expect(saved.teamChanged).toEqual([]);
  });

  it("a failed save undoes only its own change: two out at once that both fail leave the page as stored, and the name saves again", async () => {
    // Each save waits until the test answers it.
    const out = [];
    storage.set.mockImplementation(() => new Promise((resolve, reject) => out.push({ resolve, reject })));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    // Save A: the team renamed.
    fireEvent.change(screen.getByDisplayValue("Test FC"), { target: { value: "Renamed FC" } });
    fireEvent.click(screen.getByRole("button", { name: "Save team details" }));
    await waitFor(() => expect(out).toHaveLength(1));
    // Save B, while A is out: a document pasted in Team knowledge.
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByPlaceholderText("Document name"), { target: { value: "Ground map" } });
    fireEvent.change(screen.getByPlaceholderText("Paste the text…"), { target: { value: "Gate 2, field 4." } });
    fireEvent.click(screen.getByRole("button", { name: "Add document" }));
    await waitFor(() => expect(out).toHaveLength(2));
    expect(JSON.parse(storage.set.mock.calls[1][1]).teamChanged).toEqual([]);
    // Both fail, in the order they were sent.
    await act(async () => { out[0].reject(new Error("offline")); });
    await act(async () => { out[1].reject(new Error("offline")); });
    // The page shows what is stored: the name as it was, and no new document.
    await waitFor(() => expect(screen.getByDisplayValue("Test FC")).toBeTruthy());
    expect(screen.queryByDisplayValue("Renamed FC")).toBeNull();
    expect(screen.queryByText("Ground map")).toBeNull();
    // So renaming again is a change, and saving sends it.
    fireEvent.change(screen.getByDisplayValue("Test FC"), { target: { value: "Renamed FC" } });
    fireEvent.click(screen.getByRole("button", { name: "Save team details" }));
    await waitFor(() => expect(out).toHaveLength(3));
    const third = JSON.parse(storage.set.mock.calls[2][1]);
    expect(third.team.name).toBe("Renamed FC");
    expect(third.teamChanged).toEqual(["name"]);
    await act(async () => { out[2].resolve({ ok: true }); });
  });

  it("a failed save leaves what another save changed while it was out", async () => {
    const out = [];
    storage.set.mockImplementation(() => new Promise((resolve, reject) => out.push({ resolve, reject })));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.change(screen.getByDisplayValue("Test FC"), { target: { value: "Renamed FC" } });
    fireEvent.click(screen.getByRole("button", { name: "Save team details" }));
    await waitFor(() => expect(out).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByPlaceholderText("Document name"), { target: { value: "Ground map" } });
    fireEvent.change(screen.getByPlaceholderText("Paste the text…"), { target: { value: "Gate 2, field 4." } });
    fireEvent.click(screen.getByRole("button", { name: "Add document" }));
    await waitFor(() => expect(out).toHaveLength(2));
    // The paste goes through; the rename fails after it.
    await act(async () => { out[1].resolve({ ok: true }); });
    await act(async () => { out[0].reject(new Error("offline")); });
    await waitFor(() => expect(screen.getByDisplayValue("Test FC")).toBeTruthy());
    expect(screen.getByText("Ground map")).toBeTruthy();
  });

  it("Save team details says it changes the details edited, and only those", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.change(screen.getByDisplayValue("Div 1"), { target: { value: "Div 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save team details" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.team.division).toBe("Div 2");
    expect(saved.teamChanged).toEqual(["division"]);
  });

  it("Clear everything says it changes the team's name alone", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Clear everything & start fresh" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, clear everything" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.team.name).toBe("Your Team Name");
    expect(saved.teamChanged).toEqual(["name"]);
  });
});

describe("Settings — match format number fields", () => {
  const fieldInput = (label) => screen.getByText(label).parentElement.querySelector("input");
  const settle = () => new Promise((r) => setTimeout(r, 800));

  it("typing a partial value sends nothing until the field is left, then clamps to the server's bounds", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // U8 -> 40 minutes
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
    const inp = fieldInput("Game length (minutes)");
    expect(inp.value).toBe("40");
    fireEvent.focus(inp);
    fireEvent.change(inp, { target: { value: "5" } }); // on the way to "50"
    await settle();
    expect(callTo("/api/team-settings")).toBeUndefined();
    expect(inp.value).toBe("5"); // never rewritten under the cursor
    fireEvent.change(inp, { target: { value: "50" } });
    fireEvent.blur(inp);
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings").matchFormat.gameLength).toBe(50);
    await screen.findByText("Saved");
    expect(inp.value).toBe("50");
  });

  it("leaving the field on an out-of-range value clamps it client-side; Enter commits", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
    const inp = fieldInput("Sub interval (minutes)");
    expect(inp.value).toBe("10");
    fireEvent.focus(inp);
    fireEvent.change(inp, { target: { value: "1" } });
    fireEvent.keyDown(inp, { key: "Enter" });
    fireEvent.blur(inp); // jsdom's blur() doesn't dispatch the event
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings").matchFormat.subInterval).toBe(2);
    await waitFor(() => expect(inp.value).toBe("2"));
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("clearing the field and leaving it keeps the previous value and saves nothing", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
    const inp = fieldInput("Game length (minutes)");
    fireEvent.focus(inp);
    fireEvent.change(inp, { target: { value: "" } });
    await settle();
    expect(inp.value).toBe("");
    fireEvent.blur(inp);
    await settle();
    expect(callTo("/api/team-settings")).toBeUndefined();
    expect(inp.value).toBe("40");
  });
});

describe("Settings — match format autosave", () => {
  it("tapping 9v9 saves the size with a keeper, and shows the shape the team gets for it", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // U8 -> 7v7 default
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(await screen.findByText("Match format")).toBeTruthy();
    expect(screen.getByRole("button", { name: "7v7" }).className).toContain("act");
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    // No shape is sent: the team keeps its own where it fits, else the server
    // gives it the first that does.
    expect(bodyOf("/api/team-settings")).toEqual({ matchFormat: { playersOnField: 9, hasGK: true } });
    expect(await screen.findByText("Saved")).toBeTruthy();
    // Home shape chips follow the new outfield count, current shape active, others carry a call when there is one.
    expect(screen.getByRole("button", { name: "3-3-2" }).className).toContain("act");
    expect(screen.getByRole("button", { name: "2-4-2 · Step up" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "3-2-3 · Push up" })).toBeTruthy();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("offers 4v4, 5v5, 6v6, 7v7, 9v9 and 11v11; tapping 5v5 saves it with a keeper and shows a 1-2-1 shape", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // U8 -> 7v7 default
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const card = (await screen.findByText("Match format")).closest(".card");
    const sizes = [...card.querySelectorAll(".chips .chip")].map((b) => b.textContent);
    expect(sizes).toEqual(["4v4", "5v5", "6v6", "7v7", "9v9", "11v11"]);
    fireEvent.click(screen.getByRole("button", { name: "5v5" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    const body = bodyOf("/api/team-settings");
    expect(body.matchFormat).toEqual({ playersOnField: 5, hasGK: true });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "5v5" }).className).toContain("act");
    // Home shape chips now list the four-outfield presets.
    expect(screen.getByRole("button", { name: "1-2-1" }).className).toContain("act");
    expect(screen.getByRole("button", { name: /^2-2/ })).toBeTruthy();
    // Keeper off keeps five on the pitch and moves to a five-outfield shape:
    // only the keeper is sent.
    fireEvent.click(screen.getByRole("switch", { name: "Keeper" }));
    const lastBody = () => JSON.parse(fetch.mock.calls.filter((c) => String(c[0]).includes("/api/team-settings")).at(-1)[1].body);
    await waitFor(() => expect(lastBody().matchFormat).toEqual({ hasGK: false }), { timeout: 2500 });
    expect(screen.getByRole("button", { name: "5v5" }).className).toContain("act");
    await waitFor(() => expect(screen.getByRole("button", { name: "2-2-1" }).className).toContain("act"));
    // 6v6 (the over-35s format) comes with a keeper and five outfield, so the
    // shape stays.
    fireEvent.click(screen.getByRole("button", { name: "6v6" }));
    await waitFor(() => expect(lastBody().matchFormat).toEqual({ playersOnField: 6, hasGK: true }), { timeout: 2500 });
    expect(screen.getByRole("button", { name: "6v6" }).className).toContain("act");
    await waitFor(() => expect(screen.getByRole("button", { name: "2-2-1" }).className).toContain("act"));
  });

  it("a page opened earlier sends only the field changed, and shows another coach's game length once saved", async () => {
    // Another coach has made the games 50 minutes since this page loaded (40).
    stubNarrowRoutes({ ...makeData().team, matchFormat: { gameLength: 50, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 } });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const length = () => screen.getByText("Game length (minutes)").closest(".field").querySelector("input").value;
    await screen.findByText("Match format");
    expect(length()).toBe("40");
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings")).toEqual({ matchFormat: { periods: 4 } });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(length()).toBe("50");
    expect(screen.getByRole("button", { name: "4 quarters" }).className).toContain("sel");
  });

  it("a page opened earlier, tapping the size another coach has already set, keeps the shape they picked", async () => {
    // Another coach has since moved the team to 9v9 and picked 2-4-2.
    stubNarrowRoutes({ ...makeData().team, matchFormat: { gameLength: 40, periods: 2, playersOnField: 9, hasGK: true, formation: "2-4-2", subInterval: 10 } });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // 7v7 on this page
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings")).toEqual({ matchFormat: { playersOnField: 9, hasGK: true } });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "2-4-2" }).className).toContain("act");
  });

  it("a page opened earlier, switching the keeper off as another coach has, keeps the shape they picked", async () => {
    // Another coach has since switched the keeper off and picked 3-3-1 for the seven outfield.
    stubNarrowRoutes({ ...makeData().team, matchFormat: { gameLength: 40, periods: 2, playersOnField: 7, hasGK: false, formation: "3-3-1", subInterval: 10 } });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // keeper on, 2-3-1, on this page
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
    fireEvent.click(screen.getByRole("switch", { name: "Keeper" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings")).toEqual({ matchFormat: { hasGK: false } });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "3-3-1" }).className).toContain("act");
  });

  it("a shape picked on a page opened earlier, for a size the team no longer plays, isn't kept, and the card says so", async () => {
    // Another coach has since moved the team to 9v9 and picked 2-4-2.
    stubNarrowRoutes({ ...makeData().team, matchFormat: { gameLength: 40, periods: 2, playersOnField: 9, hasGK: true, formation: "2-4-2", subInterval: 10 } });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // 7v7, 2-3-1, on this page
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Home shape");
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings")).toEqual({ matchFormat: { formation: "3-2-1" } });
    expect(await screen.findByText("That shape doesn't fit 9v9, which is what the team now plays. Pick one below.")).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.getByRole("button", { name: "9v9" }).className).toContain("act");
    expect(screen.getByRole("button", { name: "2-4-2" }).className).toContain("act");
  });

  it("tapping a home-shape chip saves the new formation", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) }); // 7v7, 2-3-1 default
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Home shape");
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy(), { timeout: 2500 });
    expect(bodyOf("/api/team-settings").matchFormat.formation).toBe("3-2-1");
    await waitFor(() => expect(screen.getByRole("button", { name: "3-2-1" }).className).toContain("act"));
  });
});

// One save is out at a time, and its answer never undoes a choice made since.
// Every save here is held open until the test lets it go (or fails it).
describe("Settings — match format, a choice made while a save is out", () => {
  // gates: one per save, to answer or fail it. kept: what the stand-in server
  // keeps, in the order the saves are answered. read: answers the page has read.
  // The stand-in keeps the format as the real route does: the fields a save
  // sends, over the format it keeps (at first the U8 team's own), answered
  // whole. answer(differ) keeps something else, as a server could.
  let gates, kept, read, server;
  const holdSaves = () => {
    gates = []; kept = []; read = 0; server = sanitizeMatchFormat({}, "U8");
    fetch.mockImplementation((url, init) => {
      if (!String(url).includes("/api/team-settings")) return Promise.resolve({ ok: false, json: async () => ({}) });
      const body = JSON.parse(init.body);
      return new Promise((resolve) => gates.push({
        answer: (differ = (mf) => mf) => {
          // As the route: a shape sent that doesn't fit leaves the kept one, where that fits.
          const sentFmt = body.matchFormat, was = server;
          let fmt = sanitizeMatchFormat({ ...was, ...sentFmt }, "U8");
          const outfield = fmt.playersOnField - (fmt.hasGK ? 1 : 0);
          if ("formation" in sentFmt && fmt.formation !== sentFmt.formation && formationFits(was.formation, outfield)) fmt = { ...fmt, formation: was.formation };
          server = differ(fmt);
          kept.push(server);
          const team = { matchFormat: server };
          resolve({ ok: true, json: async () => { read += 1; return { ok: true, team }; } });
        },
        fail: () => resolve({ ok: false, status: 500, json: async () => { read += 1; return {}; } })
      }));
    });
  };
  // Waits until the page has read n answers, then lets it draw.
  const answered = async (n) => { await waitFor(() => expect(read).toBe(n)); await act(async () => {}); };
  const back = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.queryByText("Match format")).toBeNull());
  };
  const reopen = async () => { await openSettings(); await screen.findByText("Match format"); };
  const sent = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/team-settings")).map((c) => JSON.parse(c[1].body).matchFormat);
  const lit = (name) => screen.getByRole("button", { name }).className.split(" ").some((c) => c === "act" || c === "sel");
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const openFormat = async (doc = makeData()) => {
    holdSaves();
    storage.get.mockResolvedValue({ value: JSON.stringify(doc) }); // U8: 7v7, 2-3-1, 2 halves, 40 minutes
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Match format");
  };
  // 9v9 is tapped and its save is out; then 4 quarters is tapped.
  const twoChoices = async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    const at = performance.now(); // the page's clock is set to a fixed day: this one runs
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
    return at; // when the newer choice was made: its half second runs from here
  };

  it("the answer leaves the newer choice on the screen, says nothing yet, and the newer choice goes next, alone", async () => {
    await twoChoices();
    // Not sent while the first is out, even once its own half second is up.
    await pause(700);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ playersOnField: 9, hasGK: true });
    expect(sent()[0].periods).toBeUndefined();
    await act(async () => { gates[0].answer(); });
    // The 9v9 answer still says 2 halves: the screen keeps 4 quarters, and "Saved" waits for it.
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect([lit("9v9"), lit("4 quarters"), lit("2 halves")]).toEqual([true, true, false]);
    expect(screen.queryByText("Saved")).toBeNull();
    // The server has 9v9: only the change made since goes.
    expect(sent()[1]).toEqual({ periods: 4 });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
    expect(sent()).toHaveLength(2);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("an answer with a newer choice waiting shows what another coach has changed, under the newer choice", async () => {
    await openFormat();
    server = { ...server, gameLength: 50 }; // another coach's, since this page loaded
    const length = () => screen.getByText("Game length (minutes)").closest(".field").querySelector("input").value;
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await act(async () => { gates[0].answer(); });
    await answered(1);
    expect(length()).toBe("50");
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
    expect(screen.queryByText("Saved")).toBeNull();
    // Left and opened again while the newer choice waits: the same.
    await back();
    await reopen();
    expect(length()).toBe("50");
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ periods: 4 });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(length()).toBe("50");
  });

  it("an answer does not send a newer choice before its own half second is up", async () => {
    const chosen = await twoChoices();
    await act(async () => { gates[0].answer(); });
    // Watched against the clock, not a fixed pause: on a slow machine the half
    // second can be up by the time the answer is in, and then it may go.
    while (performance.now() - chosen < 400) {
      expect(sent(), `${Math.round(performance.now() - chosen)}ms after the newer choice`).toHaveLength(1);
      await pause(20);
    }
    expect(screen.queryByText("Saved")).toBeNull();
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ periods: 4 });
  });

  it("a save that fails with a newer choice waiting says nothing and undoes nothing: the newer choice is tried", async () => {
    await twoChoices();
    await pause(700);
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
    expect(sent()[1]).toMatchObject({ playersOnField: 9, periods: 4 });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
  });

  it("a save that fails with nothing waiting puts back the last format the server kept, and says so", async () => {
    await twoChoices();
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 9v9 with 2 halves is kept
    await waitFor(() => expect(sent()).toHaveLength(2));
    await act(async () => { gates[1].fail(); }); // 4 quarters is not
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([lit("9v9"), lit("2 halves"), lit("4 quarters")]).toEqual([true, true, false]);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("leaving Team settings with a save out and a newer choice waiting still saves the newer choice", async () => {
    await twoChoices();
    await back();
    expect(sent()).toHaveLength(1);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ periods: 4 });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    // Back in Team settings, the card shows what was saved: the page's own copy, not the card's.
    await reopen();
    expect([lit("9v9"), lit("4 quarters")]).toEqual([true, true]);
  });

  it("leaving inside the half second after a change sends it at once", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await back();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ playersOnField: 9 });
    await pause(700);
    expect(sent()).toHaveLength(1);
  });

  it("opened again with a save out, the card shows the newest choice, joins the same queue and hears its answers", async () => {
    await twoChoices(); // 9v9 out, 4 quarters waiting
    await back();
    await reopen();
    // Not the format the page held when the card was drawn (7v7, 2 halves): the newest choice.
    expect([lit("9v9"), lit("4 quarters"), lit("7v7")]).toEqual([true, true, false]);
    fireEvent.click(screen.getByRole("button", { name: "3 thirds" }));
    await pause(700);
    // Still one save out at a time, across both cards.
    expect(sent()).toHaveLength(1);
    await act(async () => { gates[0].answer(); });
    await answered(1);
    expect(screen.queryByText("Saved")).toBeNull();
    await waitFor(() => expect(sent()).toHaveLength(2));
    // 4 quarters was overtaken by 3 thirds before it went: only the newest goes.
    expect(sent()[1]).toEqual({ periods: 3 });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect([lit("9v9"), lit("3 thirds")]).toEqual([true, true]);
    // The server's last word is what the screen shows.
    expect(kept.at(-1)).toMatchObject({ playersOnField: 9, periods: 3 });
    expect(sent()).toHaveLength(2);
  });

  it("an answer that lands while Team settings is closed is shown when it is opened again", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await back();
    await act(async () => { gates[0].answer(); });
    await answered(1);
    await reopen();
    expect([lit("9v9"), lit("7v7")]).toEqual([true, false]);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("a kept answer reaches the page even when a failure follows: opened again, the card shows what the server kept", async () => {
    await twoChoices();
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 9v9 with 2 halves is kept
    await waitFor(() => expect(sent()).toHaveLength(2));
    await act(async () => { gates[1].fail(); }); // 4 quarters is not
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    await back();
    await reopen();
    expect([lit("9v9"), lit("2 halves"), lit("4 quarters")]).toEqual([true, true, false]);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
  });

  it("shows the format the server kept when it differs from the one sent", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer((mf) => ({ ...mf, periods: 4 })); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect([lit("9v9"), lit("4 quarters"), lit("2 halves")]).toEqual([true, true, false]);
  });

  it("with three choices made while a save is out, only the newest goes next", async () => {
    await twoChoices();
    fireEvent.click(screen.getByRole("button", { name: "3 thirds" }));
    await pause(700);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ periods: 3 });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    await pause(700);
    expect(sent()).toHaveLength(2);
    expect([lit("9v9"), lit("3 thirds")]).toEqual([true, true]);
  });

  it("a save that fails with a newer choice waiting sends its fields with that one", async () => {
    await twoChoices();
    await pause(700);
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({ playersOnField: 9, hasGK: true, periods: 4 });
  });

  it("one choice whose save fails goes back to the format the card opened with, and says so", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([lit("7v7"), lit("9v9")]).toEqual([true, false]);
  });

  // A shape, then a size or the keeper: the shape is put off the card (it has
  // no room in the new size), so it isn't sent, and nothing says it wasn't kept.
  const noShapeNote = () => expect(screen.queryByText(/That shape/)).toBeNull();

  it("a shape and then a size picked inside the half second go as the size alone, and the card says Saved", async () => {
    await openFormat(); // 7v7, 2-3-1
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    expect(sent()[0]).toEqual({ playersOnField: 9, hasGK: true });
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect([lit("9v9"), lit("3-3-2")]).toEqual([true, true]);
  });

  it("a shape and then the keeper switched off go as the keeper alone, and the card says Saved", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    fireEvent.click(screen.getByRole("switch", { name: "Keeper" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    expect(sent()[0]).toEqual({ hasGK: false });
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
  });

  it("a shape whose save fails while a size waits isn't sent again with the size", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await pause(700);
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playersOnField: 9, hasGK: true });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect([lit("9v9"), lit("3-3-2")]).toEqual([true, true]);
  });

  it("a shape and then a size picked while another save is out go as the size alone", async () => {
    await openFormat();
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await pause(700);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playersOnField: 9, hasGK: true });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
  });

  it("a shape that didn't fit another coach's size, followed by a size of this coach's own, ends in Saved, not a note about the old size", async () => {
    await openFormat(); // this page: 7v7
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" }; // another coach's, since this page loaded
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "11v11" }));
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 3-2-1 isn't kept: the team plays 9v9
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playersOnField: 11, hasGK: true });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect([lit("11v11"), lit("9v9")]).toEqual([true, false]);
  });

  it("a shape not kept is said of the size the team plays at the last answer", async () => {
    await openFormat();
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await pause(700);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    // Before the last answer, another coach puts the team back to 9v9 with no keeper.
    await act(async () => { gates[1].answer((mf) => ({ ...mf, hasGK: false, formation: "3-3-3" })); });
    expect(await screen.findByText("That shape doesn't fit 9v9 with no keeper, which is what the team now plays. Pick one below.")).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("a shape not kept, where the size changed again before the last answer to one it fits, says it wasn't saved", async () => {
    await openFormat();
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await pause(700);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    // Another coach puts the team back to 7v7, where 3-2-1 would fit.
    await act(async () => { gates[1].answer((mf) => ({ ...mf, playersOnField: 7, formation: "2-3-1" })); });
    expect(await screen.findByText("That shape wasn't saved: the team's size changed at the same time. Pick one below.")).toBeTruthy();
    expect(lit("2-3-1")).toBe(true);
  });

  // A shape this coach picked, then a size of their own with room for it:
  // the shape is their choice still. Not kept, it is said; not yet answered,
  // it goes with the size.
  const NOT_SAVED = "That shape wasn't saved: the team's size changed at the same time. Pick one below.";
  // This page: 7v7, 2-3-1. The server: 9v9, 2-4-2 (another coach's, since). 4
  // quarters is out, 3-2-1 waits; 4 quarters is answered, and the card shows
  // the team as it is, 9v9 with 2-4-2, while 3-2-1 goes.
  const shapeOutOnAStalePage = async () => {
    await openFormat();
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await pause(700);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ formation: "3-2-1" });
    expect([lit("9v9"), lit("2-4-2")]).toEqual([true, true]);
  };

  it("a shape not kept, then a size of this coach's own picked while it was out that has room for it, says it wasn't saved, not Saved", async () => {
    await shapeOutOnAStalePage();
    fireEvent.click(screen.getByRole("button", { name: "7v7" }));
    await pause(700);
    await act(async () => { gates[1].answer(); }); // 3-2-1 isn't kept: the team is 9v9 still
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ playersOnField: 7, hasGK: true });
    await act(async () => { gates[2].answer(); });
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    expect(kept.at(-1)).toMatchObject({ playersOnField: 7, formation: "2-3-1" });
    expect([lit("7v7"), lit("2-3-1")]).toEqual([true, true]);
  });

  it("a shape whose save fails, then a size of this coach's own that has room for it, goes again with the size and is kept", async () => {
    await shapeOutOnAStalePage();
    fireEvent.click(screen.getByRole("button", { name: "7v7" }));
    await pause(700);
    await act(async () => { gates[1].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ formation: "3-2-1", playersOnField: 7, hasGK: true });
    await act(async () => { gates[2].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect(kept.at(-1)).toMatchObject({ playersOnField: 7, formation: "3-2-1" });
    expect([lit("7v7"), lit("3-2-1")]).toEqual([true, true]);
  });

  it("a shape put off the card by an answer before it went, then a size of this coach's own that has room for it: they go together", async () => {
    await openFormat();
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    // Answered inside 3-2-1's half second: the card shows the team as it is.
    await act(async () => { gates[0].answer(); });
    await answered(1);
    expect([lit("9v9"), lit("2-4-2")]).toEqual([true, true]);
    fireEvent.click(screen.getByRole("button", { name: "7v7" }));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ formation: "3-2-1", playersOnField: 7, hasGK: true });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect([lit("7v7"), lit("3-2-1")]).toEqual([true, true]);
  });

  it("a shape not kept, then a size with a keeper picked while it was out that the shape still fits, says it wasn't saved", async () => {
    // This page: 4v4 with no keeper, 2-2. The server: 7v7 (the U8 team's own).
    await openFormat(makeData({ team: { ...makeData().team, matchFormat: sanitizeMatchFormat({ playersOnField: 4, hasGK: false, formation: "2-2" }, "U8") } }));
    fireEvent.click(screen.getByRole("button", { name: /^2-1-1/ }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    expect(sent()[0]).toEqual({ formation: "2-1-1" });
    fireEvent.click(screen.getByRole("button", { name: "5v5" })); // a keeper and four: 2-1-1 fits
    expect(lit(/^2-1-1/)).toBe(true);
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 2-1-1 isn't kept: the team plays 7v7
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playersOnField: 5, hasGK: true });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    expect(kept.at(-1)).toMatchObject({ playersOnField: 5, hasGK: true, formation: "1-2-1" });
  });

  // A shape not kept that the team has after all, at the last answer, is
  // saved: the card says so, not that it wasn't.
  it("a shape not kept, then a size whose first shape it is: the team has it, and the card says Saved", async () => {
    // This page: 4v4 with no keeper, 2-2. The server: 7v7 (the U8 team's own).
    await openFormat(makeData({ team: { ...makeData().team, matchFormat: sanitizeMatchFormat({ playersOnField: 4, hasGK: false, formation: "2-2" }, "U8") } }));
    fireEvent.click(screen.getByRole("button", { name: /^1-2-1/ }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "5v5" }));
    expect(lit(/^1-2-1/)).toBe(true);
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 1-2-1 isn't kept: the team plays 7v7
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playersOnField: 5, hasGK: true });
    // 5v5 with no shape: the team's 2-3-1 has no room, so it gets 5v5's first, 1-2-1.
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect(kept.at(-1)).toMatchObject({ playersOnField: 5, hasGK: true, formation: "1-2-1" });
    expect([lit("5v5"), lit(/^1-2-1/)]).toEqual([true, true]);
  });

  it("a shape not kept, then sizes of the coach's own ending on one whose first shape it is: Saved", async () => {
    // This page: 7v7 with 3-2-1. The server: 9v9 with 2-4-2 (another coach's, since).
    await openFormat(makeData({ team: { ...makeData().team, matchFormat: sanitizeMatchFormat({ playersOnField: 7, hasGK: true, formation: "3-2-1" }, "U8") } }));
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: /^2-3-1/ }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    fireEvent.click(screen.getByRole("button", { name: "7v7" }));
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 2-3-1 isn't kept: the team plays 9v9
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playersOnField: 7, hasGK: true });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect(kept.at(-1)).toMatchObject({ playersOnField: 7, formation: "2-3-1" });
    expect([lit("7v7"), lit(/^2-3-1/)]).toEqual([true, true]);
  });

  it("a shape not kept, which another coach gives the team before the last answer, says Saved", async () => {
    await openFormat();
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await pause(700);
    await act(async () => { gates[0].answer(); }); // 3-2-1 isn't kept: the team plays 9v9
    await waitFor(() => expect(sent()).toHaveLength(2));
    // Before the last answer, another coach puts the team on 7v7 with 3-2-1.
    await act(async () => { gates[1].answer((mf) => ({ ...mf, playersOnField: 7, formation: "3-2-1" })); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    noShapeNote();
    expect([lit("7v7"), lit(/^3-2-1/)]).toEqual([true, true]);
  });

  // The number boxes: what an answer shows is never sent back by a box the
  // coach only clicked into.
  const lengthBox = () => screen.getByText("Game length (minutes)").closest(".field").querySelector("input");

  it("an answer shown while the game length box has focus, with nothing typed, isn't sent back as the old number", async () => {
    await openFormat();
    server = { ...server, gameLength: 50 }; // another coach's, since this page loaded
    fireEvent.click(screen.getByRole("button", { name: "9v9" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    fireEvent.focus(lengthBox());
    await act(async () => { gates[0].answer(); });
    await answered(1);
    expect(lengthBox().value).toBe("50");
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ periods: 4 });
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(kept.at(-1).gameLength).toBe(50);
    expect(lengthBox().value).toBe("50");
  });

  it("the last answer shown under a focused game length box isn't sent back either", async () => {
    await openFormat();
    server = { ...server, gameLength: 50 };
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.focus(lengthBox());
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(lengthBox().value).toBe("50");
    fireEvent.blur(lengthBox());
    await pause(700);
    expect(sent()).toHaveLength(1);
  });

  it("text typed in the box stays while an answer lands; typed back to the number it began from, nothing is sent", async () => {
    await openFormat();
    server = { ...server, gameLength: 50 };
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "4" } });
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(lengthBox().value).toBe("4"); // the coach's, under the cursor
    // 40 was on the screen when the typing began, and it was the team's, not
    // a number of this coach's still being saved: back at it, they have
    // changed nothing, and another coach's 50 stays.
    fireEvent.change(lengthBox(), { target: { value: "40" } });
    fireEvent.blur(lengthBox());
    await pause(700);
    expect(sent()).toHaveLength(1);
    expect(lengthBox().value).toBe("50");
    expect(server.gameLength).toBe(50);
  });

  it("a slip typed and deleted while an answer brings another coach's number sends nothing, in either box", async () => {
    await openFormat(); // 40 minutes, a sub every 10
    server = { ...server, gameLength: 50, subInterval: 8 }; // another coach's, since this page loaded
    const subBox = () => screen.getByText("Sub interval (minutes)").closest(".field").querySelector("input");
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.focus(subBox());
    fireEvent.change(subBox(), { target: { value: "105" } });
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(subBox().value).toBe("105");
    fireEvent.change(subBox(), { target: { value: "10" } }); // the 5 deleted
    fireEvent.keyDown(subBox(), { key: "Enter" });
    fireEvent.blur(subBox());
    await pause(700);
    expect(sent()).toHaveLength(1);
    expect([subBox().value, lengthBox().value]).toEqual(["8", "50"]);
    expect(server).toMatchObject({ gameLength: 50, subInterval: 8, periods: 4 });
  });

  // The coach's own number is out when they start typing over it again; an
  // answer keeps it while they type, and then another coach's comes. Their
  // number is saved by then, so typing back to it is a slip deleted, as for
  // any number not their own: the other coach's stays.
  it.each([
    ["game length", "Game length (minutes)", "gameLength", "45", "450", 50],
    ["sub interval", "Sub interval (minutes)", "subInterval", "8", "80", 12]
  ])("a number of the coach's own, kept while a slip is typed over it, then another coach's: the slip deleted sends nothing (%s)", async (_, label, key, mine, slip, theirs) => {
    await openFormat(); // 40 minutes, a sub every 10
    const box = () => screen.getByText(label).closest(".field").querySelector("input");
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: mine } });
    fireEvent.blur(box());
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    expect(sent()[0]).toEqual({ [key]: Number(mine) });
    // 4 quarters waits behind it, and the coach types over their number, still out.
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: slip } });
    await pause(700);
    await act(async () => { gates[0].answer(); }); // theirs is kept
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ periods: 4 });
    server = { ...server, [key]: theirs }; // another coach's, before the next answer
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(box().value).toBe(slip);
    fireEvent.change(box(), { target: { value: mine } }); // the slip deleted
    fireEvent.blur(box());
    await pause(700);
    expect(sent()).toHaveLength(2);
    expect(box().value).toBe(String(theirs));
    expect(server[key]).toBe(theirs);
  });

  it("a number of the coach's own still being saved, typed again after its save failed, is sent again, even when it is the number stored", async () => {
    await openFormat(); // 40 minutes
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "45" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    // Back to 40 while 45 is out: it waits.
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "40" } });
    fireEvent.blur(lengthBox());
    await pause(700);
    expect(sent()).toHaveLength(1);
    // Typing again over that 40, this coach's own, waiting.
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "4" } });
    await act(async () => { gates[0].answer(); }); // 45 is kept
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ gameLength: 40 });
    await act(async () => { gates[1].fail(); }); // 40 is not: the card goes back to 45
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    fireEvent.change(lengthBox(), { target: { value: "40" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(3), { timeout: 2500 });
    expect(sent()[2]).toEqual({ gameLength: 40 });
  });

  it("a number typed again after its save failed is sent again as the server takes it", async () => {
    await openFormat(); // 40 minutes
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "200" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    expect(sent()[0]).toEqual({ gameLength: 120 });
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "2" } });
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    fireEvent.change(lengthBox(), { target: { value: "200" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ gameLength: 120 });
  });

  it("a number typed once an answer has shown another coach's is sent, even the one this page showed before", async () => {
    await openFormat();
    server = { ...server, gameLength: 50 };
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(lengthBox().value).toBe("50");
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "40" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ gameLength: 40 });
  });

  // A last word that isn't "Saved", while Team settings is closed: the card
  // drawn next says it, and the next change takes it away.
  it("a save that fails while Team settings is closed is said when it is opened again", async () => {
    await openFormat(); // 40 minutes
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "50" } });
    fireEvent.blur(lengthBox());
    await back(); // sent at once
    expect(sent()).toEqual([{ gameLength: 50 }]);
    await act(async () => { gates[0].fail(); });
    await answered(1);
    await reopen();
    expect(screen.getByText("Couldn't save — try again.")).toBeTruthy();
    expect(lengthBox().value).toBe("40");
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
  });

  it("a shape not kept while Team settings is closed is said when it is opened again", async () => {
    await openFormat();
    server = { ...server, playersOnField: 9, hasGK: true, formation: "2-4-2" };
    fireEvent.click(screen.getByRole("button", { name: "3-2-1 · Drop in" }));
    await back(); // sent at once
    expect(sent()).toEqual([{ formation: "3-2-1" }]);
    await act(async () => { gates[0].answer(); });
    await answered(1);
    await reopen();
    expect(screen.getByText("That shape doesn't fit 9v9, which is what the team now plays. Pick one below.")).toBeTruthy();
    expect([lit("9v9"), lit(/^2-4-2/)]).toEqual([true, true]);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("a number typed again after its save failed is sent again", async () => {
    await openFormat(); // 40 minutes
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "50" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    expect(sent()[0]).toEqual({ gameLength: 50 });
    // Back in the box while 50 is out: the typing begins over 50.
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "5" } });
    await act(async () => { gates[0].fail(); }); // the card goes back to 40
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    fireEvent.change(lengthBox(), { target: { value: "50" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ gameLength: 50 });
  });

  it("a number typed in the box while an answer lands is sent", async () => {
    await openFormat();
    server = { ...server, gameLength: 50 };
    fireEvent.click(screen.getByRole("button", { name: "4 quarters" }));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.focus(lengthBox());
    fireEvent.change(lengthBox(), { target: { value: "4" } });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    fireEvent.change(lengthBox(), { target: { value: "45" } });
    fireEvent.blur(lengthBox());
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1]).toEqual({ gameLength: 45 });
  });
});

describe("Settings — lineup rules", () => {
  it("lists all six seeded built-ins with 'Built in' tags and no delete buttons", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(await screen.findByText("Lineup rules")).toBeTruthy();
    expect(screen.getAllByText("Built in")).toHaveLength(6);
    // Rule 1 reads in the team's periods (a U8 team plays two halves).
    expect(screen.getByText("Everyone available plays in every half")).toBeTruthy();
    expect(screen.getByText("Players come back on in the position they left")).toBeTruthy();
    expect(screen.getByText("Keeper changes only at the break")).toBeTruthy();
    expect(screen.getByText("Nobody plays a spot they're rated 0 in")).toBeTruthy();
    expect(screen.getByText("In priority order: an earlier rule beats a later one.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Delete rule/ })).toBeNull();
  });

  it("adds a custom rule with Enter and sends it alone, as a change", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    const inp = screen.getByPlaceholderText("e.g. Twins never on together");
    fireEvent.change(inp, { target: { value: "No twins on together" } });
    fireEvent.keyDown(inp, { key: "Enter" });
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    const body = bodyOf("/api/team-settings");
    expect(body.rules).toBeUndefined();
    expect(body.ruleChanges).toEqual([{ add: { id: expect.stringMatching(/^r_/), text: "No twins on together", builtin: false, createdAt: expect.any(Number) } }]);
    // Rendered as rule 7 with a delete button; the input has closed.
    expect(await screen.findByText("No twins on together")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete rule: No twins on together" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("e.g. Twins never on together")).toBeNull();
  });

  it("switching a built-in off saves it with off:true", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const sw = await screen.findByRole("switch", { name: "Keeper changes only at the break" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    expect(bodyOf("/api/team-settings")).toEqual({ ruleChanges: [{ id: "bi-gk-break", off: true }] });
    await waitFor(() => expect(screen.getByRole("switch", { name: "Keeper changes only at the break" }).getAttribute("aria-checked")).toBe("false"));
  });

  it("a page opened earlier keeps the rule another coach added since, and shows it once saved", async () => {
    // Another coach has added a rule and switched one off since this page loaded.
    const theirs = { ...makeData().team, rules: [...DEFAULT_RULES.map((r) => (r.id === "bi-rating-zero" ? { ...r, off: true } : r)), { id: "r_twins", text: "Twins never on together", builtin: false }] };
    stubNarrowRoutes(theirs);
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.click(await screen.findByRole("switch", { name: "Keeper changes only at the break" }));
    expect(await screen.findByText("Twins never on together")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Nobody plays a spot they're rated 0 in" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "Keeper changes only at the break" }).getAttribute("aria-checked")).toBe("false");
  });

  it("a rule dragged onto another is sent as where it now is: before the rule after it", async () => {
    const two = [{ id: "r_a", text: "Rule A", builtin: false }, { id: "r_b", text: "Rule B", builtin: false }];
    const team = { ...makeData().team, rules: [...DEFAULT_RULES, ...two] };
    stubNarrowRoutes(team);
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const row = (text) => screen.getByText(text).closest(".rule");
    await screen.findByText("Rule B");
    fireEvent.dragStart(row("Rule B"));
    fireEvent.drop(row("Everyone available plays in every half"));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    expect(bodyOf("/api/team-settings")).toEqual({ ruleChanges: [{ move: "r_b", before: "bi-period" }] });
    await waitFor(() => expect([...document.querySelectorAll(".rule")].map((r) => r.querySelector("span:not(.n)")?.textContent)[0]).toBe("Rule B"));
  });

  it("a rule dragged down onto another is sent as after it, and lands there though another coach has moved the rules since", async () => {
    const rule = (k) => ({ id: "r_" + k, text: "Rule " + k.toUpperCase(), builtin: false });
    const mine = { ...makeData().team, rules: [...DEFAULT_RULES, rule("a"), rule("b"), rule("c"), rule("d")] };
    // Another coach has since moved D to the top of the custom rules.
    stubNarrowRoutes({ ...mine, rules: [...DEFAULT_RULES, rule("d"), rule("a"), rule("b"), rule("c")] });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: mine })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const row = (text) => screen.getByText(text).closest(".rule");
    await screen.findByText("Rule A");
    fireEvent.dragStart(row("Rule A"));
    fireEvent.drop(row("Rule C"));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    expect(bodyOf("/api/team-settings")).toEqual({ ruleChanges: [{ move: "r_a", after: "r_c" }] });
    const custom = () => [...document.querySelectorAll(".rule")].map((r) => r.querySelector("span:not(.n)")?.textContent).filter((t) => /^Rule /.test(t));
    await waitFor(() => expect(custom()).toEqual(["Rule D", "Rule B", "Rule C", "Rule A"]));
  });
});

// A save that fails is not sent again, and when no word came back whether it
// was kept, the rules are read again so the card shows them as stored.
describe("Settings — lineup rules, a save that fails", () => {
  // The stand-in server keeps the rules as the real route does (the changes
  // sent, made to the rules it keeps). Each save waits until the test answers
  // it, fails it, or loses it (keeps it, but the answer never comes back).
  // /api/data answers with the team as kept, unless readFails, or never
  // answers while readHangs (asked counts the reads started).
  let gates, stored, readFails, readHangs, reads, asked;
  const holdSaves = (team) => {
    gates = []; stored = JSON.parse(JSON.stringify(team)); readFails = false; readHangs = false; reads = 0; asked = 0;
    fetch.mockImplementation((url, init) => {
      const u = String(url);
      if (u.includes("/api/data")) {
        asked += 1;
        if (readHangs) return new Promise(() => {});
        if (readFails) return Promise.resolve({ ok: false, status: 500, json: async () => { reads += 1; return {}; } });
        return Promise.resolve({ ok: true, status: 200, json: async () => { reads += 1; return { ...makeData(), team: stored }; } });
      }
      if (!u.includes("/api/team-settings")) return Promise.resolve({ ok: false, json: async () => ({}) });
      const body = JSON.parse(init.body);
      const keep = () => {
        const applied = applyRuleChanges(teamRules(stored), body.ruleChanges);
        stored = { ...stored, rules: sanitizeRules(applied.rules) };
        return applied.full;
      };
      return new Promise((resolve, reject) => gates.push({
        body,
        answer: () => {
          const full = keep();
          const team = { rules: stored.rules };
          resolve({ ok: true, status: 200, json: async () => ({ ok: true, team, ...(full ? { rulesFull: true } : {}) }) });
        },
        fail: (status = 500) => resolve({ ok: false, status, json: async () => ({}) }),
        lose: () => { keep(); reject(new TypeError("Failed to fetch")); }
      }));
    });
  };
  const sent = () => gates.map((g) => g.body.ruleChanges);
  const on = (name) => screen.getByRole("switch", { name }).getAttribute("aria-checked") === "true";
  const KEEPER = "Keeper changes only at the break", ZERO = "Nobody plays a spot they're rated 0 in";
  const open = async (team = makeData().team) => {
    holdSaves(team);
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    await screen.findByText("Lineup rules");
  };
  // Waits until the rules have been read again n times, then lets the page draw.
  const readAgain = async (n) => { await waitFor(() => expect(reads).toBe(n)); await act(async () => {}); };

  it("a change whose save failed doesn't go again with the next, and the card says it may not have been saved", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    fireEvent.click(screen.getByRole("switch", { name: ZERO }));
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(gates).toHaveLength(2));
    expect(sent()[1]).toEqual([{ id: "bi-rating-zero", off: true }]);
    await act(async () => { gates[1].answer(); });
    expect(await screen.findByText("One of your changes may not have been saved: the rules below are as the team has them now.")).toBeTruthy();
    expect([on(KEEPER), on(ZERO)]).toEqual([true, false]);
  });

  it("a change kept although its answer never came shows as kept once the next is answered, with no note", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    fireEvent.click(screen.getByRole("switch", { name: ZERO }));
    await act(async () => { gates[0].lose(); });
    await waitFor(() => expect(gates).toHaveLength(2));
    expect(sent()[1]).toEqual([{ id: "bi-rating-zero", off: true }]);
    await act(async () => { gates[1].answer(); });
    await act(async () => {});
    expect([on(KEEPER), on(ZERO)]).toEqual([false, false]);
    expect(screen.queryByText(/may not have been saved|Couldn't save/)).toBeNull();
  });

  it("the last save failing with no word whether it was kept: the rules are read again, shown as stored, and the card says so", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("That change may not have been saved: the rules below are as the team has them now.")).toBeTruthy();
    expect(reads).toBe(1);
    expect(on(KEEPER)).toBe(true);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
  });

  it("the last save kept although its answer never came: read again, it shows as kept, with no note", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].lose(); });
    await readAgain(1);
    expect(on(KEEPER)).toBe(false);
    expect(screen.queryByText(/may not have been saved|Couldn't save/)).toBeNull();
  });

  it("when the rules can't be read again either, it says to reload", async () => {
    await open();
    readFails = true;
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("That change may not have been saved. Reload the page to see the rules as the team has them now.")).toBeTruthy();
    expect(on(KEEPER)).toBe(true);
  });

  it("a save refused (a 4xx) goes back and asks to try again, without reading the rules again", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail(409); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(on(KEEPER)).toBe(true);
    expect(callTo("/api/data")).toBeUndefined();
  });

  it("a rule added after another coach took the last place is named as not added", async () => {
    const nineteen = [...DEFAULT_RULES, ...Array.from({ length: 13 }, (_, i) => ({ id: "r_" + i, text: "Custom rule " + (i + 1), builtin: false }))];
    await open({ ...makeData().team, rules: nineteen });
    stored.rules = [...nineteen, { id: "r_theirs", text: "Their rule", builtin: false }];
    fireEvent.click(screen.getByRole("button", { name: "Add a rule" }));
    const inp = screen.getByPlaceholderText("e.g. Twins never on together");
    fireEvent.change(inp, { target: { value: "Twins apart" } });
    fireEvent.keyDown(inp, { key: "Enter" });
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].answer(); });
    expect(await screen.findByText("“Twins apart” wasn't added: there was no room for it. A team can have up to 20 rules.")).toBeTruthy();
    expect(screen.queryByText("Twins apart")).toBeNull();
    expect(screen.getByText("Their rule")).toBeTruthy();
  });

  it("when reading the rules again doesn't answer, it is given up on as a save is, and the card says to reload", async () => {
    await open();
    readHangs = true;
    // The test's clock runs the time limits; Date stays pinned, and is put back as it was.
    const today = Date.now();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    vi.setSystemTime(today);
    try {
      fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
      await waitFor(() => expect(gates).toHaveLength(1));
      await act(async () => { gates[0].fail(); });
      await waitFor(() => expect(asked).toBe(1));
      expect(on(KEEPER)).toBe(false); // the coach's change, while the read is out
      await act(async () => { vi.advanceTimersByTime(15_000); });
      expect(await screen.findByText("That change may not have been saved. Reload the page to see the rules as the team has them now.")).toBeTruthy();
      expect(on(KEEPER)).toBe(true);
    } finally {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(today);
    }
  });

  // A read that never answers, overtaken by a change made meanwhile: once that
  // change's answer has been shown, the next change starts afresh.
  const overtakenRead = async () => {
    await open();
    readHangs = true;
    fireEvent.click(screen.getByRole("switch", { name: KEEPER }));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].lose(); }); // kept, but no answer: the rules are read again
    await waitFor(() => expect(asked).toBe(1));
    fireEvent.click(screen.getByRole("switch", { name: ZERO }));
    await waitFor(() => expect(gates).toHaveLength(2));
    await act(async () => { gates[1].answer(); });
    await act(async () => {});
    expect([on(KEEPER), on(ZERO)]).toEqual([false, false]);
    expect(screen.queryByText(/may not have been saved|Couldn't save/)).toBeNull();
  };
  const PERIOD = "Everyone available plays in every half", NO_DOUBLE = "Nobody sits out two blocks in a row";

  it("after a read overtaken and answered, a change whose save is kept says nothing of the change before, though another coach's shows", async () => {
    await overtakenRead();
    stored = { ...stored, rules: stored.rules.map((r) => (r.id === "bi-period" ? { ...r, off: true } : r)) }; // another coach's
    fireEvent.click(screen.getByRole("switch", { name: NO_DOUBLE }));
    await waitFor(() => expect(gates).toHaveLength(3));
    await act(async () => { gates[2].answer(); });
    await act(async () => {});
    expect([on(PERIOD), on(NO_DOUBLE)]).toEqual([false, false]);
    expect(screen.queryByText(/may not have been saved/)).toBeNull();
  });

  it("after a read overtaken and answered, a change refused (a 4xx) asks to try again, without reading the rules again", async () => {
    await overtakenRead();
    fireEvent.click(screen.getByRole("switch", { name: NO_DOUBLE }));
    await waitFor(() => expect(gates).toHaveLength(3));
    await act(async () => { gates[2].fail(409); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(on(NO_DOUBLE)).toBe(true);
    expect(asked).toBe(1);
  });

  it("a rule not added is named once: a later change, after a read overtaken and answered, doesn't name it again", async () => {
    const nineteen = [...DEFAULT_RULES, ...Array.from({ length: 13 }, (_, i) => ({ id: "r_" + i, text: "Custom rule " + (i + 1), builtin: false }))];
    await open({ ...makeData().team, rules: nineteen });
    stored.rules = [...nineteen, { id: "r_theirs", text: "Their rule", builtin: false }];
    readHangs = true;
    fireEvent.click(screen.getByRole("button", { name: "Add a rule" }));
    const inp = screen.getByPlaceholderText("e.g. Twins never on together");
    fireEvent.change(inp, { target: { value: "Twins apart" } });
    fireEvent.keyDown(inp, { key: "Enter" });
    await waitFor(() => expect(gates).toHaveLength(1));
    fireEvent.click(screen.getByRole("switch", { name: KEEPER })); // waits behind the add
    await act(async () => { gates[0].answer(); }); // no room for it
    await waitFor(() => expect(gates).toHaveLength(2));
    await act(async () => { gates[1].lose(); }); // kept, but no answer: the rules are read again
    await waitFor(() => expect(asked).toBe(1));
    fireEvent.click(screen.getByRole("switch", { name: ZERO }));
    await waitFor(() => expect(gates).toHaveLength(3));
    await act(async () => { gates[2].answer(); });
    expect(await screen.findByText(/“Twins apart” wasn't added/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: NO_DOUBLE }));
    await waitFor(() => expect(gates).toHaveLength(4));
    await act(async () => { gates[3].answer(); });
    await act(async () => {});
    expect(on(NO_DOUBLE)).toBe(false);
    expect(screen.queryByText(/wasn't added|may not have been saved/)).toBeNull();
  });
});

describe("Settings — lineup rules (cap and refusals)", () => {
  const twentyRules = () => [
    { id: "bi-period", text: "Everyone available plays in both halves", builtin: true },
    { id: "bi-gk-break", text: "Keeper changes only at the break", builtin: true },
    { id: "bi-rating-zero", text: "Nobody plays a spot they're rated 0 in", builtin: true },
    ...Array.from({ length: 17 }, (_, i) => ({ id: "r_" + i, text: "Custom rule " + (i + 1), builtin: false }))
  ];

  it("at 20 rules, 'Add a rule' is replaced by a note instead of silently dropping the 21st", async () => {
    stubNarrowRoutes();
    const data = makeData();
    data.team.rules = twentyRules();
    storage.get.mockResolvedValue({ value: JSON.stringify(data) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(await screen.findByText("Custom rule 17")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a rule" })).toBeNull();
    expect(screen.getByText("Up to 20 rules. Remove one to add another.")).toBeTruthy();
    expect(callTo("/api/team-settings")).toBeUndefined();
  });

  it("shows the server's read-only message when a save is refused with 403", async () => {
    fetch.mockImplementation((url) => String(url).includes("/api/team-settings")
      ? Promise.resolve({ ok: false, status: 403, json: async () => ({ error: "You're viewing as another user — read only. Exit view-as to make changes." }) })
      : Promise.resolve({ ok: false, json: async () => ({}) }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    const sw = await screen.findByRole("switch", { name: "Keeper changes only at the break" });
    fireEvent.click(sw);
    expect(await screen.findByText(/read only\. Exit view-as/)).toBeTruthy();
    // The optimistic change was rolled back.
    await waitFor(() => expect(screen.getByRole("switch", { name: "Keeper changes only at the break" }).getAttribute("aria-checked")).toBe("true"));
  });

  it("a server error, with the rules unreadable too, says the change may not have been saved and to reload, not the server's words", async () => {
    fetch.mockImplementation(() => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "boom" }) }));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    fireEvent.click(await screen.findByRole("switch", { name: "Keeper changes only at the break" }));
    expect(await screen.findByText("That change may not have been saved. Reload the page to see the rules as the team has them now.")).toBeTruthy();
    expect(screen.queryByText("boom")).toBeNull();
  });
});

describe("Player screen — ratings", () => {
  // Squad row → the pushed Player screen (S5).
  const openPlayer = async () => {
    fireEvent.click(screen.getByText("Squad"));
    fireEvent.click(await screen.findByText("Sam Smith"));
    await waitFor(() => expect(headerTitle()).toBe("Sam Smith"));
  };

  it("coach taps the 4th MID pip: POSTs ratings to /api/player-coach and shows the number", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openPlayer();
    expect(await screen.findByText("Ratings")).toBeTruthy();
    expect(screen.getAllByText("Not rated")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "MID 4" }));
    await waitFor(() => expect(callTo("/api/player-coach")).toBeTruthy());
    const body = bodyOf("/api/player-coach");
    expect(body.playerId).toBe("p1");
    expect(body.ratings.MID).toBe(4);
    expect(body.note).toBeUndefined();
    expect(await screen.findByText("4")).toBeTruthy();
    expect(screen.getAllByText("Not rated")).toHaveLength(3);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("tapping the pip equal to the current rating sets it to 0", async () => {
    stubNarrowRoutes();
    const data = makeData();
    data.players[0].coach = { ratings: { GK: null, DEF: 2, MID: 3, FWD: 5 }, note: "" };
    storage.get.mockResolvedValue({ value: JSON.stringify(data) });
    render(<App />);
    await enterCoachMode();
    await openPlayer();
    await screen.findByText("Ratings");
    fireEvent.click(screen.getByRole("button", { name: "FWD 5" }));
    await waitFor(() => expect(callTo("/api/player-coach")).toBeTruthy());
    expect(bodyOf("/api/player-coach").ratings).toEqual({ GK: null, DEF: 2, MID: 3, FWD: 0 });
  });

  it("the coach note saves on blur", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openPlayer();
    const ta = await screen.findByLabelText("Coach note");
    fireEvent.change(ta, { target: { value: "Loves a long throw" } });
    fireEvent.blur(ta);
    await waitFor(() => expect(callTo("/api/player-coach")).toBeTruthy());
    expect(bodyOf("/api/player-coach")).toMatchObject({ playerId: "p1", note: "Loves a long throw" });
  });

  it("shows the Goals / Games / In goal tiles and the assists · minutes line from match records, and no Ratings card for a parent", async () => {
    const data = makeData();
    data.fixtures = [
      { id: "f1", status: "played", dateISO: "2026-05-02", opponent: "A", homeAway: "H", us: 1, them: 0, goals: [{ pid: "p1", n: 1 }], availability: {}, record: { savedAt: 1, minutes: [{ pid: "p1", min: 30 }] } },
      { id: "f2", status: "played", dateISO: "2026-05-09", opponent: "B", homeAway: "H", us: 0, them: 0, availability: {}, record: { savedAt: 1, minutes: [{ pid: "p1", min: 0 }] } },
      { id: "f3", status: "played", dateISO: "2026-05-16", opponent: "C", homeAway: "H", us: 0, them: 0, availability: {}, record: { savedAt: 1, minutes: [{ pid: "p1", min: 25.5 }] } }
    ];
    storage.get.mockResolvedValue({ value: JSON.stringify(data) });
    render(<App />);
    await waitForLoaded(); // view mode = parent
    await openPlayer();
    expect(await screen.findByText("Games")).toBeTruthy();
    const tiles = [...document.querySelectorAll(".ptiles .ptile")].map((t) => t.querySelector(".k").textContent + "=" + t.querySelector(".v").textContent);
    expect(tiles).toEqual(["Goals=1", "Games=2", "In goal=0"]);
    expect(document.querySelector(".pt-line").textContent).toBe("0 assists · 56 minutes");
    expect(screen.queryByText("Ratings")).toBeNull();
    expect(screen.queryByText("Coaches only")).toBeNull();
  });
});

/* ---------------- S1 shell: Direction C chrome ---------------- */

describe("S1 shell — header, nav, back stack, toast", () => {
  const navLabels = () => within(screen.getByRole("navigation")).getAllByRole("button").map((b) => b.textContent);
  const activeNav = () => document.querySelector(".nav button.active")?.textContent;
  const scrollTo = (y) => {
    Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
    fireEvent.scroll(window);
  };

  it("the nav has exactly Home, Calendar, Results, Squad and Ask — Duties, Stats and Settings are gone", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode(); // even a coach gets no Settings tab
    expect(navLabels()).toEqual(["Home", "Calendar", "Results", "Squad", "Ask"]);
    expect(activeNav()).toBe("Home");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("the root header shows crest, team name and kicker; the kicker hides after 24px of scroll and returns at the top", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitForLoaded();
    expect(document.querySelector(".head img.hcrest")).toBeTruthy();
    expect(headerTitle()).toBe("Test FC");
    expect(headerKicker()).toBe("Div 1 · U8");
    scrollTo(40);
    await waitFor(() => expect(headerKicker()).toBeUndefined());
    expect(headerTitle()).toBe("Test FC"); // the name stays
    scrollTo(0);
    await waitFor(() => expect(headerKicker()).toBe("Div 1 · U8"));
  });

  it("the Home duties strip pushes Duties (sub header + back button); Back pops it", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    expect(await screen.findByText(/Two jobs each week/)).toBeTruthy(); // DutiesTab
    expect(headerTitle()).toBe("Duties");
    expect(headerKicker()).toBe("Fruit and goalkeeper rota");
    expect(document.querySelector(".head img.hcrest")).toBeNull();
    expect(activeNav()).toBe("Home"); // the root stays lit under a pushed screen
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Details")).toBeTruthy(); // the Next game card is back
    expect(headerTitle()).toBe("Test FC");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("'All stats' pushes Stats; tapping a nav tab clears the stack", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByText("All stats ›"));
    expect(await screen.findByText("Top scorers")).toBeTruthy();
    expect(headerTitle()).toBe("Stats");
    expect(headerKicker()).toBe(`Season ${new Date().getFullYear()}`); // unset season: the current calendar year
    fireEvent.click(screen.getByText("Squad"));
    expect(await screen.findByText("Sam Smith")).toBeTruthy();
    expect(headerTitle()).toBe("Test FC");
    expect(activeNav()).toBe("Squad");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("Team settings from the sheet pushes Settings titled with the team name", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(headerTitle()).toBe("Team settings");
    expect(headerKicker()).toBe("Test FC");
  });

  it("the nav slides away while the Ask input has focus and returns on blur", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode(); // legacy guests can't use Ask
    fireEvent.click(screen.getByText("Ask"));
    const input = await screen.findByPlaceholderText("Ask about the team…");
    const nav = screen.getByRole("navigation");
    expect(nav.className).toBe("nav");
    fireEvent.focus(input);
    expect(nav.className).toBe("nav hide");
    fireEvent.blur(input);
    expect(nav.className).toBe("nav");
  });

  it("the chip reads Parent in the legacy view and Coach in coach mode", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await expectChip("Parent");
    await enterCoachMode();
    expect(chip().textContent).toBe("Coach");
  });

  it("every sheet gets the grabber; the old X close still works", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(await screen.findByText("Add fixture"));
    await screen.findByRole("button", { name: "Save fixture" });
    expect(document.querySelector(".sheet > .grab")).toBeTruthy();
    fireEvent.click(document.querySelector(".sheet .xbtn"));
    await waitFor(() => expect(document.querySelector(".sheet")).toBeNull());
  });
});

describe("S2 Home — Direction C cards", () => {
  // Account mode with a working /api/rsvp (rsvpOk=false makes the route refuse).
  const meFetch = (me, rsvpOk = true) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: rsvpOk, json: async () => ({ ok: rsvpOk }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const account = (role, playerIds = [], playerNames = [], extra = {}) => {
    const hat = { role, playerIds, playerNames, ...extra };
    return {
      mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role, playerIds, playerNames,
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [], ...extra
    };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const game = (over = {}) => ({ id: "f1", round: 7, status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const sheet = () => within(document.querySelector(".sheet"));
  const weekday = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long" });
  const rsvpBodies = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/rsvp")).map((c) => JSON.parse(c[1].body));
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  it("next game: label, countdown, our ringed crest and an initials disc for an opponent without artwork", async () => {
    await load(makeData({ fixtures: [game()] }));
    expect(screen.getByText("Next game · Round 7 · Home")).toBeTruthy();
    expect(document.querySelector(".ng-cd").textContent).toMatch(/^\d+d \d+h$/);
    expect(document.querySelector(".mu-crest.ours").getAttribute("src")).toBe("/crests/olympic-fc.png");
    expect(document.querySelector(".mu-disc").textContent).toBe("W");
    expect(document.querySelector(".mu-time").textContent).toBe("09:00");
    const d = new Date(daysFromNow(7) + "T00:00:00");
    expect(document.querySelector(".mu-date").textContent).toBe(`${DOW[d.getDay()]} ${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "long" })}`);
    expect(screen.getByText("Perry Park")).toBeTruthy();
    fireEvent.click(screen.getByText("Details"));
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
  });

  it("an opponent in the crest registry gets its crest on the right, without the ring", async () => {
    await load(makeData({ fixtures: [game({ opponent: "Oxley United U8 Eagles", homeAway: "A" })] }));
    expect(screen.getByText("Next game · Round 7 · Away")).toBeTruthy();
    const imgs = document.querySelectorAll(".mu-crest");
    expect(imgs.length).toBe(2);
    expect(imgs[0].classList.contains("ours")).toBe(true);
    expect(imgs[1].getAttribute("src")).toBe("/crests/oxley-united.png");
    expect(imgs[1].classList.contains("ours")).toBe(false);
    expect(document.querySelector(".mu-disc")).toBeNull();
  });

  it("a parent gets one reply row per own child; In posts /api/rsvp, toasts, flips the row to the In pill; In again clears", async () => {
    meFetch(account("parent", ["p1", "p2"], ["Sam Smith", "Alex Smith"]));
    await load(makeData({ players: kids, fixtures: [game()] }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Reply" }).length).toBe(2));
    expect(screen.getByText("Reply for Sam", { selector: ".rr-hint" })).toBeTruthy();
    expect(screen.getByText("Alex S.")).toBeTruthy();
    expect(screen.queryByText("Milo P.")).toBeNull(); // not this parent's child
    expect(screen.queryByText("Who's in ›")).toBeNull();

    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[0]);
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    // The sheet says what the reply is for: the opposition with its crest, when, and where.
    const brief = document.querySelector(".sheet .gb");
    expect(brief.querySelector(".gb-title").textContent).toBe("vs Wests");
    expect(brief.querySelector(".gb-meta").textContent).toMatch(/ · 09:00 · Home$/);
    expect(brief.querySelector(".mcrest.ph").textContent).toBe("W"); // no artwork for Wests: an initials disc
    expect(brief.querySelector(".ng-place").textContent).toBe("Perry Park");
    expect(within(brief).getByRole("link", { name: "Directions" }).getAttribute("href")).toBe("https://www.google.com/maps/search/?api=1&query=Perry%20Park");
    expect(sheet().getByText(/Coach Byron sees replies straight away/)).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "In" }));

    expect(await screen.findByText(`Sam's in for ${weekday(daysFromNow(7))}`)).toBeTruthy();
    await waitFor(() => expect(rsvpBodies()[0]).toEqual({ kind: "game", id: "f1", playerId: "p1", status: "in" }));
    expect(document.querySelector(".sheet")).toBeNull(); // the sheet closes on reply
    const row = screen.getByText("Sam S.").closest(".replyrow");
    expect(within(row).getByRole("button", { name: "In" }).classList.contains("in")).toBe(true);
    expect(within(row).getByText("Tap to change")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Reply" }).length).toBe(1); // Alex still to reply

    // Reopen from the pill: In is selected; tapping it again clears the reply.
    fireEvent.click(within(row).getByRole("button", { name: "In" }));
    const inBtn = await sheet().findByRole("button", { name: "In" });
    expect(inBtn.classList.contains("sel")).toBe(true);
    fireEvent.click(inBtn);
    expect(await screen.findByText("Sam's reply cleared")).toBeTruthy();
    await waitFor(() => expect(rsvpBodies()[1]).toEqual({ kind: "game", id: "f1", playerId: "p1", status: null }));
    expect(screen.getAllByRole("button", { name: "Reply" }).length).toBe(2);
  });

  it("Out sends the note as the reason and shows the Out pill; a refused write reverts the row", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ fixtures: [game()] }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(await sheet().findByPlaceholderText("Add a note for coach (optional)"), { target: { value: "Grandma's 80th" } });
    fireEvent.click(sheet().getByRole("button", { name: "Out" }));
    expect(await screen.findByText(`Sam's out for ${weekday(daysFromNow(7))}`)).toBeTruthy();
    await waitFor(() => expect(rsvpBodies()[0]).toEqual({ kind: "game", id: "f1", playerId: "p1", status: "out", reason: "Grandma's 80th" }));
    expect(screen.getByRole("button", { name: "Out" }).classList.contains("out")).toBe(true);

    // Now the route refuses: the optimistic Out is undone and the row goes back to Reply.
    meFetch(account("parent", ["p1"], ["Sam Smith"]), false);
    fireEvent.click(screen.getByRole("button", { name: "Out" }));
    fireEvent.click(await sheet().findByRole("button", { name: "In" }));
    expect(await screen.findByText("Couldn't save Sam's reply — try again.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Out" })).toBeTruthy()); // back to the last saved reply
    expect(rsvpBodies()[1]).toEqual({ kind: "game", id: "f1", playerId: "p1", status: "in" });
  });

  it("a reply refused with words for the parent (the page's team can't be used now) says them, not 'try again'", async () => {
    const GONE = "This page is for a team or role you can't use now. Reload the page.";
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => account("parent", ["p1"], ["Sam Smith"]) });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: false, status: 403, json: async () => ({ error: GONE }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
    await load(makeData({ fixtures: [game()] }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.click(await sheet().findByRole("button", { name: "In" }));
    expect(await screen.findByText(GONE)).toBeTruthy();
    expect(screen.queryByText("Couldn't save Sam's reply — try again.")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Reply" })).toBeTruthy()); // undone
  });

  it("a reply refused with a bare 'forbidden' still says to try again", async () => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => account("parent", ["p1"], ["Sam Smith"]) });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: false, status: 403, json: async () => ({ error: "forbidden" }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
    await load(makeData({ fixtures: [game()] }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.click(await sheet().findByRole("button", { name: "In" }));
    expect(await screen.findByText("Couldn't save Sam's reply — try again.")).toBeTruthy();
  });

  it("a coach sees the counts pills and Who's in ›; the week row carries the tally", async () => {
    await load(makeData({ players: kids, fixtures: [game({ dateISO: daysFromNow(5), availability: { p1: { status: "in" }, p2: { status: "out" } } })] }));
    await enterCoachMode();
    expect(await screen.findByText("1 in")).toBeTruthy();
    expect(screen.getByText("1 out")).toBeTruthy();
    expect(screen.getByText("1 no reply")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.getByText("1 in · 1 to reply", { selector: ".wk-pill" })).toBeTruthy();
    fireEvent.click(screen.getByText("Who's in ›"));
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
  });

  it("a view-only account gets the counts only — no Reply, no Who's in", async () => {
    meFetch(account("viewer", [], [], { clubAdmin: true }));
    await load(makeData({ fixtures: [game()] }));
    await expectChip("Club admin (view only)");
    expect(screen.getByText("0 in")).toBeTruthy();
    expect(screen.getByText("1 no reply")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.queryByText("Who's in ›")).toBeNull();
  });

  it("duties card: the family for fruit, the player in goal, 'Not assigned yet' otherwise; tapping pushes Duties", async () => {
    await load(makeData({ players: kids, fixtures: [game({ fruit: "p1", gk: "p3" })] }));
    const card = screen.getByRole("button", { name: "Duties" });
    expect(within(card).getByText("Fruit duty")).toBeTruthy();
    expect(within(card).getByText("Sam S.'s family")).toBeTruthy();
    expect(within(card).getByText("In goal")).toBeTruthy();
    expect(within(card).getByText("Milo P.")).toBeTruthy();
    expect(within(card).queryByText("Sam Smith")).toBeNull();
    expect(within(card).queryByText("—")).toBeNull();
    fireEvent.click(card);
    expect(await screen.findByText(/Two jobs each week/)).toBeTruthy();
    expect(headerTitle()).toBe("Duties");
    cleanup();
    await load(makeData({ players: kids, fixtures: [game()] }));
    const empty = screen.getByRole("button", { name: "Duties" });
    expect(within(empty).getAllByText("Not assigned yet")).toHaveLength(2);
  });

  it("next 7 days lists training and the game with the parent's pills; the training row opens the session sheet", async () => {
    const trainISO = daysFromNow(2);
    const session = {
      id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: new Date(trainISO + "T00:00:00").getDay(),
      startISO: daysFromNow(-30), untilISO: daysFromNow(60), time: "16:30", location: "JF O'Grady",
      availability: { [trainISO]: { p1: { status: "out", reason: "Sick" } } }
    };
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ players: kids, fixtures: [game({ dateISO: daysFromNow(5), availability: { p1: { status: "in" } } })], sessions: [session] }));
    await screen.findByText("Sam's in", { selector: ".wk-pill" });
    const rows = document.querySelectorAll(".wk-row");
    expect(rows.length).toBe(2);
    const td = new Date(trainISO + "T00:00:00");
    expect(rows[0].querySelector(".wk-dow").textContent).toBe(DOW[td.getDay()]);
    expect(rows[0].querySelector(".wk-num").textContent).toBe(String(td.getDate()));
    expect(rows[0].querySelector(".wk-ic").classList.contains("training")).toBe(true);
    expect(within(rows[0]).getByText("Training")).toBeTruthy();
    expect(within(rows[0]).getByText("16:30 · JF O'Grady")).toBeTruthy();
    expect(within(rows[0]).getByText("Sam's out").classList.contains("out")).toBe(true);
    expect(rows[1].querySelector(".wk-ic").classList.contains("game")).toBe(true);
    expect(within(rows[1]).getByText("vs Wests")).toBeTruthy();
    expect(within(rows[1]).getByText("09:00 · Perry Park")).toBeTruthy();
    expect(within(rows[1]).getByText("Sam's in").classList.contains("in")).toBe(true);
    fireEvent.click(rows[0]);
    expect(await screen.findByText("Training", { selector: ".sheet h2" })).toBeTruthy();
  });

  it("a parent who hasn't replied sees 'No reply' on the game row; Calendar › switches tab", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ fixtures: [game({ dateISO: daysFromNow(3) })] }));
    expect(await screen.findByText("No reply", { selector: ".wk-pill" })).toBeTruthy();
    fireEvent.click(screen.getByText("Calendar ›"));
    expect(document.querySelector(".nav button.active").textContent).toBe("Calendar");
  });

  it("season so far: tiles, form pips and for/against from played fixtures, with no MiniRoos footnote at any age", async () => {
    await load(makeData({ fixtures: [
      game(),
      { id: "f5", round: 5, status: "played", dateISO: daysFromNow(-14), time: "09:00", opponent: "Rovers", homeAway: "A", venue: "X", us: 1, them: 1 },
      { id: "f6", round: 6, status: "played", dateISO: daysFromNow(-7), time: "09:00", opponent: "United", homeAway: "H", venue: "X", us: 3, them: 1 }
    ] }));
    expect([...document.querySelectorAll(".tile")].map((t) => t.textContent)).toEqual(["2Played", "1Won", "1Drawn", "4Pts"]);
    expect(document.querySelector(".tile.pts .v").textContent).toBe("4");
    expect([...document.querySelectorAll(".pip")].map((p) => p.textContent + ":" + p.className)).toEqual(["D:pip D", "W:pip W"]);
    expect(screen.getByText("4 for · 2 against")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/MiniRoos/);
    expect(screen.getByText("All stats ›")).toBeTruthy(); // the push itself is covered by the S1 shell tests
  });

  it("no ladder footnote for an older team either", async () => {
    const data = makeData({ fixtures: [game()] });
    data.team.ageGroup = "U12";
    await load(data);
    expect(screen.queryByText(/MiniRoos doesn't publish ladders/)).toBeNull();
    expect(screen.getByText("0 for · 0 against")).toBeTruthy();
  });

  it("birthdays coming up from a dob within the week, and the same birthday on the Next 7 days list", async () => {
    const iso = daysFromNow(3);
    const y = +iso.slice(0, 4);
    await load(makeData({ players: [{ id: "p1", name: "Sam Smith", number: 7, position: "FWD", dob: `${y - 8}${iso.slice(4)}` }], fixtures: [] }));
    expect(screen.getByText("Birthdays coming up")).toBeTruthy();
    expect(screen.getAllByText("Sam S. turns 8").length).toBe(2); // card row + week row
    const d = new Date(iso + "T00:00:00");
    expect(screen.getByText(`${DOW[d.getDay()]}, ${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "long" })}`)).toBeTruthy();
    expect(screen.getByText("Birthday", { selector: ".wk-meta" })).toBeTruthy();
    expect(document.querySelector(".wk-row .wk-ic").classList.contains("birthday")).toBe(true);
    expect(document.querySelector(".wk-pill")).toBeNull(); // birthdays carry no status pill
    expect(document.body.textContent).not.toMatch(/🎂/);
  });

  it("an empty club shows the empty next-game card and nothing else it can't back up", async () => {
    await load(makeData({ fixtures: [] }));
    expect(screen.getByText("No upcoming match")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Duties" })).toBeNull();
    expect(screen.queryByText("Birthdays coming up")).toBeNull();
    expect(screen.getByText("Nothing in the next 7 days. Enjoy the rest.")).toBeTruthy();
    expect(screen.getByText("Season so far")).toBeTruthy();
    fireEvent.click(screen.getByText("Duties ›"));
    expect(await screen.findByText(/Two jobs each week/)).toBeTruthy();
    expect(screen.getByText("No games on the calendar yet.")).toBeTruthy();
  });
});

describe("S3 Results + Match detail", () => {
  const meFetch = (me, rsvpOk = true) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: rsvpOk, json: async () => ({ ok: rsvpOk }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const parentOf = (playerIds, playerNames) => {
    const hat = { role: "parent", playerIds, playerNames };
    return { mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent", playerIds, playerNames, hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [] };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const played = (over = {}) => ({ id: "r5", round: 5, status: "played", dateISO: daysFromNow(-14), time: "09:00", opponent: "Rovers", homeAway: "H", venue: "Perry Park", us: 3, them: 1, availability: {}, ...over });
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(6), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const toResults = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
  const rows = () => [...document.querySelectorAll(".mrow")];
  const card = (label) => screen.getByText(label, { selector: ".label" }).closest(".card");
  const fmt = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  it("season so far: last-5 form pips and the W–D–L line, with the All stats link", async () => {
    await load(makeData({ fixtures: [game(), played(), played({ id: "r6", round: 6, dateISO: daysFromNow(-7), us: 1, them: 1 }), played({ id: "r4", round: 4, dateISO: daysFromNow(-21), us: 0, them: 2 })] }));
    toResults();
    const season = card("Season so far");
    expect(season.className).toBe("card season-mini");
    expect([...season.querySelectorAll(".pip")].map((p) => p.textContent + ":" + p.className)).toEqual(["L:pip lg L", "W:pip lg W", "D:pip lg D"]);
    expect(season.querySelector(".wdl .v").textContent).toBe("1–1–1");
    expect(season.querySelector(".wdl .k").textContent).toBe("W · D · L");
    expect(within(season).getByText("All stats ›").className).toBe("ghostlink"); // the push itself is covered by the S1 shell tests
  });

  it("no played games: no pips and 0–0–0; empty Results and Fixtures cards say so", async () => {
    await load(makeData({ fixtures: [] }));
    toResults();
    expect(document.querySelector(".pip")).toBeNull();
    expect(document.querySelector(".wdl .v").textContent).toBe("0–0–0");
    expect(within(card("Results")).getByText("No results yet.")).toBeTruthy();
    expect(within(card("Fixtures")).getByText("No fixtures yet.")).toBeTruthy();
  });

  it("splits past games into Results and upcoming into Fixtures, each ascending by round; a cancelled game follows its date", async () => {
    await load(makeData({ fixtures: [
      game({ id: "f9", round: 9, dateISO: daysFromNow(20) }),
      played({ id: "r6", round: 6, dateISO: daysFromNow(-7), us: 1, them: 2 }),
      game(),
      played(),
      { id: "c8", round: 8, status: "cancelled", dateISO: daysFromNow(13), opponent: "Lions", homeAway: "A", availability: {} },
      { id: "c3", round: 3, status: "cancelled", dateISO: daysFromNow(-28), opponent: "United", homeAway: "H", availability: {} }
    ] }));
    toResults();
    const roundsIn = (label) => [...card(label).querySelectorAll(".mr-round .r")].map((r) => r.textContent);
    expect(roundsIn("Results")).toEqual(["3", "5", "6"]);
    expect(roundsIn("Fixtures")).toEqual(["7", "8", "9"]);
    // Score colouring by our result, the date in the round column, and cancelled rows dimmed.
    const results = card("Results");
    expect(within(results).getByText("3–1").className).toBe("mscore win");
    expect(within(results).getByText("1–2").className).toBe("mscore loss");
    expect(results.querySelectorAll(".mrow.canc")).toHaveLength(1);
    expect(card("Fixtures").querySelectorAll(".mrow.canc")).toHaveLength(1);
    const d = new Date(daysFromNow(-14) + "T00:00:00");
    expect(within(results).getByText(`${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "short" })}`)).toBeTruthy();
  });

  it("a draw is grey; the away side flips with the ring on our side", async () => {
    await load(makeData({ fixtures: [played({ homeAway: "A", us: 2, them: 2 })] }));
    toResults();
    const row = rows()[0];
    expect(row.querySelector(".mscore").className).toBe("mscore draw");
    expect([...row.querySelectorAll(".mr-name")].map((n) => n.textContent)).toEqual(["Rovers", "Test FC"]);
    expect(row.querySelector(".mr-side.away.ours img.mcrest.ours").getAttribute("src")).toBe("/crests/olympic-fc.png");
  });

  it("Results carries no MiniRoos footnote, whatever the age group", async () => {
    await load(makeData({ fixtures: [game()] }));
    toResults();
    expect(document.querySelector(".reslist")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/MiniRoos/);
  });

  it("tapping a row pushes Match detail (Round title, opponent + date kicker); Back returns to Results", async () => {
    await load(makeData({ fixtures: [game()] }));
    toResults();
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
    expect(headerKicker()).toBe(`vs Wests · ${fmt(daysFromNow(6))}`);
    expect(document.querySelector(".nav button.active").textContent).toBe("Results");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    expect(rows()).toHaveLength(1);
  });

  it("hero, played: red label, score in the win colour with 'Win', Directions link, no kit or arrive pills, focus reads 'Focus that week'", async () => {
    await load(makeData({ fixtures: [played({ strip: "Red", focusTitle: "Passing", focusQuestion: "Can you pass safely", focusPoints: "Look before you pass\nPlay to a teammate" })] }));
    toResults();
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 5"));
    expect(document.querySelector(".mh-label").textContent).toBe(`Round 5 · Home · ${fmt(daysFromNow(-14))}`);
    expect(document.querySelector(".mu-big").textContent).toBe("3–1");
    expect(document.querySelector(".mu-big").className).toBe("mu-big win");
    expect(document.querySelector(".mu-sub").textContent).toBe("Win");
    expect(document.querySelector(".mu-crest.ours")).toBeTruthy();
    expect(document.querySelector(".mu-disc").textContent).toBe("R");
    const dir = screen.getByRole("link", { name: "Directions" });
    expect(dir.getAttribute("href")).toBe("https://www.google.com/maps/search/?api=1&query=Perry%20Park");
    expect(dir.getAttribute("target")).toBe("_blank");
    expect(document.querySelector(".mpills")).toBeNull();
    expect(screen.queryByText("Edit")).toBeNull(); // parent view
    expect(screen.queryByText("Who's in")).toBeNull(); // played
    expect(screen.getByText("Focus that week")).toBeTruthy();
    expect(screen.getByText("Passing").className).toBe("fc-title");
    expect(screen.getByText("Can you pass safely").className).toBe("fc-q");
    expect(document.querySelectorAll(".fc-pt")).toHaveLength(2);
    expect(screen.getByText(/One thing for the kids to think about on .* — Coach Byron/)).toBeTruthy();
  });

  it("hero, upcoming: kick-off in red with the date under it, kit and Arrive pills, the duties card and 'This week's focus'", async () => {
    await load(makeData({ players: kids, fixtures: [game({ strip: "Blue", fruit: "p2", focusTitle: "Dribbling" })] }));
    toResults();
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
    expect(document.querySelector(".mu-big").textContent).toBe("09:00");
    expect(document.querySelector(".mu-big").className).toBe("mu-big");
    const d = new Date(daysFromNow(6) + "T00:00:00");
    expect(document.querySelector(".mu-sub").textContent).toBe(`${DOW[d.getDay()]} ${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "long" })}`);
    expect(document.querySelector(".mu-sub").className).toBe("mu-sub up");
    expect(screen.getByText("Blue kit").className).toBe("mpill kit");
    expect(screen.getByText("Arrive 08:30").className).toBe("mpill");
    const duties = screen.getByRole("button", { name: "Duties" });
    expect(within(duties).getByText("Alex S.'s family")).toBeTruthy();
    expect(within(duties).getByText("Not assigned yet")).toBeTruthy();
    expect(screen.getByText("This week's focus")).toBeTruthy();
    fireEvent.click(duties);
    expect(await screen.findByText(/Two jobs each week/)).toBeTruthy();
  });

  it("cancelled hero reads 'Cancelled' / 'Called off' in red, with no Who's in, duties or Match day card", async () => {
    await load(makeData({ players: kids, fixtures: [
      { id: "c1", round: 1, status: "cancelled", dateISO: daysFromNow(6), time: "09:00", opponent: "A", homeAway: "H", fruit: "p1", availability: {} }
    ] }));
    await enterCoachMode();
    toResults();
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 1"));
    expect(document.querySelector(".mu-big").textContent).toBe("Cancelled");
    expect(document.querySelector(".mu-big").className).toBe("mu-big loss");
    expect(document.querySelector(".mu-sub").textContent).toBe("Called off");
    expect(screen.queryByText("Who's in")).toBeNull();
    expect(screen.queryByRole("button", { name: "Duties" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Match day" })).toBeNull();
    expect(document.querySelector(".mpills")).toBeNull();
  });

  it("no-score hero reads '–' / 'No score'", async () => {
    await load(makeData({ fixtures: [{ id: "n2", round: 2, status: "played", dateISO: daysFromNow(-20), time: "09:00", opponent: "B", homeAway: "H", us: null, them: null, availability: {} }] }));
    toResults();
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 2"));
    expect(document.querySelector(".mu-big").textContent).toBe("–");
    expect(document.querySelector(".mu-big").className).toBe("mu-big none");
    expect(document.querySelector(".mu-sub").textContent).toBe("No score");
  });

  it("goals: one row per scorer with the goal count; tapping pushes the Player screen; no scorers gets the quiet card", async () => {
    await load(makeData({ players: kids, fixtures: [played({ goals: [{ pid: "p1", n: 2 }, { pid: "p3", n: 1 }] })] }));
    toResults();
    fireEvent.click(rows()[0]);
    const goals = (await screen.findByText("Goals", { selector: ".label" })).closest(".card");
    const gr = goals.querySelectorAll(".goalrow");
    expect(gr).toHaveLength(2);
    expect(gr[0].querySelector(".gr-disc").textContent).toBe("SS");
    expect(gr[0].querySelector(".gr-name").textContent).toBe("Sam Smith");
    expect(gr[0].querySelector(".gr-n").textContent).toBe("2 goals");
    expect(gr[1].querySelector(".gr-n").textContent).toBe("1 goal");
    expect(screen.queryByText("No scorers recorded for this one.")).toBeNull();
    fireEvent.click(gr[0]);
    await waitFor(() => expect(headerTitle()).toBe("Sam Smith"));
    expect(headerKicker()).toBe("#7 · FWD");
    expect(document.querySelector(".sheet")).toBeNull();
    cleanup();
    await load(makeData({ players: kids, fixtures: [played({ goals: [] })] }));
    toResults();
    fireEvent.click(rows()[0]);
    expect((await screen.findByText("No scorers recorded for this one.")).className).toBe("card quiet");
  });

  it("who's in: counts line, a parent's reply row opens the reply sheet and the In lands on the row; See everyone's replies pushes Who's in", async () => {
    meFetch(parentOf(["p1"], ["Sam Smith"]));
    await load(makeData({ players: kids, fixtures: [game({ availability: { p2: { status: "in" }, p3: { status: "out", reason: "Sick" } } })] }));
    await expectChip("Parent of Sam");
    toResults();
    fireEvent.click(rows()[0]);
    const who = (await screen.findByText("Who's in", { selector: ".label" })).closest(".card");
    expect(who.querySelector(".wi-count").textContent).toBe("1 in · 1 out · 1 no reply");
    expect(within(who).getByText("Sam S.")).toBeTruthy();
    expect(within(who).queryByText("Alex S.")).toBeNull();
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    fireEvent.click(within(who).getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    fireEvent.click(within(document.querySelector(".sheet")).getByRole("button", { name: "In" }));
    await waitFor(() => expect(within(who).getByRole("button", { name: "In" }).className).toBe("rr-btn in"));
    expect(who.querySelector(".wi-count").textContent).toBe("2 in · 1 out · 0 no reply");
    fireEvent.click(within(who).getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(headerKicker()).toBe(`Round 7 vs Wests · ${fmt(daysFromNow(6))} 09:00`);
    // Only Sam's row is editable here; the others are pills.
    expect(screen.getAllByRole("button", { name: "In" })).toHaveLength(1);
    expect(screen.getByText("Milo Park").closest(".av-row").querySelector(".st-pill").textContent).toBe("Sick");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
  });

  it("coach: Edit opens the fixture editor; Delete fixture removes it and pops back to Results", async () => {
    await load(makeData({ fixtures: [game(), played()] }));
    await enterCoachMode();
    toResults();
    expect(rows()).toHaveLength(2);
    fireEvent.click(rows()[1]); // the upcoming game, in the Fixtures card
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
    expect(document.querySelector(".mh-edit").textContent).toBe("Edit");
    expect(screen.getByText("No match video linked yet. Add one with Edit.").className).toBe("card quiet");
    fireEvent.click(screen.getByText("Edit"));
    expect(await screen.findByText("Edit fixture")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete fixture" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.fixtures.map((f) => f.id)).toEqual(["r5"]);
    expect(saved.isSample).toBe(false);
    await waitFor(() => expect(headerTitle()).toBe("Test FC")); // the match screen popped itself
    expect(document.querySelector(".sheet")).toBeNull();
    expect(rows()).toHaveLength(1);
    expect(within(card("Fixtures")).getByText("No fixtures yet.")).toBeTruthy();
  });

  it("a Veo link is a link card that opens in a new tab; YouTube embeds inside a Match video card with chapter chips", async () => {
    await load(makeData({ fixtures: [played({ video: "https://app.veo.co/matches/abc" })] }));
    toResults();
    fireEvent.click(rows()[0]);
    const link = (await screen.findByText("Match video")).closest("a");
    expect(link.className).toBe("card linkcard");
    expect(link.getAttribute("href")).toBe("https://app.veo.co/matches/abc");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(within(link).getByText("Watch on Veo")).toBeTruthy();
    expect(document.querySelector(".vidwrap")).toBeNull();
    cleanup();
    await load(makeData({ fixtures: [played({ video: "https://youtu.be/dQw4w9WgXcQ", chapters: [{ label: "Kick-off", t: 0 }, { label: "2nd half", t: 1500 }] })] }));
    toResults();
    fireEvent.click(rows()[0]);
    const vid = (await screen.findByText("Match video", { selector: ".label" })).closest(".card");
    expect(vid.querySelector(".vidwrap iframe").getAttribute("src")).toContain("youtube.com/embed/dQw4w9WgXcQ");
    fireEvent.click(within(vid).getByText("2nd half"));
    await waitFor(() => expect(vid.querySelector("iframe").getAttribute("src")).toContain("start=1500"));
    expect(screen.queryByText(/No match video linked yet/)).toBeNull(); // parent, and there is a video
  });

  it("parents see nothing for a missing video; the schedule-changed card is a plain card with a coach Dismiss", async () => {
    const f = game({ schedChanges: [{ field: "Time", oldText: "09:00", newText: "10:30", at: Date.now() }] });
    await load(makeData({ fixtures: [f] }));
    toResults();
    fireEvent.click(rows()[0]);
    const chg = (await screen.findByText("Schedule changed")).closest(".card");
    expect(within(chg).getByText("10:30").className).toBe("chg-new");
    expect(screen.queryByText(/No match video linked yet/)).toBeNull();
    expect(screen.queryByText("Dismiss")).toBeNull();
    expect(document.body.textContent).not.toMatch(/⚠/);
  });

  it("the Match detail header falls back to 'Match' without a round, and Calendar day rows push the same screen", async () => {
    await load(makeData({ fixtures: [game({ round: undefined })] }));
    fireEvent.click(screen.getByText("Details"));
    await waitFor(() => expect(headerTitle()).toBe("Match"));
    expect(document.querySelector(".mh-label").textContent).toBe(`Home · ${fmt(daysFromNow(6))}`);
  });
});

describe("S4 Calendar — Direction C", () => {
  // Everything is relative to the month the suite runs in: the grid shows the
  // current month first, and "the other month" is the next one (previous in December).
  const today = new Date();
  const y = today.getFullYear(), m = today.getMonth();
  const todayISO = isoLocal(today);
  const other = m === 11 ? 10 : m + 1;
  const mm = (mo) => String(mo + 1).padStart(2, "0");
  const monthName = (mo) => new Date(y, mo, 1).toLocaleDateString("en-AU", { month: "long" });
  const FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  // First day of this month falling on `weekday`.
  const firstOn = (weekday) => 1 + ((weekday - new Date(y, m, 1).getDay() + 7) % 7);

  const meFetch = (me, feedUrl) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (feedUrl && String(url).includes("/api/feedinfo")) return Promise.resolve({ ok: true, json: async () => ({ feedUrl }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const parentOf = (playerIds, playerNames) => {
    const hat = { role: "parent", playerIds, playerNames };
    return { mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent", playerIds, playerNames, hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [] };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: todayISO, time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const training = (over = {}) => ({ id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: today.getDay(), startISO: daysFromNow(-60), untilISO: daysFromNow(60), time: "16:30", location: "JF O'Grady", availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const toCalendar = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Calendar"));
  const toOther = () => fireEvent.click(screen.getByRole("button", { name: m === 11 ? "Previous month" : "Next month" }));
  const cells = () => [...document.querySelectorAll(".cal-cell")];
  const cellFor = (day) => cells()[day - 1];
  const listCard = () => within(document.querySelector(".callist"));
  const sheet = () => document.querySelector(".sheet");

  it("the header kicker reads the shown month on Calendar and returns to division · age group on Home", async () => {
    await load(makeData());
    toCalendar();
    expect(headerKicker()).toBe(`${monthName(m)} ${y}`);
    expect(screen.getByText(`${monthName(m)} ${y}`, { selector: ".cg-month" })).toBeTruthy();
    toOther();
    expect(headerKicker()).toBe(`${monthName(other)} ${y}`);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Home"));
    expect(headerKicker()).toBe("Div 1 · U8");
  });

  it("the grid is Monday-first with the right leading blanks; today is red-tinted once another day is selected; the old grid is gone", async () => {
    await load(makeData({ fixtures: [] }));
    toCalendar();
    expect([...document.querySelectorAll(".cg-dow span")].map((s) => s.textContent)).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
    expect(document.querySelectorAll(".cal-blank").length).toBe((new Date(y, m, 1).getDay() + 6) % 7);
    expect(cells().length).toBe(daysInMonth);
    expect(cells()[0].querySelector(".n").textContent).toBe("1");
    expect(cells().every((c) => c.tagName === "BUTTON")).toBe(true);
    // Today starts selected (selected wins over today).
    const todayCell = cellFor(today.getDate());
    expect(todayCell.classList.contains("sel")).toBe(true);
    expect(todayCell.classList.contains("today")).toBe(false);
    // Tapping an empty day just selects it — no sheet.
    const otherDay = today.getDate() === 1 ? 2 : 1;
    fireEvent.click(cellFor(otherDay));
    expect(cellFor(otherDay).classList.contains("sel")).toBe(true);
    expect(todayCell.classList.contains("today")).toBe(true);
    expect(todayCell.classList.contains("sel")).toBe(false);
    expect(sheet()).toBeNull();
    expect(document.querySelector(".daycell, .grid7, .agitem, .addfab")).toBeNull();
    expect(screen.queryByText("Nothing scheduled this day.")).toBeNull();
  });

  it("a game day shows the opponent's 22px registry crest; an unknown club gets an initials disc", async () => {
    await load(makeData({ fixtures: [game({ opponent: "Oxley United U8 Eagles" }), game({ id: "f8", round: 8, opponent: "Wests", dateISO: `${y}-${mm(m)}-${String(today.getDate() === 1 ? 2 : 1).padStart(2, "0")}` })] }));
    toCalendar();
    const img = cellFor(today.getDate()).querySelector("img.cal-crest");
    expect(img.getAttribute("src")).toBe("/crests/oxley-united.png");
    expect(cellFor(today.getDate()).querySelector(".cal-dot")).toBeNull();
    const disc = cellFor(today.getDate() === 1 ? 2 : 1).querySelector(".cal-crest.ph");
    expect(disc.textContent).toBe("W");
    expect([...document.querySelectorAll("img.cal-crest")].every((i) => i.getAttribute("src").startsWith("/crests/"))).toBe(true); // registry files, never a hotlink
  });

  it("training and birthday dots, one per cell (birthday beats training); the legend shows Event only when an event exists", async () => {
    const trWeekday = (today.getDay() + 1) % 7;
    const bdayDay = firstOn(trWeekday); // a training day, so the birthday dot wins there
    const data = makeData({
      players: [{ ...kids[0], dob: `${y - 8}-${mm(m)}-${String(bdayDay).padStart(2, "0")}` }],
      fixtures: [],
      sessions: [training({ weekday: trWeekday })]
    });
    await load(data);
    toCalendar();
    expect(cellFor(bdayDay).querySelectorAll(".cal-dot").length).toBe(1);
    expect(cellFor(bdayDay).querySelector(".cal-dot").classList.contains("birthday")).toBe(true);
    const nextTraining = bdayDay + 7 <= daysInMonth ? bdayDay + 7 : bdayDay - 7;
    expect(cellFor(nextTraining).querySelector(".cal-dot.training")).toBeTruthy();
    expect([...document.querySelectorAll(".cg-legend span > span, .cg-legend span > img")].length).toBe(3);
    expect(document.querySelector(".cg-legend").textContent).toBe("GameTrainingBirthday");
    expect(document.querySelector(".cg-legend img").getAttribute("src")).toBe("/crests/olympic-fc.png");
    cleanup();
    const eventDay = firstOn((trWeekday + 1) % 7); // neither a training day nor the birthday
    await load({ ...data, sessions: [...data.sessions, { id: "e1", title: "Team photo", kind: "event", dateISO: `${y}-${mm(m)}-${String(eventDay).padStart(2, "0")}`, time: "10:00", location: "Clubhouse" }] });
    toCalendar();
    expect(document.querySelector(".cg-legend").textContent).toBe("GameTrainingBirthdayEvent");
    expect(cellFor(eventDay).querySelector(".cal-dot.event")).toBeTruthy();
  });

  it("tapping a day with items opens the day sheet (title, rows without the day column); a game row there pushes Match detail", async () => {
    await load(makeData({ players: kids, fixtures: [game({ opponent: "Oxley United U8 Eagles" })], sessions: [training()] }));
    toCalendar();
    fireEvent.click(cellFor(today.getDate()));
    expect(await screen.findByText(`${FULL[today.getDay()]} ${today.getDate()} ${monthName(m)}`, { selector: ".day-title" })).toBeTruthy();
    const rows = sheet().querySelectorAll(".wk-row");
    expect(rows.length).toBe(2);
    expect(sheet().querySelector(".wk-day")).toBeNull();
    expect(within(rows[0]).getByText("vs Oxley United U8 Eagles")).toBeTruthy();
    expect(within(rows[0]).getByText("09:00 · Perry Park")).toBeTruthy();
    expect(within(rows[1]).getByText("Training")).toBeTruthy();
    expect(within(rows[1]).getByText("0 in · 3 to reply").classList.contains("wk-pill")).toBe(true);
    fireEvent.click(rows[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
    expect(sheet()).toBeNull();
  });

  it("a training row in the day sheet opens the session sheet", async () => {
    await load(makeData({ players: kids, fixtures: [], sessions: [training()] }));
    toCalendar();
    fireEvent.click(cellFor(today.getDate()));
    fireEvent.click(await screen.findByText("Training", { selector: ".sheet .wk-title" }));
    expect(await screen.findByText("Training", { selector: ".sheet h2" })).toBeTruthy();
  });

  it("list card: 'Coming up in {Month}' for this month (from today), '{Month}' after navigating, calm empty copy; a birthday row has no emoji and opens the player", async () => {
    const data = makeData({
      players: [{ ...kids[0], dob: `${y - 8}-${mm(other)}-15` }],
      fixtures: [game(), game({ id: "old", round: 6, dateISO: `${y}-${mm(m)}-${String(today.getDate() === 1 ? 2 : 1).padStart(2, "0")}`, opponent: "Rovers" })]
    });
    await load(data);
    toCalendar();
    expect(listCard().getByText(`Coming up in ${monthName(m)}`).className).toBe("label");
    const past = today.getDate() > 1;
    expect(listCard().queryByText("vs Rovers")).toBe(past ? null : listCard().getByText("vs Rovers"));
    expect(listCard().getByText("vs Wests")).toBeTruthy();
    toOther();
    expect(listCard().getByText(monthName(other)).className).toBe("label");
    expect(listCard().getByText("Sam S. turns 8").className).toBe("wk-title");
    expect(listCard().getByText("Birthday").className).toBe("wk-meta");
    expect(document.body.textContent).not.toMatch(/🎂/);
    fireEvent.click(listCard().getByText("Sam S. turns 8"));
    await waitFor(() => expect(headerTitle()).toBe("Sam Smith"));
    expect(document.querySelector(".ph-name").textContent).toBe("Sam Smith");
    // A month with nothing in it.
    cleanup();
    await load(makeData({ fixtures: [] }));
    toCalendar();
    toOther();
    expect(listCard().getByText(`Nothing scheduled in ${monthName(other)}.`).className).toBe("wk-empty");
    expect(screen.queryByText("Nothing on this day. Enjoy the rest.")).toBeNull();
  });

  it("rows carry the parent's own-child pill for a game and a training occurrence", async () => {
    meFetch(parentOf(["p1"], ["Sam Smith"]));
    // The session ends today so the list has exactly one training occurrence.
    await load(makeData({ players: kids, fixtures: [game({ availability: { p1: { status: "in" } } })], sessions: [training({ untilISO: todayISO, availability: { [todayISO]: { p1: { status: "out", reason: "Sick" } } } })] }));
    await expectChip("Parent of Sam");
    toCalendar();
    const rows = await waitFor(() => { const r = document.querySelectorAll(".callist .wk-row"); expect(r.length).toBe(2); return r; });
    expect(within(rows[0]).getByText("vs Wests")).toBeTruthy();
    expect(within(rows[0]).getByText("Sam's in").classList.contains("in")).toBe(true);
    expect(within(rows[1]).getByText("Training")).toBeTruthy();
    expect(within(rows[1]).getByText("Sam's out").classList.contains("out")).toBe(true);
    expect(rows[0].querySelector(".wk-dow").textContent).toBe(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][today.getDay()]);
    expect(rows[0].querySelector(".wk-num").textContent).toBe(String(today.getDate()));
    expect(screen.queryByText("Add training / activity")).toBeNull(); // parents don't add sessions
  });

  it("the coach sees the counts pill on both rows and 'Add training / activity' opens the add sheet", async () => {
    await load(makeData({ players: kids, fixtures: [game({ availability: { p1: { status: "in" } } })], sessions: [training({ untilISO: todayISO, availability: { [todayISO]: { p1: { status: "out" } } } })] }));
    await enterCoachMode();
    toCalendar();
    const rows = document.querySelectorAll(".callist .wk-row");
    expect(rows.length).toBe(2);
    expect(within(rows[0]).getByText("1 in · 2 to reply").className).toBe("wk-pill nr");
    expect(within(rows[1]).getByText("0 in · 2 to reply").className).toBe("wk-pill nr");
    const add = listCard().getByText("Add training / activity");
    expect(add.className).toBe("ghostlink");
    fireEvent.click(add);
    expect(await screen.findByText("Add training / activity", { selector: ".sheet h2" })).toBeTruthy();
  });

  it("Add to your calendar: Google / Apple / Outlook links from the feed, Copy link flips to Copied, and there is no one-off download", async () => {
    const feed = "https://footballmgr.au/api/calendar?key=abc123";
    const webcal = "webcal://footballmgr.au/api/calendar?key=abc123";
    meFetch(parentOf(["p1"], ["Sam Smith"]), feed);
    await load(makeData());
    toCalendar();
    const google = await screen.findByText("Google");
    expect(google.tagName).toBe("A");
    expect(google.getAttribute("href")).toBe("https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal));
    expect(google.getAttribute("target")).toBe("_blank");
    expect(screen.getByText("Apple").getAttribute("href")).toBe(webcal);
    expect(screen.getByText("Outlook").getAttribute("href")).toBe("https://outlook.office.com/calendar/0/addfromweb?url=" + encodeURIComponent(feed) + "&name=Team%20Calendar");
    expect(screen.getByText("Add to your calendar").className).toBe("label");
    expect(screen.getByText("Subscribe once and it stays in sync when a game moves.")).toBeTruthy();
    expect(screen.getByText("Calendars refresh on their own schedule. Treat the link as team-private.")).toBeTruthy();
    fireEvent.click(screen.getByText("Copy link"));
    expect(screen.getByText("Copied")).toBeTruthy();
    expect(screen.queryByText(/one-off \.ics/)).toBeNull();
    expect(screen.queryByText("Subscribe to the team calendar")).toBeNull();
  });

  it("without /api/feedinfo there is no Add to your calendar card, and no one-off download", async () => {
    await load(makeData());
    toCalendar();
    expect(screen.queryByText("Add to your calendar")).toBeNull();
    expect(screen.queryByText(/one-off \.ics/)).toBeNull();
    expect(screen.queryByText("Google")).toBeNull();
    expect(screen.queryByText("Apple")).toBeNull();
    expect(screen.queryByText("Outlook")).toBeNull();
    expect(screen.queryByText("Copy link")).toBeNull();
  });
});

/* ---------------- S5 Squad + Player: Direction C ---------------- */

describe("S5 Squad + Player — Direction C", () => {
  const today = new Date();
  const todayISO = isoLocal(today);
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // "Fri, 24 July" for an ISO date, the way the hero writes a birthday.
  const bdayText = (iso) => { const d = new Date(iso + "T00:00:00"); return `${DOW[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const weekday = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long" });
  const fmt = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });

  // Account mode with a working /api/rsvp.
  const meFetch = (me) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: true, json: async () => ({ ok: true }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const account = (role, playerIds = [], playerNames = []) => {
    const hat = { role, playerIds, playerNames };
    return {
      mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role, playerIds, playerNames,
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: []
    };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const team = (over = {}) => ({ name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", headCoach: "Byron", ...over });
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const played = (over = {}) => ({ id: "f1", round: 1, status: "played", dateISO: daysFromNow(-14), opponent: "Rovers", homeAway: "H", us: 3, them: 1, availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const nav = (label) => fireEvent.click(within(screen.getByRole("navigation")).getByText(label));
  const rows = () => [...document.querySelectorAll(".prow")];
  const rowText = (r, sel) => r.querySelector(sel)?.textContent;
  const sheet = () => within(document.querySelector(".sheet"));
  const openPlayerRow = async (i = 0) => { fireEvent.click(rows()[i]); await waitFor(() => expect(headerTitle()).not.toBe("Test FC")); };

  it("the header kicker reads n players · m coaches on Squad (singular forms) and goes back to division · age group on Home", async () => {
    await load(makeData({ team: team(), players: kids }));
    nav("Squad");
    expect(await screen.findByText("Players", { selector: ".label" })).toBeTruthy();
    expect(headerKicker()).toBe("3 players · 1 coach");
    nav("Home");
    await waitFor(() => expect(headerKicker()).toBe("Div 1 · U8"));
    cleanup();
    await load(makeData({ team: team({ headCoach: "Byron", assistantCoach: "Dee" }), players: [kids[0]] }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    expect(headerKicker()).toBe("1 player · 2 coaches");
  });

  it("rows: shirt number, name, position tag by position, goals text with assists; guests come last with the blue number", async () => {
    const guest = { id: "p4", name: "Zac Guest", number: 2, position: "GK", guest: true, fromISO: daysFromNow(-10), untilISO: daysFromNow(10) };
    await load(makeData({
      team: team(), players: [...kids, guest],
      fixtures: [played({ goals: [{ pid: "p1", n: 2 }, { pid: "p3", n: 1 }], assists: [{ pid: "p2", n: 1 }, { pid: "p3", n: 2 }] })]
    }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    const r = rows();
    expect(r.map((x) => rowText(x, ".pr-num"))).toEqual(["7", "8", "9", "2"]);
    expect(r.map((x) => rowText(x, ".pr-name b"))).toEqual(["Sam Smith", "Alex Smith", "Milo Park", "Zac Guest"]);
    expect(r.map((x) => x.querySelector(".pos-pill").className)).toEqual(["pos-pill pos-FWD", "pos-pill pos-MID", "pos-pill pos-DEF", "pos-pill pos-GK"]);
    expect(r.map((x) => rowText(x, ".pr-goals"))).toEqual(["2 goals", "No goals yet · 1 assist", "1 goal · 2 assists", "No goals yet"]);
    expect(r[3].querySelector(".pr-num").className).toBe("pr-num guest");
    expect(rowText(r[3], ".guesttag")).toBe("Guest");
    expect(r[0].querySelector(".guesttag")).toBeNull();
    // Nothing from the old squad card survives: no photo square, no per-row pencil/trash, no fab.
    expect(document.querySelector(".pcard")).toBeNull();
    expect(document.querySelector(".addfab")).toBeNull();
    expect(document.querySelector(".prow .iconbtn")).toBeNull();
  });

  it("empty squad: 'No players yet.' and, for the coach, the Add player / Import player list footer that opens the editor and the import sheet", async () => {
    // Parents get no footer.
    await load(makeData({ team: team(), players: kids }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    expect(document.querySelector(".pr-foot")).toBeNull();
    expect(screen.queryByText("Add player")).toBeNull();
    cleanup();
    await load(makeData({ team: team(), players: [] }));
    await enterCoachMode();
    nav("Squad");
    expect((await screen.findByText("No players yet.")).className).toBe("pl-empty");
    const foot = document.querySelector(".pr-foot");
    expect(within(foot).getByText("Add player").className).toBe("ghostlink");
    fireEvent.click(within(foot).getByText("Add player"));
    expect(await screen.findByText("Add player", { selector: ".sheet h2" })).toBeTruthy();
    closeSheet();
    fireEvent.click(within(foot).getByText("Import player list"));
    expect(await screen.findByText("Import player list", { selector: ".sheet h2" })).toBeTruthy();
    closeSheet();
  });

  it("coach: a reply pill on every row and the '{Weekday} replies' meta; tapping the pill opens the reply sheet without leaving Squad, and In lands on the pill", async () => {
    meFetch(account("coach"));
    const g = game();
    await load(makeData({ team: team(), players: kids, fixtures: [g] }));
    await expectChip("Coach");
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    expect(screen.getByText(`${weekday(g.dateISO)} replies`).className).toBe("pl-meta");
    const r = rows();
    expect(r.map((x) => rowText(x, ".rr-btn"))).toEqual(["Reply", "Reply", "Reply"]);
    fireEvent.click(r[1].querySelector(".rr-btn"));
    expect(await screen.findByText("Reply for Alex", { selector: ".rs-title" })).toBeTruthy();
    expect(headerTitle()).toBe("Test FC"); // still on the Squad root — the row tap didn't fire
    expect(document.querySelector(".nav button.active").textContent).toBe("Squad");
    fireEvent.click(sheet().getByRole("button", { name: "In" }));
    await waitFor(() => expect(document.querySelector(".ov")).toBeNull());
    await waitFor(() => expect(rows()[1].querySelector(".rr-btn").className).toBe("rr-btn in"));
    expect(rows()[1].querySelector(".rr-btn").textContent).toBe("In");
    const body = JSON.parse(fetch.mock.calls.find((c) => String(c[0]).includes("/api/rsvp"))[1].body);
    expect(body).toMatchObject({ kind: "game", id: "f7", playerId: "p2", status: "in" });
  });

  it("parent: the pill sits on their own child's row only and there is no replies meta; a view-only account gets no pills; no upcoming game means no pills for anyone", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ team: team(), players: kids, fixtures: [game({ availability: { p1: { status: "out" } } })] }));
    await expectChip("Parent of Sam");
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    let r = rows();
    expect(r[0].querySelector(".rr-btn").className).toBe("rr-btn out");
    expect(r[0].querySelector(".rr-btn").textContent).toBe("Out");
    expect(r[1].querySelector(".rr-btn")).toBeNull();
    expect(r[2].querySelector(".rr-btn")).toBeNull();
    expect(screen.queryByText(/replies$/)).toBeNull();
    cleanup();
    meFetch(account("viewer"));
    await load(makeData({ team: team(), players: kids, fixtures: [game()] }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    expect(document.querySelector(".prow .rr-btn")).toBeNull();
    cleanup();
    meFetch(account("coach"));
    await load(makeData({ team: team(), players: kids, fixtures: [played()] }));
    await expectChip("Coach");
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    expect(document.querySelector(".prow .rr-btn")).toBeNull();
    expect(screen.queryByText(/replies$/)).toBeNull();
    // Every row still opens the player.
    r = rows();
    expect(r).toHaveLength(3);
    expect(r.every((x) => x.querySelector("svg"))).toBe(true);
  });

  it("tapping a row pushes the Player screen (name title, '#number · position' kicker); Back returns to Squad; a player without a number gets the position alone", async () => {
    await load(makeData({ team: team(), players: [...kids, { id: "p5", name: "Nell New", position: "MID" }] }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    fireEvent.click(screen.getByText("Milo Park"));
    await waitFor(() => expect(headerTitle()).toBe("Milo Park"));
    expect(headerKicker()).toBe("#9 · DEF");
    expect(document.querySelector(".sheet")).toBeNull();
    expect(document.querySelector(".ph-num").textContent).toBe("9");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    expect(screen.getByText("Players", { selector: ".label" })).toBeTruthy();
    fireEvent.click(screen.getByText("Nell New"));
    await waitFor(() => expect(headerTitle()).toBe("Nell New"));
    expect(headerKicker()).toBe("MID");
  });

  it("Coaches card: one row per named staff member, head coach in the red avatar, a WhatsApp button with the wa.me href, the mail fallback, no Call/Text chips; hidden without staff", async () => {
    await load(makeData({
      team: team({ headCoach: "", staff: [
        { role: "Head coach", name: "Damien Mifsud", mobile: "0400 111 222", email: "d@x.com" },
        { role: "Assistant coach", name: "Cameron Lee", mobile: "", email: "cam@x.com" },
        { role: "Manager", name: "", mobile: "0400 999 999" },
        { role: "Manager", name: "Pat Quiet" }
      ] }),
      players: kids
    }));
    nav("Squad");
    const card = (await screen.findByText("Coaches", { selector: ".label" })).closest(".card");
    const crows = card.querySelectorAll(".crow");
    expect(crows).toHaveLength(3);
    expect(crows[0].querySelector(".avatar").className).toBe("avatar head");
    expect(crows[0].querySelector(".avatar").textContent).toBe("D");
    expect(crows[1].querySelector(".avatar").className).toBe("avatar");
    expect(crows[0].querySelector(".cr-name").textContent).toBe("Damien Mifsud");
    expect(crows[0].querySelector(".cr-role").textContent).toBe("Head coach");
    const wa = within(card).getByRole("link", { name: "Message Damien Mifsud on WhatsApp" });
    expect(wa.getAttribute("href")).toBe("https://wa.me/61400111222");
    expect(wa.className).toBe("wa-sq");
    const mail = within(card).getByRole("link", { name: "Email Cameron Lee" });
    expect(mail.getAttribute("href")).toBe("mailto:cam@x.com");
    expect(mail.className).toBe("wa-sq mail");
    expect(crows[2].querySelector("a")).toBeNull();
    expect(within(card).queryByText("Call")).toBeNull();
    expect(within(card).queryByText("Text")).toBeNull();
    expect(screen.queryByText("Team staff")).toBeNull();
    cleanup();
    await load(makeData({ team: team({ headCoach: "" }), players: kids }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    expect(screen.queryByText("Coaches", { selector: ".label" })).toBeNull();
    expect(headerKicker()).toBe("3 players · 0 coaches");
  });

  it("Player hero: Anton number, name, position tag, and the birthday line — 'Turns N on …' with a real year, 'Birthday …' without, nothing without a dob; no cake emoji", async () => {
    const next = new Date(); next.setDate(next.getDate() + 10);
    const nextISO = isoLocal(next);
    const md = nextISO.slice(5);
    await load(makeData({
      team: team(),
      players: [
        { ...kids[0], dob: `${next.getFullYear() - 8}-${md}` },
        { ...kids[1], dob: `1900-${md}` },
        kids[2]
      ]
    }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    expect(document.querySelector(".ph-num").textContent).toBe("7");
    expect(document.querySelector(".ph-name").textContent).toBe("Sam Smith");
    expect(document.querySelector(".ph-row .pos-pill").className).toBe("pos-pill lg pos-FWD");
    expect(document.querySelector(".ph-bday").textContent).toBe(`Turns 8 on ${bdayText(nextISO)}`);
    expect(document.body.textContent).not.toMatch(/🎂/);
    expect(document.querySelector(".ph-edit")).toBeNull(); // parents don't edit
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(1);
    expect(document.querySelector(".ph-bday").textContent).toBe(`Birthday ${bdayText(nextISO)}`);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(2);
    expect(document.querySelector(".ph-bday")).toBeNull();
  });

  it("three tiles: Goals from played games, Games from match records, In goal from the gk field; the assists · minutes line only when there is something to say", async () => {
    await load(makeData({
      team: team(), players: kids,
      fixtures: [
        played({ id: "f1", goals: [{ pid: "p1", n: 1 }], assists: [{ pid: "p1", n: 2 }], gk: "p2", record: { savedAt: 1, minutes: [{ pid: "p1", min: 30 }, { pid: "p2", min: 30 }] } }),
        played({ id: "f2", round: 2, dateISO: daysFromNow(-7), gk: "p1", record: { savedAt: 1, minutes: [{ pid: "p1", min: 25.5 }] } }),
        game({ gk: "p1", goals: [{ pid: "p1", n: 9 }] })
      ]
    }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    const tiles = [...document.querySelectorAll(".ptiles .ptile")].map((t) => t.querySelector(".k").textContent + "=" + t.querySelector(".v").textContent);
    expect(tiles).toEqual(["Goals=1", "Games=2", "In goal=2"]);
    expect(document.querySelector(".pt-line").textContent).toBe("2 assists · 56 minutes");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(2);
    expect([...document.querySelectorAll(".ptiles .ptile .v")].map((v) => v.textContent)).toEqual(["0", "0", "0"]);
    expect(document.querySelector(".pt-line")).toBeNull();
  });

  it("reply card: label with round, date and time, 'Is Sam playing?' and the pill that opens the reply sheet — for the coach and the child's own parent; not for another parent or a viewer", async () => {
    meFetch(account("coach"));
    const g = game();
    await load(makeData({ team: team(), players: kids, fixtures: [g] }));
    await expectChip("Coach");
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    const card = document.querySelector(".card.preply");
    expect(card.querySelector(".label").textContent).toBe(`Round 7 · ${fmt(g.dateISO)} · 09:00`);
    expect(card.querySelector(".rr-name").textContent).toBe("Is Sam playing?");
    expect(card.querySelector(".rr-hint").textContent).toBe("Reply for Sam");
    fireEvent.click(within(card).getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "Out" }));
    await waitFor(() => expect(document.querySelector(".preply .rr-btn").className).toBe("rr-btn out"));
    expect(headerTitle()).toBe("Sam Smith");
    cleanup();
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ team: team(), players: kids, fixtures: [g] }));
    await expectChip("Parent of Sam");
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    expect(document.querySelector(".card.preply .rr-name").textContent).toBe("Is Sam playing?");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(1); // someone else's child
    expect(document.querySelector(".card.preply")).toBeNull();
    cleanup();
    meFetch(account("viewer"));
    await load(makeData({ team: team(), players: kids, fixtures: [g] }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    expect(document.querySelector(".card.preply")).toBeNull();
  });

  it("Family card: the coach sees each guardian (name, DM Mono phone, mailto, WhatsApp href); the child's own parent sees it too; another parent gets the privacy line; no guardians reads 'No family contacts yet.'", async () => {
    const withFamily = [
      { ...kids[0], guardians: [{ name: "Kate Smith", mobile: "0400 222 333", email: "kate@x.com" }, { name: "", mobile: "", email: "second@x.com" }] },
      { ...kids[1], parentName: "Jo Smith", parentContact: "0400 444 555" },
      kids[2]
    ];
    meFetch(account("coach"));
    await load(makeData({ team: team(), players: withFamily, fixtures: [] }));
    await expectChip("Coach");
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    let fam = (await screen.findByText("Family", { selector: ".label" })).closest(".card");
    const frows = fam.querySelectorAll(".fam-row");
    expect(frows).toHaveLength(2);
    expect(frows[0].querySelector(".fam-name").textContent).toBe("Kate Smith");
    expect(frows[0].querySelector(".fam-phone").textContent).toBe("0400 222 333");
    expect(frows[0].querySelector(".fam-mail").getAttribute("href")).toBe("mailto:kate@x.com");
    const wa = within(frows[0]).getByText("WhatsApp");
    expect(wa.getAttribute("href")).toBe("https://wa.me/61400222333");
    expect(wa.className).toBe("wa-btn");
    expect(frows[1].querySelector(".fam-name").textContent).toBe("Parent 2");
    expect(frows[1].querySelector(".fam-phone")).toBeNull();
    expect(within(frows[1]).queryByText("WhatsApp")).toBeNull();
    expect(within(fam).queryByText("Call")).toBeNull();
    expect(screen.queryByText("Contact details are only shown to the family and the coaches.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(1); // legacy single-parent fields
    fam = (await screen.findByText("Family", { selector: ".label" })).closest(".card");
    expect(fam.querySelector(".fam-name").textContent).toBe("Jo Smith");
    expect(fam.querySelector(".fam-phone").textContent).toBe("0400 444 555");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(2); // nobody recorded
    fam = (await screen.findByText("Family", { selector: ".label" })).closest(".card");
    expect(fam.querySelector(".fam-empty").textContent).toBe("No family contacts yet.");
    cleanup();
    // The child's own parent: the Family card; another family's child: the privacy line only.
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ team: team(), players: withFamily, fixtures: [] }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    expect((await screen.findByText("Family", { selector: ".label" })).closest(".card").querySelector(".fam-name").textContent).toBe("Kate Smith");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    await openPlayerRow(1);
    expect(screen.getByText("Contact details are only shown to the family and the coaches.").className).toBe("privacy");
    expect(screen.queryByText("Family", { selector: ".label" })).toBeNull();
    expect(screen.queryByText("Jo Smith")).toBeNull();
  });

  it("the Ratings card carries the 'Coaches only' badge for the coach and is absent for a parent; a coach note still saves through /api/player-coach", async () => {
    stubNarrowRoutes();
    await load(makeData({ team: team(), players: kids }));
    await enterCoachMode();
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    const notes = (await screen.findByText("Ratings", { selector: ".label" })).closest(".card");
    expect(notes.className).toBe("card notes");
    expect(within(notes).getByText("Coaches only").className).toBe("softbadge");
    expect(screen.queryByText("Coach only")).toBeNull();
    const ta = within(notes).getByLabelText("Coach note");
    fireEvent.change(ta, { target: { value: "Quick feet" } });
    fireEvent.blur(ta);
    await waitFor(() => expect(callTo("/api/player-coach")).toBeTruthy());
    expect(bodyOf("/api/player-coach")).toMatchObject({ playerId: "p1", note: "Quick feet" });
    expect(storage.set).not.toHaveBeenCalled();
    cleanup();
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ team: team(), players: kids }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(0);
    expect(screen.queryByText("Ratings")).toBeNull();
    expect(screen.queryByText("Coaches only")).toBeNull();
  });

  it("coach: Edit opens the player editor; Remove player persists the squad without them (sample flag cleared) and the screen pops back to Squad", async () => {
    await load(makeData({ team: team(), players: kids, isSample: true }));
    await enterCoachMode();
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    await openPlayerRow(1);
    expect(headerTitle()).toBe("Alex Smith");
    fireEvent.click(screen.getByText("Edit", { selector: ".ph-edit" }));
    expect(await screen.findByText("Edit player", { selector: ".sheet h2" })).toBeTruthy();
    expect(screen.getByDisplayValue("Alex Smith")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove player" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.players.map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(saved.isSample).toBe(false);
    await waitFor(() => expect(headerTitle()).toBe("Test FC"));
    expect(document.querySelector(".sheet")).toBeNull();
    expect(screen.queryByText("Alex Smith")).toBeNull();
    expect(rows()).toHaveLength(2);
    expect(headerKicker()).toBe("2 players · 1 coach");
    // A new player has no Remove button.
    fireEvent.click(screen.getByText("Add player"));
    await screen.findByText("Add player", { selector: ".sheet h2" });
    expect(screen.queryByRole("button", { name: "Remove player" })).toBeNull();
  });

  it("guests: the tag on the row and the hero, the coach-only date range, ended guests listed for the coach as 'Guest · ended' and hidden from parents", async () => {
    const active = { id: "g1", name: "Zac Guest", number: 2, position: "GK", guest: true, fromISO: daysFromNow(-10), untilISO: daysFromNow(20) };
    const ended = { id: "g2", name: "Old Guest", number: 3, position: "DEF", guest: true, fromISO: daysFromNow(-30), untilISO: daysFromNow(-1) };
    await load(makeData({ team: team(), players: [...kids, ended, active] }));
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    let r = rows();
    expect(r.map((x) => rowText(x, ".pr-name b"))).toEqual(["Sam Smith", "Alex Smith", "Milo Park", "Zac Guest"]);
    expect(rowText(r[3], ".guesttag")).toBe("Guest");
    expect(r[3].querySelector(".pr-dates")).toBeNull();
    expect(headerKicker()).toBe("4 players · 1 coach");
    fireEvent.click(r[3]);
    await waitFor(() => expect(headerTitle()).toBe("Zac Guest"));
    expect(document.querySelector(".ph-row .guesttag").textContent).toBe("Guest");
    cleanup();
    await load(makeData({ team: team(), players: [...kids, ended, active] }));
    await enterCoachMode();
    nav("Squad");
    await screen.findByText("Players", { selector: ".label" });
    r = rows();
    expect(r.map((x) => rowText(x, ".pr-name b"))).toEqual(["Sam Smith", "Alex Smith", "Milo Park", "Zac Guest", "Old Guest"]);
    expect(r[3].querySelector(".pr-dates").textContent).toBe(`${fmt(active.fromISO)} → ${fmt(active.untilISO)}`);
    expect(rowText(r[4], ".guesttag")).toBe("Guest · ended");
    expect(r[4].querySelector(".guesttag").className).toBe("guesttag ended");
    expect(headerKicker()).toBe("5 players · 1 coach");
  });
});

// Players' last names. The import used to shorten "Leo Kelly" to "Leo K." and
// throw the rest away. Now the last name is kept in `surname` and the whole
// team sees the full name in the squad list and on the player's screen; tight
// spots (replies, duties, birthdays) keep the short name.
describe("Players' last names and the import sheet", () => {
  const kids = [
    { id: "p1", name: "Leo K.", surname: "Kelly", number: 7, position: "FWD" },
    { id: "p2", name: "Ana v.", surname: "van Dyk", number: 8, position: "MID" },
    { id: "p3", name: "Billie", number: 9, position: "DEF" }
  ];
  const team = (over = {}) => ({ name: "Test FC", division: "Div 1", ageGroup: "U9", coachPin: "", headCoach: "Byron", ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const nav = (label) => fireEvent.click(within(screen.getByRole("navigation")).getByText(label));
  const rows = () => [...document.querySelectorAll(".prow")];
  const names = () => rows().map((r) => r.querySelector(".pr-name b").textContent);
  const openSquad = async () => { nav("Squad"); await screen.findByText("Players", { selector: ".label" }); };
  const saved = () => JSON.parse(storage.set.mock.calls.at(-1)[1]);
  const account = (role, playerIds = [], playerNames = []) => {
    const hat = { role, playerIds, playerNames };
    return {
      mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role, playerIds, playerNames,
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: []
    };
  };
  const meFetch = (me) => fetch.mockImplementation((url) =>
    Promise.resolve(String(url).includes("/api/me") ? { ok: true, json: async () => me } : { ok: false, json: async () => ({}) }));
  const MAJESTRI = [
    "Role,FirstName,Surname,DateOfBirth,PrimaryContactFirstName,PrimaryContactSurname,PrimaryContactEmailAddress,PrimaryContactMobileNumber",
    "Coach,Byron,Smith,,,,,",
    "Player,Leo,Kelly,02/05/2017,Sam,Kelly,sam@example.com,0400000001",
    "Player,Ana,van Dyk,11/09/2017,Rita,van Dyk,rita@example.com,0400000002"
  ].join("\n");
  const openImport = async () => {
    fireEvent.click(within(document.querySelector(".pr-foot")).getByText("Import player list"));
    await screen.findByText("Import player list", { selector: ".sheet h2" });
  };
  const paste = (text) => fireEvent.change(screen.getByLabelText("Player list"), { target: { value: text } });
  const fileInput = () => document.querySelector(".sheet .filebtn input[type=file]");
  const upload = (text, name = "TeamContactList.csv") => fireEvent.change(fileInput(), { target: { files: [new File([text], name, { type: "text/csv" })] } });
  const sheetButton = () => document.querySelector(".sheet .btn");
  // The sheet's preview, one line per kind of change.
  const statusLines = () => [...screen.getByRole("status").children].map((el) => el.textContent);

  it("a coach sees full names in the squad list, on the player's screen and in its header", async () => {
    await load(makeData({ team: team(), players: kids }));
    await enterCoachMode();
    await openSquad();
    expect(names()).toEqual(["Leo Kelly", "Ana van Dyk", "Billie"]);
    fireEvent.click(rows()[1]);
    await waitFor(() => expect(headerTitle()).toBe("Ana van Dyk"));
    expect(document.querySelector(".ph-name").textContent).toBe("Ana van Dyk");
  });

  it("so does everyone else: a parent sees every child's full name, their own or not", async () => {
    meFetch(account("parent", ["p1"], ["Leo K."]));
    await load(makeData({ team: team(), players: kids }));
    await expectChip("Parent of Leo");
    await openSquad();
    expect(names()).toEqual(["Leo Kelly", "Ana van Dyk", "Billie"]);
    fireEvent.click(rows()[1]); // someone else's child
    await waitFor(() => expect(headerTitle()).toBe("Ana van Dyk"));
    expect(document.querySelector(".ph-name").textContent).toBe("Ana van Dyk");
  });

  it("and so does a page before its sign-in is known, and a view-only account", async () => {
    await load(makeData({ team: team(), players: kids }));
    await expectChip("Parent");
    await openSquad();
    expect(names()).toEqual(["Leo Kelly", "Ana van Dyk", "Billie"]);
    cleanup();
    meFetch(account("viewer"));
    await load(makeData({ team: team(), players: kids }));
    await waitForLoaded();
    await openSquad();
    expect(names()).toEqual(["Leo Kelly", "Ana van Dyk", "Billie"]);
  });

  it("tight spots keep the short name: Home never spells out a last name", async () => {
    const bday = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return `2017-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
    await load(makeData({ team: team(), players: [{ ...kids[0], dob: bday }, kids[1], kids[2]] }));
    await enterCoachMode();
    expect(document.body.textContent).toMatch(/Leo K\./);
    expect(document.body.textContent).not.toMatch(/Kelly/);
  });

  it("the player editor has a Last name field: it saves trimmed, and clearing it removes it", async () => {
    await load(makeData({ team: team(), players: kids }));
    await enterCoachMode();
    await openSquad();
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(headerTitle()).toBe("Leo Kelly"));
    fireEvent.click(screen.getByText("Edit", { selector: ".ph-edit" }));
    await screen.findByText("Edit player", { selector: ".sheet h2" });
    expect(screen.getByLabelText("Name").value).toBe("Leo K.");
    expect(screen.getByLabelText("Last name").value).toBe("Kelly");
    expect(screen.getByText(/The squad list and the player's page show both\./)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "  Kelly-Jones " } });
    fireEvent.click(screen.getByText("Save player"));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    expect(saved().players[0]).toMatchObject({ id: "p1", name: "Leo K.", surname: "Kelly-Jones" });
    await waitFor(() => expect(document.querySelector(".ph-name").textContent).toBe("Leo Kelly-Jones"));
    // Clearing it drops the key rather than saving an empty string.
    fireEvent.click(screen.getByText("Edit", { selector: ".ph-edit" }));
    await screen.findByText("Edit player", { selector: ".sheet h2" });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "   " } });
    fireEvent.click(screen.getByText("Save player"));
    await waitFor(() => expect("surname" in saved().players[0]).toBe(false));
    await waitFor(() => expect(document.querySelector(".ph-name").textContent).toBe("Leo K."));
  });

  it("a new player can be given a last name straight away", async () => {
    await load(makeData({ team: team(), players: [] }));
    await enterCoachMode();
    await openSquad();
    fireEvent.click(screen.getByText("Add player"));
    await screen.findByText("Add player", { selector: ".sheet h2" });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Zed Q." } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Quinn" } });
    fireEvent.click(screen.getByText("Save player"));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    expect(saved().players).toHaveLength(1);
    expect(saved().players[0]).toMatchObject({ name: "Zed Q.", surname: "Quinn" });
    await waitFor(() => expect(names()).toEqual(["Zed Quinn"]));
  });

  it("uploading the CSV file works like pasting it: the file is read, previewed and imported with last names", async () => {
    await load(makeData({ team: team(), players: [] }));
    await enterCoachMode();
    await openSquad();
    await openImport();
    const label = document.querySelector(".sheet .filebtn");
    expect(label.textContent).toBe("Upload CSV");
    expect(fileInput().getAttribute("accept")).toContain(".csv");
    expect(sheetButton().textContent).toBe("Add players");
    expect(sheetButton().disabled).toBe(true);
    upload(MAJESTRI);
    await waitFor(() => expect(screen.getByLabelText("Player list").value).toBe(MAJESTRI));
    expect(screen.getByText("TeamContactList.csv")).toBeTruthy(); // "Loaded <file>"
    expect(label.textContent).toBe("Choose a different file");
    expect(statusLines()).toEqual(["Majestri export detected.", "Ready to add 2: Leo K., Ana v."]); // the coach row is skipped
    expect(sheetButton().textContent).toBe("Add 2 players");
    fireEvent.click(sheetButton());
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    expect(saved().players.map((p) => [p.name, p.surname, p.dob])).toEqual([["Leo K.", "Kelly", "2017-05-02"], ["Ana v.", "van Dyk", "2017-09-11"]]);
    await waitFor(() => expect(names()).toEqual(["Leo Kelly", "Ana van Dyk"]));
    expect(document.querySelector(".sheet")).toBeNull();
  });

  it("an uploaded file that starts with a byte-order mark still skips the coach rows", async () => {
    await load(makeData({ team: team(), players: [] }));
    await enterCoachMode();
    await openSquad();
    await openImport();
    upload("﻿" + MAJESTRI.replace(/\n/g, "\r\n"));
    await waitFor(() => expect(statusLines()).toEqual(["Majestri export detected.", "Ready to add 2: Leo K., Ana v."]));
  });

  it("a file that can't be read says so and leaves the paste box usable", async () => {
    await load(makeData({ team: team(), players: [] }));
    await enterCoachMode();
    await openSquad();
    await openImport();
    const RealReader = window.FileReader;
    window.FileReader = class { readAsText() { setTimeout(() => this.onerror && this.onerror(new Error("nope"))); } };
    try {
      upload("whatever");
      expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read that file. Try again, or paste the list instead.");
    } finally { window.FileReader = RealReader; }
    expect(screen.getByLabelText("Player list").value).toBe("");
    paste("Billie, 4");
    expect(sheetButton().textContent).toBe("Add 1 player");
  });

  it("importing the same list again fills in the last names on the players already there, without adding anyone twice", async () => {
    // A squad imported before last names were kept.
    const old = [
      { id: "p1", name: "Leo K.", number: 7, position: "FWD", dob: "2017-05-02", parentEmails: ["sam@example.com"], parentName: "Sam Kelly" },
      { id: "p2", name: "Ana v.", number: 8, position: "GK", dob: "2017-09-11", parentEmails: ["rita@example.com"], parentName: "Rita van Dyk" }
    ];
    await load(makeData({ team: team(), players: old }));
    await enterCoachMode();
    await openSquad();
    expect(names()).toEqual(["Leo K.", "Ana v."]);
    await openImport();
    upload(MAJESTRI);
    await waitFor(() => expect(statusLines()).toEqual(["Majestri export detected.", "Filling in missing details for 2 already in the squad: Leo K., Ana v."]));
    expect(sheetButton().textContent).toBe("Update 2 players");
    fireEvent.click(sheetButton());
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    // Same two players, same ids, numbers and positions; only the last names are new.
    expect(saved().players).toEqual([{ ...old[0], surname: "Kelly" }, { ...old[1], surname: "van Dyk" }]);
    await waitFor(() => expect(names()).toEqual(["Leo Kelly", "Ana van Dyk"]));
  });

  it("an import can add and update at once, and says so; when nothing would change there is nothing to save", async () => {
    await load(makeData({ team: team(), players: [{ id: "p1", name: "Leo K.", number: 7, position: "FWD", dob: "2017-05-02" }] }));
    await enterCoachMode();
    await openSquad();
    await openImport();
    paste(MAJESTRI);
    expect(statusLines()).toEqual(["Majestri export detected.", "Ready to add 1: Ana v.", "Filling in missing details for 1 already in the squad: Leo K."]);
    expect(sheetButton().textContent).toBe("Add 1 and update 1");
    fireEvent.click(sheetButton());
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    expect(saved().players.map((p) => [p.id === "p1", p.name, p.surname])).toEqual([[true, "Leo K.", "Kelly"], [false, "Ana v.", "van Dyk"]]);
    // The list sorts by shirt number: Ana took 2 (her place among the players in the list), Leo keeps 7.
    await waitFor(() => expect(names()).toEqual(["Ana van Dyk", "Leo Kelly"]));
    // Import it a third time: everyone is up to date.
    storage.set.mockClear();
    await openImport();
    paste(MAJESTRI);
    expect(statusLines()).toEqual(["Majestri export detected.", "2 already up to date."]);
    expect(sheetButton().textContent).toBe("Nothing to change");
    expect(sheetButton().disabled).toBe(true);
    fireEvent.click(sheetButton());
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("an unreadable paste says so and offers nothing to save", async () => {
    await load(makeData({ team: team(), players: [] }));
    await enterCoachMode();
    await openSquad();
    await openImport();
    paste("Role,FirstName,Surname"); // a Majestri header with no players under it
    expect(statusLines()).toEqual(["Majestri export detected.", "Nothing readable yet. Check the format."]);
    expect(sheetButton().disabled).toBe(true);
  });
});

describe("S6 Availability — Direction C", () => {
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const fmt = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  const weekday = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long" });
  const wd = (iso) => DOW[new Date(iso + "T00:00:00").getDay()];
  // "Sat 13 Jun" — the way the reminder text writes a date.
  const nd = (iso) => { const d = new Date(iso + "T00:00:00"); return `${wd(iso)} ${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "short" })}`; };

  const meFetch = (me, rsvpOk = true) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: rsvpOk, json: async () => ({ ok: rsvpOk }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const hatOf = (role, playerIds = [], playerNames = [], extra = {}) => {
    const hat = { role, playerIds, playerNames, ...extra };
    return {
      mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role, playerIds, playerNames,
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [], ...extra
    };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF", guardians: [{ name: "Jo Park", mobile: "0400 000 000" }] }
  ];
  // The game is six days out; the weekly training lands two days before it
  // (and so pairs as the training closest before the game).
  const gameISO = daysFromNow(6), trainISO = daysFromNow(4);
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: gameISO, time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const training = (over = {}) => ({ id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: new Date(trainISO + "T00:00:00").getDay(), startISO: daysFromNow(-30), untilISO: daysFromNow(60), time: "16:30", location: "JF O'Grady", availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  // Home "Details" -> Match detail -> "See everyone's replies" -> Who's in.
  const openWhosIn = async () => {
    fireEvent.click(await screen.findByText("Details"));
    fireEvent.click(await screen.findByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
  };
  const tiles = () => [...document.querySelectorAll(".wi-tile .v")].map((e) => e.textContent);
  const rows = () => [...document.querySelectorAll(".av-row")];
  const names = () => rows().map((r) => r.querySelector(".av-name span").textContent);
  const rowOf = (name) => screen.getByText(name, { selector: ".av-name span" }).closest(".av-row");
  const segTabs = () => [...document.querySelectorAll(".wi-seg button")];
  const rsvpBodies = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/rsvp")).map((c) => JSON.parse(c[1].body));
  const lastRsvp = () => rsvpBodies().at(-1);
  const toast = () => document.querySelector(".toast")?.textContent;

  it("game: the header kicker, three count tiles and the list sorted in → out → no reply with who replied in the hint; no Game / Training control without a training", async () => {
    await load(makeData({ players: kids, fixtures: [game({ availability: { p2: { status: "in", by: "Coach" }, p3: { status: "out", reason: "Sick", by: "Milo Park" } } })] }));
    await enterCoachMode();
    await openWhosIn();
    expect(headerKicker()).toBe(`Round 7 vs Wests · ${fmt(gameISO)} 09:00`);
    expect(document.querySelector(".wi-seg")).toBeNull();
    expect(tiles()).toEqual(["1", "1", "1"]);
    expect([...document.querySelectorAll(".wi-tile .k")].map((e) => e.textContent)).toEqual(["In", "Out", "No reply"]);
    expect(document.querySelector(".wi-tile.in").querySelector(".v").textContent).toBe("1");
    expect(names()).toEqual(["Alex Smith", "Milo Park", "Sam Smith"]);
    expect(rows().map((r) => r.querySelector(".pos-pill").textContent)).toEqual(["MID", "DEF", "FWD"]);
    expect(rowOf("Alex Smith").querySelector(".av-hint").textContent).toBe("In · Coach");
    expect(rowOf("Sam Smith").querySelector(".av-hint").textContent).toBe("No reply yet");
    // The coach's Out row carries the reason select in the hint line, then who replied.
    const milo = rowOf("Milo Park");
    expect(milo.querySelector("select.av-reason").value).toBe("Sick");
    expect(within(milo).getByText("· Milo Park")).toBeTruthy();
    expect(within(milo).getByRole("button", { name: "Out" }).className).toBe("out on");
    expect(screen.getByText("As coach you can reply for anyone.").className).toBe("wi-foot");
    expect(screen.queryByText("Sign in to respond")).toBeNull();
  });

  it("coach: inline In / Out marks a player, tapping the chosen value clears it, Out shows the reason select and the POST carries the reason; Match detail reads the same count", async () => {
    meFetch(hatOf("coach"));
    await load(makeData({ players: kids, fixtures: [game()] }));
    await expectChip("Coach");
    await openWhosIn();
    const sam = () => rowOf("Sam Smith");
    expect(names()).toEqual(["Sam Smith", "Alex Smith", "Milo Park"]);
    fireEvent.click(within(sam()).getByRole("button", { name: "In" }));
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "game", id: "f7", playerId: "p1", status: "in" }));
    expect(within(sam()).getByRole("button", { name: "In" }).className).toBe("in on");
    expect(within(sam()).getByRole("button", { name: "Out" }).className).toBe("out");
    expect(sam().querySelector(".av-hint").textContent).toMatch(/^In · Coach · /);
    expect(tiles()).toEqual(["1", "0", "2"]);
    expect(toast()).toBe(`Sam's in for ${weekday(gameISO)}`);
    // Tapping the chosen value clears it.
    fireEvent.click(within(sam()).getByRole("button", { name: "In" }));
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "game", id: "f7", playerId: "p1", status: null }));
    expect(within(sam()).getByRole("button", { name: "In" }).className).toBe("in");
    expect(sam().querySelector(".av-hint").textContent).toBe("No reply yet");
    expect(tiles()).toEqual(["0", "0", "3"]);
    expect(toast()).toBe("Sam's reply cleared");
    // Out: the reason select appears in the hint line, defaulting to Away.
    fireEvent.click(within(sam()).getByRole("button", { name: "Out" }));
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "game", id: "f7", playerId: "p1", status: "out", reason: "Away" }));
    expect(within(sam()).getByRole("button", { name: "Out" }).className).toBe("out on");
    expect(sam().querySelector("select.av-reason").value).toBe("Away");
    expect(toast()).toBe(`Sam's out for ${weekday(gameISO)}`);
    fireEvent.change(sam().querySelector("select.av-reason"), { target: { value: "Sick" } });
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "game", id: "f7", playerId: "p1", status: "out", reason: "Sick" }));
    expect(sam().querySelector("select.av-reason").value).toBe("Sick");
    expect(tiles()).toEqual(["0", "1", "2"]);
    expect(names()).toEqual(["Sam Smith", "Alex Smith", "Milo Park"]); // out sorts above no reply
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("0 in · 1 out · 2 no reply")).toBeTruthy();
  });

  it("parent: own child rows are tinted with a Reply pill that opens the reply sheet; other rows are status pills; the footnote names the children; no nudge", async () => {
    meFetch(hatOf("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ players: kids, fixtures: [game({ availability: { p3: { status: "out", reason: "Sick", by: "Milo Park" } } })] }));
    await expectChip("Parent of Sam");
    await openWhosIn();
    const sam = () => rowOf("Sam Smith");
    expect(sam().className).toBe("av-row mine");
    expect(rowOf("Alex Smith").className).toBe("av-row");
    expect(rowOf("Alex Smith").querySelector(".st-pill").textContent).toBe("No reply");
    expect(rowOf("Milo Park").querySelector(".st-pill").className).toBe("st-pill out");
    expect(rowOf("Milo Park").querySelector(".st-pill").textContent).toBe("Sick");
    expect(document.querySelector(".av-seg")).toBeNull();
    expect(document.querySelector("select")).toBeNull();
    expect(screen.queryByText(/Nudge the/)).toBeNull();
    expect(screen.getByText("You can reply for Sam. Coaches can reply for anyone.").className).toBe("wi-foot");
    fireEvent.click(within(sam()).getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    expect(document.querySelector(".sheet .gb-title").textContent).toBe("vs Wests");
    expect(document.querySelector(".sheet .gb-meta").textContent).toBe(`${fmt(gameISO)} · 09:00 · Home`);
    expect(document.querySelector(".sheet .gb .ng-place").textContent).toBe("Perry Park");
    fireEvent.click(within(document.querySelector(".sheet")).getByRole("button", { name: "In" }));
    await waitFor(() => expect(document.querySelector(".sheet")).toBeNull());
    expect(within(sam()).getByRole("button", { name: "In" }).className).toBe("rr-btn in");
    expect(sam().querySelector(".av-hint").textContent).toMatch(/^In · Sam Smith · /);
    expect(tiles()).toEqual(["1", "1", "1"]);
    expect(names()).toEqual(["Sam Smith", "Milo Park", "Alex Smith"]);
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "game", id: "f7", playerId: "p1", status: "in" }));
    expect(toast()).toBe(`Sam's in for ${weekday(gameISO)}`);
  });

  it("a view-only account sees status pills only and the viewer footnote", async () => {
    meFetch(hatOf("viewer", [], [], { clubAdmin: true }));
    await load(makeData({ players: kids, fixtures: [game({ availability: { p1: { status: "in", by: "Sam Smith" } } })] }));
    await expectChip("Club admin (view only)");
    await openWhosIn();
    expect(document.querySelectorAll(".st-pill")).toHaveLength(3);
    expect(rowOf("Sam Smith").querySelector(".st-pill").className).toBe("st-pill in");
    expect(document.querySelector(".av-row button")).toBeNull();
    expect(document.querySelector(".av-row.mine")).toBeNull();
    expect(screen.queryByText(/Nudge the/)).toBeNull();
    expect(screen.getByText("Only coaches and families can reply.").className).toBe("wi-foot");
    expect(screen.queryByText("Sign in to respond")).toBeNull();
  });

  it("the Game / Training control appears when a training occurrence pairs with the game; switching swaps the kicker, tiles and list, and a training reply POSTs kind session with the occurrence", async () => {
    meFetch(hatOf("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({
      players: kids,
      fixtures: [game({ availability: { p2: { status: "in" } } })],
      sessions: [training({ availability: { [trainISO]: { p2: { status: "in" }, p3: { status: "out", reason: "Sick" } } } })]
    }));
    await expectChip("Parent of Sam");
    await openWhosIn();
    expect(segTabs().map((b) => b.textContent)).toEqual([`${wd(gameISO)} · Game`, `${wd(trainISO)} · Training`]);
    expect(segTabs().map((b) => b.className)).toEqual(["on", ""]);
    expect(tiles()).toEqual(["1", "0", "2"]);
    fireEvent.click(segTabs()[1]);
    expect(headerTitle()).toBe("Who's in");
    expect(headerKicker()).toBe(`Training · ${fmt(trainISO)} 16:30`);
    expect(segTabs().map((b) => b.className)).toEqual(["", "on"]);
    expect(tiles()).toEqual(["1", "1", "1"]);
    expect(names()).toEqual(["Alex Smith", "Milo Park", "Sam Smith"]);
    expect(rowOf("Milo Park").querySelector(".st-pill").textContent).toBe("Sick");
    expect(screen.getByText("You can reply for Sam. Coaches can reply for anyone.")).toBeTruthy();
    fireEvent.click(within(rowOf("Sam Smith")).getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    expect(document.querySelector(".sheet .gb-title").textContent).toBe("Training");
    expect(document.querySelector(".sheet .gb-meta").textContent).toBe(`${fmt(trainISO)} · 16:30`);
    expect(document.querySelector(".sheet .gb .ng-place").textContent).toBe(training().location); // where training is
    expect(document.querySelector(".sheet .gb .wk-ic.training svg")).toBeTruthy(); // training has no crest: its icon
    fireEvent.click(within(document.querySelector(".sheet")).getByRole("button", { name: "In" }));
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "session", id: "s1", occ: trainISO, playerId: "p1", status: "in" }));
    expect(toast()).toBe("Sam's in for training");
    expect(tiles()).toEqual(["2", "1", "0"]);
    expect(within(rowOf("Sam Smith")).getByRole("button", { name: "In" }).className).toBe("rr-btn in");
    // Back to the game: its own reply set, untouched.
    fireEvent.click(segTabs()[0]);
    expect(headerKicker()).toBe(`Round 7 vs Wests · ${fmt(gameISO)} 09:00`);
    expect(tiles()).toEqual(["1", "0", "2"]);
    expect(within(rowOf("Sam Smith")).getByRole("button", { name: "Reply" })).toBeTruthy();
    expect(rsvpBodies()).toHaveLength(1);
  });

  it("coach: Nudge copies the reminder, opens WhatsApp with it and says so honestly; Message a family directly lists each family with a Remind link when there is a mobile", async () => {
    meFetch(hatOf("coach"));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    await load(makeData({ players: kids, fixtures: [game({ availability: { p2: { status: "in", by: "Coach" } } })] }));
    await expectChip("Coach");
    await openWhosIn();
    const text = `Round 7 vs Wests, ${nd(gameISO)} 09:00. Still need In or Out from Sam and Milo.\n\n👉 Please log in to Football MGR to reply In or Out and see all the details:\n${window.location.origin + window.location.pathname}`;
    const btn = screen.getByRole("button", { name: "Nudge the 2 who haven't replied" });
    expect(btn.className).toBe("nudge");
    fireEvent.click(btn);
    expect(writeText).toHaveBeenCalledWith(text);
    expect(open).toHaveBeenCalledWith("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    expect(toast()).toBe("Reminder copied — paste it in the group");
    expect(document.body.textContent).not.toMatch(/Reminder sent/);
    // Per-family reminders under the button.
    const details = document.querySelector("details.fam-direct");
    expect(details.querySelector("summary").textContent).toBe("Message a family directly");
    const fam = [...details.querySelectorAll(".fd-row")];
    expect(fam.map((r) => r.querySelector(".fd-name").textContent)).toEqual(["Sam Smith", "Milo Park"]);
    expect(fam[0].querySelector(".fd-who")).toBeNull();
    expect(fam[0].querySelector(".fd-none").textContent).toBe("no contact");
    expect(fam[0].querySelector("a")).toBeNull();
    expect(fam[1].querySelector(".fd-who").textContent).toBe("Jo");
    const link = fam[1].querySelector("a.fd-link");
    expect(link.textContent).toBe("Remind");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("href")).toBe("https://wa.me/61400000000?text=" + encodeURIComponent(`Hi Jo, could you mark Milo In or Out for Round 7 vs Wests (${nd(gameISO)})? Thanks.\n\n👉 Please log in to Football MGR to reply In or Out and see all the details:\n${window.location.origin + window.location.pathname}`));
    // One left: the singular label. None left: no nudge at all.
    fireEvent.click(within(rowOf("Milo Park")).getByRole("button", { name: "In" }));
    expect(screen.getByRole("button", { name: "Nudge the 1 who hasn't replied" })).toBeTruthy();
    expect(document.querySelectorAll(".fd-row")).toHaveLength(1);
    fireEvent.click(within(rowOf("Sam Smith")).getByRole("button", { name: "Out" }));
    expect(screen.queryByText(/Nudge the/)).toBeNull();
    expect(screen.queryByText("Message a family directly")).toBeNull();
    open.mockRestore();
  });

  it("session sheet: the parent's own-child row opens the training reply sheet and comes back with the reply on the row; See everyone's replies opens the session Who's in", async () => {
    meFetch(hatOf("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ players: kids, fixtures: [game()], sessions: [training()] }));
    await expectChip("Parent of Sam");
    fireEvent.click((await screen.findAllByText("Training", { selector: ".wk-title" }))[0].closest(".wk-row"));
    const card = (await screen.findByText("Who's training?", { selector: ".label" })).closest(".card");
    expect(card.querySelector(".wi-count").textContent).toBe("0 in · 0 out · 3 no reply");
    expect(within(card).getByText("Sam S.")).toBeTruthy();
    expect(within(card).queryByText("Alex S.")).toBeNull();
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    expect(screen.queryByText(/Tap your player/)).toBeNull();
    expect(screen.queryByText(/chase non-responders/)).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    expect(document.querySelector(".sheet .gb-title").textContent).toBe("Training");
    expect(document.querySelector(".sheet .gb-meta").textContent).toBe(`${fmt(trainISO)} · 16:30`);
    expect(document.querySelector(".sheet .gb .ng-place").textContent).toBe(training().location); // where training is
    expect(document.querySelector(".sheet .gb .wk-ic.training svg")).toBeTruthy(); // training has no crest: its icon
    fireEvent.click(within(document.querySelector(".sheet")).getByRole("button", { name: "In" }));
    // Back on the session sheet, with the reply on the row and in the count.
    const card2 = (await screen.findByText("Who's training?", { selector: ".label" })).closest(".card");
    expect(within(card2).getByRole("button", { name: "In" }).className).toBe("rr-btn in");
    expect(card2.querySelector(".wi-count").textContent).toBe("1 in · 0 out · 2 no reply");
    await waitFor(() => expect(lastRsvp()).toEqual({ kind: "session", id: "s1", occ: trainISO, playerId: "p1", status: "in" }));
    expect(toast()).toBe("Sam's in for training");
    fireEvent.click(within(card2).getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(document.querySelector(".sheet")).toBeNull();
    expect(headerKicker()).toBe(`Training · ${fmt(trainISO)} 16:30`);
    expect(tiles()).toEqual(["1", "0", "2"]);
    expect(within(rowOf("Sam Smith")).getByRole("button", { name: "In" }).className).toBe("rr-btn in");
    // The training pairs with the next game, Game tab first.
    expect(segTabs().map((b) => b.textContent)).toEqual([`${wd(gameISO)} · Game`, `${wd(trainISO)} · Training`]);
    expect(segTabs().map((b) => b.className)).toEqual(["", "on"]);
  });

  it("a past training occurrence and its past game are read-only: pills only, no nudge, the 'has passed' footnote", async () => {
    const pastISO = daysFromNow(-2), pastGameISO = daysFromNow(-1);
    meFetch(hatOf("coach"));
    await load(makeData({
      players: kids,
      fixtures: [game({ dateISO: pastGameISO, availability: { p1: { status: "in", by: "Coach" } } })],
      sessions: [training({ weekday: new Date(pastISO + "T00:00:00").getDay(), availability: { [pastISO]: { p2: { status: "out", reason: "Sick", by: "Coach" } } } })]
    }));
    await expectChip("Coach");
    // Calendar -> that day -> the training row -> the session sheet.
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Calendar"));
    const d = new Date(pastISO + "T00:00:00");
    if (d.getMonth() !== new Date().getMonth()) fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    fireEvent.click(document.querySelectorAll(".cal-cell")[d.getDate() - 1]);
    fireEvent.click(await screen.findByText("Training", { selector: ".sheet .wk-title" }));
    const card = (await screen.findByText("Attendance", { selector: ".label" })).closest(".card");
    expect(card.querySelector(".wi-count").textContent).toBe("0 in · 1 out · 2 no reply");
    expect(card.querySelector(".replyrows")).toBeNull();
    expect(screen.queryByText("Sign in to respond")).toBeNull();
    fireEvent.click(within(card).getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(headerKicker()).toBe(`Training · ${fmt(pastISO)} 16:30`);
    expect(tiles()).toEqual(["0", "1", "2"]);
    expect(document.querySelector(".av-seg")).toBeNull();
    expect(document.querySelector(".av-row button")).toBeNull();
    expect(rowOf("Alex Smith").querySelector(".st-pill").textContent).toBe("Sick");
    expect(rowOf("Alex Smith").querySelector(".av-hint").textContent).toBe("Sick · Coach");
    expect(screen.queryByText(/Nudge the/)).toBeNull();
    expect(screen.getByText("This session has passed.").className).toBe("wi-foot");
    // The game the day after pairs with it and is read-only too.
    expect(segTabs().map((b) => b.textContent)).toEqual([`${wd(pastGameISO)} · Game`, `${wd(pastISO)} · Training`]);
    fireEvent.click(segTabs()[0]);
    expect(headerKicker()).toBe(`Round 7 vs Wests · ${fmt(pastGameISO)} 09:00`);
    expect(tiles()).toEqual(["1", "0", "2"]);
    expect(rowOf("Sam Smith").querySelector(".st-pill").className).toBe("st-pill in");
    expect(document.querySelector(".av-seg")).toBeNull();
    expect(screen.queryByText(/Nudge the/)).toBeNull();
    expect(screen.getByText("This game has passed.")).toBeTruthy();
  });

  it("a training with no game to pair shows no Game / Training control; the coach nudge counts everyone", async () => {
    await load(makeData({ players: kids, fixtures: [], sessions: [training()] }));
    await enterCoachMode();
    fireEvent.click((await screen.findAllByText("Training", { selector: ".wk-title" }))[0].closest(".wk-row"));
    const card = (await screen.findByText("Who's training?", { selector: ".label" })).closest(".card");
    fireEvent.click(within(card).getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(headerKicker()).toBe(`Training · ${fmt(trainISO)} 16:30`);
    expect(document.querySelector(".wi-seg")).toBeNull();
    expect(tiles()).toEqual(["0", "0", "3"]);
    expect(document.querySelectorAll(".av-seg")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Nudge the 3 who haven't replied" })).toBeTruthy();
    expect(screen.getByText("As coach you can reply for anyone.")).toBeTruthy();
  });
});

describe("S7 Duties — Direction C", () => {
  const fmt = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });

  // Account mode with a working /api/duty; `duty` overrides what the route answers.
  const meFetch = (me, duty = { ok: true, json: { ok: true } }) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/duty")) return Promise.resolve({ ok: duty.ok, status: duty.status, json: async () => duty.json });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const account = (role, playerIds = [], playerNames = []) => {
    const hat = { role, playerIds, playerNames };
    return {
      mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role, playerIds, playerNames,
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: []
    };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD", guardians: [{ name: "Jo Smith", mobile: "0400 000 000" }] },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const r5ISO = daysFromNow(-14), r7ISO = daysFromNow(6), r8ISO = daysFromNow(13);
  const played = (over = {}) => ({ id: "r5", round: 5, status: "played", dateISO: r5ISO, time: "09:00", opponent: "Rovers", homeAway: "A", venue: "X", us: 3, them: 1, availability: {}, fruit: "p2", gk: "p1", ...over });
  const game = (over = {}) => ({ id: "r7", round: 7, status: "upcoming", dateISO: r7ISO, time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const later = (over = {}) => ({ id: "r8", round: 8, status: "upcoming", dateISO: r8ISO, time: "10:30", opponent: "Lions", homeAway: "A", venue: "Lion Park", availability: {}, ...over });
  const team = (features) => ({ name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", headCoach: "Byron", ...(features ? { features } : {}) });
  const data = (over = {}) => makeData({ team: team(), players: kids, fixtures: [game(), played(), later()], ...over });
  const load = (d) => { storage.get.mockResolvedValue({ value: JSON.stringify(d) }); render(<App />); return waitForLoaded(); };
  // Home's Duties card pushes the Duties screen.
  const toDuties = async () => { fireEvent.click(await screen.findByRole("button", { name: "Duties" })); await screen.findByText(/each week:/); };
  const cards = () => [...document.querySelectorAll(".ducard")];
  const cardOf = (round) => cards().find((c) => c.querySelector(".du-round").textContent === `R${round}`);
  const slotOf = (card, label) => within(card).getByText(label).closest(".du-slot");
  const valueOf = (card, label) => slotOf(card, label).querySelector(".du-val").textContent;
  const sheet = () => within(document.querySelector(".sheet"));
  const toast = () => document.querySelector(".toast")?.textContent;
  const dutyBodies = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/duty")).map((c) => JSON.parse(c[1].body));

  it("intro line and header kicker follow the team's duties; no duties gives the turned-off card", async () => {
    await load(data());
    await toDuties();
    expect(document.querySelector(".du-intro").textContent).toBe("Two jobs each week: a family brings half-time fruit, and one player takes a turn in goal.");
    expect(headerKicker()).toBe("Fruit and goalkeeper rota");
    cleanup();
    await load(data({ team: team({ fruitDuty: true, gkDuty: true, jerseyDuty: true }) }));
    await toDuties();
    expect(document.querySelector(".du-intro").textContent).toBe("Three jobs each week: a family brings half-time fruit, one player takes a turn in goal, and a family washes the jerseys.");
    expect(headerKicker()).toBe("Fruit, goalkeeper and jersey rota");
    expect(cardOf(7).querySelectorAll(".du-slot")).toHaveLength(3);
    expect(within(cardOf(7)).getByText("Jerseys")).toBeTruthy();
    cleanup();
    await load(data({ team: team({ fruitDuty: true, gkDuty: false, jerseyDuty: false }) }));
    await toDuties();
    expect(document.querySelector(".du-intro").textContent).toBe("One job each week: a family brings half-time fruit.");
    expect(headerKicker()).toBe("Fruit rota");
    expect(cardOf(7).querySelectorAll(".du-slot")).toHaveLength(1);
    cleanup();
    await load(data({ team: team({ fruitDuty: false, gkDuty: false, jerseyDuty: false }), fixtures: [] }));
    fireEvent.click(screen.getByText("Duties ›"));
    expect(await screen.findByText("Duties are turned off")).toBeTruthy();
    expect(document.querySelector(".du-intro")).toBeNull();
    expect(headerKicker()).toBe("Turned off for this team");
  });

  it("one card per fixture in round order with the head row; past rounds fade; values are the family, the player, or 'Not assigned yet'", async () => {
    await load(data({ fixtures: [later(), game({ fruit: "p1", gk: "p3" }), played()] }));
    await toDuties();
    expect(cards().map((c) => c.querySelector(".du-round").textContent)).toEqual(["R5", "R7", "R8"]);
    expect(cards().map((c) => c.classList.contains("past"))).toEqual([true, false, false]);
    const r7 = cardOf(7);
    expect(r7.querySelector(".du-opp").textContent).toBe("vs Wests");
    expect(r7.querySelector(".du-date").textContent).toBe(fmt(r7ISO));
    expect(valueOf(r7, "Fruit duty")).toBe("Sam S.'s family");
    expect(valueOf(r7, "In goal")).toBe("Milo P.");
    expect(slotOf(r7, "In goal").querySelector(".du-val").className).toBe("du-val");
    const r8 = cardOf(8);
    expect(valueOf(r8, "Fruit duty")).toBe("Not assigned yet");
    expect(slotOf(r8, "Fruit duty").querySelector(".du-val").className).toBe("du-val none");
    expect(valueOf(cardOf(5), "Fruit duty")).toBe("Alex S.'s family");
    expect(valueOf(cardOf(5), "In goal")).toBe("Sam S.");
    expect(screen.queryByText("Sam Smith")).toBeNull();
  });

  it("a parent with one child: 'I'll do it' claims fruit at once — POST, optimistic value, toast, then 'Yours'", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(data());
    await expectChip("Parent of Sam");
    await toDuties();
    const r7 = cardOf(7);
    const fruit = slotOf(r7, "Fruit duty");
    expect(within(fruit).getByText("Tap to volunteer")).toBeTruthy();
    fireEvent.click(within(fruit).getByRole("button", { name: "I'll do it" }));
    expect(valueOf(r7, "Fruit duty")).toBe("Sam S.'s family");
    expect(toast()).toBe("Sam S.'s family on fruit for Round 7");
    await waitFor(() => expect(dutyBodies()).toEqual([{ fixtureId: "r7", duty: "fruit", playerId: "p1" }]));
    expect(within(fruit).queryByText("I'll do it")).toBeNull();
    expect(within(fruit).getByText("Yours")).toBeTruthy();
    expect(within(fruit).queryByText("Tap to volunteer")).toBeNull();
    expect(document.querySelector(".sheet")).toBeNull();
    expect(storage.set).not.toHaveBeenCalled(); // never a whole-document write
    // The other upcoming round still offers the claim; the past one never did.
    expect(within(cardOf(8)).getByRole("button", { name: "I'll do it" })).toBeTruthy();
    expect(cardOf(5).querySelector(".du-claim")).toBeNull();
  });

  it("a parent with two children picks whose family in the sheet; the whole slot row is tappable", async () => {
    meFetch(account("parent", ["p1", "p2"], ["Sam Smith", "Alex Smith"]));
    await load(data());
    await expectChip("Parent of Sam & Alex");
    await toDuties();
    fireEvent.click(slotOf(cardOf(7), "Fruit duty")); // the row, not the pill
    expect(sheet().getByText("Fruit duty · Round 7")).toBeTruthy();
    expect(sheet().getByText("vs Wests", { selector: ".gb-title" })).toBeTruthy();
    expect(document.querySelector(".sheet .gb-meta").textContent).toBe(`${fmt(r7ISO)} · 09:00 · Home`);
    expect(document.querySelector(".sheet .gb .ng-place").textContent).toBe("Perry Park"); // where the fruit, or the jerseys, are going
    expect(sheet().getByText("Half-time fruit for 3 kids — oranges or watermelon go down well. We'll let Coach Byron know it's sorted.")).toBeTruthy();
    const chips = sheet().getAllByRole("radio");
    expect(chips.map((c) => c.textContent)).toEqual(["Sam S.'s family", "Alex S.'s family"]);
    expect(chips.map((c) => c.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    fireEvent.click(chips[1]);
    fireEvent.click(sheet().getByRole("button", { name: "Yes, I'll bring fruit" }));
    expect(document.querySelector(".sheet")).toBeNull();
    expect(valueOf(cardOf(7), "Fruit duty")).toBe("Alex S.'s family");
    expect(toast()).toBe("Alex S.'s family on fruit for Round 7");
    await waitFor(() => expect(dutyBodies()).toEqual([{ fixtureId: "r7", duty: "fruit", playerId: "p2" }]));
    expect(dutyBodies()).toHaveLength(1);
  });

  it("jersey duty reads as a family duty for a parent: sheet copy, button and toast", async () => {
    meFetch(account("parent", ["p1", "p2"], ["Sam Smith", "Alex Smith"]));
    await load(data({ team: team({ fruitDuty: false, gkDuty: true, jerseyDuty: true }) }));
    await expectChip("Parent of Sam & Alex");
    await toDuties();
    fireEvent.click(within(slotOf(cardOf(7), "Jerseys")).getByRole("button", { name: "I'll do it" }));
    expect(sheet().getByText("Jerseys · Round 7")).toBeTruthy();
    expect(sheet().getByText("Take the jerseys home after the game and bring them back washed for the next one. We'll let Coach Byron know it's sorted.")).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "Yes, I'll wash the jerseys" }));
    expect(valueOf(cardOf(7), "Jerseys")).toBe("Sam S.'s family");
    expect(toast()).toBe("Sam S.'s family on jerseys for Round 7");
    await waitFor(() => expect(dutyBodies()).toEqual([{ fixtureId: "r7", duty: "jersey", playerId: "p1" }]));
  });

  it("a parent gets no control on the keeper slot, nor on a slot another family holds", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(data({ fixtures: [game({ fruit: "p3" }), later()] }));
    await expectChip("Parent of Sam");
    await toDuties();
    const r7 = cardOf(7);
    const gk = slotOf(r7, "In goal");
    expect(gk.querySelector(".softpill, .du-claim")).toBeNull();
    expect(gk.getAttribute("role")).toBeNull();
    expect(within(gk).queryByText(/Tap to/)).toBeNull();
    const fruit = slotOf(r7, "Fruit duty");
    expect(valueOf(r7, "Fruit duty")).toBe("Milo P.'s family");
    expect(fruit.querySelector(".softpill, .du-claim")).toBeNull();
    expect(within(fruit).queryByText(/Tap to/)).toBeNull();
    // Round 8's fruit is free: exactly one control on the whole screen.
    expect(document.querySelectorAll(".du-claim, .softpill")).toHaveLength(1);
    fireEvent.click(gk);
    expect(document.querySelector(".sheet")).toBeNull();
  });

  it("'Yours' opens the sheet; 'Can't do it after all' releases the claim — POST \"\" and the cleared toast", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]));
    await load(data({ fixtures: [game({ fruit: "p1" })] }));
    await expectChip("Parent of Sam");
    await toDuties();
    const r7 = cardOf(7);
    expect(valueOf(r7, "Fruit duty")).toBe("Sam S.'s family");
    fireEvent.click(within(slotOf(r7, "Fruit duty")).getByText("Yours"));
    expect(sheet().getByText("Fruit duty · Round 7")).toBeTruthy();
    expect(sheet().getByText("Your family is on fruit this round. Thanks!")).toBeTruthy();
    expect(sheet().queryByText(/Yes, I'll/)).toBeNull();
    fireEvent.click(sheet().getByRole("button", { name: "Can't do it after all" }));
    expect(document.querySelector(".sheet")).toBeNull();
    expect(valueOf(r7, "Fruit duty")).toBe("Not assigned yet");
    expect(toast()).toBe("Fruit duty cleared for Round 7");
    await waitFor(() => expect(dutyBodies()).toEqual([{ fixtureId: "r7", duty: "fruit", playerId: "" }]));
    expect(within(slotOf(r7, "Fruit duty")).getByRole("button", { name: "I'll do it" })).toBeTruthy();
  });

  it("a refused write is undone and the server's reason is toasted; a plain failure gets the generic line", async () => {
    meFetch(account("parent", ["p1"], ["Sam Smith"]), { ok: false, status: 403, json: { error: "That duty is already taken." } });
    await load(data());
    await expectChip("Parent of Sam");
    await toDuties();
    const r7 = cardOf(7);
    fireEvent.click(within(slotOf(r7, "Fruit duty")).getByRole("button", { name: "I'll do it" }));
    expect(valueOf(r7, "Fruit duty")).toBe("Sam S.'s family"); // optimistic
    await waitFor(() => expect(toast()).toBe("That duty is already taken."));
    expect(valueOf(r7, "Fruit duty")).toBe("Not assigned yet");
    expect(within(slotOf(r7, "Fruit duty")).getByRole("button", { name: "I'll do it" })).toBeTruthy();
    cleanup();
    meFetch(account("parent", ["p1"], ["Sam Smith"]), { ok: false, status: 500, json: { error: "boom" } });
    await load(data());
    await expectChip("Parent of Sam");
    await toDuties();
    fireEvent.click(within(slotOf(cardOf(7), "Fruit duty")).getByRole("button", { name: "I'll do it" }));
    await waitFor(() => expect(toast()).toBe("Couldn't save — your change was undone."));
    expect(valueOf(cardOf(7), "Fruit duty")).toBe("Not assigned yet");
  });

  it("coach: 'Assign' opens a list of families for fruit and of players with '#7 · FWD' for the keeper; a tap assigns, posts and toasts", async () => {
    meFetch(account("coach"));
    await load(data());
    await expectChip("Coach");
    await toDuties();
    const r7 = cardOf(7);
    const fruit = slotOf(r7, "Fruit duty");
    expect(within(fruit).getByText("Tap to assign")).toBeTruthy();
    fireEvent.click(within(fruit).getByText("Assign"));
    expect(sheet().getByText("Fruit duty · Round 7")).toBeTruthy();
    expect(sheet().getByText("vs Wests", { selector: ".gb-title" })).toBeTruthy();
    expect(document.querySelector(".sheet .gb-meta").textContent).toBe(`${fmt(r7ISO)} · 09:00 · Home`);
    expect(document.querySelector(".sheet .gb .ng-place").textContent).toBe("Perry Park"); // where the fruit, or the jerseys, are going
    const rows = () => [...document.querySelectorAll(".ds-row")];
    expect(rows().map((r) => r.querySelector(".ds-name").textContent)).toEqual(["Sam Smith's family", "Alex Smith's family", "Milo Park's family"]);
    expect(rows().map((r) => r.querySelector(".ds-sub").textContent)).toEqual(["Jo", "No contact", "No contact"]);
    expect(rows()[0].querySelector(".ds-disc").textContent).toBe("SS");
    expect(sheet().queryByLabelText("Assigned")).toBeNull();
    expect(sheet().queryByText("Clear")).toBeNull();
    fireEvent.click(rows()[0]);
    expect(document.querySelector(".sheet")).toBeNull();
    expect(valueOf(r7, "Fruit duty")).toBe("Sam S.'s family");
    expect(toast()).toBe("Sam S.'s family on fruit for Round 7");
    expect(within(slotOf(r7, "Fruit duty")).getByText("Change")).toBeTruthy();

    fireEvent.click(within(slotOf(r7, "In goal")).getByText("Assign"));
    expect(sheet().getByText("In goal · Round 7")).toBeTruthy();
    expect(rows().map((r) => r.querySelector(".ds-name").textContent)).toEqual(["Sam Smith", "Alex Smith", "Milo Park"]);
    expect(rows().map((r) => r.querySelector(".ds-sub").textContent)).toEqual(["#7 · FWD", "#8 · MID", "#9 · DEF"]);
    fireEvent.click(rows()[2]);
    expect(valueOf(r7, "In goal")).toBe("Milo P.");
    expect(toast()).toBe("Milo P. in goal for Round 7");
    await waitFor(() => expect(dutyBodies()).toEqual([
      { fixtureId: "r7", duty: "fruit", playerId: "p1" },
      { fixtureId: "r7", duty: "gk", playerId: "p3" }
    ]));
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("coach: 'Change' marks the holder and offers Clear, which posts \"\" and toasts the cleared line", async () => {
    meFetch(account("coach"));
    await load(data({ fixtures: [game({ gk: "p1", fruit: "p2" })] }));
    await expectChip("Coach");
    await toDuties();
    const r7 = cardOf(7);
    fireEvent.click(within(slotOf(r7, "In goal")).getByText("Change"));
    const marked = sheet().getByLabelText("Assigned").closest(".ds-row");
    expect(marked.querySelector(".ds-name").textContent).toBe("Sam Smith");
    expect(sheet().getAllByLabelText("Assigned")).toHaveLength(1);
    fireEvent.click(sheet().getByRole("button", { name: "Clear" }));
    expect(document.querySelector(".sheet")).toBeNull();
    expect(valueOf(r7, "In goal")).toBe("Not assigned yet");
    expect(toast()).toBe("In goal cleared for Round 7");
    await waitFor(() => expect(dutyBodies()).toEqual([{ fixtureId: "r7", duty: "gk", playerId: "" }]));
    expect(within(slotOf(r7, "In goal")).getByText("Assign")).toBeTruthy();
    // The fruit slot was left alone.
    expect(valueOf(r7, "Fruit duty")).toBe("Alex S.'s family");
  });

  it("legacy coach mode gets the same controls as a coach hat", async () => {
    fetch.mockImplementation((url) => Promise.resolve(String(url).includes("/api/duty") ? { ok: true, status: 200, json: async () => ({ ok: true }) } : { ok: false, json: async () => ({}) }));
    await load(data());
    await enterCoachMode();
    await toDuties();
    fireEvent.click(within(slotOf(cardOf(8), "In goal")).getByText("Assign"));
    fireEvent.click(sheet().getByText("Alex Smith").closest(".ds-row"));
    expect(valueOf(cardOf(8), "In goal")).toBe("Alex S.");
    expect(toast()).toBe("Alex S. in goal for Round 8");
    await waitFor(() => expect(dutyBodies()).toEqual([{ fixtureId: "r8", duty: "gk", playerId: "p2" }]));
  });

  it("a viewer sees every card and no controls or hints; a past round has none even for the coach", async () => {
    meFetch(account("viewer"));
    await load(data({ fixtures: [game({ fruit: "p1" }), played(), later()] }));
    await expectChip("View only");
    await toDuties();
    expect(cards()).toHaveLength(3);
    expect(document.querySelectorAll(".du-claim, .softpill, .du-hint, .du-slot[role=button]")).toHaveLength(0);
    fireEvent.click(slotOf(cardOf(7), "Fruit duty"));
    expect(document.querySelector(".sheet")).toBeNull();
    cleanup();
    meFetch(account("coach"));
    await load(data());
    await expectChip("Coach");
    await toDuties();
    const r5 = cardOf(5);
    expect(r5.classList.contains("past")).toBe(true);
    expect(r5.querySelectorAll(".du-claim, .softpill, .du-hint, .du-slot[role=button]")).toHaveLength(0);
    expect(valueOf(r5, "Fruit duty")).toBe("Alex S.'s family");
    expect(cardOf(7).querySelectorAll(".softpill")).toHaveLength(2);
  });

  it("the coach's fixture editor no longer carries duty selects — duties are the Duties screen's alone", async () => {
    meFetch(account("coach"));
    await load(data());
    await expectChip("Coach");
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    fireEvent.click(await screen.findByText("Add fixture"));
    await screen.findByRole("button", { name: "Save fixture" });
    expect(sheet().queryByText("Fruit duty")).toBeNull();
    expect(sheet().queryByText("Goalkeeper")).toBeNull();
    expect(sheet().queryByText("— none —")).toBeNull();
  });
});

describe("S8 Stats — Direction C", () => {
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(6), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const played = (over = {}) => ({ id: "r5", round: 5, status: "played", dateISO: daysFromNow(-14), time: "09:00", opponent: "Rovers", homeAway: "H", venue: "Perry Park", us: 3, them: 1, availability: {}, ...over });
  // Loss, win, draw (listed out of date order on purpose): Sam 3 goals, Alex
  // 1 goal + 1 assist, Milo an assist only.
  const season = () => [
    game(),
    played({ id: "r6", round: 6, dateISO: daysFromNow(-7), us: 1, them: 1, goals: [{ pid: "p1", n: 1 }], assists: [{ pid: "p2", n: 1 }] }),
    played({ id: "r4", round: 4, dateISO: daysFromNow(-21), us: 0, them: 2 }),
    played({ goals: [{ pid: "p1", n: 2 }, { pid: "p2", n: 1 }], assists: [{ pid: "p3", n: 1 }] })
  ];
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  // Home's Season card pushes the Stats screen.
  const toStats = async () => { fireEvent.click(screen.getByText("All stats ›")); await screen.findByText("Top scorers"); };
  const card = (label) => screen.getByText(label, { selector: ".label" }).closest(".card");
  const tiles = () => [...document.querySelectorAll(".st-tiles .tile")].map((t) => t.querySelector(".k").textContent + "=" + t.querySelector(".v").textContent + ":" + t.className);
  const fad = (k) => screen.getByText(k, { selector: ".st-fad .k" }).nextSibling;
  const cols = () => [...document.querySelectorAll(".st-col")];
  const colInfo = (c) => ({
    label: c.querySelector(".st-rd").textContent,
    aria: c.getAttribute("aria-label"),
    heights: [...c.querySelectorAll(".st-pair span")].map((b) => b.style.height),
    score: c.querySelector(".st-score").textContent,
    cls: c.querySelector(".st-score").className
  });
  const scorerRows = () => [...document.querySelectorAll(".sc-row")];
  const rowInfo = (r) => ({
    num: r.querySelector(".pr-num").textContent,
    name: r.querySelector(".pr-name b").textContent,
    tag: r.querySelector(".pos-pill")?.className,
    txt: r.querySelector(".sc-txt").textContent,
    width: r.querySelector(".sc-fill").style.width
  });

  it("five tiles: played, won (green), drew (grey), lost (red) and pts (red tint) from the played fixtures", async () => {
    await load(makeData({ players: kids, fixtures: season() }));
    await toStats();
    expect(headerTitle()).toBe("Stats");
    expect(headerKicker()).toBe(`Season ${new Date().getFullYear()}`);
    expect(tiles()).toEqual(["Played=3:tile", "Won=1:tile won", "Drew=1:tile drew", "Lost=1:tile lost", "Pts=4:tile pts"]);
    expect(document.querySelector(".st-tiles").className).toBe("tiles st-tiles");
  });

  it("For / Against / Diff: an even diff reads 0 in the muted class; the last-5 form pips sit on the right", async () => {
    await load(makeData({ players: kids, fixtures: season() }));
    await toStats();
    expect(fad("For").textContent).toBe("4");
    expect(fad("Against").textContent).toBe("4");
    expect(fad("Diff").textContent).toBe("0");
    expect(fad("Diff").className).toBe("v zero");
    expect([...document.querySelectorAll(".st-pips .pip")].map((p) => p.textContent + ":" + p.className)).toEqual(["L:pip L", "W:pip W", "D:pip D"]);
  });

  it("Diff carries a sign: positive is green, negative is red", async () => {
    await load(makeData({ players: kids, fixtures: [game(), played({ us: 5, them: 1 })] }));
    await toStats();
    expect(fad("Diff").textContent).toBe("+4");
    expect(fad("Diff").className).toBe("v pos");
    cleanup();
    await load(makeData({ players: kids, fixtures: [game(), played({ us: 0, them: 3 })] }));
    await toStats();
    expect(fad("Diff").textContent).toBe("-3");
    expect(fad("Diff").className).toBe("v neg");
    expect(tiles()).toEqual(["Played=1:tile", "Won=0:tile won", "Drew=0:tile drew", "Lost=1:tile lost", "Pts=0:tile pts"]);
  });

  it("Goals by round: one column per played fixture in date order, bars max(4, goals × 9) px, score in the result colour; the legend names For and Against", async () => {
    await load(makeData({ players: kids, fixtures: season() }));
    await toStats();
    const c = card("Goals by round");
    expect(c.className).toBe("card st-rounds");
    expect(c.querySelector(".st-legend").textContent).toBe("ForAgainst");
    expect(c.querySelector(".st-legend .for")).toBeTruthy();
    expect(c.querySelector(".st-legend .against")).toBeTruthy();
    expect(cols().map(colInfo)).toEqual([
      { label: "R4", aria: "Round 4, 0–2", heights: ["4px", "18px"], score: "0–2", cls: "st-score L" },
      { label: "R5", aria: "Round 5, 3–1", heights: ["27px", "9px"], score: "3–1", cls: "st-score W" },
      { label: "R6", aria: "Round 6, 1–1", heights: ["9px", "9px"], score: "1–1", cls: "st-score D" }
    ]);
    expect(cols().every((b) => b.tagName === "BUTTON")).toBe(true);
    expect(screen.getByText("Tap a round to open the match.").className).toBe("st-foot");
  });

  it("tapping a round pushes Match detail for that fixture; Back returns to Stats", async () => {
    await load(makeData({ players: kids, fixtures: season() }));
    await toStats();
    fireEvent.click(screen.getByRole("button", { name: "Round 5, 3–1" }));
    await waitFor(() => expect(headerTitle()).toBe("Round 5"));
    expect(document.querySelector(".mu-big").textContent).toBe("3–1");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Stats"));
    expect(cols()).toHaveLength(3);
  });

  it("a big score caps the bar at the 66 px column but keeps the score text exact", async () => {
    await load(makeData({ players: kids, fixtures: [game(), played({ us: 9, them: 7 })] }));
    await toStats();
    expect(cols().map(colInfo)).toEqual([{ label: "R5", aria: "Round 5, 9–7", heights: ["66px", "63px"], score: "9–7", cls: "st-score W" }]);
  });

  it("no played games: zero tiles, no pips, and both empty states", async () => {
    await load(makeData({ players: kids, fixtures: [game()] }));
    await toStats();
    expect(tiles()).toEqual(["Played=0:tile", "Won=0:tile won", "Drew=0:tile drew", "Lost=0:tile lost", "Pts=0:tile pts"]);
    expect(fad("Diff").textContent).toBe("0");
    expect(document.querySelector(".st-pips")).toBeNull();
    expect(document.querySelector(".pip")).toBeNull();
    expect(within(card("Goals by round")).getByText("No completed matches yet.").className).toBe("st-empty");
    expect(cols()).toHaveLength(0);
    expect(within(card("Top scorers")).getByText("No goals recorded yet.").className).toBe("pl-empty");
    expect(scorerRows()).toHaveLength(0);
  });

  it("played games but no goals recorded against players: bars render, scorers card is empty", async () => {
    await load(makeData({ players: kids, fixtures: [game(), played()] }));
    await toStats();
    expect(cols()).toHaveLength(1);
    expect(within(card("Top scorers")).getByText("No goals recorded yet.")).toBeTruthy();
  });

  it("Top scorers: number, name + position tag, goals text with an assists suffix, progress relative to the top scorer; assists-only players are left out", async () => {
    await load(makeData({ players: kids, fixtures: season() }));
    await toStats();
    expect(card("Top scorers").className).toBe("card st-scorers");
    expect(scorerRows().map(rowInfo)).toEqual([
      { num: "7", name: "Sam Smith", tag: "pos-pill pos-FWD", txt: "3 goals", width: "100%" },
      { num: "8", name: "Alex Smith", tag: "pos-pill pos-MID", txt: "1 goal · 1 assist", width: "33%" }
    ]);
    expect(screen.queryByText("Milo Park")).toBeNull();
    expect(scorerRows().every((r) => r.tagName === "BUTTON")).toBe(true);
  });

  it("assists pluralise; a player without a number or position still renders", async () => {
    const players = [{ id: "p1", name: "Sam Smith" }, { id: "p2", name: "Alex Smith", number: 8, position: "MID" }];
    await load(makeData({ players, fixtures: [game(), played({ goals: [{ pid: "p1", n: 2 }, { pid: "p2", n: 2 }], assists: [{ pid: "p2", n: 3 }] })] }));
    await toStats();
    // Equal goals: the one with more assists sorts first.
    expect(scorerRows().map(rowInfo)).toEqual([
      { num: "8", name: "Alex Smith", tag: "pos-pill pos-MID", txt: "2 goals · 3 assists", width: "100%" },
      { num: "", name: "Sam Smith", tag: undefined, txt: "2 goals", width: "100%" }
    ]);
  });

  it("tapping a scorer pushes the Player screen", async () => {
    await load(makeData({ players: kids, fixtures: season() }));
    await toStats();
    fireEvent.click(scorerRows()[1]);
    await waitFor(() => expect(headerTitle()).toBe("Alex Smith"));
    expect(headerKicker()).toBe("#8 · MID");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(headerTitle()).toBe("Stats"));
  });
});

describe("S9 Ask — Direction C", () => {
  const FALLBACK = "That isn't covered by the team's documents or schedule, so I won't guess. Try fixtures, training, duties or the team's documents — or message Coach Byron.";
  const load = async (d) => { storage.get.mockResolvedValue({ value: JSON.stringify(d) }); render(<App />); await waitForLoaded(); };
  const toAsk = async () => { fireEvent.click(screen.getByText("Ask")); return screen.findByPlaceholderText("Ask about the team…"); };
  const askCalls = () => fetch.mock.calls.filter(([url]) => String(url) === "/api/ask");
  // A quick answer worked out on the phone is still kept with who asked (/api/ask-log).
  const logCalls = () => fetch.mock.calls.filter(([url]) => String(url) === "/api/ask-log").map(([, init]) => [init.method, JSON.parse(init.body)]);
  // /api/ask replies with `reply`; everything else (e.g. /api/me) stays a miss.
  const askFetch = (reply) => fetch.mockImplementation((url) => String(url).includes("/api/ask") ? Promise.resolve(reply) : Promise.resolve({ ok: false, json: async () => ({}) }));
  const bubbles = (cls) => Array.from(document.querySelectorAll("." + cls)).map((el) => el.textContent);
  const sendBtn = () => screen.getByRole("button", { name: "Send" });
  const bar = () => document.querySelector(".ask-bar");
  const fixtures = [
    { id: "f6", status: "played", round: 6, dateISO: daysFromNow(-4), time: "09:00", opponent: "Wests", homeAway: "A", venue: "Wests Park", us: 2, them: 1, focusTitle: "Passing", availability: {} },
    { id: "f7", status: "upcoming", round: 7, dateISO: daysFromNow(3), time: "08:00", opponent: "Oxley United", homeAway: "H", venue: "Perry Park", strip: "Red", focusTitle: "Receiving", availability: {} },
    { id: "f8", status: "upcoming", round: 8, dateISO: daysFromNow(10), time: "10:30", opponent: "Lions", homeAway: "A", venue: "Lions Park", focusTitle: "Dribbling", availability: {} }
  ];

  it("intro card: title, sub and (coach only) the documents line; four chips carry the team's age group", async () => {
    await load(makeData({ fixtures }));
    await enterCoachMode();
    await toAsk();
    expect(screen.getByText("Ask about fixtures, training, duties or the team's documents.").className).toBe("ask-intro-title");
    const sub = document.querySelector(".ask-intro-sub");
    expect(sub.textContent).toBe("It answers from our documents and schedule. It won't make up rules.The club can see the questions asked here and who asked them.No documents loaded yet. Add club and Football Queensland PDFs in Team settings.");
    expect(document.querySelector(".ask-intro .lc-ic svg")).toBeTruthy();
    expect(Array.from(document.querySelectorAll(".ask-chip")).map((b) => b.textContent)).toEqual([
      "When and where is our next game?",
      "What are this season's match focuses?",
      "How long are the halves at U8?",
      "What's the wet weather policy?"
    ]);
  });

  it("the documents line counts loaded documents for the coach", async () => {
    await load(makeData({ fixtures, knowledge: [{ name: "a.pdf", text: "x" }, { name: "b.pdf", text: "y" }] }));
    await enterCoachMode();
    await toAsk();
    expect(document.querySelector(".ask-intro-sub").textContent).toMatch(/2 documents loaded\.$/);
  });

  it("the documents line is absent for a parent", async () => {
    await load(makeData({ fixtures, knowledge: [{ name: "a.pdf", text: "x" }, { name: "b.pdf", text: "y" }] }));
    signInAs(parentOf(["p1"], ["Sam Smith"]));
    await expectChip("Parent of Sam");
    await toAsk();
    expect(document.querySelector(".ask-intro-sub").textContent).toBe("It answers from our documents and schedule. It won't make up rules.The club can see the questions asked here and who asked them.");
  });

  it("a chip tap shows the user bubble, then the typing bubble, then the canned answer with its source — no API call", async () => {
    // The halves come from the format the coach set in Team settings.
    const data = makeData({ fixtures });
    data.team.matchFormat = { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
    await load(data);
    await enterCoachMode();
    await toAsk();
    fireEvent.click(screen.getByText("How long are the halves at U8?"));
    expect(bubbles("ask-me")).toEqual(["How long are the halves at U8?"]);
    expect(screen.getByText("Checking the team's documents…").className).toBe("ask-typing");
    expect(document.querySelector(".ask-chips")).toBeNull(); // chips go once the thread starts
    const ai = await screen.findByText(/U8 plays two 20-minute halves/, {}, { timeout: 2000 });
    expect(ai.className).toBe("ask-ai");
    expect(ai.textContent).toBe("U8 plays two 20-minute halves. It's 7-a-side including a goalkeeper.From: Team settings · Match format");
    expect(screen.queryByText("Checking the team's documents…")).toBeNull();
    expect(askCalls()).toEqual([]);
    expect(logCalls()).toEqual([["POST", { question: "How long are the halves at U8?" }]]);
  });

  it("the next-game chip answers from the live schedule", async () => {
    await load(makeData({ fixtures }));
    await enterCoachMode();
    await toAsk();
    fireEvent.click(screen.getByText("When and where is our next game?"));
    const ai = await screen.findByText(/Round 7 vs Oxley United/, {}, { timeout: 2000 });
    expect(ai.textContent).toBe(`Round 7 vs Oxley United — ${fmtDate(daysFromNow(3))}, kick-off 08:00 at Perry Park. We're the home side. Wear the red home kit. Aim to be there by 07:30 for warm-up.From: Team schedule`);
    expect(askCalls()).toEqual([]);
    expect(logCalls()).toEqual([["POST", { question: "When and where is our next game?" }]]);
  });

  it("free text POSTs { question, history } to /api/ask and renders the answer from the Team assistant", async () => {
    askFetch({ ok: true, json: async () => ({ answer: "Training is Tuesdays at 17:30." }) });
    await load(makeData({ fixtures }));
    await enterCoachMode();
    const input = await toAsk();
    fireEvent.change(input, { target: { value: "When is training?" } });
    fireEvent.click(sendBtn());
    expect(bubbles("ask-me")).toEqual(["When is training?"]);
    expect(input.value).toBe("");
    const ai = await screen.findByText(/Training is Tuesdays/);
    expect(ai.textContent).toBe("Training is Tuesdays at 17:30.From: Team assistant");
    expect(askCalls().length).toBe(1);
    expect(logCalls()).toEqual([]); // the assistant's questions are kept by /api/ask itself
    const [, init] = askCalls()[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ question: "When is training?", history: [] });
    // The next question carries the thread so far.
    fireEvent.change(input, { target: { value: "And Thursdays?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(askCalls().length).toBe(2));
    expect(JSON.parse(askCalls()[1][1].body).history).toEqual([
      { role: "you", text: "When is training?" }, { role: "bot", text: "Training is Tuesdays at 17:30.", src: "Team assistant" }
    ]);
  });

  it("a server error message is shown as the assistant's reply", async () => {
    askFetch({ ok: false, json: async () => ({ error: "The assistant isn't configured yet (no API key set)." }) });
    await load(makeData({ fixtures }));
    await enterCoachMode();
    const input = await toAsk();
    fireEvent.change(input, { target: { value: "Who brings fruit?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const ai = await screen.findByText(/isn't configured yet/);
    expect(ai.textContent).toBe("The assistant isn't configured yet (no API key set).From: Team assistant");
  });

  it("a network failure or an empty answer shows the fallback verbatim, naming the head coach", async () => {
    fetch.mockImplementation((url) => String(url).includes("/api/ask") ? Promise.reject(new Error("offline")) : Promise.resolve({ ok: false, json: async () => ({}) }));
    await load(makeData({ fixtures }));
    await enterCoachMode();
    const input = await toAsk();
    fireEvent.change(input, { target: { value: "Who brings fruit?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect((await screen.findByText(FALLBACK, { exact: false })).textContent).toBe(FALLBACK + "From: Team assistant");
    // Empty answer, no error field.
    askFetch({ ok: true, json: async () => ({ answer: "" }) });
    fireEvent.change(input, { target: { value: "Anything?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(bubbles("ask-ai").length).toBe(2));
    expect(bubbles("ask-ai")[1]).toBe(FALLBACK + "From: Team assistant");
  });

  it("the fallback says 'the coach' when the team has no head coach", async () => {
    fetch.mockImplementation((url) => String(url).includes("/api/ask") ? Promise.reject(new Error("offline")) : Promise.resolve({ ok: false, json: async () => ({}) }));
    await load(makeData({ fixtures, team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "" } }));
    await enterCoachMode();
    const input = await toAsk();
    fireEvent.change(input, { target: { value: "Who brings fruit?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect((await screen.findByText(/or message the coach\.$/, { exact: false })).textContent)
      .toBe("That isn't covered by the team's documents or schedule, so I won't guess. Try fixtures, training, duties or the team's documents — or message the coach.From: Team assistant");
  });

  it("a typed question that matches a chip takes the canned path", async () => {
    await load(makeData({ fixtures }));
    await enterCoachMode();
    const input = await toAsk();
    fireEvent.change(input, { target: { value: "what are this season's match focuses?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const ai = await screen.findByText(/This season's focuses/, {}, { timeout: 2000 });
    expect(ai.textContent).toBe("This season's focuses: Passing, Receiving and Dribbling. Coach Byron highlights one each week — this week it's Receiving.From: Coach notes · Season focuses");
    expect(askCalls()).toEqual([]);
    expect(logCalls()).toEqual([["POST", { question: "what are this season's match focuses?" }]]);
  });

  it("the sticky bar sits 88px above the bottom and drops to 0 while the input has focus; the nav hides meanwhile", async () => {
    await load(makeData({ fixtures }));
    await enterCoachMode();
    const input = await toAsk();
    expect(bar().style.bottom).toBe("88px");
    fireEvent.focus(input);
    expect(bar().style.bottom).toBe("0px");
    expect(screen.getByRole("navigation").className).toBe("nav hide");
    fireEvent.blur(input);
    expect(bar().style.bottom).toBe("88px");
    expect(screen.getByRole("navigation").className).toBe("nav");
  });

  it("Send is disabled while the input is empty (or whitespace) and while an answer is pending", async () => {
    await load(makeData({ fixtures }));
    await enterCoachMode();
    const input = await toAsk();
    expect(sendBtn().disabled).toBe(true);
    fireEvent.change(input, { target: { value: "   " } });
    expect(sendBtn().disabled).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(bubbles("ask-me")).toEqual([]); // whitespace never sends
    fireEvent.change(input, { target: { value: "Hello" } });
    expect(sendBtn().disabled).toBe(false);
    fireEvent.click(sendBtn());
    expect(sendBtn().disabled).toBe(true);
    await screen.findByText(FALLBACK, { exact: false });
  });

  it("a legacy guest sees the intro and the sign-in card instead of chips and the bar", async () => {
    await load(makeData({ fixtures }));
    fireEvent.click(screen.getByText("Ask"));
    expect(await screen.findByText("Sign in to ask.")).toBeTruthy();
    expect(screen.getByText("Open Viewing as and choose who you are, then come back here.").className).toBe("ask-signin-sub");
    expect(screen.getByText("Ask about fixtures, training, duties or the team's documents.")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Ask about the team…")).toBeNull();
    expect(document.querySelector(".ask-chip")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });
});

/* ---------------- Season window ---------------- */
// team.season bounds the Calendar tab, weekly training and the Stats kicker.
// The window is computed from today (next year, so today is never inside it)
// rather than pinned, so the suite keeps meaning the same thing every year.
describe("Season window — calendar, training and stats", () => {
  const thisYear = new Date().getFullYear();
  const Y = thisYear + 1;
  const monthName = (yr, mo) => new Date(yr, mo, 1).toLocaleDateString("en-AU", { month: "long" });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const toCalendar = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Calendar"));
  const prevBtn = () => screen.getByRole("button", { name: "Previous month" });
  // A plain lookup: the accessible-name one, made once per month stepped, was most of these tests' time.
  const nextBtn = () => document.querySelector('button.cg-nav[aria-label="Next month"]');
  const gridMonth = () => document.querySelector(".cg-month").textContent;
  const withSeason = (startISO, endISO, over = {}) => makeData({ team: { ...makeData().team, season: { startISO, endISO } }, ...over });

  it("a next-year season opens on its first month when today is outside it, the kicker reads that month, and ‹ › stop at the window's ends", async () => {
    await load(withSeason(`${Y}-02-01`, `${Y}-11-30`, { fixtures: [] }));
    toCalendar();
    expect(headerKicker()).toBe(`February ${Y}`);
    expect(gridMonth()).toBe(`February ${Y}`);
    expect(prevBtn().disabled).toBe(true);
    expect(nextBtn().disabled).toBe(false);
    for (let i = 0; i < 9; i++) fireEvent.click(nextBtn());
    expect(headerKicker()).toBe(`November ${Y}`);
    expect(nextBtn().disabled).toBe(true);
    fireEvent.click(nextBtn()); // no-op at the end
    expect(gridMonth()).toBe(`November ${Y}`);
    fireEvent.click(prevBtn());
    expect(gridMonth()).toBe(`October ${Y}`);
    // The grid is that month's, not the current one.
    expect(document.querySelectorAll(".cal-cell").length).toBe(31);
  });

  it("a season spanning the year boundary navigates from October to March across the two years", async () => {
    await load(withSeason(`${thisYear}-10-01`, `${Y}-03-31`, { fixtures: [] }));
    toCalendar();
    // Walk to the start, then to the end, counting months: Oct, Nov, Dec, Jan, Feb, Mar.
    while (!prevBtn().disabled) fireEvent.click(prevBtn());
    expect(gridMonth()).toBe(`October ${thisYear}`);
    const seen = [gridMonth()];
    while (!nextBtn().disabled) { fireEvent.click(nextBtn()); seen.push(gridMonth()); }
    expect(seen).toEqual([`October ${thisYear}`, `November ${thisYear}`, `December ${thisYear}`, `January ${Y}`, `February ${Y}`, `March ${Y}`]);
    expect(headerKicker()).toBe(`March ${Y}`);
  });

  it("an unbounded weekly training only appears inside the window (no dots before the season starts, rows only from its first day)", async () => {
    // Season starts mid-February: Tuesdays before the 15th get no training dot.
    const session = { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "16:30", location: "Park", availability: {} };
    await load(withSeason(`${Y}-02-15`, `${Y}-11-30`, { fixtures: [], sessions: [session] }));
    toCalendar();
    expect(gridMonth()).toBe(`February ${Y}`);
    const dotted = [...document.querySelectorAll(".cal-cell")].filter((c) => c.querySelector(".cal-dot.training")).map((c) => +c.querySelector(".n").textContent);
    expect(dotted.length).toBeGreaterThan(0);
    expect(dotted.every((d) => d >= 15)).toBe(true);
    expect(dotted.every((d) => new Date(Y, 1, d).getDay() === 2)).toBe(true);
    const rows = [...document.querySelectorAll(".callist .wk-row")];
    expect(rows.length).toBe(dotted.length);
    expect(rows.every((r) => +r.querySelector(".wk-num").textContent >= 15)).toBe(true);
    // Last month of the window: a Tuesday after 30 November isn't there.
    while (!nextBtn().disabled) fireEvent.click(nextBtn());
    expect(gridMonth()).toBe(`November ${Y}`);
    const nov = [...document.querySelectorAll(".cal-cell")].filter((c) => c.querySelector(".cal-dot.training")).map((c) => +c.querySelector(".n").textContent);
    expect(nov.length).toBeGreaterThan(0);
    expect(nov.every((d) => d <= 30 && new Date(Y, 10, d).getDay() === 2)).toBe(true);
  });

  it("the Stats kicker reads the season label: one year, or a spanning 'YYYY/YY'", async () => {
    await load(withSeason(`${Y}-02-01`, `${Y}-11-30`));
    fireEvent.click(screen.getByText("All stats ›"));
    await screen.findByText("Top scorers");
    expect(headerKicker()).toBe(`Season ${Y}`);
    cleanup();
    await load(withSeason(`${thisYear}-10-01`, `${Y}-03-31`));
    fireEvent.click(screen.getByText("All stats ›"));
    await screen.findByText("Top scorers");
    expect(headerKicker()).toBe(`Season ${thisYear}/${String(Y).slice(2)}`);
  });
});

describe("Settings — season card", () => {
  const thisYear = new Date().getFullYear();
  const Y = thisYear + 1;
  const startInput = () => screen.getByLabelText("Season starts");
  const endInput = () => screen.getByLabelText("Season finishes");

  it("shows the effective calendar-year window when unset, saves both dates through /api/team-settings and shows the new window", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(screen.getByText("Season", { selector: ".label" })).toBeTruthy();
    expect(screen.getByText(`Following the calendar year: 1 Jan – 31 Dec ${thisYear}`)).toBeTruthy();
    expect(screen.getByText("Weekly training and the calendar only run inside this window. Leave blank to follow the current calendar year.")).toBeTruthy();
    fireEvent.change(startInput(), { target: { value: `${Y}-02-01` } });
    expect(callTo("/api/team-settings")).toBeUndefined(); // half a window: nothing sent yet
    fireEvent.change(endInput(), { target: { value: `${Y}-11-30` } });
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    const body = bodyOf("/api/team-settings");
    expect(body).toEqual({ season: { startISO: `${Y}-02-01`, endISO: `${Y}-11-30` } });
    expect(await screen.findByText(`1 Feb – 30 Nov ${Y}`)).toBeTruthy();
    expect(screen.queryByText(/Following the calendar year/)).toBeNull();
    expect(storage.set).not.toHaveBeenCalled(); // narrow route only, no whole-document write
  });

  it("clearing both dates sends season: null; a failed save reverts and shows the error", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: { ...makeData().team, season: { startISO: `${Y}-02-01`, endISO: `${Y}-11-30` } } })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(screen.getByText(`1 Feb – 30 Nov ${Y}`)).toBeTruthy();
    expect(startInput().value).toBe(`${Y}-02-01`);
    fireEvent.change(startInput(), { target: { value: "" } });
    fireEvent.change(endInput(), { target: { value: "" } });
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    expect(bodyOf("/api/team-settings")).toEqual({ season: null });
    expect(await screen.findByText(`Following the calendar year: 1 Jan – 31 Dec ${thisYear}`)).toBeTruthy();
    // Now every save fails: the window reverts to what was stored.
    fetch.mockImplementation(() => Promise.resolve({ ok: false, json: async () => ({}) }));
    fireEvent.change(startInput(), { target: { value: `${Y}-03-01` } });
    fireEvent.change(endInput(), { target: { value: `${Y}-09-30` } });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(screen.getByText(`Following the calendar year: 1 Jan – 31 Dec ${thisYear}`)).toBeTruthy();
  });

  it("a spanning season reads with both years and an inverted pair is refused locally", async () => {
    stubNarrowRoutes();
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ team: { ...makeData().team, season: { startISO: `${thisYear}-10-01`, endISO: `${Y}-03-31` } } })) });
    render(<App />);
    await enterCoachMode();
    await openSettings();
    expect(screen.getByText(`1 Oct ${thisYear} – 31 Mar ${Y}`)).toBeTruthy();
    fireEvent.change(endInput(), { target: { value: `${thisYear}-09-01` } });
    expect(await screen.findByText(/must be on or after it starts/)).toBeTruthy();
    expect(callTo("/api/team-settings")).toBeUndefined();
  });
});

/* ---------------- Carnivals ---------------- */
// A carnival is a one-off session (kind "carnival") with a start/end window and
// a list of the day's games. It rides the existing session machinery: the
// calendar shows a medal badge instead of a crest, rows read "{N} games ·
// venue · window", the sheet lists the games, replies go through /api/rsvp
// with kind "session", and the coach edits it from the session editor.
describe("Carnivals", () => {
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // "Sat 13 Jun" — the Home card label's date.
  const nd = (iso) => { const d = new Date(iso + "T00:00:00"); return `${DOW[d.getDay()]} ${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "short" })}`; };
  const meFetch = (me, rsvpOk = true) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: rsvpOk, json: async () => ({ ok: rsvpOk }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const hatOf = (role, playerIds = [], playerNames = []) => {
    const hat = { role, playerIds, playerNames };
    return { mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role, playerIds, playerNames, hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [] };
  };
  const kids = [
    { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
    { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
    { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
  ];
  const todayISO = isoLocal(new Date());
  const carnival = (over = {}) => ({
    id: "c1", kind: "carnival", recur: "once", title: "Winter carnival", dateISO: daysFromNow(10), time: "08:00", endTime: "14:00",
    location: "Perry Park", notes: "Bring a chair and sunscreen.",
    games: [{ id: "g2", time: "09:30", opponent: "Oxley United", pitch: "4" }, { id: "g1", time: "08:30", opponent: "Zebras FC", pitch: "Pitch 2" }],
    availability: {}, ...over
  });
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(12), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const toCalendar = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Calendar"));
  const cellFor = (iso) => document.querySelectorAll(".cal-cell")[new Date(iso + "T00:00:00").getDate() - 1];
  const rsvpBodies = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/rsvp")).map((c) => JSON.parse(c[1].body));
  const toast = () => document.querySelector(".toast")?.textContent;
  const META = "2 games · Perry Park · 08:00–14:00";

  it("calendar: a carnival day shows the medal badge (not a crest or dot, even with a game that day), the legend gains Carnival, and the list and day-sheet rows carry the games meta", async () => {
    // Today is always in the shown month; the fixture shares the day so the badge has to beat the crest.
    await load(makeData({ players: kids, fixtures: [game({ dateISO: todayISO })], sessions: [carnival({ dateISO: todayISO })] }));
    toCalendar();
    const cell = cellFor(todayISO);
    expect(cell.querySelector(".cal-carnival")).toBeTruthy();
    expect(cell.querySelector(".cal-carnival svg")).toBeTruthy();
    expect(cell.querySelector(".cal-crest")).toBeNull();
    expect(cell.querySelector(".cal-dot")).toBeNull();
    expect(document.querySelectorAll(".cal-carnival").length).toBe(2); // the cell and the legend
    expect(document.querySelector(".cg-legend").textContent).toBe("GameTrainingBirthdayCarnival");
    // The list card: the carnival row (08:00) sorts before the 09:00 game.
    const rows = document.querySelectorAll(".callist .wk-row");
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector(".wk-title").textContent).toBe("Winter carnival");
    expect(rows[0].querySelector(".wk-meta").textContent).toBe(META);
    expect(rows[0].querySelector(".wk-ic").className).toBe("wk-ic carnival");
    expect(rows[0].querySelector(".wk-ic svg")).toBeTruthy();
    expect(rows[1].querySelector(".wk-title").textContent).toBe("vs Wests");
    // The day sheet shows the same row.
    fireEvent.click(cell);
    const sheetRows = await waitFor(() => { const r = document.querySelectorAll(".sheet .wk-row"); expect(r.length).toBe(2); return r; });
    expect(sheetRows[0].querySelector(".wk-meta").textContent).toBe(META);
    expect(sheetRows[0].querySelector(".wk-day")).toBeNull();
  });

  it("the legend has no Carnival entry when the month has none", async () => {
    await load(makeData({ players: kids, sessions: [] }));
    toCalendar();
    expect(document.querySelector(".cg-legend").textContent).toBe("GameTrainingBirthday");
    expect(document.querySelector(".cal-carnival")).toBeNull();
  });

  it("sheet: Carnival pill, the window and a Directions link, the Games card sorted by time with crest / initials and pitch, notes, and no per-event add-to-calendar links", async () => {
    const iso = daysFromNow(10);
    await load(makeData({ players: kids, fixtures: [], sessions: [carnival()] }));
    toCalendar();
    const d = new Date(iso + "T00:00:00");
    if (d.getMonth() !== new Date().getMonth()) fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    fireEvent.click(cellFor(iso));
    fireEvent.click(await screen.findByText("Winter carnival", { selector: ".sheet .wk-title" }));
    await screen.findByText("Winter carnival", { selector: ".sheet h2" });
    expect(screen.getByText("Carnival", { selector: ".kpill" }).className).toBe("kpill carnival");
    const sheet = within(document.querySelector(".sheet"));
    expect(sheet.getByText(fmtDate(iso))).toBeTruthy();
    expect(sheet.getByText("08:00 – 14:00")).toBeTruthy();
    const dir = sheet.getByText("Perry Park", { selector: "a" });
    expect(dir.getAttribute("href")).toBe("https://www.google.com/maps/search/?api=1&query=Perry%20Park");
    expect(sheet.getByText("Bring a chair and sunscreen.")).toBeTruthy();
    // Games card.
    const gamesCard = sheet.getByText("Games", { selector: ".label" }).closest(".card");
    const rows = gamesCard.querySelectorAll(".cv-game");
    expect(rows.length).toBe(2);
    expect([...rows].map((r) => r.querySelector(".cv-time").textContent)).toEqual(["08:30", "09:30"]);
    expect([...rows].map((r) => r.querySelector(".cv-opp").textContent)).toEqual(["Zebras FC", "Oxley United"]);
    expect([...rows].map((r) => r.querySelector(".cv-pitch").textContent)).toEqual(["Pitch 2", "Pitch 4"]);
    expect(rows[0].querySelector(".cv-crest.ph").textContent).toBe("ZF"); // no artwork → initials disc
    expect(rows[1].querySelector("img.cv-crest").getAttribute("src")).toBe("/crests/oxley-united.png");
    expect(rows[0].getAttribute("role")).toBeNull(); // an old hand-typed row opens nothing
    expect(sheet.queryByText("The game schedule hasn't been published yet.")).toBeNull();
    // Who's coming. The sheet offers no one-time copy of the event: the subscribed feed carries it (test/ics.test.js).
    expect(sheet.getByText("Who's coming?", { selector: ".label" })).toBeTruthy();
    expect(sheet.queryByText("Add to your calendar")).toBeNull();
    expect(sheet.queryByText("Google")).toBeNull();
    expect(sheet.queryByText("Outlook")).toBeNull();
    expect(sheet.queryByText(".ics")).toBeNull();
    expect(sheet.queryByText("Edit")).toBeNull(); // parents don't edit
  });

  it("sheet: an unpublished schedule reads 'Games to be announced' on the row and the empty copy in the Games card", async () => {
    await load(makeData({ players: kids, fixtures: [], sessions: [carnival({ dateISO: daysFromNow(3), games: [] })] }));
    const row = (await screen.findByText("Winter carnival", { selector: ".wk-title" })).closest(".wk-row");
    expect(row.querySelector(".wk-meta").textContent).toBe("Games to be announced · Perry Park · 08:00–14:00");
    fireEvent.click(row);
    const gamesCard = (await screen.findByText("Games", { selector: ".sheet .label" })).closest(".card");
    expect(gamesCard.querySelector(".cv-game")).toBeNull();
    expect(within(gamesCard).getByText("The game schedule hasn't been published yet.").className).toBe("cv-empty");
  });

  it("home: the Carnival card shows within 21 days with the parent's reply row; Reply posts a session RSVP for the carnival date and toasts; the card is gone beyond 21 days", async () => {
    const iso = daysFromNow(10);
    meFetch(hatOf("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ players: kids, fixtures: [game()], sessions: [carnival()] }));
    await expectChip("Parent of Sam");
    const card = document.querySelector(".carnivalcard");
    expect(card).toBeTruthy();
    expect(card.querySelector(".ng-label").textContent).toBe(`Carnival · ${nd(iso)}`);
    expect(card.querySelector(".cc-title").textContent).toBe("Winter carnival");
    expect(card.querySelector(".cc-meta").textContent).toBe(META);
    expect(card.querySelector(".cc-ic svg")).toBeTruthy();
    expect(within(card).getByText("Sam S.")).toBeTruthy();
    expect(within(card).queryByText("Alex S.")).toBeNull();
    expect(card.querySelector(".ng-counts")).toBeNull();
    // Reply → the session reply sheet for the carnival date.
    fireEvent.click(within(card).getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    expect(document.querySelector(".sheet .gb-title").textContent).toBe("Winter carnival");
    expect(document.querySelector(".sheet .gb-meta").textContent).toBe(`${fmtDate(iso)} · 08:00–14:00`);
    expect(document.querySelector(".sheet .gb .ng-place").textContent).toBe("Perry Park");
    expect(document.querySelector(".sheet .gb .wk-ic.carnival svg")).toBeTruthy();
    fireEvent.click(within(document.querySelector(".sheet")).getByRole("button", { name: "In" }));
    await waitFor(() => expect(rsvpBodies().at(-1)).toEqual({ kind: "session", id: "c1", occ: iso, playerId: "p1", status: "in" }));
    expect(toast()).toBe("Sam's in for the carnival");
    // The reply sheet hands back to the carnival sheet, with the reply on the row and in the count.
    const who = (await screen.findByText("Who's coming?", { selector: ".label" })).closest(".card");
    expect(who.querySelector(".wi-count").textContent).toBe("1 in · 0 out · 2 no reply");
    expect(within(who).getByRole("button", { name: "In" }).className).toBe("rr-btn in");
    closeSheet();
    expect(within(document.querySelector(".carnivalcard")).getByRole("button", { name: "In" }).className).toBe("rr-btn in");
    // Out from the card toasts the carnival too.
    fireEvent.click(within(document.querySelector(".carnivalcard")).getByRole("button", { name: "In" }));
    fireEvent.click(within(await waitFor(() => document.querySelector(".sheet"))).getByRole("button", { name: "Out" }));
    await waitFor(() => expect(rsvpBodies().at(-1)).toEqual({ kind: "session", id: "c1", occ: iso, playerId: "p1", status: "out", reason: "Away" }));
    expect(toast()).toBe("Sam's out for the carnival");
    cleanup();
    // 30 days out: no card, though the next-game card is untouched.
    await load(makeData({ players: kids, fixtures: [game()], sessions: [carnival({ dateISO: daysFromNow(30) })] }));
    expect(document.querySelector(".carnivalcard")).toBeNull();
    expect(document.querySelector(".nextgame")).toBeTruthy();
  });

  it("home: the coach sees the counts and 'Who's coming ›', which opens the sheet; tapping the card body opens it too", async () => {
    await load(makeData({ players: kids, fixtures: [], sessions: [carnival({ dateISO: daysFromNow(2), availability: { [daysFromNow(2)]: { p2: { status: "in", by: "Coach" } } } })] }));
    await enterCoachMode();
    const card = document.querySelector(".carnivalcard");
    expect([...card.querySelectorAll(".cpill")].map((e) => e.textContent)).toEqual(["1 in", "0 out", "2 no reply"]);
    expect(card.querySelector(".replyrows")).toBeNull();
    fireEvent.click(within(card).getByText("Who's coming ›"));
    await screen.findByText("Winter carnival", { selector: ".sheet h2" });
    expect(screen.getByText("Edit")).toBeTruthy();
    expect(screen.getByText("Delete")).toBeTruthy();
    closeSheet();
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    await screen.findByText("Winter carnival", { selector: ".sheet h2" });
  });

  it("who's in: the kicker reads 'Carnival · title · date' and there is no Game / Training control even with a game nearby", async () => {
    const iso = daysFromNow(10);
    await load(makeData({ players: kids, fixtures: [game()], sessions: [carnival()] })); // the game is two days after the carnival
    await enterCoachMode();
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    fireEvent.click(await screen.findByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(headerKicker()).toBe(`Carnival · Winter carnival · ${fmtDate(iso)}`);
    expect(document.querySelector(".wi-seg")).toBeNull();
    expect([...document.querySelectorAll(".wi-tile .v")].map((e) => e.textContent)).toEqual(["0", "0", "3"]);
    expect(document.querySelectorAll(".av-seg")).toHaveLength(3); // the coach marks anyone
  });

  it("editor: the coach adds a carnival (no games list — the note points to Results); it persists as kind carnival / recur once without a games array", async () => {
    const iso = daysFromNow(10);
    await load(makeData({ players: kids, fixtures: [], sessions: [] }));
    await enterCoachMode();
    toCalendar();
    fireEvent.click(within(document.querySelector(".callist")).getByText("Add training / activity"));
    await screen.findByText("Add training / activity", { selector: ".sheet h2" });
    fireEvent.click(screen.getByRole("button", { name: "Carnival" }));
    // The kind sets the defaults: title, 08:00–14:00, no Repeats control, an unbound date.
    const title = screen.getByDisplayValue("Carnival");
    expect(screen.queryByRole("button", { name: "Weekly" })).toBeNull();
    const date = screen.getByLabelText("Carnival date");
    expect(date.getAttribute("min")).toBeNull();
    expect(date.getAttribute("max")).toBeNull();
    expect(screen.getByDisplayValue("08:00")).toBeTruthy();
    expect(screen.getByDisplayValue("14:00")).toBeTruthy();
    // The hand-typed games editor is gone; games are fixtures linked from Results.
    expect(screen.queryByText("Add game")).toBeNull();
    expect(screen.queryByLabelText("Opponent")).toBeNull();
    expect(screen.getByText(/Add the day's games under Results and choose this carnival/).className).toBe("note");
    fireEvent.change(title, { target: { value: "Winter carnival" } });
    fireEvent.change(date, { target: { value: iso } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.isSample).toBe(false);
    expect(saved.sessions).toHaveLength(1);
    expect(saved.sessions[0]).toMatchObject({ kind: "carnival", recur: "once", title: "Winter carnival", dateISO: iso, time: "08:00", endTime: "14:00" });
    expect("games" in saved.sessions[0]).toBe(false);
    // Back on the Calendar, the badge is there; the sheet has closed.
    expect(document.querySelector(".sheet")).toBeNull();
    const d = new Date(iso + "T00:00:00");
    if (d.getMonth() !== new Date().getMonth()) fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(cellFor(iso).querySelector(".cal-carnival")).toBeTruthy();
  });

  it("editor: editing an existing carnival opens 'Edit carnival' and leaves an old games list untouched; Delete removes it", async () => {
    await load(makeData({ players: kids, fixtures: [], sessions: [carnival({ dateISO: daysFromNow(2) })] }));
    await enterCoachMode();
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    fireEvent.click(await screen.findByText("Edit"));
    await screen.findByText("Edit carnival", { selector: ".sheet h2" });
    expect(screen.queryByLabelText("Opponent")).toBeNull();
    expect(screen.getByLabelText("Carnival date").value).toBe(daysFromNow(2));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    expect(JSON.parse(storage.set.mock.calls.at(-1)[1]).sessions[0].games).toHaveLength(2); // the old list passes through
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    fireEvent.click(await screen.findByText("Delete"));
    await waitFor(() => expect(JSON.parse(storage.set.mock.calls.at(-1)[1]).sessions).toEqual([]));
    expect(document.querySelector(".carnivalcard")).toBeNull();
  });

  // ---- Carnival games: fixtures linked by carnivalId --------------------------
  const cgame = (over = {}) => ({ id: "cg1", carnivalId: "c1", status: "upcoming", dateISO: daysFromNow(10), time: "08:30", opponent: "Zebras FC", homeAway: "H", venue: "Perry Park", pitch: "2", availability: {}, ...over });
  const linked = (over = {}) => carnival({ games: undefined, ...over });
  const toResults = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
  const resCard = (label) => screen.getByText(label, { selector: ".label" }).closest(".card");
  // The month the calendar shows is today's; step to the month holding `iso`.
  const showMonthOf = (iso) => {
    const m = new Date(iso + "T00:00:00").getMonth(), now = new Date().getMonth();
    if (m > now) fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    if (m < now) fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  };
  // A past day whose month the calendar can reach (the season defaults to the calendar year).
  const pastISO = () => { const d = new Date(); return d.getMonth() === 0 && d.getDate() <= 3 ? daysFromNow(-1) : daysFromNow(-3); };

  it("fixture editor: 'Part of a carnival' lists the carnivals by date; choosing one prefills the empty date and venue, clears the default round, shows Pitch and persists carnivalId; 'Not part of a carnival' unlinks", async () => {
    const iso = daysFromNow(10), later = daysFromNow(40);
    await load(makeData({ players: kids, fixtures: [game()], sessions: [linked({ id: "c2", title: "Spring carnival", dateISO: later, location: "Ripley Valley" }), linked()] }));
    await enterCoachMode();
    toResults();
    fireEvent.click(await screen.findByText("Add fixture"));
    await screen.findByText("Add fixture", { selector: ".sheet h2" });
    const select = screen.getByLabelText("Part of a carnival");
    expect([...select.options].map((o) => o.textContent)).toEqual(["Not part of a carnival", `Winter carnival · ${fmtDate(iso)}`, `Spring carnival · ${fmtDate(later)}`]);
    expect(select.value).toBe("");
    expect(screen.getByLabelText("Round").value).toBe("2");
    expect(screen.queryByLabelText("Pitch")).toBeNull();
    fireEvent.change(select, { target: { value: "c1" } });
    expect(document.querySelector(".sheet input[type=date]").value).toBe(iso);
    expect(screen.getByDisplayValue("Perry Park")).toBeTruthy();
    expect(screen.getByLabelText("Round").value).toBe("");
    fireEvent.change(screen.getByLabelText("Pitch"), { target: { value: "4" } });
    fireEvent.change(screen.getByText("Opponent", { selector: "label" }).nextSibling, { target: { value: "Oxley United" } });
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    let saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    const added = saved.fixtures.find((x) => x.opponent === "Oxley United");
    expect(added).toMatchObject({ carnivalId: "c1", dateISO: iso, venue: "Perry Park", pitch: "4", round: null, status: "upcoming" });
    // A typed date / venue is kept when a carnival is chosen; unlinking drops carnivalId.
    const row = [...document.querySelectorAll(".mrow")].find((r) => r.textContent.includes("Oxley United"));
    fireEvent.click(row);
    await waitFor(() => expect(headerTitle()).toBe("Winter carnival"));
    fireEvent.click(screen.getByText("Edit"));
    await screen.findByText("Edit fixture", { selector: ".sheet h2" });
    expect(screen.getByLabelText("Part of a carnival").value).toBe("c1");
    fireEvent.change(screen.getByLabelText("Part of a carnival"), { target: { value: "" } });
    expect(screen.queryByLabelText("Pitch")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() => expect(storage.set.mock.calls.length).toBeGreaterThan(1));
    saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect("carnivalId" in saved.fixtures.find((x) => x.opponent === "Oxley United")).toBe(false);
    await waitFor(() => expect(headerTitle()).toBe("Match")); // no carnival, no round
  });

  it("results: a carnival game is listed with the carnival tag and a medal where the round is blank, the footnote shows, and the Fixtures head still says Add fixture", async () => {
    await load(makeData({ players: kids, fixtures: [game(), cgame()], sessions: [linked()] }));
    await enterCoachMode();
    toResults();
    const fixtures = resCard("Fixtures");
    const rows = [...fixtures.querySelectorAll(".mrow")];
    expect(rows.map((r) => r.querySelector(".mr-name").textContent)).toEqual(["Test FC", "Test FC"]); // both home
    const cg = rows.find((r) => r.textContent.includes("Zebras FC")), lg = rows.find((r) => r.textContent.includes("Wests"));
    expect(cg.querySelector(".mr-round .r svg.mr-medal")).toBeTruthy();
    expect(cg.querySelector(".mr-round .r").textContent).toBe("");
    expect(cg.querySelector(".mrow-tag .mtag").textContent).toBe("Winter carnival");
    expect(cg.querySelector(".mtag svg")).toBeTruthy();
    expect(cg.querySelector(".mtime").textContent).toBe("08:30");
    expect(lg.querySelector(".mr-round .r").textContent).toBe("7");
    expect(lg.querySelector(".mrow-tag")).toBeNull();
    expect(within(fixtures).getByText("Add fixture")).toBeTruthy();
    expect(screen.getByText("Carnival games are tagged with their carnival and don't count toward the season record.").className).toBe("footnote res-foot");
    // A carnival game with a round keeps the number, and the tag.
    cleanup();
    await load(makeData({ players: kids, fixtures: [cgame({ round: 3 })], sessions: [linked()] }));
    toResults();
    const r = document.querySelector(".mrow");
    expect(r.querySelector(".mr-round .r").textContent).toBe("3");
    expect(r.querySelector(".mtag").textContent).toBe("Winter carnival");
    // No carnival game: no footnote (a dangling id is a normal fixture).
    cleanup();
    await load(makeData({ players: kids, fixtures: [cgame({ carnivalId: "gone" })], sessions: [linked()] }));
    toResults();
    expect(screen.queryByText(/don't count toward the season record/)).toBeNull();
    expect(document.querySelector(".mtag")).toBeNull();
    expect(document.querySelector(".mr-round .r").textContent).toBe("–");
  });

  it("match detail: the hero reads 'Carnival · title · date', the header is the carnival title over 'vs opponent · date', the Who's in card is replaced by 'Replies are on the carnival' (which opens the carnival sheet), and there is no per-game calendar chip", async () => {
    const iso = daysFromNow(10);
    meFetch(hatOf("parent", ["p1"], ["Sam Smith"]));
    await load(makeData({ players: kids, fixtures: [game(), cgame()], sessions: [linked({ availability: { [iso]: { p2: { status: "in" }, p3: { status: "out", reason: "Away" } } } })] }));
    await expectChip("Parent of Sam");
    toResults();
    fireEvent.click([...document.querySelectorAll(".mrow")].find((r) => r.textContent.includes("Zebras FC")));
    await waitFor(() => expect(headerTitle()).toBe("Winter carnival"));
    expect(headerKicker()).toBe(`vs Zebras FC · ${fmtDate(iso)}`);
    expect(document.querySelector(".mh-label").textContent).toBe(`Carnival · Winter carnival · ${fmtDate(iso)}`);
    expect(screen.queryByText("Who's in", { selector: ".label" })).toBeNull();
    expect(document.querySelector(".whosin")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull(); // one reply covers the day
    const link = screen.getByText("Replies are on the carnival").closest(".linkcard");
    expect(link.querySelector(".lc-sub").textContent).toBe("1 in · 1 out · 1 no reply");
    expect(link.querySelector(".lc-ic svg")).toBeTruthy();
    expect(screen.queryByText("Add to your calendar")).toBeNull();
    expect(screen.getByText("Share to WhatsApp").getAttribute("href")).toContain(encodeURIComponent("Test FC — Winter carnival vs Zebras FC"));
    fireEvent.click(link);
    await screen.findByText("Winter carnival", { selector: ".sheet h2" });
    expect(screen.getByText("Who's coming?", { selector: ".label" }).closest(".card").querySelector(".wi-count").textContent).toBe("1 in · 1 out · 1 no reply");
    expect(within(document.querySelector(".sheet")).getByRole("button", { name: "Reply" })).toBeTruthy(); // Sam replies here
    // The Duties card is still the game's own.
    closeSheet();
    expect(document.querySelector(".dutycard")).toBeTruthy();
  });

  it("calendar: the linked game paints no crest (the badge covers its carnival day, and a mis-dated game leaves its own day blank); the list and day-sheet rows fold it into the carnival row, whose meta counts it", async () => {
    const other = new Date().getDate() > 1 ? daysFromNow(-1) : daysFromNow(1);
    await load(makeData({ players: kids, fixtures: [game({ dateISO: todayISO }), cgame({ dateISO: todayISO }), cgame({ id: "cg2", dateISO: other, opponent: "Bears", time: "10:00" })], sessions: [linked({ dateISO: todayISO })] }));
    toCalendar();
    const cell = cellFor(todayISO);
    expect(cell.querySelector(".cal-carnival")).toBeTruthy();
    expect(cell.querySelector(".cal-crest")).toBeNull();
    const stray = cellFor(other);
    expect(stray.querySelector(".cal-crest")).toBeNull();
    expect(stray.querySelector(".cal-dot")).toBeNull();
    expect(stray.querySelector(".cal-carnival")).toBeNull();
    const rows = [...document.querySelectorAll(".callist .wk-row")];
    expect(rows.map((r) => r.querySelector(".wk-title").textContent)).toEqual(["Winter carnival", "vs Wests"]);
    expect(rows[0].querySelector(".wk-meta").textContent).toBe("2 games · Perry Park · 08:00–14:00");
    fireEvent.click(cell);
    const sheetRows = await waitFor(() => { const r = document.querySelectorAll(".sheet .wk-row"); expect(r.length).toBe(2); return r; });
    expect([...sheetRows].map((r) => r.querySelector(".wk-title").textContent)).toEqual(["Winter carnival", "vs Wests"]);
    closeSheet();
    fireEvent.click(stray);
    expect(document.querySelector(".sheet")).toBeNull(); // nothing to show on that day
  });

  it("home: the Next game card is the next league game, not the earlier carnival game; Next 7 days folds the game into the carnival row; the Season tiles and Stats leave carnival games out", async () => {
    const iso = daysFromNow(3);
    await load(makeData({ players: kids, fixtures: [
      game(), // Wests in 12 days
      cgame({ dateISO: iso }),
      { id: "r5", round: 5, status: "played", dateISO: daysFromNow(-14), time: "09:00", opponent: "Rovers", homeAway: "H", us: 3, them: 1, goals: [{ pid: "p1", n: 3 }], availability: {} },
      cgame({ id: "cg0", carnivalId: "c0", status: "played", dateISO: daysFromNow(-7), us: 6, them: 0, opponent: "Lions", goals: [{ pid: "p2", n: 6 }] })
    ], sessions: [linked({ dateISO: iso }), linked({ id: "c0", title: "Autumn carnival", dateISO: daysFromNow(-7) })] }));
    const ng = document.querySelector(".nextgame");
    expect([...ng.querySelectorAll(".mu-name")].map((e) => e.textContent)).toEqual(["Test FC", "Wests"]);
    expect(ng.querySelector(".ng-label").textContent).toBe("Next game · Round 7 · Home");
    const week = document.querySelector(".week");
    expect([...week.querySelectorAll(".wk-title")].map((e) => e.textContent)).toEqual(["Winter carnival"]);
    expect(week.querySelector(".wk-meta").textContent).toBe("1 game · Perry Park · 08:00–14:00");
    expect(document.querySelector(".carnivalcard .cc-meta").textContent).toBe("1 game · Perry Park · 08:00–14:00");
    // Season so far: one league game, not the 6–0 carnival win; Sam's 3 goals, not Alex's 6.
    expect([...document.querySelectorAll(".season .tile .v")].map((e) => e.textContent)).toEqual(["1", "1", "0", "3"]);
    expect(document.querySelector(".season .fa").textContent).toBe("3 for · 1 against");
    expect(document.querySelectorAll(".season .pip")).toHaveLength(1);
    fireEvent.click(screen.getByText("All stats ›"));
    await screen.findByText("Top scorers");
    expect([...document.querySelectorAll(".st-tiles .tile .v")].map((e) => e.textContent)).toEqual(["1", "1", "0", "0", "3"]);
    expect(document.querySelectorAll(".st-col")).toHaveLength(1);
    expect([...document.querySelectorAll(".sc-row .pr-name b")].map((e) => e.textContent)).toEqual(["Sam Smith"]);
  });

  it("carnival sheet: the Games card lists the linked fixtures by time with the pitch, or the score coloured by result once played; tapping one opens Match detail; the coach's empty copy points to Results; deleting the carnival unlinks its games", async () => {
    const iso = pastISO();
    await load(makeData({ players: kids, fixtures: [
      cgame({ id: "cg2", dateISO: iso, time: "09:30", opponent: "Oxley United", status: "played", us: 1, them: 2, pitch: "" }),
      cgame({ id: "cg1", dateISO: iso, time: "08:30", opponent: "Zebras FC", status: "played", us: 3, them: 1 }),
      cgame({ id: "cg3", dateISO: iso, time: "10:30", opponent: "Bears", status: "cancelled" }),
      cgame({ id: "cg4", dateISO: iso, time: "11:30", opponent: "Wolves", status: "upcoming" })
    ], sessions: [linked({ dateISO: iso })] }));
    await enterCoachMode();
    toCalendar();
    showMonthOf(iso);
    fireEvent.click(cellFor(iso));
    fireEvent.click(await screen.findByText("Winter carnival", { selector: ".sheet .wk-title" }));
    await screen.findByText("Winter carnival", { selector: ".sheet h2" });
    const gamesCard = screen.getByText("Games", { selector: ".sheet .label" }).closest(".card");
    const rows = [...gamesCard.querySelectorAll(".cv-game")];
    expect(rows.map((r) => r.querySelector(".cv-time").textContent)).toEqual(["08:30", "09:30", "10:30", "11:30"]);
    expect(rows.map((r) => r.querySelector(".cv-opp").textContent)).toEqual(["Zebras FC", "Oxley United", "Bears", "Wolves"]);
    expect(rows[0].querySelector(".mscore").textContent).toBe("3–1");
    expect(rows[0].querySelector(".mscore").className).toBe("mscore win");
    expect(rows[1].querySelector(".mscore").className).toBe("mscore loss");
    expect(rows[2].querySelector(".mstate").textContent).toBe("Canc");
    expect(rows[3].querySelector(".cv-pitch").textContent).toBe("Pitch 2");
    expect(rows[3].querySelector(".mscore")).toBeNull();
    expect(rows.every((r) => r.getAttribute("role") === "button")).toBe(true);
    fireEvent.click(rows[0]);
    await waitFor(() => expect(headerTitle()).toBe("Winter carnival"));
    expect(document.querySelector(".sheet")).toBeNull();
    expect(document.querySelector(".mu-big").textContent).toBe("3–1");
    // Delete the carnival: the fixtures stay, unlinked.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(cellFor(iso));
    fireEvent.click(await screen.findByText("Winter carnival", { selector: ".sheet .wk-title" }));
    fireEvent.click(await screen.findByText("Delete"));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.sessions).toEqual([]);
    expect(saved.fixtures).toHaveLength(4);
    expect(saved.fixtures.every((f) => !("carnivalId" in f))).toBe(true);
    // Now ordinary results: no tag, a dash for the blank round.
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    expect(document.querySelector(".mtag")).toBeNull();
    expect(document.querySelector(".mrow .mr-round .r").textContent).toBe("–");
    expect(screen.queryByText(/don't count toward the season record/)).toBeNull();
    // Empty Games card, coach copy.
    cleanup();
    await load(makeData({ players: kids, fixtures: [], sessions: [linked({ dateISO: daysFromNow(2) })] }));
    await enterCoachMode();
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    const empty = (await screen.findByText("Games", { selector: ".sheet .label" })).closest(".card");
    expect(within(empty).getByText("No games linked yet. Add each game under Results and choose this carnival.").className).toBe("cv-empty");
  });

  it("an old hand-typed games list still renders read-only when a carnival has no linked fixtures, and is ignored once it has one", async () => {
    await load(makeData({ players: kids, fixtures: [], sessions: [carnival({ dateISO: daysFromNow(2) })] }));
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    const gamesCard = (await screen.findByText("Games", { selector: ".sheet .label" })).closest(".card");
    const rows = [...gamesCard.querySelectorAll(".cv-game")];
    expect(rows.map((r) => r.querySelector(".cv-opp").textContent)).toEqual(["Zebras FC", "Oxley United"]);
    expect(rows.map((r) => r.querySelector(".cv-pitch").textContent)).toEqual(["Pitch 2", "Pitch 4"]);
    expect(rows.every((r) => r.getAttribute("role") === null)).toBe(true); // nothing to open
    expect(document.querySelector(".carnivalcard .cc-meta").textContent).toBe(META);
    cleanup();
    await load(makeData({ players: kids, fixtures: [cgame({ dateISO: daysFromNow(2), opponent: "Wolves" })], sessions: [carnival({ dateISO: daysFromNow(2) })] }));
    expect(document.querySelector(".carnivalcard .cc-meta").textContent).toBe("1 game · Perry Park · 08:00–14:00");
    fireEvent.click(document.querySelector(".carnivalcard .cc-body"));
    const card2 = (await screen.findByText("Games", { selector: ".sheet .label" })).closest(".card");
    expect([...card2.querySelectorAll(".cv-opp")].map((e) => e.textContent)).toEqual(["Wolves"]);
  });

  it("the season window does not hide a carnival dated outside it (Home rows and card), while weekly training stays clamped", async () => {
    const iso = daysFromNow(3);
    const season = { startISO: daysFromNow(-200), endISO: daysFromNow(-20) }; // a finished season
    const training = { id: "s1", title: "Training", kind: "training", recur: "weekly", weekday: new Date(iso + "T00:00:00").getDay(), time: "16:30", location: "JF O'Grady", availability: {} };
    await load(makeData({ team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", season }, players: kids, fixtures: [], sessions: [training, carnival({ dateISO: iso })] }));
    const week = document.querySelector(".week");
    expect([...week.querySelectorAll(".wk-title")].map((e) => e.textContent)).toEqual(["Winter carnival"]);
    expect(week.querySelector(".wk-meta").textContent).toBe(META);
    expect(document.querySelector(".carnivalcard")).toBeTruthy();
  });
});

describe("Bulk import of training and games", () => {
  const thisYear = new Date().getFullYear();
  const Y = thisYear + 1;
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const nav = (label) => fireEvent.click(within(screen.getByRole("navigation")).getByText(label));
  const sheetTitle = () => document.querySelector(".sheet h2")?.textContent;
  const openTraining = async () => {
    nav("Calendar");
    fireEvent.click(await screen.findByText("Import training"));
    await waitFor(() => expect(sheetTitle()).toBe("Import training"));
  };
  const openGames = async () => {
    nav("Results");
    fireEvent.click(await screen.findByText("Import games"));
    await waitFor(() => expect(sheetTitle()).toBe("Import games"));
  };
  const paste = (text, label = "Training list") => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
  const fileInput = () => document.querySelector(".sheet .filebtn input[type=file]");
  const upload = (text, name = "schedule.csv") => fireEvent.change(fileInput(), { target: { files: [new File([text], name, { type: "text/csv" })] } });
  const sheetButton = () => document.querySelector(".sheet .btn");
  const statusLines = () => [...screen.getByRole("status").children].map((el) => el.textContent);
  const saved = () => JSON.parse(storage.set.mock.calls.at(-1)[1]);
  const closed = () => waitFor(() => expect(document.querySelector(".sheet")).toBeNull());
  // A stored session or game without its id and its import stamp.
  const bare = ({ id, imported, ...x }) => x;
  // Two sessions inside this year's (default) season and two that run into next year.
  const TWO = [`12/03/${thisYear}, 5:00pm, 6:00pm, Home Ground`, `19/03/${thisYear}, 5:00pm, 6:15pm, Home Ground`].join("\n");
  const NEXT_YEAR = [`10/02/${Y}, 16:30, 17:30, Home Ground`, `17/02/${Y}, 16:30, 17:30, Home Ground`].join("\n");
  // The layout XPS Network exports: one header row, Practice rows, a duration and an arrive-early column.
  const XPS_HEAD = "Session Type (Game/Practice/Event),Team/Group,Date,Time,Duration (minutes),Arrive X min before,Label,Color (1-12),Notes,Coach's Notes,Location,Location Description,Notify Athletes Now (Yes/No),Notify Family Now (Yes/No)";
  const xps = (rows) => [XPS_HEAD, ...rows].join("\n");

  it("only a coach is offered the imports: on Calendar, on Results and in Team settings", async () => {
    await load(makeData());
    nav("Calendar");
    await waitFor(() => expect(document.querySelector(".callist")).toBeTruthy());
    expect(screen.queryByText("Import training")).toBeNull();
    nav("Results");
    expect(screen.queryByText("Import games")).toBeNull();
    expect(screen.queryByText("Import results")).toBeNull();
    await enterCoachMode();
    expect(await screen.findByText("Import games")).toBeTruthy();
    expect(screen.getByText("Import results")).toBeTruthy();
    nav("Calendar");
    expect(await screen.findByText("Import training")).toBeTruthy();
    await openSettings();
    fireEvent.click(screen.getByText("Import training or games (CSV)"));
    await waitFor(() => expect(sheetTitle()).toBe("Import training"));
  });

  it("a pasted list is read back before anything is saved, then stored as dated training sessions", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    expect(sheetButton().disabled).toBe(true);
    expect(sheetButton().textContent).toBe("Add sessions");
    paste(TWO);
    expect(statusLines()).toEqual([
      "Ready to add 2 sessions",
      `12 Mar – 19 Mar ${thisYear}`,
      `First one: ${fmtDate(`${thisYear}-03-12`)} · 17:00–18:00 · Home Ground`
    ]);
    expect(storage.set).not.toHaveBeenCalled();
    expect(sheetButton().textContent).toBe("Add 2 sessions");
    fireEvent.click(sheetButton());
    await closed();
    const out = saved();
    expect(out.sessions.map(bare)).toEqual([
      { title: "Training", kind: "training", time: "17:00", endTime: "18:00", location: "Home Ground", notes: "", recur: "once", dateISO: `${thisYear}-03-12` },
      { title: "Training", kind: "training", time: "17:00", endTime: "18:15", location: "Home Ground", notes: "", recur: "once", dateISO: `${thisYear}-03-19` }
    ]);
    expect(new Set(out.sessions.map((s) => s.id)).size).toBe(2);
    // Both carry the one stamp of this import: today's date and the time.
    expect(new Set(out.sessions.map((s) => s.imported)).size).toBe(1);
    expect(out.sessions[0].imported).toMatch(new RegExp(`^${isoLocal(new Date())}T\\d\\d:\\d\\d:\\d\\d$`));
    expect(out.fixtures).toEqual(makeData().fixtures); // games untouched
    expect(out.players).toEqual(makeData().players);
    expect(fetch.mock.calls.some((c) => String(c[0]).includes("/api/team-settings"))).toBe(false); // nothing outside the season
  });

  it("the sessions then show on the calendar", async () => {
    const today = new Date();
    const dd = String(Math.min(28, today.getDate())).padStart(2, "0"), mm = String(today.getMonth() + 1).padStart(2, "0");
    await load(makeData({ fixtures: [] }));
    await enterCoachMode();
    await openTraining();
    paste(`${dd}/${mm}/${thisYear}, 5:00pm, 6:00pm, Home Ground, Skills night`);
    fireEvent.click(sheetButton());
    await closed();
    const cell = [...document.querySelectorAll(".cal-cell")].find((c) => +c.querySelector(".n").textContent === +dd);
    expect(cell.querySelector(".cal-dot.training")).toBeTruthy();
  });

  it("an uploaded XPS file is read as it is: duration gives the finish, arriving early becomes a note, coach's notes stay out", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    upload(xps([
      `Practice,U9 Reds,12/03/${thisYear},16:30,60,5,Training,3,Bring a ball,Private thoughts,Home Ground,Field 2,No,No`,
      `Practice,U9 Reds,14/03/${thisYear},16:30,75,0,,3,,Keep this quiet,Home Ground,,No,No`
    ]), "U9-import.csv");
    await screen.findByText("U9-import.csv");
    expect(statusLines()[0]).toBe("Ready to add 2 sessions");
    expect(screen.getByLabelText("Training list").value).toContain("Practice,U9 Reds");
    expect(screen.queryByText(/Import which/)).toBeNull(); // one team in the file: nothing to choose
    fireEvent.click(sheetButton());
    await closed();
    const out = saved().sessions.map(bare);
    expect(out).toEqual([
      { title: "Training", kind: "training", time: "16:30", endTime: "17:30", location: "Home Ground", notes: "Bring a ball Field 2 Arrive 5 minutes early.", recur: "once", dateISO: `${thisYear}-03-12` },
      { title: "Training", kind: "training", time: "16:30", endTime: "17:45", location: "Home Ground", notes: "", recur: "once", dateISO: `${thisYear}-03-14` }
    ]);
    expect(JSON.stringify(saved())).not.toMatch(/Private thoughts|Keep this quiet/);
  });

  it("a file covering several teams asks which to import and keeps only those rows", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    upload(xps([
      `Practice,U9 Reds,12/03/${thisYear},16:30,60,0,,3,,,Home Ground,,No,No`,
      `Practice,U10 Blues,12/03/${thisYear},17:30,60,0,,3,,,Home Ground,,No,No`,
      `Practice,U9 Reds,14/03/${thisYear},16:30,60,0,,3,,,Home Ground,,No,No`
    ]));
    await screen.findByText(/This file covers 2 teams/);
    expect(statusLines()).toEqual(["Choose a team above."]);
    expect(sheetButton().disabled).toBe(true);
    const reds = screen.getByRole("button", { name: "U9 Reds" });
    expect(reds.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(reds);
    expect(reds.getAttribute("aria-pressed")).toBe("true");
    expect(statusLines()[0]).toBe("Ready to add 2 sessions");
    fireEvent.click(sheetButton());
    await closed();
    expect(saved().sessions.map((s) => `${s.dateISO} ${s.time}`)).toEqual([`${thisYear}-03-12 16:30`, `${thisYear}-03-14 16:30`]);
  });

  it("sessions past the season offer to extend it: the sessions are stored first, then the wider season goes through /api/team-settings", async () => {
    stubNarrowRoutes();
    await load(makeData({ fixtures: [] }));
    await enterCoachMode();
    await openTraining();
    paste(NEXT_YEAR);
    const sw = screen.getByRole("switch", { name: "Extend the season to fit" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector(".sheet").textContent).toContain(`2 are outside this team's season (1 Jan – 31 Dec ${thisYear}). Extend the season to 1 Jan ${thisYear} – 17 Feb ${Y} so they show on the calendar.`);
    fireEvent.click(sheetButton());
    await closed();
    expect(saved().sessions.map((s) => s.dateISO)).toEqual([`${Y}-02-10`, `${Y}-02-17`]);
    expect(bodyOf("/api/team-settings")).toEqual({ season: { startISO: `${thisYear}-01-01`, endISO: `${Y}-02-17` } });
    // The season never rides on the whole-document save.
    expect(saved().team.season).toBeUndefined();
    // And the calendar now reaches February of next year, where they are.
    const nextBtn = () => document.querySelector('button.cg-nav[aria-label="Next month"]');
    expect(screen.getByRole("button", { name: "Next month" })).toBe(nextBtn());
    while (!nextBtn().disabled) fireEvent.click(nextBtn());
    expect(document.querySelector(".cg-month").textContent).toBe(`February ${Y}`);
    expect([...document.querySelectorAll(".cal-cell")].filter((c) => c.querySelector(".cal-dot.training")).map((c) => +c.querySelector(".n").textContent)).toEqual([10, 17]);
  });

  it("with the switch off the sessions are still stored and the season is left alone", async () => {
    stubNarrowRoutes();
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(NEXT_YEAR);
    fireEvent.click(screen.getByRole("switch", { name: "Extend the season to fit" }));
    expect(screen.getByRole("switch", { name: "Extend the season to fit" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sheetButton());
    await closed();
    expect(saved().sessions.length).toBe(2);
    expect(callTo("/api/team-settings")).toBeUndefined();
  });

  it("when the season cannot stretch that far it says so and points to Team settings", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(`10/02/${Y + 1}, 16:30, 17:30, Home Ground`);
    expect(screen.queryByRole("switch", { name: "Extend the season to fit" })).toBeNull();
    expect(document.querySelector(".sheet").textContent).toMatch(/1 is outside this team's season .* and too far from it to extend here\. It is saved, but the calendar only shows months inside the season: change it in Team settings\./);
    expect(sheetButton().textContent).toBe("Add 1 session");
  });

  it("a refused save leaves the season alone", async () => {
    stubNarrowRoutes();
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(NEXT_YEAR);
    storage.set.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(sheetButton());
    await closed();
    expect(callTo("/api/team-settings")).toBeUndefined();
  });

  it("if the season write is refused the sessions stay and a toast says where to set it", async () => {
    fetch.mockImplementation((url) => Promise.resolve(String(url).includes("/api/team-settings")
      ? { ok: false, status: 500, json: async () => ({ error: "boom" }) } : { ok: false, json: async () => ({}) }));
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(NEXT_YEAR);
    fireEvent.click(sheetButton());
    await closed();
    expect(saved().sessions.length).toBe(2);
    expect(await screen.findByText("Added. The season could not be changed: set it in Team settings.")).toBeTruthy();
  });

  it("importing the same list again adds nothing, and fills in only what was blank", async () => {
    const have = [
      { id: "s1", title: "Training", kind: "training", recur: "once", dateISO: `${thisYear}-03-12`, time: "17:00", endTime: "18:00", location: "Home Ground", notes: "" },
      { id: "s2", title: "Training", kind: "training", recur: "once", dateISO: `${thisYear}-03-19`, time: "17:00", endTime: "", location: "Top oval", notes: "" }
    ];
    await load(makeData({ sessions: have }));
    await enterCoachMode();
    await openTraining();
    paste(TWO);
    expect(statusLines()).toEqual(["Filling in missing details on 1 already there.", "1 already on the calendar."]);
    expect(sheetButton().textContent).toBe("Update 1");
    fireEvent.click(sheetButton());
    await closed();
    // The finish time was blank and is filled; the location the coach typed is kept.
    expect(saved().sessions).toEqual([have[0], { ...have[1], endTime: "18:15" }]);
  });

  it("nothing new and nothing blank: the button says so and stays off", async () => {
    const have = [
      { id: "s1", title: "Training", kind: "training", recur: "once", dateISO: `${thisYear}-03-12`, time: "17:00", endTime: "18:00", location: "Home Ground", notes: "" },
      { id: "s2", title: "Training", kind: "training", recur: "once", dateISO: `${thisYear}-03-19`, time: "17:00", endTime: "18:15", location: "Home Ground", notes: "" }
    ];
    await load(makeData({ sessions: have }));
    await enterCoachMode();
    await openTraining();
    paste(TWO);
    expect(statusLines()).toEqual(["2 already on the calendar."]);
    expect(sheetButton().textContent).toBe("Nothing to add");
    expect(sheetButton().disabled).toBe(true);
  });

  it("dated sessions an existing weekly session already runs are not added on top of it", async () => {
    // A weekly session on the weekday of 12 March at 17:00 already covers both dates.
    const weekday = new Date(`${thisYear}-03-12T00:00:00`).getDay();
    const weekly = { id: "w1", title: "Training", kind: "training", recur: "weekly", weekday, startISO: "", untilISO: "", dateISO: "", time: "17:00", endTime: "18:00", location: "Home Ground", notes: "" };
    await load(makeData({ sessions: [weekly] }));
    await enterCoachMode();
    await openTraining();
    paste(TWO);
    expect(statusLines()).toEqual(["2 already on the calendar."]);
    expect(sheetButton().disabled).toBe(true);
  });

  it("already imported but outside the season: the button extends the season without saving the document again", async () => {
    stubNarrowRoutes();
    const have = [
      { id: "s1", title: "Training", kind: "training", recur: "once", dateISO: `${Y}-02-10`, time: "16:30", endTime: "17:30", location: "Home Ground", notes: "" },
      { id: "s2", title: "Training", kind: "training", recur: "once", dateISO: `${Y}-02-17`, time: "16:30", endTime: "17:30", location: "Home Ground", notes: "" }
    ];
    await load(makeData({ sessions: have }));
    await enterCoachMode();
    await openTraining();
    paste(NEXT_YEAR);
    expect(statusLines()).toEqual(["2 already on the calendar."]);
    expect(sheetButton().textContent).toBe("Extend the season");
    storage.set.mockClear();
    fireEvent.click(sheetButton());
    await closed();
    expect(bodyOf("/api/team-settings")).toEqual({ season: { startISO: `${thisYear}-01-01`, endISO: `${Y}-02-17` } });
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("rows it cannot read are named with the reason, and the rest still import", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste([`12/03/${thisYear}, 5:00pm, 6:00pm, Home Ground`, "sometime soon, 5pm, 6pm, Home Ground"].join("\n"));
    expect(statusLines().at(-1)).toBe("1 row skipped: row 2 has no date it can read.");
    expect(sheetButton().textContent).toBe("Add 1 session");
    paste("just some words");
    expect(statusLines()).toEqual(["1 row skipped: row 1 has no date it can read."]);
    expect(sheetButton().disabled).toBe(true);
  });

  it("a weekly row becomes one weekly session with its finish date", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(["Date,Start,Finish,Title,Venue,Notes,Repeat,Until", `05/03/${thisYear},5:00pm,6:00pm,Training,Home Ground,,weekly,26/03/${thisYear}`].join("\n"));
    expect(statusLines()).toEqual([
      "Ready to add 1 session",
      `5 Mar – 26 Mar ${thisYear}`,
      `First one: ${fmtDate(`${thisYear}-03-05`)} · weekly, 17:00–18:00 · Home Ground`
    ]);
    fireEvent.click(sheetButton());
    await closed();
    const [s] = saved().sessions;
    expect(s).toMatchObject({ recur: "weekly", weekday: new Date(`${thisYear}-03-05T00:00:00`).getDay(), startISO: `${thisYear}-03-05`, untilISO: `${thisYear}-03-26`, time: "17:00", endTime: "18:00" });
  });

  it("games import from Results as fixtures Squadi sync will not touch, with home or away, venue and round", async () => {
    await load(makeData());
    await enterCoachMode();
    await openGames();
    paste([`14/03/${thisYear}, 9:00am, City, Home, Home Ground, 1`, `21/03/${thisYear}, 10:15am, @ Rovers, Rovers Park, 2`].join("\n"), "Games list");
    expect(statusLines()).toEqual([
      "Ready to add 2 games",
      `14 Mar – 21 Mar ${thisYear}`,
      `First one: ${fmtDate(`${thisYear}-03-14`)} · 09:00 vs City · Home Ground`
    ]);
    expect(sheetButton().textContent).toBe("Add 2 games");
    fireEvent.click(sheetButton());
    await closed();
    const out = saved();
    expect(out.fixtures.length).toBe(3);
    expect(out.fixtures[0]).toEqual(makeData().fixtures[0]);
    expect(out.fixtures.slice(1).every((f) => f.imported)).toBe(true);
    expect(out.fixtures.slice(1).map(bare)).toEqual([
      { round: 1, dateISO: `${thisYear}-03-14`, time: "09:00", opponent: "City", venue: "Home Ground", homeAway: "H", status: "upcoming", us: null, them: null, fruit: "", gk: "", goals: [], assists: [], notes: "", video: "", chapters: [], manual: true },
      { round: 2, dateISO: `${thisYear}-03-21`, time: "10:15", opponent: "Rovers", venue: "Rovers Park", homeAway: "A", status: "upcoming", us: null, them: null, fruit: "", gk: "", goals: [], assists: [], notes: "", video: "", chapters: [], manual: true }
    ]);
    expect(out.sessions).toEqual([]);
  });

  it("a game already on the list is not added twice, and a file can carry training and games together", async () => {
    const f1 = makeData().fixtures[0];
    const [y, m, d] = f1.dateISO.split("-");
    await load(makeData());
    await enterCoachMode();
    await openGames();
    paste(["Type,Date,Time,Opponent,Venue,Title", `Game,${d}/${m}/${y},9:00am,wests,Perry Park,`, `Training,${d}/${m}/${y},5:00pm,,Home Ground,Recovery`].join("\n"), "Games list");
    expect(statusLines().slice(0, 1)).toEqual(["Ready to add 1 session"]);
    expect(statusLines().at(-1)).toBe("1 already on the calendar.");
    expect(sheetButton().textContent).toBe("Add 1 session");
    fireEvent.click(sheetButton());
    await closed();
    expect(saved().fixtures).toEqual([f1]);
    expect(saved().sessions.map((s) => s.title)).toEqual(["Recovery"]);
  });

  it("the mode switch turns the training sheet into the games one, and each has a starter CSV to download", async () => {
    // Record what the browser is handed: the file's name and its text.
    const files = [];
    let blob = null;
    const createObjectURL = vi.fn((b) => { blob = b; return "blob:template"; });
    const revokeObjectURL = vi.fn();
    const had = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = createObjectURL; URL.revokeObjectURL = revokeObjectURL;
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () { files.push({ name: this.download, href: this.getAttribute("href"), blob }); });
    try {
      await load(makeData());
      await enterCoachMode();
      await openTraining();
      fireEvent.click(screen.getByRole("button", { name: "Download a template" }));
      expect(screen.getByRole("button", { name: "Training" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Games" }));
      expect(sheetTitle()).toBe("Import games");
      expect(screen.getByLabelText("Games list")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Download a template" }));
      expect(files.map((f) => f.name)).toEqual(["training-template.csv", "games-template.csv"]);
      expect(files.every((f) => f.href === "blob:template" && f.blob.type === "text/csv;charset=utf-8")).toBe(true);
      const textOf = (b) => new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(b); });
      expect((await textOf(files[0].blob)).split("\n")[0]).toBe("Date,Start,Finish,Title,Venue,Notes,Repeat,Until");
      expect((await textOf(files[1].blob)).split("\n")[0]).toBe("Date,Time,Opponent,Home or away,Venue,Round,Notes");
    } finally {
      click.mockRestore();
      URL.createObjectURL = had.create; URL.revokeObjectURL = had.revoke;
    }
  });

  it("each template reads back through its own sheet with nothing skipped", async () => {
    const { scheduleTemplate } = await import("@/lib/scheduleImport");
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(scheduleTemplate("training"));
    expect(statusLines()[0]).toBe("Ready to add 2 sessions");
    expect(statusLines().some((l) => /skipped/.test(l))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    paste(scheduleTemplate("games"), "Games list");
    expect(statusLines()[0]).toBe("Ready to add 2 games");
    expect(statusLines().some((l) => /skipped/.test(l))).toBe(false);
  });

  describe("taking an import back", () => {
    const typed = { id: "s0", title: "Training", kind: "training", recur: "once", dateISO: `${thisYear}-03-05`, time: "17:00", endTime: "18:00", location: "Home Ground", notes: "" };
    const sess = (id, day, stamp) => ({ ...typed, id, dateISO: `${thisYear}-03-${day}`, availability: { [`${thisYear}-03-${day}`]: { p1: { status: "in" } } }, imported: stamp });
    const game = (id, opponent, stamp, over = {}) => ({ ...makeData().fixtures[0], id, opponent, imported: stamp, ...over });
    const OLD = `${thisYear}-02-01T09:30:00`, NEW = `${thisYear}-02-20T18:05:00`;
    const stored = () => makeData({
      sessions: [typed, sess("s1", 12, OLD), sess("s2", 19, OLD), sess("s3", 26, NEW)],
      fixtures: [makeData().fixtures[0], game("g1", "City", OLD), game("g2", "Rovers", OLD, { status: "played", us: 2, them: 1 })]
    });
    const pastRows = () => [...document.querySelectorAll(".sheet .imp-row")].map((r) => r.querySelector("span").textContent);

    it("nothing imported yet: no list of earlier imports", async () => {
      await load(makeData({ sessions: [typed] }));
      await enterCoachMode();
      await openTraining();
      expect(document.querySelector(".sheet .imp-past")).toBeNull();
    });

    it("lists earlier imports newest first with what each would remove", async () => {
      await load(stored());
      await enterCoachMode();
      await openTraining();
      expect(screen.getByText("Earlier imports")).toBeTruthy();
      expect(pastRows()).toEqual([
        `${fmtDate(`${thisYear}-02-20`)}, 18:05 · 1 session`,
        `${fmtDate(`${thisYear}-02-01`)}, 09:30 · 2 sessions and 1 game (1 played game stays)`
      ]);
    });

    it("Remove asks first; Keep leaves everything as it was", async () => {
      await load(stored());
      await enterCoachMode();
      await openTraining();
      fireEvent.click(screen.getByRole("button", { name: `Remove the import of 2 sessions and 1 game made ${fmtDate(`${thisYear}-02-01`)}, 09:30` }));
      expect(pastRows()[1]).toBe("Remove 2 sessions and 1 game, and any replies to them?");
      expect(storage.set).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Keep" }));
      expect(pastRows()[1]).toBe(`${fmtDate(`${thisYear}-02-01`)}, 09:30 · 2 sessions and 1 game (1 played game stays)`);
      expect(storage.set).not.toHaveBeenCalled();
    });

    it("confirming removes that import only: typed-in sessions, other imports and played games stay, and the sheet stays open", async () => {
      await load(stored());
      await enterCoachMode();
      await openTraining();
      fireEvent.click(screen.getByRole("button", { name: `Remove the import of 2 sessions and 1 game made ${fmtDate(`${thisYear}-02-01`)}, 09:30` }));
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(storage.set).toHaveBeenCalled());
      const out = saved();
      expect(out.sessions.map((s) => s.id)).toEqual(["s0", "s3"]);
      expect(out.fixtures.map((f) => f.id)).toEqual(["f1", "g2"]);
      expect(out.players).toEqual(makeData().players);
      expect(await screen.findByText("Removed 2 sessions and 1 game")).toBeTruthy();
      expect(sheetTitle()).toBe("Import training");
      await waitFor(() => expect(pastRows()).toEqual([`${fmtDate(`${thisYear}-02-20`)}, 18:05 · 1 session`]));
    });

    it("an import made a moment ago is listed the next time the sheet opens, and can be taken back", async () => {
      await load(makeData({ sessions: [typed] }));
      await enterCoachMode();
      await openTraining();
      paste(TWO);
      fireEvent.click(sheetButton());
      await closed();
      expect(saved().sessions.length).toBe(3);
      fireEvent.click(screen.getByText("Import training"));
      await waitFor(() => expect(pastRows().length).toBe(1));
      expect(pastRows()[0]).toMatch(/ · 2 sessions$/);
      fireEvent.click(screen.getByRole("button", { name: /^Remove the import of 2 sessions made / }));
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(saved().sessions).toEqual([typed]));
      await waitFor(() => expect(document.querySelector(".sheet .imp-past")).toBeNull());
    });

    it("a refused save puts the import back on the list and says nothing was removed", async () => {
      await load(stored());
      await enterCoachMode();
      await openTraining();
      storage.set.mockRejectedValueOnce(new Error("offline"));
      fireEvent.click(screen.getByRole("button", { name: `Remove the import of 1 session made ${fmtDate(`${thisYear}-02-20`)}, 18:05` }));
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(storage.set).toHaveBeenCalled());
      await waitFor(() => expect(pastRows().length).toBe(2));
      expect(screen.queryByText("Removed 1 session")).toBeNull();
    });
  });

  it("a file that cannot be read says so and leaves the list as it was", async () => {
    await load(makeData());
    await enterCoachMode();
    await openTraining();
    paste(TWO);
    const RealReader = window.FileReader;
    class FailingReader { readAsText() { setTimeout(() => this.onerror?.(new Error("nope")), 0); } }
    vi.stubGlobal("FileReader", FailingReader);
    try {
      upload("x", "broken.csv");
      expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read that file. Try again, or paste the list instead.");
      expect(screen.getByLabelText("Training list").value).toBe(TWO);
    } finally { vi.stubGlobal("FileReader", RealReader); }
  });
});

describe("Two-team squad — paired rounds (S1) and missing numbers (S0)", () => {
  const meFetch = (me, rsvpOk = true) => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp")) return Promise.resolve({ ok: rsvpOk, json: async () => ({ ok: rsvpOk }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const parent = () => {
    const hat = { role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"] };
    return { mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "U9 Academy", role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"],
      hats: [hat], teams: [{ teamSlug: "a", teamName: "U9 Academy", hats: [hat] }], canSwitch: false, memberships: [] };
  };
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); const utils = render(<App />); return waitForLoaded().then(() => utils); };
  const sheet = () => within(document.querySelector(".sheet"));
  const rsvpBodies = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/rsvp")).map((c) => JSON.parse(c[1].body));
  const g = (id, side, over = {}) => ({ id, round: 7, ...(side ? { side } : {}), status: "upcoming", dateISO: daysFromNow(5), time: "09:00", opponent: "Oxley United", homeAway: "H", venue: "Perry Park – Field 4C", availability: {}, ...over });
  // Stored McKain first: the Home card must still follow team.sides (McKay first).
  const paired = (over = {}) => makeData({
    team: { name: "U9 Academy", division: "FQA 1", ageGroup: "U9", coachPin: "", sides: ["McKay", "McKain"] },
    fixtures: [g("fb", "McKain", { time: "10:30", venue: "Perry Park – Field 4A" }), g("fa", "McKay"), g("f8", "McKay", { round: 8, dateISO: daysFromNow(12) })],
    ...over
  });
  const tags = (root = document) => [...root.querySelectorAll(".sidetag")].map((t) => t.textContent);

  it("Home next-game card: one line per side in team.sides order, kick-off and field, tapping a line opens that game", async () => {
    await load(paired());
    const lines = [...document.querySelectorAll(".nextgame .ng-side")];
    expect(lines.map((l) => [l.querySelector(".sidetag").textContent, l.querySelector(".t").textContent, l.querySelector(".f").textContent]))
      .toEqual([["McKay", "09:00", "Field 4C"], ["McKain", "10:30", "Field 4A"]]);
    expect(document.querySelector(".nextgame .ng-shared").textContent).toBe("Perry Park");
    expect(within(document.querySelector(".nextgame")).queryByText("Details")).toBeNull();
    fireEvent.click(lines[1]);
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
    expect(headerKicker()).toBe(`McKain · vs Oxley United · ${fmtDate(daysFromNow(5))}`);
    expect(document.querySelector(".mh-label").textContent).toBe(`Round 7 · McKain · Home · ${fmtDate(daysFromNow(5))}`);
  });

  it("different grounds: each line carries its whole venue", async () => {
    await load(paired({ fixtures: [g("fa", "McKay"), g("fb", "McKain", { venue: "Dorrington Park" })] }));
    expect(document.querySelector(".ng-shared")).toBeNull();
    expect([...document.querySelectorAll(".ng-side .f")].map((f) => f.textContent)).toEqual(["Perry Park – Field 4C", "Dorrington Park"]);
  });

  it("week rows, results rows and the duties cards carry the side tag on a paired round only", async () => {
    const { container } = await load(paired());
    const week = [...container.querySelectorAll(".week .wk-row")];
    expect(week.map((r) => r.querySelector(".sidetag")?.textContent)).toEqual(["McKay", "McKain"]);
    expect(tags(container.querySelector(".week")).length).toBe(2);
    // Home shows a duties card per side of the next round.
    expect([...container.querySelectorAll(".dutycard")].map((c) => c.querySelector(".sidetag")?.textContent)).toEqual(["McKay", "McKain"]);
    fireEvent.click(screen.getByText("Results"));
    await waitFor(() => expect(container.querySelectorAll(".mrow").length).toBe(3));
    const rows = [...container.querySelectorAll(".mrow")].map((r) => [r.querySelector(".mr-round .r").textContent, r.querySelector(".sidetag")?.textContent]);
    expect(rows).toContainEqual(["7", "McKay"]);
    expect(rows).toContainEqual(["7", "McKain"]);
    expect(rows).toContainEqual(["8", undefined]); // McKain's bye: an ordinary single game
  });

  it("the Duties screen names the side beside the opponent", async () => {
    const { container } = await load(paired());
    fireEvent.click(container.querySelector(".dutycard"));
    await waitFor(() => expect(headerTitle()).toBe("Duties"));
    expect([...container.querySelectorAll(".ducard .du-head")].map((h) => h.querySelector(".sidetag")?.textContent).sort()).toEqual(["McKain", "McKay", undefined]);
  });

  it("the side tag is never red", async () => {
    await load(paired());
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("");
    const rule = css.match(/\.sidetag\{[^}]*\}/)[0];
    expect(rule).toContain("background:var(--soft)");
    expect(rule).toContain("color:var(--muted)");
    expect(rule).toContain("font-size:9px;font-weight:800");
    expect(rule).toContain("border-radius:6px");
    expect(rule).toContain("letter-spacing:.06em");
  });

  it("one reply covers both games: the sheet says so, one write goes out, and both games show the reply", async () => {
    meFetch(parent());
    await load(paired({ fixtures: [g("fa", "McKay"), g("fb", "McKain", { time: "10:30" })] }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    expect(await sheet().findByText("Your reply covers both games this round.")).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "In" }));
    await waitFor(() => expect(rsvpBodies()).toEqual([{ kind: "game", id: "fa", playerId: "p1", status: "in" }]));
    // The week rows are one per game: both now read "Sam's in".
    await waitFor(() => expect([...document.querySelectorAll(".week .wk-row .wk-pill")].map((p) => p.textContent)).toEqual(["Sam's in", "Sam's in"]));
    // Clearing clears both.
    fireEvent.click(document.querySelector(".nextgame .replyrow button"));
    fireEvent.click(await sheet().findByRole("button", { name: "In" }));
    await waitFor(() => expect(rsvpBodies()[1]).toEqual({ kind: "game", id: "fa", playerId: "p1", status: null }));
    await waitFor(() => expect([...document.querySelectorAll(".week .wk-row .wk-pill")].map((p) => p.textContent)).toEqual(["No reply", "No reply"]));
  });

  it("a refused write puts both games back", async () => {
    meFetch(parent(), false);
    await load(paired({ fixtures: [g("fa", "McKay"), g("fb", "McKain", { availability: { p1: { status: "out", reason: "Away" } } })] }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.click(await sheet().findByRole("button", { name: "In" }));
    expect(await screen.findByText("Couldn't save Sam's reply — try again.")).toBeTruthy();
    await waitFor(() => expect([...document.querySelectorAll(".week .wk-row .wk-pill")].map((p) => p.textContent)).toEqual(["No reply", "Sam's out"]));
  });

  it("the WhatsApp share names our side, and Match detail has no per-event add-to-calendar links", async () => {
    await load(paired());
    fireEvent.click(document.querySelectorAll(".nextgame .ng-side")[0]);
    await waitFor(() => expect(headerTitle()).toBe("Round 7"));
    const wa = decodeURIComponent(document.querySelector("a.washare").getAttribute("href"));
    expect(wa).toContain("⚽ U9 Academy McKay — Round 7 vs Oxley United");
    expect(screen.queryByText("Add to your calendar")).toBeNull();
    expect([...document.querySelectorAll("a")].some((a) => /calendar\.google\.com|outlook\.office\.com/.test(a.getAttribute("href") || ""))).toBe(false);
  });

  it("a single-feed team shows no tags, no side lines and no both-games line", async () => {
    meFetch(parent());
    await load(makeData({ fixtures: [g("f1", null, { venue: "Perry Park" })] }));
    expect(tags()).toEqual([]);
    expect(document.querySelector(".ng-side")).toBeNull();
    expect(screen.getByText("Details")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    await sheet().findByRole("button", { name: "In" });
    expect(sheet().queryByText("Your reply covers both games this round.")).toBeNull();
  });

  it("S0: the goals editor drops the number and the full stop for a player without one", async () => {
    await load(makeData({
      players: [{ id: "p1", name: "Sam Smith", number: 0 }, { id: "p2", name: "Alex Smith", number: 8 }],
      fixtures: [{ id: "f1", round: 7, status: "played", us: 1, them: 0, goals: [], assists: [], dateISO: daysFromNow(-3), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {} }]
    }));
    await enterCoachMode();
    fireEvent.click(screen.getByText("Results"));
    fireEvent.click(await waitFor(() => { const r = document.querySelector(".mrow"); expect(r).toBeTruthy(); return r; }));
    fireEvent.click(await screen.findByText("Edit"));
    await waitFor(() => expect(document.querySelectorAll(".sheet .gnm").length).toBe(2));
    expect([...document.querySelectorAll(".sheet .gnm")].map((n) => n.textContent)).toEqual(["Sam Smith", "8. Alex Smith"]);
  });
});

// A one-off import of a season's results (lib/resultsImport.js), for a draw
// that keeps none. Every name here is made up.
describe("Import results", () => {
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const nav = (label) => fireEvent.click(within(screen.getByRole("navigation")).getByText(label));
  const sheetTitle = () => document.querySelector(".sheet h2")?.textContent;
  const saved = () => JSON.parse(storage.set.mock.calls.at(-1)[1]);
  const g = (round, opponent, over = {}) => ({ id: "g" + round, squadiId: 900000 + round, round, dateISO: daysFromNow(-60 + round), time: "09:00", opponent, homeAway: round % 2 ? "H" : "A", venue: "Park", status: "played", us: null, them: null, availability: {}, ...over });
  const season = [g(1, "Hilltop United U10 Boys"), g(2, "Lakeside Rovers U10 Boys"), g(3, "Valley Wanderers U10 Boys", { us: 2, them: 2 }), g(4, "Ridge FC U10 Boys")];
  const open = async () => {
    await enterCoachMode();
    nav("Results");
    fireEvent.click(await screen.findByText("Import results"));
    await waitFor(() => expect(sheetTitle()).toBe("Import results"));
  };

  it("reads each line back against its round's game, saves the scores and rained-out games, and leaves a score already entered alone", async () => {
    await load(makeData({ fixtures: season }));
    await open();
    fireEvent.change(screen.getByLabelText("Results list"), { target: { value: "R1 Hilltop United 4-6\nR2 rained out\nR3 5-1\nR4 Ridge W 3-2" } });
    const rows = within(screen.getByRole("list", { name: "What each line will do" })).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".ri-note").textContent)).toEqual(["Lost 4–6", "Rained out", "Already has a score (2–2): left as it is", "Won 3–2"]);
    expect(rows[0].querySelector(".ri-main").textContent).toMatch(/^Round 1 · .* · vs Hilltop United U10 Boys$/);
    fireEvent.click(screen.getByRole("button", { name: "Save 2 scores and 1 rained-out game" }));
    await waitFor(() => expect(document.querySelector(".sheet")).toBeNull());
    const by = Object.fromEntries(saved().fixtures.map((f) => [f.id, [f.status, f.us, f.them]]));
    expect(by).toEqual({ g1: ["played", 4, 6], g2: ["cancelled", null, null], g3: ["played", 2, 2], g4: ["played", 3, 2] });
  });

  it("saves nothing while no line can be used", async () => {
    await load(makeData({ fixtures: season }));
    await open();
    fireEvent.change(screen.getByLabelText("Results list"), { target: { value: "R9 3-1\nR1 Lakeside 2-0" } });
    expect(screen.getByRole("button", { name: "Nothing to save" }).disabled).toBe(true);
    expect([...document.querySelectorAll(".ri-row.skip .ri-note")].map((e) => e.textContent)).toEqual(["No season game in round 9", "Round 1 is against Hilltop United U10 Boys"]);
  });
});

describe("Playing kit: the team's kit, switched for one game", () => {
  const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(6), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const toResults = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
  const openGame = async () => { toResults(); fireEvent.click(document.querySelector(".mrow")); await waitFor(() => expect(headerTitle()).toBe("Round 7")); };
  const kitGroup = () => screen.getByRole("group", { name: "Playing kit" });
  const kitButtons = () => within(kitGroup()).getAllByRole("button").map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? " *" : ""}`);
  const withKit = (strip, fixtures) => makeData({ team: { ...makeData().team, strip }, fixtures });

  it("a game shows the team's kit, or its own when switched, on its screen and on Home", async () => {
    await load(withKit("Red", [game()]));
    expect(document.querySelector(".ng-kit").textContent).toBe("Red kit");
    await openGame();
    expect(screen.getByText("Red kit").className).toBe("mpill kit");
    cleanup();
    await load(withKit("Red", [game({ strip: "Blue" })]));
    expect(document.querySelector(".ng-kit").textContent).toBe("Blue kit");
    await openGame();
    expect(screen.getByText("Blue kit").className).toBe("mpill kit");
  });

  it("no kit anywhere until the team or the game has one", async () => {
    await load(makeData({ fixtures: [game()] }));
    expect(document.querySelector(".ng-kit")).toBeNull();
    await openGame();
    expect(document.querySelector(".mpill.kit")).toBeNull();
    expect(screen.getByText("Arrive 08:30")).toBeTruthy();
  });

  it("the Edit sheet offers the two kits with the team's picked; switching one game saves only that game's kit, and picking the team's again clears it", async () => {
    await load(withKit("Red", [game(), game({ id: "f8", round: 8, dateISO: daysFromNow(13) })]));
    await enterCoachMode();
    await openGame();
    fireEvent.click(screen.getByText("Edit"));
    await screen.findByText("Edit fixture");
    expect(kitButtons()).toEqual(["Home (red) *", "Away (blue)"]);
    expect(screen.getByText("The team's kit, from Team settings. Switch it for a colour clash.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Away (blue)" }));
    expect(kitButtons()).toEqual(["Home (red)", "Away (blue) *"]);
    expect(screen.getByText("Switched for this game. The team usually wears the red home kit.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    let saved = JSON.parse(storage.set.mock.calls.at(-1)[1]);
    expect(saved.fixtures.map((f) => [f.id, f.strip])).toEqual([["f7", "Blue"], ["f8", undefined]]);
    expect(saved.team.strip).toBe("Red");
    await waitFor(() => expect(screen.getByText("Blue kit")).toBeTruthy());
    fireEvent.click(screen.getByText("Edit"));
    await screen.findByText("Edit fixture");
    fireEvent.click(screen.getByRole("button", { name: "Home (red)" }));
    fireEvent.click(screen.getByRole("button", { name: "Save fixture" }));
    await waitFor(() => expect(JSON.parse(storage.set.mock.calls.at(-1)[1]).fixtures[0].strip).toBe(""));
  });

  it("with no team kit, the Edit sheet keeps Not set as well", async () => {
    await load(makeData({ fixtures: [game()] }));
    await enterCoachMode();
    await openGame();
    fireEvent.click(screen.getByText("Edit"));
    await screen.findByText("Edit fixture");
    expect(kitButtons()).toEqual(["Not set *", "Home (red)", "Away (blue)"]);
    expect(screen.queryByText(/from Team settings/)).toBeNull();
  });

  it("Team settings: picking a kit writes only the kit through /api/team-settings, and Home follows it", async () => {
    stubNarrowRoutes();
    await load(makeData({ team: { ...makeData().team, parentsSee: { liveScore: false } }, fixtures: [game()] }));
    await enterCoachMode();
    await openSettings();
    const card = screen.getByText("Playing kit", { selector: ".label" }).closest(".card");
    expect(within(card).getByText("Pick the kit this team wears. You can still switch any one game to the other kit on its Edit sheet.")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Away (blue)" }));
    await waitFor(() => expect(callTo("/api/team-settings")).toBeTruthy());
    expect(bodyOf("/api/team-settings")).toEqual({ strip: "Blue" });
    await waitFor(() => expect(within(card).getByRole("button", { name: "Away (blue)" }).getAttribute("aria-pressed")).toBe("true"));
    expect(within(card).getByText("Games are in the blue away kit unless you switch one on its Edit sheet, for a colour clash.")).toBeTruthy();
    expect(storage.set).not.toHaveBeenCalled(); // no whole-document write for this
  });

  it("Team settings: a failed save puts the kit back and says so", async () => {
    await load(withKit("Red", [game()]));
    await enterCoachMode();
    await openSettings();
    const card = screen.getByText("Playing kit", { selector: ".label" }).closest(".card");
    fireEvent.click(within(card).getByRole("button", { name: "Away (blue)" }));
    await waitFor(() => expect(within(card).getByRole("button", { name: "Home (red)" }).getAttribute("aria-pressed")).toBe("true"));
    expect(card.querySelector(".note[style*='var(--red)']")).toBeTruthy();
  });

  it("Share to WhatsApp names the kit the game is in", async () => {
    await load(withKit("Blue", [game()]));
    await openGame();
    const href = decodeURIComponent(screen.getByText("Share to WhatsApp").getAttribute("href"));
    expect(href).toContain("Strip: Blue");
  });
});

// The header line under the team's name, and a round with no number named as
// its draw names it (lib/rounds.js), wherever a round number usually goes.
describe("the header line, and named rounds", () => {
  const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
  const semi = { id: "fsf", status: "upcoming", round: null, roundName: "Semi Finals", comp: "cfives", compName: "Summer Fives", dateISO: daysFromNow(3), time: "17:10", opponent: "Valley Vipers", homeAway: "H", venue: "Riverside Park – Field 1", availability: {} };

  it("has no stray dot when the team has no division, or no age group", async () => {
    const data = makeData();
    data.team.division = "";
    await load(data);
    expect(headerKicker()).toBe("U8");
    cleanup();
    const noAge = makeData();
    noAge.team.ageGroup = "  ";
    await load(noAge);
    expect(headerKicker()).toBe("Div 1");
  });

  it("a semi-final reads SF where the round goes, its name in full on hover and in its label", async () => {
    await load(makeData({ fixtures: [semi] }));
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    await waitFor(() => expect(document.querySelector(".reslist")).toBeTruthy());
    const tag = document.querySelector(".reslist .mr-round .r abbr");
    expect([tag.textContent, tag.getAttribute("title")]).toEqual(["SF", "Semi Finals"]);
    // The game's own screen is titled by it.
    fireEvent.click(document.querySelector(".reslist .mrow"));
    await waitFor(() => expect(headerTitle()).toBe("Summer Fives · Semi Finals"));
  });

  it("the duties list and the stats chart name it the same way", async () => {
    const played = { ...semi, id: "fgf", status: "played", comp: undefined, compName: undefined, roundName: "Grand Final", dateISO: daysFromNow(-3), us: 2, them: 1 };
    await load(makeData({ fixtures: [semi, played] }));
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    await waitFor(() => expect(document.querySelector(".du-round")).toBeTruthy());
    expect([...document.querySelectorAll(".du-round")].map((e) => e.textContent)).toContain("SF");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByText("All stats ›")).toBeTruthy());
    fireEvent.click(screen.getByText("All stats ›"));
    await waitFor(() => expect(document.querySelector(".st-rd")).toBeTruthy());
    expect(document.querySelector(".st-rd").textContent).toBe("GF");
    expect(document.querySelector(".st-col").getAttribute("aria-label")).toBe("Grand Final, 2–1");
  });
});

/* ---------------- Ask: questions kept with who asked ---------------- */
// Signed in, the Ask tab says the club sees the questions and who asked them;
// a quick answer worked out on the phone is still kept (/api/ask-log).
describe("Ask — the club sees the questions asked, and who asked them", () => {
  const parentMe = {
    mode: "account", email: "mum@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent",
    playerIds: ["p1"], playerNames: ["Sam Smith"], hats: [{ role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"] }],
    teams: [{ teamSlug: "a", teamName: "Test FC", hats: [{ role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"] }], mine: true }], canSwitch: false, memberships: []
  };
  it("says so on the Ask tab, and keeps a quick answer's question", async () => {
    fetch.mockImplementation((url) => {
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => parentMe });
      return Promise.resolve({ ok: true, json: async () => ({ ok: true }) });
    });
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({ fixtures: [{ id: "f7", status: "upcoming", round: 7, dateISO: isoLocal(new Date(Date.now() + 3 * 864e5)), time: "08:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {} }] })) });
    render(<App />);
    await expectChip("Parent of Sam");
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Ask"));
    expect((await screen.findByText(/The club can see the questions asked here/)).textContent)
      .toBe("It answers from our documents and schedule. It won't make up rules.The club can see the questions asked here and who asked them.");
    fireEvent.click(screen.getByText("When and where is our next game?"));
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => String(url) === "/api/ask-log")).toBe(true));
    const [, init] = fetch.mock.calls.find(([url]) => String(url) === "/api/ask-log");
    expect([init.method, JSON.parse(init.body)]).toEqual(["POST", { question: "When and where is our next game?" }]);
  });
});

describe("App — duty auto-assign and duties handed on after an Out reply", () => {
  const flagged = () => makeData({
    players: [{ id: "p1", name: "Sam Smith", number: 7 }, { id: "p2", name: "Ava Jones", number: 3 }],
    fixtures: [{ id: "f1", status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park",
      fruit: "p2", dutyMoved: { fruit: { from: "p1", to: "p2", at: 1 } }, availability: { p1: { status: "out", reason: "Sick" } } }]
  });

  it("a coach gets a Home banner and an Auto-assign card; the slot says who replied Out", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(flagged()) });
    render(<App />);
    await waitForLoaded();
    await enterCoachMode();
    expect(await screen.findByText(/Moved from Sam S\.'s family, who replied Out \(fruit duty/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(await screen.findByText("How each duty is filled")).toBeTruthy();
    expect(screen.getAllByText("Moved from Sam S.'s family, who replied Out").length).toBe(1);
  });

  it("a family sees the flag but no banner and no Auto-assign", async () => {
    storage.get.mockResolvedValue({ value: JSON.stringify(flagged()) });
    render(<App />);
    await waitForLoaded();
    expect(screen.queryByText(/who replied Out \(fruit duty/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    expect(await screen.findByText("Moved from Sam S.'s family, who replied Out")).toBeTruthy();
    expect(screen.queryByText("How each duty is filled")).toBeNull();
  });
});

describe("App — duties asked of volunteers, on the In / Out sheet", () => {
  const posted = [];
  const meFetch = (me) => {
    fetch.mockImplementation((url, init) => {
      if (init?.body) posted.push([String(url), JSON.parse(init.body)]);
      if (String(url).includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
      if (String(url).includes("/api/rsvp") || String(url).includes("/api/duty")) return Promise.resolve({ ok: true, json: async () => ({ ok: true }) });
      if (String(url).includes("/api/team-settings")) return Promise.resolve({ ok: true, json: async () => ({ ok: true, team: { dutyModes: init && JSON.parse(init.body).dutyModes } }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
  };
  const parent = () => {
    const hat = { role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"] };
    return { mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"],
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [] };
  };
  const data = (f = {}) => makeData({
    team: { name: "Test FC", division: "Div 1", ageGroup: "U8", headCoach: "Byron", dutyModes: { fruit: "volunteer", gk: "volunteer" } },
    players: [{ id: "p1", name: "Sam Smith", number: 7 }, { id: "p2", name: "Ava Jones", number: 3 }],
    fixtures: [{ id: "f1", round: 7, status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...f }]
  });
  const openSheet = async (d, pill = "Reply") => {
    meFetch(parent());
    storage.get.mockResolvedValue({ value: JSON.stringify(d) });
    render(<App />);
    await waitForLoaded();
    await waitFor(() => expect(screen.getAllByRole("button", { name: pill }).length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: pill }));
    await screen.findByText("Reply for Sam", { selector: ".rs-title" });
    return within(document.querySelector(".sheet"));
  };
  beforeEach(() => { posted.length = 0; });

  it("offers each open duty; volunteering claims it and says In too", async () => {
    const sh = await openSheet(data());
    expect(sh.getByText("Volunteers needed")).toBeTruthy();
    fireEvent.click(sh.getByRole("button", { name: "We'll do it" }));
    await waitFor(() => expect(posted.find(([u]) => u.includes("/api/duty"))?.[1]).toEqual({ fixtureId: "f1", duty: "fruit", playerId: "p1" }));
    await waitFor(() => expect(posted.find(([u]) => u.includes("/api/rsvp"))?.[1]).toMatchObject({ id: "f1", playerId: "p1", status: "in" }));
    expect(await sh.findByText("Sam's family is on fruit. Thanks!")).toBeTruthy();
    expect(sh.getByRole("button", { name: "Hand back" })).toBeTruthy();
    expect(sh.getByRole("button", { name: "Sam will" })).toBeTruthy(); // in goal still open
  });

  it("once another family has volunteered, it shows who and offers nothing", async () => {
    const sh = await openSheet(data({ fruit: "p2", gk: "p2" }));
    expect(sh.getByText("Ava J.'s family has volunteered.")).toBeTruthy();
    expect(sh.getByText("Ava J. has volunteered.")).toBeTruthy();
    expect(sh.queryByRole("button", { name: "We'll do it" })).toBeNull();
  });

  it("after an Out reply the offer waits for an In", async () => {
    const sh = await openSheet(data({ availability: { p1: { status: "out", reason: "Away" } } }), "Out");
    expect(sh.getAllByText("Nobody yet. Reply In to volunteer.").length).toBe(2);
    expect(sh.queryByRole("button", { name: "We'll do it" })).toBeNull();
  });

  it("an auto-assigned duty isn't on the sheet", async () => {
    const d = data();
    d.team.dutyModes = {};
    await openSheet(d);
    expect(screen.queryByText("Volunteers needed")).toBeNull();
  });

  it("a coach switches a duty between Auto-assign and Volunteers", async () => {
    meFetch(null);
    const d = data();
    d.team.dutyModes = {};
    storage.get.mockResolvedValue({ value: JSON.stringify(d) });
    render(<App />);
    await waitForLoaded();
    await enterCoachMode();
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    const group = await screen.findByRole("radiogroup", { name: "Fruit duty: how it's filled" });
    expect(within(group).getByRole("radio", { name: "Auto-assign" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: "Auto-assign Fruit duty" })).toBeTruthy();
    fireEvent.click(within(group).getByRole("radio", { name: "Volunteers" }));
    await waitFor(() => expect(posted.find(([u]) => u.includes("/api/team-settings"))?.[1]).toEqual({ dutyModes: { fruit: "volunteer" } }));
    await waitFor(() => expect(within(group).getByRole("radio", { name: "Volunteers" }).getAttribute("aria-checked")).toBe("true"));
    expect(screen.queryByRole("button", { name: "Auto-assign Fruit duty" })).toBeNull();
    expect(screen.getAllByText("Waiting for a volunteer · tap to assign").length).toBe(1);
  });

  // A keeper each half or third (team.dutyModes.keeper).
  it("a coach switches to a keeper each half, and each game then has a turn in goal per half", async () => {
    meFetch(null);
    const d = makeData({
      team: { name: "Test FC", division: "Div 1", ageGroup: "U8", headCoach: "Byron", dutyModes: {} },
      players: [{ id: "p1", name: "Sam Smith", number: 7 }, { id: "p2", name: "Ava Jones", number: 3 }],
      fixtures: [{ id: "f1", round: 7, status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", gk: "p1", gk2: "p2", availability: {} }]
    });
    storage.get.mockResolvedValue({ value: JSON.stringify(d) });
    render(<App />);
    await waitForLoaded();
    await enterCoachMode();
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    const group = await screen.findByRole("radiogroup", { name: "How long a keeper plays" });
    expect(within(group).getByRole("radio", { name: "The whole game" }).getAttribute("aria-checked")).toBe("true");
    // One keeper a game: one In goal slot, and a second half's keeper left on the game is not shown.
    expect(screen.queryByText("In goal · 2nd half")).toBeNull();
    fireEvent.click(within(group).getByRole("radio", { name: "Each half" }));
    await waitFor(() => expect(posted.find(([u]) => u.includes("/api/team-settings"))?.[1]).toEqual({ dutyModes: { keeper: "period" } }));
    expect(await screen.findByText("In goal · 1st half")).toBeTruthy();
    const second = screen.getByText("In goal · 2nd half").closest(".du-slot");
    expect(within(second).getByText("Ava J.")).toBeTruthy();
    // Changing the second half's keeper writes that half's slot.
    fireEvent.click(second);
    fireEvent.click(await screen.findByRole("button", { name: /Sam Smith/ }));
    await waitFor(() => expect(posted.find(([u]) => u.includes("/api/duty"))?.[1]).toEqual({ fixtureId: "f1", duty: "gk2", playerId: "p1" }));
  });
});

describe("App — duties shared to the WhatsApp group", () => {
  it("a coach shares one game's duties, with a link back to the app; families get no share button", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const d = makeData({
      team: { name: "Test FC", division: "Div 1", ageGroup: "U8", headCoach: "Byron", dutyModes: { gk: "volunteer" } },
      players: [{ id: "p1", name: "Sam Smith", number: 7 }],
      fixtures: [{ id: "f1", round: 7, status: "upcoming", dateISO: daysFromNow(7), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", fruit: "p1", availability: {} }]
    });
    storage.get.mockResolvedValue({ value: JSON.stringify(d) });
    render(<App />);
    await waitForLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    await screen.findByText(/Two jobs each week/);
    expect(screen.queryByText("Share to WhatsApp")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await enterCoachMode();
    fireEvent.click(screen.getByRole("button", { name: "Duties" }));
    fireEvent.click(await screen.findByRole("button", { name: /duties to WhatsApp$/ }));
    const text = decodeURIComponent(open.mock.calls[0][0].replace("https://wa.me/?text=", ""));
    expect(text).toContain("vs Wests");
    expect(text).toContain("🍊 Fruit: Sam S.'s family");
    expect(text).toContain("🧤 In goal: volunteer needed, put your hand up in the app");
    expect(text).toContain(`👉 Please log in to Football MGR to reply In or Out, volunteer and see all the details:\n${window.location.origin + window.location.pathname}`);
    expect(await screen.findByText("Message copied — paste it in the group")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Share the roster to WhatsApp" }));
    expect(decodeURIComponent(open.mock.calls[1][0])).toContain("Test FC duties");
  });
});

describe("App — the weekly availability reminder", () => {
  it("a coach shares or copies it from Home; families don't see it", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    try { window.localStorage.clear(); } catch {}
    // A game later today is in the week whatever day the test runs on... unless
    // today is Sunday, when the week starts tomorrow: so one tomorrow as well.
    const d = makeData({ fixtures: [
      { id: "f1", round: 7, status: "upcoming", dateISO: daysFromNow(0), time: "23:59", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {} },
      { id: "f2", round: 8, status: "upcoming", dateISO: daysFromNow(1), time: "09:00", opponent: "Easts", homeAway: "A", venue: "Oval", availability: {} }
    ] });
    storage.get.mockResolvedValue({ value: JSON.stringify(d) });
    render(<App />);
    await waitForLoaded();
    expect(screen.queryByText(/This week's reminder/)).toBeNull();
    await enterCoachMode();
    expect(await screen.findByText(/This week's reminder/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Share to WhatsApp" }));
    const text = decodeURIComponent(open.mock.calls[0][0].replace("https://wa.me/?text=", ""));
    expect(text).toContain("Please update your availability for this week's training and games");
    expect(text).toMatch(/vs (Wests|Easts)/);
    expect(text).toContain("👉 Please log in to Football MGR to reply In or Out and see all the details:");
    expect(await screen.findByText(/Shared from this device this week\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy message" }));
    expect(await screen.findByText("Message copied")).toBeTruthy();
  });
});

describe("App — the replies a family still owes lead Home", () => {
  const parent = () => {
    const hat = { role: "parent", playerIds: ["p1", "p2"], playerNames: ["Sam Smith", "Alex Smith"] };
    return { mode: "account", email: "x@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent", playerIds: ["p1", "p2"], playerNames: ["Sam Smith", "Alex Smith"],
      hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [] };
  };
  const load = async (fixtures) => {
    fetch.mockImplementation((url) => (String(url).includes("/api/me") ? Promise.resolve({ ok: true, json: async () => parent() }) : Promise.resolve({ ok: true, json: async () => ({ ok: true }) })));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData({
      players: [{ id: "p1", name: "Sam Smith", number: 7 }, { id: "p2", name: "Alex Smith", number: 9 }, { id: "p3", name: "Milo Park", number: 4 }],
      fixtures
    })) });
    render(<App />);
    await waitForLoaded();
  };
  const game = (over) => ({ id: "f1", round: 7, status: "upcoming", dateISO: daysFromNow(3), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });

  it("lists each child's unanswered events this week, and Reply opens the In / Out sheet", async () => {
    await load([game({ availability: { p2: { status: "in", by: "Coach", at: 1 } } }), game({ id: "f2", round: 9, dateISO: daysFromNow(20), opponent: "Far FC" })]);
    const card = await screen.findByRole("region", { name: "Replies needed" });
    expect(within(card).getByText("1 reply needed this week")).toBeTruthy(); // Alex was answered by the coach; the far game isn't this week
    expect(within(card).getByText(/^Sam · .*vs Wests$/)).toBeTruthy();
    expect(within(card).queryByText(/Alex/)).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: /^Reply for Sam/ }));
    expect(await screen.findByText("Reply for Sam", { selector: ".rs-title" })).toBeTruthy();
    fireEvent.click(within(document.querySelector(".sheet")).getByRole("button", { name: "In" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Replies needed" })).toBeNull());
  });

  it("isn't there when nothing is owed", async () => {
    await load([game({ availability: { p1: { status: "out", reason: "Away" }, p2: { status: "in" } } })]);
    expect(screen.queryByRole("region", { name: "Replies needed" })).toBeNull();
  });
});
