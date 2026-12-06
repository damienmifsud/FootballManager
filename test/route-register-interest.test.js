import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/register-interest: the public site's form sends an entry (POST), kept
// and emailed; the super admin downloads them all (GET). The session, the
// directory and the store are stand-ins; lib/registerInterest is real, and
// the email it sends goes to a stand-in for Resend. Every name and address is
// made up.
const { auth, isAdminEmail, addInterest, getInterest, countHit, takeTurn, giveBackTurn } = vi.hoisted(() => ({
  auth: vi.fn(), isAdminEmail: vi.fn(), addInterest: vi.fn(), getInterest: vi.fn(), countHit: vi.fn(), takeTurn: vi.fn(), giveBackTurn: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/directory", () => ({ isAdminEmail }));
vi.mock("@/lib/store", () => ({ addInterest, getInterest, countHit, takeTurn, giveBackTurn }));

const FORM = { name: "Sam Walker", email: "sam@example.com", club: "Southbank United", role: "Coach", teams: "1", page: "overview" };
const KEYS = ["AUTH_SECRET", "RESEND_API_KEY", "REGISTER_INTEREST_EMAILS", "NOTIFY_FROM", "APP_ENV", "REGISTER_INTEREST_FROM", "REGISTER_INTEREST_REPLY_TO",
  "M365_TENANT_ID", "M365_CLIENT_ID", "M365_CLIENT_SECRET", "M365_MAILBOX"];
let saved, counts, turns, resend, info, warn;
beforeEach(() => {
  vi.clearAllMocks();
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.AUTH_SECRET = "test-secret";
  process.env.RESEND_API_KEY = "re_test";
  process.env.REGISTER_INTEREST_EMAILS = "owner@example.com";
  counts = new Map();
  countHit.mockImplementation(async (key) => { counts.set(key, (counts.get(key) || 0) + 1); return counts.get(key); });
  // Turns as lib/store keeps them: each a number of its own, given back only
  // while the key still holds it.
  turns = new Map();
  let numbered = 1000;
  takeTurn.mockImplementation(async (key) => { if (turns.has(key)) return null; turns.set(key, ++numbered); return numbered; });
  giveBackTurn.mockImplementation(async (key, turn) => { if (turns.get(key) === turn) turns.delete(key); });
  info = vi.spyOn(console, "info").mockImplementation(() => {});
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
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

  it("counts an address Azure writes with its connection's port as that address", async () => {
    for (let i = 0; i < 5; i++) expect((await post(FORM, { ...JSON_TYPE, "x-forwarded-for": `203.0.113.9:${50000 + i}` })).status).toBe(200);
    expect(await answer(await post(FORM, { ...JSON_TYPE, "x-forwarded-for": "203.0.113.9:60001" }))).toEqual([429, { error: "too many" }]);
    expect([...counts.keys()].filter((k) => k.startsWith("interest:from:"))).toHaveLength(1);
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

describe("POST /api/register-interest: the confirmation to the person who registered", () => {
  beforeEach(() => { process.env.REGISTER_INTEREST_FROM = "FootballMGR <hello@example.com>"; });
  // Resend's stand-in records each email; `to` says which one it is.
  const sentTo = () => resend.mock.calls.map(([, init]) => JSON.parse(init.body).to.join(","));
  const confirmations = () => resend.mock.calls.map(([, init]) => JSON.parse(init.body)).filter((m) => m.subject.includes("You're on the list"));

  it("goes with the copy once the entry is kept, to the address they gave", async () => {
    expect((await post(FORM)).status).toBe(200);
    expect(sentTo().sort()).toEqual(["owner@example.com", "sam@example.com"]);
    expect(confirmations()).toEqual([expect.objectContaining({ from: "FootballMGR <hello@example.com>", to: ["sam@example.com"] })]);
  });

  it("goes once a day to an address, however often it registers or however it's typed", async () => {
    await post(FORM);
    await post({ ...FORM, email: "SAM@Example.com", club: "Another club" }, { ...JSON_TYPE, "x-forwarded-for": "198.51.100.4" });
    expect(confirmations()).toHaveLength(1);
    expect(sentTo().filter((t) => t === "owner@example.com")).toHaveLength(2); // a copy of each entry still comes to you
    await post({ ...FORM, email: "kim@example.com" });
    expect(confirmations().map((m) => m.to[0])).toEqual(["sam@example.com", "kim@example.com"]);
    const keys = [...turns.keys()];
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k).toMatch(/^interest:confirmed:[0-9a-f]{24}$/);
    expect(takeTurn).toHaveBeenCalledWith(keys[0], 86400);
  });

  it("isn't sent for an entry that didn't go through, so no one is told they're on the list when they aren't", async () => {
    addInterest.mockRejectedValue(new Error("store down"));
    resend.mockImplementation(async () => ({ ok: false, status: 500 }));
    expect((await post(FORM)).status).toBe(503);
    expect(sentTo()).toEqual(["owner@example.com"]); // the copy was tried; no confirmation
  });

  it("is sent for an entry not kept but emailed to you, once the copy has gone", async () => {
    addInterest.mockRejectedValue(new Error("store down"));
    expect((await post(FORM)).status).toBe(200);
    expect(sentTo()).toEqual(["owner@example.com", "sam@example.com"]);
  });

  it("never changes the answer: one that fails, or can't be counted, still leaves the visitor on the list", async () => {
    resend.mockImplementation(async (url, init) => (JSON.parse(init.body).to.includes("sam@example.com") ? { ok: false, status: 403 } : { ok: true, status: 200 }));
    expect(await answer(await post(FORM))).toEqual([200, { ok: true }]);
    resend.mockClear();
    takeTurn.mockRejectedValue(new Error("store down"));
    expect((await post({ ...FORM, email: "kim@example.com" })).status).toBe(200);
    expect(sentTo()).toEqual(["owner@example.com"]);
  });

  it("stops for the day past the day's cap, the entries still kept and copied", async () => {
    countHit.mockImplementation(async (key) => (key.startsWith("interest:confirmations:") ? 101 : 1));
    expect((await post(FORM)).status).toBe(200);
    expect(addInterest).toHaveBeenCalledTimes(1);
    expect(sentTo()).toEqual(["owner@example.com"]);
  });

  it("isn't sent without a sender of our own", async () => {
    delete process.env.REGISTER_INTEREST_FROM;
    expect((await post(FORM)).status).toBe(200);
    expect(sentTo()).toEqual(["owner@example.com"]);
  });

  it("gives the address its turn back when it isn't sent, so registering again brings it", async () => {
    resend.mockImplementation(async (url, init) => (JSON.parse(init.body).to.includes("sam@example.com") ? { ok: false, status: 503 } : { ok: true, status: 200 }));
    expect((await post(FORM)).status).toBe(200);
    const key = takeTurn.mock.calls[0][0];
    expect(giveBackTurn).toHaveBeenCalledWith(key, await takeTurn.mock.results[0].value);
    expect(turns.size).toBe(0);
    resend.mockImplementation(async () => ({ ok: true, status: 200 }));
    expect((await post(FORM)).status).toBe(200);
    expect(confirmations()).toHaveLength(2); // the one that failed, then this one
    expect(giveBackTurn).toHaveBeenCalledTimes(1); // sent, so the turn is used
    await post(FORM);
    expect(confirmations()).toHaveLength(2); // and once it's used, the day's done
    expect(giveBackTurn).toHaveBeenCalledTimes(1);
  });

  it("gives the turn back too when one can't be sent at all: past the day's cap, with no sender, or failing on the way", async () => {
    countHit.mockImplementation(async (key) => (key.startsWith("interest:confirmations:") ? 101 : 1));
    await post(FORM);
    delete process.env.REGISTER_INTEREST_FROM;
    countHit.mockImplementation(async () => 1);
    await post(FORM);
    process.env.REGISTER_INTEREST_FROM = "FootballMGR <hello@example.com>";
    resend.mockImplementation(async (url, init) => { if (JSON.parse(init.body).to.includes("sam@example.com")) throw new TypeError("network"); return { ok: true, status: 200 }; });
    await post(FORM);
    expect(giveBackTurn).toHaveBeenCalledTimes(3);
    expect(giveBackTurn.mock.calls.every(([k]) => /^interest:confirmed:[0-9a-f]{24}$/.test(k))).toBe(true);
    expect(turns.size).toBe(0);
  });

  it("leaves the turn alone when it isn't this entry's, or it can't be read, and the day's cap too", async () => {
    takeTurn.mockResolvedValue(null);
    await post(FORM);
    takeTurn.mockRejectedValue(new Error("store down"));
    await post(FORM);
    expect(giveBackTurn).not.toHaveBeenCalled();
    expect(confirmations()).toHaveLength(0);
    expect(countHit.mock.calls.filter(([k]) => k.startsWith("interest:confirmations:"))).toEqual([]);
  });
});

describe("POST /api/register-interest: the line it leaves in the server's log", () => {
  beforeEach(() => { process.env.REGISTER_INTEREST_FROM = "FootballMGR <hello@example.com>"; });
  const logged = () => [...info.mock.calls, ...warn.mock.calls].map((c) => c.join(" ")).filter((l) => l.startsWith("[register-interest]"));

  it("is one line for each entry, a quiet one when both emails went", async () => {
    await post(FORM);
    await post(FORM, { ...JSON_TYPE, "x-forwarded-for": "198.51.100.4" });
    expect(info.mock.calls.map((c) => c[0])).toEqual([
      "[register-interest] kept; copy: emailed; confirmation: confirmed",
      "[register-interest] kept; copy: emailed; confirmation: already confirmed today"
    ]);
    expect(logged()).toHaveLength(2);
  });

  it("is a warning naming what didn't go, and why", async () => {
    resend.mockImplementation(async (url, init) => (JSON.parse(init.body).to.includes("sam@example.com") ? { ok: false, status: 403 } : { ok: true, status: 200 }));
    await post(FORM);
    expect(warn).toHaveBeenLastCalledWith("[register-interest] kept; copy: emailed; confirmation: confirmation failed (403)");
    resend.mockImplementation(async () => { throw Object.assign(new TypeError("fetch failed to reach sam@example.com"), { cause: { code: "ECONNRESET" } }); });
    await post({ ...FORM, email: "kim@example.com" });
    expect(warn).toHaveBeenLastCalledWith("[register-interest] kept; copy: email failed (TypeError ECONNRESET); confirmation: confirmation failed (TypeError ECONNRESET)");
    delete process.env.REGISTER_INTEREST_EMAILS;
    delete process.env.REGISTER_INTEREST_FROM;
    resend.mockImplementation(async () => ({ ok: true, status: 200 }));
    await post({ ...FORM, email: "lee@example.com" });
    expect(warn).toHaveBeenLastCalledWith("[register-interest] kept; copy: email not configured; confirmation: confirmation not configured");
  });

  it("says when the entry couldn't be kept, and when nothing got it through", async () => {
    addInterest.mockRejectedValue(new Error("store down"));
    resend.mockImplementation(async () => ({ ok: false, status: 500 }));
    expect((await post(FORM)).status).toBe(503);
    expect(warn).toHaveBeenLastCalledWith("[register-interest] not kept (Error); copy: email failed (500); no confirmation");
    resend.mockImplementation(async () => ({ ok: true, status: 200 }));
    expect((await post(FORM)).status).toBe(200);
    expect(warn).toHaveBeenLastCalledWith("[register-interest] not kept (Error); copy: emailed; confirmation: confirmed");
  });

  it("never holds a name or an address", async () => {
    resend.mockImplementation(async () => { throw Object.assign(new TypeError("fetch failed: sam@example.com"), { cause: { code: "sam@example.com" } }); });
    await post(FORM);
    takeTurn.mockRejectedValue(new Error("no sam@example.com"));
    await post(FORM);
    const all = JSON.stringify([...info.mock.calls, ...warn.mock.calls]);
    expect(logged().length).toBeGreaterThanOrEqual(2);
    for (const s of ["sam@example.com", "Sam Walker", "Southbank", "example.com", "owner@"]) expect(all).not.toContain(s);
  });
});

describe("POST /api/register-interest through Microsoft 365", () => {
  it("sends the copy and the confirmation from FootballMGR's mailbox, with one sign-in, and nothing through Resend", async () => {
    Object.assign(process.env, { M365_TENANT_ID: "tenant-1111", M365_CLIENT_ID: "client-2222", M365_CLIENT_SECRET: "secret-3333", M365_MAILBOX: "hello@example.com" });
    const f = vi.fn(async (url) => (String(url).startsWith("https://login.microsoftonline.com/")
      ? { ok: true, status: 200, json: async () => ({ access_token: "token-1", expires_in: 3600 }) }
      : { ok: true, status: 202, json: async () => ({}) }));
    globalThis.fetch.mockImplementation(f);
    expect(await answer(await post(FORM))).toEqual([200, { ok: true }]);
    const urls = f.mock.calls.map(([url]) => String(url));
    expect(urls.filter((u) => u.startsWith("https://login.microsoftonline.com/tenant-1111/"))).toHaveLength(1);
    expect(urls.filter((u) => u === "https://graph.microsoft.com/v1.0/users/hello%40example.com/sendMail")).toHaveLength(2);
    expect(urls.filter((u) => u.startsWith("https://api.resend.com"))).toHaveLength(0);
    const to = f.mock.calls.filter(([url]) => String(url).startsWith("https://graph")).map(([, init]) => JSON.parse(init.body).message.toRecipients[0].emailAddress.address);
    expect(to.sort()).toEqual(["owner@example.com", "sam@example.com"]);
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
