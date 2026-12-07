// @vitest-environment jsdom
import { describe, it, expect, afterEach, afterAll, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import App from "@/components/Dashboard";
import { planSummaries, planByKey } from "@/lib/sessionPlans";

vi.mock("next-auth/react", () => ({ signOut: vi.fn().mockResolvedValue(undefined) }));

// Wednesday 13 January 2027: Cycle 1 · Week 1 is this week's plan.
vi.hoisted(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2027, 0, 13, 12, 0, 0)); });
afterAll(() => { vi.useRealTimers(); });

// The club's session plans in the team hub: a coach gets the card on Home,
// the list, a plan in full, and the plan on a training session's sheet. A
// parent gets none of it, and the plans are never asked for.
const DATA = {
  team: { name: "Olympic FC U10 Reds", division: "Div 1", ageGroup: "U10", coachPin: "", club: "olympic-fc", season: { startISO: "2027-01-01", endISO: "2027-12-31" } },
  players: [{ id: "p1", name: "Sam Smith", number: 7, position: "FWD" }],
  fixtures: [],
  sessions: [{ id: "s1", title: "Training", kind: "training", recur: "once", dateISO: "2027-01-14", time: "17:30", endTime: "18:45", location: "Goodwin Park", notes: "" }],
  isSample: false
};
const account = (role, extra = {}) => ({
  mode: "account", email: "x@a.com", teamSlug: "a", teamName: DATA.team.name, role,
  playerIds: role === "parent" ? ["p1"] : [], playerNames: role === "parent" ? ["Sam Smith"] : [],
  hats: [{ role, label: role }], teams: [], canSwitch: false, memberships: [], ...extra
});

let fetchMock;
function start(me) {
  window.storage = { get: vi.fn().mockResolvedValue({ value: JSON.stringify(DATA) }), set: vi.fn().mockResolvedValue({ ok: true }) };
  fetchMock = vi.fn((url) => {
    const u = String(url);
    if (u.includes("/api/me")) return Promise.resolve({ ok: true, json: async () => me });
    if (u.includes("/api/session-plans?key=")) {
      const plan = planByKey("olympic-fc", decodeURIComponent(u.split("key=")[1]));
      return Promise.resolve(plan ? { ok: true, json: async () => ({ plan }) } : { ok: false, status: 404, json: async () => ({}) });
    }
    if (u.includes("/api/session-plans")) return Promise.resolve({ ok: true, json: async () => ({ plans: planSummaries("olympic-fc") }) });
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
}
const askedForPlans = () => fetchMock.mock.calls.some(([u]) => String(u).includes("/api/session-plans"));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.storage; });

describe("a coach", () => {
  it("sees this week's plan on Home and opens it", async () => {
    start(account("coach"));
    const open = await screen.findByRole("button", { name: "Open the session plan, Cycle 1 · Week 1" });
    expect(screen.getByText("This week's session plan")).toBeTruthy();
    fireEvent.click(open);
    // The plan: its focus, what to bring, and Session 1's blocks.
    expect(await screen.findByText("Forward passing")).toBeTruthy();
    expect(document.querySelector(".head .hname").textContent).toBe("Cycle 1 · Week 1");
    expect(document.querySelector(".head .hkick").textContent).toBe("11 to 17 Jan 2027");
    expect(screen.getByText("Mini goals")).toBeTruthy();
    expect(screen.getAllByText("Possession to Gates").length).toBe(2); // at a glance, and its own card
    expect(screen.getByText("5 gates, 2m wide")).toBeTruthy();
    expect(screen.getAllByText("U9–U10").length).toBeGreaterThan(0);
    // Session 2 and game day are a tap away.
    fireEvent.click(screen.getByRole("tab", { name: "Session 2" }));
    expect(screen.getByText("Individual skills & ball mastery")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Game day" }));
    expect(screen.getByText("Look for")).toBeTruthy();
    expect(screen.getByText("Coaching style")).toBeTruthy();
  });

  it("lists every plan by week, this week's marked", async () => {
    start(account("coach"));
    fireEvent.click(await screen.findByRole("button", { name: "All plans ›" }));
    expect(document.querySelector(".head .hname").textContent).toBe("Session plans");
    expect(screen.getAllByText(/^Cycle 1 · Week \d$/).length).toBe(5);
    expect(screen.getByText("This week")).toBeTruthy();
    fireEvent.click(screen.getByText("Cycle 1 · Week 5"));
    expect(await screen.findByText("Arrival Games · King of the Court", { selector: ".sp-big" })).toBeTruthy();
    expect(screen.getByText("Free play · 10 min")).toBeTruthy();
  });

  it("opens the week's plan from a training session", async () => {
    start(account("coach"));
    await screen.findByRole("button", { name: "Open the session plan, Cycle 1 · Week 1" });
    fireEvent.click(screen.getByText("Training", { selector: ".wk-title" }));
    const line = await screen.findByText("Session plan for this week");
    fireEvent.click(line);
    expect(await screen.findByText("Forward passing")).toBeTruthy();
    expect(document.querySelector(".sheet")).toBeNull();
  });

  it("says so when a plan can't be loaded, and tries again", async () => {
    start(account("coach"));
    const open = await screen.findByRole("button", { name: "Open the session plan, Cycle 1 · Week 1" });
    let fail = true;
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url) => (fail && String(url).includes("key=") ? Promise.reject(new Error("offline")) : base(url)));
    fireEvent.click(open);
    expect(await screen.findByText("Couldn't load this plan")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Forward passing")).toBeTruthy();
  });
});

describe("everyone else", () => {
  it("a parent sees no plan anywhere, and none is asked for", async () => {
    start(account("parent"));
    await screen.findByRole("button", { name: "Viewing as" });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/me"))).toBe(true));
    fireEvent.click(await screen.findByText("Training", { selector: ".wk-title" }));
    await screen.findByText("Who's training?");
    expect(screen.queryByText("Session plan for this week")).toBeNull();
    expect(screen.queryByText("This week's session plan")).toBeNull();
    expect(askedForPlans()).toBe(false);
  });

  it("a club admin looking at the team sees them", async () => {
    start(account("viewer", { clubAdmin: true }));
    expect(await screen.findByRole("button", { name: "Open the session plan, Cycle 1 · Week 1" })).toBeTruthy();
  });

  it("a view-only login does not", async () => {
    start(account("viewer"));
    await screen.findByRole("button", { name: "Viewing as" });
    await new Promise((r) => setTimeout(r, 30));
    expect(askedForPlans()).toBe(false);
  });
});
