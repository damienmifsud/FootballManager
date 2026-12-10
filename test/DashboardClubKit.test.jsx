// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import App from "@/components/Dashboard";
import { isoLocal } from "@/lib/dashboardData";
import { OUR_CREST } from "@/lib/clubs";
import { withCoach, signInAsCoach, signInAs, COACH } from "./helpers/coachFetch";

// A team's club and the colours of its two kits, on the team hub: the crest
// the team shows as its own follows its club (lib/clubs.js ourCrest), a game's
// kit is named by the team's colour for it, and the coach picks the two
// colours in Team settings. Every name is made up.
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

const daysFromNow = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };
const LOGO = "data:image/png;base64,T1dO";
const game = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(6), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
const makeData = (team = {}, fixtures = [game()]) => ({
  team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", ...team },
  players: [{ id: "p1", name: "Sam Smith", number: 7 }], fixtures, sessions: [], isSample: false
});

let storage;
let settings; // how /api/team-settings answers
beforeEach(() => {
  storage = { get: vi.fn(), set: vi.fn().mockResolvedValue({ ok: true }) };
  window.storage = storage;
  settings = (body) => Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, team: body }) });
  vi.stubGlobal("fetch", withCoach(vi.fn((url, init) => (String(url).includes("/api/team-settings")
    ? settings(init?.body ? JSON.parse(init.body) : {})
    : Promise.resolve({ ok: false, json: async () => ({}) })))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

const waitForLoaded = () => screen.findByRole("button", { name: "Viewing as" });
const load = async (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); await waitForLoaded(); };
const openChip = async () => { fireEvent.click(await waitForLoaded()); return screen.findByText("Viewing as", { selector: ".hs-title" }); };
const toSettings = async () => {
  await waitForLoaded();
  signInAsCoach();
  await waitFor(() => expect(screen.getByRole("button", { name: "Viewing as" }).textContent).toBe("Coach"));
  await openChip();
  fireEvent.click(await screen.findByText("Team settings"));
  // Every group down the page, as the tests below look across them.
  fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
  await screen.findByText("Team details");
  return screen.getByText("Playing kit", { selector: ".label" }).closest(".card");
};
const settingsSent = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/team-settings")).map((c) => JSON.parse(c[1].body));
const headCrest = () => document.querySelector(".head .hcrest");
const homeCrest = () => document.querySelector(".nextgame .mu-side .mu-crest.ours");

describe("the team's own crest follows its club", () => {
  it("a team with no club shows the bundled crest, as it always did", async () => {
    await load(makeData());
    expect(headCrest().getAttribute("src")).toBe(OUR_CREST);
    expect(homeCrest().getAttribute("src")).toBe(OUR_CREST);
  });

  it("a team whose club has artwork shows that club's crest, in the header and beside its name", async () => {
    await load(makeData({ club: "brisbane-city" }));
    expect(headCrest().getAttribute("src")).toBe("/crests/brisbane-city.png");
    expect(homeCrest().getAttribute("src")).toBe("/crests/brisbane-city.png");
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    expect(document.querySelector(".mrow .mr-side.ours img").getAttribute("src")).toBe("/crests/brisbane-city.png");
  });

  it("a team whose club has no artwork shows its initials, never another club's crest", async () => {
    await load(makeData({ club: "the-gap" }));
    expect(headCrest()).toBeNull();
    expect(document.querySelector(".head .hopp.ph").textContent).toBe("TF");
    expect(document.querySelector(".nextgame img.mu-crest.ours")).toBeNull();
    expect(document.querySelector(".nextgame .mu-side .mu-disc").textContent).toBe("TF");
    expect([...document.querySelectorAll("img")].some((i) => i.getAttribute("src") === OUR_CREST && i.closest(".head, .nextgame"))).toBe(false);
  });

  it("the team's own logo comes first; one that won't load gives way to its club's crest", async () => {
    await load(makeData({ club: "brisbane-city", logo: LOGO }));
    expect(headCrest().getAttribute("src")).toBe(LOGO);
    expect(homeCrest().getAttribute("src")).toBe(LOGO);
    fireEvent.error(headCrest());
    expect(headCrest().getAttribute("src")).toBe("/crests/brisbane-city.png");
    fireEvent.error(homeCrest());
    expect(homeCrest().getAttribute("src")).toBe("/crests/brisbane-city.png");
  });

  it("a logo that won't load, on a team whose club has no artwork, gives way to the initials", async () => {
    await load(makeData({ club: "Valley Wanderers", logo: LOGO }));
    fireEvent.error(homeCrest());
    expect(document.querySelector(".nextgame img.mu-crest.ours")).toBeNull();
    expect(document.querySelector(".nextgame .mu-side .mu-disc").textContent).toBe("TF");
  });
});

describe("a game's kit is named by the team's colour for it", () => {
  it("says the home kit's colour, and the away kit's for a game switched to it", async () => {
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "navy" } }));
    expect(document.querySelector(".ng-kit").textContent).toBe("Sky blue kit");
    cleanup();
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "navy" } }, [game({ strip: "Blue" })]));
    expect(document.querySelector(".ng-kit").textContent).toBe("Navy kit");
  });

  it("a team that chose no colours still reads Red kit and Blue kit", async () => {
    await load(makeData({ strip: "Blue" }));
    expect(document.querySelector(".ng-kit").textContent).toBe("Blue kit");
  });
});

describe("Team settings: the colours of the two kits", () => {
  const pressed = (card, side) => within(within(card).getByRole("group", { name: `${side} kit colour` })).getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.getAttribute("aria-label"));
  const paint = (card, side, colour) => fireEvent.click(within(within(card).getByRole("group", { name: `${side} kit colour` })).getByRole("button", { name: colour }));
  const usual = (card) => within(within(card).getByRole("group", { name: "Playing kit" })).getAllByRole("button").map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? " *" : ""}`);

  it("shows red and blue for a team that chose none, with every colour of the palette to pick", async () => {
    await load(makeData({ strip: "Red" }));
    const card = await toSettings();
    expect(usual(card)).toEqual(["Home (red) *", "Away (blue)"]);
    expect(pressed(card, "Home")).toEqual(["red"]);
    expect(pressed(card, "Away")).toEqual(["royal blue"]);
    expect(within(within(card).getByRole("group", { name: "Away kit colour" })).getAllByRole("button")).toHaveLength(15);
  });

  it("saves a colour on its own, only that kit's, and names the kits by them at once", async () => {
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "navy" } }));
    const card = await toSettings();
    expect(usual(card)).toEqual(["Home (sky blue) *", "Away (navy)"]);
    paint(card, "Away", "white");
    await waitFor(() => expect(pressed(card, "Away")).toEqual(["white"]));
    // Only the kit painted: the server puts it over the team's as stored.
    expect(settingsSent()).toEqual([{ kitChanges: { away: "white" } }]);
    expect(storage.set).not.toHaveBeenCalled(); // no whole-document write for this
    expect(usual(card)).toEqual(["Home (sky blue) *", "Away (white)"]);
    expect(within(card).getByText("Games are in the sky blue home kit unless you switch one on its Edit sheet, for a colour clash.")).toBeTruthy();
    // The colour already chosen is not saved again.
    paint(card, "Away", "white");
    expect(settingsSent()).toHaveLength(1);
  });

  it("a first colour for a team with none sends only that side", async () => {
    await load(makeData({ strip: "Red" }));
    const card = await toSettings();
    paint(card, "Home", "green");
    await waitFor(() => expect(pressed(card, "Home")).toEqual(["green"]));
    expect(settingsSent()).toEqual([{ kitChanges: { home: "green" } }]);
    expect(usual(card)).toEqual(["Home (green) *", "Away (blue)"]);
  });

  it("a save that fails puts the colour back and says why", async () => {
    settings = () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "nope" }) });
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "navy" } }));
    const card = await toSettings();
    paint(card, "Home", "pink");
    await waitFor(() => expect(pressed(card, "Home")).toEqual(["sky blue"]));
    expect(usual(card)).toEqual(["Home (sky blue) *", "Away (navy)"]);
  });

  it("two kits painted at once: each answer, or failure, touches only its own kit, whichever comes first", async () => {
    const gates = [];
    settings = (body) => new Promise((resolve) => gates.push({ body, resolve }));
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "navy" } }));
    const card = await toSettings();
    paint(card, "Home", "pink");
    paint(card, "Away", "white");
    await waitFor(() => expect(gates).toHaveLength(2));
    expect(gates.map((g) => g.body)).toEqual([{ kitChanges: { home: "pink" } }, { kitChanges: { away: "white" } }]);
    // The away kit's answer comes first: both kits as stored, the home kit's not saved yet.
    await act(async () => { gates[1].resolve({ ok: true, status: 200, json: async () => ({ ok: true, team: { kit: { home: "sky", away: "white" } } }) }); });
    expect([pressed(card, "Home"), pressed(card, "Away")]).toEqual([["pink"], ["white"]]);
    // Then the home kit's save fails: only the home kit goes back.
    await act(async () => { gates[0].resolve({ ok: false, status: 500, json: async () => ({}) }); });
    await waitFor(() => expect(pressed(card, "Home")).toEqual(["sky blue"]));
    expect(pressed(card, "Away")).toEqual(["white"]);
  });

  it("an answer brings the other kit's colour as stored, another coach's since this page loaded", async () => {
    settings = (body) => Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, team: { kit: { home: body.kitChanges.home, away: "white" } } }) });
    await load(makeData({ strip: "Blue", kit: { home: "sky", away: "navy" } }));
    const card = await toSettings();
    paint(card, "Home", "pink");
    await waitFor(() => expect(pressed(card, "Away")).toEqual(["white"]));
    expect(pressed(card, "Home")).toEqual(["pink"]);
    expect(within(card).getByText("Games are in the white away kit unless you switch one on its Edit sheet, for a colour clash.")).toBeTruthy();
    // Navy can be picked again.
    paint(card, "Away", "navy");
    expect(settingsSent()).toEqual([{ kitChanges: { home: "pink" } }, { kitChanges: { away: "navy" } }]);
  });

  // One kit tapped twice before the first answer: the screen ends on what is stored.
  const twoTaps = async () => {
    const gates = [];
    settings = (body) => new Promise((resolve) => gates.push({ body, resolve }));
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "navy" } }));
    const card = await toSettings();
    paint(card, "Home", "pink");
    paint(card, "Home", "green");
    await waitFor(() => expect(gates).toHaveLength(2));
    expect(pressed(card, "Home")).toEqual(["green"]);
    const ok = (home) => ({ ok: true, status: 200, json: async () => ({ ok: true, team: { kit: { home, away: "navy" } } }) });
    const fail = { ok: false, status: 500, json: async () => ({}) };
    return { card, gates, ok, fail };
  };
  it("one kit tapped twice, both saves failing: back to the colour stored", async () => {
    const { card, gates, fail } = await twoTaps();
    await act(async () => { gates[0].resolve(fail); });
    expect(pressed(card, "Home")).toEqual(["green"]); // the latest still on its way
    await act(async () => { gates[1].resolve(fail); });
    await waitFor(() => expect(pressed(card, "Home")).toEqual(["sky blue"]));
  });
  it("one kit tapped twice, the latest saved and then the first failing: the latest stays", async () => {
    const { card, gates, ok, fail } = await twoTaps();
    await act(async () => { gates[1].resolve(ok("green")); });
    await act(async () => { gates[0].resolve(fail); });
    await act(async () => {});
    expect(pressed(card, "Home")).toEqual(["green"]);
  });
  it("one kit tapped twice, answered out of order: the screen ends on what the last answer says is stored", async () => {
    const { card, gates, ok } = await twoTaps();
    await act(async () => { gates[1].resolve(ok("green")); });
    expect(pressed(card, "Home")).toEqual(["green"]);
    // The first is made after the second on the server, and its answer says so.
    await act(async () => { gates[0].resolve(ok("pink")); });
    await waitFor(() => expect(pressed(card, "Home")).toEqual(["pink"]));
  });

  it("says so, gently, when both kits are the same colour", async () => {
    await load(makeData({ strip: "Red", kit: { home: "sky", away: "sky" } }));
    const card = await toSettings();
    expect(within(card).getByText("The home and away kits are the same colour, so switching kits won't help with a colour clash.")).toBeTruthy();
  });
});

describe("a club that has signed up sets the logo and kit colours", () => {
  it("Team settings keeps which kit the team wears, and has no logo card or colour swatches", async () => {
    await load(makeData({ club: "Riverside FC", kit: { home: "sky" } }));
    await waitForLoaded();
    signInAs({ ...COACH, clubSetsLook: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Viewing as" }).textContent).toBe("Coach"));
    await openChip();
    fireEvent.click(await screen.findByText("Team settings"));
    fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
    const card = (await screen.findByText("Playing kit", { selector: ".label" })).closest(".card");
    expect(within(card).getByRole("group", { name: "Playing kit" })).toBeTruthy();
    expect(within(card).getByText(/The club sets the logo and the kit colours for all its teams\./)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Home kit colour" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save logo" })).toBeNull();
    // A coach who is no admin is not sent to the Club page.
    expect(within(card).queryByRole("link", { name: "Change them in Club" })).toBeNull();
  });
});
