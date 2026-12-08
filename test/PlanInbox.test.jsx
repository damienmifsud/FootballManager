// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import fs from "fs";
import path from "path";
import PlanInbox, { pillOf } from "@/components/PlanInbox";
import { sanitizePlan } from "@/lib/sessionPlan";

// "Received by email" at Club admin → Session plans (components/PlanInbox.jsx).
vi.mock("@/lib/pdfjs", () => ({ ensurePdfjs: async () => ({}) }));
vi.mock("@/components/SessionPlan", () => ({ pagesOf: async () => [1, 2, 3, 4, 5].map((n) => ({ n, type: "image/jpeg", w: 800, h: 1100, data: "/9j/AA", url: "data:" })) }));

const WEEK1 = sanitizePlan(JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8")));
const ID = "i00000000000a";
const item = (over = {}) => ({ id: ID, state: "review", from: "td@club.com", file: "w1.pdf", receivedAt: "2026-12-07T01:00:00Z", title: WEEK1.title, weekOf: WEEK1.weekOf, sessions: 3, blocks: 12, questions: [], said: "add this now", ...over });
const res = (body, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 400, json: async () => body, blob: async () => new Blob(["%PDF-"]) });
let state, posts;
beforeEach(() => {
  state = { item: item(), questions: [] }; posts = [];
  vi.stubGlobal("fetch", vi.fn((url, init) => {
    if (init?.method === "POST") {
      const body = JSON.parse(init.body); posts.push([String(url), body]);
      if (body.action === "answer") return res({ item: state.item, plan: body.plan, questions: state.questions });
      if (body.action === "add") { state.item = item({ state: "added", planId: "p00000000000a" }); return res({ planId: "p00000000000a", pages: 5 }); }
      return res({ ok: true, items: 0 });
    }
    if (String(url).includes("/pdf?")) return res({});
    if (String(url).includes("?id=")) return res({ item: state.item, plan: WEEK1, known: true, questions: state.questions, pdf: true });
    return res({ on: true, address: "sessions@club.test", items: [state.item] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("PlanInbox", () => {
  it("names each item's state", () => {
    expect(pillOf(item())[1]).toBe("Ready to review");
    expect(pillOf(item({ questions: [{ k: "week", done: false }, { k: "dup", done: true }] }))[1]).toBe("1 question");
    expect(pillOf(item({ state: "added" }))[1]).toBe("Added");
    expect(pillOf(item({ state: "failed" }))[1]).toBe("Couldn't read it");
  });

  it("shows nothing where plans by email is off and nothing has arrived", async () => {
    fetch.mockImplementation(() => res({ on: false, why: "PLANS_INBOX_ADDRESS not set", items: [] }));
    const { container } = render(<PlanInbox />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("a plan with nothing to settle is added on the tap, its pages sent after", async () => {
    const onAdded = vi.fn();
    render(<PlanInbox onAdded={onAdded} />);
    fireEvent.click(await screen.findByRole("button", { name: `Open ${WEEK1.title}` }));
    expect(await screen.findByText("Nothing to answer. Look it over and add it.")).toBeTruthy();
    expect(screen.queryByText(/add this now/)).toBeNull();   // an email's words are not shown
    expect(posts).toEqual([]);                      // opening changes nothing
    fireEvent.click(screen.getByRole("button", { name: "Add to the library" }));
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(posts.map(([u, b]) => b.action || `${u} ${b.n}`)).toEqual(["answer", "add", ...[1, 2, 3, 4, 5].map((n) => `/api/session-plan/page ${n}`)]);
    expect(posts[2][1]).toMatchObject({ id: "p00000000000a", type: "image/jpeg" });
  });

  it("an open question stops the add, and says so", async () => {
    state.questions = [{ k: "dup", done: false, planId: "p00000000000b" }];
    render(<PlanInbox />);
    fireEvent.click(await screen.findByRole("button", { name: `Open ${WEEK1.title}` }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the library" }));
    expect((await screen.findByRole("alert")).textContent).toContain("1 thing still needs an answer");
    expect(posts.some(([, b]) => b.action === "add")).toBe(false);
    state.questions = [{ k: "dup", done: true }];
    fireEvent.click(screen.getByRole("button", { name: "Replace it with this one" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to the library" }));
    await waitFor(() => expect(posts.some(([, b]) => b.action === "add")).toBe(true));
    expect(posts.filter(([, b]) => b.action === "answer").at(-1)[1].answers).toEqual({ dup: "replace" });
  });

  it("dismissing asks first", async () => {
    render(<PlanInbox />);
    fireEvent.click(await screen.findByRole("button", { name: `Open ${WEEK1.title}` }));
    fireEvent.click(await screen.findByRole("button", { name: "Not a plan: dismiss" }));
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss: nothing is kept" }));
    await waitFor(() => expect(posts).toEqual([["/api/session-plan/inbox", { action: "dismiss", id: ID }]]));
  });
});
