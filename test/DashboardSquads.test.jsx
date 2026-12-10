// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import App from "@/components/Dashboard";
import { isoLocal, SQUAD_OUT_OF_DATE } from "@/lib/dashboardData";
import { applySquadChanges } from "@/lib/competitions";
import { joinNames } from "@/lib/hats";
import { withCoach, signInAsCoach } from "./helpers/coachFetch";

// Competition squads in the dashboard: a game in a competition with a picked
// squad (data.competitionSquads) is for those players only, and the coach
// picks the squad in Team settings. These render the real component in jsdom,
// like test/Dashboard.test.jsx; they sit in a file of their own so that file
// is not where every dashboard change meets.
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

// Dates relative to "today" so "next game" and past/upcoming hold whenever the suite runs.
const daysFromNow = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };

const kids = [
  { id: "p1", name: "Sam Smith", number: 7, position: "FWD" },
  { id: "p2", name: "Alex Smith", number: 8, position: "MID" },
  { id: "p3", name: "Milo Park", number: 9, position: "DEF" }
];
const WINTER = { comp: "cwinter", compName: "Winterfest" };
// A season game in five days and a Winterfest game in three: Winterfest is the sooner.
const season = (over = {}) => ({ id: "f7", round: 7, status: "upcoming", dateISO: daysFromNow(5), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {}, ...over });
const winter = (over = {}) => ({ id: "w2", round: 2, status: "upcoming", dateISO: daysFromNow(3), time: "10:30", opponent: "Lions", homeAway: "A", venue: "Lion Park", availability: {}, ...WINTER, ...over });
// Sam and Milo are going to Winterfest; Alex is not.
const SQUAD = { cwinter: ["p1", "p3"] };

function makeData(over = {}) {
  return {
    team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", headCoach: "Byron", assistantCoach: "Dee" },
    players: kids,
    fixtures: [season(), winter()],
    sessions: [],
    competitionSquads: SQUAD,
    isSample: false,
    ...over
  };
}

// /api/me payloads in the hat-picker shape.
const parentOf = (ids, names) => {
  const hat = { role: "parent", playerIds: ids, playerNames: names };
  return {
    mode: "account", email: "mum@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent",
    playerIds: ids, playerNames: names, hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: []
  };
};
const COMPS = [{ id: "cwinter", name: "Winterfest", playerIds: null }, { id: "cprem", name: "Premier Invitational", playerIds: null }];
// The route as a stand-in: the squads as the server has them, each save's
// switches put over them as the route puts them (applySquadChanges, refusing
// switches that put in only players who have left), and the route's answer.
// `stored`: the server's squads, by default the page's own; `team`: the
// players on the team as the server has them (or a function giving them as
// they are when a save lands), by default the page's own.
// What it holds now is on `.squads`.
function squadRoute(data, { stored = data.competitionSquads, team = data.players } = {}) {
  const squads = { ...(stored || {}) };
  const save = (body) => {
    const players = typeof team === "function" ? team() : team;
    const { playerIds, emptied, stale } = applySquadChanges(squads[body.comp], body.changes, players);
    if (stale) return Promise.resolve({ ok: false, status: 409, json: async () => ({ error: SQUAD_OUT_OF_DATE }) });
    if (playerIds === null) delete squads[body.comp]; else squads[body.comp] = playerIds;
    return Promise.resolve({ ok: true, json: async () => ({ ok: true, comp: body.comp, playerIds, onTeam: players.map((p) => p.id), ...(emptied ? { emptied: true } : {}) }) });
  };
  save.squads = squads;
  return save;
}
// A save the route fails, as a server error.
const broken = () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
// A save stand-in that counts the answers the card has read. What a switch
// shows changes at the tap, so a look at what the card says about an answer
// waits for the answer itself (answered), however late it lands.
const counting = (save) => {
  const c = { read: 0 };
  c.save = (body) => save(body).then((res) => ({ ...res, json: async () => { const j = await res.json(); c.read += 1; return j; } }));
  return c;
};
const answered = async (c, n) => { await waitFor(() => expect(c.read).toBe(n)); await act(async () => {}); };

// fetch under test: /api/me answers with `me` (absent: nobody signed
// in); /api/competition-squad lists `comps` and hands a save to `save`.
// Everything else is "not found", as in the other dashboard test files.
function stubFetch({ me = null, comps = null, save = null } = {}) {
  fetch.mockImplementation((url, init) => {
    const u = String(url);
    if (me && u.includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
    if (u.includes("/api/competition-squad")) {
      if (init?.method === "POST") return save ? save(JSON.parse(init.body)) : Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
      if (comps) return Promise.resolve({ ok: true, json: async () => ({ competitions: comps }) });
    }
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
}
const savesSent = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/competition-squad") && c[1]?.method === "POST").map((c) => JSON.parse(c[1].body));

let storage;
beforeEach(() => {
  storage = { get: vi.fn(), set: vi.fn().mockResolvedValue({ ok: true }) };
  window.storage = storage;
  vi.stubGlobal("fetch", withCoach(vi.fn()));
  stubFetch();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

// The header hat chip is only present once data has loaded.
const waitForLoaded = () => screen.findByRole("button", { name: "Viewing as" });
const chip = () => screen.getByRole("button", { name: "Viewing as" });
const expectChip = (label) => waitFor(() => expect(chip().textContent).toBe(label));
const headerTitle = () => document.querySelector(".head .hname")?.textContent;
const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
// A signed-in coach (test/helpers/coachFetch.js).
const enterCoachMode = async () => {
  await waitForLoaded();
  signInAsCoach();
  await expectChip("Coach");
};
const asCoach = async (data) => { await load(data); await enterCoachMode(); };
const asParent = async (data, ids, names) => {
  stubFetch({ me: parentOf(ids, names) });
  await load(data);
  await expectChip(`Parent of ${joinNames(names)}`);
};
const nav = (label) => fireEvent.click(within(screen.getByRole("navigation")).getByText(label));
const cpills = () => [...document.querySelectorAll(".ng-counts .cpill")].map((e) => e.textContent);
const ngLabel = () => document.querySelector(".ng-label").textContent;
const homeReplyRows = () => [...document.querySelectorAll(".ng .replyrow .rr-name, .card .replyrows .rr-name")].map((e) => e.textContent);
const weekRow = (opponent) => [...document.querySelectorAll(".wk-row")].find((r) => r.textContent.includes(opponent));
const weekPills = (opponent) => [...weekRow(opponent).querySelectorAll(".wk-pill")].map((e) => e.textContent);
const resCard = (label) => screen.getByText(label, { selector: ".label" }).closest(".card");
const openGame = async (opponent, title) => {
  nav("Results");
  fireEvent.click([...resCard("Fixtures").querySelectorAll(".mrow")].find((r) => r.textContent.includes(opponent)));
  await waitFor(() => expect(headerTitle()).toBe(title));
};
const squadNote = () => document.querySelector(".squadnote")?.textContent || null;

describe("Competition squads — who a game is for", () => {
  it("home, coach: the next game's counts and its row in the week are over its squad, not the whole team", async () => {
    // Sam (in the squad) is in; Alex's reply was given before the squad was picked and no longer counts.
    await asCoach(makeData({ fixtures: [season(), winter({ availability: { p1: { status: "in" }, p2: { status: "in" } } })] }));
    expect(ngLabel()).toBe("Next game · Winterfest · Round 2 · Away");
    expect(cpills()).toEqual(["1 in", "0 out", "1 no reply"]);
    expect(weekPills("Lions")).toEqual(["1 in · 1 to reply"]);
    // The season game beside it is still for everyone.
    expect(weekPills("Wests")).toEqual(["0 in · 3 to reply"]);
    expect(squadNote()).toBeNull();
  });

  it("with no squad picked, a competition's game is for everyone, as it was", async () => {
    await asCoach(makeData({ competitionSquads: undefined }));
    expect(cpills()).toEqual(["0 in", "0 out", "3 no reply"]);
    expect(weekPills("Lions")).toEqual(["0 in · 3 to reply"]);
    // A squad picked for another competition changes nothing here.
    cleanup();
    await asCoach(makeData({ competitionSquads: { ccup: ["p1"] } }));
    expect(cpills()).toEqual(["0 in", "0 out", "3 no reply"]);
  });

  it("a squad nobody on the team is in any more is everyone again, never no one", async () => {
    await asCoach(makeData({ competitionSquads: { cwinter: ["deleted-1", "deleted-2"] } }));
    expect(cpills()).toEqual(["0 in", "0 out", "3 no reply"]);
    expect(weekPills("Lions")).toEqual(["0 in · 3 to reply"]);
  });

  it("home, a family whose child is in the squad: asked to reply for the competition's game", async () => {
    await asParent(makeData(), ["p1"], ["Sam Smith"]);
    expect(ngLabel()).toBe("Next game · Winterfest · Round 2 · Away");
    expect(homeReplyRows()).toEqual(["Sam S."]);
    expect(screen.getByText("Reply for Sam")).toBeTruthy();
    expect(squadNote()).toBeNull();
    expect(weekPills("Lions")).toEqual(["No reply"]);
  });

  it("home, a family whose child is not in the squad: their next game is the next one their child is part of", async () => {
    await asParent(makeData(), ["p2"], ["Alex Smith"]);
    // Winterfest is sooner, but Alex is not going: the card is about round 7.
    expect(ngLabel()).toBe("Next game · Round 7 · Home");
    expect(homeReplyRows()).toEqual(["Alex S."]);
    expect(squadNote()).toBeNull();
    // The Winterfest game is still on the week's list, with the squad's tally and no reply asked of them.
    expect(weekPills("Lions")).toEqual(["0 in · 2 to reply"]);
    expect(weekPills("Wests")).toEqual(["No reply"]);
  });

  it("home, that family when only the competition's games are left: the game shows, with the reason they are not asked", async () => {
    await asParent(makeData({ fixtures: [winter()] }), ["p2"], ["Alex Smith"]);
    expect(ngLabel()).toBe("Next game · Winterfest · Round 2 · Away");
    expect(homeReplyRows()).toEqual([]);
    expect(cpills()).toEqual(["0 in", "0 out", "2 no reply"]);
    expect(squadNote()).toBe("Alex isn't in the Winterfest squad.");
    expect(document.querySelector(".squadnote").className).toBe("note squadnote");
  });

  it("home, two children with one in the squad: a reply row for that child and a line naming the other", async () => {
    await asParent(makeData(), ["p1", "p2"], ["Sam Smith", "Alex Smith"]);
    expect(ngLabel()).toBe("Next game · Winterfest · Round 2 · Away");
    expect(homeReplyRows()).toEqual(["Sam S."]);
    expect(squadNote()).toBe("Alex isn't in the Winterfest squad.");
    expect(weekPills("Lions")).toEqual(["No reply"]);
    // Neither child in it: both are named.
    cleanup();
    await asParent(makeData({ fixtures: [winter()], competitionSquads: { cwinter: ["p3"] } }), ["p1", "p2"], ["Sam Smith", "Alex Smith"]);
    expect(homeReplyRows()).toEqual([]);
    expect(squadNote()).toBe("Sam and Alex aren't in the Winterfest squad.");
  });

  it("match screen and Who's in: counts, reply rows and the list are the squad's", async () => {
    await asParent(makeData(), ["p1", "p2"], ["Sam Smith", "Alex Smith"]);
    await openGame("Lions", "Winterfest · Round 2");
    expect(document.querySelector(".whosin .wi-count").textContent).toBe("0 in · 0 out · 2 no reply");
    expect([...document.querySelectorAll(".whosin .replyrow .rr-name")].map((e) => e.textContent)).toEqual(["Sam S."]);
    expect(document.querySelector(".whosin .squadnote").textContent).toBe("Alex isn't in the Winterfest squad.");
    fireEvent.click(screen.getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect([...document.querySelectorAll(".av-row .av-name span:first-child")].map((e) => e.textContent)).toEqual(["Sam Smith", "Milo Park"]);
    expect([...document.querySelectorAll(".wi-tile .v")].map((e) => e.textContent)).toEqual(["0", "0", "2"]);
    // Only the child who is on the list can be replied for, and the footer says so.
    expect(document.querySelectorAll(".av-row .rr-btn")).toHaveLength(1);
    expect(document.querySelector(".wi-foot").textContent).toBe("You can reply for Sam. Coaches can reply for anyone.");
  });

  it("match screen, a family with no child in the squad: no reply row, the reason, and the same on Who's in", async () => {
    await asParent(makeData(), ["p2"], ["Alex Smith"]);
    await openGame("Lions", "Winterfest · Round 2");
    expect(document.querySelector(".whosin .replyrow")).toBeNull();
    expect(document.querySelector(".whosin .squadnote").textContent).toBe("Alex isn't in the Winterfest squad.");
    fireEvent.click(screen.getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(document.querySelector(".av-row .rr-btn")).toBeNull();
    expect(document.querySelector(".wi-foot").textContent).toBe("Alex isn't in the Winterfest squad.");
    expect(screen.queryByText(/You can reply for/)).toBeNull();
  });

  it("the season game beside it is untouched: everyone is counted, asked and listed", async () => {
    await asParent(makeData(), ["p2"], ["Alex Smith"]);
    await openGame("Wests", "Round 7");
    expect(document.querySelector(".whosin .wi-count").textContent).toBe("0 in · 0 out · 3 no reply");
    expect([...document.querySelectorAll(".whosin .replyrow .rr-name")].map((e) => e.textContent)).toEqual(["Alex S."]);
    expect(squadNote()).toBeNull();
    fireEvent.click(screen.getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect(document.querySelectorAll(".av-row")).toHaveLength(3);
    expect(document.querySelector(".wi-foot").textContent).toBe("You can reply for Alex. Coaches can reply for anyone.");
  });

  it("who's in, coach: marks replies for the squad only, and the reminder names only them", async () => {
    await asCoach(makeData());
    await openGame("Lions", "Winterfest · Round 2");
    fireEvent.click(screen.getByText("See everyone's replies"));
    await waitFor(() => expect(headerTitle()).toBe("Who's in"));
    expect([...document.querySelectorAll(".av-row .av-name span:first-child")].map((e) => e.textContent)).toEqual(["Sam Smith", "Milo Park"]);
    expect(document.querySelectorAll(".av-row .av-seg")).toHaveLength(2);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    fireEvent.click(screen.getByRole("button", { name: /Nudge|Remind/ }));
    const sent = decodeURIComponent(String(open.mock.calls[0][0]));
    expect(sent).toMatch(/Winterfest · Round 2 vs Lions/);
    expect(sent).toMatch(/Sam and Milo/);
    expect(sent).not.toMatch(/Alex/);
    open.mockRestore();
  });

  it("squad tab, coach: a reply button for the next game only on the players it is for", async () => {
    await asCoach(makeData());
    nav("Squad");
    await screen.findByText("Sam Smith");
    const rows = Object.fromEntries([...document.querySelectorAll(".prow")].map((r) => [r.querySelector(".pr-name b").textContent, !!r.querySelector(".rr-btn")]));
    expect(rows).toEqual({ "Sam Smith": true, "Alex Smith": false, "Milo Park": true });
  });

  it("player screen, coach: the reply for the next game is offered only for a player it is for", async () => {
    await asCoach(makeData());
    nav("Squad");
    fireEvent.click((await screen.findByText("Sam Smith")).closest(".prow"));
    await waitFor(() => expect(headerTitle()).toBe("Sam Smith"));
    expect(document.querySelector(".preply .label").textContent).toMatch(/^Winterfest · Round 2 · /);
    expect(screen.getByText("Is Sam playing?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click((await screen.findByText("Alex Smith")).closest(".prow"));
    await waitFor(() => expect(headerTitle()).toBe("Alex Smith"));
    expect(document.querySelector(".preply")).toBeNull();
    expect(screen.queryByText("Is Alex playing?")).toBeNull();
  });

  it("player screen, a family whose child is not in the squad: asked about the next game their child is part of", async () => {
    await asParent(makeData(), ["p2"], ["Alex Smith"]);
    nav("Squad");
    fireEvent.click((await screen.findByText("Alex Smith")).closest(".prow"));
    await waitFor(() => expect(headerTitle()).toBe("Alex Smith"));
    expect(document.querySelector(".preply .label").textContent).toMatch(/^Round 7 · /);
    expect(screen.getByText("Is Alex playing?")).toBeTruthy();
  });

  it("duty sheet, a family with children in and out of the squad: only those in it are offered, and the fruit is for the squad", async () => {
    await asParent(makeData(), ["p1", "p2", "p3"], ["Sam Smith", "Alex Smith", "Milo Park"]);
    fireEvent.click(await screen.findByRole("button", { name: "Duties" }));
    await screen.findByText(/each week:/);
    const lions = [...document.querySelectorAll(".ducard")].find((c) => c.querySelector(".du-opp").textContent.includes("Lions"));
    fireEvent.click(within(lions).getAllByRole("button", { name: "I'll do it" })[0]);
    const radios = await screen.findByRole("radiogroup", { name: "Whose family" });
    expect(within(radios).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Sam S.'s family", "Milo P.'s family"]);
    expect(screen.getByText(/Half-time fruit for 2 kids/)).toBeTruthy();
  });

  it("duties: a family volunteers only for a game their child is in, and the coach assigns from the squad", async () => {
    await asParent(makeData(), ["p2"], ["Alex Smith"]);
    fireEvent.click(await screen.findByRole("button", { name: "Duties" }));
    await screen.findByText(/each week:/);
    const card = (opponent) => [...document.querySelectorAll(".ducard")].find((c) => c.querySelector(".du-opp").textContent.includes(opponent));
    expect(card("Lions").querySelector(".du-claim")).toBeNull();
    expect(card("Wests").querySelector(".du-claim")).toBeTruthy();
    cleanup();
    stubFetch();
    await asCoach(makeData());
    fireEvent.click(await screen.findByRole("button", { name: "Duties" }));
    await screen.findByText(/each week:/);
    fireEvent.click(card("Lions").querySelector(".du-slot.tap"));
    await waitFor(() => expect(document.querySelector(".ds-list")).toBeTruthy());
    expect([...document.querySelectorAll(".ds-row .ds-name")].map((e) => e.textContent.replace(/'s family$/, ""))).toEqual(["Sam Smith", "Milo Park"]);
  });
});

describe("Settings — competition squads", () => {
  const openSettings = async () => {
    fireEvent.click(chip());
    fireEvent.click(await screen.findByText("Team settings"));
    // Every group down the page, as the tests below look across them.
    fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
    await screen.findByText("Team details");
  };
  const sw = (name) => screen.getByRole("switch", { name });
  const isOn = (name) => sw(name).getAttribute("aria-checked") === "true";
  const everyone = (comp) => `Everyone is in the ${comp} squad`;
  const inSquadSw = (player, comp) => `${player} is in the ${comp} squad`;
  const block = (comp) => screen.getByText(comp, { selector: ".sq-name" }).closest(".sq-comp");
  const meta = (comp) => block(comp).querySelector(".sq-meta").textContent;
  // Who is in Winterfest's squad, as its three switches show it: Sam, Alex, Milo.
  const winterSwitches = () => ["Sam Smith", "Alex Smith", "Milo Park"].map((n) => isOn(inSquadSw(n, "Winterfest")));
  // The lines under a competition with this role (about its last save, and
  // that a write is still waited for), and the way to reload beside them.
  const saidAs = (role, comp) => { const all = within(block(comp)).queryAllByRole(role).map((e) => e.textContent); return all.length ? all.join(" / ") : null; };
  const reload = (comp) => within(block(comp)).queryByRole("link", { name: "Reload" });
  const nothingSaid = (comp) => expect([saidAs("alert", comp), saidAs("status", comp), reload(comp)]).toEqual([null, null, null]);
  // Where the line sits: straight under this row (a player's, or Everyone's with its hint).
  const lineUnder = (row) => { let n = row.nextElementSibling; while (n && !n.matches(".sq-said, .swrow")) n = n.nextElementSibling; return n && n.matches(".sq-said") ? n : null; };
  const rowOf = (name) => sw(name).closest(".swrow");
  // A coach in Team settings. Saves go to the route stand-in, holding this page's squads, unless the test says otherwise.
  const coachSettings = async (data, { comps = COMPS, save = squadRoute(data) } = {}) => {
    stubFetch({ comps, save });
    await asCoach(data);
    await openSettings();
  };
  // A save's body: these switches, flipped in this order, for Winterfest.
  const switched = (...changes) => ({ comp: "cwinter", changes });
  const player = (id, on) => ({ player: id, in: on });

  it("lists the team's competitions, everyone in each until a squad is picked", async () => {
    await coachSettings(makeData({ competitionSquads: undefined }));
    expect(await screen.findByText("Competition squads")).toBeTruthy();
    expect(screen.getByText("Who is going to each competition. Only those players are asked to reply and counted for its games. The season is always everyone.")).toBeTruthy();
    expect([...document.querySelectorAll(".sq-name")].map((e) => e.textContent)).toEqual(["Winterfest", "Premier Invitational"]);
    expect(meta("Winterfest")).toBe("Everyone");
    expect(isOn(everyone("Winterfest"))).toBe(true);
    expect(isOn(everyone("Premier Invitational"))).toBe(true);
    // No player switches until a squad is being picked.
    expect(screen.queryByRole("switch", { name: /Sam Smith is in/ })).toBeNull();
    expect(savesSent()).toEqual([]);
  });

  it("shows a squad already picked: who is in, who is not, and the count", async () => {
    await coachSettings(makeData());
    await screen.findByText("Competition squads");
    expect(meta("Winterfest")).toBe("2 of 3 players");
    expect(isOn(everyone("Winterfest"))).toBe(false);
    expect(winterSwitches()).toEqual([true, false, true]);
    // The other competition is untouched by it.
    expect(meta("Premier Invitational")).toBe("Everyone");
    expect(screen.queryByRole("switch", { name: /is in the Premier Invitational squad$/, checked: false })).toBeNull();
  });

  it("turning Everyone off starts a squad with every player in it; a player's switch then takes them out", async () => {
    const data = makeData({ competitionSquads: undefined });
    const route = squadRoute(data);
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched({ everyone: false })]));
    await waitFor(() => expect(meta("Winterfest")).toBe("3 of 3 players"));
    expect(isOn(everyone("Winterfest"))).toBe(false);
    expect(isOn(inSquadSw("Alex Smith", "Winterfest"))).toBe(true);

    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(savesSent()).toHaveLength(2));
    // Only the switch flipped is sent: never the whole squad, nor the whole document.
    expect(savesSent()[1]).toEqual(switched(player("p2", false)));
    await waitFor(() => expect(meta("Winterfest")).toBe("2 of 3 players"));
    expect(isOn(inSquadSw("Alex Smith", "Winterfest"))).toBe(false);
    expect(route.squads).toEqual({ cwinter: ["p1", "p3"] });
    expect(storage.set).not.toHaveBeenCalled();
    expect(meta("Premier Invitational")).toBe("Everyone");
  });

  it("a player's switch puts them back in, in the team's order", async () => {
    const data = makeData({ competitionSquads: { cwinter: ["p3"] } });
    const route = squadRoute(data);
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched(player("p1", true))]));
    await waitFor(() => expect(meta("Winterfest")).toBe("2 of 3 players"));
    expect(route.squads.cwinter).toEqual(["p1", "p3"]);
  });

  it("turning Everyone back on says so and puts the player switches away", async () => {
    const data = makeData();
    const route = squadRoute(data);
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched({ everyone: true })]));
    await waitFor(() => expect(meta("Winterfest")).toBe("Everyone"));
    expect(isOn(everyone("Winterfest"))).toBe(true);
    expect(screen.queryByRole("switch", { name: /Sam Smith is in/ })).toBeNull();
    expect(route.squads).toEqual({});
  });

  it("a page opened before another coach changed the squad puts in or takes out only who it switched, and shows the other coach's picks", async () => {
    // This page shows Sam and Milo going. Since it was opened, another coach has put Alex in and taken Sam out.
    const data = makeData();
    const route = squadRoute(data, { stored: { cwinter: ["p2", "p3"] } });
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    expect(meta("Winterfest")).toBe("2 of 3 players");
    // Milo isn't going after all.
    fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched(player("p3", false))]));
    // Stored: Alex alone. The other coach's two picks stand, and this page shows them, without a word.
    expect(route.squads).toEqual({ cwinter: ["p2"] });
    await waitFor(() => expect(meta("Winterfest")).toBe("1 of 3 players"));
    expect(winterSwitches()).toEqual([false, true, false]);
    nothingSaid("Winterfest");
  });

  it("turning Everyone off on a page opened before another coach picked a squad keeps their squad, rather than putting everyone in it", async () => {
    // This page shows everyone going. Since it was opened, another coach has picked Sam alone.
    const data = makeData({ competitionSquads: undefined });
    const route = squadRoute(data, { stored: { cwinter: ["p1"] } });
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched({ everyone: false })]));
    expect(route.squads).toEqual({ cwinter: ["p1"] });
    await waitFor(() => expect(meta("Winterfest")).toBe("1 of 3 players"));
    expect(winterSwitches()).toEqual([true, false, false]);
    nothingSaid("Winterfest");
  });

  it("taking the last player out is everyone again: a competition is never for no one", async () => {
    // Both saves are held open, to see the card while each is on its way.
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1"] } });
    const route = squadRoute(data);
    const c = counting((body) => new Promise((r) => gates.push(r)).then(() => route(body)));
    await coachSettings(data, { save: c.save });
    await screen.findByText("Competition squads");
    expect(meta("Winterfest")).toBe("1 of 3 players");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched(player("p1", false))]));
    // Everyone again, and said at the tap, before the answer: calmly, as nothing went wrong, under the
    // Everyone row (the players' rows are put away), and under this competition only.
    expect(meta("Winterfest")).toBe("Everyone");
    expect(isOn(everyone("Winterfest"))).toBe(true);
    const calm = within(block("Winterfest")).getByRole("status");
    expect(calm.textContent).toBe("A squad needs at least one player, so everyone is in again.");
    expect(calm.style.color).toBe("var(--ink)");
    expect(lineUnder(rowOf(everyone("Winterfest")))).toBe(calm.parentElement);
    expect([saidAs("alert", "Winterfest"), reload("Winterfest"), saidAs("status", COMPS[1].name)]).toEqual([null, null, null]);
    // The answer says the same.
    await act(async () => { gates[0](); });
    await answered(c, 1);
    expect(route.squads).toEqual({});
    expect(saidAs("status", "Winterfest")).toBe("A squad needs at least one player, so everyone is in again.");
    expect([saidAs("alert", "Winterfest"), reload("Winterfest")]).toEqual([null, null]);
    // The next pick takes the line away at once, before it has been answered.
    fireEvent.click(sw(everyone("Winterfest")));
    nothingSaid("Winterfest");
    await act(async () => { gates[1](); });
    await answered(c, 2);
    expect(meta("Winterfest")).toBe("3 of 3 players");
    nothingSaid("Winterfest");
  });

  it("taking out the last player this page shows leaves in anyone another coach has put in since, and the calm line goes", async () => {
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1"] } });
    // Since this page was opened, another coach has put Alex in.
    const route = squadRoute(data, { stored: { cwinter: ["p1", "p2"] } });
    const c = counting((body) => new Promise((r) => gates.push(r)).then(() => route(body)));
    await coachSettings(data, { save: c.save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    // At the tap this page knows only its own squad: everyone again, said calmly.
    expect(meta("Winterfest")).toBe("Everyone");
    expect(saidAs("status", "Winterfest")).toBe("A squad needs at least one player, so everyone is in again.");
    await act(async () => { gates[0](); });
    await answered(c, 1);
    // Stored and shown: Alex alone, with nothing to say about it.
    expect(route.squads).toEqual({ cwinter: ["p2"] });
    expect(meta("Winterfest")).toBe("1 of 3 players");
    expect(winterSwitches()).toEqual([false, true, false]);
    nothingSaid("Winterfest");
  });

  it("a squad stored with players in it who joined the team after this page was opened is not shown as everyone without a word: Reload", async () => {
    // Since this page was opened, Nina has joined the team and another coach has put her in.
    const nina = { id: "p4", name: "Nina Ross", number: 10, position: "MID" };
    const data = makeData({ competitionSquads: { cwinter: ["p1"] } });
    const c = counting(squadRoute(data, { stored: { cwinter: ["p1", "p4"] }, team: [...kids, nina] }));
    await coachSettings(data, { save: c.save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    await answered(c, 1);
    expect(saidAs("status", "Winterfest")).toBe("This squad has players in it who joined the team after this page was opened. Reload to see it as it is now.");
    expect(reload("Winterfest")).toBeTruthy();
  });

  it("Team settings left and opened again while a save is out: a switch flipped then waits for it, and the card on screen says how it went", async () => {
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } });
    const route = squadRoute(data);
    await coachSettings(data, { save: (body) => new Promise((r) => gates.push(r)).then((fail) => (fail ? broken() : route(body))) });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(savesSent()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.queryByText("Competition squads")).toBeNull());
    await openSettings();
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest")));
    // Not sent beside the one that is out.
    await act(async () => {});
    expect(savesSent()).toHaveLength(1);
    // The first fails: what is stored is shown, the switch waiting is dropped with it, and the card on screen says so.
    await act(async () => { gates[0](true); });
    await waitFor(() => expect(saidAs("alert", "Winterfest")).toBe("Couldn't save — try again."));
    expect(winterSwitches()).toEqual([true, true, true]);
    expect(savesSent()).toHaveLength(1);
    expect(route.squads).toEqual({ cwinter: ["p1", "p2", "p3"] });
  });

  it("a player added on this page while a save is out, then switched in on the card opened again, is no newcomer: nothing is said", async () => {
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } });
    // The team as the server has it: this page's players, as last saved.
    const route = squadRoute(data, { team: () => { const last = storage.set.mock.calls.at(-1); return last ? JSON.parse(last[1]).players : data.players; } });
    await coachSettings(data, { save: (body) => new Promise((r) => gates.push(r)).then(() => route(body)) });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(savesSent()).toHaveLength(1));
    // Back, and Nina is added under Squad while that save is out.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.queryByText("Competition squads")).toBeNull());
    nav("Squad");
    fireEvent.click(await screen.findByText("Add player"));
    await screen.findByText("Add player", { selector: ".sheet h2" });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Nina" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Ross" } });
    fireEvent.click(screen.getByText("Save player"));
    await waitFor(() => expect(storage.set).toHaveBeenCalled());
    const nina = JSON.parse(storage.set.mock.calls.at(-1)[1]).players.find((p) => p.name === "Nina");
    // Team settings again: Nina is switched in, which waits for the save that is out.
    await openSettings();
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Nina Ross", "Winterfest")));
    await act(async () => {});
    expect(savesSent()).toHaveLength(1);
    await act(async () => { gates[0](); });
    await waitFor(() => expect(savesSent()).toHaveLength(2));
    expect(savesSent()[1]).toEqual(switched(player(nina.id, true)));
    await act(async () => { gates[1](); });
    await waitFor(() => expect(route.squads.cwinter).toEqual(["p1", "p3", nina.id]));
    await waitFor(() => expect(meta("Winterfest")).toBe("3 of 4 players"));
    await act(async () => {});
    nothingSaid("Winterfest");
  });

  it("a save slow to answer is waited for, not given up on: the card says so, and a switch flipped meanwhile waits for it", async () => {
    // Given up on, the write could still be made by the server after the
    // next one, and undo it: so nothing goes beside it, however long it takes.
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } });
    const route = squadRoute(data);
    await coachSettings(data, { save: (body) => new Promise((r) => gates.push(r)).then(() => route(body)) });
    await screen.findByText("Competition squads");
    const WAITING = "Still waiting for the server. Keep this page open.";
    // The test's clock runs the time a save is given.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
      await waitFor(() => expect(savesSent()).toHaveLength(1));
      await act(async () => { vi.advanceTimersByTime(14_000); });
      nothingSaid("Winterfest");
      await act(async () => { vi.advanceTimersByTime(1_000); });
      await waitFor(() => expect(saidAs("status", "Winterfest")).toBe(WAITING));
      expect(saidAs("alert", "Winterfest")).toBeNull();
      expect(lineUnder(rowOf(inSquadSw("Alex Smith", "Winterfest")))).toBeTruthy();
      // Shown as the coach left it, not put back.
      expect(winterSwitches()).toEqual([true, false, true]);
      // Milo is switched out: it waits, and the card still says it is waiting, under his row now.
      fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest")));
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(savesSent()).toHaveLength(1);
      expect(winterSwitches()).toEqual([true, false, false]);
      expect(saidAs("status", "Winterfest")).toBe(WAITING);
      expect(lineUnder(rowOf(inSquadSw("Milo Park", "Winterfest")))).toBeTruthy();
      // The answer comes at last, and Milo's switch goes. It has only just
      // gone, so the card still says it is waiting, under Milo, until it too is answered.
      await act(async () => { gates[0](); });
      await waitFor(() => expect(savesSent()).toHaveLength(2));
      expect(savesSent()[1]).toEqual(switched(player("p3", false)));
      await act(async () => { vi.advanceTimersByTime(14_000); });
      expect(saidAs("status", "Winterfest")).toBe(WAITING);
      expect(lineUnder(rowOf(inSquadSw("Milo Park", "Winterfest")))).toBeTruthy();
      await act(async () => { gates[1](); });
      await waitFor(() => expect(saidAs("status", "Winterfest")).toBeNull());
      await waitFor(() => expect(route.squads).toEqual({ cwinter: ["p1"] }));
      await act(async () => {});
      nothingSaid("Winterfest");
      expect(winterSwitches()).toEqual([true, false, false]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a write still waited for stays said beside anything else the card says, until it is answered, whatever is tapped meanwhile", async () => {
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2"] } }); // Sam and Alex
    const route = squadRoute(data);
    await coachSettings(data, { save: (body) => new Promise((r) => gates.push(r)).then(() => route(body)) });
    await screen.findByText("Competition squads");
    const WAITING = "Still waiting for the server. Keep this page open.";
    const CALM = "A squad needs at least one player, so everyone is in again.";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
      await waitFor(() => expect(savesSent()).toHaveLength(1));
      await act(async () => { vi.advanceTimersByTime(15_000); });
      await waitFor(() => expect(saidAs("status", "Winterfest")).toBe(WAITING));
      // Sam, the last one in, is switched out: everyone again, said at the
      // tap, and the write is still waited for. Both lines, under Everyone.
      fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
      expect(meta("Winterfest")).toBe("Everyone");
      expect(saidAs("status", "Winterfest")).toBe(`${CALM} / ${WAITING}`);
      expect(lineUnder(rowOf(everyone("Winterfest"))).textContent).toBe(CALM + WAITING);
      // Everyone off, to pick again: the calm line goes, the waiting one stays.
      fireEvent.click(sw(everyone("Winterfest")));
      expect(meta("Winterfest")).toBe("3 of 3 players");
      expect(saidAs("status", "Winterfest")).toBe(WAITING);
      expect(lineUnder(rowOf(everyone("Winterfest")))).toBeTruthy();
      await act(async () => { vi.advanceTimersByTime(180_000); });
      expect(saidAs("status", "Winterfest")).toBe(WAITING);
      expect(saidAs("alert", "Winterfest")).toBeNull();
      expect(savesSent()).toHaveLength(1);
      // Answered at last: the two switches waiting go together, and the line
      // stays until they too are answered.
      await act(async () => { gates[0](); });
      await waitFor(() => expect(savesSent()).toHaveLength(2));
      expect(savesSent()[1]).toEqual(switched(player("p1", false), { everyone: false }));
      expect(saidAs("status", "Winterfest")).toBe(WAITING);
      await act(async () => { gates[1](); });
      await waitFor(() => expect(saidAs("status", "Winterfest")).toBeNull());
      await waitFor(() => expect(route.squads).toEqual({ cwinter: ["p1", "p2", "p3"] }));
      await act(async () => {});
      nothingSaid("Winterfest");
      expect(meta("Winterfest")).toBe("3 of 3 players");
    } finally {
      vi.useRealTimers();
    }
  });

  it("Team settings left and opened again while a slow save is waited for: the card drawn then says so too", async () => {
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } });
    const route = squadRoute(data);
    await coachSettings(data, { save: (body) => new Promise((r) => gates.push(r)).then(() => route(body)) });
    await screen.findByText("Competition squads");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
      await waitFor(() => expect(savesSent()).toHaveLength(1));
      await act(async () => { vi.advanceTimersByTime(15_000); });
      await waitFor(() => expect(saidAs("status", "Winterfest")).toBe("Still waiting for the server. Keep this page open."));
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      await waitFor(() => expect(screen.queryByText("Competition squads")).toBeNull());
      await openSettings();
      await screen.findByText("Competition squads");
      expect(saidAs("status", "Winterfest")).toBe("Still waiting for the server. Keep this page open.");
      await act(async () => { gates[0](); });
      await waitFor(() => expect(route.squads).toEqual({ cwinter: ["p1", "p3"] }));
      await act(async () => {});
      nothingSaid("Winterfest");
      expect(winterSwitches()).toEqual([true, false, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("with nobody picked, a save that fails puts the squad back and says so in place of the calm line", async () => {
    await coachSettings(makeData({ competitionSquads: { cwinter: ["p1"] } }), { save: broken });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    await waitFor(() => expect(saidAs("alert", "Winterfest")).toBe("Couldn't save — try again."));
    expect(saidAs("status", "Winterfest")).toBeNull();
    expect(meta("Winterfest")).toBe("1 of 3 players");
    expect(isOn(inSquadSw("Sam Smith", "Winterfest"))).toBe(true);
  });

  it("a pick that is stored as shown says nothing", async () => {
    const data = makeData({ competitionSquads: undefined });
    const c = counting(squadRoute(data));
    await coachSettings(data, { save: c.save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    await answered(c, 1);
    expect(meta("Winterfest")).toBe("3 of 3 players");
    nothingSaid("Winterfest");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await answered(c, 2);
    expect(meta("Winterfest")).toBe("2 of 3 players");
    nothingSaid("Winterfest");
    fireEvent.click(sw(everyone("Winterfest")));
    await answered(c, 3);
    expect(meta("Winterfest")).toBe("Everyone");
    nothingSaid("Winterfest");
    expect(savesSent()).toHaveLength(3);
  });

  it("shows what the server stored when that differs from what the card showed, and names who has left the team", async () => {
    // Milo was removed from the team in another tab: the route leaves him out of the squad it stores.
    const data = makeData({ competitionSquads: { cwinter: ["p3"] } });
    await coachSettings(data, { save: squadRoute(data, { team: kids.slice(0, 2) }) });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    await waitFor(() => expect(meta("Winterfest")).toBe("1 of 3 players"));
    expect(isOn(inSquadSw("Sam Smith", "Winterfest"))).toBe(true);
    expect(isOn(inSquadSw("Milo Park", "Winterfest"))).toBe(false);
    const said = within(block("Winterfest")).getByRole("alert");
    expect(said.textContent).toBe("Milo Park is no longer on the team and was left out. Reload to see the team as it is now.");
    expect(said.style.color).toBe("var(--red)");
    // This page is out of date, so it offers the way to put that right.
    expect(reload("Winterfest").getAttribute("href")).toBe("/");
    // Under the row that was tapped, where the coach is looking, and nowhere else.
    expect(lineUnder(rowOf(inSquadSw("Sam Smith", "Winterfest")))).toBe(said.parentElement);
    expect(said.parentElement.contains(reload("Winterfest"))).toBe(true);
    expect(lineUnder(rowOf(everyone("Winterfest")))).toBeNull();
    expect(document.querySelectorAll(".sq-said")).toHaveLength(1);
    nothingSaid(COMPS[1].name);
    // A pick under the other competition leaves this line where it is.
    fireEvent.click(sw(everyone(COMPS[1].name)));
    await waitFor(() => expect(meta(COMPS[1].name)).toBe("2 of 3 players"));
    expect(saidAs("alert", "Winterfest")).toBe("Milo Park is no longer on the team and was left out. Reload to see the team as it is now.");
    expect(reload("Winterfest")).toBeTruthy();
  });

  it("names everyone left out when more than one has gone", async () => {
    const data = makeData({ competitionSquads: { cwinter: ["p2", "p3"] } });
    await coachSettings(data, { save: squadRoute(data, { team: kids.slice(0, 1) }) });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest")));
    await waitFor(() => expect(saidAs("alert", "Winterfest")).toBe("Alex Smith and Milo Park are no longer on the team and were left out. Reload to see the team as it is now."));
    expect(meta("Winterfest")).toBe("1 of 3 players");
  });

  it("taking out a player who has left the team says nothing: they are out either way", async () => {
    const data = makeData();
    const route = squadRoute(data, { team: kids.slice(0, 2) });
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest")));
    await waitFor(() => expect(savesSent()).toEqual([switched(player("p3", false))]));
    await waitFor(() => expect(route.squads).toEqual({ cwinter: ["p1"] }));
    expect(meta("Winterfest")).toBe("1 of 3 players");
    nothingSaid("Winterfest");
  });

  it("a switch the server refuses because every player it puts in has left the team is not saved: the list goes back, with the reason and Reload", async () => {
    // This page was opened before the players were cleared and added again: the server has other players now.
    const data = makeData();
    const route = squadRoute(data, { team: [{ id: "n1", name: "Sam Smith" }, { id: "n2", name: "Alex Smith" }, { id: "n3", name: "Milo Park" }] });
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(saidAs("alert", "Winterfest")).toBe("The team's players have changed since this page was opened, so the squad wasn't saved. Reload, then pick it again in Team settings."));
    const said = within(block("Winterfest")).getByRole("alert");
    expect(said.style.color).toBe("var(--red)");
    expect(reload("Winterfest").getAttribute("href")).toBe("/");
    expect(lineUnder(rowOf(inSquadSw("Alex Smith", "Winterfest")))).toBe(said.parentElement);
    expect(isOn(inSquadSw("Alex Smith", "Winterfest"))).toBe(false);
    expect(meta("Winterfest")).toBe("2 of 3 players");
    expect(route.squads).toEqual(SQUAD);
    nothingSaid(COMPS[1].name);
  });

  it("shows the server's own sentence for the other refusal that reloading puts right: a coach of several teams with none chosen", async () => {
    const refuse = () => Promise.resolve({ ok: false, status: 409, json: async () => ({ error: "Pick a team first." }) });
    await coachSettings(makeData(), { save: refuse });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    await waitFor(() => expect(saidAs("alert", "Winterfest")).toBe("Pick a team first."));
    expect(reload("Winterfest").getAttribute("href")).toBe("/");
    // Tapped on Everyone, so the line is under that row.
    expect(lineUnder(rowOf(everyone("Winterfest")))).toBe(within(block("Winterfest")).getByRole("alert").parentElement);
    expect(isOn(everyone("Winterfest"))).toBe(false);
    expect(meta("Winterfest")).toBe("2 of 3 players");
  });

  it("a refusal that carries no sentence of its own is an ordinary failed save, with no Reload", async () => {
    const refuse = () => Promise.resolve({ ok: false, status: 409, json: async () => { throw new Error("not json"); } });
    await coachSettings(makeData(), { save: refuse });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(saidAs("alert", "Winterfest")).toBe("Couldn't save — try again."));
    expect(reload("Winterfest")).toBeNull();
    expect(meta("Winterfest")).toBe("2 of 3 players");
  });

  it("never goes back to everyone without a word: a squad put back to everyone on another page since is said to have been", async () => {
    // Since this page was opened, another coach has turned Everyone back on. This page switches Alex in.
    const data = makeData();
    const route = squadRoute(data, { stored: {} });
    await coachSettings(data, { save: route });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(saidAs("status", "Winterfest")).toBe("Everyone is in this squad: it was changed since this page was opened."));
    expect(savesSent()).toEqual([switched(player("p2", true))]);
    const said = within(block("Winterfest")).getByRole("status");
    expect(said.style.color).toBe("var(--ink)");
    // Nothing went wrong, and the card shows the squad as it is: no Reload.
    expect([saidAs("alert", "Winterfest"), reload("Winterfest")]).toEqual([null, null]);
    expect(isOn(everyone("Winterfest"))).toBe(true);
    expect(meta("Winterfest")).toBe("Everyone");
    expect(lineUnder(rowOf(everyone("Winterfest")))).toBe(said.parentElement);
    // Alex is in, as everyone is: nothing was stored over the other coach's choice.
    expect(route.squads).toEqual({});
  });

  it("with a newer pick waiting, only the last answer is explained", async () => {
    // Both saves are held open. Milo has left the team: the first answer leaves him out, after a second switch has been flipped.
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } });
    const route = squadRoute(data, { team: kids.slice(0, 2) });
    const c = counting((body) => new Promise((r) => gates.push(r)).then(() => route(body)));
    await coachSettings(data, { save: c.save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest"))); // Sam and Milo shown; the answer will leave Milo out
    fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest"))); // then Sam alone
    await act(async () => { gates[0](); });
    // The first answer is in and the second switch is on its way: nothing is said about the one it overtook.
    await answered(c, 1);
    await waitFor(() => expect(savesSent()).toHaveLength(2));
    nothingSaid("Winterfest");
    await act(async () => { gates[1](); });
    await answered(c, 2);
    expect(meta("Winterfest")).toBe("1 of 3 players");
    nothingSaid("Winterfest");
  });

  it("and the last answer is explained against what the card showed after the last switch, under the last row tapped", async () => {
    // Milo has left the team: every answer leaves him out. Alex is switched on, then Sam off, before the first answer.
    const gates = [];
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p3"] } });
    const route = squadRoute(data, { team: kids.slice(0, 2) });
    const c = counting((body) => new Promise((r) => gates.push(r)).then(() => route(body)));
    await coachSettings(data, { save: c.save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest"))); // all three shown
    fireEvent.click(sw(inSquadSw("Sam Smith", "Winterfest"))); // then Alex and Milo
    await act(async () => { gates[0](); });
    await answered(c, 1);
    nothingSaid("Winterfest");
    await waitFor(() => expect(savesSent()).toHaveLength(2));
    expect(savesSent()[1]).toEqual(switched(player("p1", false)));
    await act(async () => { gates[1](); });
    await answered(c, 2);
    expect(meta("Winterfest")).toBe("1 of 3 players");
    const said = within(block("Winterfest")).getByRole("alert");
    expect(said.textContent).toBe("Milo Park is no longer on the team and was left out. Reload to see the team as it is now.");
    expect(lineUnder(rowOf(inSquadSw("Sam Smith", "Winterfest")))).toBe(said.parentElement);
  });

  it("the rest of the app follows the pick straight away", async () => {
    await coachSettings(makeData({ competitionSquads: undefined }));
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    await waitFor(() => expect(meta("Winterfest")).toBe("3 of 3 players"));
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(meta("Winterfest")).toBe("2 of 3 players"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(document.querySelector(".ng-label")).toBeTruthy());
    expect(cpills()).toEqual(["0 in", "0 out", "2 no reply"]);
  });

  it("a team with no players yet says so, rather than offering a switch that can only stay on", async () => {
    await coachSettings(makeData({ players: [], competitionSquads: undefined }));
    await screen.findByText("Competition squads");
    expect(screen.getByText("No players on the team yet, so there's nobody to pick. Add them under Squad, then choose who's going to each competition here.")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: everyone("Winterfest") })).toBeNull();
    expect(savesSent()).toEqual([]);
  });

  it("once a squad is being picked, says how: switch off anyone who isn't going", async () => {
    await coachSettings(makeData({ competitionSquads: undefined }));
    await screen.findByText("Competition squads");
    expect(within(block("Winterfest")).queryByText("Switch off anyone who isn't going.")).toBeNull();
    fireEvent.click(sw(everyone("Winterfest")));
    await waitFor(() => expect(meta("Winterfest")).toBe("3 of 3 players"));
    expect(within(block("Winterfest")).getByText("Switch off anyone who isn't going.")).toBeTruthy();
    expect(within(block(COMPS[1].name)).queryByText("Switch off anyone who isn't going.")).toBeNull();
  });

  it("a failed save is said under its own competition, as an alert, and nowhere else", async () => {
    await coachSettings(makeData(), { save: broken });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    const said = await within(block("Winterfest")).findByRole("alert");
    expect(said.textContent).toBe("Couldn't save — try again.");
    expect(within(block(COMPS[1].name)).queryByRole("alert")).toBeNull();
    // Reloading would not help a save that simply failed, so it is not offered.
    expect(reload("Winterfest")).toBeNull();
  });

  it("puts the switch back and says so when the save fails", async () => {
    await coachSettings(makeData(), { save: broken });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(isOn(inSquadSw("Alex Smith", "Winterfest"))).toBe(false);
    expect(meta("Winterfest")).toBe("2 of 3 players");
    // The next attempt clears the message while it is tried.
    stubFetch({ comps: COMPS, save: squadRoute(makeData()) });
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    await waitFor(() => expect(screen.queryByText("Couldn't save — try again.")).toBeNull());
    await waitFor(() => expect(meta("Winterfest")).toBe("3 of 3 players"));
  });

  it("shows the server's sentence when the save is refused (read-only view, or not a coach)", async () => {
    const refuse = () => Promise.resolve({ ok: false, status: 403, json: async () => ({ error: "Only coaches can pick a squad." }) });
    await coachSettings(makeData(), { save: refuse });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(everyone("Winterfest")));
    expect(await screen.findByText("Only coaches can pick a squad.")).toBeTruthy();
    expect(isOn(everyone("Winterfest"))).toBe(false);
    expect(meta("Winterfest")).toBe("2 of 3 players");
    expect(reload("Winterfest")).toBeNull();
  });

  it("several switches in a row are sent one at a time: those flipped while a save is out go together next, in the order flipped", async () => {
    // The first save is held open; two more switches are flipped before it answers.
    let release;
    const held = new Promise((r) => { release = r; });
    let n = 0;
    const data = makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } });
    const route = squadRoute(data);
    const save = (body) => (++n === 1 ? held.then(() => route(body)) : route(body));
    await coachSettings(data, { save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest")));
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    // All three show at once...
    expect(meta("Winterfest")).toBe("2 of 3 players");
    expect(winterSwitches()).toEqual([true, true, false]);
    // ...but only the first has been sent.
    expect(savesSent()).toEqual([switched(player("p2", false))]);
    await act(async () => { release(); await held; });
    // The other two go once the first has answered, together and in order.
    await waitFor(() => expect(savesSent()).toHaveLength(2));
    expect(savesSent()[1]).toEqual(switched(player("p3", false), player("p2", true)));
    await waitFor(() => expect(route.squads.cwinter).toEqual(["p1", "p2"]));
    expect(meta("Winterfest")).toBe("2 of 3 players");
    expect(winterSwitches()).toEqual([true, true, false]);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
  });

  it("when a save fails with another waiting behind it, the list goes back to what is stored and nothing more is sent", async () => {
    let fail;
    const held = new Promise((_, reject) => { fail = reject; });
    const save = () => held;
    await coachSettings(makeData({ competitionSquads: { cwinter: ["p1", "p2", "p3"] } }), { save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest")));
    fireEvent.click(sw(inSquadSw("Milo Park", "Winterfest")));
    expect(meta("Winterfest")).toBe("1 of 3 players");
    await act(async () => { fail(new Error("offline")); await held.catch(() => {}); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(meta("Winterfest")).toBe("3 of 3 players");
    expect(savesSent()).toHaveLength(1);
  });

  it("one competition's saves do not wait on another's", async () => {
    let release;
    const held = new Promise((r) => { release = r; });
    const data = makeData();
    const route = squadRoute(data);
    const save = (body) => (body.comp === "cwinter" ? held.then(() => route(body)) : route(body));
    await coachSettings(data, { save });
    await screen.findByText("Competition squads");
    fireEvent.click(sw(inSquadSw("Alex Smith", "Winterfest"))); // held open
    fireEvent.click(sw(everyone("Premier Invitational")));
    await waitFor(() => expect(savesSent()).toHaveLength(2));
    expect(savesSent()[1]).toEqual({ comp: "cprem", changes: [{ everyone: false }] });
    await waitFor(() => expect(meta("Premier Invitational")).toBe("3 of 3 players"));
    await act(async () => { release(); await held; });
    await waitFor(() => expect(meta("Winterfest")).toBe("3 of 3 players"));
  });

  it("a team with no other competition has no card; nor does one whose competitions could not be read", async () => {
    await coachSettings(makeData(), { comps: [] });
    await screen.findByText("Parents can see");
    expect(screen.queryByText("Competition squads")).toBeNull();
    cleanup();
    await coachSettings(makeData(), { comps: null }); // the read fails
    await screen.findByText("Parents can see");
    expect(screen.queryByText("Competition squads")).toBeNull();
  });
});
