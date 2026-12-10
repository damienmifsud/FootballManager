// @vitest-environment jsdom
import { pageFor } from "./helpers/wizardPages";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import TeamWizard from "@/components/TeamWizard";
import { SEASON_YEAR } from "@/lib/teamSetup";

// The browser's fitting of a logo picture (lib/logoFit.js) needs a real canvas: a stand-in here.
const { fitLogo, fileToDataUrl } = vi.hoisted(() => ({ fitLogo: vi.fn(), fileToDataUrl: vi.fn() }));
vi.mock("@/lib/logoFit", () => ({ fitLogo, fileToDataUrl }));

// The team setup on /admin: a guided run of steps, one showing at a time
// (Team, Coaches, Fixtures, Players and families, Training, Extras, Check and
// create for a new team; Team, Coaches, Fixtures, Extras for an edit). These
// pin the requests and payloads it sends, reached the way a person reaches
// them: through the step nav, Next and Back, and the folds inside a step.
// Most tests are the site's owner (scope "super"), who sees everything; what
// a club admin (the default scope) is not shown is pinned alongside.
const EMOJI = /\p{Extended_Pictographic}/u;
// The year the saved team's season is in. A new team's is SEASON_YEAR's.
const YEAR = new Date().getFullYear() + 1;

const U8 = {
  slug: "u8-white", name: "Olympic FC U8 White", ageGroup: "U8", password: "red-kanga-42", calendarKey: "abc123",
  coachEmails: ["coach@a.com"], source: "stored", season: { startISO: `${YEAR}-01-01`, endISO: `${YEAR}-12-31` },
  division: "K1 Central", whatsapp: "", squadi: { competitionId: "1439", divisionId: "10661", teamId: "110013" },
  // Two more competitions: one with its Squadi ids, one whose draw is not published yet.
  competitions: [
    { id: "c1a2b3c4d", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } },
    { id: "c5e6f7a8b", name: "Premier Invitational" }
  ],
  features: { fruitDuty: true, jerseyDuty: true, gkDuty: false, focus: true },
  // An old coach PIN may still be on a saved team: the form neither shows nor sends it.
  parentsSee: { planBefore: true }, hasLogo: true, coachPin: "2468",
  staff: [{ role: "Head coach", name: "Dee", mobile: "0400000000", email: "dee@a.com" }, { role: "Physio", name: "Pat", mobile: "", email: "" }]
};
// The picture an edited team's own logo is, as the server keeps it.
const TEAM_LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const ENV = { slug: "env-team", name: "Env Team", ageGroup: "U9", password: "env-code-1", calendarKey: "", coachEmails: [], source: "env" };

let teams;
let calls; // { method, body } for every non-GET request
let reply; // optional override: (method, body) => response
beforeEach(() => {
  teams = [U8, ENV];
  calls = [];
  reply = null;
  global.fetch = vi.fn(async (url, opts = {}) => {
    if (!String(url).includes("/api/teams")) throw new Error("unexpected fetch " + url);
    const method = opts.method || "GET";
    if (method === "GET") {
      // ?logo=<slug>: one team's own logo, which the list leaves out.
      const asked = /[?&]logo=([^&]+)/.exec(String(url));
      if (asked) return { ok: true, json: async () => ({ logo: teams.find((t) => t.slug === decodeURIComponent(asked[1]))?.hasLogo ? TEAM_LOGO : "" }) };
      return { ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) };
    }
    const body = JSON.parse(opts.body);
    calls.push({ method, body });
    if (reply) { const r = reply(method, body); if (r) return r; }
    if (method === "POST") {
      // The code is the server's to make up: the setup sends none.
      const team = { slug: "new-team", name: body.name, password: "made-up-11", source: "stored", coachEmails: [] };
      teams = [...teams, team];
      return { ok: true, json: async () => ({ ok: true, team, playersImported: (body.players || []).length, trainingSeeded: (body.training || []).length }) };
    }
    if (method === "DELETE") teams = teams.filter((t) => t.slug !== body.slug);
    return { ok: true, json: async () => ({ ok: true }) };
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.cookie = "team_slug=; path=/; max-age=0";
});

// The site's owner unless a test says otherwise.
const renderWizard = (props = {}) => render(<TeamWizard scope="super" {...props} />);
const open = async (props) => {
  const utils = renderWizard(props);
  await screen.findByText("Olympic FC U8 White");
  return utils;
};
const row = (name) => screen.getByText(name).closest(".adm-team");
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
// A new team's form opens on its Club page; most tests here are about the
// team, so they start on the Team page. addTeamAtClub leaves it where it opens.
const addTeamAtClub = () => fireEvent.click(screen.getByRole("button", { name: /^(Add a team|Set up the first team)$/ }));
const addTeam = () => { addTeamAtClub(); const team = screen.queryByRole("button", { name: "2. Team" }); if (team) fireEvent.click(team); };
const editTeam = (name) => fireEvent.click(screen.getByRole("button", { name: `Edit ${name}` }));
// Every step, shown or not, as "<n> <title>"; and the titles of those showing.
const stepTitles = () => [...document.querySelectorAll(".adm-step")].map((s) => `${s.querySelector(".adm-step-n")?.textContent || "-"} ${s.querySelector(".adm-step-t").textContent}`);
const shownSteps = () => [...document.querySelectorAll(".adm-step")].filter((s) => !s.hidden).map((s) => s.querySelector(".adm-step-t").textContent);
// The step nav's button for a step ("3. Fixtures"), and moving to it.
const navButton = (title) => screen.getByRole("button", { name: new RegExp(`^\\d+\\. ${pageFor(title)}$`) });
const goTo = (title) => fireEvent.click(navButton(title));
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));
// The step showing with this title (a hidden one is not found).
const step = (title) => within(screen.getByRole("heading", { level: 4, name: title }).closest(".adm-step"));
const sub = (title) => within(screen.getByRole("heading", { level: 5, name: title }).closest(".adm-sub"));
const sw = (title, label) => step(title).getByRole("switch", { name: label });
// Opens a fold inside a step, which must be shut (and showing) to be opened.
const unfold = (name) => fireEvent.click(screen.getByRole("button", { name, expanded: false }));
const createTeam = () => { goTo("Check and create"); fireEvent.click(screen.getByRole("button", { name: "Create team" })); };
const saveChanges = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const sent = async () => { await waitFor(() => expect(calls).toHaveLength(1)); return calls[0].body; };
const panelOf = async (name) => (await screen.findByText(`${name} is set up`)).closest(".adm-done");

describe("TeamWizard — the team list", () => {
  it("one hairline row per team: name, age group, season, coaches and, for the site's owner, where it came from", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 2, name: "Teams" })).toBeTruthy();
    const u8 = within(row("Olympic FC U8 White"));
    expect(u8.getByText("U8")).toBeTruthy();
    expect(u8.getByText(String(YEAR))).toBeTruthy();
    expect(u8.getByText("Created here").className).toContain("ok");
    expect(u8.getByText("u8-white")).toBeTruthy();
    // Staff with an email, by name, then the coach logins not on the staff list. Pat has no email.
    expect(u8.getByText("Coaches: Dee, coach@a.com")).toBeTruthy();
    expect(u8.queryByText("No fixtures yet")).toBeNull();
    const env = within(row("Env Team"));
    expect(env.getByText("Set in the environment")).toBeTruthy();
    expect(env.getByText("No coach logins yet")).toBeTruthy();
    // Nothing set up for the main league or another competition.
    expect(env.getByText("No fixtures yet").className).toContain("warn");
    // Only wizard-made teams can be removed, and only keyed teams offer the feed.
    expect(env.queryByRole("button", { name: "Remove Env Team" })).toBeNull();
    expect(env.queryByRole("button", { name: "Copy the calendar link for Env Team" })).toBeNull();
    expect(u8.getByRole("button", { name: "Remove Olympic FC U8 White" })).toBeTruthy();
  });

  it("a coach login that is also on the staff list is named once; a team with only another competition's draw has fixtures, one with only its name does not", async () => {
    teams = [{ ...U8, coachEmails: ["DEE@a.com", "coach@a.com"] }, { ...ENV, competitions: [{ id: "ccup", name: "Valley Cup", squadi: { competitionId: "c1", divisionId: "d1", teamId: 5 } }] },
      { ...ENV, slug: "env-2", name: "Planned Only", competitions: [{ id: "cwin", name: "Winter Cup" }] }];
    await open();
    expect(within(row("Olympic FC U8 White")).getByText("Coaches: Dee, coach@a.com")).toBeTruthy();
    expect(within(row("Env Team")).queryByText("No fixtures yet")).toBeNull();
    expect(within(row("Planned Only")).getByText("No fixtures yet").className).toContain("warn");
  });

  it("a club admin (the default) sees each team without the site owner's parts: no source, ID, code, calendar link or Remove", async () => {
    render(<TeamWizard />);
    await screen.findByText("Olympic FC U8 White");
    const u8 = within(row("Olympic FC U8 White"));
    expect(u8.getByText("U8")).toBeTruthy();
    expect(u8.getByText(String(YEAR))).toBeTruthy();
    expect(u8.getByText("Coaches: Dee, coach@a.com")).toBeTruthy();
    expect(within(row("Env Team")).getByText("No fixtures yet")).toBeTruthy();
    for (const text of ["Created here", "Set in the environment", "u8-white", "env-team", "••••••", "red-kanga-42"]) expect(screen.queryByText(text)).toBeNull();
    expect(document.body.textContent).not.toMatch(/Code/);
    expect(screen.queryByText(/^Slug/)).toBeNull();
    expect(screen.queryByRole("button", { name: /team code/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /calendar link/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(u8.getByRole("button", { name: "Open Olympic FC U8 White" })).toBeTruthy();
    expect(u8.getByRole("button", { name: "Edit Olympic FC U8 White" })).toBeTruthy();
  });

  it("the team code is shown to nobody, the site's owner included; Copy puts the calendar link on the clipboard", async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await open();
    const u8 = within(row("Olympic FC U8 White"));
    expect(u8.getByText("u8-white")).toBeTruthy();
    expect(document.body.textContent).not.toContain("red-kanga-42");
    expect(document.body.textContent).not.toContain("env-code-1");
    expect(document.body.textContent).not.toContain("••••••");
    expect(document.body.textContent).not.toMatch(/Code/);
    expect(screen.queryByRole("button", { name: /team code/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Show|Hide)/ })).toBeNull();
    fireEvent.click(u8.getByRole("button", { name: "Copy the calendar link for Olympic FC U8 White" }));
    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/api/calendar?key=abc123`);
    expect(u8.getByRole("button", { name: "Copy the calendar link for Olympic FC U8 White" }).textContent).toBe("Calendar link copied");
  });

  it("Open selects the team (team_slug cookie) before heading to the dashboard, in the strongest role held there", async () => {
    // A role last worn on some other team must not follow them in.
    document.cookie = "act_as=parent; path=/";
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Open Olympic FC U8 White" }));
    expect(document.cookie).toContain("team_slug=u8-white");
    expect(document.cookie).not.toContain("act_as=");
  });

  it("an empty club says what to have to hand and offers to set up the first team", async () => {
    teams = [];
    renderWizard();
    expect(await screen.findByText("No teams yet.")).toBeTruthy();
    const empty = screen.getByText("No teams yet.").closest(".adm-empty");
    expect(within(empty).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "the team's name and age group",
      "the coaches' names and emails",
      "the link to the team's fixtures on Squadi, Dribl or Majestri, if the draw is out",
      "the player list exported from Majestri, if you have it"
    ]);
    expect(empty.textContent).toContain("Only the name is needed to start. Everything else can be added later.");
    expect(screen.queryByRole("button", { name: "Add a team" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set up the first team" }));
    expect(screen.getByRole("heading", { level: 3, name: "New team" })).toBeTruthy();
    expect(screen.queryByText("No teams yet.")).toBeNull();
  });

  it("no emoji or glyph icons anywhere, list or form", async () => {
    await open();
    addTeam();
    fill("Team name", "Glyph check");
    goTo("Coaches");
    fireEvent.click(screen.getByRole("button", { name: "Add someone else" }));
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    goTo("Training");
    fireEvent.click(screen.getByRole("button", { name: "Add training day" }));
    goTo("Check and create");
    expect(document.body.textContent).not.toMatch(EMOJI);
    expect(document.body.textContent).not.toMatch(/[▸↗←→＋↻✕✓]/);
    expect(document.body.innerHTML).not.toMatch(/gradient/);
  });
});

describe("TeamWizard — creating a team", () => {
  it("asks top down in five pages (club, team, fixtures, players, check), one showing at a time, numbered in the nav and on each page", async () => {
    await open();
    addTeamAtClub();
    expect(screen.getByRole("heading", { level: 3, name: "New team" })).toBeTruthy();
    const titles = ["Club", "Team", "Fixtures", "Players", "Check and create"];
    // Each page's first step carries its number; the rest of a page's steps follow it unnumbered.
    expect(stepTitles()).toEqual(["1 Club", "2 Team", "- Coaches", "3 Fixtures", "4 Players and families", "- Training", "- Extras", "5 Check and create"]);
    const nav = within(screen.getByRole("navigation", { name: "Steps of the team's setup" }));
    expect(nav.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(titles.map((t, i) => `${i + 1}. ${t}`));
    expect(shownSteps()).toEqual(["Club"]);
    expect(navButton("Club").getAttribute("aria-current")).toBe("step");
    expect(navButton("Team").getAttribute("aria-current")).toBeNull();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    goTo("Team");
    expect(shownSteps()).toEqual(["Team", "Coaches", "Extras"]);
    goTo("Players and families");
    expect(shownSteps()).toEqual(["Players and families", "Training"]);
    // The steps a team can go without say so.
    const optional = [...document.querySelectorAll(".adm-step")].filter((s) => s.querySelector(".adm-pill")?.textContent === "Optional");
    expect(optional.map((s) => s.querySelector(".adm-step-t").textContent)).toEqual(["Club", "Fixtures", "Players and families", "Training", "Extras"]);
    goTo("Team");
    expect(step("Team").getByText("Only the name is needed to start. Everything else can be added now or later.")).toBeTruthy();
  });

  it("Next waits for a name, then walks the steps in order, taking the focus to each; Back and the nav move too", async () => {
    await open();
    addTeam();
    const nextButton = () => screen.getByRole("button", { name: "Next" });
    expect(nextButton().disabled).toBe(true);
    expect(screen.getByText("Give the team a name to go on.")).toBeTruthy();
    // The Team page is the second: Back goes to the club. (The first page's footer is Cancel and Next.)
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    fill("Team name", "Riverside U9");
    expect(nextButton().disabled).toBe(false);
    expect(screen.queryByText("Give the team a name to go on.")).toBeNull();
    ["Fixtures", "Players and families", "Check and create"].forEach((title, i) => {
      next();
      expect(shownSteps()).toContain(title);
      expect(screen.getByText(`Step ${i + 3} of 5`)).toBeTruthy();
      expect(navButton(title).getAttribute("aria-current")).toBe("step");
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 4, name: title }));
    });
    // The last step creates the team instead of going on.
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.getByRole("button", { name: "Create team" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(shownSteps()).toContain("Training");
    goTo("Team");
    expect(shownSteps()).toContain("Team");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 4, name: "Team" }));
    expect(screen.getByLabelText("Team name").value).toBe("Riverside U9");
    expect(calls).toEqual([]);
  });

  it("typing never remounts a field, and what is typed stays while other steps show", async () => {
    await open();
    addTeam();
    const name = screen.getByLabelText("Team name");
    expect(name.getAttribute("placeholder")).toBe("e.g. Olympic FC U9 Wallabies Blue");
    fireEvent.change(name, { target: { value: "O" } });
    fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Ol" } });
    expect(screen.getByLabelText("Team name")).toBe(name);
    expect(name.value).toBe("Ol");
    goTo("Coaches");
    fill("Head coach name", "Dee");
    goTo("Team");
    expect(screen.getByLabelText("Team name")).toBe(name);
    expect(name.value).toBe("Ol");
    goTo("Coaches");
    expect(screen.getByLabelText("Head coach name").value).toBe("Dee");
  });

  it("the age group says how the team plays to begin with", async () => {
    await open();
    addTeam();
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getAllByRole("button").map((b) => b.textContent)).toEqual(["U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16"]);
    const tail = " The coach can change how the team plays in Team settings.";
    expect(step("Team").getByText("U8: 7 a side with a keeper, 2 halves of 20 minutes, to begin with." + tail)).toBeTruthy();
    fireEvent.click(ages.getByRole("button", { name: "U10" }));
    expect(step("Team").getByText("U10: 9 a side with a keeper, 2 halves of 25 minutes, to begin with." + tail)).toBeTruthy();
    // U6 and U7 play in-house, with no draw to find: not offered.
    expect(ages.queryByRole("button", { name: "U6" })).toBeNull();
    expect(ages.queryByRole("button", { name: "U7" })).toBeNull();
    // The older age groups: 9 a side at U12, 11 a side from U13, longer halves from U15.
    for (const [age, words] of [
      ["U12", "9 a side with a keeper, 2 halves of 30 minutes"], ["U13", "11 a side with a keeper, 2 halves of 30 minutes"],
      ["U14", "11 a side with a keeper, 2 halves of 30 minutes"], ["U15", "11 a side with a keeper, 2 halves of 40 minutes"],
      ["U16", "11 a side with a keeper, 2 halves of 40 minutes"]
    ]) {
      fireEvent.click(ages.getByRole("button", { name: age }));
      expect(step("Team").getByText(`${age}: ${words}, to begin with.` + tail)).toBeTruthy();
    }
  });

  it("the site's owner is shown no team code and sends none; the team's ID is previewed", async () => {
    await open();
    addTeam();
    goTo("Check and create");
    // No name, no team: Create says so, and how to get there.
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe("Give the team a name.");
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Team" }));
    expect(shownSteps()).toContain("Team");
    fill("Team name", "Over 35s");
    expect(screen.getByText("over-35s").closest(".adm-note").textContent).toBe("Its permanent ID: over-35s, or the same with a number on the end if a team with another name has it.");
    goTo("Extras");
    // Site admin keeps Suggest and the word on the calendar key; the code is not among them.
    expect(sub("Site admin").getByText("Only the super admin sees this part.")).toBeTruthy();
    expect(sub("Site admin").getByRole("switch", { name: "Suggest (AI lineup)" })).toBeTruthy();
    expect(sub("Site admin").getByText("The calendar key is made automatically.")).toBeTruthy();
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByRole("button", { name: "New code" })).toBeNull();
    expect(document.querySelector(".adm-wizard").textContent).not.toMatch(/team code/i);
    createTeam();
    // The server makes the code up.
    const body = await sent();
    expect(body.name).toBe("Over 35s");
    expect("password" in body).toBe(false);
  });

  it("posts everything the steps hold: chips, switches, season, coaches, fixtures, players, training and extras", async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onTeamsChanged = vi.fn();
    await open({ onTeamsChanged });
    addTeam();
    // 1. Team: its name, age group and division. The season is not asked.
    fill("Team name", "Olympic FC Over 35s");
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getByRole("button", { name: "U8" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(ages.getByRole("button", { name: "U12" }));
    expect(ages.getByRole("button", { name: "U12" }).getAttribute("aria-pressed")).toBe("true");
    expect(ages.getByRole("button", { name: "U8" }).getAttribute("aria-pressed")).toBe("false");
    fill("Division", "Masters North");
    expect(step("Team").getByText(`Season: ${SEASON_YEAR} (1 January to 31 December).`)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Season" })).toBeNull();
    // Coaches, on the Team page too: a standard slot, plus a custom title; an empty-named row is dropped.
    fill("Head coach name", "Damien");
    fill("Head coach email", "damien@x.com");
    fireEvent.click(step("Coaches").getByRole("button", { name: "Add someone else" }));
    fill("Title for staff member 4", "Keeper coach");
    fill("Keeper coach name", "Kim");
    fill("Keeper coach mobile", "0400 111 222");
    unfold("Coach logins not on the staff list");
    fill("Extra coach emails", "a@x.com, b@x.com");
    // Extras, the last of the Team page: the home screen and switches (defaults shown, then flipped).
    fill("WhatsApp group link", "https://chat.whatsapp.com/x");
    expect(sw("Extras", "Fruit duty").getAttribute("aria-checked")).toBe("true");
    expect(sw("Extras", "Jersey duty").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw("Extras", "Fruit duty"));
    fireEvent.click(sw("Extras", "Jersey duty"));
    expect(sw("Extras", "Fruit duty").getAttribute("aria-checked")).toBe("false");
    const planBefore = sub("What parents see").getByRole("switch", { name: "Lineup and sub plan before kick-off" });
    expect(planBefore.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(planBefore);
    expect(planBefore.getAttribute("aria-checked")).toBe("true");
    // 3. Fixtures: the main league's draw, entered by hand.
    next();
    unfold("Enter by hand: the main league's draw");
    fill("Squadi competition ID", "1500");
    // 4. Players and families.
    next();
    fill("Player import", "Spencer, 6, MID, Damien, 0400 000 000, 12/03/2018\nLevi, 9, FWD, Sam, 0400 000 001, 02/05/2018");
    expect(step("Players and families").getByText("2 players ready:")).toBeTruthy();
    // Training, on the Players page too: one day, moved to Thursday at the park.
    fireEvent.click(step("Training").getByRole("button", { name: "Add training day" }));
    fill("Training day 1", "4");
    fill("Training 1 starts", "18:30");
    fill("Training 1 finishes", "19:30");
    fill("Training 1 location", "Perry Park");
    // 7. Check and create.
    next();
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    const panel = await panelOf("Olympic FC Over 35s");
    expect(calls).toHaveLength(1);
    const { method, body } = calls[0];
    expect(method).toBe("POST");
    expect(body).toMatchObject({
      name: "Olympic FC Over 35s", ageGroup: "U12", coachEmails: "a@x.com, b@x.com",
      division: "Masters North", whatsapp: "https://chat.whatsapp.com/x", strip: "Red", seasonName: "",
      squadi: { competitionId: "1500", divisionId: "", teamId: "" },
      season: { startISO: `${SEASON_YEAR}-01-01`, endISO: `${SEASON_YEAR}-12-31` },
      training: [{ weekday: 4, time: "18:30", endTime: "19:30", location: "Perry Park" }],
      staff: [
        { role: "Head coach", name: "Damien", mobile: "", email: "damien@x.com" },
        { role: "Keeper coach", name: "Kim", mobile: "0400 111 222", email: "" }
      ]
    });
    expect(body.features).toEqual({ fruitDuty: false, jerseyDuty: true, gkDuty: true, focus: true, suggest: false, sessionPlans: false, unityTrophy: false });
    expect(body.parentsSee).toEqual({ planBeforeKickoff: true, liveScore: true, liveLineup: true, ownChildMinutes: false, everyoneMinutes: false, unityTrophy: false });
    expect(body.suggestCoaches).toEqual([]);
    expect(body.players.map((p) => p.name)).toEqual(["Spencer", "Levi"]);
    expect("slug" in body).toBe(false);
    expect("password" in body).toBe(false); // the server makes the code up
    expect("logo" in body).toBe(false); // only sent when a file was chosen
    expect("coachPin" in body).toBe(false);
    expect("competitions" in body).toBe(false);
    // The panel: who can sign in, what was added, and the form is closed.
    expect(panel.getAttribute("role")).toBe("status");
    expect(document.activeElement).toBe(panel);
    const says = within(panel);
    expect(says.getByText("3 coaches can sign in now: Damien, a@x.com and b@x.com.")).toBeTruthy();
    expect(says.getByText("2 players added, but none with a parent's email yet, so families can't sign in. The coach can add the emails on the Squad tab.")).toBeTruthy();
    expect(says.getByText("1 weekly training session on the calendar.")).toBeTruthy();
    // A competition ID alone isn't a draw: nothing comes in until all three are there.
    expect(says.getByText("The main league isn't connected to its draw yet, so no games come in from it. Add or read the link again with Edit once the draw is published.")).toBeTruthy();
    expect(says.getByText(`Everyone signs in at ${window.location.origin} with their email.`)).toBeTruthy();
    // The code the server made up is not shown, to the site's owner either.
    expect(panel.textContent).not.toMatch(/Team code/);
    expect(document.body.textContent).not.toContain("made-up-11");
    expect(says.queryByRole("button", { name: "Copy" })).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
    expect(says.getByRole("button", { name: "Open Olympic FC Over 35s" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 3, name: "New team" })).toBeNull();
    expect(onTeamsChanged).toHaveBeenCalledTimes(1);
    fireEvent.click(says.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Olympic FC Over 35s is set up")).toBeNull();
  });

  it("Add another team, from the panel, starts a fresh form", async () => {
    await open();
    addTeam();
    fill("Team name", "First of two");
    createTeam();
    const panel = await panelOf("First of two");
    fireEvent.click(within(panel).getByRole("button", { name: "Add another team" }));
    expect(screen.queryByText("First of two is set up")).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "New team" })).toBeTruthy();
    expect(shownSteps()).toEqual(["Club"]);
    expect(screen.getByLabelText("Team name").value).toBe("");
  });

  it("a club admin's new team: no code, ID or Suggest in the form or the request, and the panel keeps the server's code to itself", async () => {
    reply = (method, body) => (method === "POST"
      ? { ok: true, json: async () => ({ ok: true, team: { slug: "riverside-u9", name: body.name, password: "swift-goal-17", source: "stored" } }) }
      : null);
    await open({ scope: "club" });
    addTeam();
    fill("Team name", "Riverside U9");
    expect(screen.queryByText(/permanent ID/)).toBeNull();
    goTo("Extras");
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByRole("button", { name: "New code" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 5, name: "Site admin" })).toBeNull();
    // The team's own switches, Suggest not among them.
    expect(sub("Duties and features").getAllByRole("switch").map((s) => s.getAttribute("aria-label"))).toEqual(["Fruit duty", "Jersey duty", "Goalkeeper duty", "Focus of the week", "Session plans", "Unity Cup"]);
    expect(screen.queryByRole("switch", { name: "Suggest (AI lineup)" })).toBeNull();
    goTo("Check and create");
    expect(screen.getByRole("button", { name: "Create team" }).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    const panel = await panelOf("Riverside U9");
    const body = calls[0].body;
    expect(body.name).toBe("Riverside U9");
    for (const key of ["password", "suggestCoaches", "coachPin"]) expect(key in body, key).toBe(false);
    const says = within(panel);
    expect(says.getByText("No coach has an email yet, so nobody can sign in to run the team. Add one with Edit.")).toBeTruthy();
    expect(says.getByText("No players yet. The coach can import the list on the Squad tab, and families then sign in with the email on their child's record.")).toBeTruthy();
    expect(says.getByText("No fixtures yet. Add the draw's link with Edit once it is published.")).toBeTruthy();
    expect(panel.textContent).not.toMatch(/training session/);
    expect(panel.textContent).not.toMatch(/Team code/);
    expect(panel.textContent).not.toContain("swift-goal-17");
    // Open goes straight to the new team.
    fireEvent.click(says.getByRole("button", { name: "Open Riverside U9" }));
    expect(document.cookie).toContain("team_slug=riverside-u9");
  });

  it("a team set up before comes back with its data, and the panel says what entered here was not used", async () => {
    reply = (method, body) => (method === "POST"
      ? { ok: true, json: async () => ({ ok: true, restored: true, team: { slug: "riverside-u9", name: body.name, password: "old-code-12", source: "stored" } }) }
      : null);
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Players and families");
    fill("Player import", "Spencer, 6, MID, Damien, 0400 000 000, 12/03/2018");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panel.textContent).toContain("This team was set up before and its data was kept, so its staff, players, games and settings from then are back.");
    // The Team step's answers are put on it; the rest is the team's own from before.
    expect(panel.textContent).toContain("It has the name and age group, and the season, given here, but the staff, players, training and extras entered here weren't used: change them in the team itself, or with Edit.");
    expect(panel.textContent).not.toMatch(/player added|players added|No players yet/);
    expect(panel.textContent).not.toContain("old-code-12");
    expect(panel.textContent).not.toMatch(/Team code/);
  });

  it("a restored team's panel does not say the coaches entered here can sign in, as their rows were not used", async () => {
    // The server brings the kept document back as it was: the staff rows sent
    // with the setup are not saved, so their emails are not logins.
    reply = (method, body) => (method === "POST"
      ? { ok: true, json: async () => ({ ok: true, restored: true, team: { slug: "riverside-u9", name: body.name, password: "old-code-12", source: "stored" } }) }
      : null);
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Coaches");
    fill("Head coach name", "Damien");
    fill("Head coach email", "damien@x.com");
    fireEvent.click(step("Coaches").getByRole("button", { name: "Coach logins not on the staff list" }));
    fill("Extra coach emails", "pat@x.com");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panel.textContent).not.toMatch(/can sign in now/);
    expect(panel.textContent).not.toContain("Damien");
    // The extra coach emails are kept with the team, so they are logins.
    expect(panel.textContent).toContain("Coach login added: pat@x.com.");
  });

  it("the last step names a competition with no name as the Fixtures step does", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    // The first row is left untouched; the second has only its link.
    fill("Competition 2 website link", "https://footballqueensland.com.au/winterfest/draw/");
    expect(step("Fixtures").getByRole("button", { name: "Remove Competition 2" })).toBeTruthy();
    goTo("Check and create");
    const fixtures = [...document.querySelectorAll(".adm-check-row")].find((r) => r.querySelector("dt").textContent === "Fixtures").querySelector("dd");
    // Only a link to its web page, so no games come from it: said in the same words.
    expect(fixtures.textContent).toBe("Main league not added yetAlso competition 2No games come in from competition 2 until its draw is connected.");
  });

  it("the last step reads the setup back, and each Change goes to its step", async () => {
    await open();
    addTeam();
    goTo("Check and create");
    const rows = () => [...document.querySelectorAll(".adm-check-row")];
    const read = (label) => rows().find((r) => r.querySelector("dt").textContent === label).querySelector("dd").textContent;
    expect(rows().map((r) => r.querySelector("dt").textContent)).toEqual(["Team", "Coaches", "Fixtures", "Players", "Training", "Extras"]);
    expect(read("Team")).toBe(`No name yet · U8Season ${SEASON_YEAR}`);
    expect(read("Coaches")).toContain("No coach with an email yet, so nobody can sign in to run the team.");
    expect(read("Fixtures")).toBe("Main league not added yet");
    expect(read("Players")).toBe("None yetThe coach can import them on the Squad tab.");
    expect(read("Training")).toBe("None yetThe coach can add it on the Calendar tab.");
    expect(read("Extras")).toBe("Home kit (red)Fruit duty, Goalkeeper duty, Focus of the week");
    // Never greyed out: it says what is missing when pressed.
    expect(screen.getByRole("button", { name: "Create team" }).disabled).toBe(false);
    for (const [part, title] of [["team", "Team"], ["coaches", "Coaches"], ["fixtures", "Fixtures"], ["players", "Players and families"], ["training", "Training"], ["extras", "Extras"]]) {
      goTo("Check and create");
      fireEvent.click(step("Check and create").getByRole("button", { name: `Change ${part}` }));
      expect(shownSteps()).toContain(title);
    }
    // Filled in, it reads back what was given.
    goTo("Team");
    fill("Team name", "Riverside U9");
    fireEvent.click(within(screen.getByRole("group", { name: "Age group" })).getByRole("button", { name: "U9" }));
    // No division yet: the Team line is the name and age group alone.
    goTo("Check and create");
    expect(read("Team")).toBe(`Riverside U9 · U9Season ${SEASON_YEAR}`);
    goTo("Team");
    fill("Division", " Kangaroos K1 ");
    goTo("Coaches");
    fill("Head coach name", "Dee");
    fill("Head coach email", "dee@a.com");
    fill("Assistant coach name", "Sam"); // no email: not a login
    goTo("Fixtures");
    fill("Squadi website link", "https://footballqueensland.com.au/draw/");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 1 name", "Winterfest");
    goTo("Players and families");
    fill("Player import", "Spencer, 6, MID, Damien, 0400 000 000, 12/03/2018\nLevi, 9, FWD, Sam, 0400 000 001, 02/05/2018");
    goTo("Training");
    fireEvent.click(screen.getByRole("button", { name: "Add training day" }));
    fill("Training 1 location", "Oxley Park");
    goTo("Extras");
    fireEvent.click(screen.getByRole("button", { name: "Away kit (blue)" }));
    fireEvent.click(sw("Extras", "Fruit duty"));
    goTo("Check and create");
    expect(read("Team")).toBe(`Riverside U9 · U9 · Kangaroos K1Season ${SEASON_YEAR}`);
    expect(read("Coaches")).toBe("DeeCan sign in with their email.");
    // A link to the draw's web page is kept, but no games come from it, nor from a competition with only a name.
    expect(read("Fixtures")).toBe("Main league link kept, but no games can be read from it yetAlso WinterfestNo games come in from Winterfest until its draw is connected.");
    expect(read("Players")).toBe("2 players0 with a parent's email");
    expect(read("Training")).toBe("Tue 17:00–18:00 at Oxley Park");
    expect(read("Extras")).toBe("Away kit (blue)Goalkeeper duty, Focus of the week");
    expect(screen.getByRole("button", { name: "Create team" }).disabled).toBe(false);
  });

  it("a new team's season is always this year's, with nothing to choose; a blank main league is sent as nothing", async () => {
    await open();
    addTeam();
    fill("Team name", "Plain");
    const team = step("Team");
    expect(team.getByText(`Season: ${SEASON_YEAR} (1 January to 31 December).`).className).toContain("adm-note");
    // The season is said, not asked: no year chips, no dates, nothing to clear.
    expect(screen.queryByRole("group", { name: "Season" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Other dates for the season" })).toBeNull();
    expect(screen.queryByLabelText("Season starts")).toBeNull();
    expect(screen.queryByLabelText("Season finishes")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear the season" })).toBeNull();
    createTeam();
    const body = await sent();
    expect(SEASON_YEAR).toBe(2027);
    expect(body.season).toEqual({ startISO: "2027-01-01", endISO: "2027-12-31" });
    for (const key of ["squadi", "competitions", "players", "training", "password"]) expect(key in body, key).toBe(false);
  });

  it("the division is asked on the Team step, under the age group, and sent as it always was", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    const division = step("Team").getByLabelText("Division");
    expect(division.getAttribute("placeholder")).toBe("e.g. Kangaroos K1 Central, FQA2");
    expect(step("Team").getByText("Shown on the team's home screen, and used to find the team's draw.")).toBeTruthy();
    // Directly under the age group and its note.
    expect(screen.getByRole("group", { name: "Age group" }).compareDocumentPosition(division) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(step("Team").getByText("Division").previousElementSibling.textContent).toMatch(/^U8: .+ Team settings\.$/);
    fireEvent.change(division, { target: { value: "Kangaroos K1 Central" } });
    // Extras keeps the WhatsApp link, without the division.
    goTo("Extras");
    expect(screen.queryByLabelText("Division label")).toBeNull();
    expect(sub("On the team's home screen").getAllByRole("textbox").map((b) => b.getAttribute("aria-label"))).toEqual(["WhatsApp group link"]);
    expect(sub("On the team's home screen").getByText("The WhatsApp link shows as a button. The coach can change it in Team settings.")).toBeTruthy();
    fill("WhatsApp group link", "https://chat.whatsapp.com/x");
    createTeam();
    expect(await sent()).toMatchObject({ division: "Kangaroos K1 Central", whatsapp: "https://chat.whatsapp.com/x" });
  });

  it("other competitions: add as many as the team plays in, skip the ids of any not published yet", async () => {
    await open();
    addTeam();
    fill("Team name", "Olympic FC U10 Red");
    goTo("Fixtures");
    const fixtures = step("Fixtures");
    expect(fixtures.getByText("Main league", { selector: ".adm-fl" })).toBeTruthy();
    expect(fixtures.getByText("Other competitions", { selector: ".adm-fl" })).toBeTruthy();
    unfold("Enter by hand: the main league's draw");
    fill("Squadi competition ID", "1439");
    expect(fixtures.queryByLabelText("Competition 1 name")).toBeNull();

    // Winterfest, with its ids.
    fireEvent.click(fixtures.getByRole("button", { name: "Add a competition" }));
    fireEvent.change(fixtures.getByLabelText("Competition 1 name"), { target: { value: "Winterfest" } });
    // Once named, its fields are known by its name.
    unfold("Enter by hand: the draw of Winterfest");
    fireEvent.change(fixtures.getByLabelText("Winterfest competition ID"), { target: { value: " 1750 " } });
    fireEvent.change(fixtures.getByLabelText("Winterfest division ID"), { target: { value: "20001" } });
    fireEvent.change(fixtures.getByLabelText("Winterfest team ID"), { target: { value: "300123" } });
    // The Premier Invitational: named now, ids later.
    fireEvent.click(fixtures.getByRole("button", { name: "Add a competition" }));
    fireEvent.change(fixtures.getByLabelText("Competition 2 name"), { target: { value: "  Premier Invitational " } });
    // A row added and never filled in.
    fireEvent.click(fixtures.getByRole("button", { name: "Add a competition" }));
    expect(fixtures.getByLabelText("Competition 3 name").value).toBe("");
    // The main league's fields were not disturbed by any of that.
    expect(screen.getByLabelText("Squadi competition ID").value).toBe("1439");

    createTeam();
    const body = await sent();
    expect(calls[0].method).toBe("POST");
    expect(body.squadi).toEqual({ competitionId: "1439", divisionId: "", teamId: "" });
    // New rows carry no id (the server gives them one) and no format of their
    // own (they play in the team's); the untouched row is not sent.
    expect(body.competitions).toEqual([
      { name: "Winterfest", squadi: { competitionId: " 1750 ", divisionId: "20001", teamId: "300123" }, scores: true },
      { name: "Premier Invitational" }
    ]);
  });

  it("a competition row can be removed, typing in one keeps the field, and the list stops at eight", async () => {
    await open();
    addTeam();
    goTo("Fixtures");
    const fixtures = step("Fixtures");
    const names = () => fixtures.getAllByLabelText(/^Competition \d+ name$/);
    for (const name of ["Alpha", "Bravo", "Charlie"]) {
      fireEvent.click(fixtures.getByRole("button", { name: "Add a competition" }));
      fireEvent.change(fixtures.getByLabelText(`Competition ${names().length} name`), { target: { value: name } });
    }
    expect(names()[0].getAttribute("placeholder")).toBe("Its name, as the club knows it (e.g. Winterfest)");
    // Typing never remounts the field.
    const field = fixtures.getByLabelText("Competition 2 name");
    fireEvent.change(field, { target: { value: "Bravo Cup" } });
    expect(fixtures.getByLabelText("Competition 2 name")).toBe(field);
    // Remove the middle one, by name.
    fireEvent.click(fixtures.getByRole("button", { name: "Remove Bravo Cup" }));
    expect(names().map((i) => i.value)).toEqual(["Alpha", "Charlie"]);
    expect(fixtures.getByLabelText("Competition 2 name").value).toBe("Charlie");
    // An unnamed row is removed by its position.
    fireEvent.click(fixtures.getByRole("button", { name: "Add a competition" }));
    fireEvent.click(fixtures.getByRole("button", { name: "Remove Competition 3" }));
    expect(names()).toHaveLength(2);
    // Eight is the most a team can have.
    for (let i = 0; i < 6; i++) fireEvent.click(fixtures.getByRole("button", { name: "Add a competition" }));
    expect(names()).toHaveLength(8);
    expect(fixtures.queryByRole("button", { name: "Add a competition" })).toBeNull();
  });

  it("an unreadable paste says so, and a refused save shows the server's reason and keeps the form", async () => {
    await open();
    addTeam();
    goTo("Players and families");
    // A Majestri export with its header row but no players under it.
    fill("Player import", "Role,Firstname,Surname,Email");
    expect(step("Players and families").getByText("Majestri export detected.")).toBeTruthy();
    expect(step("Players and families").getByText("Nothing readable yet. Check the format.")).toBeTruthy();
    goTo("Team");
    fill("Team name", "Dupe");
    reply = () => ({ ok: false, status: 400, json: async () => ({ error: "That team code is already in use." }) });
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("That team code is already in use.");
    // Not about another step, so no Go to.
    expect(screen.queryByRole("button", { name: /^Go to/ })).toBeNull();
    goTo("Team");
    expect(screen.getByLabelText("Team name").value).toBe("Dupe");
  });

  it("Cancel closes the form without a request, from the first step or any later one", async () => {
    await open();
    addTeam();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { level: 3, name: "New team" })).toBeNull();
    addTeam();
    goTo("Fixtures");
    // Later steps go Back in the footer, and Cancel sits under it.
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.closest(".adm-foot")).toBeTruthy();
    fireEvent.click(cancel);
    expect(screen.queryByLabelText("Team name")).toBeNull();
    expect(calls).toEqual([]);
    expect(window.confirm).not.toHaveBeenCalled(); // nothing typed, nothing to lose
  });
});

describe("TeamWizard — editing a team", () => {
  it("prefills from the team in four parts, with Save on every one, and keeps every staff row", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    expect(screen.getByRole("heading", { level: 3, name: "Edit Olympic FC U8 White" })).toBeTruthy();
    expect(stepTitles()).toEqual(["1 Team", "- Coaches", "2 Fixtures", "- Extras"]);
    expect(screen.getByRole("navigation", { name: "Parts of the team's setup" })).toBeTruthy();
    expect(screen.getByText("Go to")).toBeTruthy();
    expect(screen.queryByText(/^Step \d+ of/)).toBeNull();
    // A new team's steps are not here at all.
    expect(screen.queryByLabelText("Player import")).toBeNull();
    expect(screen.queryByText("Add training day")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create team" })).toBeNull();
    for (const title of ["Team", "Coaches", "Fixtures", "Extras"]) {
      goTo(title);
      expect(shownSteps()).toContain(title);
      expect(screen.getByRole("button", { name: "Save changes" }).disabled).toBe(false);
      expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    }
    // Team.
    goTo("Team");
    expect(screen.getByLabelText("Team name").value).toBe("Olympic FC U8 White");
    expect(screen.queryByText(/permanent ID/)).toBeNull(); // its ID is set for good
    expect(within(screen.getByRole("group", { name: "Age group" })).getByRole("button", { name: "U8" }).getAttribute("aria-pressed")).toBe("true");
    expect(step("Team").getByLabelText("Division").value).toBe("K1 Central");
    // The team's season is said, with nothing to change it by.
    expect(step("Team").getByText(`Season: ${YEAR}`).className).toContain("adm-note");
    expect(screen.queryByRole("group", { name: "Season" })).toBeNull();
    expect(screen.queryByLabelText("Season starts")).toBeNull();
    // Coaches: existing rows first (the custom "Physio" title included), then the standard slots.
    goTo("Coaches");
    expect(screen.getByLabelText("Head coach name").value).toBe("Dee");
    expect(screen.getByLabelText("Head coach email").value).toBe("dee@a.com");
    expect(screen.getByLabelText("Head coach mobile").value).toBe("0400000000");
    expect(screen.getByLabelText("Title for staff member 2").value).toBe("Physio");
    expect(screen.getByLabelText("Physio name").value).toBe("Pat");
    expect(screen.getByLabelText("Assistant coach name").value).toBe("");
    expect(screen.getByLabelText("Manager name").value).toBe("");
    // The team has extra coach logins, so their fold starts open.
    expect(screen.getByRole("button", { name: "Coach logins not on the staff list" }).getAttribute("aria-expanded")).toBe("true");
    expect(step("Coaches").getByRole("textbox", { name: "Extra coach emails" }).value).toBe("coach@a.com");
    // Fixtures: connected by its IDs, with no link, so the fold holding them starts open.
    goTo("Fixtures");
    expect(screen.getByRole("button", { name: "Enter by hand: the main league's draw" }).getAttribute("aria-expanded")).toBe("true");
    expect(step("Fixtures").getByRole("textbox", { name: "Squadi team ID" }).value).toBe("110013");
    expect(step("Fixtures").getAllByText("Connected to its draw.")).toHaveLength(2); // the main league and Winterfest
    // Extras.
    goTo("Extras");
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(document.querySelector(".adm-wizard").innerHTML).not.toContain("red-kanga-42");
    expect(sub("Site admin").getByRole("button", { name: "Rotate calendar key" })).toBeTruthy();
    expect(screen.queryByLabelText("Division label")).toBeNull();
    expect(sw("Extras", "Jersey duty").getAttribute("aria-checked")).toBe("true");
    expect(sw("Extras", "Goalkeeper duty").getAttribute("aria-checked")).toBe("false");
    // The team's own logo, fetched on its own, in the picker at its size.
    await waitFor(() => expect(screen.getByLabelText("Size in the circle").value).toBe("1"));
    expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(TEAM_LOGO);
    // The coach PIN is gone, even for a team that still has one.
    expect(screen.queryByLabelText("Coach PIN")).toBeNull();
    expect(screen.queryByText(/PIN/)).toBeNull();
    expect(document.body.textContent).not.toContain("2468");
  });

  it("saves with PATCH: the slug and only what was changed, never players, training or a PIN, says so, and tells the page", async () => {
    const onTeamsChanged = vi.fn();
    await open({ onTeamsChanged });
    editTeam("Olympic FC U8 White");
    fill("Team name", "Olympic FC U9 White");
    goTo("Extras");
    fireEvent.click(sw("Extras", "Goalkeeper duty"));
    saveChanges();
    const body = await sent();
    expect(calls[0].method).toBe("PATCH");
    // The season, staff, what parents see and the rest are left out, so the
    // server keeps them as they are now, whatever has changed since the list
    // loaded. The features go switch by switch: the one switched alone. The
    // team code is never sent, so the server leaves it as it is.
    expect(body).toEqual({ changedOnly: true, slug: "u8-white", name: "Olympic FC U9 White", features: { gkDuty: true } });
    expect(await screen.findByText("Saved the changes to Olympic FC U9 White.")).toBeTruthy();
    // The form is closed: Add a team is back.
    expect(screen.getByRole("button", { name: "Add a team" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(onTeamsChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/is set up/)).toBeNull(); // the panel is for new teams only
  });

  it("Save changes waits for a name; no team code is asked of the site's owner", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    const save = () => screen.getByRole("button", { name: "Save changes" });
    const alertSays = () => screen.getByRole("alert").textContent;
    fill("Team name", " ");
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(alertSays()).toBe("Give the team a name.");
    expect(calls).toEqual([]);
    fill("Team name", "Olympic FC U8 White");
    goTo("Extras");
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByRole("button", { name: "New code" })).toBeNull();
    expect(document.querySelector(".adm-wizard").textContent).not.toMatch(/team code/i);
    fireEvent.click(save());
    const body = await sent();
    expect(body.slug).toBe("u8-white");
    expect("password" in body).toBe(false);
  });

  it("the division is on an edit's Team step, and a change to it is saved", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    expect(step("Team").getByLabelText("Division").value).toBe("K1 Central");
    expect(step("Team").getByText("Shown on the team's home screen, and used to find the team's draw.")).toBeTruthy();
    fill("Division", "Kangaroos K2 South");
    saveChanges();
    expect((await sent()).division).toBe("Kangaroos K2 South");
  });

  it("a team saved as U12+ shows U12 chosen, and is saved as U12 when its form is saved", async () => {
    teams = [{ ...U8, ageGroup: "U12+" }, ENV];
    await open();
    // The list shows what is saved until then.
    expect(within(row("Olympic FC U8 White")).getByText("U12+")).toBeTruthy();
    editTeam("Olympic FC U8 White");
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent)).toEqual(["U12"]);
    expect(ages.queryByRole("button", { name: "U12+" })).toBeNull();
    expect(step("Team").getByText(/^U12: 9 a side with a keeper, 2 halves of 30 minutes, to begin with\./)).toBeTruthy();
    // Opened and closed without saving, nothing is asked and nothing is sent.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(window.confirm).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    editTeam("Olympic FC U8 White");
    saveChanges();
    expect((await sent()).ageGroup).toBe("U12");
  });

  it("a team already saved as U6 keeps its chip on Edit, and a new team is not offered it", async () => {
    teams = [{ ...U8, ageGroup: "U6" }, ENV];
    await open();
    editTeam("Olympic FC U8 White");
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getAllByRole("button").map((b) => b.textContent)).toEqual(["U6", "U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16"]);
    expect(ages.getByRole("button", { name: "U6" }).getAttribute("aria-pressed")).toBe("true");
    // Another age picked and U6 picked again: the chip stays while the form is open.
    fireEvent.click(ages.getByRole("button", { name: "U9" }));
    fireEvent.click(ages.getByRole("button", { name: "U6" }));
    saveChanges();
    // U6 is the team's as stored: not sent, so the server leaves it as it is.
    expect("ageGroup" in (await sent())).toBe(false);
  });

  it("a club admin's edit has no code, calendar key, Suggest or draw IDs, and sends neither code nor Suggest", async () => {
    teams = [{ ...U8, features: { ...U8.features, suggest: true }, suggestCoaches: ["dee@a.com"] }, ENV];
    await open({ scope: "club" });
    editTeam("Olympic FC U8 White");
    fill("Team name", "Olympic FC U8 Whites");
    goTo("Extras");
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Rotate calendar key" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 5, name: "Site admin" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Suggest (AI lineup)" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Coaches who can use Suggest" })).toBeNull();
    goTo("Fixtures");
    expect(screen.queryByRole("button", { name: /^Enter .+ by hand$/ })).toBeNull();
    expect(screen.queryByLabelText("Squadi team ID")).toBeNull();
    expect(screen.queryByLabelText("Winterfest competition ID")).toBeNull();
    expect(screen.queryByLabelText("Winterfest Dribl fixtures request")).toBeNull();
    // A draw connected by its IDs is still said to be connected.
    expect(step("Fixtures").getAllByText("Connected to its draw.")).toHaveLength(2);
    // A change to a competition it can see sends the list: the draws it could
    // not see go as they were.
    fill("Competition 2 name", "Premier Invitational 2027");
    saveChanges();
    // Only what was changed: the code, Suggest and the main league, whose
    // draw it could not see, aren't sent, so they stay as they are.
    expect(await sent()).toEqual({
      changedOnly: true, slug: "u8-white", name: "Olympic FC U8 Whites",
      competitions: [
        { id: "c1a2b3c4d", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } },
        { id: "c5e6f7a8b", name: "Premier Invitational 2027" }
      ]
    });
  });

  it("an edit leaves the team's season exactly as it is: one that crosses the new year is said, and not sent", async () => {
    const season = { startISO: `${YEAR - 1}-10-01`, endISO: `${YEAR}-03-31` };
    teams = [{ ...U8, season }, ENV];
    await open();
    editTeam("Olympic FC U8 White");
    expect(step("Team").getByText(`Season: ${YEAR - 1}/${String(YEAR).slice(2)}`)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Season" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Other dates for the season" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear the season" })).toBeNull();
    fill("Team name", "Olympic FC U8 Whites");
    saveChanges();
    // Not sent: the server leaves it exactly as it is.
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white", name: "Olympic FC U8 Whites" });
  });

  it("an edit of a team with no season says it follows the calendar year, and sends none", async () => {
    await open();
    editTeam("Env Team");
    expect(step("Team").getByText("Season: follows the calendar year")).toBeTruthy();
    // No season dates anywhere the season is set (the Fixtures step names the year of a Squadi competition).
    expect(screen.getByRole("heading", { level: 4, name: "Team" }).closest(".adm-step").textContent).not.toContain(String(SEASON_YEAR));
    saveChanges();
    const body = await sent();
    expect(body.slug).toBe("env-team");
    expect("season" in body).toBe(false);
  });

  it("prefills the team's other competitions and sends them back with their ids", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    const fixtures = step("Fixtures");
    expect(fixtures.getByLabelText("Competition 1 name").value).toBe("Winterfest");
    // Winterfest is connected by its ids alone: that fold starts open.
    expect(screen.getByRole("button", { name: "Enter by hand: the draw of Winterfest" }).getAttribute("aria-expanded")).toBe("true");
    expect(fixtures.getByRole("textbox", { name: "Winterfest competition ID" }).value).toBe("1750");
    expect(fixtures.getByRole("textbox", { name: "Winterfest division ID" }).value).toBe("20001");
    expect(fixtures.getByRole("textbox", { name: "Winterfest team ID" }).value).toBe("300123");
    // The one skipped at set-up: named, no ids yet.
    expect(fixtures.getByLabelText("Competition 2 name").value).toBe("Premier Invitational");
    unfold("Enter by hand: the draw of Premier Invitational");
    expect(fixtures.getByLabelText("Premier Invitational competition ID").value).toBe("");

    // Its draw is out now: add the ids. And rename the other.
    fireEvent.change(fixtures.getByLabelText("Premier Invitational competition ID"), { target: { value: "1800" } });
    fireEvent.change(fixtures.getByLabelText("Premier Invitational division ID"), { target: { value: "21000" } });
    fireEvent.change(fixtures.getByLabelText("Premier Invitational team ID"), { target: { value: "310000" } });
    fireEvent.change(fixtures.getByLabelText("Competition 1 name"), { target: { value: "Winterfest 2027" } });
    saveChanges();
    const body = await sent();
    expect(calls[0].method).toBe("PATCH");
    // Each row keeps the id it came with, so its games stay its games.
    expect(body.competitions).toEqual([
      { id: "c1a2b3c4d", name: "Winterfest 2027", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } },
      { id: "c5e6f7a8b", name: "Premier Invitational", squadi: { competitionId: "1800", divisionId: "21000", teamId: "310000" } }
    ]);
  });

  it("removing the last competition sends an empty list, which removes it; a list left alone isn't sent", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    fireEvent.click(step("Fixtures").getByRole("button", { name: "Remove Winterfest" }));
    fireEvent.click(step("Fixtures").getByRole("button", { name: "Remove Premier Invitational" }));
    saveChanges();
    expect((await sent()).competitions).toEqual([]);
    // A team that never had any, saved without adding one, sends no list.
    cleanup();
    calls = [];
    await open();
    editTeam("Env Team");
    goTo("Fixtures");
    expect(step("Fixtures").queryByLabelText("Competition 1 name")).toBeNull();
    saveChanges();
    expect("competitions" in (await sent())).toBe(false);
  });

  it("sends what parents see and the features switch by switch: only those switched, so one a coach has switched since stays", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Extras");
    const parents = (label) => sub("What parents see").getByRole("switch", { name: label });
    fireEvent.click(parents("Live score and clock"));
    fireEvent.click(parents("Everyone's minutes after the game"));
    fireEvent.click(sw("Extras", "Fruit duty"));
    // Switched and switched back: not sent.
    fireEvent.click(sw("Extras", "Goalkeeper duty"));
    fireEvent.click(sw("Extras", "Goalkeeper duty"));
    saveChanges();
    expect(await sent()).toEqual({
      changedOnly: true, slug: "u8-white",
      parentsSee: { liveScore: false, everyoneMinutes: true },
      features: { fruitDuty: false }
    });
  });

  it("changing only the WhatsApp link sends the slug and the link, nothing else", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Extras");
    // The team's own logo arrives first: that is not a change.
    await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg")?.getAttribute("src")).toBe(TEAM_LOGO));
    fill("WhatsApp group link", "https://chat.whatsapp.com/k2central");
    saveChanges();
    await sent();
    expect(calls[0]).toEqual({ method: "PATCH", body: { changedOnly: true, slug: "u8-white", whatsapp: "https://chat.whatsapp.com/k2central" } });
  });

  it("a team with no age group stored opens with none picked, and picking one saves it", async () => {
    teams = [U8, { ...ENV, ageGroup: "" }];
    await open();
    editTeam("Env Team");
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).not.toContain("true");
    fireEvent.click(ages.getByRole("button", { name: "U8" }));
    saveChanges();
    expect(await sent()).toEqual({ changedOnly: true, slug: "env-team", ageGroup: "U8" });
  });

  it("a team whose settings couldn't be loaded says so, and can't be edited until Try again loads them", async () => {
    // The list as the server sends it when the team's document couldn't be
    // read: its settings empty. A form opened from that would save the empties.
    teams = [{ ...U8, readFailed: true, hasData: false, division: "", staff: [], coachPin: "", hasLogo: false }, ENV];
    await open();
    expect(within(row("Olympic FC U8 White")).getByText(/Couldn't load this team's settings, so it can't be edited just now/)).toBeTruthy();
    const edit = screen.getByRole("button", { name: "Edit Olympic FC U8 White" });
    expect(edit.disabled).toBe(true);
    fireEvent.click(edit);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    // Another team is not held up.
    expect(screen.getByRole("button", { name: "Edit Env Team" }).disabled).toBe(false);
    expect(within(row("Env Team")).queryByText(/Couldn't load/)).toBeNull();

    // This time the team's document is read.
    teams = [U8, ENV];
    fireEvent.click(screen.getByRole("button", { name: "Load the settings of Olympic FC U8 White again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Olympic FC U8 White" }).disabled).toBe(false));
    expect(within(row("Olympic FC U8 White")).queryByText(/Couldn't load/)).toBeNull();
    editTeam("Olympic FC U8 White");
    goTo("Coaches");
    expect(screen.getByLabelText("Head coach name").value).toBe("Dee");
    goTo("Team");
    expect(screen.getByLabelText("Division").value).toBe("K1 Central");
    expect(calls).toEqual([]);
  });

  it("rotating the calendar key asks first", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Extras");
    const rotate = () => sub("Site admin").getByRole("button", { name: "Rotate calendar key" });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(rotate());
    expect(calls).toEqual([]);
    fireEvent.click(rotate());
    await waitFor(() => expect(calls).toEqual([{ method: "PATCH", body: { slug: "u8-white", rotateCalendarKey: true } }]));
  });

  it("a new team has no calendar key to rotate yet", async () => {
    await open();
    addTeam();
    goTo("Extras");
    expect(sub("Site admin").getByText("The calendar key is made automatically.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rotate calendar key" })).toBeNull();
  });

  it("a custom staff row can be removed; the standard slots cannot", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Coaches");
    expect(step("Coaches").getAllByRole("button", { name: "Remove staff member" })).toHaveLength(1);
    fireEvent.click(step("Coaches").getByRole("button", { name: "Remove staff member" }));
    expect(screen.queryByLabelText("Physio name")).toBeNull();
    expect(screen.getByLabelText("Head coach name").value).toBe("Dee");
  });
});

describe("TeamWizard — removing a team", () => {
  it("asks twice and wipes the stored data when the second answer is yes", async () => {
    const onTeamsChanged = vi.fn();
    await open({ onTeamsChanged });
    fireEvent.click(screen.getByRole("button", { name: "Remove Olympic FC U8 White" }));
    await waitFor(() => expect(screen.queryByText("Olympic FC U8 White")).toBeNull());
    expect(window.confirm.mock.calls.map(([q]) => q)).toEqual([
      "Remove Olympic FC U8 White?\n\nIts coaches and families lose it straight away.",
      "Also wipe Olympic FC U8 White's players, games, replies and duties?\n\nOK: wipe them for good.\nCancel: keep them, so adding Olympic FC U8 White again brings them back."
    ]);
    expect(calls).toEqual([{ method: "DELETE", body: { slug: "u8-white", purgeData: true } }]);
    expect(onTeamsChanged).toHaveBeenCalledTimes(1);
  });

  it("keeps the data when the second answer is no, and does nothing when the first is no", async () => {
    await open();
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove Olympic FC U8 White" }));
    expect(calls).toEqual([]);
    window.confirm.mockReturnValueOnce(true).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove Olympic FC U8 White" }));
    await waitFor(() => expect(calls).toEqual([{ method: "DELETE", body: { slug: "u8-white", purgeData: false } }]));
  });
});

describe("TeamWizard — two Squadi teams on one squad", () => {
  const ONE = "For one squad that plays as two teams each round, like McKay and McKain.";
  const TWO = "Two links make one squad that plays as two teams each round, like McKay and McKain.";
  const startCreate = async () => {
    await open();
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
  };
  const addSecond = () => {
    unfold("More options for the main league");
    fireEvent.click(screen.getByRole("button", { name: "Add a second team" }));
  };
  const fillBoth = () => {
    fill("Squadi competition ID", "1844"); fill("Squadi division ID", "12962"); fill("Squadi team ID", "133944");
    fill("Second Squadi competition ID", "1844"); fill("Second Squadi division ID", "12960"); fill("Second Squadi team ID", "133943");
  };

  it("one row has no label; Add a second team, under More options, makes a labelled pair, and the second can be removed", async () => {
    await startCreate();
    expect(screen.queryByLabelText("Squadi team label")).toBeNull();
    expect(screen.queryByLabelText("Second Squadi team label")).toBeNull();
    expect(screen.getByRole("button", { name: "More options for the main league" }).getAttribute("aria-expanded")).toBe("false");
    unfold("More options for the main league");
    expect(step("Fixtures").getByText(ONE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a second team" }));
    expect(screen.getByLabelText("Squadi team label")).toBeTruthy();
    expect(screen.getByLabelText("Second Squadi team label")).toBeTruthy();
    expect(step("Fixtures").getByText(TWO)).toBeTruthy();
    expect(screen.queryByText(ONE)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a second team" })).toBeNull();
    expect(screen.getByLabelText("Squadi team label").required).toBe(true);
    expect(screen.getByLabelText("Squadi team label").maxLength).toBe(12);
    expect(screen.getByLabelText("Second Squadi team label").getAttribute("placeholder")).toBe("Label (e.g. McKain)");
    // The main league's rows come first, each label above its link, then its More options.
    const inputs = step("Fixtures").getAllByRole("textbox").map((i) => i.getAttribute("aria-label") || i.labels?.[0]?.textContent);
    expect(inputs.slice(0, 5)).toEqual(["Squadi team label", "Squadi website link", "Second Squadi team label", "Second Squadi website link", "Its name on games"]);
    expect(step("Fixtures").getAllByRole("textbox").every((i) => i.className.includes("adm-inp"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove the second team" }));
    expect(screen.queryByLabelText("Second Squadi team label")).toBeNull();
    expect(screen.queryByLabelText("Squadi team label")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a second team" })).toBeTruthy();
  });

  it("two rows need both labels, and different ones, before anything is sent", async () => {
    await startCreate();
    addSecond();
    unfold("Enter by hand: the main league's draw");
    fillBoth();
    fill("Squadi team label", "McKay");
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("Give each Squadi team a label, like McKay and McKain.");
    // The check is about the Fixtures step, which a button goes back to.
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    expect(shownSteps()).toContain("Fixtures");
    expect(screen.queryByRole("button", { name: "Go to Fixtures" })).toBeNull();
    fill("Second Squadi team label", "mckay");
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("The two Squadi team labels must be different.");
    expect(calls).toEqual([]);
  });

  it("posts two labelled feeds in row order; a lone row is still sent as the single object", async () => {
    await startCreate();
    addSecond();
    unfold("Enter by hand: the main league's draw");
    fillBoth();
    fill("Squadi team label", " McKay "); fill("Second Squadi team label", "McKain");
    createTeam();
    expect((await sent()).squadi).toEqual([
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: "133944" },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: "133943" }
    ]);
    cleanup(); calls = []; teams = [U8, ENV];
    // A second row left empty, and a label typed on the only filled row: one feed, no label.
    await startCreate();
    addSecond();
    unfold("Enter by hand: the main league's draw");
    fill("Squadi competition ID", "1439"); fill("Squadi division ID", "10661"); fill("Squadi team ID", "110013");
    fill("Squadi team label", "White");
    createTeam();
    expect((await sent()).squadi).toEqual({ competitionId: "1439", divisionId: "10661", teamId: "110013" });
  });

  it("edit loads both rows back and saves them; a single-feed team opens with one row", async () => {
    teams = [{ ...U8, slug: "u9-academy", name: "U9 Academy", squadi: [
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944 },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }
    ] }, U8];
    renderWizard();
    await screen.findByText("U9 Academy");
    editTeam("U9 Academy");
    goTo("Fixtures");
    expect(screen.getByLabelText("Squadi team label").value).toBe("McKay");
    expect(screen.getByLabelText("Second Squadi team label").value).toBe("McKain");
    expect(String(step("Fixtures").getByRole("textbox", { name: "Squadi team ID" }).value)).toBe("133944");
    expect(step("Fixtures").getByRole("textbox", { name: "Second Squadi division ID" }).value).toBe("12960");
    // With two teams, the main league's More options is open from the start.
    expect(screen.getByRole("button", { name: "More options for the main league", expanded: true })).toBeTruthy();
    expect(step("Fixtures").getByText(TWO)).toBeTruthy();
    // A change to one row sends both, in their order.
    fill("Second Squadi team label", "McKains");
    saveChanges();
    await sent();
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].body.squadi.map((f) => f.label)).toEqual(["McKay", "McKains"]);
    cleanup();
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    expect(screen.queryByLabelText("Second Squadi team label")).toBeNull();
    unfold("More options for the main league");
    expect(screen.getByRole("button", { name: "Add a second team" })).toBeTruthy();
  });
  it("two teams can be named before either has a draw, and open again as two labelled rows", async () => {
    teams = [{ ...U8, slug: "u9-academy", name: "U9 Academy", squadi: null }, U8];
    renderWizard();
    await screen.findByText("U9 Academy");
    editTeam("U9 Academy");
    goTo("Fixtures");
    unfold("More options for the main league");
    fireEvent.click(screen.getByRole("button", { name: "Add a second team" }));
    // A name for each, or the second team removed.
    fill("Squadi team label", "McKay");
    saveChanges();
    expect(await screen.findByText("Give each team a label, like McKay and McKain, or remove the second team.")).toBeTruthy();
    fill("Second Squadi team label", "McKain");
    saveChanges();
    await sent();
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].body.sides).toEqual(["McKay", "McKain"]);
    expect("squadi" in calls[0].body).toBe(false);
    cleanup();
    teams = [{ ...U8, slug: "u9-academy", name: "U9 Academy", squadi: null, sides: ["McKay", "McKain"] }, U8];
    await open();
    editTeam("U9 Academy");
    goTo("Fixtures");
    expect(screen.getByLabelText("Squadi team label").value).toBe("McKay");
    expect(screen.getByLabelText("Second Squadi team label").value).toBe("McKain");
  });
});

// The main league's rows sit in the Fixtures step with the team's other
// competitions: one save carries both, and each is loaded back on edit.
describe("TeamWizard — the main league and another competition together", () => {
  it("the main league can be given the name the club knows it by, under its More options", async () => {
    await open();
    addTeam();
    goTo("Fixtures");
    const s = step("Fixtures");
    expect(s.getByText("Main league", { selector: ".adm-fl" })).toBeTruthy();
    unfold("More options for the main league");
    const name = s.getByLabelText("Its name on games");
    expect(s.getByLabelText("Its name on games")).toBe(name);
    expect(name.value).toBe("");
    expect(name.getAttribute("placeholder")).toBe("e.g. FQ Season");
    expect(name.maxLength).toBe(40);
    expect(s.getByText("What the club calls it. Left blank, its games are labelled Season.")).toBeTruthy();
    fireEvent.click(s.getByRole("button", { name: "Add a competition" }));
    expect(s.getAllByText("Competition", { selector: ".adm-fl" })).toHaveLength(1); // each competition's row is headed
  });

  it("a season name typed for a new team is sent, trimmed; on Edit the saved name shows, and emptied it is sent empty", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U10");
    goTo("Fixtures");
    unfold("More options for the main league");
    fireEvent.change(step("Fixtures").getByLabelText("Its name on games"), { target: { value: "  Academy League " } });
    createTeam();
    expect((await sent()).seasonName).toBe("Academy League");
    cleanup(); calls = [];
    teams = [{ ...U8, seasonName: "Academy League" }, ENV];
    await open();
    editTeam(U8.name);
    goTo("Fixtures");
    // A saved name opens the fold it is in.
    expect(screen.getByRole("button", { name: "More options for the main league", expanded: true })).toBeTruthy();
    expect(step("Fixtures").getByLabelText("Its name on games").value).toBe("Academy League");
    fireEvent.change(step("Fixtures").getByLabelText("Its name on games"), { target: { value: "" } });
    saveChanges();
    await sent();
    expect([calls[0].method, calls[0].body.seasonName]).toEqual(["PATCH", ""]);
  });

  it("the main league's rows come first in the Fixtures step, the competitions below, and folded parts stay out of the way", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    const s = step("Fixtures");
    expect(screen.queryByRole("heading", { name: "Squadi sync" })).toBeNull();
    expect(s.getAllByText(/^(Main league|Other competitions)$/, { selector: ".adm-fl" }).map((l) => l.textContent)).toEqual(["Main league", "Other competitions"]);
    const labels = () => s.getAllByRole("textbox").map((i) => i.getAttribute("aria-label") || i.labels?.[0]?.textContent);
    // Open: the IDs of a draw connected by them. Shut: each More options, and
    // the Premier Invitational's IDs, which it has none of yet.
    expect(labels()).toEqual([
      "Squadi website link", "Squadi competition ID", "Squadi division ID", "Squadi team ID",
      "Winterfest website link", "Competition 1 name", "Winterfest competition ID", "Winterfest division ID", "Winterfest team ID", "Winterfest Dribl fixtures request",
      "Premier Invitational website link", "Competition 2 name"
    ]);
    // A second team's row goes between the first and the main league's More options.
    unfold("More options for the main league");
    fireEvent.click(s.getByRole("button", { name: "Add a second team" }));
    expect(labels().slice(0, 9)).toEqual([
      "Squadi team label", "Squadi website link", "Second Squadi team label", "Second Squadi website link", "Its name on games",
      "Squadi competition ID", "Squadi division ID", "Squadi team ID", "Second Squadi competition ID"
    ]);
    expect(labels()[11]).toBe("Winterfest website link");
    // Each competition's ground is under its own More options.
    unfold("More options for Winterfest");
    expect(labels()).toContain("Winterfest ground");
  });

  it("creating a team sends the two labelled feeds and the competitions in one request", async () => {
    await open();
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
    unfold("More options for the main league");
    fireEvent.click(screen.getByRole("button", { name: "Add a second team" }));
    unfold("Enter by hand: the main league's draw");
    fill("Squadi team label", "McKay"); fill("Squadi competition ID", "1844"); fill("Squadi division ID", "12962"); fill("Squadi team ID", "133944");
    fill("Second Squadi team label", "McKain"); fill("Second Squadi competition ID", "1844"); fill("Second Squadi division ID", "12960"); fill("Second Squadi team ID", "133943");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 1 name", "Winterfest");
    unfold("Enter by hand: the draw of Winterfest");
    fill("Winterfest competition ID", "1750"); fill("Winterfest division ID", "20001"); fill("Winterfest team ID", "300123");
    createTeam();
    const body = await sent();
    expect(calls[0].method).toBe("POST");
    expect(body.squadi).toEqual([
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: "133944" },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: "133943" }
    ]);
    expect(body.competitions).toEqual([{ name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: "300123" }, scores: true }]);
  });

  it("the label check stops the save before the competitions are sent either", async () => {
    await open();
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
    unfold("More options for the main league");
    fireEvent.click(screen.getByRole("button", { name: "Add a second team" }));
    unfold("Enter by hand: the main league's draw");
    fill("Squadi competition ID", "1844"); fill("Second Squadi competition ID", "1844");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 1 name", "Winterfest");
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("Give each Squadi team a label, like McKay and McKain.");
    expect(calls).toEqual([]);
  });

  it("edit loads the two feeds and the competitions back, and a save keeps each competition's id", async () => {
    teams = [{ ...U8, slug: "u9-academy", name: "U9 Academy", squadi: [
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944 },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }
    ] }];
    renderWizard();
    await screen.findByText("U9 Academy");
    editTeam("U9 Academy");
    goTo("Fixtures");
    expect(screen.getByLabelText("Second Squadi team label").value).toBe("McKain");
    expect(screen.getByLabelText("Competition 1 name").value).toBe("Winterfest");
    expect(String(step("Fixtures").getByRole("textbox", { name: "Winterfest team ID" }).value)).toBe("300123");
    // Saved as it opened, neither is sent: both stay as they are.
    saveChanges();
    expect(await sent()).toEqual({ changedOnly: true, slug: "u9-academy" });
    // Changed, each is sent whole, and each competition keeps its id.
    await screen.findByText("Saved the changes to U9 Academy.");
    calls = [];
    editTeam("U9 Academy");
    goTo("Fixtures");
    fill("Second Squadi team label", "McKains");
    fill("Competition 1 name", "Winterfest 2027");
    saveChanges();
    const body = await sent();
    expect(body.squadi.map((f) => [f.label, String(f.teamId)])).toEqual([["McKay", "133944"], ["McKains", "133943"]]);
    expect(body.competitions.map((c) => [c.id, c.name])).toEqual([["c1a2b3c4d", "Winterfest 2027"], ["c5e6f7a8b", "Premier Invitational"]]);
  });

  it("removing the second team sends the main league as the single feed it was, competitions untouched", async () => {
    teams = [{ ...U8, slug: "u9-academy", name: "U9 Academy", squadi: [
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: 133944 },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: 133943 }
    ] }];
    renderWizard();
    await screen.findByText("U9 Academy");
    editTeam("U9 Academy");
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Remove the second team" }));
    saveChanges();
    const body = await sent();
    expect(body.squadi).toEqual({ competitionId: "1844", divisionId: "12962", teamId: 133944 });
    expect("competitions" in body).toBe(false);
  });
});

// Each draw (the main league's row or rows, and every other competition) can
// carry a website link: the page the draw is on, kept beside its ids.
describe("TeamWizard — a website link beside each draw", () => {
  const SEASON_LINK = "https://registration.squadi.com/liveScoreSeasonFixture?organisationKey=b0e92958&competitionUniqueKey=4a2f&divisionId=10661&teamId=110013";
  const WINTER_LINK = "https://footballqueensland.com.au/winterfest/draw/";
  const PREMIER_LINK = "https://premierinvitational.dribl.com/fixtures?season=RwNlzVMdjr&club=PydoO0nJdD";
  const linked = () => ({
    ...U8, squadi: { ...U8.squadi, link: SEASON_LINK },
    competitions: [{ ...U8.competitions[0], link: WINTER_LINK }, { ...U8.competitions[1], link: PREMIER_LINK }]
  });
  const edit = async () => { await open(); editTeam("Olympic FC U8 White"); goTo("Fixtures"); };
  const opener = (who) => screen.queryByRole("link", { name: `Open the ${who} website link in a new tab` });

  it("every draw's row has the field, and a note says what it is for", async () => {
    await edit();
    for (const who of ["Squadi", "Winterfest", "Premier Invitational"]) {
      const field = step("Fixtures").getByRole("textbox", { name: `${who} website link` });
      expect(field.value).toBe("");
      expect(field.getAttribute("placeholder")).toBe("Paste the draw's page link (https://…)");
      expect(field.getAttribute("inputmode")).toBe("url");
    }
    expect(step("Fixtures").getByText(/A link is kept with its draw/).textContent)
      .toBe("A link is kept with its draw and shown on the team's league page, so families can open it. A link to any other site can go here too: it is kept and nothing is read from it.");
    expect(screen.getByRole("heading", { level: 4, name: "Fixtures" }).closest(".adm-step").textContent).not.toMatch(EMOJI);
  });

  it("a new team's links are sent with their rows, trimmed; a row with only a link is still a row", async () => {
    await open();
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
    fill("Squadi website link", "  " + SEASON_LINK + "  ");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 1 website link", WINTER_LINK);
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 2 name", "Premier Invitational");
    unfold("Enter by hand: the draw of Premier Invitational");
    fill("Premier Invitational competition ID", "1900");
    createTeam();
    const body = await sent();
    // The main league's draw page is known before its ids: the row is sent with the link alone.
    expect(body.squadi).toEqual({ competitionId: "", divisionId: "", teamId: "", link: SEASON_LINK });
    expect(body.competitions).toEqual([
      { name: "", link: WINTER_LINK },
      { name: "Premier Invitational", squadi: { competitionId: "1900", divisionId: "", teamId: "" }, scores: true }
    ]);
  });

  it("two main league rows each send their own link", async () => {
    await open();
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
    unfold("More options for the main league");
    fireEvent.click(screen.getByRole("button", { name: "Add a second team" }));
    unfold("Enter by hand: the main league's draw");
    fill("Squadi team label", "McKay"); fill("Squadi competition ID", "1844"); fill("Squadi division ID", "12962"); fill("Squadi team ID", "133944");
    fill("Second Squadi team label", "McKain"); fill("Second Squadi competition ID", "1844"); fill("Second Squadi division ID", "12960"); fill("Second Squadi team ID", "133943");
    fill("Squadi website link", SEASON_LINK);
    createTeam();
    expect((await sent()).squadi).toEqual([
      { label: "McKay", competitionId: "1844", divisionId: "12962", teamId: "133944", link: SEASON_LINK },
      { label: "McKain", competitionId: "1844", divisionId: "12960", teamId: "133943" }
    ]);
  });

  it("edit loads each link back; saved untouched they aren't sent, and with another change to their rows they go as they were", async () => {
    teams = [linked(), ENV];
    await edit();
    expect(screen.getByLabelText("Squadi website link").value).toBe(SEASON_LINK);
    expect(screen.getByLabelText("Winterfest website link").value).toBe(WINTER_LINK);
    expect(screen.getByLabelText("Premier Invitational website link").value).toBe(PREMIER_LINK);
    // A draw with its link shows the link, not "connected by its IDs".
    expect(step("Fixtures").queryByText("Connected to its draw.")).toBeNull();
    saveChanges();
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white" });
    await screen.findByText("Saved the changes to Olympic FC U8 White.");
    calls = [];
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    unfold("Enter by hand: the main league's draw");
    fill("Squadi division ID", "10662");
    fill("Competition 2 name", "Premier Invitational 2027");
    saveChanges();
    const body = await sent();
    expect(body.squadi).toEqual({ competitionId: "1439", divisionId: "10662", teamId: "110013", link: SEASON_LINK });
    expect(body.competitions).toEqual([
      { id: "c1a2b3c4d", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 }, link: WINTER_LINK },
      { id: "c5e6f7a8b", name: "Premier Invitational 2027", link: PREMIER_LINK }
    ]);
  });

  it("a saved link can be opened from its row: a new tab, to that address and nowhere else", async () => {
    teams = [linked(), ENV];
    await edit();
    for (const [who, href] of [["Squadi", SEASON_LINK], ["Winterfest", WINTER_LINK], ["Premier Invitational", PREMIER_LINK]]) {
      const a = opener(who);
      expect(a.getAttribute("href")).toBe(href);
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("noopener noreferrer");
      expect(a.textContent).toBe("Open");
      // It sits straight after its field, inside the same row.
      expect(a.previousElementSibling).toBe(screen.getByLabelText(`${who} website link`));
    }
  });

  it("the Open link follows what is typed, and is only there for a web address", async () => {
    await edit();
    expect(opener("Winterfest")).toBeNull();
    fill("Winterfest website link", "footballqueensland.com.au/winterfest");
    expect(opener("Winterfest")).toBeNull();
    for (const notOne of ["http://footballqueensland.com.au/winterfest", "javascript:alert(1)", "https://fixtures", "https://user:pw@footballqueensland.com.au/x", "   "]) {
      fill("Winterfest website link", notOne);
      expect(opener("Winterfest"), notOne).toBeNull();
    }
    fill("Winterfest website link", "  " + WINTER_LINK + " ");
    expect(opener("Winterfest").getAttribute("href")).toBe(WINTER_LINK);
    // Only this row's: the others have none.
    expect(opener("Squadi")).toBeNull();
    expect(opener("Premier Invitational")).toBeNull();
    expect(screen.getAllByRole("link", { name: /website link in a new tab$/ })).toHaveLength(1);
  });

  it("clearing a link sends its row without one, so it is removed", async () => {
    teams = [linked(), ENV];
    await edit();
    fill("Squadi website link", "");
    fill("Winterfest website link", "  ");
    saveChanges();
    const body = await sent();
    expect(body.squadi).toEqual({ competitionId: "1439", divisionId: "10661", teamId: "110013" });
    expect(body.competitions[0]).toEqual({ id: "c1a2b3c4d", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } });
    expect(body.competitions[1].link).toBe(PREMIER_LINK);
  });

  it("on an edit the main league is always sent: emptying every field of it removes it, link and all", async () => {
    teams = [{ ...U8, squadi: { competitionId: "", divisionId: "", teamId: 0, link: SEASON_LINK } }, ENV];
    await edit();
    // A draw with a link and no IDs keeps its IDs folded away.
    unfold("Enter by hand: the main league's draw");
    expect(screen.getByLabelText("Squadi competition ID").value).toBe("");
    fill("Squadi website link", "");
    saveChanges();
    expect((await sent()).squadi).toEqual({});
  });

  it("an edit of a team with no main league, saved without adding one, sends none", async () => {
    await open();
    editTeam("Env Team");
    saveChanges();
    expect("squadi" in (await sent())).toBe(false);
  });

  it("a link that isn't a full address is turned away before sending, the server's sentence is shown when it refuses one, and what was typed is kept", async () => {
    reply = (method) => (method === "PATCH" ? { ok: false, status: 400, json: async () => ({ error: "Winterfest: That link could not be kept." }) } : null);
    await edit();
    fill("Winterfest website link", "footballqueensland.com.au/winterfest");
    saveChanges();
    expect(screen.getByRole("alert").textContent).toBe("Winterfest: A website link should be a full address starting with https://");
    expect(calls).toEqual([]);
    expect(screen.getByLabelText("Winterfest website link").value).toBe("footballqueensland.com.au/winterfest");
    fill("Winterfest website link", "https://footballqueensland.com.au/winterfest");
    saveChanges();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Winterfest: That link could not be kept."));
    expect(screen.getByLabelText("Winterfest website link").value).toBe("https://footballqueensland.com.au/winterfest");
    expect(calls[0].body.competitions[0].link).toBe("https://footballqueensland.com.au/winterfest");
  });
});

// A competition whose draw is on Dribl takes its fixtures request instead of
// Squadi ids, with the team's name as Dribl shows it. Entered by hand, that
// request is the site owner's.
describe("TeamWizard — a competition on Dribl", () => {
  const REQUEST = "https://mc-api.dribl.com/api/fixtures?date_range=all&season=S1&competition=C1&league=L1&club=CL1&tenant=T1&timezone=Australia%2FBrisbane";
  const startCreate = async (props) => {
    await open(props);
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 1 name", "Premier Invitational");
  };

  it("each competition has a field for its Dribl request, entered by hand; the team-name field appears once there is one", async () => {
    await startCreate();
    expect(screen.getByRole("button", { name: "Enter by hand: the draw of Premier Invitational" }).getAttribute("aria-expanded")).toBe("false");
    unfold("Enter by hand: the draw of Premier Invitational");
    const request = step("Fixtures").getByRole("textbox", { name: "Premier Invitational Dribl fixtures request" });
    expect(request.className).toContain("adm-inp");
    expect(request.getAttribute("placeholder")).toBe("Or, for a draw on Dribl, its fixtures request (https://mc-api.dribl.com/api/fixtures?…)");
    expect(screen.queryByLabelText("Premier Invitational team name on Dribl")).toBeNull();
    const comp = request.closest(".adm-comp");
    expect(within(comp).queryByText("Connected to its draw.")).toBeNull();
    fill("Premier Invitational Dribl fixtures request", REQUEST);
    expect(screen.getByLabelText("Premier Invitational team name on Dribl").getAttribute("placeholder")).toBe("Your team's name as Dribl shows it");
    // Set up by hand, with no link to show: it says it is connected.
    expect(within(comp).getByText("Connected to its draw.")).toBeTruthy();
    // The step explains where a request typed by hand comes from.
    unfold("Enter by hand: the main league's draw");
    expect(screen.getByText(/Everything a link fills in can also be typed by hand/).textContent)
      .toMatch(/A Dribl fixtures request is the address of the request that starts with\s+https:\/\/mc-api\.dribl\.com\/api\/fixtures, in DevTools under Network on the competition's Dribl fixtures page; add your\s+team's name as Dribl shows it when the draw has more than one of your club's teams\.$/);
    expect(step("Fixtures").getByText(/^Anything played alongside the main league/).textContent)
      .toBe("Anything played alongside the main league, like a winter tournament. Its games are labelled with its name and kept out of the season record.");
  });

  it("a club admin is not offered a draw's IDs or its Dribl request by hand", async () => {
    await startCreate({ scope: "club" });
    expect(screen.queryByRole("button", { name: /by hand$/ })).toBeNull();
    for (const label of ["Squadi competition ID", "Premier Invitational competition ID", "Premier Invitational Dribl fixtures request"]) {
      expect(screen.queryByLabelText(label), label).toBeNull();
    }
    expect(step("Fixtures").queryByText(/Everything a link fills in can also be typed by hand/)).toBeNull();
    // The link and the name are theirs.
    expect(step("Fixtures").getByRole("textbox", { name: "Premier Invitational website link" })).toBeTruthy();
    expect(step("Fixtures").getByRole("textbox", { name: "Competition 1 name" }).value).toBe("Premier Invitational");
  });

  it("sends the request, trimmed, with the team's name; no Squadi ids are invented for it", async () => {
    await startCreate();
    unfold("Enter by hand: the draw of Premier Invitational");
    fill("Premier Invitational Dribl fixtures request", "  " + REQUEST + "  ");
    fill("Premier Invitational team name on Dribl", " Olympic FC U9 White ");
    createTeam();
    expect((await sent()).competitions).toEqual([{ name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9 White" }, scores: true }]);
  });

  it("a row with only its Dribl request is still a row; one with Squadi ids and no request sends no dribl at all", async () => {
    await open();
    addTeam();
    fill("Team name", "U9 Academy");
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    unfold("Enter by hand: the draw of Competition 1");
    fill("Competition 1 Dribl fixtures request", REQUEST);
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 2 name", "Winterfest");
    unfold("Enter by hand: the draw of Winterfest");
    fill("Winterfest competition ID", "1750");
    createTeam();
    expect((await sent()).competitions).toEqual([
      { name: "", dribl: { url: REQUEST, team: "" }, scores: true },
      { name: "Winterfest", squadi: { competitionId: "1750", divisionId: "", teamId: "" }, scores: true }
    ]);
  });

  it("shows the server's sentence when the link is not a Dribl request, and keeps the form as it was", async () => {
    reply = (method) => (method === "POST" ? { ok: false, status: 400, json: async () => ({ error: "Premier Invitational: That is not a Dribl fixtures request. It should start with https://mc-api.dribl.com/api/fixtures?" }) } : null);
    await startCreate();
    unfold("Enter by hand: the draw of Premier Invitational");
    fill("Premier Invitational Dribl fixtures request", "https://premierinvitational.dribl.com/fixtures?season=S1");
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("Premier Invitational: That is not a Dribl fixtures request. It should start with https://mc-api.dribl.com/api/fixtures?");
    goTo("Fixtures");
    expect(step("Fixtures").getByRole("textbox", { name: "Premier Invitational Dribl fixtures request" }).value).toBe("https://premierinvitational.dribl.com/fixtures?season=S1");
  });

  it("edit loads the request and the team's name back, and a save keeps the competition's id", async () => {
    teams = [{ ...U8, competitions: [
      { id: "cprem0001", name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9 White" } },
      { id: "c1a2b3c4d", name: "Winterfest", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } }
    ] }];
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    // Both are connected by hand, with no link: their folds start open.
    expect(screen.getByRole("button", { name: "Enter by hand: the draw of Premier Invitational" }).getAttribute("aria-expanded")).toBe("true");
    expect(step("Fixtures").getByRole("textbox", { name: "Premier Invitational Dribl fixtures request" }).value).toBe(REQUEST);
    expect(screen.getByLabelText("Premier Invitational team name on Dribl").value).toBe("Olympic FC U9 White");
    // The Squadi competition beside it has an empty Dribl field and no team-name field.
    expect(step("Fixtures").getByRole("textbox", { name: "Winterfest Dribl fixtures request" }).value).toBe("");
    expect(screen.queryByLabelText("Winterfest team name on Dribl")).toBeNull();
    // A change to the other row sends the list, this row as it was.
    fill("Competition 2 name", "Winterfest 2027");
    saveChanges();
    expect((await sent()).competitions).toEqual([
      { id: "cprem0001", name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9 White" } },
      { id: "c1a2b3c4d", name: "Winterfest 2027", squadi: { competitionId: "1750", divisionId: "20001", teamId: 300123 } }
    ]);
  });

  it("clearing the request on edit sends the competition with no source, so the server drops it", async () => {
    teams = [{ ...U8, competitions: [{ id: "cprem0001", name: "Premier Invitational", dribl: { url: REQUEST, team: "Olympic FC U9 White" } }] }];
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Fixtures");
    fill("Premier Invitational Dribl fixtures request", "");
    expect(screen.queryByLabelText("Premier Invitational team name on Dribl")).toBeNull();
    saveChanges();
    expect((await sent()).competitions).toEqual([{ id: "cprem0001", name: "Premier Invitational" }]);
  });
});

describe("TeamWizard — the playing kit", () => {
  const kitGroup = () => screen.getByRole("group", { name: "Playing kit" });
  const pressed = () => within(kitGroup()).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);

  it("a new team wears the home kit unless the away kit is picked, and saves the one picked", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside FC U11");
    goTo("Extras");
    expect(within(kitGroup()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Home kit (red)", "Away kit (blue)"]);
    expect(pressed()).toEqual(["Home kit (red)"]);
    fireEvent.click(screen.getByRole("button", { name: "Away kit (blue)" }));
    expect(pressed()).toEqual(["Away kit (blue)"]);
    createTeam();
    expect((await sent()).strip).toBe("Blue");
  });

  it("editing shows the team's kit and saves a change to it", async () => {
    teams = [{ ...U8, strip: "Blue" }, ENV];
    await open();
    editTeam(U8.name);
    goTo("Extras");
    expect(pressed()).toEqual(["Away kit (blue)"]);
    fireEvent.click(screen.getByRole("button", { name: "Home kit (red)" }));
    saveChanges();
    expect((await sent()).strip).toBe("Red");
  });

  it("a team with no kit set shows none picked, and saving something else leaves it without one", async () => {
    await open();
    editTeam(U8.name);
    goTo("Extras");
    expect(pressed()).toEqual([]);
    goTo("Team");
    fill("Division", "K2 Central");
    saveChanges();
    // No kit is sent, so the team keeps what it has: none, or one a coach has set since.
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white", division: "K2 Central" });
  });
});

describe("TeamWizard — the team's own logo", () => {
  const FITTED = "data:image/png;base64,RklUVEVE";
  const editU8 = async () => {
    await open();
    editTeam(U8.name);
    goTo("Extras");
    await waitFor(() => expect(screen.getByLabelText("Size in the circle").value).toBe("1"));
  };
  beforeEach(() => {
    fitLogo.mockReset().mockResolvedValue(FITTED);
    fileToDataUrl.mockReset().mockResolvedValue("data:image/jpeg;base64,RklMRQ==");
  });

  it("resizing the team's logo sends its size, not the picture again", async () => {
    await editU8();
    fireEvent.change(screen.getByLabelText("Size in the circle"), { target: { value: "1.3" } });
    saveChanges();
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white", logoFill: 1.3 });
  });

  it("the team's own logo loading into the form is not a change: saved untouched, nothing about it is sent", async () => {
    await editU8();
    saveChanges();
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white" });
  });

  it("a new picture is sent, fitted, at its size", async () => {
    await editU8();
    fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(FITTED));
    saveChanges();
    expect(await sent()).toMatchObject({ logo: FITTED, logoFill: 1, logoSite: "" });
  });

  it("removing it sends no logo, so the team goes back to the club's crest", async () => {
    await editU8();
    fireEvent.click(sub("Team logo").getByRole("button", { name: "Remove" }));
    saveChanges();
    expect(await sent()).toMatchObject({ logo: "", logoFill: 1 });
  });

  it("says so when the team's logo can't be loaded, and then sends nothing about it unless it is replaced", async () => {
    await open();
    const realFetch = global.fetch;
    global.fetch = vi.fn((url, opts) => (String(url).includes("?logo=") ? Promise.reject(new Error("offline")) : realFetch(url, opts)));
    editTeam(U8.name);
    goTo("Extras");
    expect(await step("Extras").findByText("This team has a logo of its own that couldn't be shown here. Upload or pick one to replace it.")).toBeTruthy();
    saveChanges();
    const body = await sent();
    expect(["logo", "logoFill", "logoSite"].filter((k) => k in body)).toEqual([]);
  });

  const upload = async () => {
    fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(FITTED));
  };
  const removeLogo = () => fireEvent.click(sub("Team logo").getByRole("button", { name: "Remove" }));

  it("a picture chosen and then removed on a team with no logo of its own sends nothing about the logo", async () => {
    // So a logo a coach sets in Team settings meanwhile stays.
    teams = [{ ...U8, hasLogo: false }, ENV];
    await open();
    editTeam(U8.name);
    goTo("Extras");
    await upload();
    removeLogo();
    // The form is as it opened: opening another team's asks nothing.
    window.confirm.mockClear();
    editTeam(ENV.name);
    expect(window.confirm).not.toHaveBeenCalled();
    // Back to it: the same picture and Remove, and the division changed.
    editTeam(U8.name);
    goTo("Extras");
    await upload();
    removeLogo();
    goTo("Team");
    fill("Division", "K2 Central");
    saveChanges();
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white", division: "K2 Central" });
  });

  it("a picture chosen and then removed on a team whose logo couldn't be shown leaves its own logo: the note is back, nothing about it is sent", async () => {
    await open();
    const realFetch = global.fetch;
    global.fetch = vi.fn((url, opts) => (String(url).includes("?logo=") ? Promise.reject(new Error("offline")) : realFetch(url, opts)));
    editTeam(U8.name);
    goTo("Extras");
    const NOTE = "This team has a logo of its own that couldn't be shown here. Upload or pick one to replace it.";
    await step("Extras").findByText(NOTE);
    await upload();
    removeLogo();
    expect(step("Extras").getByText(NOTE)).toBeTruthy();
    saveChanges();
    const body = await sent();
    expect(["logo", "logoFill", "logoSite"].filter((k) => k in body)).toEqual([]);
  });

  it("a new picture on the team's own logo, then removed, still takes the logo away: the form showed it", async () => {
    await editU8();
    await upload();
    removeLogo();
    saveChanges();
    expect(await sent()).toMatchObject({ logo: "", logoFill: 1 });
  });
});

// Where and how a competition is played: its ground, for a draw that names
// only the field, and its match format. A competition plays in the team's own
// format until one of its own is set, and one being set is kept only once it
// is confirmed. Every name here is made up.
describe("TeamWizard — where and how a competition is played", () => {
  const comp = (who) => screen.getByLabelText(`${who} ground`).closest(".adm-comp");
  const addFives = async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U10");
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Add a competition" }));
    fill("Competition 1 name", "Summer Fives");
  };
  const setFormat = async () => {
    await addFives();
    unfold("More options for Summer Fives");
    fireEvent.click(screen.getByRole("button", { name: "Set the format of Summer Fives" }));
    return comp("Summer Fives").querySelector(".adm-fmt");
  };

  it("a competition added has no format of its own: it plans in the team's, and is saved without one, unasked", async () => {
    await addFives();
    expect(screen.getByRole("button", { name: "More options for Summer Fives" }).getAttribute("aria-expanded")).toBe("false");
    unfold("More options for Summer Fives");
    expect(comp("Summer Fives").textContent).toContain("Not set: its games are planned in the team's own format.");
    expect(comp("Summer Fives").querySelector(".adm-fmt")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Confirm how/ })).toBeNull();
    createTeam();
    expect((await sent()).competitions).toEqual([{ name: "Summer Fives" }]);
  });

  it("Set its format starts from the team's own format, and the format is kept only once it is confirmed", async () => {
    // A new U8 team's own format, the age group's.
    const picker = await setFormat();
    expect(within(picker).getByRole("status").textContent).toBe("7 a side with a keeper, 2 halves of 20 minutes: 40 minutes in all.");
    fireEvent.click(within(picker).getByRole("button", { name: "5v5" }));
    fireEvent.click(within(picker).getByRole("button", { name: "Thirds" }));
    fireEvent.change(within(picker).getByLabelText("Minutes each third"), { target: { value: "10" } });
    expect(within(picker).getByRole("status").textContent).toBe("5 a side with a keeper, 3 thirds of 10 minutes: 30 minutes in all.");
    expect(within(picker).getByRole("button", { name: "5v5" }).getAttribute("aria-pressed")).toBe("true");
    // Saving before it is confirmed says so, sends nothing, and offers the way back.
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("Confirm how Summer Fives is played (its match format) before saving.");
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    expect(shownSteps()).toContain("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Confirm how Summer Fives is played" }));
    // Confirmed, it reads back in a line, with Change.
    expect(comp("Summer Fives").querySelector(".adm-fmt")).toBeNull();
    expect(comp("Summer Fives").textContent).toContain("5 a side with a keeper, 3 thirds of 10 minutes");
    expect(within(comp("Summer Fives")).getByRole("button", { name: "Change how Summer Fives is played" })).toBeTruthy();
    createTeam();
    expect((await sent()).competitions).toEqual([{ name: "Summer Fives", format: { playersOnField: 5, hasGK: true, periods: 3, gameLength: 30 } }]);
  });

  it("a confirmed format being changed must be confirmed again before saving", async () => {
    await setFormat();
    fireEvent.click(screen.getByRole("button", { name: "Confirm how Summer Fives is played" }));
    fireEvent.click(screen.getByRole("button", { name: "Change how Summer Fives is played" }));
    fireEvent.click(within(comp("Summer Fives").querySelector(".adm-fmt")).getByRole("button", { name: "9v9" }));
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("Confirm how Summer Fives is played (its match format) before saving.");
    expect(calls).toEqual([]);
    goTo("Fixtures");
    fireEvent.click(screen.getByRole("button", { name: "Confirm how Summer Fives is played" }));
    createTeam();
    expect((await sent()).competitions[0].format).toEqual({ playersOnField: 9, hasGK: true, periods: 2, gameLength: 40 });
  });

  it("keepers can be switched off; minutes that make no game cannot be confirmed; typing is free until they do", async () => {
    const picker = await setFormat();
    fireEvent.click(within(picker).getByRole("switch", { name: "Summer Fives: keepers" }));
    const minutes = within(picker).getByLabelText("Minutes each half");
    fireEvent.change(minutes, { target: { value: "2" } });
    expect(minutes.value).toBe("2");
    expect(within(picker).getByRole("status").textContent).toBe("A game is 10 to 120 minutes in all.");
    expect(screen.getByRole("button", { name: "Confirm how Summer Fives is played" }).disabled).toBe(true);
    fireEvent.change(minutes, { target: { value: "25" } });
    expect(within(picker).getByRole("status").textContent).toBe("7 a side, no keeper, 2 halves of 25 minutes: 50 minutes in all.");
    fireEvent.click(within(picker).getByRole("button", { name: "Straight through" }));
    expect(within(picker).getByLabelText("Minutes").value).toBe("25");
    fireEvent.click(within(picker).getByRole("button", { name: "Quarters" }));
    expect(within(picker).getByRole("status").textContent).toBe("7 a side, no keeper, 4 quarters of 25 minutes: 100 minutes in all.");
    fireEvent.click(screen.getByRole("button", { name: "Confirm how Summer Fives is played" }));
    createTeam();
    expect((await sent()).competitions[0].format).toEqual({ playersOnField: 7, hasGK: false, periods: 4, gameLength: 100 });
  });

  it("4v4 is played without keepers, and a bigger side with them, until switched", async () => {
    const picker = await setFormat();
    fireEvent.click(within(picker).getByRole("button", { name: "4v4" }));
    expect(within(picker).getByRole("status").textContent).toBe("4 a side, no keeper, 2 halves of 20 minutes: 40 minutes in all.");
    expect(within(picker).getByRole("switch", { name: "Summer Fives: keepers" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(picker).getByRole("button", { name: "9v9" }));
    expect(within(picker).getByRole("status").textContent).toBe("9 a side with a keeper, 2 halves of 20 minutes: 40 minutes in all.");
  });

  it("a competition saved without a format shows it isn't set, and is given one from the team's format; one with a format shows it, with its ground", async () => {
    teams = [{ ...U8, matchFormat: { gameLength: 50, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 }, competitions: [
      { id: "cfives", name: "Summer Fives", ground: "Riverside Park", format: { playersOnField: 5, hasGK: false, periods: 1, gameLength: 20 } },
      { id: "ccup", name: "Valley Cup" }
    ] }];
    await open();
    editTeam(U8.name);
    goTo("Fixtures");
    // A ground or a format of its own opens its More options.
    expect(screen.getByRole("button", { name: "More options for Summer Fives" }).getAttribute("aria-expanded")).toBe("true");
    expect(step("Fixtures").getByRole("textbox", { name: "Summer Fives ground" }).value).toBe("Riverside Park");
    expect(comp("Summer Fives").textContent).toContain("5 a side, no keeper, 20 minutes straight through");
    unfold("More options for Valley Cup");
    expect(comp("Valley Cup").textContent).toContain("Not set: its games are planned in the team's own format.");
    fireEvent.click(within(comp("Valley Cup")).getByRole("button", { name: "Set the format of Valley Cup" }));
    expect(within(comp("Valley Cup").querySelector(".adm-fmt")).getByRole("status").textContent).toBe("9 a side with a keeper, 2 halves of 25 minutes: 50 minutes in all.");
    saveChanges();
    expect((await screen.findByRole("alert")).textContent).toBe("Confirm how Valley Cup is played (its match format) before saving.");
    // Already on that step: no Go to.
    expect(screen.queryByRole("button", { name: "Go to Fixtures" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm how Valley Cup is played" }));
    saveChanges();
    expect((await sent()).competitions).toEqual([
      { id: "cfives", name: "Summer Fives", ground: "Riverside Park", format: { playersOnField: 5, hasGK: false, periods: 1, gameLength: 20 } },
      { id: "ccup", name: "Valley Cup", format: { playersOnField: 9, hasGK: true, periods: 2, gameLength: 50 } }
    ]);
  });

  it("an existing competition with no format is sent without one when its row is changed", async () => {
    teams = [{ ...U8, competitions: [{ id: "ccup", name: "Valley Cup" }] }];
    await open();
    editTeam(U8.name);
    goTo("Fixtures");
    fill("Competition 1 name", "Valley Cup 2027");
    saveChanges();
    expect((await sent()).competitions).toEqual([{ id: "ccup", name: "Valley Cup 2027" }]);
  });

  it("the ground is sent trimmed, and said back as its games will show it", async () => {
    await addFives();
    unfold("More options for Summer Fives");
    expect(screen.getByLabelText("Summer Fives ground").getAttribute("placeholder")).toBe("Ground, when its draw names only the field");
    fill("Summer Fives ground", "  Riverside Park ");
    expect(within(comp("Summer Fives")).getByText(/^A game its draw places only on a field/).textContent)
      .toBe("A game its draw places only on a field, like Field 1, is shown at Riverside Park – Field 1, and Directions opens Riverside Park. Games update at the next sync.");
    createTeam();
    expect((await sent()).competitions[0].ground).toBe("Riverside Park");
  });
});

// Suggest (the AI lineup fill), which the site's owner pays for: the super
// admin turns it on per team, under Extras > Site admin, then ticks which of
// the team's coaches (staff with an email, extra coach emails) get it.
describe("Suggest: which coaches on this team", () => {
  it("is off by default; switched on, it lists the coaches to tick and saves the ticked ones", async () => {
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Extras");
    // Apart from the team's own switches.
    expect(sub("Duties and features").queryByRole("switch", { name: "Suggest (AI lineup)" })).toBeNull();
    const suggest = sub("Site admin").getByRole("switch", { name: "Suggest (AI lineup)" });
    expect(suggest.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("group", { name: "Coaches who can use Suggest" })).toBeNull();
    fireEvent.click(suggest);
    const group = within(screen.getByRole("group", { name: "Coaches who can use Suggest" }));
    // Dee (Head coach, with an email) first, then the extra coach login. Pat has no email.
    expect(group.getByText("Dee · dee@a.com")).toBeTruthy();
    expect(group.getByText("coach@a.com")).toBeTruthy();
    expect(group.queryByText(/Pat/)).toBeNull();
    fireEvent.click(group.getByRole("switch", { name: "Suggest for Dee" }));
    saveChanges();
    const body = await sent();
    expect(body.features.suggest).toBe(true);
    expect(body.suggestCoaches).toEqual(["dee@a.com"]);
  });

  it("drops a ticked coach who is no longer on the team when saving", async () => {
    teams = [{ ...U8, features: { ...U8.features, suggest: true }, suggestCoaches: ["dee@a.com", "gone@a.com"] }, ENV];
    await open();
    editTeam("Olympic FC U8 White");
    goTo("Extras");
    const group = within(screen.getByRole("group", { name: "Coaches who can use Suggest" }));
    expect(group.getByRole("switch", { name: "Suggest for Dee" }).getAttribute("aria-checked")).toBe("true");
    saveChanges();
    expect((await sent()).suggestCoaches).toEqual(["dee@a.com"]);
  });

  it("a new team's coaches can be given it once they have an email", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Extras");
    fireEvent.click(sub("Site admin").getByRole("switch", { name: "Suggest (AI lineup)" }));
    const group = () => within(screen.getByRole("group", { name: "Coaches who can use Suggest" }));
    expect(group().getByText("Add a coach with an email (Coaches step) to choose who gets it.")).toBeTruthy();
    expect(group().queryAllByRole("switch")).toHaveLength(0);
    goTo("Coaches");
    fill("Head coach name", "Dee");
    fill("Head coach email", "Dee@a.com");
    goTo("Extras");
    fireEvent.click(group().getByRole("switch", { name: "Suggest for Dee" }));
    createTeam();
    const body = await sent();
    expect(body.features.suggest).toBe(true);
    expect(body.suggestCoaches).toEqual(["dee@a.com"]);
  });
});
