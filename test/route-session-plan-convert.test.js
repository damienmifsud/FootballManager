import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import path from "path";
import { sanitizePlan } from "@/lib/sessionPlan";
import { copyOf } from "./sessionPlanCheck.test.js";

// POST /api/session-plan/convert: a club plan copied from its PDF by the
// model, for whoever looks after the club's plans. Nothing is saved.
const { auth, who, claudeMessages, hits } = vi.hoisted(() => ({ auth: vi.fn(), who: { manager: false }, claudeMessages: vi.fn(), hits: { n: 0 } }));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/store", () => ({ getData: async () => null, countHit: async () => ++hits.n }));
vi.mock("@/lib/teams", () => ({ teamBySlug: vi.fn(), teamFromCookieHeader: vi.fn() }));
vi.mock("@/lib/directory", () => ({ membershipsForEmail: vi.fn(), viewingAs: () => null, isAdminEmail: () => false, isClubAdminEmail: async () => who.manager }));
vi.mock("@/lib/claude", () => ({ claudeMessages, replyText: (res) => res.text }));

const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8"));
const PDF = new File([Buffer.from("%PDF-1.7 the plan")], "Cycle_1_Week_1_Session_Plans.pdf", { type: "application/pdf" });
const PAGES = ["one", "two", "three", "four", "five"];
const good = () => ({ stop_reason: "end_turn", text: JSON.stringify(copyOf(WEEK1)) });
const bad = () => ({ stop_reason: "end_turn", text: JSON.stringify({ title: "", sessions: [] }) });

function request({ pdf = PDF, pages = PAGES } = {}) {
  const form = new FormData();
  if (pdf) form.append("pdf", pdf);
  if (pages) form.append("pages", JSON.stringify(pages));
  return { url: "https://x.test/api/session-plan/convert", formData: async () => form, headers: { get: () => null }, cookies: { get: () => undefined } };
}

let saved;
beforeEach(() => {
  vi.clearAllMocks();
  saved = { secret: process.env.AUTH_SECRET, key: process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_PLAN_MODEL };
  process.env.AUTH_SECRET = "test-secret"; process.env.ANTHROPIC_API_KEY = "k"; delete process.env.ANTHROPIC_PLAN_MODEL;
  hits.n = 0; who.manager = true;
  auth.mockResolvedValue({ user: { email: "td@club.com" } });
});
afterEach(() => {
  for (const [k, name] of [["secret", "AUTH_SECRET"], ["key", "ANTHROPIC_API_KEY"], ["model", "ANTHROPIC_PLAN_MODEL"]]) {
    if (saved[k] === undefined) delete process.env[name]; else process.env[name] = saved[k];
  }
});
async function load() { vi.resetModules(); return import("@/app/api/session-plan/convert/route"); }

describe("POST /api/session-plan/convert", () => {
  it("is for whoever looks after the club's plans: a coach or a parent is refused, and nobody signed in", async () => {
    const r = await load();
    who.manager = false;
    const res = await r.POST(request());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Only a club admin can change the club's plans.");
    auth.mockResolvedValue(null);
    expect((await r.POST(request())).status).toBe(401);
    expect(claudeMessages).not.toHaveBeenCalled();
    expect(hits.n).toBe(0);
  });

  it("with no API key it says so, and counts nothing", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const res = await (await load()).POST(request());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("The assistant isn't configured yet (no API key set).");
    expect(hits.n).toBe(0);
  });

  it("refuses what isn't a PDF with its pages' words, and a PDF over 3.5 MB", async () => {
    const r = await load();
    expect((await r.POST(request({ pdf: null }))).status).toBe(400);
    expect((await r.POST(request({ pdf: new File(["hello"], "x.pdf") }))).status).toBe(400);
    expect((await r.POST(request({ pages: null }))).status).toBe(400);
    expect((await r.POST(request({ pages: Array(21).fill("x") }))).status).toBe(400);
    const big = new File([Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(3.5 * 1024 * 1024)])], "big.pdf");
    expect((await r.POST(request({ pdf: big }))).status).toBe(413);
    expect(claudeMessages).not.toHaveBeenCalled();
  });

  it("sends the PDF and the pages' words, and hands back the plan with the week it prints", async () => {
    claudeMessages.mockResolvedValue(good());
    const res = await (await load()).POST(request());
    expect(res.status).toBe(200);
    const { weekOf, ...rest } = WEEK1;
    expect(await res.json()).toEqual({ plan: sanitizePlan(rest), weekLabel: "11 Jan" });
    const body = claudeMessages.mock.calls[0][0];
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.tool_choice).toBeUndefined();
    const [doc, words] = body.messages[0].content;
    expect(doc).toEqual({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from("%PDF-1.7 the plan").toString("base64") } });
    expect(words.text).toContain("--- Page 5 ---\nfive");
  });

  it("stops at 10 a day for the site", async () => {
    claudeMessages.mockResolvedValue(good());
    const r = await load();
    hits.n = 9;
    expect((await r.POST(request())).status).toBe(200);
    const res = await r.POST(request());
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/^The site has read 10 plans today/);
    expect(claudeMessages).toHaveBeenCalledTimes(1);
  });

  it("asks once more after a reply that isn't a plan", async () => {
    claudeMessages.mockResolvedValueOnce(bad()).mockResolvedValueOnce(good());
    const res = await (await load()).POST(request());
    expect(res.status).toBe(200);
    expect((await res.json()).plan.title).toBe("Cycle 1 · Week 1");
    expect(claudeMessages).toHaveBeenCalledTimes(2);
  });

  it("after two replies that aren't a plan it says the reply couldn't be used", async () => {
    claudeMessages.mockResolvedValue(bad());
    const res = await (await load()).POST(request());
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("The assistant's reply couldn't be used. Try again, or add the plan with its data file.");
    expect(claudeMessages).toHaveBeenCalledTimes(2);
  });

  it("says when the assistant is busy or can't be reached", async () => {
    const r = await load();
    claudeMessages.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 529 }));
    expect((await (await r.POST(request())).json()).error).toBe("The assistant is busy. Try again in a minute.");
    claudeMessages.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 0 }));
    expect((await (await r.POST(request())).json()).error).toBe("Couldn't reach the assistant. Try again.");
  });
});
