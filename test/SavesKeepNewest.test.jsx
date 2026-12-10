// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import App from "@/components/Dashboard";
import MatchDayPlanner from "@/components/MatchDayPlanner";
import { isoLocal } from "@/lib/dashboardData";
import { setPageView, clearPageView } from "@/lib/pageView";
import { withCoach, signInAsCoach } from "./helpers/coachFetch";

// Saves made on every tap, on a slow connection: a coach's ratings, the
// Parents can see switches and the game plan. One save per thing is out at a
// time and the newest choice waits its turn (lib/saveQueue.js), so an answer
// to an older save never puts back a choice made since; only the last answer
// or failure reaches the screen; a failure puts back what the server last
// kept, and the planner says "Saved" only once a plan has been kept. Every
// save here is held open until the test answers or fails it. Everyone and
// everything is made up.
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

const daysFromNow = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };
const makeData = (over = {}) => ({
  team: { name: "Test FC", division: "Div 1", ageGroup: "U8", coachPin: "", headCoach: "Byron", assistantCoach: "Dee" },
  players: [{ id: "p1", name: "Sam Smith", number: 7, position: "FWD" }, { id: "p2", name: "Milo Park", number: 8, position: "MID" }],
  fixtures: [{ id: "f1", round: 3, status: "upcoming", dateISO: daysFromNow(5), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", availability: {} }],
  sessions: [],
  isSample: false,
  ...over
});

// The narrow save routes, each save held until the test answers or fails it.
// The stand-in server keeps what it is sent (a ratings save merged over the
// player's block, as the real route does). `read` counts the answers the page
// has read.
let storage, gates, server, read;
const held = (path) => gates.filter((g) => g.path === path);
beforeEach(() => {
  gates = []; read = 0;
  server = { parentsSee: undefined, coach: {} };
  storage = { get: vi.fn(), set: vi.fn().mockResolvedValue({ ok: true }) };
  window.storage = storage;
  vi.stubGlobal("fetch", withCoach(vi.fn((url, init) => {
    const u = String(url);
    const path = ["/api/team-settings", "/api/player-coach", "/api/plan"].find((p) => u.includes(p));
    if (!path || init?.method !== "POST") return Promise.resolve({ ok: false, json: async () => ({}) });
    const body = JSON.parse(init.body);
    return new Promise((resolve) => gates.push({
      path, body, headers: init.headers,
      answer: () => {
        let json = { ok: true };
        // The switches sent, over those it has (as the real route does), answered whole.
        if (path === "/api/team-settings") { server.parentsSee = { ...server.parentsSee, ...body.parentsSee }; json = { ok: true, team: { parentsSee: server.parentsSee } }; }
        if (path === "/api/plan") server.plans = [...(server.plans || []), body];
        if (path === "/api/player-coach") {
          const was = server.coach[body.playerId] || {};
          // The real route keeps the note trimmed, so what it answers can differ from what was shown.
          server.coach[body.playerId] = { ...was, ...(body.ratings ? { ratings: body.ratings } : {}), ...(body.note !== undefined ? { note: String(body.note).trim() } : {}) };
          json = { ok: true, playerId: body.playerId, coach: server.coach[body.playerId] };
        }
        // The plan save reads no answer: it is counted as read when it lands.
        if (path === "/api/plan") read += 1;
        resolve({ ok: true, status: 200, json: async () => { read += 1; return json; } });
      },
      fail: (status = 500, json = {}) => { if (path === "/api/plan") read += 1; resolve({ ok: false, status, json: async () => { read += 1; return json; } }); }
    }));
  })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

const answered = async (n) => { await waitFor(() => expect(read).toBe(n)); await act(async () => {}); };
const chip = () => screen.getByRole("button", { name: "Viewing as" });
const openChip = async () => { fireEvent.click(await screen.findByRole("button", { name: "Viewing as" })); return screen.findByText("Viewing as", { selector: ".hs-title" }); };
const enterCoachMode = async () => {
  await screen.findByRole("button", { name: "Viewing as" });
  signInAsCoach();
  await waitFor(() => expect(chip().textContent).toBe("Coach"));
};
const openSettings = async () => {
  await openChip();
  fireEvent.click(await screen.findByText("Team settings"));
  // Every group down the page, as the tests below look across them.
  fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
  await screen.findByText("Team details");
};
const back = () => fireEvent.click(screen.getByRole("button", { name: "Back" }));
const load = async (data = makeData()) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); await enterCoachMode(); };

describe("Parents can see: a switch flipped while a save is out", () => {
  const sw = (name) => screen.getByRole("switch", { name });
  const isOn = (name) => sw(name).getAttribute("aria-checked") === "true";
  const PLAN = "Lineup and sub plan before kick-off";
  const LIVE = "Live score and clock";
  const open = async () => { await load(); await openSettings(); await screen.findByText("Parents can see"); };
  const sent = () => held("/api/team-settings").map((g) => g.body.parentsSee);

  it("the answer to the first leaves the second where it is, and the second goes next", async () => {
    await open();
    const live0 = isOn(LIVE);
    fireEvent.click(sw(PLAN));
    fireEvent.click(sw(LIVE));
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, !live0]);
    // One save out, with the switch it flipped alone: the second waits.
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toEqual({ planBeforeKickoff: true });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    // The first answer says the live score as it was: the screen keeps the newer place.
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, !live0]);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ liveScore: !live0 });
    // A third switch, made after the first answer, goes on its own too.
    fireEvent.click(sw("Everyone's minutes after the game"));
    await act(async () => { gates[1].answer(); });
    await answered(2);
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ everyoneMinutes: true });
    await act(async () => { gates[2].answer(); });
    await answered(3);
    expect(server.parentsSee).toEqual({ planBeforeKickoff: true, liveScore: !live0, everyoneMinutes: true });
    expect(isOn(LIVE)).toBe(!live0);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
  });

  it("a failure with a newer switch waiting says nothing and puts nothing back; the newer one is tried, with the one not kept", async () => {
    await open();
    const live0 = isOn(LIVE);
    fireEvent.click(sw(PLAN));
    fireEvent.click(sw(LIVE));
    await act(async () => { gates[0].fail(); });
    await answered(1);
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, !live0]);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ planBeforeKickoff: true, liveScore: !live0 });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, !live0]);
  });

  it("both not kept: back to how it was before either tap, not to the first tap", async () => {
    await open();
    const live0 = isOn(LIVE);
    const plan0 = isOn(PLAN);
    fireEvent.click(sw(PLAN));
    fireEvent.click(sw(LIVE)); // flipped while the first is out
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    await act(async () => { gates[1].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([plan0, live0]);
  });

  it("the last word a failure: back to what the server last kept, not to before the first tap, and said", async () => {
    await open();
    const live0 = isOn(LIVE);
    fireEvent.click(sw(PLAN));
    await act(async () => { gates[0].answer(); }); // kept: plan on
    await answered(1);
    fireEvent.click(sw(LIVE));
    await act(async () => { gates[1].fail(); }); // not kept
    await answered(2);
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, live0]);
  });

  it("the first kept while the second waits, then the second not kept: only the second goes back", async () => {
    await open();
    const live0 = isOn(LIVE);
    fireEvent.click(sw(PLAN));
    fireEvent.click(sw(LIVE));
    await act(async () => { gates[0].answer(); }); // plan on: kept
    await waitFor(() => expect(sent()).toHaveLength(2));
    await act(async () => { gates[1].fail(); }); // live score: not kept
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, live0]);
  });

  it("a card drawn again while the save is out still says when it was not kept", async () => {
    await open();
    const plan0 = isOn(PLAN);
    fireEvent.click(sw(PLAN));
    back();
    await waitFor(() => expect(screen.queryByText("Parents can see")).toBeNull());
    await openSettings();
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(isOn(PLAN)).toBe(plan0);
  });

  it("Team settings left and opened again with a save out joins the same queue", async () => {
    await open();
    fireEvent.click(sw(PLAN));
    back();
    await waitFor(() => expect(screen.queryByText("Parents can see")).toBeNull());
    await openSettings();
    const live0 = isOn(LIVE);
    fireEvent.click(sw(LIVE));
    expect(sent()).toHaveLength(1);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ liveScore: !live0 });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(server.parentsSee).toEqual({ planBeforeKickoff: true, liveScore: !live0 });
    expect([isOn(PLAN), isOn(LIVE)]).toEqual([true, !live0]);
  });
});

describe("Ratings: a rating tapped while a save is out", () => {
  const openPlayer = async () => {
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Squad"));
    fireEvent.click(await screen.findByText("Sam Smith"));
    await screen.findByText("Ratings");
  };
  const shown = (line) => screen.getByRole("button", { name: `${line} 1` }).closest(".swrow").querySelector(".note").textContent;
  const sent = () => held("/api/player-coach").map((g) => g.body);

  it("the first answer leaves later ratings on the screen, and the next save carries them all", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    fireEvent.click(screen.getByRole("button", { name: "DEF 4" }));
    expect([shown("GK"), shown("DEF")]).toEqual(["3", "4"]);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: null, MID: null, FWD: null } });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    // The GK answer knows nothing of DEF: DEF stays 4 on the screen.
    expect([shown("GK"), shown("DEF")]).toEqual(["3", "4"]);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: 4, MID: null, FWD: null } });
    fireEvent.click(screen.getByRole("button", { name: "MID 2" }));
    await act(async () => { gates[1].answer(); });
    await answered(2);
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2].ratings).toEqual({ GK: 3, DEF: 4, MID: 2, FWD: null });
    await act(async () => { gates[2].answer(); });
    await answered(3);
    expect(server.coach.p1.ratings).toEqual({ GK: 3, DEF: 4, MID: 2, FWD: null });
    expect([shown("GK"), shown("DEF"), shown("MID")]).toEqual(["3", "4", "2"]);
  });

  it("a note left while a rating is out goes with the next save, and the box is never rewritten while being typed in", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Strong left foot" } });
    fireEvent.blur(box);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Strong left foot, quick" } });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    // Still what the coach is typing.
    expect(box.value).toBe("Strong left foot, quick");
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", note: "Strong left foot" });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(box.value).toBe("Strong left foot, quick");
    fireEvent.blur(box);
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ playerId: "p1", note: "Strong left foot, quick" });
  });

  it("an answer bringing a note written elsewhere does not overwrite the box while the coach is typing", async () => {
    server.coach.p1 = { note: "Set on another phone" };
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Mine" } });
    await act(async () => { gates[0].answer(); }); // the answer carries the other phone's note
    await answered(1);
    expect(box.value).toBe("Mine");
    // Leaving the box sends what the coach typed.
    fireEvent.blur(box);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", note: "Mine" });
  });

  it("a rating and a note both made while a save is out go together in the next save", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    fireEvent.click(screen.getByRole("button", { name: "DEF 4" }));
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: 4, MID: null, FWD: null }, note: "Calm on the ball" });
  });

  it("a rating not kept while a note waits goes with the note: nothing is lost", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: null, MID: null, FWD: null }, note: "Calm on the ball" });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(shown("GK")).toBe("3");
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
  });

  it("a note not kept while a rating waits goes with the rating, and the box keeps it", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByRole("button", { name: "DEF 4" }));
    await act(async () => { gates[0].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", note: "Calm on the ball", ratings: { GK: null, DEF: 4, MID: null, FWD: null } });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(box.value).toBe("Calm on the ball");
    expect(shown("DEF")).toBe("4");
  });

  it("an answer that changes the note does not rewrite the box while the coach is in it", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "  Calm  " } });
    fireEvent.blur(box);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "  Calm on the ball" } });
    // The server keeps "Calm" (trimmed), which is not what the page sent: the box is left as typed.
    await act(async () => { gates[0].answer(); });
    await answered(1);
    expect(box.value).toBe("  Calm on the ball");
  });

  it("a note save not kept after the coach has left the box keeps the note in the box to try again", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(box.value).toBe("Calm on the ball");
    // Tapping in and out again sends it again.
    fireEvent.focus(box);
    fireEvent.blur(box);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", note: "Calm on the ball" });
  });

  it("a note not kept, then emptied by the coach: nothing is left to save, and the next rating goes alone", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].fail(); });
    await screen.findByText("Couldn't save — try again.");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    expect(sent()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: null, MID: null, FWD: null } });
  });

  it("a note not kept is still in the box when the player's screen is opened again, and goes with the next rating", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].fail(); });
    await screen.findByText("Couldn't save — try again.");
    back(); // leaving sends it again
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", note: "Calm on the ball" });
    await act(async () => { gates[1].fail(); });
    fireEvent.click(await screen.findByText("Sam Smith"));
    await screen.findByText("Ratings");
    expect(screen.getByLabelText("Coach note").value).toBe("Calm on the ball");
    expect(screen.getByText("Couldn't save — try again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: null, MID: null, FWD: null }, note: "Calm on the ball" });
    await act(async () => { gates[2].answer(); });
    await waitFor(() => expect(server.coach.p1.note).toBe("Calm on the ball"));
  });

  it("a note save that fails after the player's screen was opened again leaves the note in the new box", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box); // out
    back();
    fireEvent.click(await screen.findByText("Sam Smith"));
    await screen.findByText("Ratings");
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(screen.getByLabelText("Coach note").value).toBe("Calm on the ball");
  });

  it("a rating carrying a note not kept that fails again: the next rating carries the note again", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].fail(); });
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    await act(async () => { gates[1].fail(); });
    await screen.findByText("Couldn't save — try again.");
    expect(box.value).toBe("Calm on the ball");
    fireEvent.click(screen.getByRole("button", { name: "DEF 2" }));
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ playerId: "p1", ratings: { GK: null, DEF: 2, MID: null, FWD: null }, note: "Calm on the ball" });
  });

  it("the note is saved when the player screen is left with the coach still in the box", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    back();
    await waitFor(() => expect(sent()).toEqual([{ playerId: "p1", note: "Calm on the ball" }]));
  });

  it("a player screen opened again while the save is out still says when it was not kept", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    back();
    fireEvent.click(await screen.findByText("Sam Smith"));
    await screen.findByText("Ratings");
    await act(async () => { gates[0].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(shown("GK")).toBe("Not rated");
  });

  it("a note save that fails while the coach is typing more leaves the box as typed, and says so", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm" } });
    fireEvent.blur(box);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    await act(async () => { gates[0].fail(); });
    await answered(1);
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect(box.value).toBe("Calm on the ball");
    fireEvent.blur(box);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", note: "Calm on the ball" });
  });

  it("the last word a failure: back to the ratings the server last kept, and said", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    await act(async () => { gates[0].answer(); });
    await answered(1);
    fireEvent.click(screen.getByRole("button", { name: "DEF 4" }));
    fireEvent.click(screen.getByRole("button", { name: "MID 2" }));
    await act(async () => { gates[1].fail(); });
    await answered(2);
    // A newer rating was waiting: nothing said, nothing put back.
    expect([shown("DEF"), shown("MID")]).toEqual(["4", "2"]);
    expect(screen.queryByText("Couldn't save — try again.")).toBeNull();
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2].ratings).toEqual({ GK: 3, DEF: 4, MID: 2, FWD: null });
    await act(async () => { gates[2].fail(); });
    await answered(3);
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([shown("GK"), shown("DEF"), shown("MID")]).toEqual(["3", "Not rated", "Not rated"]);
  });

  it("the first rating kept while the second waits, then the second not kept: only the second goes back", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    fireEvent.click(screen.getByRole("button", { name: "DEF 4" }));
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    await act(async () => { gates[1].fail(); });
    expect(await screen.findByText("Couldn't save — try again.")).toBeTruthy();
    expect([shown("GK"), shown("DEF")]).toEqual(["3", "Not rated"]);
  });

  it("a note not kept goes with the next rating, so it is saved and not left looking saved", async () => {
    await load();
    await openPlayer();
    const box = screen.getByLabelText("Coach note");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Calm on the ball" } });
    fireEvent.blur(box);
    await act(async () => { gates[0].fail(); });
    await screen.findByText("Couldn't save — try again.");
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: null, MID: null, FWD: null }, note: "Calm on the ball" });
    await act(async () => { gates[1].answer(); });
    await answered(2);
    expect(server.coach.p1.note).toBe("Calm on the ball");
    // Kept now: the next rating goes on its own.
    fireEvent.click(screen.getByRole("button", { name: "DEF 2" }));
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ playerId: "p1", ratings: { GK: 3, DEF: 2, MID: null, FWD: null } });
  });

  it("each player has a queue of their own", async () => {
    await load();
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "GK 3" }));
    back();
    fireEvent.click(await screen.findByText("Milo Park"));
    await screen.findByText("Ratings");
    fireEvent.click(screen.getByRole("button", { name: "FWD 5" }));
    expect(sent().map((b) => b.playerId)).toEqual(["p1", "p2"]);
  });
});

describe("Planner: Saved only once a plan is kept", () => {
  // The planner on its own, its save a stand-in the test answers.
  const team = { team: { name: "Test FC", ageGroup: "U8" }, players: [{ id: "p1", name: "Sam Smith", number: 1 }, { id: "p2", name: "Ben Brown", number: 2 }, { id: "p3", name: "Cy Cole", number: 3 }], fixtures: [] };
  const game = { id: "f1", round: 5, dateISO: "2026-09-01", time: "09:00", opponent: "Wests", homeAway: "H", venue: "Perry Park", status: "upcoming", gk: "p1", availability: { p1: { status: "in" }, p2: { status: "in" }, p3: { status: "in" } } };
  let answers, onSavePlan;
  beforeEach(() => {
    answers = [];
    onSavePlan = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
  });
  const open = () => render(<MatchDayPlanner data={team} fixture={game} isCoach onSavePlan={onSavePlan} close={vi.fn()} />);
  const firstSave = () => waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(1), { timeout: 2500 });
  const NOT_SAVED = "Not saved yet. Trying again…";

  it("says Saved when the plan is kept, not when it is sent", async () => {
    open();
    await firstSave();
    expect(screen.queryByText("Saved")).toBeNull();
    await act(async () => { answers[0](true); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
  });

  // The opening save is kept, then the coach taps Much stronger and that save is not kept.
  const editNotKept = async () => {
    await firstSave();
    await act(async () => { answers[0](true); });
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    await act(async () => { answers[1](false); });
  };

  it("a plan not kept is said in the header, and sent again on closing", async () => {
    const view = open();
    await editNotKept();
    expect((await screen.findByRole("alert")).textContent).toBe(NOT_SAVED);
    expect(screen.queryByText("Saved")).toBeNull();
    view.unmount();
    expect(onSavePlan).toHaveBeenCalledTimes(3);
    expect(onSavePlan.mock.calls[2][1].opposition).toBe("hardest");
  });

  it("a plan not kept is sent again after 5 seconds, and Saved once it is kept", async () => {
    open();
    await editNotKept();
    await screen.findByText(NOT_SAVED);
    const at = Date.now();
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(3), { timeout: 7000 });
    expect(Date.now() - at).toBeGreaterThan(4000);
    await act(async () => { answers[2](true); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
  }, 12000);

  it("a save made on opening, with no edit, that is not kept is put back quietly and not sent again, not even on closing", async () => {
    const view = open();
    await firstSave();
    await act(async () => { answers[0](false); });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("alert")).toBeNull();
    view.unmount();
    expect(onSavePlan).toHaveBeenCalledTimes(1);
  });

  it("the opening save is marked as such, and an edit is not", async () => {
    open();
    await firstSave();
    expect(onSavePlan.mock.calls[0][3]).toEqual({ opening: true });
    await act(async () => { answers[0](true); });
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(onSavePlan.mock.calls[1][3]).toEqual({ opening: false });
  });

  it("after an opening save not kept, a redraw with nothing changed sends nothing", async () => {
    vi.useFakeTimers();
    try {
      const view = open();
      const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
      await wait(800);
      expect(onSavePlan).toHaveBeenCalledTimes(1);
      await act(async () => { answers[0](false); });
      // The page draws the planner again with new data, as after any change on the page.
      view.rerender(<MatchDayPlanner data={{ ...team, players: team.players.map((p) => ({ ...p })) }} fixture={{ ...game }} isCoach onSavePlan={onSavePlan} close={vi.fn()} />);
      await wait(3000);
      expect(onSavePlan).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).toBeNull();
      view.unmount();
      expect(onSavePlan).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // A plan as this planner stores it, made older: no opposition key (saved before that
  // setting), so what is shown differs from what is stored and opening sends a save.
  const storedOlder = async () => {
    const first = open();
    await firstSave();
    const plan = JSON.parse(JSON.stringify(onSavePlan.mock.calls[0][1]));
    await act(async () => { answers[0](true); });
    first.unmount();
    onSavePlan.mockClear();
    answers = [];
    delete plan.opposition;
    delete plan.updatedAt;
    return plan;
  };

  it("a finished game whose clock was left running, opened by a phone that only looks: its save is the opening one, and a failure is quiet", async () => {
    const base = await storedOlder();
    const plan = { ...base, timer: { running: true, elapsed: 0, anchorTs: Date.now() - 60 * 60 * 1000 } };
    const view = render(<MatchDayPlanner data={team} fixture={{ ...game, plan }} isCoach onSavePlan={onSavePlan} close={vi.fn()} />);
    await firstSave();
    expect(onSavePlan.mock.calls[0][3]).toEqual({ opening: true });
    await act(async () => { answers[0](false); });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("alert")).toBeNull();
    view.unmount();
    expect(onSavePlan).toHaveBeenCalledTimes(1);
  });

  it("the clock stops itself while the opening save is out, and that save fails: a redraw sends nothing, nor does closing", async () => {
    const base = await storedOlder();
    const cap = base.format.gameLength * 60;
    const plan = { ...base, timer: { running: true, elapsed: cap - 2, anchorTs: Date.now() } }; // two seconds to full time
    const view = render(<MatchDayPlanner data={team} fixture={{ ...game, plan }} isCoach onSavePlan={onSavePlan} close={vi.fn()} />);
    await firstSave();
    expect(onSavePlan.mock.calls[0][3]).toEqual({ opening: true });
    await screen.findByText("THAT'S FULL TIME", {}, { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 1500)); // the clock stops a moment after the banner
    await act(async () => { answers[0](false); });
    // The page draws the planner again with new data, as after any change on the page.
    view.rerender(<MatchDayPlanner data={{ ...team, players: team.players.map((p) => ({ ...p })) }} fixture={{ ...game, plan }} isCoach onSavePlan={onSavePlan} close={vi.fn()} />);
    await new Promise((r) => setTimeout(r, 1200));
    expect(onSavePlan).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    view.unmount();
    expect(onSavePlan).toHaveBeenCalledTimes(1);
  }, 12000);

  it("a plan the server refused says why and is not sent again until the next edit", async () => {
    const view = open();
    await firstSave();
    await act(async () => { answers[0](true); });
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    await act(async () => { answers[1]("sign in again"); });
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved: sign in again");
    await new Promise((r) => setTimeout(r, 900));
    expect(onSavePlan).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText("Stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(3), { timeout: 2500 });
    view.unmount();
    // Sent with the edit, not on closing as well.
    expect(onSavePlan).toHaveBeenCalledTimes(3);
  }, 12000);

  it("going back to the plan the server has clears the message, and nothing more is sent", async () => {
    open();
    await editNotKept();
    await screen.findByText(NOT_SAVED);
    fireEvent.click(screen.getByText("About even"));
    await waitFor(() => expect(screen.queryByText(NOT_SAVED)).toBeNull());
    await new Promise((r) => setTimeout(r, 900));
    expect(onSavePlan).toHaveBeenCalledTimes(2);
  });

  it("a later save kept after an undo that was not: the undo is sent again", async () => {
    // About even kept; Much stronger sent; About even tapped while it is out. Much stronger is kept,
    // the undo is not: the server has Much stronger, so About even must go again.
    open();
    await firstSave();
    await act(async () => { answers[0](true); });
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    fireEvent.click(screen.getByText("About even"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(3), { timeout: 2500 });
    await act(async () => { answers[1](true); });
    await act(async () => { answers[2](false); });
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(4), { timeout: 7000 });
    expect(onSavePlan.mock.calls[3][1].opposition).toBe("even");
  }, 12000);

  it("the undo is sent again even if the page draws the planner again while it waits", async () => {
    // As above; then the page redraws the planner (any change on the page does) before the retry.
    const view = open();
    await firstSave();
    await act(async () => { answers[0](true); });
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    fireEvent.click(screen.getByText("About even"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(3), { timeout: 2500 });
    await act(async () => { answers[1](true); });
    await act(async () => { answers[2](false); });
    await screen.findByText(NOT_SAVED);
    const same = (...a) => onSavePlan(...a);
    view.rerender(<MatchDayPlanner data={team} fixture={game} isCoach onSavePlan={same} close={vi.fn()} />);
    expect(screen.getByText(NOT_SAVED)).toBeTruthy();
    // The redraw is no edit: the plan still waits for its retry, not sent again at once.
    await new Promise((r) => setTimeout(r, 1200));
    expect(onSavePlan).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(4), { timeout: 7000 });
    expect(onSavePlan.mock.calls[3][1].opposition).toBe("even");
  }, 12000);

  it("waits longer each time a plan is not kept: 5 seconds, then 10", async () => {
    vi.useFakeTimers();
    try {
      open();
      const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
      await wait(800);
      expect(onSavePlan).toHaveBeenCalledTimes(1);
      await act(async () => { answers[0](true); });
      fireEvent.click(screen.getByText("Much stronger"));
      await wait(800);
      expect(onSavePlan).toHaveBeenCalledTimes(2);
      await act(async () => { answers[1](false); });
      await wait(4800);
      expect(onSavePlan).toHaveBeenCalledTimes(2);
      await wait(400);
      expect(onSavePlan).toHaveBeenCalledTimes(3);
      await act(async () => { answers[2](false); });
      await wait(9600);
      expect(onSavePlan).toHaveBeenCalledTimes(3);
      await wait(600);
      expect(onSavePlan).toHaveBeenCalledTimes(4);
      // Kept at last: the next failure waits 5 seconds again.
      await act(async () => { answers[3](true); });
      expect(screen.getByText("Saved")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a plan not kept goes again with the next edit, the keeper change included", async () => {
    open();
    await firstSave();
    await act(async () => { answers[0](true); });
    // The coach puts Cy in goal: block 1's keeper changes, and the duty with it.
    fireEvent.click(screen.getByText("Sam").closest("button"));
    await screen.findByText(/From the bench/i);
    fireEvent.click(screen.getAllByText(/^Cy/).at(-1));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(onSavePlan.mock.calls[1][2]).toBe("p3");
    await act(async () => { answers[1](false); });
    await screen.findByText(NOT_SAVED);
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(3), { timeout: 2500 });
    // Still carries the keeper change that was not kept.
    expect(onSavePlan.mock.calls[2][1].assignments[0].GK).toBe("p3");
    expect(onSavePlan.mock.calls[2][2]).toBe("p3");
    expect(onSavePlan.mock.calls[2][1].opposition).toBe("hardest");
  });

  it("read only (viewing as someone): said calmly, and nothing is sent again", async () => {
    onSavePlan = vi.fn(() => Promise.resolve(null));
    const view = open();
    await firstSave();
    expect((await screen.findByRole("status")).textContent).toBe("Read only: not saved");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    await new Promise((r) => setTimeout(r, 900));
    view.unmount();
    expect(onSavePlan).toHaveBeenCalledTimes(2);
  });

  it("the answer to an older plan says nothing once a newer one has been sent", async () => {
    open();
    await firstSave();
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2), { timeout: 2500 });
    await act(async () => { answers[0](false); });
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
    expect(screen.queryByText("Saved")).toBeNull();
    await act(async () => { answers[1](true); });
    expect(await screen.findByText("Saved")).toBeTruthy();
  });
});

describe("The game plan saved from the page", () => {
  const openPlanner = async () => {
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    fireEvent.click(document.querySelector(".mrow"));
    fireEvent.click(await screen.findByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
  };
  const sent = () => held("/api/plan").map((g) => g.body);
  const NOT_SAVED = "Not saved yet. Trying again…";

  it("one plan save per game is out at a time, and a failure while the planner is open is said there, not on the page", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByText("Much stronger"));
    await new Promise((r) => setTimeout(r, 900));
    // The newer plan waits for the first answer.
    expect(sent()).toHaveLength(1);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1].plan.opposition).toBe("hardest");
    await act(async () => { gates[1].fail(); });
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    expect(document.querySelector(".toast")).toBeNull();
  });

  it("closing with a plan not kept sends it again; if that fails too the page says so and the game's plan goes back to what was kept", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); }); // the plan as opened is kept
    await answered(1);
    fireEvent.click(screen.getByText("Weaker"));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    await act(async () => { gates[1].answer(); }); // Weaker is kept
    await answered(2);
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(sent()).toHaveLength(3), { timeout: 2500 });
    await act(async () => { gates[2].fail(); });
    await screen.findByText(NOT_SAVED);
    // The page leaves the newer plan be while the planner holds it: no fast resend.
    await new Promise((r) => setTimeout(r, 1200));
    expect(sent()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sent()).toHaveLength(4));
    expect(sent()[3].plan.opposition).toBe("hardest");
    await act(async () => { gates[3].fail(); });
    expect((await waitFor(() => { const t = document.querySelector(".toast"); expect(t).toBeTruthy(); return t; })).textContent).toBe("Couldn't save the game plan — it's back to the last one saved.");
    // Back to the plan kept (Weaker), not to nothing: opened again, the planner shows it.
    fireEvent.click(screen.getByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    expect(screen.getByText(/Mix it up/)).toBeTruthy();
    expect(screen.queryByText(/Strongest shape all game/)).toBeNull();
  }, 12000);

  it("closed and opened again while a save is out: the new planner sends what it shows behind it, and its own answer speaks", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    fireEvent.click(screen.getByText("Much stronger"));
    fireEvent.click(screen.getByRole("button", { name: "Close" })); // sends it at once
    await waitFor(() => expect(sent()).toHaveLength(2));
    fireEvent.click(await screen.findByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    expect(screen.getByText(/Strongest shape all game/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 900));
    await act(async () => { gates[1].fail(); }); // the save from before closing is not kept
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2].plan.opposition).toBe("hardest");
    expect(document.querySelector(".toast")).toBeNull();
    await act(async () => { gates[2].answer(); });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(server.plans.at(-1).plan.opposition).toBe("hardest");
  });

  it("a keeper change not kept while a newer plan waits still reaches the server with it", async () => {
    await load(makeData({ fixtures: [{ ...makeData().fixtures[0], gk: "p1" }] }));
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    // Milo in goal in block 1: sent with the keeper.
    fireEvent.click(screen.getByText("Sam").closest("button"));
    await screen.findByText(/From the bench/i);
    fireEvent.click(screen.getAllByText(/^Milo/).at(-1));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    expect(sent()[1].gk).toBe("p2");
    fireEvent.click(screen.getByText("Much stronger"));
    await new Promise((r) => setTimeout(r, 900));
    await act(async () => { gates[1].fail(); });
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toMatchObject({ gk: "p2", plan: { opposition: "hardest" } });
  });

  it("a keeper change not kept is sent again with the keeper, even though the page already shows the new keeper", async () => {
    await load(makeData({ fixtures: [{ ...makeData().fixtures[0], gk: "p1" }] }));
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    fireEvent.click(screen.getByText("Sam").closest("button"));
    await screen.findByText(/From the bench/i);
    fireEvent.click(screen.getAllByText(/^Milo/).at(-1));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    await act(async () => { gates[1].fail(); });
    await screen.findByText(NOT_SAVED);
    // The next edit goes before the retry, and carries the keeper.
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(sent()).toHaveLength(3), { timeout: 2500 });
    expect(sent()[2]).toMatchObject({ gk: "p2", plan: { opposition: "hardest" } });
  });

  it("a plan refused with words for the coach (the page's team can't be used now) says them in the planner", async () => {
    const GONE = "This page is for a team or role you can't use now. Reload the page.";
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    await act(async () => { gates[1].fail(403, { error: GONE }); });
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved: " + GONE);
    await new Promise((r) => setTimeout(r, 1500));
    expect(sent()).toHaveLength(2); // a refusal isn't sent again
  }, 12000);

  it("a plan refused (signed out) says why in the planner, is not sent again, and the page's copy goes back", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    await answered(1);
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    await act(async () => { gates[1].fail(401); });
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved: sign in again");
    await new Promise((r) => setTimeout(r, 1500));
    expect(sent()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await new Promise((r) => setTimeout(r, 300));
    expect(sent()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    expect(screen.getByText(/Balanced: fair minutes/)).toBeTruthy();
  }, 12000);

  it("a failure for one game while another game's planner is open is said once that planner is closed", async () => {
    const two = makeData({ fixtures: [makeData().fixtures[0], { ...makeData().fixtures[0], id: "f2", round: 4, dateISO: daysFromNow(12), opponent: "Lions" }] });
    await load(two);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    fireEvent.click([...document.querySelectorAll(".mrow")].find((r) => r.textContent.includes("Wests")));
    fireEvent.click(await screen.findByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); });
    fireEvent.click(screen.getByText("Much stronger"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    // Straight on to the other game's planner.
    back();
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Results"));
    fireEvent.click([...document.querySelectorAll(".mrow")].find((r) => r.textContent.includes("Lions")));
    fireEvent.click(await screen.findByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    await act(async () => { gates[1].fail(); });
    await new Promise((r) => setTimeout(r, 300));
    expect(document.querySelector(".toast")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.querySelector(".toast")?.textContent).toBe("Couldn't save the game plan — it's back to the last one saved."));
  });

  it("a plan kept while a newer one waits, then the newer not kept: the page goes back to the one kept, not before it", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); }); // About even kept
    await answered(1);
    fireEvent.click(screen.getByText("Weaker"));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    fireEvent.click(screen.getByText("Much stronger"));
    fireEvent.click(screen.getByRole("button", { name: "Close" })); // waits behind Weaker
    await act(async () => { gates[1].answer(); }); // Weaker kept, Much stronger waiting
    await waitFor(() => expect(sent()).toHaveLength(3));
    await act(async () => { gates[2].fail(); });
    await waitFor(() => expect(document.querySelector(".toast")?.textContent).toBe("Couldn't save the game plan — it's back to the last one saved."));
    fireEvent.click(screen.getByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    expect(screen.getByText(/Mix it up/)).toBeTruthy();
  });

  it("viewing as someone: the planner says read only, and no plan is sent", async () => {
    const hats = [{ role: "coach", playerIds: [], playerNames: [] }];
    const me = {
      mode: "account", email: "owner@example.com", admin: true, clubAdmin: false, realAdmin: true, viewingAs: "coach@a.com",
      teamSlug: "a", teamName: "Test FC", role: "coach", playerIds: [], playerNames: [], hats,
      teams: [{ teamSlug: "a", teamName: "Test FC", hats, mine: true }], canSwitch: false, memberships: []
    };
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn((url, init) => String(url).includes("/api/me") ? Promise.resolve({ ok: true, status: 200, json: async () => me }) : plain(url, init)));
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App />);
    await waitFor(() => expect(chip().textContent).toBe("Coach"));
    await openPlanner();
    fireEvent.click(screen.getByText("Much stronger"));
    expect(await screen.findByText("Read only: not saved", undefined, { timeout: 2500 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
    expect(sent()).toHaveLength(0);
  });

  it("closed and opened again while only the opening save is out: nothing is sent again and nothing is said when it fails", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 }); // the plan as opened
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    await new Promise((r) => setTimeout(r, 900));
    expect(sent()).toHaveLength(1);
    await act(async () => { gates[0].fail(); });
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await new Promise((r) => setTimeout(r, 300));
    expect(sent()).toHaveLength(1);
    expect(document.querySelector(".toast")).toBeNull();
  }, 12000);

  it("closed before the opening save is answered, and that save fails: nothing is said", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => { gates[0].fail(); });
    await new Promise((r) => setTimeout(r, 300));
    expect(document.querySelector(".toast")).toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it("closing with a plan not kept, the old way: kept plan only from the page before the first save", async () => {
    await load();
    await openPlanner();
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: 2500 });
    await act(async () => { gates[0].answer(); }); // the plan as opened is kept: About even
    await answered(1);
    fireEvent.click(screen.getByText("Much stronger"));
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 2500 });
    await act(async () => { gates[1].fail(); });
    await screen.findByText(NOT_SAVED);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2].plan.opposition).toBe("hardest");
    await act(async () => { gates[2].fail(); });
    expect((await waitFor(() => { const t = document.querySelector(".toast"); expect(t).toBeTruthy(); return t; })).textContent).toMatch(/^Couldn't save/);
    // The game's plan on the page is back to the one kept: opened again, the planner shows About even.
    fireEvent.click(screen.getByRole("button", { name: "Match day" }));
    await screen.findByRole("button", { name: "Close" });
    expect(screen.getByText(/Balanced: fair minutes/)).toBeTruthy();
    expect(screen.queryByText(/Strongest shape all game/)).toBeNull();
  });
});

// A save waiting its turn when its page is left (a client-side Back to the
// league page, say) goes after the page has gone, when the page's view
// (lib/pageView.js) is another page's or none. It still names the team of the
// page it was made on, and so can't land on the team another tab chose since.
describe("A save sent after its page has been left", () => {
  let mine = null;
  afterEach(() => { clearPageView(mine); mine = null; });
  const pageTeam = (g) => g.headers?.["X-Page-Team"];
  const open = async () => {
    mine = setPageView({ team: "team-a" }); // as the hub's host does
    storage.get.mockResolvedValue({ value: JSON.stringify(makeData()) });
    render(<App view={{ team: "team-a" }} />);
    await enterCoachMode();
    await openSettings();
  };
  // The page goes (its view first, as the host's layout cleanup runs before the
  // page's own), and another team's page is opened in its place.
  const leaveForTeamB = () => { clearPageView(mine); cleanup(); mine = setPageView({ team: "team-b" }); };

  it("Parents can see: the switch waiting behind a save out goes for the page's team", async () => {
    await open();
    await screen.findByText("Parents can see");
    fireEvent.click(screen.getByRole("switch", { name: "Lineup and sub plan before kick-off" }));
    fireEvent.click(screen.getByRole("switch", { name: "Live score and clock" }));
    expect(held("/api/team-settings")).toHaveLength(1);
    leaveForTeamB();
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(held("/api/team-settings")).toHaveLength(2));
    expect(held("/api/team-settings").map(pageTeam)).toEqual(["team-a", "team-a"]);
  });

  it("Match format: a change still inside its half second, sent as the page goes, goes for the page's team", async () => {
    await open();
    await screen.findByText("Match format");
    const inp = screen.getByText("Game length (minutes)").parentElement.querySelector("input");
    fireEvent.focus(inp);
    fireEvent.change(inp, { target: { value: "50" } });
    fireEvent.blur(inp);
    expect(held("/api/team-settings")).toHaveLength(0);
    leaveForTeamB();
    await waitFor(() => expect(held("/api/team-settings")).toHaveLength(1));
    expect(held("/api/team-settings")[0].body.matchFormat.gameLength).toBe(50);
    expect(pageTeam(held("/api/team-settings")[0])).toBe("team-a");
  });
});
