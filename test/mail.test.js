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
    expect(microsoftSetting({ ...M365, M365_CLIENT_SECRET: " " })).toEqual({ on: false, why: "M365_CLIENT_SECRET not set", partly: true });
    expect(microsoftSetting({ M365_MAILBOX: "hello@example.com" }).why).toBe("M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET not set");
    expect(microsoftSetting({})).toEqual({ on: false, why: "M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET, M365_MAILBOX not set", partly: false });
    expect(mailVia({ ...M365, M365_MAILBOX: "", RESEND_API_KEY: "re_test" })).toBe("resend");
    expect(microsoftSetting({ ...M365, M365_MAILBOX: "  hello@example.com " }).mailbox).toBe("hello@example.com");
  });

  it("tells the log, once, when only some of them are set, naming the ones missing and never a value", async () => {
    const partly = { ...M365, M365_CLIENT_SECRET: "" };
    expect(mailVia(partly)).toBe(null);
    expect(mailVia(partly)).toBe(null);
    expect(await sendEmail(MSG, { ...partly, RESEND_API_KEY: "re_test" }, vi.fn(async () => ({ ok: true, status: 200 })))).toEqual({ ok: true });
    expect(warn.mock.calls).toEqual([["[mail] Microsoft 365 isn't used: M365_CLIENT_SECRET not set. Set all four M365_ settings, or none."]]);
    mailVia({ ...M365, M365_MAILBOX: "" });
    expect(warn).toHaveBeenLastCalledWith("[mail] Microsoft 365 isn't used: M365_MAILBOX not set. Set all four M365_ settings, or none.");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/tenant-1111|client-2222|secret-value|hello@example/);
  });

  it("says nothing when none of them is set, or all are", () => {
    mailVia({});
    mailVia({ RESEND_API_KEY: "re_test" });
    mailVia(M365);
    expect(warn).not.toHaveBeenCalled();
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
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: sign-in 401 invalid_client (AADSTS7000215)");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-value-3333");
  });

  it("logs the ids Microsoft's support asks for with a refused sign-in, and none of its words", async () => {
    const f = microsoft({ token: { ok: false, status: 400, body: {
      error: "unauthorized_client",
      error_description: "AADSTS700016: Application with identifier 'client-2222' was not found in the directory 'hello@example.com'. Trace ID: 8f0c9a0e-0000-4000-8000-000000000001",
      error_codes: [700016],
      trace_id: "8F0C9A0E-0000-4000-8000-000000000001",
      correlation_id: "0d1e2f3a-0000-4000-8000-000000000002",
      timestamp: "2026-12-06 05:05:05Z"
    } } });
    await sendEmail(MSG, M365, f);
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: sign-in 400 unauthorized_client (AADSTS700016, trace id 8F0C9A0E-0000-4000-8000-000000000001, correlation id 0d1e2f3a-0000-4000-8000-000000000002)");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/hello@example|client-2222|not found/);
  });

  it("says so when Graph refuses the email, with Microsoft's reason in the log", async () => {
    const f = microsoft({ send: { ok: false, status: 403, body: { error: { code: "ErrorAccessDenied", message: "Access is denied." } } } });
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: false, status: 403 });
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: 403 ErrorAccessDenied");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("token-1");
  });

  it("logs Graph's request-id and date with a refusal, from its header or its body, and none of its words", async () => {
    const inner = { date: "2026-12-06T05:05:05", "request-id": "11111111-2222-4333-8444-555555555555", "client-request-id": "11111111-2222-4333-8444-555555555555" };
    const f = microsoft({ send: { ok: false, status: 404, body: { error: { code: "ErrorInvalidUser", message: "The requested user 'hello@example.com' is invalid.", innerError: inner } } } });
    await sendEmail(MSG, M365, f);
    expect(warn).toHaveBeenLastCalledWith("[mail] Microsoft 365 didn't send the email: 404 ErrorInvalidUser (request-id 11111111-2222-4333-8444-555555555555, date 2026-12-06T05:05:05)");
    const header = vi.fn(async (url) => (String(url).startsWith("https://login")
      ? { ok: true, status: 200, json: async () => ({ access_token: "token-1", expires_in: 3600 }) }
      : { ok: false, status: 429, headers: new Headers({ "request-id": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }), json: async () => ({ error: { code: "ApplicationThrottled", message: "hello@example.com" } }) }));
    await sendEmail(MSG, M365, header);
    expect(warn).toHaveBeenLastCalledWith("[mail] Microsoft 365 didn't send the email: 429 ApplicationThrottled (request-id aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee)");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/hello@example|invalid\.|token-1/);
  });

  it("logs the reason from Graph's headers when its refusal has no JSON", async () => {
    const f = vi.fn(async (url) => (String(url).startsWith("https://login")
      ? { ok: true, status: 200, json: async () => ({ access_token: "token-1", expires_in: 3600 }) }
      : {
        ok: false, status: 401, json: async () => { throw new SyntaxError("not json"); },
        headers: new Headers({
          "www-authenticate": 'Bearer realm="", error="invalid_token", error_description="The token for hello@example.com has expired", authorization_uri="https://login.microsoftonline.com/common/oauth2/authorize"',
          "x-ms-diagnostics": '2000001;reason="The token for hello@example.com has expired";error_category="invalid_token"',
          "request-id": "12345678-1234-4234-8234-123456789abc"
        })
      }));
    expect(await sendEmail(MSG, M365, f)).toEqual({ ok: false, status: 401 });
    expect(warn).toHaveBeenLastCalledWith("[mail] Microsoft 365 didn't send the email: 401 invalid_token (request-id 12345678-1234-4234-8234-123456789abc, x-ms-diagnostics 2000001)");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/hello@example|expired|token-1/);
  });

  it("leaves out anything that isn't a plain code or id, and copes with a body that isn't one", async () => {
    const f = microsoft({ send: { ok: false, status: 400, body: { error: { code: "bad code hello@example.com", innerError: { "request-id": "not-an-id hello@example.com", date: "tomorrow" } } } } });
    await sendEmail(MSG, M365, f);
    expect(warn).toHaveBeenLastCalledWith("[mail] Microsoft 365 didn't send the email: 400");
    forgetToken();
    const nothing = vi.fn(async () => ({ ok: false, status: 500, json: async () => null }));
    expect(await sendEmail(MSG, M365, nothing)).toEqual({ ok: false, status: "sign-in 500" });
    expect(warn).toHaveBeenLastCalledWith("[mail] Microsoft 365 didn't send the email: sign-in 500");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("hello@example");
  });

  it("lets a network failure through, for the caller to handle", async () => {
    const f = vi.fn(async () => { throw new TypeError("network"); });
    await expect(sendEmail(MSG, M365, f)).rejects.toThrow("network");
  });
});

describe("sendEmail through Microsoft 365 on Azure, with no secret", () => {
  // App Service sets IDENTITY_ENDPOINT and IDENTITY_HEADER; the web app's
  // managed identity is the app registration's credential instead of a secret.
  const AZURE = {
    M365_TENANT_ID: "tenant-1111",
    M365_CLIENT_ID: "client-2222",
    M365_MAILBOX: "hello@example.com",
    M365_MANAGED_IDENTITY_CLIENT_ID: "identity-4444",
    IDENTITY_ENDPOINT: "http://169.254.129.3:8081/msi/token",
    IDENTITY_HEADER: "header-5555"
  };
  const ENDPOINT = "http://169.254.129.3:8081/msi/token";
  function azure({ identity = (n) => ({ ok: true, status: 200, body: { access_token: `mi-token-${n}`, expires_on: String(Math.floor(Date.now() / 1000) + 86400), resource: "api://AzureADTokenExchange", token_type: "Bearer" } }), token = { ok: true, status: 200, body: { access_token: "token-1", expires_in: 3599 } } } = {}) {
    let i = 0, t = 0;
    return vi.fn(async (url) => {
      const u = String(url);
      if (u.startsWith(ENDPOINT)) { i += 1; const r = identity(i); return { ok: r.ok, status: r.status, json: async () => r.body }; }
      if (u.startsWith("https://login.microsoftonline.com/")) { t += 1; const r = typeof token === "function" ? token(t) : token; return { ok: r.ok, status: r.status, json: async () => r.body }; }
      return { ok: true, status: 202, json: async () => ({}) };
    });
  }

  it("is on with the identity in place of the secret, and only on Azure", () => {
    expect(microsoftSetting(AZURE)).toEqual({ on: true, tenant: "tenant-1111", client: "client-2222", mailbox: "hello@example.com", identity: "identity-4444", endpoint: ENDPOINT, header: "header-5555" });
    expect(mailVia(AZURE)).toBe("microsoft365");
    const offAzure = { ...AZURE, IDENTITY_ENDPOINT: "", IDENTITY_HEADER: "" };
    expect(microsoftSetting(offAzure)).toEqual({ on: false, why: "M365_CLIENT_SECRET not set (M365_MANAGED_IDENTITY_CLIENT_ID works only on Azure App Service)", partly: true });
    expect(microsoftSetting({ ...offAzure, M365_CLIENT_SECRET: "secret-value-3333" }).secret).toBe("secret-value-3333");
    expect(microsoftSetting({ ...AZURE, M365_CLIENT_SECRET: "secret-value-3333" }).identity).toBe("identity-4444");
  });

  it("asks Azure for the identity's token, then gives it to Microsoft's sign-in in place of a secret", async () => {
    const f = azure();
    expect(await sendEmail(MSG, AZURE, f)).toEqual({ ok: true });
    const [[miUrl, miInit]] = calls(f, ENDPOINT);
    const q = new URL(miUrl).searchParams;
    expect(Object.fromEntries(q)).toEqual({ "api-version": "2019-08-01", resource: "api://AzureADTokenExchange", client_id: "identity-4444" });
    expect(miInit.headers).toEqual({ "X-IDENTITY-HEADER": "header-5555" });
    const [[url, init]] = calls(f, "https://login");
    expect(url).toBe(TOKEN_URL);
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({
      client_id: "client-2222",
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: "mi-token-1"
    });
    expect(calls(f, "https://graph")[0][1].headers.Authorization).toBe("Bearer token-1");
  });

  it("keeps the identity's token through Graph token renewals, and signs in once for emails at the same moment", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-06T00:00:00Z") });
    const f = azure({ token: (n) => ({ ok: true, status: 200, body: { access_token: `token-${n}`, expires_in: 3600 } }) });
    await Promise.all([sendEmail(MSG, AZURE, f), sendEmail(MSG, AZURE, f)]);
    vi.setSystemTime(new Date("2026-12-06T01:00:00Z"));
    await sendEmail(MSG, AZURE, f);
    expect(calls(f, "https://login")).toHaveLength(2);
    expect(calls(f, ENDPOINT)).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-06T23:56:00Z"));
    await sendEmail(MSG, AZURE, f);
    expect(calls(f, ENDPOINT)).toHaveLength(2);
  });

  it("says why when the trust isn't set up, logs Microsoft's number and no token, and asks Azure afresh next time", async () => {
    const f = azure({ token: { ok: false, status: 401, body: { error: "invalid_client", error_codes: [70021], error_description: "AADSTS70021: No matching federated identity record found." } } });
    expect(await sendEmail(MSG, AZURE, f)).toEqual({ ok: false, status: "sign-in 401" });
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: sign-in 401 invalid_client (AADSTS70021)");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/mi-token|header-5555/);
    await sendEmail(MSG, AZURE, f);
    expect(calls(f, ENDPOINT)).toHaveLength(2);
    expect(calls(f, "https://graph")).toHaveLength(0);
  });

  it("says so when Azure won't give the identity's token (not attached to the web app)", async () => {
    const f = azure({ identity: () => ({ ok: false, status: 400, body: { error: "invalid_request" } }) });
    expect(await sendEmail(MSG, AZURE, f)).toEqual({ ok: false, status: "managed identity 400" });
    expect(warn).toHaveBeenCalledWith("[mail] Microsoft 365 didn't send the email: managed identity 400 invalid_request");
    expect(calls(f, "https://login")).toHaveLength(0);
  });

  it("takes an empty answer from Azure as no token, not as a crash", async () => {
    const f = azure({ identity: () => ({ ok: true, status: 200, body: null }) });
    expect(await sendEmail(MSG, AZURE, f)).toEqual({ ok: false, status: "managed identity 200" });
    expect(calls(f, "https://login")).toHaveLength(0);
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
