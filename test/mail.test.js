import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { microsoftSetting, mailVia, sendEmail, forgetToken } from "@/lib/mail";

// The site's email (lib/mail.js): through Microsoft 365 from FootballMGR's own
// mailbox when its app registration is set, else through Resend. Microsoft's
// sign-in, Graph and Resend are stand-ins. Every id, secret and address is made up.
const M365 = {
  M365_TENANT_ID: "tenant-1111",
  M365_CLIENT_ID: "client-2222",
  M365_CLIENT_SECRET: "secret-value-3333",
  M365_MAILBOX: "hello@example.com"
};
const MSG = { to: ["owner@example.com", "helper@example.com"], subject: "Hello", text: "Line one\nLine two", replyTo: "sam@example.com", from: "Team <team@example.com>" };
const TOKEN_URL = "https://login.microsoftonline.com/tenant-1111/oauth2/v2.0/token";
const SEND_URL = "https://graph.microsoft.com/v1.0/users/hello%40example.com/sendMail";

// Microsoft's stand-in: a token, then Graph accepting the email (202, as Graph does).
function microsoft({ token = { ok: true, status: 200, body: { access_token: "token-1", expires_in: 3599 } }, send = { ok: true, status: 202, body: {} } } = {}) {
  let n = 0;
  return vi.fn(async (url) => {
    if (String(url).startsWith("https://login.microsoftonline.com/")) {
      n += 1;
      const t = typeof token === "function" ? token(n) : token;
      return { ok: t.ok, status: t.status, json: async () => t.body };
    }
    const s = typeof send === "function" ? send() : send;
    return { ok: s.ok, status: s.status, json: async () => s.body };
  });
}
const calls = (f, start) => f.mock.calls.filter(([url]) => String(url).startsWith(start));

let warn;
beforeEach(() => {
  forgetToken();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("which way the site sends", () => {
  it("is Microsoft 365 with all four of its settings, which wins over Resend", () => {
    expect(microsoftSetting(M365)).toEqual({ on: true, tenant: "tenant-1111", client: "client-2222", secret: "secret-value-3333", mailbox: "hello@example.com" });
    expect(mailVia({ ...M365, RESEND_API_KEY: "re_test" })).toBe("microsoft365");
    expect(mailVia({ RESEND_API_KEY: "re_test" })).toBe("resend");
    expect(mailVia({})).toBe(null);
  });

  it("isn't Microsoft 365 with one of them missing or blank, and says which", () => {
    expect(microsoftSetting({ ...M365, M365_CLIENT_SECRET: " " })).toEqual({ on: false, why: "M365_CLIENT_SECRET not set" });
    expect(microsoftSetting({ M365_MAILBOX: "hello@example.com" }).why).toBe("M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET not set");
    expect(mailVia({ ...M365, M365_MAILBOX: "", RESEND_API_KEY: "re_test" })).toBe("resend");
    expect(microsoftSetting({ ...M365, M365_MAILBOX: "  hello@example.com " }).mailbox).toBe("hello@example.com");
  });
});

describe("sendEmail through Microsoft 365", () => {
  it("signs the app in, then sends from the mailbox as plain text, keeping a copy in its Sent Items", async () => {
    const f = microsoft();
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: true });

    const [tokenUrl, tokenInit] = calls(f, "https://login")[0];
    expect(tokenUrl).toBe(TOKEN_URL);
    expect(tokenInit.method).toBe("POST");
    expect(tokenInit.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(tokenInit.body))).toEqual({
      client_id: "client-2222", client_secret: "secret-value-3333", scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials"
    });

    const [sendUrl, sendInit] = calls(f, "https://graph")[0];
    expect(sendUrl).toBe(SEND_URL);
    expect(sendInit.headers.Authorization).toBe("Bearer token-1");
    expect(JSON.parse(sendInit.body)).toEqual({
      message: {
        subject: "Hello",
        body: { contentType: "Text", content: "Line one\nLine two" },
        toRecipients: [{ emailAddress: { address: "owner@example.com" } }, { emailAddress: { address: "helper@example.com" } }],
        replyTo: [{ emailAddress: { address: "sam@example.com" } }]
      },
      saveToSentItems: true
    });
  });

  it("sends from the mailbox whatever `from` says, and leaves out a reply-to that isn't given", async () => {
    const f = microsoft();
    await sendEmail({ ...MSG, replyTo: "" }, M365, f);
    const sent = JSON.parse(calls(f, "https://graph")[0][1].body);
    expect(sent.message.replyTo).toBeUndefined();
    expect(sent.message.from).toBeUndefined();
    expect(calls(f, "https://api.resend.com")).toHaveLength(0);
  });

  it("keeps the token for the next email, until five minutes before it runs out", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-06T00:00:00Z") });
    const f = microsoft({ token: (n) => ({ ok: true, status: 200, body: { access_token: `token-${n}`, expires_in: 3600 } }) });
    await sendEmail(MSG, M365, f);
    await sendEmail(MSG, M365, f);
    expect(calls(f, "https://login")).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-06T00:54:00Z"));
    await sendEmail(MSG, M365, f);
    expect(calls(f, "https://login")).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-06T00:55:01Z"));
    await sendEmail(MSG, M365, f);
    expect(calls(f, "https://login")).toHaveLength(2);
    expect(calls(f, "https://graph").map(([, init]) => init.headers.Authorization)).toEqual(["Bearer token-1", "Bearer token-1", "Bearer token-1", "Bearer token-2"]);
  });

  it("signs in once for emails sent at the same moment", async () => {
    const f = microsoft();
    expect(await Promise.all([sendEmail(MSG, M365, f), sendEmail(MSG, M365, f), sendEmail(MSG, M365, f)])).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(calls(f, "https://login")).toHaveLength(1);
    expect(calls(f, "https://graph")).toHaveLength(3);
  });

  it("tries the sign-in again on the next email after one that failed", async () => {
    const f = microsoft({ token: (n) => (n === 1 ? { ok: false, status: 503, body: {} } : { ok: true, status: 200, body: { access_token: "token-2", expires_in: 3600 } }) });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: false, status: "sign-in 503" });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: true });
    expect(calls(f, "https://login")).toHaveLength(2);
  });

  it("gets a new token after Graph turns one down, and for new settings", async () => {
    let first = true;
    const f = microsoft({
      token: (n) => ({ ok: true, status: 200, body: { access_token: `token-${n}`, expires_in: 3600 } }),
      send: () => (first ? ((first = false), { ok: false, status: 401, body: { error: { code: "InvalidAuthenticationToken" } } }) : { ok: true, status: 202, body: {} })
    });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: false, status: 401 });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: true });
    expect(calls(f, "https://login")).toHaveLength(2);
    await sendEmail(MSG, { ...M365, M365_CLIENT_SECRET: "a-new-secret" }, f);
    expect(calls(f, "https://login")).toHaveLength(3);
  });

  it("says so when Microsoft won't let the app in, logging Microsoft's reason and never the secret", async () => {
    const f = microsoft({ token: { ok: false, status: 401, body: { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." } } });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: false, status: "sign-in 401" });
    expect(calls(f, "https://graph")).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: sign-in 401 invalid_client");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-value-3333");
  });

  it("says so when Graph refuses the email, with Microsoft's reason in the log", async () => {
    const f = microsoft({ send: { ok: false, status: 403, body: { error: { code: "ErrorAccessDenied", message: "Access is denied." } } } });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: false, status: 403 });
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: 403 ErrorAccessDenied");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("token-1");
  });

  it("lets a network failure through, for the caller to handle", async () => {
    const f = vi.fn(async () => { throw new TypeError("network"); });
    await expect(sendEmail(MSG, M365, f)).rejects.toThrow("network");
  });
});

describe("sendEmail through Resend", () => {
  it("posts the email as before, from `from`", async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200 }));
    expect(await sendEmail(MSG, { RESEND_API_KEY: "re_test" }, f)).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body)).toEqual({ from: "Team <team@example.com>", to: ["owner@example.com", "helper@example.com"], reply_to: "sam@example.com", subject: "Hello", text: "Line one\nLine two" });
    await sendEmail({ ...MSG, replyTo: undefined }, { RESEND_API_KEY: "re_test" }, f);
    expect(JSON.parse(f.mock.calls[1][1].body).reply_to).toBeUndefined();
    expect(await sendEmail(MSG, { RESEND_API_KEY: "re_test" }, async () => ({ ok: false, status: 422 }))).toEqual({ ok: false, status: 422 });
  });

  it("isn't tried with no way to send", async () => {
    const f = vi.fn();
    expect(await sendEmail(MSG, {}, f)).toEqual({ ok: false, status: "not configured" });
    expect(f).not.toHaveBeenCalled();
  });
});
