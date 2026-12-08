// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within, act, waitFor } from "@testing-library/react";
import fs from "fs";
import path from "path";
import SessionPlan, { SessionPlanCard, SessionPlansSheet } from "@/components/SessionPlan";
import { indexEntryOf } from "@/lib/sessionPlan";

// The session plan screens (components/SessionPlan.jsx), on the club's own
// week 1 plan: the plan screen, a block's Set up and Coach tabs, the clock,
// game day, and the card and chooser that put a plan on a training.
const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "test", "fixtures", "session-plan-cycle1-week1.json"), "utf8"));
const WEEK2 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "test", "fixtures", "session-plan-cycle1-week2.json"), "utf8"));
const ID = "p0123456789ab", ID2 = "pba9876543210";
const ENTRY = indexEntryOf(ID, WEEK1, { addedBy: "coach@a.com", addedAt: 1 });
const ENTRY2 = indexEntryOf(ID2, WEEK2, { addedBy: "coach@a.com", addedAt: 2 });

// A Tuesday, Thursday and Saturday training in the plan's week (11 Jan 2027).
const makeData = ({ ageGroup = "U9", plans } = {}) => ({
  team: { name: "U9 Academy", ageGroup, features: { sessionPlans: true }, season: { startISO: "2027-01-01", endISO: "2027-12-31" } },
  players: [],
  fixtures: [],
  sessions: [
    { id: "tue", title: "Training", kind: "training", recur: "weekly", startISO: "2027-01-01", untilISO: "2027-12-31", weekday: 2, time: "16:30", endTime: "17:45", ...(plans ? { plans } : {}) },
    { id: "thu", title: "Training", kind: "training", recur: "weekly", startISO: "2027-01-01", untilISO: "2027-12-31", weekday: 4, time: "16:30" },
    { id: "sat", title: "Training", kind: "training", recur: "weekly", startISO: "2027-01-01", untilISO: "2027-12-31", weekday: 6, time: "08:00" }
  ]
});
const ON = (session) => ({ "2027-01-12": { plan: ID, session } });

const json = (body, ok = true, status = ok ? 200 : 500) => Promise.resolve({ ok, status, json: async () => body });
// fetch under test: the library, one plan, its pages, and the attach route.
function stubFetch({ index = [ENTRY], pages = false, attach } = {}) {
  fetch.mockImplementation((url, init) => {
    const u = String(url);
    if (u.includes("/api/session-plan/page")) {
      if (!pages) return json({}, false, 404);
      return Promise.resolve({ ok: true, headers: { get: (k) => ({ "X-Page-Width": "1600", "X-Page-Height": "900" })[k] }, blob: async () => new Blob(["x"]) });
    }
    if (init?.method === "POST") return attach ? attach(JSON.parse(init.body)) : json({}, false);
    if (u.includes("?id=")) return json({ plan: { ...WEEK1, id: ID } });
    return json({ plans: index });
  });
}
const posts = () => fetch.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(c[1].body));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  let n = 0;
  URL.createObjectURL = vi.fn(() => "blob:page-" + ++n);
  URL.revokeObjectURL = vi.fn();
  stubFetch();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const openPlan = async ({ session = 1, ageGroup, close = vi.fn(), change = vi.fn() } = {}) => {
  render(<SessionPlan data={makeData({ ageGroup, plans: ON(session) })} sessionId="tue" occ="2027-01-12" named={{}} close={close} change={change} />);
  await screen.findByText("Start session");
  return { close, change };
};
const openBlock = async (name, opts) => {
  const fns = await openPlan(opts);
  fireEvent.click(screen.getByText(name, { selector: ".sp-name" }).closest("button"));
  await screen.findByRole("tab", { name: "Set up" });
  return fns;
};
const fact = (k) => [...document.querySelectorAll(".sp-fact")].find((r) => r.querySelector(".sp-k").textContent === k)?.querySelector(".sp-v").textContent;
const timer = () => screen.getByRole("timer").textContent;
const pass = (ms) => act(() => { vi.advanceTimersByTime(ms); });

describe("the plan screen", () => {
  it("shows the session in the plan's own words: title, minutes, blocks, focus and kit", async () => {
    const { close, change } = await openPlan();
    expect(document.querySelector(".head .hname").textContent).toBe("Session plan");
    expect(document.querySelector(".head .hkick").textContent).toBe("Tue, 12 Jan · 16:30 – 17:45");
    expect(screen.getByText("Session 1 · 75 min")).toBeTruthy();
    expect(screen.getByText(WEEK1.sessions[0].title, { selector: ".sp-title" })).toBeTruthy();
    expect(screen.getByText("Play – Practice – Play", { selector: ".sp-kind" })).toBeTruthy();
    expect([...document.querySelectorAll(".sp-mins span")].map((e) => e.textContent)).toEqual(["15min", "30min", "25min"]);
    const rows = [...document.querySelectorAll(".sp-row")];
    expect(rows.map((r) => r.querySelector(".sp-name").textContent)).toEqual(["Possession to Gates", "Three-Zone Transfer", "End-Zone Game · 2 × 3v3"]);
    expect(rows.map((r) => r.querySelector(".sp-min").textContent)).toEqual(["15 min", "30 min", "25 min"]);
    expect(rows[0].querySelector(".sp-sub").textContent).toBe("Play · 2 pitches of 4v2");
    expect([...document.querySelectorAll(".sp-kit span")].map((e) => e.textContent)).toEqual(WEEK1.kit);
    fireEvent.click(screen.getByText("Change plan"));
    expect(change).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("says so when the plan can't be read, and tries again", async () => {
    fetch.mockImplementation(() => json({}, false, 404));
    render(<SessionPlan data={makeData({ plans: ON(1) })} sessionId="tue" occ="2027-01-12" named={{}} close={() => {}} change={() => {}} />);
    expect(await screen.findByText("Couldn't load this plan")).toBeTruthy();
    stubFetch();
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Start session")).toBeTruthy();
  });
});

describe("a block", () => {
  it("Set up: the facts, how it works, and more from the plan", async () => {
    await openBlock("Three-Zone Transfer");
    expect(document.querySelector(".head .hname").textContent).toBe("Three-Zone Transfer");
    expect(document.querySelector(".head .hkick").textContent).toBe("Practice · 30 min · block 2 of 3");
    expect(screen.getByRole("tab", { name: "Set up" }).getAttribute("aria-selected")).toBe("true");
    expect(fact("Area")).toBe("30 × 20m, 3 zones of 10m");
    expect(fact("Players")).toBe(WEEK1.sessions[0].blocks[1].setup[1].v);
    const b = WEEK1.sessions[0].blocks[1];
    expect([...document.querySelectorAll(".sp-steps li")].map((e) => e.textContent)).toEqual(b.rules);
    expect(screen.queryByText(b.link)).toBeNull();
    fireEvent.click(screen.getByText("More from the plan").closest("button"));
    expect(screen.getByText(b.link)).toBeTruthy();
    expect(screen.queryByRole("timer")).toBeNull();
  });

  it("Coach: the points, the question, easier and harder, word for word", async () => {
    await openBlock("Three-Zone Transfer");
    fireEvent.click(screen.getByRole("tab", { name: "Coach" }));
    const b = WEEK1.sessions[0].blocks[1];
    expect([...document.querySelectorAll(".sp-cue")].map((e) => [e.querySelector(".sp-cw").textContent, e.querySelector(".sp-cl").textContent]))
      .toEqual(b.points.map((p) => [p.word, p.line]));
    expect(document.querySelector(".sp-q").textContent).toBe(b.ask);
    expect(document.querySelector(".sp-step.easier .v").textContent).toBe(b.easier);
    expect(document.querySelector(".sp-step.harder .v").textContent).toBe(b.harder);
    expect(timer()).toBe("30:00");
    expect(document.querySelector(".sp-stages")).toBeNull(); // no stages in this block
  });

  it("sizes follow the team's age: U9 and U11 see their own area", async () => {
    await openBlock("Possession to Gates", { ageGroup: "U9" });
    expect(fact("Area")).toBe("25 × 20m");
    cleanup();
    await openBlock("Possession to Gates", { ageGroup: "U11" });
    expect(fact("Area")).toBe("30 × 25m");
    cleanup();
    // "default" is what an age outside the named bands gets.
    await openBlock("End-Zone Game · 2 × 3v3", { ageGroup: "U11" });
    expect(fact("Area")).toBe("30 × 20m");
  });

  it("the diagram is the plan's own page, and opens whole", async () => {
    stubFetch({ pages: true });
    await openBlock("Possession to Gates");
    const img = await screen.findByAltText("2 pitches · 4v2 on each · 5 gates");
    expect(img.getAttribute("src")).toMatch(/^blob:page-/);
    fireEvent.click(screen.getByRole("button", { name: "Open page 1 of the plan as sent" }));
    const whole = screen.getByRole("dialog", { name: "Page 1 of the plan as sent" });
    expect(within(whole).getByAltText("Page 1 of the plan").getAttribute("src")).toBe(img.getAttribute("src"));
    fireEvent.click(within(whole).getByRole("button", { name: "Zoom in" }));
    expect(within(whole).getByAltText("Page 1 of the plan").style.width).toBe("175%");
    fireEvent.click(within(whole).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stages show where the plan times every stage", async () => {
    await openBlock("1v1 → 2v2 → 3v3", { session: 2 });
    fireEvent.click(screen.getByRole("tab", { name: "Coach" }));
    expect([...document.querySelectorAll(".sp-stages span")].map((e) => e.textContent)).toEqual(["1v110 min", "2v28 min", "3v37 min"]);
  });

  it("Start block, Next and Finish session walk the session", async () => {
    await openBlock("Possession to Gates");
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    expect(screen.getByRole("tab", { name: "Coach" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Next: Three-Zone Transfer · 30 min" }));
    expect(document.querySelector(".head .hname").textContent).toBe("Three-Zone Transfer");
    expect(screen.getByRole("tab", { name: "Set up" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    fireEvent.click(screen.getByRole("button", { name: "Next: End-Zone Game · 2 × 3v3 · 25 min" }));
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    expect(screen.getByText("Start session")).toBeTruthy();
  });
});

describe("the clock", () => {
  it("starts, pauses, resumes and restarts", async () => {
    await openBlock("Possession to Gates");
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    expect(timer()).toBe("15:00");
    expect(screen.getByText("Running")).toBeTruthy();
    pass(61_000);
    expect(timer()).toBe("13:59");

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByText("Paused")).toBeTruthy();
    pass(30_000);
    expect(timer()).toBe("13:59");

    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    pass(59_000);
    expect(timer()).toBe("13:00");

    pass(13 * 60_000);
    expect(timer()).toBe("00:00");
    expect(screen.getByText("Time")).toBeTruthy();
    pass(5_000);
    expect(timer()).toBe("00:00");

    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(timer()).toBe("15:00");
    pass(1_000);
    expect(timer()).toBe("14:59");
  });

  it("keeps the screen awake while it runs, where the browser can", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
    await openBlock("Possession to Gates");
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("screen"));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    delete navigator.wakeLock;
  });

  it("is each block's own: the next block starts from its own minutes", async () => {
    await openBlock("Possession to Gates");
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    pass(120_000);
    fireEvent.click(screen.getByRole("button", { name: "Next: Three-Zone Transfer · 30 min" }));
    fireEvent.click(screen.getByRole("tab", { name: "Coach" }));
    expect(timer()).toBe("30:00");
    expect(screen.getByText("Ready")).toBeTruthy();
  });
});

describe("game day", () => {
  it("the plan screen lists what to look for and the game conditions", async () => {
    await openPlan({ session: 3 });
    const g = WEEK1.sessions[2];
    expect(screen.getByText("Game day · Use it", { selector: ".sp-title" })).toBeTruthy();
    const lists = [...document.querySelectorAll(".sp-list")].map((ul) => [...ul.querySelectorAll("li")].map((li) => li.textContent));
    expect(lists).toEqual([g.lookFor, g.conditions]);
    expect([...document.querySelectorAll(".sp-row .sp-name")].map((e) => e.textContent)).toEqual(["Skill carousel", "Fun competition", "Internal games", "Tournament finish"]);
  });

  it("a game day block: conditions to set up, ticks to look for, and the coaching style", async () => {
    await openBlock("Internal games", { session: 3 });
    const g = WEEK1.sessions[2];
    expect([...document.querySelectorAll(".sp-list li")].map((e) => e.textContent)).toEqual(g.conditions);
    fireEvent.click(screen.getByRole("button", { name: "Start block" }));
    expect(timer()).toBe("35:00");
    const ticks = [...document.querySelectorAll(".sp-look")];
    expect(ticks.map((e) => e.textContent)).toEqual(g.lookFor);
    expect(ticks.map((e) => e.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "false"]);
    fireEvent.click(ticks[1]);
    expect([...document.querySelectorAll(".sp-look")].map((e) => e.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
    fireEvent.click(document.querySelectorAll(".sp-look")[1]);
    expect(document.querySelectorAll(".sp-look.on")).toHaveLength(0);
    expect([...document.querySelectorAll(".sp-list li")].map((e) => e.textContent)).toEqual(g.style);
    expect(document.querySelector(".sp-cue")).toBeNull();
  });
});

describe("the card on a training", () => {
  const card = (props = {}) => {
    const fns = { setModal: vi.fn(), patchLocal: vi.fn(), showToast: vi.fn() };
    const data = props.data || makeData();
    const s = data.sessions.find((x) => x.id === (props.s || "tue"));
    render(<SessionPlanCard data={data} s={s} occ={props.occ || "2027-01-12"} named={{}} {...fns} />);
    return fns;
  };
  const text = () => [".dc-val", ".dc-meta"].map((q) => document.querySelector(q).textContent);

  it("attached: the session's title and what's in it; a tap opens the plan", async () => {
    const { setModal } = card({ data: makeData({ plans: ON(2) }) });
    const el = await screen.findByRole("button", { name: "Session plan" });
    expect(text()).toEqual(["Olympic Five, evasion & duels", "Session 2 of 3 · 75 min · 4 blocks"]);
    fireEvent.click(el);
    expect(setModal).toHaveBeenCalledWith({ type: "sessionPlan", payload: { sessionId: "tue", occ: "2027-01-12" } });
    expect(posts()).toEqual([]);
  });

  it("offered: the week's plan in date order, and one tap puts it on", async () => {
    stubFetch({ attach: (body) => json({ ok: true, plans: { [body.occ]: { plan: body.plan, session: body.session } } }) });
    const { setModal, patchLocal } = card({ s: "thu", occ: "2027-01-14" });
    const el = await screen.findByRole("button", { name: "Session plan" });
    expect(text()).toEqual(["Olympic Five, evasion & duels", "From Cycle 1 · Week 1. Tap to use it."]);
    expect(posts()).toEqual([]); // nothing goes on by itself
    fireEvent.click(el);
    await waitFor(() => expect(setModal).toHaveBeenCalledWith({ type: "sessionPlan", payload: { sessionId: "thu", occ: "2027-01-14" } }));
    expect(posts()).toEqual([{ action: "attach", sessionId: "thu", occ: "2027-01-14", plan: ID, session: 2 }]);
    const next = patchLocal.mock.calls[0][0](makeData());
    expect(next.sessions[1].plans).toEqual({ "2027-01-14": { plan: ID, session: 2 } });
    expect(next.sessions[0].plans).toBeUndefined();
  });

  it("offered, and the save fails: says so and opens nothing", async () => {
    const { setModal, showToast } = card();
    fireEvent.click(await screen.findByRole("button", { name: "Session plan" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Couldn't save. Try again."));
    expect(setModal).not.toHaveBeenCalled();
  });

  it("no plan for the week: No plan yet, and a tap opens the library", async () => {
    const { setModal } = card({ occ: "2027-02-02" });
    const el = await screen.findByRole("button", { name: "Session plan" });
    expect(text()).toEqual(["No plan yet", "Add the week's plan"]);
    fireEvent.click(el);
    expect(setModal).toHaveBeenCalledWith({ type: "sessionPlans", payload: { sessionId: "tue", occ: "2027-02-02" } });
  });

  it("shows nothing when the library can't be read", async () => {
    fetch.mockImplementation(() => json({ error: "Session plans aren't switched on for this team." }, false, 403));
    card();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Session plan" })).toBeNull();
  });
});

describe("the chooser", () => {
  const sheet = (props = {}) => {
    const fns = { setModal: vi.fn(), patchLocal: vi.fn(), showToast: vi.fn(), close: vi.fn(), loadPdf: vi.fn() };
    render(<SessionPlansSheet data={props.data || makeData()} payload={{ sessionId: "tue", occ: "2027-01-12" }} named={{}} {...fns} />);
    return fns;
  };
  const sections = () => [...document.querySelectorAll(".lib-sec .label")].map((e) => e.textContent);

  it("lists this week's plan first, then the ones coming up", async () => {
    stubFetch({ index: [ENTRY2, ENTRY] });
    sheet();
    expect(await screen.findByText("Cycle 1 · Week 1")).toBeTruthy();
    expect(screen.getByText("For training on Tue 12 Jan · 16:30")).toBeTruthy();
    expect(sections()).toEqual(["This week", "Coming up"]);
    expect([...document.querySelectorAll(".lib-row .wk-title")].map((e) => e.textContent)).toEqual(["Cycle 1 · Week 1", "Cycle 1 · Week 2"]);
    expect(document.querySelector(".lib-row.now .wk-meta").textContent).toBe("Passing & receiving · Forward passing");
  });

  it("an empty library says so and offers Add a plan", async () => {
    stubFetch({ index: [] });
    sheet();
    expect(await screen.findByText("No plans yet. Add the plan the club sent for this week.")).toBeTruthy();
    fireEvent.click(screen.getByText("Add a plan"));
    expect(screen.getByLabelText("Plan PDF")).toBeTruthy();
    expect(screen.getByLabelText("Plan data file")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add plan" }).disabled).toBe(true);
  });

  it("a plan opens on the session this training is offered, and Use puts it on", async () => {
    stubFetch({ attach: (body) => json({ ok: true, plans: { [body.occ]: { plan: body.plan, session: body.session } } }) });
    const { setModal } = sheet();
    fireEvent.click((await screen.findByText("Cycle 1 · Week 1")).closest("button"));
    expect(screen.getByRole("tab", { name: "Session 1" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("This training")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Game day" }));
    expect(screen.getByText("3rd training that week")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use on Tue 12 Jan" }));
    await waitFor(() => expect(setModal).toHaveBeenCalledWith({ type: "sessionPlan", payload: { sessionId: "tue", occ: "2027-01-12" } }));
    expect(posts()).toEqual([{ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: ID, session: 3 }]);
  });

  it("a plan already on the training can be taken off", async () => {
    stubFetch({ attach: () => json({ ok: true, plans: {} }) });
    const { patchLocal, showToast } = sheet({ data: makeData({ plans: ON(1) }) });
    fireEvent.click((await screen.findByText("Cycle 1 · Week 1")).closest("button"));
    fireEvent.click(screen.getByRole("button", { name: "Take it off this training" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Plan taken off this training"));
    expect(posts()).toEqual([{ action: "detach", sessionId: "tue", occ: "2027-01-12" }]);
    expect(patchLocal.mock.calls[0][0](makeData({ plans: ON(1) })).sessions[0].plans).toEqual({});
  });

  it("deleting asks first, and says it is for every team", async () => {
    const { showToast } = sheet();
    fireEvent.click((await screen.findByText("Cycle 1 · Week 1")).closest("button"));
    fireEvent.click(screen.getByText("Delete this plan from the library"));
    expect(fetch.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false);
    fetch.mockImplementation((url, init) => (init?.method === "DELETE" ? json({ ok: true }) : json({ plans: [] })));
    fireEvent.click(screen.getByRole("button", { name: "Delete for every team" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Plan deleted"));
    expect(fetch.mock.calls.find((c) => c[1]?.method === "DELETE")[0]).toBe("/api/session-plan?id=" + ID);
    expect(await screen.findByText("No plans yet. Add the plan the club sent for this week.")).toBeTruthy();
  });
});
