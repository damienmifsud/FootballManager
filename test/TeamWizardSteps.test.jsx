// @vitest-environment jsdom
import { pageFor } from "./helpers/wizardPages";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import TeamWizard, { NAME_MAKES_NO_ID } from "@/components/TeamWizard";
import { SEASON_YEAR } from "@/lib/teamSetup";

// The team setup on /admin as a guided run of steps: moving between them (the
// step nav, Next and Back, where Cancel sits), the last check before a new
// team is created, the panel that says what was set up, what the site's owner
// (scope "super") is shown and sends that a club admin (the default scope) is
// not, the team list's fixtures and coaches lines, and the age group's note.
// Reached the way a person reaches them: a step is used only while it shows,
// and a fold only once it is opened. Everyone below is made up.
const YEAR = new Date().getFullYear() + 1;
// The form's steps as they are drawn, and the pages they are shown on, top
// down: the club, the team, its fixtures, its players. PAGE_FIRST is the step
// a page opens at.
const CREATE_STEPS = ["Club", "Team", "Coaches", "Fixtures", "Players and families", "Training", "Extras", "Check and create"];
const EDIT_STEPS = ["Team", "Coaches", "Fixtures", "Extras"];
const CREATE_PAGES = ["Club", "Team", "Fixtures", "Players", "Check and create"];
const EDIT_PAGES = ["Team", "Fixtures"];
const PAGE_FIRST = { Players: "Players and families" };
const firstOf = (page) => PAGE_FIRST[page] || page;
const numbered = (titles) => titles.map((t, i) => `${i + 1}. ${t}`);

const U8 = {
  slug: "u8-white", name: "Olympic FC U8 White", ageGroup: "U8", password: "red-kanga-42", calendarKey: "abc123",
  coachEmails: ["coach@a.com"], source: "stored", season: { startISO: `${YEAR}-01-01`, endISO: `${YEAR}-12-31` },
  squadi: { competitionId: "1439", divisionId: "10661", teamId: "110013" }, competitions: [],
  features: { fruitDuty: true, jerseyDuty: false, gkDuty: true, focus: true, suggest: true }, suggestCoaches: ["dee@a.com"],
  staff: [{ role: "Head coach", name: "Dee", mobile: "", email: "dee@a.com" }], hasLogo: false
};
const ENV = { slug: "env-team", name: "Env Team", ageGroup: "U9", password: "env-code-1", calendarKey: "", coachEmails: [], source: "env" };
// A Majestri player list: two players, one with a parent's email.
const MAJESTRI = [
  "Role,FirstName,Surname,DateOfBirth,PrimaryContactFirstName,PrimaryContactSurname,PrimaryContactEmailAddress,PrimaryContactMobileNumber",
  "Player,Leo,Kelly,02/05/2017,Sam,Kelly,sam@example.com,0400000202",
  "Player,Tess,Lane,11/09/2017,Pat,Lane,,0400000201"
].join("\n");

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
      if (/[?&]logo=/.test(String(url))) return { ok: true, json: async () => ({ logo: "" }) };
      return { ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) };
    }
    const body = JSON.parse(opts.body);
    calls.push({ method, body });
    if (reply) { const r = reply(method, body); if (r) return r; }
    if (method === "POST") {
      // The code is the server's to make up: the setup sends none.
      const team = { slug: "riverside-u9", name: body.name, password: "server-made-77", source: "stored", coachEmails: [] };
      teams = [...teams, team];
      return { ok: true, json: async () => ({ ok: true, team, playersImported: (body.players || []).length, trainingSeeded: (body.training || []).length }) };
    }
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
const open = async (props = {}) => {
  render(<TeamWizard scope="super" {...props} />);
  await screen.findByText(U8.name);
};
const openClub = async (props = {}) => {
  render(<TeamWizard {...props} />);
  await screen.findByText(U8.name);
};
const button = (name) => screen.getByRole("button", { name });
const click = (name) => fireEvent.click(button(name));
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
// A new team's form opens on its Club page; most tests here are about the
// team, so they start on the Team page. addTeamAtClub leaves it where it opens.
const addTeamAtClub = () => fireEvent.click(screen.getByRole("button", { name: /^(Add a team|Set up the first team)$/ }));
const addTeam = () => { addTeamAtClub(); const team = screen.queryByRole("button", { name: "2. Team" }); if (team) fireEvent.click(team); };
const editTeam = (name) => click(`Edit ${name}`);
const navButton = (title) => screen.getByRole("button", { name: new RegExp(`^\\d+\\. ${pageFor(title)}$`) });
const goTo = (title) => fireEvent.click(navButton(title));
const next = () => click("Next");
const back = () => click("Back");
// The step titles drawn (every one), and those showing.
const allSteps = () => [...document.querySelectorAll("section.adm-step")].map((s) => s.querySelector(".adm-step-t").textContent);
const shownSteps = () => [...document.querySelectorAll("section.adm-step")].filter((s) => !s.hidden).map((s) => s.querySelector(".adm-step-t").textContent);
// The nav buttons marked as the current step ("2. Coaches=step").
const currentStep = () => [...document.querySelectorAll(".adm-stepnav [aria-current]")].map((b) => `${b.getAttribute("aria-label")}=${b.getAttribute("aria-current")}`);
const heading = (title) => screen.getByRole("heading", { level: 4, name: title });
const step = (title) => within(heading(title).closest(".adm-step"));
const sub = (title) => within(screen.getByRole("heading", { level: 5, name: title }).closest(".adm-sub"));
const unfold = (name) => fireEvent.click(screen.getByRole("button", { name, expanded: false }));
const footer = () => [...document.querySelector(".adm-actions").querySelectorAll("button")].map((b) => b.textContent);
const underFooter = () => document.querySelector(".adm-foot");
const checkRows = () => [...heading("Check and create").closest(".adm-step").querySelectorAll(".adm-check-row")];
const checked = (label) => checkRows().find((r) => r.querySelector("dt").textContent === label).querySelector("dd");
const createTeam = () => { goTo("Check and create"); click("Create team"); };
const panelOf = async (name) => (await screen.findByText(`${name} is set up`)).closest(".adm-done");
const panelLines = (panel) => within(panel).getAllByRole("listitem").map((li) => li.textContent);
const sent = async () => { await waitFor(() => expect(calls).toHaveLength(1)); return calls[0].body; };
const AGE_TAIL = " The coach can change how the team plays in Team settings.";
const ageNote = () => step("Team").getByText(/to begin with\. The coach can change how the team plays in Team settings\.$/).textContent;

describe("TeamWizard steps — a new team's step nav", () => {
  it("draws every step and shows the first page, the club; the nav numbers the five pages, marks the first as current and counts Step 1 of 5", async () => {
    await open();
    addTeamAtClub();
    expect(screen.getByRole("heading", { level: 3, name: "New team" })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Steps of the team's setup" });
    expect(within(nav).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(numbered(CREATE_PAGES));
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual(CREATE_PAGES.map((t, i) => `${i + 1}${t}`));
    expect(allSteps()).toEqual(CREATE_STEPS);
    expect(shownSteps()).toEqual(["Club"]);
    expect(currentStep()).toEqual(["1. Club=step"]);
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    // What the hidden steps hold is drawn but out of reach until they show.
    expect(screen.queryByRole("button", { name: "Add someone else" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add training day" })).toBeNull();
    // Opening the form puts the cursor in the first question, the club, not on the step's title.
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Club" }));
  });

  it("Next waits for a name, with a note saying so; a name of spaces is no name", async () => {
    await open();
    addTeam();
    const note = () => screen.queryByText("Give the team a name to go on.");
    expect(button("Next").disabled).toBe(true);
    expect(note()).toBeTruthy();
    fill("Team name", "   ");
    expect(button("Next").disabled).toBe(true);
    expect(note()).toBeTruthy();
    fill("Team name", "Riverside U9");
    expect(button("Next").disabled).toBe(false);
    expect(note()).toBeNull();
    fill("Team name", "");
    expect(button("Next").disabled).toBe(true);
    expect(note()).toBeTruthy();
    // Pressing a disabled Next goes nowhere.
    next();
    expect(shownSteps()).toContain("Team");
  });

  it("Next walks forward a step at a time and Back walks back: each shows its step alone, moves the current mark and the count, and focuses its title", async () => {
    await open();
    addTeamAtClub();
    // The first step's footer: Cancel and Next, with nothing under it.
    expect(footer()).toEqual(["Cancel", "Next"]);
    expect(underFooter()).toBeNull();
    fill("Team name", "Riverside U9");
    CREATE_PAGES.slice(1).forEach((title, i) => {
      next();
      expect(shownSteps()).toContain(firstOf(title));
      expect(currentStep()).toEqual([`${i + 2}. ${title}=step`]);
      expect(screen.getByText(`Step ${i + 2} of 5`)).toBeTruthy();
      expect(document.activeElement).toBe(heading(firstOf(title)));
      // Later steps go Back in the footer, with Cancel as a link under it.
      expect(footer()).toEqual(title === "Check and create" ? ["Back", "Create team"] : ["Back", "Next"]);
      expect(within(underFooter()).getByRole("button", { name: "Cancel" })).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(button("Create team").disabled).toBe(false);
    [...CREATE_PAGES].reverse().slice(1).forEach((title) => {
      back();
      const at = CREATE_PAGES.indexOf(title) + 1;
      expect(shownSteps()).toContain(firstOf(title));
      expect(currentStep()).toEqual([`${at}. ${title}=step`]);
      expect(screen.getByText(`Step ${at} of 5`)).toBeTruthy();
      expect(document.activeElement).toBe(heading(firstOf(title)));
    });
    expect(footer()).toEqual(["Cancel", "Next"]);
    expect(underFooter()).toBeNull();
    expect(screen.getByLabelText("Team name").value).toBe("Riverside U9");
    expect(calls).toEqual([]);
  });

  it("the nav goes straight to any step, before a name is given too; only the Team step waits for one", async () => {
    await open();
    addTeam();
    goTo("Extras");
    expect(shownSteps()).toContain("Extras");
    // Extras is on the Team page, which opens at its top.
    expect(currentStep()).toEqual(["2. Team=step"]);
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    expect(document.activeElement).toBe(heading("Team"));
    goTo("Fixtures");
    expect(screen.queryByText("Give the team a name to go on.")).toBeNull();
    expect(button("Next").disabled).toBe(false);
    goTo("Coaches");
    expect(shownSteps()).toContain("Coaches");
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    goTo("Check and create");
    // Nothing is created without a name: pressing Create says so, with the way back.
    expect(button("Create team").disabled).toBe(false);
    click("Create team");
    expect(screen.getByRole("alert").textContent).toBe("Give the team a name.");
    expect(calls).toEqual([]);
    expect(button("Go to Team")).toBeTruthy();
    back();
    expect(shownSteps()).toContain("Training");
    goTo("Team");
    expect(button("Next").disabled).toBe(true);
  });

  it("Cancel under the footer closes the form from any later step, and nothing is sent", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    next();
    // One Cancel, under the footer.
    expect(screen.getAllByRole("button", { name: "Cancel" })).toHaveLength(1);
    expect(button("Cancel").closest(".adm-foot")).toBeTruthy();
    expect(button("Cancel").className).toContain("adm-link");
    goTo("Check and create");
    fireEvent.click(within(underFooter()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { level: 3, name: "New team" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Steps of the team's setup" })).toBeNull();
    expect(button("Add a team")).toBeTruthy();
    expect(calls).toEqual([]);
  });
});

describe("TeamWizard steps — an edit's parts", () => {
  it("has Team, Coaches, Fixtures and Extras, says Go to rather than a count, and offers Save changes and Cancel on every part", async () => {
    await open();
    editTeam(U8.name);
    expect(screen.getByRole("heading", { level: 3, name: `Edit ${U8.name}` })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Parts of the team's setup" });
    expect(within(nav).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(numbered(EDIT_PAGES));
    expect(allSteps()).toEqual(EDIT_STEPS);
    expect([...document.querySelectorAll("section.adm-step .adm-step-n")].map((n) => n.textContent)).toEqual(["1", "2"]);
    expect(screen.getByText("Go to")).toBeTruthy();
    expect(screen.queryByText(/^Step \d+ of \d+$/)).toBeNull();
    expect(shownSteps()).toContain("Team");
    expect(currentStep()).toEqual(["1. Team=step"]);
    // Team shows first; the others are moved to through the nav, in order and back.
    for (const [i, title] of [...EDIT_PAGES.entries(), [0, "Team"]]) {
      if (title !== "Team" || shownSteps()[0] !== "Team") {
        goTo(title);
        expect(document.activeElement).toBe(heading(title));
      }
      expect(shownSteps()).toContain(title);
      expect(currentStep()).toEqual([`${i + 1}. ${title}=step`]);
      expect(footer()).toEqual(["Save changes", "Cancel"]);
      expect(button("Save changes").disabled).toBe(false);
      expect(underFooter()).toBeNull();
      for (const absent of ["Next", "Back", "Create team"]) expect(screen.queryByRole("button", { name: absent })).toBeNull();
    }
    // Saved from whichever part is showing.
    click("Save changes");
    const body = await sent();
    expect(calls[0].method).toBe("PATCH");
    expect(body.slug).toBe("u8-white");
  });

  it("Save changes waits for a name only, for the site's owner too: no team code is asked or sent; the name note is a new team's only", async () => {
    await open();
    editTeam(U8.name);
    fill("Team name", "  ");
    // Never greyed out: pressed, it says what is missing and where.
    expect(button("Save changes").disabled).toBe(false);
    expect(screen.queryByText("Give the team a name to go on.")).toBeNull();
    goTo("Fixtures");
    click("Save changes");
    expect(screen.getByRole("alert").textContent).toBe("Give the team a name.");
    expect(calls).toEqual([]);
    click("Go to Team");
    expect(screen.queryByRole("button", { name: "Go to Team" })).toBeNull();
    fill("Team name", "Olympic FC U8 White");
    goTo("Extras");
    // Site admin has Suggest and the calendar key, and nothing about a code.
    expect(sub("Site admin").queryByLabelText("Team code")).toBeNull();
    expect(sub("Site admin").queryByRole("button", { name: "New code" })).toBeNull();
    expect(document.querySelector(".adm-wizard").textContent).not.toMatch(/team code/i);
    expect(document.querySelector(".adm-wizard").innerHTML).not.toContain("red-kanga-42");
    click("Save changes");
    // The name is as it was: only the slug goes, and never a code.
    expect(await sent()).toEqual({ changedOnly: true, slug: "u8-white" });
  });

  it("a club admin's edit waits for a name only", async () => {
    await openClub();
    editTeam(U8.name);
    expect(button("Save changes").disabled).toBe(false);
    fill("Team name", "");
    click("Save changes");
    expect(screen.getByRole("alert").textContent).toBe("Give the team a name.");
    expect(calls).toEqual([]);
    fill("Team name", "U8 White");
    goTo("Extras");
    click("Save changes");
    expect((await sent()).name).toBe("U8 White");
  });
});

describe("TeamWizard steps — Check and create", () => {
  it("reads back each part in a row, and each row's Change goes to its step, marks it and focuses its title", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Check and create");
    expect(checkRows().map((r) => r.querySelector("dt").textContent)).toEqual(["Team", "Coaches", "Fixtures", "Players", "Training", "Extras"]);
    expect(step("Check and create").getAllByRole("button", { name: /^Change / }).map((b) => b.getAttribute("aria-label")))
      .toEqual(["Change team", "Change coaches", "Change fixtures", "Change players", "Change training", "Change extras"]);
    expect(checked("Team").textContent).toBe(`Riverside U9 · U8Season ${SEASON_YEAR}`);
    expect(SEASON_YEAR).toBe(2027);
    const goesTo = [["team", "Team"], ["coaches", "Coaches"], ["fixtures", "Fixtures"], ["players", "Players and families"], ["training", "Training"], ["extras", "Extras"]];
    for (const [part, title] of goesTo) {
      goTo("Check and create");
      fireEvent.click(step("Check and create").getByRole("button", { name: `Change ${part}` }));
      const at = CREATE_PAGES.indexOf(pageFor(title)) + 1;
      expect(shownSteps()).toContain(title);
      expect(currentStep()).toEqual([`${at}. ${pageFor(title)}=step`]);
      expect(screen.getByText(`Step ${at} of 5`)).toBeTruthy();
      expect(document.activeElement).toBe(heading(title));
    }
    // A change made there is read back on the way to creating.
    goTo("Team");
    fireEvent.click(within(screen.getByRole("group", { name: "Age group" })).getByRole("button", { name: "U9" }));
    fill("Division", "Kangaroos K1");
    goTo("Check and create");
    expect(checked("Team").textContent).toBe("Riverside U9 · U9 · Kangaroos K1Season 2027");
  });

  it("warns while no coach has an email; a row with no name or a bad email is no login, and the extra coach logins count once each", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    const warning = "No coach with an email yet, so nobody can sign in to run the team.";
    const coaches = () => checked("Coaches");
    goTo("Check and create");
    expect(coaches().querySelector(".warn-text").textContent.trim()).toBe(warning);
    // A warning, not a stop: the team can still be created.
    expect(button("Create team").disabled).toBe(false);
    goTo("Coaches");
    fill("Head coach email", "dee@a.com"); // no name yet: the row isn't kept
    fill("Assistant coach name", "Sam");
    fill("Assistant coach email", "sam-at-x"); // not an email
    goTo("Check and create");
    expect(coaches().querySelector(".warn-text").textContent.trim()).toBe(warning);
    goTo("Coaches");
    fill("Head coach name", "Dee");
    goTo("Check and create");
    expect(coaches().querySelector(".warn-text")).toBeNull();
    expect(coaches().textContent).toBe("DeeCan sign in with their email.");
    goTo("Coaches");
    unfold("Coach logins not on the staff list");
    fill("Extra coach emails", "DEE@a.com, kit@x.com, nope");
    goTo("Check and create");
    expect(coaches().textContent).toBe("Dee and kit@x.comCan sign in with their emails.");
    expect(step("Check and create").queryByText(warning)).toBeNull();
  });
});

describe("TeamWizard steps — the panel after creating a team", () => {
  it("says who can sign in, the players and families, the training and the fixtures, where everyone signs in, and keeps the team code to itself", async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onTeamsChanged = vi.fn();
    await open({ onTeamsChanged });
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Coaches");
    fill("Head coach name", "Dee");
    fill("Head coach email", "dee@a.com");
    unfold("Coach logins not on the staff list");
    fill("Extra coach emails", "sam@x.com");
    goTo("Fixtures");
    click("Add a competition");
    fill("Competition 1 name", "Winterfest");
    goTo("Players and families");
    fill("Player import", MAJESTRI);
    goTo("Training");
    click("Add training day");
    click("Add training day");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panel.getAttribute("role")).toBe("status");
    expect(document.activeElement).toBe(panel);
    expect(panelLines(panel)).toEqual([
      "2 coaches can sign in now: Dee and sam@x.com.",
      "2 players added, 1 with a parent's email: those families can sign in with it.",
      "2 weekly training sessions on the calendar.",
      // A competition with only a name has no draw to read games from yet.
      "Winterfest isn't connected to its draw yet, so no games come in from it. Add or read the link again with Edit once the draw is published."
    ]);
    expect(panel.textContent).toContain(`Everyone signs in at ${window.location.origin} with their email.`);
    expect(panel.textContent).not.toContain("set up before");
    // No code went with the request, and the one the server made up is shown nowhere, with nothing to copy.
    expect("password" in calls[0].body).toBe(false);
    expect(panel.textContent).not.toMatch(/Team code/);
    expect(document.body.textContent).not.toContain("server-made-77");
    expect(within(panel).getAllByRole("button").map((b) => b.textContent)).toEqual(["Open Riverside U9", "Add another team", "Done"]);
    expect(writeText).not.toHaveBeenCalled();
    // The form is closed, the page told, and the list has the new team.
    expect(screen.queryByRole("heading", { level: 3, name: "New team" })).toBeNull();
    expect(button("Add a team")).toBeTruthy();
    expect(onTeamsChanged).toHaveBeenCalledTimes(1);
    expect([...document.querySelectorAll(".adm-team-name")].map((n) => n.textContent)).toEqual([U8.name, ENV.name, "Riverside U9"]);
  });

  it("one coach, a player with no parent's email, one session and no fixtures are each said plainly", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Coaches");
    fill("Head coach name", "Dee");
    fill("Head coach email", "dee@a.com");
    fill("Assistant coach name", "Sam"); // no email, so no login
    goTo("Players and families");
    fill("Player import", "Spencer, 6, MID, Damien, 0400 000 000, 12/03/2018");
    goTo("Training");
    click("Add training day");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panelLines(panel)).toEqual([
      "1 coach can sign in now: Dee.",
      "1 player added, but none with a parent's email yet, so families can't sign in. The coach can add the emails on the Squad tab.",
      "1 weekly training session on the calendar.",
      "No fixtures yet. Add the draw's link with Edit once it is published."
    ]);
  });

  it("with no coach, players or training it says what to do next, and leaves the training line out", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Fixtures");
    fill("Squadi website link", "https://footballqueensland.com.au/draw/");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panelLines(panel)).toEqual([
      "No coach has an email yet, so nobody can sign in to run the team. Add one with Edit.",
      "No players yet. The coach can import the list on the Squad tab, and families then sign in with the email on their child's record.",
      // A link to the draw's web page only: families can open it, but no games come from it.
      "The main league isn't connected to its draw yet, so no games come in from it. Add or read the link again with Edit once the draw is published."
    ]);
  });

  it("the code the server makes up is not shown in the panel, to the site's owner or a club admin", async () => {
    for (const scope of ["super", "club"]) {
      calls = [];
      render(<TeamWizard scope={scope} />);
      await screen.findByText(U8.name);
      addTeam();
      fill("Team name", "Riverside U9");
      createTeam();
      const panel = await panelOf("Riverside U9");
      expect("password" in calls[0].body, scope).toBe(false);
      expect(panel.textContent, scope).not.toMatch(/Team code/);
      expect(document.body.textContent, scope).not.toContain("server-made-77");
      expect(within(panel).queryByRole("button", { name: "Copy" })).toBeNull();
      cleanup();
      teams = [U8, ENV];
    }
  });

  it("a team set up before: the panel says its data is back and what was entered here wasn't used, and has no players line", async () => {
    reply = (method, body) => (method === "POST"
      ? { ok: true, json: async () => ({ ok: true, restored: true, team: { slug: "riverside-u9", name: body.name, password: "old-code-12", source: "stored" }, trainingSeeded: 0 }) }
      : null);
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Players and families");
    fill("Player import", MAJESTRI);
    goTo("Training");
    click("Add training day");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panel.textContent).toContain("This team was set up before and its data was kept, so its staff, players, games and settings from then are back.");
    // A new team always carries this year's season, so a team brought back is given it too.
    expect(calls[0].body.season).toEqual({ startISO: `${SEASON_YEAR}-01-01`, endISO: `${SEASON_YEAR}-12-31` });
    expect(panel.textContent).toContain("It has the name and age group, and the season, given here, but the staff, players, training and extras entered here weren't used: change them in the team itself, or with Edit.");
    const lines = panelLines(panel);
    expect(lines.some((l) => /player|families/.test(l))).toBe(false);
    expect(lines.some((l) => /training session/.test(l))).toBe(false);
    expect(panel.textContent).not.toContain("old-code-12");
    expect(panel.textContent).toContain(`Everyone signs in at ${window.location.origin} with their email.`);
    expect(within(panel).getByRole("button", { name: "Open Riverside U9" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("a team set up before: the panel doesn't name the staff entered here as able to sign in, as the server kept the old team's", async () => {
    reply = (method, body) => (method === "POST"
      ? { ok: true, json: async () => ({ ok: true, restored: true, team: { slug: "riverside-u9", name: body.name, password: "old-code-12", source: "stored" }, trainingSeeded: 0 }) }
      : null);
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Coaches");
    fill("Head coach name", "Damien");
    fill("Head coach email", "damien@x.com");
    createTeam();
    const panel = await panelOf("Riverside U9");
    expect(panel.textContent).not.toMatch(/can sign in now: .*Damien/);
  });

  it("Open goes to the new team; Add another team starts afresh; Done puts the panel away", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    createTeam();
    let panel = await panelOf("Riverside U9");
    fireEvent.click(within(panel).getByRole("button", { name: "Open Riverside U9" }));
    expect(document.cookie).toContain("team_slug=riverside-u9");

    fireEvent.click(within(panel).getByRole("button", { name: "Add another team" }));
    expect(screen.queryByText("Riverside U9 is set up")).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "New team" })).toBeTruthy();
    expect(shownSteps()).toEqual(["Club"]);
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(screen.getByLabelText("Team name").value).toBe("");
    expect(screen.getByLabelText("Division").value).toBe("");
    goTo("Extras");
    expect(sub("Site admin").queryByLabelText("Team code")).toBeNull();
    // Closing that form does not bring the panel back.
    fireEvent.click(within(underFooter()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Riverside U9 is set up")).toBeNull();

    addTeam();
    fill("Team name", "Second Team");
    createTeam();
    panel = await panelOf("Second Team");
    fireEvent.click(within(panel).getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Second Team is set up")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(button("Add a team")).toBeTruthy();
  });

  it("opening a team's edit puts the panel away", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    createTeam();
    await panelOf("Riverside U9");
    editTeam(U8.name);
    expect(screen.queryByText("Riverside U9 is set up")).toBeNull();
  });

  it("after an edit: Saved the changes to <name>, the form closes and the page is told; opening a form again puts the message away", async () => {
    const onTeamsChanged = vi.fn();
    await open({ onTeamsChanged });
    editTeam(U8.name);
    fill("Team name", "  Olympic FC U8 Navy ");
    goTo("Coaches");
    click("Save changes");
    const said = await screen.findByText("Saved the changes to Olympic FC U8 Navy.");
    expect(said.closest("[role=status]")).toBeTruthy();
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].body.slug).toBe("u8-white");
    expect(screen.queryByRole("heading", { level: 3, name: /^Edit / })).toBeNull();
    expect(screen.queryByText(/is set up$/)).toBeNull();
    expect(onTeamsChanged).toHaveBeenCalledTimes(1);
    addTeam();
    expect(screen.queryByText("Saved the changes to Olympic FC U8 Navy.")).toBeNull();
  });
});

describe("TeamWizard steps — the club admin and the site's owner", () => {
  it("the list: the site's owner sees each team's source, ID, calendar link and Remove, and a club admin none of them; neither sees a team code", async () => {
    await open();
    const u8 = within(screen.getByText(U8.name).closest(".adm-team"));
    const env = within(screen.getByText(ENV.name).closest(".adm-team"));
    expect(u8.getByText("Created here")).toBeTruthy();
    expect(env.getByText("Set in the environment")).toBeTruthy();
    expect(u8.getByText("u8-white").parentElement.textContent).toBe("Slug u8-white");
    // The team code is not in the row, hidden or otherwise.
    expect(u8.getByText("u8-white").closest(".adm-team-meta").textContent).toBe("Slug u8-whiteCoaches: Dee, coach@a.com");
    expect(screen.queryByRole("button", { name: /team code/ })).toBeNull();
    for (const text of ["••••••", "red-kanga-42", "env-code-1"]) expect(document.body.textContent).not.toContain(text);
    expect(u8.getByRole("button", { name: `Copy the calendar link for ${U8.name}` }).textContent).toBe("Copy calendar link");
    expect(u8.getByRole("button", { name: `Remove ${U8.name}` })).toBeTruthy();
    // Only a team made here can be removed, and only a team with a key offers its calendar.
    expect(env.queryByRole("button", { name: `Remove ${ENV.name}` })).toBeNull();
    expect(env.queryByRole("button", { name: /calendar link/ })).toBeNull();
    cleanup();

    await openClub();
    for (const text of ["Created here", "Set in the environment", "u8-white", "env-team", "••••••"]) expect(screen.queryByText(text)).toBeNull();
    for (const text of ["red-kanga-42", "env-code-1"]) expect(document.body.textContent).not.toContain(text);
    expect(screen.queryByText(/^Slug/)).toBeNull();
    expect(screen.queryByRole("button", { name: /team code/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /calendar link/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    for (const t of [U8, ENV]) {
      expect(button(`Open ${t.name}`)).toBeTruthy();
      expect(button(`Edit ${t.name}`)).toBeTruthy();
    }
  });

  it("a club admin's new team: no ID, no Enter by hand, no Site admin, and a request with no code or Suggest", async () => {
    reply = (method, body) => (method === "POST"
      ? { ok: true, json: async () => ({ ok: true, team: { slug: "riverside-u9", name: body.name, password: "swift-goal-17", source: "stored" } }) }
      : null);
    await openClub();
    addTeam();
    fill("Team name", "Riverside U9");
    expect(screen.queryByText(/permanent ID/)).toBeNull();
    goTo("Coaches");
    fill("Head coach name", "Dee");
    fill("Head coach email", "dee@a.com");
    goTo("Fixtures");
    expect(screen.queryAllByRole("button", { name: /by hand/ })).toEqual([]);
    click("Add a competition");
    expect(step("Fixtures").getByRole("button", { name: "More options for Competition 1" })).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /by hand/ })).toEqual([]);
    // Not just folded away: not there at all.
    for (const label of ["Squadi competition ID", "Squadi division ID", "Squadi team ID", "Competition 1 competition ID", "Competition 1 Dribl fixtures request"]) {
      expect(screen.queryByLabelText(label), label).toBeNull();
    }
    goTo("Extras");
    expect(step("Extras").getAllByRole("heading", { level: 5 }).map((h) => h.textContent))
      .toEqual(["Playing kit", "Duties and features", "What parents see", "On the team's home screen"]);
    expect(screen.queryByText("Site admin")).toBeNull();
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByRole("button", { name: "New code" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Suggest (AI lineup)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rotate calendar key" })).toBeNull();
    createTeam();
    const panel = await panelOf("Riverside U9");
    const body = calls[0].body;
    for (const key of ["password", "suggestCoaches", "coachPin"]) expect(key in body, key).toBe(false);
    expect(body.staff).toEqual([{ role: "Head coach", name: "Dee", mobile: "", email: "dee@a.com" }]);
    expect(panel.textContent).not.toMatch(/Team code/);
    expect(panel.textContent).not.toContain("swift-goal-17");
    expect(panelLines(panel)[0]).toBe("1 coach can sign in now: Dee.");
  });

  it("the site owner's new team: the ID, both Enter by hand folds, and Site admin without a team code; the request carries who has Suggest and no code", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    expect(screen.getByText("riverside-u9").closest(".adm-note").textContent).toBe("Its permanent ID: riverside-u9, or the same with a number on the end if a team with another name has it.");
    goTo("Coaches");
    fill("Head coach name", "Dee");
    fill("Head coach email", "dee@a.com");
    fill("Assistant coach name", "Sam");
    fill("Assistant coach email", "sam@x.com");
    goTo("Fixtures");
    // The folds are there, shut, until opened.
    expect(screen.queryByRole("textbox", { name: "Squadi competition ID" })).toBeNull();
    unfold("Enter by hand: the main league's draw");
    expect(button("Enter by hand: the main league's draw").getAttribute("aria-expanded")).toBe("true");
    for (const label of ["Squadi competition ID", "Squadi division ID", "Squadi team ID"]) expect(screen.getByRole("textbox", { name: label })).toBeTruthy();
    click("Add a competition");
    expect(screen.queryByRole("textbox", { name: "Competition 1 Dribl fixtures request" })).toBeNull();
    unfold("Enter by hand: the draw of Competition 1");
    for (const label of ["Competition 1 competition ID", "Competition 1 division ID", "Competition 1 team ID", "Competition 1 Dribl fixtures request"]) {
      expect(screen.getByRole("textbox", { name: label })).toBeTruthy();
    }
    goTo("Extras");
    expect(step("Extras").getAllByRole("heading", { level: 5 }).map((h) => h.textContent))
      .toEqual(["Playing kit", "Duties and features", "What parents see", "On the team's home screen", "Site admin"]);
    const admin = sub("Site admin");
    expect(admin.getByText("Only the super admin sees this part.")).toBeTruthy();
    expect(admin.queryByLabelText("Team code")).toBeNull();
    expect(admin.queryByRole("button", { name: "New code" })).toBeNull();
    expect(admin.getByText("The calendar key is made automatically.")).toBeTruthy();
    // A new team has no calendar key to rotate yet.
    expect(admin.queryByRole("button", { name: "Rotate calendar key" })).toBeNull();
    // Suggest is the site owner's, here and not among the team's own switches.
    expect(sub("Duties and features").queryByRole("switch", { name: "Suggest (AI lineup)" })).toBeNull();
    const suggest = admin.getByRole("switch", { name: "Suggest (AI lineup)" });
    expect(suggest.getAttribute("aria-checked")).toBe("false");
    expect(admin.queryByRole("group", { name: "Coaches who can use Suggest" })).toBeNull();
    fireEvent.click(suggest);
    const who = within(admin.getByRole("group", { name: "Coaches who can use Suggest" }));
    expect(who.getAllByRole("switch").map((s) => s.getAttribute("aria-label"))).toEqual(["Suggest for Dee", "Suggest for Sam"]);
    fireEvent.click(who.getByRole("switch", { name: "Suggest for Dee" }));
    createTeam();
    const body = await sent();
    expect("password" in body).toBe(false);
    expect(body.suggestCoaches).toEqual(["dee@a.com"]);
    expect(body.features.suggest).toBe(true);
    expect("coachPin" in body).toBe(false);
  });

  it("the site owner's new team with Suggest left off still says who has it: nobody", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    createTeam();
    const body = await sent();
    expect(body.suggestCoaches).toEqual([]);
    expect(body.features.suggest).toBe(false);
    expect("password" in body).toBe(false);
  });

  it("editing: the site's owner sees Rotate calendar key and sends Suggest when changed; a club admin sees neither and sends neither; no one sees or sends the code", async () => {
    await open();
    editTeam(U8.name);
    goTo("Fixtures");
    expect(button("Enter by hand: the main league's draw")).toBeTruthy();
    goTo("Extras");
    expect(sub("Site admin").queryByLabelText("Team code")).toBeNull();
    expect(sub("Site admin").getByRole("button", { name: "Rotate calendar key" })).toBeTruthy();
    expect(sub("Site admin").getByRole("switch", { name: "Suggest for Dee" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sub("Site admin").getByRole("switch", { name: "Suggest for Dee" }));
    click("Save changes");
    let body = await sent();
    expect("password" in body).toBe(false);
    expect(body.suggestCoaches).toEqual([]);
    cleanup();
    calls = [];

    await openClub();
    editTeam(U8.name);
    expect(screen.queryByText(/permanent ID/)).toBeNull();
    goTo("Fixtures");
    expect(screen.queryAllByRole("button", { name: /by hand/ })).toEqual([]);
    goTo("Extras");
    expect(screen.queryByText("Site admin")).toBeNull();
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Rotate calendar key" })).toBeNull();
    expect(screen.queryByRole("switch", { name: /^Suggest/ })).toBeNull();
    goTo("Team");
    fill("Division", "K2 Central");
    click("Save changes");
    body = await sent();
    expect(body).toEqual({ changedOnly: true, slug: "u8-white", division: "K2 Central" });
  });
});

describe("TeamWizard steps — the team list", () => {
  it("No fixtures yet marks a team no games come in for; Draw not connected one with a draw's link nothing was read from; for either admin", async () => {
    teams = [
      { ...U8, slug: "league-only", name: "League Only", competitions: [] },
      { ...U8, slug: "cup-only", name: "Cup Only", squadi: null, competitions: [{ id: "c1", name: "Valley Cup", squadi: { competitionId: "c1", divisionId: "d1", teamId: 5 } }] },
      { ...U8, slug: "dribl-cup", name: "Dribl Cup", squadi: null, competitions: [{ id: "c2", name: "Winter League", dribl: { url: "https://mc-api.dribl.com/api/fixtures?date_range=all&season=S1&competition=C1&league=L1&club=CL1&tenant=T1&timezone=Australia%2FBrisbane" } }] },
      { ...U8, slug: "majestri-cup", name: "Majestri Cup", squadi: null, competitions: [{ id: "c3", name: "Futsal", majestri: { url: "https://olympicfc.majestri.com.au/comp-summary?compID=123", team: "Olympic FC U8" } }] },
      { ...U8, slug: "planned", name: "Planned", squadi: null, competitions: [{ id: "c4", name: "Winterfest" }] },
      // A link kept from a read that failed, or one a club admin's browser couldn't read.
      { ...U8, slug: "unread-league", name: "Unread League", squadi: { competitionId: "", divisionId: "", teamId: 0, link: "https://registration.squadi.com/liveScoreSeasonFixture?organisationKey=o&yearId=8&competitionUniqueKey=c&divisionId=1" }, competitions: [] },
      { ...U8, slug: "unread-cup", name: "Unread Cup", competitions: [{ id: "c5", name: "Winter League", link: "https://winterleague.dribl.com/fixtures?date_range=all&season=AbCdEf1234&competition=1pQrStUv90" }] },
      // A link to any other site is only ever a link.
      { ...U8, slug: "other-site", name: "Other Site", squadi: { competitionId: "", divisionId: "", teamId: 0, link: "https://www.footballqueensland.com.au/draw/" }, competitions: [] },
      { ...U8, slug: "nothing-yet", name: "Nothing Yet", squadi: null, competitions: [] },
      { ...ENV, name: "Env Team" }
    ];
    for (const scope of ["club", "super"]) {
      render(<TeamWizard scope={scope} />);
      await screen.findByText("League Only");
      const pills = (name) => [...screen.getByText(name).closest(".adm-team").querySelectorAll(".adm-pill.warn")].map((p) => p.textContent);
      for (const name of ["League Only", "Cup Only", "Dribl Cup", "Majestri Cup"]) expect(pills(name), `${scope} ${name}`).toEqual([]);
      for (const name of ["Planned", "Other Site", "Nothing Yet", "Env Team"]) expect(pills(name), `${scope} ${name}`).toEqual(["No fixtures yet"]);
      // The main league has its draw, but another competition's link was never read: that one is flagged.
      for (const name of ["Unread League", "Unread Cup"]) expect(pills(name), `${scope} ${name}`).toEqual(["Draw not connected"]);
      cleanup();
    }
  });

  it("Coaches: names the staff with an email in their order, then the coach logins not among them; with none, No coach logins yet", async () => {
    teams = [
      {
        ...U8, slug: "mixed", name: "Mixed",
        staff: [
          { role: "Head coach", name: "Dee", mobile: "", email: "dee@a.com" },
          { role: "Assistant coach", name: "Sam", mobile: "0400", email: "" }, // no email: no login
          { role: "Manager", name: "", mobile: "", email: "ghost@a.com" }, // no name: not a staff row
          { role: "Goalkeeper coach", name: "Kit", mobile: "", email: "kit@a.com" }
        ],
        coachEmails: ["DEE@A.COM", "extra@a.com", "kit@a.com"]
      },
      { ...U8, slug: "emails-only", name: "Emails Only", staff: [], coachEmails: ["a@x.com", "b@x.com"] },
      { ...U8, slug: "no-logins", name: "No Logins", staff: [{ role: "Head coach", name: "Lee", mobile: "0400", email: "" }], coachEmails: [] }
    ];
    render(<TeamWizard />);
    await screen.findByText("Mixed");
    const line = (name) => screen.getByText(name).closest(".adm-team").querySelector(".adm-team-meta").textContent;
    expect(line("Mixed")).toBe("Coaches: Dee, Kit, extra@a.com");
    expect(line("Emails Only")).toBe("Coaches: a@x.com, b@x.com");
    expect(line("No Logins")).toBe("No coach logins yet");
  });

  it("an empty club: Loading first, then No teams yet with what to have to hand and Set up the first team, which comes back when the form is cancelled", async () => {
    teams = [];
    render(<TeamWizard />);
    expect(screen.getByText("Loading…")).toBeTruthy();
    const empty = (await screen.findByText("No teams yet.")).closest(".adm-empty");
    expect(within(empty).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "the team's name and age group",
      "the coaches' names and emails",
      "the link to the team's fixtures on Squadi, Dribl or Majestri, if the draw is out",
      "the player list exported from Majestri, if you have it"
    ]);
    expect(empty.textContent).toContain("Setting one up takes a few minutes. It helps to have these to hand:");
    expect(empty.textContent).toContain("Only the name is needed to start. Everything else can be added later.");
    expect(screen.queryByRole("button", { name: "Add a team" })).toBeNull();
    click("Set up the first team");
    expect(screen.queryByText("No teams yet.")).toBeNull();
    expect(shownSteps()).toEqual(["Club"]);
    click("Cancel");
    expect(screen.getByText("No teams yet.")).toBeTruthy();
    expect(button("Set up the first team")).toBeTruthy();
  });

  it("with teams there is no empty note, and the button is Add a team", async () => {
    await openClub();
    expect(screen.queryByText("No teams yet.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Set up the first team" })).toBeNull();
    expect(button("Add a team")).toBeTruthy();
  });
});

describe("TeamWizard steps — the age group", () => {
  it("one chip is picked at a time, and the note says how a team of that age plays to begin with", async () => {
    await open();
    addTeam();
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    const pressed = () => ages.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
    expect(pressed()).toEqual(["U8"]);
    expect(ageNote()).toBe("U8: 7 a side with a keeper, 2 halves of 20 minutes, to begin with." + AGE_TAIL);
    const plays = {
      U9: "7 a side with a keeper, 2 halves of 20 minutes",
      U10: "9 a side with a keeper, 2 halves of 25 minutes",
      U11: "9 a side with a keeper, 2 halves of 25 minutes",
      U12: "9 a side with a keeper, 2 halves of 30 minutes",
      U13: "11 a side with a keeper, 2 halves of 30 minutes",
      U14: "11 a side with a keeper, 2 halves of 30 minutes",
      U15: "11 a side with a keeper, 2 halves of 40 minutes",
      U16: "11 a side with a keeper, 2 halves of 40 minutes",
      U8: "7 a side with a keeper, 2 halves of 20 minutes"
    };
    for (const [age, words] of Object.entries(plays)) {
      fireEvent.click(ages.getByRole("button", { name: age }));
      expect(pressed()).toEqual([age]);
      expect(ageNote()).toBe(`${age}: ${words}, to begin with.${AGE_TAIL}`);
    }
    // U8 to U16, a chip each (U6 and U7 play in-house, with no draw to find); the old U12+ chip is gone.
    expect(ages.getAllByRole("button").map((b) => b.textContent)).toEqual(["U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16"]);
    expect(ages.queryByRole("button", { name: "U12+" })).toBeNull();
    fireEvent.click(ages.getByRole("button", { name: "U10" }));
    fill("Team name", "Riverside U10");
    createTeam();
    expect((await sent()).ageGroup).toBe("U10");
  });

  it("an edit opens on the team's own age group and its note", async () => {
    await open();
    editTeam(ENV.name);
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getByRole("button", { name: "U9" }).getAttribute("aria-pressed")).toBe("true");
    expect(ageNote()).toBe("U9: 7 a side with a keeper, 2 halves of 20 minutes, to begin with." + AGE_TAIL);
  });

  it("an edit of a team saved as U12+ opens with U12 chosen and its note, and saves it as U12", async () => {
    teams = [U8, { ...ENV, ageGroup: "U12+" }];
    await open();
    editTeam(ENV.name);
    const ages = within(screen.getByRole("group", { name: "Age group" }));
    expect(ages.getByRole("button", { name: "U12" }).getAttribute("aria-pressed")).toBe("true");
    expect(ageNote()).toBe("U12: 9 a side with a keeper, 2 halves of 30 minutes, to begin with." + AGE_TAIL);
    click("Save changes");
    expect((await sent()).ageGroup).toBe("U12");
  });
});

describe("TeamWizard steps — what is checked before saving, and what is said after", () => {
  it("a name with no letters or numbers in it makes no ID: it says so, and the team can't go on or be created", async () => {
    await open();
    addTeam();
    fill("Team name", "!!");
    expect(step("Team").getByText(NAME_MAKES_NO_ID)).toBeTruthy();
    expect(NAME_MAKES_NO_ID).toBe("Give the team a name with at least two letters or numbers (A to Z, 0 to 9) in it.");
    expect(button("Next").disabled).toBe(true);
    goTo("Check and create");
    click("Create team");
    expect(screen.getByRole("alert").textContent).toBe(NAME_MAKES_NO_ID);
    expect(calls).toEqual([]);
    click("Go to Team");
    fill("Team name", "U9 !!");
    expect(step("Team").queryByText(NAME_MAKES_NO_ID)).toBeNull();
    expect(button("Next").disabled).toBe(false);
  });

  it("the season is said and not asked, so there are no dates to get wrong: a new team is created for this year's", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    expect(step("Team").getByText("Season: 2027 (1 January to 31 December).")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Season" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Other dates for the season" })).toBeNull();
    expect(screen.queryByLabelText("Season starts")).toBeNull();
    expect(screen.queryByLabelText("Season finishes")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear the season" })).toBeNull();
    goTo("Check and create");
    expect(checked("Team").textContent).toBe("Riverside U9 · U8Season 2027");
    click("Create team");
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await sent()).season).toEqual({ startISO: "2027-01-01", endISO: "2027-12-31" });
  });

  it("an edit says the team's season and leaves it as it was, whatever year it is", async () => {
    const season = { startISO: `${YEAR - 2}-01-01`, endISO: `${YEAR - 2}-12-31` };
    teams = [{ ...U8, season }, ENV];
    await open();
    editTeam(U8.name);
    expect(step("Team").getByText(`Season: ${YEAR - 2}`)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Season" })).toBeNull();
    click("Save changes");
    // Not sent: the server leaves it as it is.
    expect("season" in (await sent())).toBe(false);
    cleanup();
    calls = [];
    // A team with none follows the calendar year, and is left with none.
    await open();
    editTeam(ENV.name);
    expect(step("Team").getByText("Season: follows the calendar year")).toBeTruthy();
    click("Save changes");
    expect("season" in (await sent())).toBe(false);
  });

  it("up to twenty people on the staff: Add someone else goes at twenty, and more named than that is said and refused before sending", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Coaches");
    for (let n = 0; n < 20; n++) click("Add someone else");
    expect(screen.queryByRole("button", { name: "Add someone else" })).toBeNull();
    expect(step("Coaches").getByText("Up to 20 people. More coaches can sign in with the logins below.")).toBeTruthy();
    const custom = step("Coaches").getAllByLabelText(/^Staff member \d+ name$/);
    expect(custom).toHaveLength(20);
    custom.forEach((el, n) => fireEvent.change(el, { target: { value: `Helper ${n + 1}` } }));
    const TOO_MANY = "A team can have at most 20 staff members. Take some off to save the team.";
    expect(step("Coaches").queryByText(TOO_MANY)).toBeNull();
    fill("Head coach name", "Dee");
    expect(step("Coaches").getByText(TOO_MANY)).toBeTruthy();
    // The server would refuse it: said here first, with the way back to the step.
    goTo("Check and create");
    click("Create team");
    expect(screen.getByRole("alert").textContent).toBe("A team can have at most 20 staff members.");
    expect(button("Go to Coaches")).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it("up to seven training days, and a day with no start time is said not to be kept and left out of the last step", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Training");
    for (let n = 0; n < 7; n++) click("Add training day");
    expect(screen.queryByRole("button", { name: "Add training day" })).toBeNull();
    expect(step("Training").getByText("Up to 7 training days.")).toBeTruthy();
    expect(step("Training").queryByText("A training day with no start time isn't kept.")).toBeNull();
    fill("Training 1 starts", "");
    expect(step("Training").getByText("A training day with no start time isn't kept.")).toBeTruthy();
    goTo("Check and create");
    expect(checked("Training").querySelectorAll(".line")).toHaveLength(6);
    click("Create team");
    // Sent as shown: the day with no start time is left out.
    expect((await sent()).training).toHaveLength(6);
  });

  it("a refusal the server says belongs to a step offers the way to it", async () => {
    reply = (method) => (method === "POST" ? { ok: false, status: 400, json: async () => ({ error: "Give the team a calendar key of 32 letters and numbers.", at: "extras" }) } : null);
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("Give the team a calendar key of 32 letters and numbers.");
    click("Go to Extras");
    expect(shownSteps()).toContain("Extras");
    expect(screen.queryByRole("button", { name: "Go to Extras" })).toBeNull();
  });

  it("a refusal naming no step, or one this form doesn't have, offers no way anywhere", async () => {
    reply = (method) => (method === "POST" ? { ok: false, status: 409, json: async () => ({ error: "A team called that is already set up.", at: "nowhere" }) } : null);
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    createTeam();
    expect((await screen.findByRole("alert")).textContent).toBe("A team called that is already set up.");
    expect(screen.queryByRole("button", { name: /^Go to / })).toBeNull();
  });

  it("the panel says games come in when the main league's draw is there, and names a competition still to connect", async () => {
    await open();
    addTeam();
    fill("Team name", "Riverside U9");
    goTo("Fixtures");
    unfold("Enter by hand: the main league's draw");
    fill("Squadi competition ID", "1439");
    fill("Squadi division ID", "10661");
    fill("Squadi team ID", "110013");
    click("Add a competition");
    fill("Competition 1 name", "Winterfest");
    goTo("Check and create");
    expect(checked("Fixtures").textContent).toBe("Main league linkedAlso WinterfestNo games come in from Winterfest until its draw is connected.");
    click("Create team");
    const panel = await panelOf("Riverside U9");
    expect(panelLines(panel).at(-1)).toBe("Games come in from the draw once the team is opened. Winterfest isn't connected to its draw yet, so no games come in from it.");
  });

  it("an edit's Saved line takes the focus, and goes when the team is removed; so does the panel of a team just made", async () => {
    await open();
    editTeam(U8.name);
    click("Save changes");
    const saved = (await screen.findByText(`Saved the changes to ${U8.name}.`)).closest(".adm-done");
    await waitFor(() => expect(document.activeElement).toBe(saved));
    click(`Remove ${U8.name}`);
    await waitFor(() => expect(screen.queryByText(`Saved the changes to ${U8.name}.`)).toBeNull());
    addTeam();
    fill("Team name", "Riverside U9");
    createTeam();
    await panelOf("Riverside U9");
    click("Remove Riverside U9");
    await waitFor(() => expect(screen.queryByText("Riverside U9 is set up")).toBeNull());
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.body.slug)).toEqual(["u8-white", "riverside-u9"]);
  });
});

describe("TeamWizard — opened at a team's step from the address", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("?edit=<slug>&step=coaches opens that team's form at Coaches and clears the address", async () => {
    window.history.replaceState(null, "", `/admin?edit=${U8.slug}&step=coaches`);
    await open();
    expect(await screen.findByRole("heading", { name: `Edit ${U8.name}` })).toBeTruthy();
    expect(document.querySelector('.adm-steps button[aria-current="step"] .t').textContent).toBe("Team");
    expect(shownSteps()).toContain("Coaches");
    expect(window.location.search).toBe("");
  });

  it("an unknown team or step is left alone: no form, or the form at its first step", async () => {
    window.history.replaceState(null, "", "/admin?edit=nobody&step=coaches");
    await open();
    expect(screen.queryByRole("heading", { name: /^Edit / })).toBeNull();
    cleanup();
    window.history.replaceState(null, "", `/admin?section=teams&edit=${U8.slug}&step=players`);
    await open();
    expect(await screen.findByRole("heading", { name: `Edit ${U8.name}` })).toBeTruthy();
    expect(document.querySelector('.adm-steps button[aria-current="step"] .t').textContent).toBe("Team");
    expect(window.location.search).toBe("?section=teams");
  });
});

describe("TeamWizard — a club admin who runs one club", () => {
  it("a new team's club is theirs and can't be changed; an every-club admin still picks one", async () => {
    const fetchWas = global.fetch;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const r = await fetchWas(url, opts);
      if ((opts.method || "GET") !== "GET" || /[?&]logo=/.test(String(url))) return r;
      return { ok: true, json: async () => ({ ...(await r.json()), club: "Riverside FC" }) };
    });
    await openClub();
    addTeam();
    const club = await screen.findByLabelText("Club");
    expect(club.value).toBe("Riverside FC");
    expect(club.readOnly).toBe(true);
    expect(screen.getByText("The club you run. Every team you set up is in it.")).toBeTruthy();
    cleanup();

    global.fetch = fetchWas;
    await openClub();
    addTeamAtClub();
    const free = await screen.findByRole("combobox", { name: "Club" });
    expect(free.value).toBe("");
    expect(free.readOnly).toBe(false);
  });
});

describe("TeamWizard — one team's fixtures on their own (a team's Settings)", () => {
  const openOnly = async (slug = U8.slug) => {
    render(<TeamWizard scope="coach" only={slug} onlySteps={["fixtures"]} heading="Where fixtures come from" />);
    await screen.findByRole("heading", { name: "Where fixtures come from" });
  };

  it("shows that team's Fixtures step alone: no list of teams, nothing to add, no other steps", async () => {
    await openOnly();
    expect(await screen.findByRole("heading", { level: 4, name: "Fixtures" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a team" })).toBeNull();
    expect(screen.queryByRole("button", { name: `Open ${U8.name}` })).toBeNull();
    expect(screen.queryByRole("heading", { name: `Edit ${U8.name}` })).toBeNull();
    expect(document.querySelector(".adm-stepnav").hidden).toBe(true);
    expect(screen.getByRole("button", { name: "Undo changes" })).toBeTruthy();
  });

  it("offers Squadi with the academy competition already chosen, and shows what it is handed underneath", async () => {
    render(<TeamWizard scope="coach" only={U8.slug} onlySteps={["fixtures"]} heading="League and fixtures" footer={<a href="/league">League page</a>} />);
    const opener = await screen.findByRole("button", { name: "Find your team on Squadi" });
    if (opener.getAttribute("aria-expanded") !== "true") fireEvent.click(opener);
    const find = await screen.findByRole("link", { name: /FQ Academy Leagues U9 - U12, 2027/ });
    const u = new URL(find.getAttribute("href"));
    expect(u.hostname).toBe("registration.squadi.com");
    expect(u.searchParams.get("competitionUniqueKey")).toBe("51b128e2-c6ac-4416-8ae6-dc59504cdaf2");
    expect(find.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: /Kangaroos or another competition/ }).getAttribute("href")).toBe("https://registration.squadi.com/liveScoreSeasonFixture");
    expect(screen.getByRole("link", { name: "League page" }).getAttribute("href")).toBe("/league");
  });

  it("confirms how the main league's games are played, with the draw they belong to, and sends only that", async () => {
    await openOnly();
    fireEvent.click(await screen.findByRole("button", { name: "Change how the main league is played" }));
    fireEvent.click(within(screen.getByRole("group", { name: "the main league: players a side" })).getByRole("button", { name: "9v9" }));
    fireEvent.click(within(screen.getByRole("group", { name: "the main league: the game is played" })).getByRole("button", { name: "Thirds" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm how the main league is played" }));
    expect(screen.getByText("Confirmed here for this draw. The coach can change it later in Team settings.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(Object.keys(calls[0].body).sort()).toEqual(["changedOnly", "matchFormat", "slug"]);
    expect(calls[0].body.matchFormat).toMatchObject({ playersOnField: 9, hasGK: true, periods: 3 });
  });

  it("a save sends only what changed, says so, and leaves the form open on what is saved", async () => {
    await openOnly();
    fireEvent.change(await screen.findByLabelText("Its name on games"), { target: { value: "FQ Season" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0].method).toBe("PATCH");
    expect(Object.keys(calls[0].body).sort()).toEqual(["changedOnly", "seasonName", "slug"]);
    expect(await screen.findByText(/Saved the changes to/)).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 4, name: "Fixtures" })).toBeTruthy();
  });

  it("a team that isn't in the list, or a list that won't load, is said quietly with a way to try again", async () => {
    await openOnly("not-a-team");
    expect(await screen.findByText(/This couldn't be loaded just now\./)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
