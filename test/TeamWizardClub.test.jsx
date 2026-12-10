// @vitest-environment jsdom
import { pageFor } from "./helpers/wizardPages";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import TeamWizard from "@/components/TeamWizard";

// The club question in team setup, and what follows from it: the clubs
// offered as the admin types, a club typed that isn't listed, the name
// suggested for a new team, the kit colours filled in from the club and
// picked by hand, when the Team logo part of Extras is left out, what is
// sent on create and on edit, and what the last check reads back.
// Everyone below is made up.
const U8 = {
  slug: "u8-white", name: "Olympic FC U8 White", ageGroup: "U8", password: "red-kanga-42", calendarKey: "abc123",
  coachEmails: ["coach@a.com"], source: "stored", squadi: null, competitions: [], strip: "Red", club: "", kit: {},
  staff: [], hasLogo: false
};
const CITY = { ...U8, slug: "city-u10", name: "City U10 Stars", ageGroup: "U10", club: "brisbane-city", kit: { home: "sky", away: "navy" } };
const GAP = { ...U8, slug: "gap-u9", name: "The Gap U9", ageGroup: "U9", club: "the-gap", kit: { home: "yellow", away: "pink" } };
const OWN = { ...CITY, slug: "own-u10", name: "City U10 Own", hasLogo: true };

let teams;
let calls; // { method, body } for every non-GET request
beforeEach(() => {
  teams = [U8, CITY, GAP, OWN];
  calls = [];
  global.fetch = vi.fn(async (url, opts = {}) => {
    if (!String(url).includes("/api/teams")) throw new Error("unexpected fetch " + url);
    const method = opts.method || "GET";
    if (method === "GET") {
      if (/[?&]logo=/.test(String(url))) return { ok: true, json: async () => ({ logo: "data:image/png;base64,own" }) };
      return { ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) };
    }
    const body = JSON.parse(opts.body);
    calls.push({ method, body });
    if (method === "POST") return { ok: true, json: async () => ({ ok: true, team: { slug: "new-team", name: body.name, source: "stored", coachEmails: [] }, playersImported: 0, trainingSeeded: 0 }) };
    return { ok: true, json: async () => ({ ok: true }) };
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = async (props = {}) => {
  render(<TeamWizard scope="super" {...props} />);
  await screen.findByText(U8.name);
};
// A new team's form opens on its Club page, with the team on the next: what
// either holds is pressed from here whichever is showing (`hidden`).
const click = (name) => fireEvent.click(screen.getByRole("button", { name, hidden: true }));
const addTeam = () => click("Add a team");
const editTeam = (name) => click(`Edit ${name}`);
const goTo = (title) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^\\d+\\. ${pageFor(title)}$`) }));
// Every step stays drawn while another shows, so what a step holds can be
// read from here without going to it (`hidden`); it is only pressed once shown.
const heading = (title) => screen.getByRole("heading", { level: 4, name: title, hidden: true });
const step = (title) => within(heading(title).closest(".adm-step"));
// The parts of Extras, and with them the Club page's Team logo (a new team's is asked there).
const clubStep = () => screen.queryByRole("heading", { level: 4, name: "Club", hidden: true })?.closest(".adm-step") || null;
const subs = () => [heading("Extras").closest(".adm-step"), clubStep()].filter(Boolean)
  .flatMap((el) => [...el.querySelectorAll(".adm-sub-t")].map((h) => h.textContent)).filter((t) => t !== "Kit colours");
// Where the kit colours and logo are asked: a new team's Club page, an edit's Extras.
const look = () => within(clubStep() || heading("Extras").closest(".adm-step"));
const sent = async () => { await waitFor(() => expect(calls).toHaveLength(1)); return calls[0].body; };
const clubBox = () => screen.getByRole("combobox", { name: "Club", hidden: true });
const typeClub = (text) => fireEvent.change(clubBox(), { target: { value: text } });
const offered = () => screen.queryAllByRole("option", { hidden: true }).map((o) => o.textContent);
const pickClub = (typed, name) => { typeClub(typed); fireEvent.click(screen.getByRole("option", { name, hidden: true })); };
const nameBox = () => screen.getByLabelText("Team name");
// The colour pressed in a kit's row of swatches, and the "usually wears" chips.
const swatches = (side) => within(screen.getByRole("group", { name: `${side} kit colour`, hidden: true }));
const colourOf = (side) => swatches(side).getAllByRole("button", { hidden: true }).filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.getAttribute("aria-label"));
const paint = (side, colour) => fireEvent.click(swatches(side).getByRole("button", { name: colour, hidden: true }));
const usual = () => within(screen.getByRole("group", { name: "Playing kit", hidden: true })).getAllByRole("button", { hidden: true }).map((b) => b.textContent);
const REGISTER = "From Football Queensland's kit register. Change either if it's wrong.";
const checked = (label) => [...heading("Check and create").closest(".adm-step").querySelectorAll(".adm-check-row")]
  .find((r) => r.querySelector("dt").textContent === label).querySelector("dd").textContent;

describe("TeamWizard club — the first question, with the clubs offered as it is typed", () => {
  it("asks the club first, before the age group, division and team name", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    // The club is the Club page's, the first; the team's own questions follow on the next.
    expect([...clubStep().querySelectorAll(".adm-fl")].map((l) => l.textContent)[0]).toBe("Club");
    const team = heading("Team").closest(".adm-step");
    expect([...team.querySelectorAll(".adm-fl")].map((l) => l.textContent)).toEqual(["Age group", "Division", "Team name"]);
    expect(document.activeElement).toBe(clubBox());
    expect(clubBox().getAttribute("aria-expanded")).toBe("false");
    expect(offered()).toEqual([]);
    expect(step("Club").getByText("Pick the club from the list as you type. A club that isn't listed can be typed in full.")).toBeTruthy();
  });

  it("offers the clubs that match what is typed, and takes the one picked", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    typeClub("bris");
    expect(offered()).toEqual(["Brisbane City FC", "Brisbane Strikers"]);
    expect(clubBox().getAttribute("aria-expanded")).toBe("true");
    expect(clubBox().getAttribute("aria-controls")).toBe(screen.getByRole("listbox", { name: "Clubs" }).id);
    fireEvent.click(screen.getByRole("option", { name: "Brisbane City FC" }));
    expect(clubBox().value).toBe("Brisbane City FC");
    expect(offered()).toEqual([]);
    expect(clubBox().getAttribute("aria-expanded")).toBe("false");
    // Its crest is built in: shown beside its name, and the team will show it.
    expect(document.querySelector("img.adm-clubcrest").getAttribute("src")).toBe("/crests/brisbane-city.png");
    expect(document.querySelector(".adm-clubline").textContent).toBe("Brisbane City FC. The team shows the club's logo.");
  });

  it("can be used from the keyboard: arrows move through the list, Enter takes one, Escape closes it", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    typeClub("bris");
    const marked = () => screen.getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.textContent);
    expect(marked()).toEqual([]);
    fireEvent.keyDown(clubBox(), { key: "ArrowDown" });
    expect(marked()).toEqual(["Brisbane City FC"]);
    expect(clubBox().getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "Brisbane City FC" }).id);
    fireEvent.keyDown(clubBox(), { key: "ArrowDown" });
    expect(marked()).toEqual(["Brisbane Strikers"]);
    fireEvent.keyDown(clubBox(), { key: "ArrowDown" });
    expect(marked()).toEqual(["Brisbane City FC"]);
    fireEvent.keyDown(clubBox(), { key: "ArrowUp" });
    expect(marked()).toEqual(["Brisbane Strikers"]);
    fireEvent.keyDown(clubBox(), { key: "Enter" });
    expect(clubBox().value).toBe("Brisbane Strikers");
    expect(offered()).toEqual([]);
    typeClub("lions");
    expect(offered()).toEqual(["Lions FC", "Noosa Lions"]);
    fireEvent.keyDown(clubBox(), { key: "Escape" });
    expect(offered()).toEqual([]);
    expect(clubBox().value).toBe("lions");
    // Leaving the box closes the list too.
    typeClub("lion");
    expect(offered()).toHaveLength(2);
    fireEvent.blur(clubBox());
    expect(offered()).toEqual([]);
  });

  it("keeps a club that isn't on the list as it was typed, and says the team shows its initials", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    typeClub("Valley Wanderers");
    expect(offered()).toEqual([]);
    expect(document.querySelector("img.adm-clubcrest")).toBeNull();
    expect(step("Club").getByText("There is no logo for Valley Wanderers built in, so the team shows its initials until a logo is added under Extras.")).toBeTruthy();
    goTo("Check and create");
    click("Create team");
    expect(await sent()).toMatchObject({ club: "Valley Wanderers", name: "Valley Wanderers U8", kit: {} });
  });

  it("takes a listed club typed out in full as that club, and one with no artwork shows its initials", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    typeClub("the gap fc");
    expect(step("Club").getByText("There is no logo for The Gap FC built in, so the team shows its initials until a logo is added under Extras.")).toBeTruthy();
    goTo("Check and create");
    click("Create team");
    expect(await sent()).toMatchObject({ club: "the-gap", kit: { home: "yellow", away: "pink" } });
  });
});

describe("TeamWizard club — a new team's name is suggested until the admin types one", () => {
  it("follows the club, the age group and the division", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    expect(nameBox().value).toBe("");
    pickClub("bris", "Brisbane City FC");
    expect(nameBox().value).toBe("Brisbane City FC U8");
    expect(step("Team").getByText("Suggested from the club, age group and division. Type over it to give the team its own name.")).toBeTruthy();
    click("U10");
    expect(nameBox().value).toBe("Brisbane City FC U10");
    fireEvent.change(screen.getByLabelText("Division"), { target: { value: " FQA2 " } });
    expect(nameBox().value).toBe("Brisbane City FC U10 FQA2");
    // Next is there to press: the suggested name is a name.
    expect(screen.getByRole("button", { name: "Next" }).disabled).toBe(false);
  });

  it("suggests nothing without a club: the age group alone is no name", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    click("U11");
    fireEvent.change(screen.getByLabelText("Division"), { target: { value: "K1" } });
    expect(nameBox().value).toBe("");
    goTo("Team");
    expect(screen.getByRole("button", { name: "Next" }).disabled).toBe(true);
  });

  it("stops following once a name is typed", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    pickClub("bris", "Brisbane City FC");
    fireEvent.change(nameBox(), { target: { value: "City Stars" } });
    expect(step("Team").queryByText(/^Suggested from the club/)).toBeNull();
    click("U12");
    fireEvent.change(screen.getByLabelText("Division"), { target: { value: "FQA1" } });
    pickClub("olym", "Olympic FC");
    expect(nameBox().value).toBe("City Stars");
    goTo("Check and create");
    click("Create team");
    expect(await sent()).toMatchObject({ name: "City Stars", club: "olympic-fc", ageGroup: "U12", division: "FQA1" });
  });

  it("never changes the name of a team being edited", async () => {
    await open();
    editTeam(U8.name);
    expect(clubBox().value).toBe("");
    pickClub("bris", "Brisbane City FC");
    click("U10");
    fireEvent.change(screen.getByLabelText("Division"), { target: { value: "FQA2" } });
    expect(nameBox().value).toBe(U8.name);
    click("Save changes");
    // An edit sends only what was changed: the name, unchanged, isn't sent.
    const body = await sent();
    expect(body).toMatchObject({ slug: "u8-white", changedOnly: true, club: "brisbane-city", ageGroup: "U10", division: "FQA2" });
    expect(body).not.toHaveProperty("name");
  });
});

describe("TeamWizard club — what choosing the club finds", () => {
  it("says back the kit colours found for the club, with the pickers folded away until they are wanted", async () => {
    await open();
    addTeam();
    const found = () => step("Club").getByRole("status").textContent;
    expect(found()).toBe("Home kit: redAway kit: blueThe usual colours, until a club is chosen.");
    const fold = step("Club").getByRole("button", { name: "Change the kit colours or logo" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    // A club already on the site is asked no differently: its colours are found the same way.
    pickClub("bris", "Brisbane City FC");
    expect(found()).toBe("Home kit: sky blueAway kit: navyFound in Football Queensland's kit register.");
    typeClub("Valley Wanderers");
    expect(found()).toBe("Home kit: redAway kit: blueNo colours are on record for this club, so these are the usual ones.");
    fireEvent.click(fold);
    expect(step("Club").getByRole("group", { name: "Home kit colour" })).toBeTruthy();
  });
});

describe("TeamWizard club — home and away kit colours", () => {
  it("a new team with no club has the red home kit and blue away kit, and can be given any colours", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    fireEvent.click(step("Club").getByRole("button", { name: "Change the kit colours or logo" }));
    expect(colourOf("Home")).toEqual(["red"]);
    expect(colourOf("Away")).toEqual(["royal blue"]);
    expect(swatches("Home").getAllByRole("button").map((b) => b.getAttribute("aria-label")))
      .toEqual(["red", "maroon", "orange", "yellow", "green", "dark green", "sky blue", "royal blue", "navy", "purple", "pink", "white", "grey", "black", "brown"]);
    expect(usual()).toEqual(["Home kit (red)", "Away kit (blue)"]);
    expect(look().queryByText(REGISTER)).toBeNull();
    paint("Home", "green");
    paint("Away", "white");
    expect(colourOf("Home")).toEqual(["green"]);
    expect(colourOf("Away")).toEqual(["white"]);
    expect(usual()).toEqual(["Home kit (green)", "Away kit (white)"]);
    expect(look().queryByText(REGISTER)).toBeNull();
  });

  it("fills in the club's colours from the kit register, and says where they came from", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    pickClub("bris", "Brisbane City FC");
    goTo("Extras");
    expect(colourOf("Home")).toEqual(["sky blue"]);
    expect(colourOf("Away")).toEqual(["navy"]);
    expect(usual()).toEqual(["Home kit (sky blue)", "Away kit (navy)"]);
    expect(look().getByText(REGISTER)).toBeTruthy();
    // Another club's colours take their place while none was picked by hand.
    goTo("Team");
    pickClub("olym", "Olympic FC");
    expect(colourOf("Home")).toEqual(["red"]);
    expect(colourOf("Away")).toEqual(["navy"]);
    // A club with only one jersey in the register fills in that one.
    pickClub("ipswich k", "Ipswich Knights");
    expect(colourOf("Home")).toEqual(["green"]);
    expect(colourOf("Away")).toEqual(["royal blue"]);
    // A club the register doesn't have: back to the colours the form began with.
    typeClub("Valley Wanderers");
    expect(colourOf("Home")).toEqual(["red"]);
    expect(colourOf("Away")).toEqual(["royal blue"]);
    expect(look().queryByText(REGISTER)).toBeNull();
  });

  it("never overwrites a colour picked by hand", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    pickClub("bris", "Brisbane City FC");
    goTo("Extras");
    paint("Away", "white");
    expect(look().queryByText(REGISTER)).toBeNull();
    goTo("Team");
    pickClub("olym", "Olympic FC");
    typeClub("Valley Wanderers");
    pickClub("gold coast k", "Gold Coast Knights FC");
    expect(colourOf("Home")).toEqual(["sky blue"]);
    expect(colourOf("Away")).toEqual(["white"]);
    goTo("Check and create");
    click("Create team");
    expect(await sent()).toMatchObject({ club: "gold-coast-knights", kit: { home: "sky", away: "white" } });
  });

  it("warns gently when the home and away kits are the same colour", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    goTo("Extras");
    const SAME = /^The home and away kits are the same colour\./;
    expect(look().queryByText(SAME)).toBeNull();
    paint("Away", "red");
    expect(look().getByText(SAME)).toBeTruthy();
    paint("Away", "maroon");
    expect(look().queryByText(SAME)).toBeNull();
  });

  it("an edited team keeps its saved colours unless the admin changes the club", async () => {
    await open();
    editTeam(GAP.name);
    expect(clubBox().value).toBe("The Gap FC");
    goTo("Extras");
    expect(colourOf("Home")).toEqual(["yellow"]);
    expect(colourOf("Away")).toEqual(["pink"]);
    // Shown as saved, not as something just read from the register.
    expect(look().queryByText(REGISTER)).toBeNull();
    goTo("Team");
    click("U10");
    expect(colourOf("Home")).toEqual(["yellow"]);
    pickClub("bris", "Brisbane City FC");
    expect(colourOf("Home")).toEqual(["sky blue"]);
    expect(colourOf("Away")).toEqual(["navy"]);
    expect(look().getByText(REGISTER)).toBeTruthy();
    // Changed to a club with no colours in the register: the saved ones are back.
    typeClub("Valley Wanderers");
    expect(colourOf("Home")).toEqual(["yellow"]);
    expect(colourOf("Away")).toEqual(["pink"]);
  });
});

describe("TeamWizard club — the Team logo part of Extras", () => {
  it("is there for a new team with no club, and for a club with no crest built in", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    expect(subs()).toContain("Team logo");
    typeClub("the gap fc");
    expect(subs()).toContain("Team logo");
    expect(look().getByText(/With none of its own, the team shows its initials\./)).toBeTruthy();
    // No logo yet, and no artwork for the club: the picker shows the initials, not another club's crest.
    expect(clubStep().querySelector("img.lp-crest")).toBeNull();
    goTo("Team");
    typeClub("Valley Wanderers");
    expect(subs()).toContain("Team logo");
  });

  it("goes away once the club's crest is known, and comes back if the club is changed", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    pickClub("bris", "Brisbane City FC");
    expect(subs()).toEqual(["Playing kit", "Duties and features", "What parents see", "On the team's home screen", "Site admin"]);
    typeClub("");
    expect(subs()).toContain("Team logo");
    fireEvent.change(nameBox(), { target: { value: "Riverside U9" } });
    goTo("Check and create");
    click("Create team");
    const body = await sent();
    expect(body).not.toHaveProperty("logo");
    expect(body.club).toBe("");
  });

  it("goes away for an edited team with no logo of its own whose club has a crest", async () => {
    await open();
    editTeam(CITY.name);
    expect(subs()).toEqual(["Playing kit", "Duties and features", "What parents see", "On the team's home screen", "Site admin"]);
    expect(document.querySelector(".adm-clubline").textContent).toBe("Brisbane City FC. The team shows the club's logo.");
    click("Save changes");
    const body = await sent();
    expect(body).not.toHaveProperty("logo");
    expect(body).not.toHaveProperty("logoFill");
  });

  it("stays for an edited team with a logo of its own, which can still be changed or removed", async () => {
    await open();
    editTeam(OWN.name);
    expect(subs()).toContain("Team logo");
    goTo("Extras");
    const logo = within(screen.getByRole("heading", { level: 5, name: "Team logo" }).closest(".adm-sub"));
    await waitFor(() => expect(logo.getByRole("button", { name: "Remove" })).toBeTruthy());
    expect(document.querySelector(".adm-clubline").textContent).toBe("Brisbane City FC. This team has a logo of its own, which it keeps. Without one it would show the club's logo.");
    fireEvent.click(logo.getByRole("button", { name: "Remove" }));
    // Removed here, the part stays so the change can be seen and undone by choosing another.
    expect(subs()).toContain("Team logo");
    click("Save changes");
    // The club, unchanged, isn't sent: the team keeps the club it has.
    const body = await sent();
    expect(body).toMatchObject({ slug: "own-u10", changedOnly: true, logo: "" });
    expect(body).not.toHaveProperty("club");
  });

  it("stays for an edited team with no club, as it always was", async () => {
    await open();
    editTeam(U8.name);
    expect(subs()).toContain("Team logo");
    goTo("Extras");
    expect(step("Extras").getByText(/With none of its own, the team shows the club's crest\./)).toBeTruthy();
  });
});

describe("TeamWizard club — what is sent, and what the last check reads back", () => {
  it("creating sends the club's key and the kit colours with everything else", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    pickClub("bris", "Brisbane City FC");
    click("U10");
    goTo("Extras");
    click("Away kit (navy)");
    goTo("Check and create");
    expect(checked("Team")).toBe("Brisbane City FC U10 · U10Club: Brisbane City FC, with its logoSeason 2027");
    expect(checked("Extras")).toBe("Away kit (navy)Home kit sky blue, away kit navyFruit duty, Goalkeeper duty, Focus of the week");
    click("Create team");
    const body = await sent();
    expect(calls[0].method).toBe("POST");
    expect(body).toMatchObject({ club: "brisbane-city", kit: { home: "sky", away: "navy" }, strip: "Blue", name: "Brisbane City FC U10", ageGroup: "U10" });
    // What the form keeps for itself is not sent.
    for (const key of ["nameOwn", "kitFrom"]) expect(body).not.toHaveProperty(key);
  });

  it("the last check says a typed club without a logo, and says nothing of a club or colours never chosen", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9" } });
    goTo("Check and create");
    expect(checked("Team")).toBe("Riverside U9 · U8Season 2027");
    expect(checked("Extras")).toBe("Home kit (red)Fruit duty, Goalkeeper duty, Focus of the week");
    goTo("Team");
    typeClub("Valley Wanderers");
    goTo("Check and create");
    expect(checked("Team")).toBe("Riverside U9 · U8Club: Valley WanderersSeason 2027");
  });

  it("editing loads the club and colours from the team list, and a colour changed sends that kit's colour alone", async () => {
    await open();
    editTeam(CITY.name);
    expect(clubBox().value).toBe("Brisbane City FC");
    expect(nameBox().value).toBe(CITY.name);
    goTo("Extras");
    expect(usual()).toEqual(["Home kit (sky blue)", "Away kit (navy)"]);
    paint("Home", "white");
    click("Save changes");
    const body = await sent();
    expect(calls[0].method).toBe("PATCH");
    // Only what was changed is sent: the club, name, strip and away kit are left as they are.
    expect(body).toEqual({ slug: "city-u10", changedOnly: true, kitChanges: { home: "white" } });
  });

  it("a club picked that gives the team its colours sends each kit's colour that changed, with the club", async () => {
    await open();
    editTeam(U8.name);
    pickClub("bris", "Brisbane City FC");
    click("Save changes");
    expect(await sent()).toMatchObject({ slug: "u8-white", changedOnly: true, club: "brisbane-city", kitChanges: { home: "sky", away: "navy" } });
  });

  it("a team set up before clubs were asked for opens with none, and saving changes nothing about it", async () => {
    // As an older list would answer: no club or kit keys at all.
    const { club, kit, ...OLD } = U8;
    teams = [OLD];
    await open();
    editTeam(OLD.name);
    expect(clubBox().value).toBe("");
    expect(step("Team").getByText("Optional. Pick the club from the list as you type. A club that isn't listed can be typed in full.")).toBeTruthy();
    // The cursor is in the name, as before: the club is not asked of it.
    expect(document.activeElement).toBe(nameBox());
    goTo("Extras");
    expect(usual()).toEqual(["Home kit (red)", "Away kit (blue)"]);
    click("Save changes");
    // Nothing was changed, so nothing is sent but the team and that it's an edit.
    expect(await sent()).toEqual({ slug: "u8-white", changedOnly: true });
  });
});

describe("TeamWizard club — leaving the form asks first only when something was changed", () => {
  it("a new form left untouched closes without asking; one with a club typed asks", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    click("Cancel");
    expect(window.confirm).not.toHaveBeenCalled();
    addTeam();
    pickClub("bris", "Brisbane City FC");
    click("Cancel");
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(window.confirm.mock.calls[0][0]).toContain("Discard the new team you started (Brisbane City FC U8)?");
  });

  it("a club typed and then emptied again leaves the new form as it opened", async () => {
    teams = [U8]; // no club is on the site yet, so the club's own questions are asked
    await open();
    addTeam();
    typeClub("Valley");
    typeClub("");
    expect(nameBox().value).toBe("");
    click("Cancel");
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("an edit asks after its club or a kit colour is changed, and not before", async () => {
    await open();
    editTeam(CITY.name);
    click("Cancel");
    expect(window.confirm).not.toHaveBeenCalled();
    editTeam(CITY.name);
    goTo("Extras");
    paint("Away", "white");
    click("Cancel");
    expect(window.confirm).toHaveBeenCalledTimes(1);
    editTeam(CITY.name);
    pickClub("olym", "Olympic FC");
    click("Cancel");
    expect(window.confirm).toHaveBeenCalledTimes(2);
  });
});
