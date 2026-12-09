import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/sign-in-code: sends a code to a mobile on WhatsApp. The store, the
// lookup and WhatsApp are stand-ins.
const { countHit, peekCount, emailForMobile, mobileAnswer, newCode, sendCode, auth } = vi.hoisted(() => ({
  countHit: vi.fn(), peekCount: vi.fn(), emailForMobile: vi.fn(), mobileAnswer: vi.fn(), newCode: vi.fn(), sendCode: vi.fn(), auth: vi.fn()
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/directory", () => ({ isAdminEmail: (e) => e === "owner@club.com" }));
vi.mock("@/lib/store", () => ({ countHit, peekCount }));
vi.mock("@/lib/mobileSignIn", () => ({ emailForMobile, mobileAnswer, newCode, mobileKey: (m) => "key-" + m }));
vi.mock("@/lib/whatsapp", async (orig) => ({ ...(await orig()), sendCode }));

const KEYS = ["AUTH_SECRET", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE", "WHATSAPP_CODES_PER_DAY", "APP_ENV"];
let saved, counts, log;
beforeEach(() => {
  vi.clearAllMocks();
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, { AUTH_SECRET: "s", WHATSAPP_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123456789012345", WHATSAPP_TEMPLATE: "sign_in_code" });
  counts = new Map();
  countHit.mockImplementation(async (key) => { counts.set(key, (counts.get(key) || 0) + 1); return counts.get(key); });
  peekCount.mockImplementation(async (key) => counts.get(key) || 0);
  emailForMobile.mockResolvedValue("mum@a.com");
  newCode.mockResolvedValue("042917");
  sendCode.mockResolvedValue("sent");
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

const post = async (body, ip = "203.0.113.7") => {
  const { POST } = await import("@/app/api/sign-in-code/route");
  return POST(fakeRequest({ method: "POST", body, headers: { "x-forwarded-for": ip } }));
};

describe("POST /api/sign-in-code", () => {
  it("sends a code to a number that can sign in", async () => {
    const res = await post({ mobile: "0412 345 678" });
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(newCode).toHaveBeenCalledWith("+61412345678");
    expect(sendCode).toHaveBeenCalledWith("+61412345678", "042917");
  });

  it("answers the same, and sends nothing, for a number that can't", async () => {
    emailForMobile.mockResolvedValue(null);
    const res = await post({ mobile: "0412 345 678" });
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(newCode).not.toHaveBeenCalled();
    expect(sendCode).not.toHaveBeenCalled();
  });

  it("refuses what isn't a mobile, and is not there until WhatsApp is set up", async () => {
    expect((await post({ mobile: "mum@a.com" })).status).toBe(400);
    expect((await post("not json")).status).toBe(400);
    delete process.env.WHATSAPP_TOKEN;
    expect((await post({ mobile: "0412 345 678" })).status).toBe(404);
    expect(emailForMobile).not.toHaveBeenCalled();
  });

  it("half set up, says which setting is wrong: in the log, and in the answer on a development site only", async () => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = "+1 555 909 1796";
    let res = await post({ mobile: "0412 345 678" });
    expect([res.status, await res.json()]).toEqual([404, { error: "off" }]);
    expect(log.mock.calls[0][0]).toBe("WhatsApp sign-in is off: WHATSAPP_PHONE_NUMBER_ID should be digits only (the number's ID, not the phone number)");
    process.env.APP_ENV = "development";
    res = await post({ mobile: "0412 345 678" });
    expect(await res.json()).toEqual({ error: "off", why: "WHATSAPP_PHONE_NUMBER_ID should be digits only (the number's ID, not the phone number)" });
  });

  it("sends one number three codes in a while, then says wait", async () => {
    for (let i = 0; i < 3; i++) expect((await post({ mobile: "0412 345 678" }, "203.0.113." + i)).status).toBe(200);
    const res = await post({ mobile: "0412 345 678" }, "203.0.113.99");
    expect([res.status, await res.json()]).toEqual([429, { error: "wait" }]);
    expect(sendCode).toHaveBeenCalledTimes(3);
  });

  it("takes ten asks from one address in a while, then says wait", async () => {
    for (let i = 0; i < 10; i++) expect((await post({ mobile: "04123456" + String(i).padStart(2, "0") })).status).toBe(200);
    expect((await post({ mobile: "0412 345 699" })).status).toBe(429);
  });

  it("stops at the day's cap, and says so in the log only", async () => {
    process.env.WHATSAPP_CODES_PER_DAY = "2";
    expect((await post({ mobile: "0412 345 601" })).status).toBe(200);
    expect((await post({ mobile: "0412 345 602" })).status).toBe(200);
    const res = await post({ mobile: "0412 345 603" });
    expect([res.status, await res.json()]).toEqual([503, { error: "send" }]);
    expect(sendCode).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0][0]).toContain("WHATSAPP_CODES_PER_DAY");
  });

  it("says it couldn't send when WhatsApp refuses, logs why, and doesn't count it against the day", async () => {
    sendCode.mockResolvedValue("not sent (HTTP 400 code 131030 OAuthException)");
    const res = await post({ mobile: "0412 345 678" });
    expect([res.status, await res.json()]).toEqual([503, { error: "send" }]);
    expect(log).toHaveBeenCalledWith("sign-in code not sent (HTTP 400 code 131030 OAuthException)");
    expect([...counts.keys()].some((k) => k.startsWith("signin:day:"))).toBe(false);
  });
});

describe("GET /api/sign-in-code", () => {
  const get = async (mobile) => {
    const { GET } = await import("@/app/api/sign-in-code/route");
    return GET(fakeRequest({ url: "https://x.test/api/sign-in-code?mobile=" + encodeURIComponent(mobile) }));
  };

  it("tells the super admin why a mobile gets no code, or whom it signs in as", async () => {
    auth.mockResolvedValue({ user: { email: "owner@club.com" } });
    mobileAnswer.mockResolvedValue({ email: null, why: "This mobile is beside two emails." });
    let res = await get("0412 345 678");
    expect([res.status, await res.json()]).toEqual([200, { mobile: "+61412345678", canSignIn: false, why: "This mobile is beside two emails." }]);
    mobileAnswer.mockResolvedValue({ email: "mum@a.com" });
    res = await get("0412 345 678");
    expect(await res.json()).toEqual({ mobile: "+61412345678", canSignIn: true, email: "mum@a.com" });
  });

  it("tells nobody else", async () => {
    auth.mockResolvedValue({ user: { email: "coach@a.com" } });
    expect((await get("0412 345 678")).status).toBe(403);
    auth.mockResolvedValue(null);
    expect((await get("0412 345 678")).status).toBe(403);
    expect(mobileAnswer).not.toHaveBeenCalled();
  });
});
