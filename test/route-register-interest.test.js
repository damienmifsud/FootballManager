import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/register-interest: the public site's form sends an entry (POST), kept
// and emailed; the super admin downloads them all (GET). The session, the
// directory and the store are stand-ins; lib/registerInterest is real, and
// the email it sends goes to a stand-in for Resend. Every name and address is
// made up.
const { auth, isAdminEmail, addInterest, getInterest, countHit } = vi.hoisted(() => ({
  auth: vi.fn(), isAdminEmail: vi.fn(), addInterest: vi.fn(), getInterest: vi.fn(), countHit: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/directory", () => ({ isAdminEmail }));
vi.mock("@/lib/store", () => ({ addInterest, getInterest, countHit }));

const FORM = { name: "Sam Walker", email: "sam@example.com", club: "Southbank United", role: "Coach", teams: "1", page: "overview" };
const KEYS = ["AUTH_SECRET", "RESEND_API_KEY", "REGISTER_INTEREST_EMAILS", "NOTIFY_FROM", "APP_ENV"];
let saved, counts, resend;
beforeEach(() => {
  vi.clearAllMocks();
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.AUTH_SECRET = "test-secret";
  process.env.RESEND_API_KEY = "re_test";
  process.env.REGISTER_INTEREST_EMAILS = "owner@example.com";
  counts = new Map();
  countHit.mockImplementation(async (key) => { counts.set(key, (counts.get(key) || 0) + 1); return counts.get(key); });
  addInterest.mockResolvedValue(undefined);
  getInterest.mockResolvedValue([]);
  auth.mockResolvedValue({ user: { email: "owner@example.com" } });
  isAdminEmail.mockImplementation((e) => e === "owner@example.com");
  resend = vi.fn(async () => ({ ok: true, status: 200 }));
  vi.spyOn(globalThis, "fetch").mockImplementation(resend);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

async function route() {
  vi.resetModules();
  return import("@/app/api/register-interest/route");
}
const JSON_TYPE = { "content-type": "application/json" };
const post = async (body, headers = { ...JSON_TYPE, "x-forwarded-for": "203.0.113.7, 10.0.0.1" }) =>
  (await route()).POST(fakeRequest({ url: "https://www.footballmgr.au/api/register-interest", body, headers }));
const get = async () => (await route()).GET(fakeRequest({ url: "https://olympicfc.footballmgr.au/api/register-interest" }));
const answer = async (res) => [res.status, await res.json()];

describe("POST /api/register-interest: an entry from the public site's form", () => {
  it("keeps it, emails a copy to the people listed, and says it's done", async () => {
    expect(await answer(await post(FORM))).toEqual([200, { ok: true }]);
    expect(addInterest).toHaveBeenCalledWith({ at: expect.any(String), ...FORM }, 5000);
    expect(resend).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(resend.mock.calls[0][1].body);
    expect(sent).toMatchObject({ to: ["owner@example.com"], reply_to: "sam@example.com", subject: "Register interest: Sam Walker · Coach · 1 team" });
  });

  it("names what's wrong with an entry the form couldn't have sent, and keeps nothing", async () => {
    expect(await answer(await post({ ...FORM, email: "sam" }))).toEqual([400, { error: "email" }]);
    expect(await answer(await post({ ...FORM, role: "Owner" }))).toEqual([400, { error: "role" }]);
    expect((await (await route()).POST(fakeRequest({ headers: JSON_TYPE }))).status).toBe(400);
    expect((await post(FORM, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post(FORM, {})).status).toBe(415);
    expect(addInterest).not.toHaveBeenCalled();
    expect(resend).not.toHaveBeenCalled();
  });

  it("takes five from one address in ten minutes, then asks it to wait, counting it by a hash and never the address", async () => {
    for (let i = 0; i < 5; i++) expect((await post(FORM)).status).toBe(200);
    expect(await answer(await post(FORM))).toEqual([429, { error: "too many" }]);
    expect(addInterest).toHaveBeenCalledTimes(5);
    expect((await post(FORM, { ...JSON_TYPE, "x-forwarded-for": "198.51.100.4" })).status).toBe(200);
    const keys = [...counts.keys()].filter((k) => k.startsWith("interest:from:"));
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k).toMatch(/^interest:from:[0-9a-f]{24}$/);
    expect(countHit).toHaveBeenCalledWith(keys[0], 600);
  });

  it("keeps entries past the day's emails, but stops emailing", async () => {
    countHit.mockImplementation(async (key) => (key.startsWith("interest:emails:") ? 101 : 1));
    expect((await post(FORM)).status).toBe(200);
    expect(addInterest).toHaveBeenCalledTimes(1);
    expect(resend).not.toHaveBeenCalled();
    expect(countHit).toHaveBeenCalledWith(expect.stringMatching(/^interest:emails:\d{4}-\d{2}-\d{2}$/), 172800);
  });

  it("is done when kept even if the copy can't be emailed, or emailed even if it can't be kept", async () => {
    resend.mockImplementation(async () => { throw new TypeError("network"); });
    expect((await post(FORM)).status).toBe(200);
    delete process.env.REGISTER_INTEREST_EMAILS;
    expect((await post(FORM)).status).toBe(200);
    process.env.REGISTER_INTEREST_EMAILS = "owner@example.com";
    resend.mockImplementation(async () => ({ ok: true, status: 200 }));
    addInterest.mockRejectedValue(new Error("store down"));
    expect((await post(FORM)).status).toBe(200);
  });

  it("says so when it could be neither kept nor emailed, so the visitor isn't told they're on the list", async () => {
    addInterest.mockRejectedValue(new Error("store down"));
    resend.mockImplementation(async () => ({ ok: false, status: 500 }));
    expect(await answer(await post(FORM))).toEqual([503, { error: "not kept" }]);
    delete process.env.RESEND_API_KEY;
    expect((await post(FORM)).status).toBe(503);
  });

  it("isn't stopped by a count that can't be read", async () => {
    countHit.mockRejectedValue(new Error("store down"));
    expect((await post(FORM)).status).toBe(200);
    expect(addInterest).toHaveBeenCalledTimes(1);
    expect(resend).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/register-interest: the super admin's download", () => {
  it("is every entry kept, as a spreadsheet to save", async () => {
    getInterest.mockResolvedValue([{ at: "2026-12-06T05:05:00.000Z", ...FORM }]);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="register-interest-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).toBe("When (Brisbane),Name,Email,Club,Role,Teams,Page\r\n2026-12-06 15:05,Sam Walker,sam@example.com,Southbank United,Coach,1,/\r\n");
    expect(getInterest).toHaveBeenCalledWith(5000);
  });

  it("is the super admin's alone", async () => {
    auth.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    auth.mockResolvedValue({ user: { email: "coach@example.com" } });
    expect((await get()).status).toBe(403);
    delete process.env.AUTH_SECRET;
    expect((await get()).status).toBe(400);
    expect(getInterest).not.toHaveBeenCalled();
  });
});
