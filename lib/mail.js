// The site's email, one way out. Server only.
//
// Through Microsoft 365 when FootballMGR's app registration is set: Microsoft
// Graph sends it from FootballMGR's own mailbox (M365_MAILBOX), the one mailbox
// the app is allowed to send from (README, "Email from Microsoft 365").
// Otherwise through Resend, as before, when RESEND_API_KEY is set.
//
// Microsoft 365 needs all four of these, or it isn't used:
//   M365_TENANT_ID      the Microsoft 365 organisation's id (Directory (tenant) ID)
//   M365_CLIENT_ID      the app registration's id (Application (client) ID)
//   M365_CLIENT_SECRET  its client secret
//   M365_MAILBOX        the address it sends from: a shared mailbox
//
// On Azure App Service the secret can go: M365_MANAGED_IDENTITY_CLIENT_ID,
// the client id of a managed identity attached to the web app, which the app
// registration trusts as its credential (README, "The development site on
// Azure"). The site asks Azure for that identity's token, and Microsoft's
// sign-in takes it in place of the secret. The app registration, its one
// mailbox and Exchange's limit on it stay as they are. Off Azure, App Service's
// IDENTITY_ENDPOINT and IDENTITY_HEADER aren't there, so the secret is needed.
import { createHash } from "node:crypto";

const LOGIN = "https://login.microsoftonline.com";
const EXCHANGE_AUDIENCE = "api://AzureADTokenExchange";
const GRAPH = "https://graph.microsoft.com";
const RESEND = "https://api.resend.com/emails";

const trim = (v) => String(v ?? "").trim();

// { on: true, tenant, client, secret, mailbox }, or on Azure with a managed
// identity { on: true, tenant, client, mailbox, identity, endpoint, header },
// or { on: false, why }.
export function microsoftSetting(env = process.env) {
  const s = { tenant: trim(env.M365_TENANT_ID), client: trim(env.M365_CLIENT_ID), secret: trim(env.M365_CLIENT_SECRET), mailbox: trim(env.M365_MAILBOX) };
  const mi = { identity: trim(env.M365_MANAGED_IDENTITY_CLIENT_ID), endpoint: trim(env.IDENTITY_ENDPOINT), header: trim(env.IDENTITY_HEADER) };
  const onAzure = mi.identity && mi.endpoint && mi.header;
  const named = { M365_TENANT_ID: s.tenant, M365_CLIENT_ID: s.client, M365_CLIENT_SECRET: onAzure || s.secret, M365_MAILBOX: s.mailbox };
  const missing = Object.keys(named).filter((k) => !named[k]);
  if (missing.length) {
    const offAzure = mi.identity && missing.includes("M365_CLIENT_SECRET") ? " (M365_MANAGED_IDENTITY_CLIENT_ID works only on Azure App Service)" : "";
    return { on: false, why: `${missing.join(", ")} not set${offAzure}` };
  }
  return onAzure ? { on: true, tenant: s.tenant, client: s.client, mailbox: s.mailbox, ...mi } : { on: true, ...s };
}

// How the site sends: "microsoft365", "resend", or null when it can't.
export function mailVia(env = process.env) {
  if (microsoftSetting(env).on) return "microsoft365";
  return trim(env.RESEND_API_KEY) ? "resend" : null;
}

// The app's token for Microsoft Graph, kept until five minutes before it runs
// out. Its key is a hash of the settings it was got with, so new settings get
// a new token. Emails sent at the same moment (a register-interest copy and
// its confirmation) wait for the same sign-in. On Azure, the managed
// identity's token (it lasts about a day) is kept the same way.
let held = null;
let pending = null;
let assertion = null;
export function forgetToken() {
  held = null;
  pending = null;
  assertion = null;
}

function graphToken(s, fetchImpl) {
  const key = createHash("sha256").update(`${s.tenant}\n${s.client}\n${s.secret || ""}\n${s.identity || ""}`).digest("hex");
  if (held && held.key === key && held.until > Date.now()) return Promise.resolve({ token: held.token });
  if (pending && pending.key === key) return pending.promise;
  const promise = signIn(s, key, fetchImpl).finally(() => {
    if (pending?.promise === promise) pending = null;
  });
  pending = { key, promise };
  return promise;
}

// The managed identity's token, asked of App Service's own token service
// (IDENTITY_ENDPOINT, with the IDENTITY_HEADER it rotates), for the audience
// Microsoft's sign-in takes in place of a secret.
async function identityToken(s, fetchImpl) {
  if (assertion && assertion.identity === s.identity && assertion.until > Date.now()) return { token: assertion.token };
  const url = new URL(s.endpoint);
  url.searchParams.set("api-version", "2019-08-01");
  url.searchParams.set("resource", EXCHANGE_AUDIENCE);
  url.searchParams.set("client_id", s.identity);
  const res = await fetchImpl(url.toString(), { headers: { "X-IDENTITY-HEADER": s.header } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) return { status: `managed identity ${res.status}`, code: body.error };
  const ends = Number(body.expires_on) * 1000;
  assertion = { identity: s.identity, token: body.access_token, until: (Number.isFinite(ends) && ends > 0 ? ends : Date.now() + 3600_000) - 300_000 };
  return { token: body.access_token };
}

async function signIn(s, key, fetchImpl) {
  const form = { client_id: s.client, scope: `${GRAPH}/.default`, grant_type: "client_credentials" };
  if (s.identity) {
    const mi = await identityToken(s, fetchImpl);
    if (!mi.token) return mi;
    Object.assign(form, { client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: mi.token });
  } else {
    form.client_secret = s.secret;
  }
  const res = await fetchImpl(`${LOGIN}/${encodeURIComponent(s.tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString()
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    // A turned-down identity token (run out, or the trust not set up yet) is
    // asked for afresh next time. Microsoft's AADSTS number says which:
    // 70021, no trust for this identity; 700024, its token ran out.
    assertion = null;
    const aadsts = Array.isArray(body.error_codes) && body.error_codes.length ? ` AADSTS${body.error_codes[0]}` : "";
    return { status: `sign-in ${res.status}`, code: body.error ? body.error + (s.identity ? aadsts : "") : undefined };
  }
  const life = Number(body.expires_in) || 3600;
  held = { key, token: body.access_token, until: Date.now() + Math.max(60, life - 300) * 1000 };
  return { token: body.access_token };
}

// Why Microsoft 365 didn't send, for the server's log: the status and
// Microsoft's code for it (like ErrorAccessDenied, or invalid_client for a
// wrong or expired secret). Never the secret or a token.
const refused = (status, code) => {
  console.warn(`[mail] Microsoft 365 didn't send the email: ${status}${code ? ` ${code}` : ""}`);
  return { ok: false, status };
};

// Sends one email: { to: [addresses], subject, text, replyTo, from }. `from` is
// Resend's: Microsoft 365 sends from M365_MAILBOX, under that mailbox's own
// name, and keeps a copy in its Sent Items. Answers { ok: true }, or
// { ok: false, status }: the status of the refusal ("sign-in 401" when
// Microsoft wouldn't let the app in), or "not configured". A network failure throws.
export async function sendEmail(msg, env = process.env, fetchImpl = fetch) {
  const ms = microsoftSetting(env);
  if (ms.on) {
    const t = await graphToken(ms, fetchImpl);
    if (!t.token) return refused(t.status, t.code);
    const address = (a) => ({ emailAddress: { address: a } });
    const res = await fetchImpl(`${GRAPH}/v1.0/users/${encodeURIComponent(ms.mailbox)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          subject: msg.subject,
          body: { contentType: "Text", content: msg.text },
          toRecipients: msg.to.map(address),
          ...(msg.replyTo ? { replyTo: [address(msg.replyTo)] } : {})
        },
        saveToSentItems: true
      })
    });
    if (res.ok) return { ok: true };
    if (res.status === 401) forgetToken();
    const body = await res.json().catch(() => ({}));
    return refused(res.status, body?.error?.code);
  }
  if (!trim(env.RESEND_API_KEY)) return { ok: false, status: "not configured" };
  const res = await fetchImpl(RESEND, {
    method: "POST",
    headers: { Authorization: `Bearer ${trim(env.RESEND_API_KEY)}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: msg.from,
      to: msg.to,
      ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
      subject: msg.subject,
      text: msg.text
    })
  });
  return res.ok ? { ok: true } : { ok: false, status: res.status };
}
