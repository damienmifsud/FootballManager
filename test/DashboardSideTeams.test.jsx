// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import App from "@/components/Dashboard";
import { isoLocal } from "@/lib/dashboardData";
import { withCoach, signInAs, COACH, parentOf } from "./helpers/coachFetch";

// One squad, two games on the day: a hand-entered game is given a team, the
// coaches pick who plays in which (each their own, seeing the other's), and a
// family sees their child's team once it is shown to them. The real component
// in jsdom, in a file of its own like the other dashboard areas.
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

const daysFromNow = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };
const kids = [
  { id: "p1", name: "Sam Smith", number: 7, position: "FWD", side: "McKay" },
  { id: "p2", name: "Alex Jones", number: 8, position: "MID", side: "McKain" },
  { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
];
const staff = [
  { role: "Coach", name: "Kay", mobile: "", email: "coach@example.com", photo: "", side: "McKay" },
  { role: "Coach", name: "Kain", mobile: "", email: "kain@example.com", photo: "", side: "McKain" }
];
const g = (id, side, over = {}) => ({ id, round: id === "a" ? 1 : 2, ...(side ? { side } : {}), status: "upcoming", dateISO: daysFromNow(5), time: "09:00", opponent: "Lions FC", homeAway: "H", venue: "Perry Park – Field 1", manual: true, availability: {}, goals: [], assists: [], notes: "", ...over });
const makeData = (over = {}) => ({
  team: { name: "U9 Academy", division: "", ageGroup: "U9", coachPin: "", sides: ["McKay", "McKain"], staff },
  players: kids, fixtures: [g("a", "McKay", { availability: { p1: { status: "in" }, p2: { status: "out", reason: "Away" } } }), g("b", "McKain", { time: "09:40", venue: "Perry Park – Field 2", availability: { p1: { status: "in" }, p2: { status: "out", reason: "Away" } } })],
  sessions: [], isSample: false, ...over
});

let storage, teamSaves;
beforeEach(() => {
  storage = { get: vi.fn(), set: vi.fn().mockResolvedValue({ ok: true }) };
  window.storage = storage;
  teamSaves = [];
  vi.stubGlobal("fetch", withCoach(vi.fn()));
  fetch.mockImplementation((url, init) => {
    if (String(url).includes("/api/side-team")) {
      const body = JSON.parse(init.body);
      teamSaves.push(body);
      return Promise.resolve({ ok: true, json: async () => ({ ok: true, fixtureId: body.fixtureId, playerIds: body.playerIds.length ? body.playerIds : null, published: !!body.published && body.playerIds.length > 0 }) });
    }
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

const chip = () => screen.getByRole("button", { name: "Viewing as" });
const load = async (data, me, label) => {
  storage.get.mockResolvedValue({ value: JSON.stringify(data) });
  render(<App />);
  await screen.findByRole("button", { name: "Viewing as" });
  signInAs(me);
  await waitFor(() => expect(chip().textContent).toBe(label));
};
const sheet = () => within(document.querySelector(".sheet"));
const openSide = (side) => fireEvent.click([...document.querySelectorAll(".nextgame .ng-side")].find((b) => b.querySelector(".sidetag").textContent === side));
const teamRow = (side) => screen.getByRole("button", { name: new RegExp(`^${side}: .*(Pick|See) the team$`) });
const saved = () => JSON.parse(storage.set.mock.calls.at(-1)[1]);

describe("picking a paired round's teams", () => {
  it("a coach picks their own team from the usual players, saves it shown to families, and only reads the other team", async () => {
    await load(makeData(), COACH, "Coach");
    openSide("McKay");
    expect(teamRow("McKay").textContent).toContain("Not picked yet");
    fireEvent.click(teamRow("McKay"));
    // Sam is usually McKay and is in; Alex replied Out; Milo has no usual team.
    const on = (name) => sheet().getByRole("switch", { name: `${name} in McKay` }).getAttribute("aria-checked") === "true";
    expect([on("Sam Smith"), on("Alex Jones"), on("Milo Park")]).toEqual([true, false, false]);
    expect(sheet().getByText(/Started from the players whose usual team is McKay/)).toBeTruthy();
    expect(sheet().getByText("1 picked · 1 not in a team yet")).toBeTruthy();
    fireEvent.click(sheet().getByRole("switch", { name: "Milo Park in McKay" }));
    fireEvent.click(sheet().getByRole("switch", { name: "Show families the McKay team" }));
    fireEvent.click(sheet().getByRole("button", { name: "Save McKay" }));
    await waitFor(() => expect(teamSaves).toEqual([{ fixtureId: "a", playerIds: ["p1", "p3"], published: true }]));
    await waitFor(() => expect(teamRow("McKay").textContent).toContain("2 players · shown to families"));
    // Nothing of it goes through the whole-document save.
    expect(storage.set).not.toHaveBeenCalled();

    // McKain is its own coach's: the same list to read, and nothing to switch or save.
    expect(teamRow("McKain").getAttribute("aria-label")).toMatch(/See the team$/);
    fireEvent.click(teamRow("McKain"));
    expect(sheet().getByText("McKain is picked by its own coach. You can see it here.")).toBeTruthy();
    expect(sheet().queryByRole("switch")).toBeNull();
    expect(sheet().queryByRole("button", { name: "Save McKain" })).toBeNull();
    expect(sheet().getByText(/In · in McKay/)).toBeTruthy();
  });

  it("a family sees their child's team, kick-off and field once it is shown", async () => {
    const data = makeData();
    data.fixtures[1] = { ...data.fixtures[1], sidePlayers: ["p2", "p3"], sidePublished: true };
    await load(data, parentOf(["p3"], ["Milo Park"]), "Parent of Milo");
    openSide("McKay");
    expect(screen.getByText("Milo is in McKain")).toBeTruthy();
    expect(screen.getByText("09:40 · Perry Park – Field 2")).toBeTruthy();
  });

  it("a family sees no team before it is shown to them", async () => {
    await load(makeData(), parentOf(["p3"], ["Milo Park"]), "Parent of Milo");
    openSide("McKay");
    expect(screen.queryByText(/Milo is in/)).toBeNull();
  });
});

describe("a hand-entered game and its team", () => {
  it("giving a whole-squad game a team adds the other team's game beside it, with the replies already given", async () => {
    const lone = g("a", "", { availability: { p1: { status: "in" }, p2: { status: "out", reason: "Away" } } });
    await load(makeData({ fixtures: [lone] }), COACH, "Coach");
    fireEvent.click(document.querySelector(".nextgame .softpill"));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const team = within(sheet().getByRole("group", { name: "Team" }));
    expect(team.getByRole("button", { name: "Whole squad" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(team.getByRole("button", { name: "McKay" }));
    expect(sheet().getByRole("switch", { name: "Add the McKain game too" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sheet().getByRole("button", { name: "Save fixture" }));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const fixtures = saved().fixtures;
    expect(fixtures.map((f) => f.side)).toEqual(["McKay", "McKain"]);
    expect(fixtures[1]).toMatchObject({ opponent: "Lions FC", dateISO: lone.dateISO, time: "09:00", venue: lone.venue, manual: true, availability: lone.availability });
    expect(fixtures[1].id).not.toBe("a");
    // Now a pair: Home names both.
    await waitFor(() => expect([...document.querySelectorAll(".sidetag")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["McKay", "McKain"])));
  });

  it("a team with one side only has no Team choice", async () => {
    const data = makeData({ fixtures: [g("a", "")] });
    delete data.team.sides;
    await load(data, COACH, "Coach");
    fireEvent.click(document.querySelector(".nextgame .softpill"));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(sheet().queryByRole("group", { name: "Team" })).toBeNull();
  });
});
