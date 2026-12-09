// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within, act, waitFor } from "@testing-library/react";
import fs from "fs";
import path from "path";
import SessionPlan, { SessionPlanCard, SessionPlansSheet } from "@/components/SessionPlan";
import { indexEntryOf, sanitizePlan, PLAN_FORMAT } from "@/lib/sessionPlan";

// The session plan screens (components/SessionPlan.jsx), on the club's own
// week 1 plan: the plan screen, a block's Set up and Coach tabs, the clock,
// game day, and the card and chooser that put a plan on a training.
const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8"));
const WEEK2 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week2.json"), "utf8"));
const ID = "p0123456789ab", ID2 = "pba9876543210";
const ENTRY = indexEntryOf(ID, WEEK1, { addedBy: "coach@a.com", addedAt: 1 });
const ENTRY2 = indexEntryOf(ID2, WEEK2, { addedBy: "coach@a.com", addedAt: 2 });
// A coach's own, drafted with the assistant, on week 1's focus; and a PDF kept for reference.
const blockOf = (n, name, mins) => ({ n, tag: "Play", name, mins, setup: [{ k: "Area", v: "20 × 15m" }, { k: "Players", v: "2 pitches of 3v2" }], rules: ["Play."], points: [{ word: "Scan", line: "Look before the ball comes." }], ask: "Where was the space?", easier: "Bigger area", harder: "Two touches" });
const DRAFT = sanitizePlan({ format: PLAN_FORMAT, version: 1, title: "Find the free player", ages: "U9", writtenFor: 10, kit: ["Balls"], source: { file: "", pages: 0 }, focus: { skill: WEEK1.focus.skill },
  sessions: [{ n: 1, kind: "Coach's own", title: "Find the free player", mins: 60, blocks: [blockOf(1, "Arrival game", 25), blockOf(2, "Rondo", 35)] }] });
const OWN = { ...indexEntryOf("p00000000000a", DRAFT, { addedBy: "coach@a.com", addedAt: 3, owner: "coach", made: "ai" }), mine: true };
const REF = sanitizePlan({ format: PLAN_FORMAT, version: 1, title: "My rondo sheet", reference: true, source: { file: "rondo.pdf", pages: 2 }, focus: { skill: WEEK1.focus.skill } });
const REF_ENTRY = indexEntryOf("p00000000000b", REF, { addedBy: "other@a.com", addedAt: 4, owner: "coach" });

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
// fetch under test: the library, one plan, its pages, and the writes: putting
// a plan on a training and the week's focus (`attach`), a draft, a new plan.
function stubFetch({ index = [ENTRY], pages = false, attach, manage = false, draft, add } = {}) {
  fetch.mockImplementation((url, init) => {
    const u = String(url);
    const body = init?.method === "POST" ? JSON.parse(init.body) : null;
    if (u.includes("/api/session-plan/draft")) return draft ? draft(body) : json({}, false);
    if (u.includes("/api/session-plan/add")) return add ? add(body) : json({}, false);
    if (u.includes("/api/session-plan/page")) {
      if (body) return json({ ok: true });
      if (!pages) return json({}, false, 404);
      return Promise.resolve({ ok: true, headers: { get: (k) => ({ "X-Page-Width": "1600", "X-Page-Height": "900" })[k] }, blob: async () => new Blob(["x"]) });
    }
    if (body) return attach ? attach(body) : json({}, false);
    if (u.includes("?id=")) return json({ plan: { ...WEEK1, id: ID, owner: "club" } });
    return json({ plans: index, manage });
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

const openPlan = async ({ session = 1, ageGroup, close = vi.fn(), change = vi.fn(), unity } = {}) => {
  render(<SessionPlan data={makeData({ ageGroup, plans: ON(session) })} sessionId="tue" occ="2027-01-12" named={{}} close={close} change={change} unity={unity} />);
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

  it("offers the Unity Cup on a game day, on a team that uses it, and on no other session", async () => {
    const unity = vi.fn();
    await openPlan({ session: 3, unity });
    fireEvent.click(screen.getByRole("button", { name: "Unity Cup" }));
    expect(unity).toHaveBeenCalledTimes(1);
    cleanup();
    await openPlan({ session: 3 });
    expect(screen.queryByRole("button", { name: "Unity Cup" })).toBeNull();
    cleanup();
    await openPlan({ session: 1, unity });
    expect(screen.queryByRole("button", { name: "Unity Cup" })).toBeNull();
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
    expect(text()).toEqual(["No plan yet", "Choose the focus for the week"]);
    fireEvent.click(el);
    expect(setModal).toHaveBeenCalledWith({ type: "sessionPlans", payload: { sessionId: "tue", occ: "2027-02-02" } });
  });

  it("a focus chosen for the week that isn't the club's plan's: no offer, and the card names the focus", async () => {
    stubFetch({ index: [ENTRY, ENTRY2] });
    const data = { ...makeData(), planFocus: { "2027-01-11": ENTRY2.skill } };
    const { setModal } = card({ data });
    const el = await screen.findByRole("button", { name: "Session plan" });
    expect(text()).toEqual(["No plan yet", `Focus: ${ENTRY2.skill}. Choose a session.`]);
    fireEvent.click(el);
    expect(setModal).toHaveBeenCalledWith({ type: "sessionPlans", payload: { sessionId: "tue", occ: "2027-01-12" } });
    expect(posts()).toEqual([]);
  });

  it("a coach's own on a training says whose it is", async () => {
    stubFetch({ index: [ENTRY, OWN] });
    card({ data: makeData({ plans: { "2027-01-12": { plan: OWN.id, session: 1 } } }) });
    await screen.findByRole("button", { name: "Session plan" });
    expect(text()).toEqual(["Find the free player", "Coach's own · 60 min · 2 blocks"]);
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
    const fns = { setModal: vi.fn(), patchLocal: vi.fn(), showToast: vi.fn(), close: vi.fn(), loadPdf: props.loadPdf || vi.fn() };
    render(<SessionPlansSheet data={props.data || makeData()} payload={{ sessionId: "tue", occ: "2027-01-12" }} named={{}} {...fns} />);
    return fns;
  };
  const sections = () => [...document.querySelectorAll(".lib-sec .label")].map((e) => e.textContent);
  const rows = () => [...document.querySelectorAll(".lib-row")].map((r) => [r.querySelector(".wk-title").textContent, r.querySelector(".wk-meta").textContent]);
  const chips = (label) => [...within(screen.getByRole("group", { name: label })).getAllByRole("button")].map((b) => [b.textContent, b.getAttribute("aria-pressed")]);
  const attached = (body) => json({ ok: true, plans: { [body.occ]: { plan: body.plan, session: body.session } } });

  it("starts from the focus: the week's is chosen, with the club's sessions for it and coaches' own", async () => {
    stubFetch({ index: [ENTRY2, ENTRY, OWN, REF_ENTRY] });
    sheet();
    expect(await screen.findByText("Cycle 1 · Week 1")).toBeTruthy();
    expect(screen.getByText("For training on Tue 12 Jan · 16:30")).toBeTruthy();
    expect(chips("Focus for the week")).toEqual([[ENTRY.skill, "true"], [ENTRY2.skill, "false"]]);
    expect(sections()).toEqual(["Focus for the week", "The club's sessions", "Coaches' own", "Your own"]);
    expect(rows()).toEqual([
      ["Cycle 1 · Week 1", `This week · ${ENTRY.skill} · ${ENTRY.principle}`],
      ["My rondo sheet", `PDF for reference · ${ENTRY.skill}`],
      ["Find the free player", `Coach's own · ${ENTRY.skill}`]
    ]);
    expect(screen.getByRole("button", { name: "Make my own" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a PDF for reference" })).toBeTruthy();
    // A coach does not add the club's plans.
    expect(screen.queryByRole("button", { name: "Add a club plan" })).toBeNull();
  });

  it("choosing another focus saves it for the week, and the club's sessions for it show", async () => {
    stubFetch({ index: [ENTRY, ENTRY2, OWN], attach: (body) => json({ ok: true, planFocus: { "2027-01-11": body.focus } }) });
    const { patchLocal } = sheet();
    fireEvent.click(await screen.findByRole("button", { name: ENTRY2.skill }));
    await waitFor(() => expect(patchLocal).toHaveBeenCalledTimes(1));
    expect(posts()).toEqual([{ action: "focus", occ: "2027-01-12", focus: ENTRY2.skill }]);
    const next = patchLocal.mock.calls[0][0](makeData());
    expect(next.planFocus).toEqual({ "2027-01-11": ENTRY2.skill });
    cleanup();
    sheet({ data: next });
    expect(await screen.findByText("Cycle 1 · Week 2")).toBeTruthy();
    expect(chips("Focus for the week")).toEqual([[ENTRY.skill, "false"], [ENTRY2.skill, "true"]]);
    expect(rows().map((r) => r[0])).toEqual(["Cycle 1 · Week 2"]);
  });

  it("with no club plans it says so, and a coach can still make their own", async () => {
    stubFetch({ index: [] });
    sheet();
    expect(await screen.findByText("The club hasn't added any plans yet. You can still make your own.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Focus for the week" })).toBeNull();
    expect(screen.getByRole("button", { name: "Make my own" })).toBeTruthy();
  });

  it("whoever looks after the club's plans can add one here", async () => {
    stubFetch({ index: [], manage: true });
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: "Add a club plan" }));
    expect(screen.getByLabelText("Plan PDF")).toBeTruthy();
    expect(screen.getByLabelText("Plan data file")).toBeTruthy();
    // The button never does nothing: it says what is missing.
    fireEvent.click(screen.getByRole("button", { name: "Add plan" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose the plan's PDF first.");
  });

  it("a club plan the site knows is added from its PDF alone; another PDF is told it needs its data file", async () => {
    const page = { getViewport: ({ scale }) => ({ width: 800 * scale, height: 450 * scale }), render: () => ({ promise: Promise.resolve() }) };
    const loadPdf = async () => ({ getDocument: () => ({ promise: Promise.resolve({ numPages: 5, getPage: async () => page }) }) });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,/9j/AAAA");
    const add = vi.fn(() => json({ id: ID2, pages: 5 }));
    stubFetch({ index: [], manage: true, add });
    sheet({ loadPdf });
    fireEvent.click(await screen.findByRole("button", { name: "Add a club plan" }));
    const file = (name) => ({ target: { files: [{ name, arrayBuffer: async () => new ArrayBuffer(1) }] } });
    fireEvent.change(screen.getByLabelText("Plan PDF"), file("skills night.pdf"));
    await screen.findByText("Plan PDF: skills night.pdf");
    await waitFor(() => expect(screen.getByRole("button", { name: "Add plan" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add plan" }));
    expect(screen.getByRole("alert").textContent).toMatch(/^The site doesn't have the data for this PDF yet/);
    expect(add).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Plan PDF"), file("cycle_1_week_2_session_plans.pdf"));
    expect(await screen.findByText("The site has the data for Cycle 1 · Week 2, so no data file is needed.")).toBeTruthy();
    await screen.findByText(/3 sessions · .* · 5 pages/);
    fireEvent.click(screen.getByRole("button", { name: "Add plan" }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0][0]).toEqual({ plan: WEEK2, owner: "club" });
    vi.restoreAllMocks();
  });

  it("a club plan the site doesn't know is read from its PDF, checked in a form, then added", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 8));
    const { weekOf, ...copied } = WEEK2;
    copied.sessions = JSON.parse(JSON.stringify(copied.sessions));
    const was = copied.sessions[0].blocks[0].rules[0];
    copied.sessions[0].blocks[0].rules[0] = "A line the plan never wrote.";
    const words = [WEEK2.title, WEEK2.ages, ...WEEK2.kit, JSON.stringify(WEEK2.focus), JSON.stringify(WEEK2.sessions)].join(" ");
    const page = { getViewport: ({ scale }) => ({ width: 800 * scale, height: 450 * scale }), render: () => ({ promise: Promise.resolve() }), getTextContent: async () => ({ items: [{ str: words, transform: [1, 0, 0, 1, 0, 0] }] }) };
    const loadPdf = async () => ({ getDocument: () => ({ promise: Promise.resolve({ numPages: 5, getPage: async () => page }) }) });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,/9j/AAAA");
    const add = vi.fn(() => json({ id: ID2, pages: 5 }));
    stubFetch({ index: [], manage: true, add });
    const base = fetch.getMockImplementation();
    const convert = vi.fn(() => json({ plan: copied, weekLabel: "18 Jan" }));
    fetch.mockImplementation((url, init) => (String(url).startsWith("/api/session-plan/convert") ? convert(init) : base(url, init)));
    sheet({ loadPdf });
    fireEvent.click(await screen.findByRole("button", { name: "Add a club plan" }));
    const pdf = new File(["%PDF-"], "skills night.pdf");
    pdf.arrayBuffer = async () => new ArrayBuffer(1);
    fireEvent.change(screen.getByLabelText("Plan PDF"), { target: { files: [pdf] } });
    fireEvent.click(await screen.findByRole("button", { name: "Read the plan from this PDF" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^1 line is not on the page as written/);
    expect(convert.mock.calls[0][0].body.get("pdf").name).toBe("skills night.pdf");
    expect(screen.getByLabelText("Week beginning (the Monday)").value).toBe("2027-01-18");
    fireEvent.change(screen.getByDisplayValue("A line the plan never wrote."), { target: { value: was } });
    expect(screen.getByRole("status").textContent).toMatch(/^Every line is on its page/);
    fireEvent.click(screen.getByRole("button", { name: "Add plan" }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0][0]).toEqual({ plan: WEEK2, owner: "club" });
    vi.useRealTimers();
    vi.restoreAllMocks();
  }, 30000);

  it("a plan opens on the session this training is offered, and Use puts it on", async () => {
    stubFetch({ attach: attached });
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

  it("a coach cannot delete the club's plan, or another coach's; their own they can", async () => {
    stubFetch({ index: [ENTRY, OWN, REF_ENTRY] });
    const { showToast } = sheet();
    fireEvent.click((await screen.findByText("Cycle 1 · Week 1")).closest("button"));
    expect(screen.getByText("The club's plans are looked after by your club admin.")).toBeTruthy();
    expect(screen.queryByText("Delete this plan from the library")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByText("My rondo sheet").closest("button"));
    expect(screen.getByText("A coach's PDF, for reference")).toBeTruthy();
    expect(screen.queryByText("Delete this plan from the library")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByText("Find the free player").closest("button"));
    expect(screen.getByText("A coach's own, drafted with the assistant · U9 · written for 10")).toBeTruthy();
    fireEvent.click(screen.getByText("Delete this plan from the library"));
    expect(fetch.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false); // it asks first
    fetch.mockImplementation((url, init) => (init?.method === "DELETE" ? json({ ok: true }) : json({ plans: [ENTRY] })));
    fireEvent.click(screen.getByRole("button", { name: "Delete for every team" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Plan deleted"));
    expect(fetch.mock.calls.find((c) => c[1]?.method === "DELETE")[0]).toBe("/api/session-plan?id=" + OWN.id);
  });

  it("whoever looks after the club's plans can delete one from here", async () => {
    stubFetch({ manage: true });
    sheet();
    fireEvent.click((await screen.findByText("Cycle 1 · Week 1")).closest("button"));
    expect(screen.getByText("Delete this plan from the library")).toBeTruthy();
  });

  it("Make my own: the answers are sent, the draft can be changed, and saving puts it on the training", async () => {
    const draft = vi.fn(() => json({ plan: DRAFT }));
    const add = vi.fn(() => json({ id: "p00000000000c", pages: 0 }));
    stubFetch({ index: [ENTRY, ENTRY2], draft, add, attach: attached });
    const { setModal } = sheet({ data: { ...makeData(), players: Array.from({ length: 9 }, (_, i) => ({ id: "p" + i, name: "Kid " + i })) } });
    fireEvent.click(await screen.findByRole("button", { name: "Make my own" }));
    // The focus is the week's, from the club's list; the squad's size is the start.
    expect(screen.getByLabelText("Focus").value).toBe(ENTRY.skill);
    expect([...screen.getByLabelText("Focus").options].map((o) => o.value)).toEqual([ENTRY.skill, ENTRY2.skill]);
    expect(screen.getByLabelText("Players coming").value).toBe("9");
    fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "60" } });
    fireEvent.click(within(screen.getByRole("group", { name: "Kit you have" })).getByRole("button", { name: "Mini goals" }));
    fireEvent.change(screen.getByLabelText("Anything else"), { target: { value: "We lose it under pressure" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft my session" }));
    expect(await screen.findByText("Drafted by the assistant from your answers. Check it, and change anything, before you use it.")).toBeTruthy();
    expect(draft).toHaveBeenCalledWith({ answers: { focus: ENTRY.skill, players: 9, mins: 60, space: "A quarter of a pitch", kit: ["Balls", "Bibs", "Cones", "Mini goals"], level: "mixed", notes: "We lose it under pressure" } });
    expect(add).not.toHaveBeenCalled(); // nothing is kept until the coach says

    const one = within(screen.getByRole("group", { name: "Block 1" }));
    expect(one.getByLabelText("Name").value).toBe("Arrival game");
    expect(one.getByLabelText("Area").value).toBe("20 × 15m");
    fireEvent.change(one.getByLabelText("Name"), { target: { value: "Gates game" } });
    fireEvent.change(one.getByLabelText("Min"), { target: { value: "20" } });
    fireEvent.change(one.getByLabelText("Coaching points (cue: what to say)"), { target: { value: "Open up: Body side-on to see both ways.\nno colon here" } });
    expect(screen.getByRole("status").textContent).toContain("55 minutes in 2 blocks (you asked for 60)");
    fireEvent.click(screen.getByRole("button", { name: "Save and use on Tue 12 Jan" }));
    await waitFor(() => expect(setModal).toHaveBeenCalledWith({ type: "sessionPlan", payload: { sessionId: "tue", occ: "2027-01-12" } }));
    const sent = add.mock.calls[0][0];
    expect(sent.owner).toBe("coach");
    expect(sent.made).toBe("ai");
    expect(sent.plan.source.pages).toBe(0);
    expect(sent.plan.sessions[0].mins).toBe(55);
    expect(sent.plan.sessions[0].blocks[0]).toMatchObject({ name: "Gates game", mins: 20, points: [{ word: "Open up", line: "Body side-on to see both ways." }] });
    expect(sent.plan.sessions[0].blocks[1]).toEqual(DRAFT.sessions[0].blocks[1]);
    expect(posts().at(-1)).toEqual({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: "p00000000000c", session: 1 });
  });

  it("Make my own: says so when the assistant can't draft", async () => {
    stubFetch({ draft: () => json({ error: "The assistant is busy. Try again in a minute." }, false, 502) });
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: "Make my own" }));
    fireEvent.click(screen.getByRole("button", { name: "Draft my session" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The assistant is busy. Try again in a minute.");
    expect(screen.getByRole("button", { name: "Draft my session" }).disabled).toBe(false);
  });

  it("A PDF for reference: its pages are sent as they are, and it goes on the training", async () => {
    // A two-page PDF, as pdf.js and a canvas would give it.
    const page = { getViewport: ({ scale }) => ({ width: 800 * scale, height: 450 * scale }), render: () => ({ promise: Promise.resolve() }) };
    const loadPdf = async () => ({ getDocument: () => ({ promise: Promise.resolve({ numPages: 2, getPage: async () => page }) }) });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,/9j/AAAA");
    const add = vi.fn(() => json({ id: "p00000000000d", pages: 2 }));
    stubFetch({ add, attach: attached });
    const { setModal } = sheet({ loadPdf });
    fireEvent.click(await screen.findByRole("button", { name: "Add a PDF for reference" }));
    expect(screen.getByRole("button", { name: "Add and use on Tue 12 Jan" }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reference PDF"), { target: { files: [{ name: "my_rondo-sheet.pdf", arrayBuffer: async () => new ArrayBuffer(1) }] } });
    expect(await screen.findByText(/^2 pages\./)).toBeTruthy();
    expect(screen.getByLabelText("Title").value).toBe("my rondo sheet");
    expect(screen.getByLabelText("Focus").value).toBe(ENTRY.skill);
    fireEvent.click(screen.getByRole("button", { name: "Add and use on Tue 12 Jan" }));
    await waitFor(() => expect(setModal).toHaveBeenCalledWith({ type: "sessionPlan", payload: { sessionId: "tue", occ: "2027-01-12" } }));
    expect(add.mock.calls[0][0]).toEqual({ owner: "coach", plan: { format: PLAN_FORMAT, version: 1, title: "my rondo sheet", reference: true, ages: "", kit: [],
      source: { file: "my_rondo-sheet.pdf", pages: 2 }, focus: { skill: ENTRY.skill, points: [] }, sessions: [{ n: 1, kind: "Reference", title: "my rondo sheet", mins: 0, blocks: [] }] } });
    const pagesSent = fetch.mock.calls.filter((c) => String(c[0]).includes("/api/session-plan/page")).map((c) => JSON.parse(c[1].body));
    expect(pagesSent).toEqual([1, 2].map((n) => ({ id: "p00000000000d", n, type: "image/jpeg", w: 1600, h: 900, data: "/9j/AAAA" })));
    expect(posts().at(-1)).toEqual({ action: "attach", sessionId: "tue", occ: "2027-01-12", plan: "p00000000000d", session: 1 });
    vi.restoreAllMocks();
  });
});

describe("editing a drafted session after it is kept", () => {
  const sheet = (payload = {}) => {
    const fns = { setModal: vi.fn(), patchLocal: vi.fn(), showToast: vi.fn(), close: vi.fn(), loadPdf: vi.fn() };
    render(<SessionPlansSheet data={makeData()} payload={{ sessionId: "tue", occ: "2027-01-12", ...payload }} named={{}} {...fns} />);
    return fns;
  };
  // The library, the session in full (which says whether it can be edited), and the save.
  const serve = ({ canEdit = true, add } = {}) => fetch.mockImplementation((url, init) => {
    const u = String(url);
    if (u.includes("/api/session-plan/add")) return add(JSON.parse(init.body));
    if (u.includes("?id=")) return json({ plan: { ...DRAFT, id: OWN.id, owner: "coach", made: "ai", ...(canEdit ? { canEdit: true } : {}) } });
    return json({ plans: [ENTRY, OWN, REF_ENTRY, { ...OWN, id: "p00000000000e", title: "Someone else's", mine: undefined }] });
  });

  it("the coach who added it opens it, changes a line and saves over it", async () => {
    const add = vi.fn(() => json({ id: OWN.id, pages: 0 }));
    serve({ add });
    const { showToast } = sheet();
    fireEvent.click((await screen.findByText("Find the free player")).closest("button"));
    fireEvent.click(screen.getByRole("button", { name: "Edit this session" }));
    expect(await screen.findByText("Edit session", { selector: "h2" })).toBeTruthy();
    expect(screen.getByText(/The changes show for every coach who uses this session/)).toBeTruthy();
    const two = within(screen.getByRole("group", { name: "Block 2" }));
    expect(two.getByLabelText("Name").value).toBe("Rondo");
    fireEvent.change(two.getByLabelText("Name"), { target: { value: "Rondo 4v2" } });
    fireEvent.change(two.getByLabelText("How it works (a line each)"), { target: { value: "Four keep it from two.\n\nWin it and swap in." } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Session saved"));
    const sent = add.mock.calls[0][0];
    expect(sent.id).toBe(OWN.id);
    expect(sent.owner).toBe("coach");
    expect(sent.plan.id).toBeUndefined();
    expect(sent.plan.sessions[0].blocks[1]).toEqual({ ...DRAFT.sessions[0].blocks[1], name: "Rondo 4v2", rules: ["Four keep it from two.", "Win it and swap in."] });
    expect(sent.plan.sessions[0].blocks[0]).toEqual(DRAFT.sessions[0].blocks[0]);
    // Back on the session, not the form.
    expect(await screen.findByRole("button", { name: "Edit this session" })).toBeTruthy();
  });

  it("a refusal is shown and the form keeps what was typed", async () => {
    serve({ add: () => json({ error: "Only the coach who added this session can change it." }, false, 403) });
    sheet({ edit: OWN.id }); // opened straight from the plan screen's Edit
    const title = await screen.findByLabelText("Title");
    fireEvent.change(title, { target: { value: "A better title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Only the coach who added this session can change it.");
    expect(screen.getByLabelText("Title").value).toBe("A better title");
  });

  it("no Edit on another coach's session, a reference PDF or the club's plan", async () => {
    serve({ canEdit: false });
    sheet();
    for (const title of ["Someone else's", "My rondo sheet", "Cycle 1 · Week 1"]) {
      fireEvent.click((await screen.findByText(title)).closest("button"));
      expect(screen.queryByRole("button", { name: "Edit this session" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
    }
    cleanup();
    sheet({ edit: OWN.id });
    expect((await screen.findByRole("alert")).textContent).toBe("This session can't be edited here.");
  });

  it("the plan screen offers Edit on a session the coach may change, and only then", async () => {
    serve();
    const change = vi.fn();
    const data = makeData({ plans: { "2027-01-12": { plan: OWN.id, session: 1 } } });
    render(<SessionPlan data={data} sessionId="tue" occ="2027-01-12" named={{}} close={() => {}} change={change} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(change).toHaveBeenCalledWith(OWN.id);
    fireEvent.click(screen.getByRole("button", { name: "Change plan" }));
    expect(change).toHaveBeenLastCalledWith();
    cleanup();
    serve({ canEdit: false });
    render(<SessionPlan data={data} sessionId="tue" occ="2027-01-12" named={{}} close={() => {}} change={change} />);
    await screen.findByText("Start session");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("a coach's own on the plan screen", () => {
  it("a drafted session is marked as not the club's", async () => {
    fetch.mockImplementation((url) => (String(url).includes("?id=") ? json({ plan: { ...DRAFT, id: OWN.id, owner: "coach", made: "ai" } }) : json({}, false, 404)));
    render(<SessionPlan data={makeData({ plans: { "2027-01-12": { plan: OWN.id, session: 1 } } })} sessionId="tue" occ="2027-01-12" named={{}} close={() => {}} change={() => {}} />);
    expect(await screen.findByText("Start session")).toBeTruthy();
    expect(screen.getByText("Coach's own · 60 min")).toBeTruthy();
    expect(screen.getByText("Drafted with the assistant from a coach's answers. Not the club's plan.")).toBeTruthy();
  });

  it("a PDF for reference is its pages, each opening whole", async () => {
    fetch.mockImplementation((url) => {
      const u = String(url);
      if (u.includes("/page")) return Promise.resolve({ ok: true, headers: { get: () => null }, blob: async () => new Blob(["x"]) });
      return json({ plan: { ...REF, id: REF_ENTRY.id, owner: "coach" } });
    });
    render(<SessionPlan data={makeData({ plans: { "2027-01-12": { plan: REF_ENTRY.id, session: 1 } } })} sessionId="tue" occ="2027-01-12" named={{}} close={() => {}} change={() => {}} />);
    expect(await screen.findByAltText("Page 2 of My rondo sheet")).toBeTruthy();
    expect(screen.getByText("PDF for reference", { selector: ".label" })).toBeTruthy();
    expect(screen.queryByText("Start session")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open page 2" }));
    expect(screen.getByRole("dialog", { name: "Page 2 of the plan as sent" })).toBeTruthy();
  });
});
