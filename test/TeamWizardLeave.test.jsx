// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import TeamWizard from "@/components/TeamWizard";
import { COMP as MJ_COMP } from "./helpers/majestriPage";

// Leaving the team form in Club admin with changes in it. Edit on another team
// (or on the same team, which starts the form again) and Open (which leaves the
// page) would throw away what has been typed, so they ask first; with nothing
// changed they don't. The team's own logo arriving after the form opens is not
// a change. Cancel is the button for throwing it away, and does not ask.
// Everyone and everything is made up.
const { fitLogo, fileToDataUrl } = vi.hoisted(() => ({ fitLogo: vi.fn(), fileToDataUrl: vi.fn() }));
vi.mock("@/lib/logoFit", () => ({ fitLogo, fileToDataUrl }));
const FITTED = "data:image/png;base64,Zml0dGVk";
const OWN_LOGO = "data:image/png;base64,b3du";

const OTTERS = { slug: "u9-otters", name: "Riverside U9 Otters", ageGroup: "U9", password: "otter-code-1", calendarKey: "k1", coachEmails: [], source: "stored", hasLogo: true };
const ROVERS = { slug: "u10-rovers", name: "Riverside U10 Rovers", ageGroup: "U10", password: "rover-code-2", calendarKey: "k2", coachEmails: [], source: "stored" };
// A team whose season's draw is on Squadi, saved from its link (the list gives the team's id as a number).
const SQ = "https://registration.squadi.com/liveScoreSeasonFixture?organisationKey=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee&yearId=8&competitionUniqueKey=11111111-2222-4333-8444-555555555555&divisionId=20001&teamId=300001";
const HERONS = { slug: "u11-herons", name: "Riverside U11 Herons", ageGroup: "U11", password: "heron-code-3", calendarKey: "k3", coachEmails: [], source: "stored",
  squadi: { competitionId: "777", divisionId: "20001", teamId: 300001, link: SQ },
  // And a competition on Majestri, whose read brings back the competition's teams.
  competitions: [{ id: "cmaj001", name: "Winter Fives", majestri: { url: MJ_COMP, team: "Riverside Rockets", teamId: "7001" }, link: MJ_COMP }] };

let saves, teams, logoAnswer;
beforeEach(() => {
  saves = [];
  teams = [OTTERS, ROVERS, HERONS];
  logoAnswer = () => Promise.resolve({ ok: true, json: async () => ({ logo: OWN_LOGO }) });
  fileToDataUrl.mockImplementation(async () => "data:image/jpeg;base64,cGljdHVyZQ==");
  fitLogo.mockImplementation(async () => FITTED);
  global.fetch = vi.fn((url, opts = {}) => {
    const method = opts.method || "GET";
    if (String(url).includes("/api/feed-link") && JSON.parse(opts.body).link.startsWith(MJ_COMP)) {
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, provider: "majestri", link: MJ_COMP, majestri: { url: MJ_COMP, team: "Riverside Rockets", teamId: "7001" },
        found: { competition: "Winter Fives 2031", division: "Under 9 Mixed", season: "2031", teams: ["Riverside Rockets", "Valley Vipers"], games: 9, ours: "Riverside Rockets", ourGames: 5 } }) });
    }
    if (String(url).includes("/api/feed-link")) {
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, provider: "squadi", link: SQ, squadi: { competitionId: "777", divisionId: "20001", teamId: 300001 },
        found: { competition: "Metro Winter League", division: "Under 11", team: "Riverside FC U11 Herons", games: 3 } }) });
    }
    if (method === "GET") {
      // ?logo=<slug>: the team's own logo, fetched once its form is open.
      if (/[?&]logo=/.test(String(url))) return logoAnswer();
      return Promise.resolve({ ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) });
    }
    const body = JSON.parse(opts.body);
    if (method === "DELETE") { teams = teams.filter((t) => t.slug !== body.slug); return Promise.resolve({ ok: true, json: async () => ({ ok: true }) }); }
    return new Promise((resolve) => saves.push({ body, fail: () => resolve({ ok: false, status: 400, json: async () => ({ error: "Couldn't save that team." }) }) }));
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.cookie = "team_slug=; path=/; max-age=0"; });

const open = async () => { render(<TeamWizard />); await screen.findByText(OTTERS.name); };
const button = (name) => screen.getByRole("button", { name });
const nameBox = () => screen.getByLabelText("Team name");
// Edit the Otters, and wait for their own logo to arrive in the form.
const editOtters = async () => {
  fireEvent.click(button(`Edit ${OTTERS.name}`));
  await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(OWN_LOGO));
};
const asked = () => window.confirm.mock.calls.map((c) => c[0]);

describe("TeamWizard — leaving a form with changes in it", () => {
  it("with nothing changed, Edit on another team opens it without asking, though the team's own logo arrived meanwhile", async () => {
    await open();
    await editOtters();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
    expect(nameBox().value).toBe(ROVERS.name);
  });

  it("with a change, Edit on another team asks first; Cancel keeps the form as typed", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${OTTERS.name}?\n\nOK: discard them and edit ${ROVERS.name}.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(`Edit ${OTTERS.name}`);
  });

  it("OK discards the changes and opens the other team", async () => {
    await open();
    await editOtters();
    fireEvent.click(screen.getByRole("button", { name: "U10" }));
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    expect(nameBox().value).toBe(ROVERS.name);
  });

  it("a change undone is no change: nothing is asked", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.change(nameBox(), { target: { value: OTTERS.name } });
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("a logo chosen in the form is a change", async () => {
    await open();
    await editOtters();
    fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(FITTED));
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    expect(nameBox().value).toBe(OTTERS.name);
  });

  it("Edit on the same team asks before starting again from what is saved", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${OTTERS.name}?\n\nOK: discard them and start again from what is saved.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe(OTTERS.name);
  });

  it("Open asks too: Cancel stays on the form, OK goes to the team", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Open ${ROVERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${OTTERS.name}?\n\nOK: discard them and open ${ROVERS.name}.\nCancel: keep editing.`]);
    expect(document.cookie).not.toContain("team_slug=");
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    fireEvent.click(button(`Open ${ROVERS.name}`));
    expect(document.cookie).toContain(`team_slug=${ROVERS.slug}`);
  });

  it("with no form open, or nothing changed, Open does not ask", async () => {
    await open();
    fireEvent.click(button(`Open ${ROVERS.name}`));
    await editOtters();
    fireEvent.click(button(`Open ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("a new team's form names what would be lost", async () => {
    await open();
    fireEvent.click(button("Add a team"));
    fireEvent.click(button(`Edit ${OTTERS.name}`)); // nothing typed: no question
    expect(asked()).toEqual([]);
    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Add a team"));
    fireEvent.change(nameBox(), { target: { value: "Riverside U8 Kingfishers" } });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    expect(asked()).toEqual([`Discard the new team you started (Riverside U8 Kingfishers)?\n\nOK: discard it and edit ${OTTERS.name}.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe("Riverside U8 Kingfishers");
  });

  it("after a failed save, what was typed is still unsaved, so Edit asks", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(saves).toHaveLength(1));
    await act(async () => { saves[0].fail(); });
    await screen.findByRole("alert");
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
  });

  it("a new logo still on its way counts: Edit asks", async () => {
    const fits = [];
    fitLogo.mockImplementation(() => new Promise((resolve) => fits.push(resolve)));
    await open();
    await editOtters();
    fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(fits).toHaveLength(1));
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    await act(async () => { fits[0](FITTED); });
    expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(FITTED);
  });

  it("starting the same team again drops a logo still on its way, as the question says", async () => {
    const fits = [];
    fitLogo.mockImplementation(() => new Promise((resolve) => fits.push(resolve)));
    await open();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    fireEvent.change(nameBox(), { target: { value: "Riverside U10 Rovers Gold" } });
    fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(fits).toHaveLength(1));
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${ROVERS.name}?\n\nOK: discard them and start again from what is saved.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe(ROVERS.name);
    await act(async () => { fits[0](FITTED); });
    expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).not.toBe(FITTED);
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    expect(asked()).toHaveLength(1); // nothing new to ask about
  });

  it("the team's own logo failing to load is not a change either", async () => {
    logoAnswer = () => Promise.reject(new Error("offline"));
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    await screen.findByText("This team has a logo of its own that couldn't be shown here. Upload or pick one to replace it.");
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("each form opened is compared with how it opened, not with the first", async () => {
    await open();
    await editOtters();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    await editOtters();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("reading a saved link again, with nothing changed, is not a change", async () => {
    await open();
    fireEvent.click(button(`Edit ${HERONS.name}`));
    fireEvent.click(button("Read link for Squadi"));
    await screen.findByText(/3 games found/);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("reading a saved competition's link again, which brings back its teams, is not a change", async () => {
    await open();
    fireEvent.click(button(`Edit ${HERONS.name}`));
    fireEvent.click(button("Read link for Winter Fives"));
    await screen.findByText(/5 games found/);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("removing the team that is open in the form closes its form", async () => {
    await open();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    fireEvent.change(nameBox(), { target: { value: "Riverside U10 Rovers Gold" } });
    fireEvent.click(button(`Remove ${ROVERS.name}`)); // asks twice, as removing always does
    await waitFor(() => expect(screen.queryByLabelText("Team name")).toBeNull());
    expect(screen.queryByText(ROVERS.name)).toBeNull();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    expect(asked()).toHaveLength(2); // the removal's own two questions, nothing about discarding
  });

  it("Cancel throws the changes away without asking", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.click(button("Cancel"));
    expect(asked()).toEqual([]);
    expect(screen.queryByLabelText("Team name")).toBeNull();
  });
});
