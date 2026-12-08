// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import UnityTrophy, { UnityCard } from "@/components/UnityTrophy";
import App from "@/components/Dashboard";
import { isoLocal } from "@/lib/dashboardData";
import { roundPlayers, cleanDay, UNITY_FORMAT } from "@/lib/unity";

// The Unity Trophy screens (components/UnityTrophy.jsx): set-up from who's at
// training, the teams and a result per game, the leaderboards, the changes a
// coach makes mid-session, bringing in the old page's results, and the card on
// a training in the real dashboard. The server is a stand-in that keeps what
// the real route would (the route's own rules are in route-unity.test.js).
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

const NAMES = ["Albie", "Alfie", "Asher", "Bentis", "Cameron", "Digby", "Elias", "Freddie", "Jensen", "Lawrie", "Levi", "Matthew"];
const kids = [...NAMES.map((name, i) => ({ id: `k${i + 1}`, name })), { id: "k13", name: "Leo", surname: "Grant" }, { id: "k14", name: "Leo", surname: "King" }];
const OCC = "2027-01-12";
const makeData = ({ unity, availability = { [OCC]: { k1: { status: "out" }, k2: { status: "in" } } } } = {}) => ({
  team: { name: "U9 Academy", ageGroup: "U9", features: { unityTrophy: true } },
  players: kids, fixtures: [],
  sessions: [{ id: "tue", title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "16:30", endTime: "17:30", availability }],
  ...(unity ? { unity } : {})
});
const game = (a, b) => ({ a: a.map((n) => `k${n}`), b: b.map((n) => `k${n}`) });
const PLAYED = () => ({
  id: "u20270105-aaaaa", dateISO: "2027-01-05", sessionId: "tue", createdAt: 1, mode: "mix", pitches: 2, present: kids.slice(0, 12).map((p) => p.id),
  rounds: [{ games: [game([1, 2, 3], [4, 5, 6]), game([7, 8, 9], [10, 11, 12])] }, { games: [game([1, 4, 7], [2, 5, 8]), game([3, 6, 9], [10, 11, 12])] }],
  results: { "0_0": "A", "0_1": "D", "1_0": "B" }, bibs: [{ a: "orange", b: "blue" }, { a: "yellow", b: "red" }]
});

// What the route does, near enough for the screens: every answer is the whole of unity.
let server, fail;
const json = (body, ok = true, status = ok ? 200 : 500) => Promise.resolve({ ok, status, json: async () => body });
function stubFetch() {
  fetch.mockImplementation((url, init) => {
    if (!String(url).includes("/api/unity")) return json({}, false);
    if (fail) return json({ error: fail }, false, 409);
    const b = JSON.parse(init.body), known = new Set(kids.map((p) => p.id));
    const days = server.days, day = days.find((d) => d.id === b.id);
    if (b.action === "make") days.push({ id: "u20270112-made1", dateISO: b.occ, sessionId: b.sessionId, createdAt: 9, ...cleanDay(b.day, known), results: {} });
    if (b.action === "result") { if (b.value) day.results[`${b.round}_${b.game}`] = b.value; else delete day.results[`${b.round}_${b.game}`]; }
    if (b.action === "redraw") { day.rounds = [...day.rounds.slice(0, b.from), ...b.rounds]; if (b.present) day.present = b.present; if (b.mix) day.mode = "mix"; }
    if (b.action === "bibs") day.bibs = b.bibs;
    if (b.action === "delete") server.days = days.filter((d) => d.id !== b.id);
    if (b.action === "import") { server.days.push(...b.days); return json({ ok: true, unity: JSON.parse(JSON.stringify(server)), added: b.days.length }); }
    return json({ ok: true, unity: JSON.parse(JSON.stringify(server)), id: "u20270112-made1" });
  });
}
const posts = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/unity")).map((c) => JSON.parse(c[1].body));

let toast, closed;
function Host({ start }) {
  const [data, setData] = useState(start);
  return <UnityTrophy data={data} sessionId="tue" occ={OCC} named={{}} patchLocal={(fn) => setData((d) => fn(d))} showToast={toast} close={closed} />;
}
const show = (data = makeData()) => { server = JSON.parse(JSON.stringify(data.unity || { days: [] })); return render(<Host start={data} />); };
const chip = (name) => screen.getByRole("button", { name, pressed: undefined });
const tab = (name) => fireEvent.click(screen.getByRole("tab", { name }));

beforeEach(() => {
  toast = vi.fn(); closed = vi.fn(); fail = "";
  vi.stubGlobal("fetch", vi.fn());
  stubFetch();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

describe("setting up a training's games", () => {
  it("starts from who's at training: everyone ticked but the one who said they're out, by first name", async () => {
    show();
    expect(screen.getByText("Unity Trophy", { selector: ".hname" })).toBeTruthy();
    expect(screen.getByText("Tue, 12 Jan · 16:30 – 17:30")).toBeTruthy();
    expect(chip("Albie").getAttribute("aria-pressed")).toBe("false");
    expect(chip("Alfie").getAttribute("aria-pressed")).toBe("true");
    // Two Leos are told apart by a last initial.
    expect(chip("Leo G")).toBeTruthy();
    expect(chip("Leo K")).toBeTruthy();
    expect(screen.getByText("4v3 · 3v3")).toBeTruthy();   // 13 here, two games at once
    fireEvent.click(chip("Albie"));
    expect(screen.getByText("4v4 · 3v3")).toBeTruthy();
  });

  it("needs four players, and offers the deck's table only at exactly 12, 16 or 24", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByText("Tick 4 or more")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make the teams" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Everyone's here" }));
    expect(screen.getByRole("button", { name: "Deck table" }).disabled).toBe(true);
    fireEvent.click(chip("Albie")); fireEvent.click(chip("Alfie"));   // 12 left
    fireEvent.click(screen.getByRole("button", { name: "Deck table" }));
    expect(screen.getByText(/The fixture table from the club's deck: 6 rounds/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make the teams" }));
    await screen.findByText("Round 1", { selector: ".ut-big", exact: false });
    const [sent] = posts();
    expect(sent.day.mode).toBe("deck");
    expect(Object.values(sent.day.nums).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(document.querySelectorAll(".ut-num")).toHaveLength(12);
  });

  it("Make the teams sends every round with everyone in it once, the bibs chosen, and shows round 1", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Fewer rounds" }));   // 6 to 5
    fireEvent.click(screen.getByRole("button", { name: "Game 1 bib, now Blue. Change colour" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Bib colour" })).getByRole("button", { name: /Orange/ }));
    fireEvent.click(screen.getByRole("button", { name: "Make the teams" }));
    await screen.findByText("Round 1", { selector: ".ut-big", exact: false });
    const [sent] = posts();
    expect(sent).toMatchObject({ action: "make", sessionId: "tue", occ: OCC });
    expect(sent.day.rounds).toHaveLength(5);
    const here = kids.filter((p) => p.id !== "k1").map((p) => p.id).sort();
    for (const rd of sent.day.rounds) expect(roundPlayers(rd).slice().sort()).toEqual(here);
    expect(sent.day.bibs).toEqual([{ a: "orange", b: "green" }, { a: "white", b: "orange" }]);
    expect(screen.getAllByRole("button", { name: /Round \d, not played/ })).toHaveLength(5);
    expect(within(screen.getByRole("group", { name: "Result of game 1" })).getByRole("button", { name: "Orange win" })).toBeTruthy();
  });
});

describe("a session in play", () => {
  const today = () => ({ days: [PLAYED(), { ...PLAYED(), id: "u20270112-bbbbb", dateISO: OCC, createdAt: 2, results: {} }] });

  it("a tap records a game's result at once, shows the points, and a second tap takes it off", async () => {
    show(makeData({ unity: today() }));
    const g1 = screen.getByRole("group", { name: "Result of game 1" });
    fireEvent.click(within(g1).getByRole("button", { name: "Orange win" }));
    expect(within(g1).getByRole("button", { name: "Orange win" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("3 points each")).toBeTruthy();
    await waitFor(() => expect(posts()).toEqual([{ action: "result", id: "u20270112-bbbbb", round: 0, game: 0, value: "A" }]));
    await waitFor(() => expect(server.days[1].results).toEqual({ "0_0": "A" }));
    fireEvent.click(within(g1).getByRole("button", { name: "Orange win" }));
    await waitFor(() => expect(posts()[1]).toMatchObject({ value: null }));
    await waitFor(() => expect(within(g1).getByRole("button", { name: "Orange win" }).getAttribute("aria-pressed")).toBe("false"));
  });

  it("a result the server refuses is put back and said", async () => {
    show(makeData({ unity: today() }));
    fail = "That session isn't there any more.";
    fireEvent.click(within(screen.getByRole("group", { name: "Result of game 2" })).getByRole("button", { name: "Draw" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That session isn't there any more."));
    await waitFor(() => expect(screen.queryByLabelText("1 point each")).toBeNull());
  });

  it("opens on the first round without all its results, and moves between rounds", async () => {
    const u = today(); u.days[1].results = { "0_0": "A", "0_1": "B" };
    show(makeData({ unity: u }));
    expect(screen.getByText("Round 2", { selector: ".ut-big", exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Round 1, played" }));
    expect(screen.getByText(/All results in/)).toBeTruthy();
  });

  it("Reshuffle gives the round different teams; Add a round and Remove round change the end", async () => {
    show(makeData({ unity: today() }));
    const before = JSON.stringify(server.days[1].rounds[0]);
    fireEvent.click(screen.getByRole("button", { name: /Reshuffle round 1/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("New teams for round 1."));
    expect(posts()[0]).toMatchObject({ action: "redraw", from: 0, mix: true });
    expect(posts()[0].rounds).toHaveLength(2);
    expect(JSON.stringify(posts()[0].rounds[0])).not.toBe(before);
    expect(posts()[0].rounds[1]).toEqual(PLAYED().rounds[1]);
    fireEvent.click(screen.getByRole("button", { name: /Add a round/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Round 3 added."));
    expect(posts()[1]).toMatchObject({ action: "redraw", from: 2 });
    fireEvent.click(await screen.findByRole("button", { name: /Remove round 3/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Round 3 removed."));
    expect(posts()[2]).toEqual({ action: "redraw", id: "u20270112-bbbbb", from: 2, rounds: [] });
  });

  it("Change who's playing draws the unplayed rounds again for the new group and leaves the played ones", async () => {
    const u = today(); u.days[1].results = { "0_0": "A" };
    show(makeData({ unity: u }));
    fireEvent.click(screen.getByRole("button", { name: /Change who's playing/ }));
    const dlg = within(screen.getByRole("dialog", { name: "Change who's playing" }));
    expect(dlg.getByRole("button", { name: "Round 2" }).getAttribute("aria-pressed")).toBe("true");
    expect(dlg.queryByRole("button", { name: "Round 1" })).toBeNull();
    fireEvent.click(dlg.getByRole("button", { name: "Leo G" }));   // a late arrival
    fireEvent.click(dlg.getByRole("button", { name: "Draw round 2 again" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Round 2 drawn again for 13 players."));
    const sent = posts()[0];
    expect(sent).toMatchObject({ action: "redraw", from: 1, mix: true });
    expect(roundPlayers(sent.rounds[0])).toContain("k13");
    expect(sent.present).toHaveLength(13);
  });

  it("Delete asks for a second tap, then goes back to set-up", async () => {
    show(makeData({ unity: today() }));
    fireEvent.click(screen.getByRole("button", { name: "Delete this session" }));
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Tap again to delete it and its results" }));
    await screen.findByRole("button", { name: "Make the teams" });
    expect(posts()[0]).toEqual({ action: "delete", id: "u20270112-bbbbb" });
  });
});

describe("the leaderboard", () => {
  it("one session ranks each player by their own points; the running total adds the sessions up", async () => {
    const second = { ...PLAYED(), id: "u20270112-bbbbb", dateISO: OCC, createdAt: 2, results: { "0_0": "A" } };
    show(makeData({ unity: { days: [PLAYED(), second] } }));
    tab("Leaderboard");
    expect(screen.getByText("Level at the top")).toBeTruthy();
    expect(screen.getByText("Albie, Alfie and Asher")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Session"), { target: { value: "u20270105-aaaaa" } });
    // 5 Jan: Alfie won round 1 and round 2.
    const row = (name) => screen.getByText(name, { selector: "td.nm" }).closest("tr");
    expect(within(row("Alfie")).getByText("6", { selector: ".tot" })).toBeTruthy();
    expect(row("Alfie").className).toBe("top");
    fireEvent.click(screen.getByRole("button", { name: "Running total" }));
    expect(screen.getByText("2 sessions")).toBeTruthy();
    expect(within(row("Alfie")).getByText("9", { selector: ".tot" })).toBeTruthy();
    // Leo G wasn't at either: on the board with nothing.
    expect(within(row("Leo G")).getByText("0", { selector: ".tot" })).toBeTruthy();
  });

  it("Copy the results puts the board on the clipboard as text", async () => {
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show(makeData({ unity: { days: [{ ...PLAYED(), dateISO: OCC }] } }));
    tab("Leaderboard");
    fireEvent.click(screen.getByRole("button", { name: "Copy the results" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Copied. Paste it into a message."));
    expect(writeText.mock.calls[0][0].split("\n").slice(0, 2)).toEqual(["Unity Trophy, Tue 12 Jan (1 of 2 rounds played)", "1. Alfie 6"]);
  });

  it("Rules shows the deck's scoring", () => {
    show();
    tab("Rules");
    expect(screen.getByText(/An individual competition/)).toBeTruthy();
    expect(screen.getByText(/Only coaches see any of this/)).toBeTruthy();
  });
});

describe("bringing in the old page's results", () => {
  const FILE = {
    format: UNITY_FORMAT, version: 1,
    players: { p01: "Albie", p02: "Alfie", p11: "Leo G", p12: "Leo K", p20: "Lilly" },
    sessions: [{ id: "s20261118-52fym", date: "2026-11-18", createdAt: 5, mode: "mix", pitches: 1, present: ["p01", "p02", "p11", "p12", "p20"],
      rounds: [{ games: [{ a: ["p01", "p11", "p20"], b: ["p02", "p12"] }] }], results: { "0_0": "A" } }]
  };
  it("matches the names to this team's players, says who isn't matched, and sends the days with this team's ids", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Bring in results from the old Unity Trophy page" }));
    const dlg = within(screen.getByRole("dialog", { name: "Bring in results" }));
    fireEvent.change(dlg.getByLabelText("Or paste it here"), { target: { value: "{ not json" } });
    expect(dlg.getByRole("alert").textContent).toBe("That file couldn't be read.");
    fireEvent.change(dlg.getByLabelText("Or paste it here"), { target: { value: JSON.stringify(FILE) } });
    expect(dlg.getByText(/1 session in the file: 18 Nov \(1 result\)/)).toBeTruthy();
    expect(dlg.getByLabelText("Player for Leo G").value).toBe("k13");
    expect(dlg.getByLabelText("Player for Lilly").value).toBe("");
    expect(dlg.getByText(/1 name not matched/)).toBeTruthy();
    fireEvent.click(dlg.getByRole("button", { name: "Bring in 1 session" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 session brought in."));
    expect(posts()[0].days[0]).toMatchObject({ id: "s20261118-52fym", dateISO: "2026-11-18", rounds: [{ games: [{ a: ["k1", "k13"], b: ["k2", "k14"] }] }], results: { "0_0": "A" } });
    // It shows under Other sessions.
    expect(await screen.findByText("Wed 18 Nov")).toBeTruthy();
  });
});

describe("the card on a training", () => {
  const s = makeData().sessions[0];
  it("says there are no games yet, then how far they have got and who leads", () => {
    const setModal = vi.fn();
    const { rerender } = render(<UnityCard data={makeData()} s={s} occ={OCC} setModal={setModal} />);
    expect(screen.getByText("No games yet")).toBeTruthy();
    rerender(<UnityCard data={makeData({ unity: { days: [{ ...PLAYED(), dateISO: OCC }] } })} s={s} occ={OCC} setModal={setModal} />);
    expect(screen.getByText("1 of 2 rounds played")).toBeTruthy();
    expect(screen.getByText("12 players · Leading: Alfie, 6")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unity Trophy" }));
    expect(setModal).toHaveBeenCalledWith({ type: "unity", payload: { sessionId: "tue", occ: OCC } });
  });

  // In the real dashboard: only a coach, only with the switch on, only on a training.
  const todayISO = isoLocal(new Date());
  const dash = ({ on = true, kind = "training" } = {}) => ({
    team: { name: "Test FC", ageGroup: "U9", coachPin: "", features: on ? { unityTrophy: true } : {} },
    players: kids, fixtures: [], isSample: false,
    sessions: [{ id: "s1", title: kind === "training" ? "Training" : "Photo day", kind, recur: "once", dateISO: todayISO, time: "23:30", location: "JF O'Grady", availability: {} }]
  });
  const load = async (data, coach) => {
    window.storage = { get: vi.fn().mockResolvedValue({ value: JSON.stringify(data) }), set: vi.fn().mockResolvedValue({ ok: true }) };
    render(<App />);
    const hat = await screen.findByRole("button", { name: "Viewing as" });
    if (coach) {
      fireEvent.click(hat);
      fireEvent.click(await screen.findByText("Coach mode"));
      await waitFor(() => expect(screen.getByRole("button", { name: "Viewing as" }).textContent).toBe("Coach"));
    }
  };
  const openTraining = async (title, label) => {
    fireEvent.click((await screen.findAllByText(title, { selector: ".wk-title" }))[0].closest(".wk-row"));
    await screen.findByText(label, { selector: ".label" });
    await act(async () => {});
  };
  const card = () => screen.queryByRole("button", { name: "Unity Trophy" });

  it("a coach sees it on a training with the switch on, and it opens the full screen and comes back", async () => {
    await load(dash(), true);
    await openTraining("Training", "Who's training?");
    fireEvent.click(card());
    expect(await screen.findByRole("button", { name: "Make the teams" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Who's training?", { selector: ".label" })).toBeTruthy();
  });
  it("nobody sees it with the switch off, on an activity, or without the coach hat", async () => {
    await load(dash({ on: false }), true);
    await openTraining("Training", "Who's training?");
    expect(card()).toBeNull();
    cleanup();
    await load(dash({ kind: "event" }), true);
    await openTraining("Photo day", "Who's coming?");
    expect(card()).toBeNull();
    cleanup();
    await load(dash(), false);
    await openTraining("Training", "Who's training?");
    expect(card()).toBeNull();
  });
  it("a parent sees it once the coach lets them and there are games, to look at only", async () => {
    const day = { ...PLAYED(), id: "u" + todayISO.replace(/-/g, "") + "-aaaaa", dateISO: todayISO, sessionId: "s1", wishes: [{ who: "k1", with: ["k2"], not: ["k3"] }] };
    const seen = { ...dash(), unity: { days: [day] } };
    seen.team.parentsSee = { unityTrophy: true };
    // Switched on for parents, but nothing made yet: no card.
    await load({ ...seen, unity: { days: [] } }, false);
    await openTraining("Training", "Who's training?");
    expect(card()).toBeNull();
    cleanup();
    await load(seen, false);
    await openTraining("Training", "Who's training?");
    fireEvent.click(card());
    expect(await screen.findByText("Round 2")).toBeTruthy();
    // The result is said in words; there is nothing to tap, change or delete.
    expect(screen.getByText("Blue won")).toBeTruthy();
    expect(screen.getByText("No result yet")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Result of game 1" })).toBeNull();
    expect(screen.queryByText("Changes")).toBeNull();
    expect(screen.queryByText("Set pairings")).toBeNull();
    expect(screen.queryByText("Delete this session")).toBeNull();
    expect(screen.queryByText("Bring in results from the old Unity Trophy page")).toBeNull();
    expect(screen.queryByRole("button", { name: /bib, now/ })).toBeNull();
    tab("Leaderboard");
    expect(screen.getByRole("button", { name: /Copy the results/ })).toBeTruthy();
    tab("Rules");
    expect(screen.getByText("Only coaches make the teams and enter the results.")).toBeTruthy();
    expect(posts()).toEqual([]);
  });
  it("a parent's training without games opens on the leaderboard and offers no set-up", () => {
    render(<UnityTrophy readOnly data={makeData({ unity: { days: [PLAYED()] } })} sessionId="tue" occ={OCC} named={{}} patchLocal={() => {}} showToast={toast} close={closed} />);
    expect(screen.getByRole("tab", { name: "Leaderboard" }).getAttribute("aria-selected")).toBe("true");
    tab("Games");
    expect(screen.getByText("No games at this training")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make the teams" })).toBeNull();
    expect(screen.getByText("Other sessions")).toBeTruthy();
  });
});
