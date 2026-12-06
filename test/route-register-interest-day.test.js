import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// The confirmation's "once a day", with the real store: /api/register-interest
// and lib/store's turns and counts as they are, held in memory (no Redis
// settings, as with npm run dev). Only Resend (fetch), the session, the
// directory and keeping the entry are stand-ins, and only Date is faked.
// Every name and address is made up.
// A mocked module is kept from one test to the next, so the store's own
// functions are passed through to a copy loaded afresh for each test.
const real = vi.hoisted(() => ({ store: null }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/directory", () => ({ isAdminEmail: vi.fn() }));
vi.mock("@/lib/store", () => ({
  addInterest: async () => {},
  getInterest: async () => [],
  countHit: (...args) => real.store.countHit(...args),
  takeTurn: (...args) => real.store.takeTurn(...args),
  giveBackTurn: (...args) => real.store.giveBackTurn(...args)
}));

const FORM = { name: "Sam Walker", email: "sam@example.com", club: "Southbank United", role: "Coach", teams: "1", page: "overview" };
const KEYS = ["AUTH_SECRET", "RESEND_API_KEY", "REGISTER_INTEREST_EMAILS", "NOTIFY_FROM", "APP_ENV", "REGISTER_INTEREST_FROM", "REGISTER_INTEREST_REPLY_TO",
  "M365_TENANT_ID", "M365_CLIENT_ID", "M365_CLIENT_SECRET", "M365_MAILBOX", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
// Each confirmation Resend's stand-in takes, by when; `answer` decides how it
// answers a confirmation (the copy to you always goes).
let saved, sent, answer, route, ip;
beforeEach(async () => {
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.RESEND_API_KEY = "re_test";
  process.env.REGISTER_INTEREST_EMAILS = "owner@example.com";
  process.env.REGISTER_INTEREST_FROM = "FootballMGR <hello@example.com>";
  sent = [];
  answer = async () => ({ ok: true, status: 200 });
  ip = 0;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const mail = JSON.parse(init.body);
    if (!mail.subject.includes("You're on the list")) return { ok: true, status: 200 };
    const res = await answer();
    if (res.ok) sent.push(new Date(Date.now()).toISOString());
    return res;
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.resetModules();
  real.store = await vi.importActual("@/lib/store");
  route = await import("@/app/api/register-interest/route");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

// Each from an address of its own, so the limit on one address never comes into it.
const post = async (email = FORM.email) => (await route.POST(fakeRequest({
  url: "https://www.footballmgr.au/api/register-interest",
  body: { ...FORM, email },
  headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ip}` }
}))).status;
const at = (iso) => vi.setSystemTime(new Date(iso));

describe("the confirmation to the person who registered, once a day, with the real store", () => {
  it("one that couldn't be sent leaves no day behind it: the day starts from the one that's sent", async () => {
    at("2026-12-07T10:00:00Z"); // Monday 20:00 in Brisbane
    answer = async () => ({ ok: false, status: 503 });
    expect(await post()).toBe(200);
    expect(sent).toEqual([]);
    answer = async () => ({ ok: true, status: 200 });
    at("2026-12-08T09:58:00Z"); // Tuesday 19:58: brought by registering again
    expect(await post()).toBe(200);
    at("2026-12-08T10:01:00Z"); // Tuesday 20:01, past when Monday's would have ended
    expect(await post()).toBe(200);
    at("2026-12-09T09:57:00Z"); // Wednesday 19:57
    expect(await post()).toBe(200);
    expect(sent).toEqual(["2026-12-08T09:58:00.000Z"]);
    at("2026-12-09T09:59:00Z"); // Wednesday 19:59, a day after the one sent
    expect(await post()).toBe(200);
    expect(sent).toEqual(["2026-12-08T09:58:00.000Z", "2026-12-09T09:59:00.000Z"]);
  });

  it("one that can't be sent at all (no sender set yet) leaves no day behind it either", async () => {
    at("2026-12-07T10:00:00Z");
    delete process.env.REGISTER_INTEREST_FROM;
    expect(await post()).toBe(200);
    process.env.REGISTER_INTEREST_FROM = "FootballMGR <hello@example.com>";
    at("2026-12-08T09:59:59Z");
    expect(await post()).toBe(200);
    at("2026-12-08T10:00:01Z");
    expect(await post()).toBe(200);
    expect(sent).toEqual(["2026-12-08T09:59:59.000Z"]);
  });

  it("five registering at once from one address bring one; another address has a day of its own", async () => {
    at("2026-12-07T10:00:00Z");
    expect(await Promise.all([post(), post(), post(), post("SAM@Example.com"), post()])).toEqual([200, 200, 200, 200, 200]);
    expect(sent).toHaveLength(1);
    expect(await post("kim@example.com")).toBe(200);
    expect(sent).toHaveLength(2);
  });

  it("while one is on its way, another registering gets none; if it then fails, the next try brings it", async () => {
    at("2026-12-07T10:00:00Z");
    let refuse;
    answer = () => new Promise((resolve) => { refuse = () => resolve({ ok: false, status: 503 }); });
    const first = post();
    await vi.waitFor(() => expect(refuse).toBeTypeOf("function"));
    answer = async () => ({ ok: true, status: 200 });
    expect(await post()).toBe(200); // the first holds the day's turn
    expect(sent).toEqual([]);
    refuse();
    expect(await first).toBe(200);
    expect(sent).toEqual([]);
    at("2026-12-07T10:05:00Z");
    expect(await post()).toBe(200);
    expect(sent).toEqual(["2026-12-07T10:05:00.000Z"]);
  });
});
