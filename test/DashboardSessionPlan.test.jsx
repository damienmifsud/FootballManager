// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import fs from "fs";
import path from "path";
import App from "@/components/Dashboard";
import { isoLocal } from "@/lib/dashboardData";
import { indexEntryOf, addDaysISO } from "@/lib/sessionPlan";
import { withCoach, signInAsCoach } from "./helpers/coachFetch";

// The Session plan card on a training in the real dashboard: who sees it, and
// that it opens the plan. The card's own states are in SessionPlan.test.jsx.
vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8"));
const ID = "p0123456789ab";
const today = new Date();
const todayISO = isoLocal(today);
// The plan is for the week today is in (weeks start on Monday).
const mondayISO = addDaysISO(todayISO, -((today.getDay() + 6) % 7));
const PLAN = { ...WEEK1, weekOf: mondayISO };
const ENTRY = indexEntryOf(ID, PLAN, { addedBy: "coach@a.com", addedAt: 1 });

const kids = [{ id: "p1", name: "Sam Smith", number: 7 }, { id: "p2", name: "Alex Smith", number: 8 }];
const training = (over = {}) => ({ id: "s1", title: "Training", kind: "training", recur: "once", dateISO: todayISO, time: "23:30", location: "JF O'Grady", availability: {}, ...over });
const makeData = ({ on = true, session = training() } = {}) => ({
  team: { name: "Test FC", division: "Div 1", ageGroup: "U9", coachPin: "", features: on ? { sessionPlans: true } : {} },
  players: kids, fixtures: [], sessions: [session], isSample: false
});
const parent = (() => {
  const hat = { role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"] };
  return { mode: "account", email: "mum@a.com", admin: false, clubAdmin: false, teamSlug: "a", teamName: "Test FC", role: "parent", playerIds: ["p1"], playerNames: ["Sam Smith"], hats: [hat], teams: [{ teamSlug: "a", teamName: "Test FC", hats: [hat] }], canSwitch: false, memberships: [] };
})();

function stubFetch({ me = null } = {}) {
  fetch.mockImplementation((url, init) => {
    const u = String(url);
    if (me && u.includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
    if (u.includes("/api/session-plan/page")) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    if (u.includes("/api/session-plan")) {
      if (init?.method === "POST") { const b = JSON.parse(init.body); return Promise.resolve({ ok: true, json: async () => ({ ok: true, plans: { [b.occ]: { plan: b.plan, session: b.session } } }) }); }
      if (u.includes("?id=")) return Promise.resolve({ ok: true, json: async () => ({ plan: { ...PLAN, id: ID } }) });
      return Promise.resolve({ ok: true, json: async () => ({ plans: [ENTRY] }) });
    }
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
}
const planCalls = () => fetch.mock.calls.filter((c) => String(c[0]).includes("/api/session-plan"));

let storage;
beforeEach(() => {
  storage = { get: vi.fn(), set: vi.fn().mockResolvedValue({ ok: true }) };
  window.storage = storage;
  vi.stubGlobal("fetch", withCoach(vi.fn()));
  stubFetch();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

const waitForLoaded = () => screen.findByRole("button", { name: "Viewing as" });
const load = (data) => { storage.get.mockResolvedValue({ value: JSON.stringify(data) }); render(<App />); return waitForLoaded(); };
const asCoach = async (data) => {
  await load(data);
  signInAsCoach();
  await waitFor(() => expect(screen.getByRole("button", { name: "Viewing as" }).textContent).toBe("Coach"));
};
const openTraining = async (title = "Training", label = "Who's training?") => {
  fireEvent.click((await screen.findAllByText(title, { selector: ".wk-title" }))[0].closest(".wk-row"));
  await screen.findByText(label, { selector: ".label" });
  await act(async () => {});
};
const card = () => screen.queryByRole("button", { name: "Session plan" });

describe("Session plan card on a training", () => {
  it("a coach sees the week's plan offered above Who's training?, and a tap opens it", async () => {
    await asCoach(makeData());
    await openTraining();
    const el = await screen.findByRole("button", { name: "Session plan" });
    expect(el.querySelector(".dc-val").textContent).toBe(WEEK1.sessions[0].title);
    expect(el.querySelector(".dc-meta").textContent).toBe("From Cycle 1 · Week 1. Tap to use it.");
    const who = screen.getByText("Who's training?", { selector: ".label" }).closest(".card");
    expect(el.compareDocumentPosition(who) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(el);
    expect(await screen.findByText("Start session")).toBeTruthy();
    expect(screen.getByText("Session 1 · 75 min")).toBeTruthy();
    // Back returns to the training, where the card now shows the plan as on.
    fireEvent.click(within(document.querySelector(".sp-take")).getByRole("button", { name: "Back" }));
    const again = await screen.findByRole("button", { name: "Session plan" });
    expect(again.querySelector(".dc-meta").textContent).toBe("Session 1 of 3 · 75 min · 3 blocks");
  });

  it("Change plan opens the library for that training", async () => {
    await asCoach(makeData({ session: training({ plans: { [todayISO]: { plan: ID, session: 1 } } }) }));
    await openTraining();
    fireEvent.click(await screen.findByRole("button", { name: "Session plan" }));
    fireEvent.click(await screen.findByText("Change plan"));
    expect(await screen.findByText("Session plans", { selector: "h2" })).toBeTruthy();
    expect(await screen.findByRole("group", { name: "Focus for the week" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make my own" })).toBeTruthy();
  });

  it("Edit on a coach's own session opens it as a form, from the plan screen", async () => {
    const OWN_ID = "p00000000000a";
    const mine = { format: "footballmgr-session-plan", version: 1, title: "Find the free player", ages: "U9", kit: [], source: { file: "", pages: 0 }, focus: { skill: "Dribbling", points: [] },
      sessions: [{ n: 1, kind: "Coach's own", title: "Find the free player", mins: 30, blocks: [{ n: 1, tag: "Play", name: "Arrival game", mins: 30, rules: ["Play."] }] }] };
    fetch.mockImplementation((url) => {
      const u = String(url);
      if (u.includes("?id=")) return Promise.resolve({ ok: true, json: async () => ({ plan: { ...mine, id: OWN_ID, owner: "coach", made: "ai", canEdit: true } }) });
      if (u.includes("/api/session-plan")) return Promise.resolve({ ok: true, json: async () => ({ plans: [{ ...indexEntryOf(OWN_ID, mine, { owner: "coach", made: "ai" }), mine: true }] }) });
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
    await asCoach(makeData({ session: training({ plans: { [todayISO]: { plan: OWN_ID, session: 1 } } }) }));
    await openTraining();
    fireEvent.click(await screen.findByRole("button", { name: "Session plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByText("Edit session", { selector: "h2" })).toBeTruthy();
    expect((await screen.findByLabelText("Title")).value).toBe("Find the free player");
  });

  it("no card, and no call for plans, with Session plans switched off", async () => {
    await asCoach(makeData({ on: false }));
    await openTraining();
    expect(card()).toBeNull();
    expect(planCalls()).toEqual([]);
  });

  it("no card for a parent, even on a training with a plan on it", async () => {
    stubFetch({ me: parent });
    await load(makeData({ session: training({ plans: { [todayISO]: { plan: ID, session: 1 } } }) }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Viewing as" }).textContent).toBe("Parent of Sam"));
    await openTraining();
    expect(card()).toBeNull();
    expect(planCalls()).toEqual([]);
  });

  it("no card on an activity that isn't a training", async () => {
    await asCoach(makeData({ session: training({ title: "Team photos", kind: "event" }) }));
    await openTraining("Team photos", "Who's coming?");
    expect(card()).toBeNull();
    expect(planCalls()).toEqual([]);
  });
});
