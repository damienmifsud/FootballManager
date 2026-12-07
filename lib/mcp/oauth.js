// The site as an OAuth 2.1 authorization server for AI assistants (MCP's
// authorization spec): what it publishes about itself, the apps that may ask
// for a sign-in, and the checks every step makes. The routes are thin:
// app/.well-known/*, app/oauth/{authorize,register,token,revoke}.
//
// An app is known one of two ways:
//  - by a Client ID Metadata Document: its client_id is an https URL of a
//    small JSON file the app publishes (ChatGPT, Grok, Claude Code and
//    Cursor, whose Grok Bot most likely uses it, do this);
//    read with the same care as a club's site (lib/clubSite.js): public
//    addresses only, no redirects, 5 seconds, 10 KB, then kept for 5 minutes;
//  - by registering itself (RFC 7591, POST /oauth/register), which gives it
//    an fmgr_c_… id (Claude, Perplexity, MCP Inspector…).
// Either way PKCE (S256) is required on every sign-in, and the address the
// code goes back to must be one the app listed, exactly. A third kind, a club
// app a super admin sets up for Microsoft Copilot or Copilot Studio
// (lib/mcp/clubApps.js), never runs out and may be let off PKCE.
import crypto from "node:crypto";
import https from "node:https";
import { isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { isPublicAddress } from "@/lib/clubSite";
import { hostFrom, SITE_DOMAIN } from "@/lib/siteIdentity";
import { CLUBS } from "@/lib/clubs";
import { isDevSite } from "@/lib/siteEnv";
import { mcpGet, mcpPut, countHit } from "@/lib/store";
import { sha256, newToken } from "@/lib/mcp/grants";
import { KNOWN_CLIENT_DOCUMENTS } from "@/lib/mcp/knownClients";

export const MCP_PATH = "/api/mcp";
export const SCOPES_SUPPORTED = ["read", "write", "admin"];
const CLIENT_SECONDS = 180 * 24 * 3600;   // an app that has been used
const NEW_CLIENT_SECONDS = 24 * 3600;     // one that registered and never signed anyone in
const CIMD_SECONDS = 300;
const CIMD_FAIL_SECONDS = 60;
const CIMD_MAX_BYTES = 10 * 1024;
const CIMD_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 5;
// A metadata document is its maker's own, at an address it publishes, so it
// may list more: Cursor's (most likely Grok Bot's sign-in) already lists 5,
// and one more would have turned it away.
const MAX_DOC_REDIRECTS = 10;
const MAX_REDIRECT_LENGTH = 512;
const MAX_CLIENT_NAME = 100;

// Is the MCP server on? Only on a site with account sign-in (AUTH_SECRET):
// a shared team code says nothing about who is asking, and the assistant acts
// for one person. Then MCP_ENABLED says (true/false); unset, it is on for a
// development site only, so the real site sends nothing to an AI assistant
// until the club decides it should. Off, every MCP and OAuth address and
// /connect answer 404, and no token works.
export function mcpEnabled(env = process.env) {
  if (!env.AUTH_SECRET) return false;
  const v = String(env.MCP_ENABLED ?? "").trim();
  if (v) return /^(1|true|on|yes)$/i.test(v);
  return isDevSite(env);
}

const first = (v) => String(v || "").split(",")[0].trim();
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const isLoopback = (host) => LOOPBACK.has(String(host || "").toLowerCase());

// The addresses this site answers at: FootballMGR's own, each club's, AUTH_URL's,
// Render's or Azure App Service's own name for it, and any in MCP_HOSTS (comma-separated,
// for a club on a domain of its own). A request naming any other address in
// its Host or X-Forwarded-Host is answered as AUTH_URL's, so no one can make
// the site describe itself, or build a link, at an address of their choosing.
function knownHosts(env) {
  const set = new Set([SITE_DOMAIN, "www." + SITE_DOMAIN, ...CLUBS.filter((c) => c.site).map((c) => `${c.site}.${SITE_DOMAIN}`)]);
  for (const v of [env.AUTH_URL, env.NEXTAUTH_URL]) { try { set.add(new URL(String(v)).host.toLowerCase()); } catch {} }
  for (const v of [env.RENDER_EXTERNAL_HOSTNAME, env.WEBSITE_HOSTNAME]) if (v) set.add(String(v).trim().toLowerCase());
  for (const h of String(env.MCP_HOSTS || "").split(",")) if (h.trim()) set.add(h.trim().toLowerCase());
  return set;
}
const loopbackHost = (host) => isLoopback(String(host).replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "[$1]"));
export const isKnownHost = (host, env = process.env) => loopbackHost(host) || knownHosts(env).has(String(host || "").toLowerCase());

const authUrlOrigin = (env) => {
  try {
    const u = new URL(String(env.AUTH_URL || env.NEXTAUTH_URL || "").trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch { return null; }
};

// The address a request was made to ("https://olympicfc.footballmgr.au"),
// from the proxy's headers (Render sets them), if it is one of this site's.
export function publicOrigin(req, env = process.env) {
  const url = new URL(req.url);
  const host = (hostFrom(req.headers) || url.host).toLowerCase();
  const fallback = authUrlOrigin(env);
  if (!/^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/.test(host)) return fallback || url.origin;
  if (loopbackHost(host)) {
    const proto = first(req.headers.get("x-forwarded-proto")).toLowerCase() || url.protocol.replace(":", "");
    return `${proto === "https" ? "https" : "http"}://${host}`;
  }
  // AUTH_URL's own address keeps AUTH_URL's scheme: trying the site from a
  // phone on the home network (AUTH_URL=http://192.168.1.20:3000) would
  // otherwise be named https, and the consent page, sending everyone to
  // AUTH_URL's address, would send them to itself for ever.
  if (fallback && host === new URL(fallback).host) return fallback;
  if (isKnownHost(host, env)) return `https://${host}`;
  // With no AUTH_URL there is no fixed address to fall back to, so the one
  // asked is named. A token is still only accepted for a known address
  // (resourceAllowed).
  return fallback || `https://${host}`;
}

// Who signs people in: AUTH_URL's address when account sign-in is on (the
// session cookie lives there), else the address asked.
export function issuerFor(req, env = process.env) {
  return (env.AUTH_SECRET && authUrlOrigin(env)) || publicOrigin(req, env);
}

// RFC 9728: what the MCP endpoint at this address is and who signs in for it.
export function protectedResourceMetadata(req) {
  const origin = publicOrigin(req);
  return {
    resource: origin + MCP_PATH,
    authorization_servers: [issuerFor(req)],
    scopes_supported: SCOPES_SUPPORTED,
    bearer_methods_supported: ["header"],
    resource_name: "Football MGR",
    resource_documentation: origin + "/connect"
  };
}

// RFC 8414: how to sign in.
export function authorizationServerMetadata(req) {
  const issuer = issuerFor(req);
  const methods = ["none", "client_secret_post", "client_secret_basic"];
  return {
    issuer,
    authorization_endpoint: issuer + "/oauth/authorize",
    token_endpoint: issuer + "/oauth/token",
    registration_endpoint: issuer + "/oauth/register",
    revocation_endpoint: issuer + "/oauth/revoke",
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: methods,
    revocation_endpoint_auth_methods_supported: methods,
    scopes_supported: SCOPES_SUPPORTED,
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: issuer + "/connect"
  };
}

// The WWW-Authenticate challenge a request without a good token gets.
export function bearerChallenge(req, { error } = {}) {
  const parts = [`resource_metadata="${publicOrigin(req)}/.well-known/oauth-protected-resource${MCP_PATH}"`, `scope="read write"`];
  if (error) parts.unshift(`error="${error}"`);
  return "Bearer " + parts.join(", ");
}

// The MCP address a sign-in is for (RFC 8707 `resource`), normalised, or null
// if it isn't this site's: /api/mcp at one of this site's addresses (above).
// Missing means this address's.
export function ourResource(resource, req) {
  const origin = publicOrigin(req);
  if (resource === undefined || resource === null || resource === "") return origin + MCP_PATH;
  let u;
  try { u = new URL(String(resource)); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  // Some apps send the bare address, or add a final slash: the same thing.
  const path = u.pathname.replace(/\/+$/, "");
  if (path !== MCP_PATH && path !== "") return null;
  const host = u.host.toLowerCase();
  if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(u.hostname))) return null;
  const ok = host === new URL(origin).host || host === new URL(issuerFor(req)).host || isKnownHost(host);
  return ok ? `${u.protocol}//${host}${MCP_PATH}` : null;
}

// May a token made for `resource` be used at this MCP address? Yes for any
// of this site's own addresses: they are one server.
export function resourceAllowed(resource) {
  if (!resource) return true; // a personal token names none
  try {
    const u = new URL(resource);
    return u.pathname === MCP_PATH && isKnownHost(u.host);
  } catch { return false; }
}

// PKCE (RFC 7636), S256 only.
export const validChallenge = (c) => typeof c === "string" && /^[A-Za-z0-9_-]{43}$/.test(c);
export function pkceMatches(verifier, challenge) {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !validChallenge(challenge)) return false;
  const made = Buffer.from(crypto.createHash("sha256").update(verifier).digest("base64url"));
  const want = Buffer.from(challenge);
  return made.length === want.length && crypto.timingSafeEqual(made, want);
}

// Where an app may have its sign-in sent back: https; http only to this
// computer (a desktop app's local listener); or an app's own scheme
// (cursor://…, RFC 8252), never one a browser runs or reads files with.
const BAD_SCHEMES = new Set(["javascript", "data", "file", "vbscript", "blob", "about", "ws", "wss", "ftp", "mailto", "tel", "sms", "intent", "view-source", "chrome", "jar", "filesystem"]);
export function redirectUriProblem(uri) {
  if (typeof uri !== "string" || !uri || uri.length > MAX_REDIRECT_LENGTH) return "redirect_uri is missing or too long";
  let u;
  try { u = new URL(uri); } catch { return "redirect_uri is not a URL"; }
  if (u.hash || uri.includes("#")) return "redirect_uri may not have a fragment";
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  if (scheme === "https") return u.username || u.password ? "redirect_uri may not carry a user name" : null;
  if (scheme === "http") return isLoopback(u.hostname) ? null : "an http redirect_uri must be localhost";
  if (BAD_SCHEMES.has(scheme)) return `redirect_uri may not use ${scheme}:`;
  return null;
}

// Does `given` match one the app listed? Exactly; or, for a loopback http
// address, exactly apart from the port (RFC 8252 §7.3: the port is picked when
// the app starts).
export function redirectMatches(registered, given) {
  if (typeof given !== "string" || !Array.isArray(registered)) return false;
  if (registered.includes(given)) return true;
  let g;
  try { g = new URL(given); } catch { return false; }
  if (g.protocol !== "http:" || !isLoopback(g.hostname)) return false;
  return registered.some((r) => {
    let u;
    try { u = new URL(r); } catch { return false; }
    return u.protocol === "http:" && u.hostname === g.hostname && u.pathname === g.pathname && u.search === g.search;
  });
}

export const cleanText = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Client ID Metadata Documents -------------------------------------------------

// A client_id that is a metadata document's address: https, a path, no
// fragment, user name, dot segments or port games.
export function isCimdClientId(id) {
  if (typeof id !== "string" || id.length > 500 || !id.startsWith("https://")) return false;
  let u;
  try { u = new URL(id); } catch { return false; }
  if (u.href !== id && u.href !== id + "/") return false;
  return u.protocol === "https:" && !u.username && !u.password && !u.hash && u.pathname.length > 1 && !/\/\.\.?(\/|$)/.test(u.pathname);
}

// A DNS lookup for the connection itself that refuses any address that
// isn't on the public internet, so the address checked is the one connected
// to (no swapping the name's address between a check and the connection).
function publicOnlyLookup(lookup) {
  return (hostname, options, cb) => {
    lookup(hostname, { all: true, verbatim: true }).then((addrs) => {
      const list = (Array.isArray(addrs) ? addrs : [addrs]).filter((a) => a && a.address);
      if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
        cb(Object.assign(new Error("not a public address"), { code: "ENOTPUBLIC" }));
      } else if (options && options.all) cb(null, list);
      else cb(null, list[0].address, list[0].family);
    }, (e) => cb(e));
  };
}

// GET an https address, reading at most `max` bytes: { status, type, text,
// over }. No redirects are followed.
function httpsText(url, { lookup = dnsLookup, timeoutMs = CIMD_TIMEOUT_MS, max = CIMD_MAX_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { lookup: publicOnlyLookup(lookup), agent: false, headers: { accept: "application/json", "user-agent": "FootballMGR-OAuth/1.0" } }, (res) => {
      const chunks = []; let size = 0; let over = false;
      res.on("data", (c) => {
        if (over) return;
        size += c.length;
        if (size > max) { over = true; res.destroy(); resolve({ status: res.statusCode, type: res.headers["content-type"] || "", text: "", over: true }); return; }
        chunks.push(c);
      });
      res.on("end", () => { if (!over) resolve({ status: res.statusCode, type: res.headers["content-type"] || "", text: Buffer.concat(chunks).toString("utf8"), over: false }); });
      res.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
    req.on("close", () => clearTimeout(timer));
  });
}

const CANT_READ = "The app's details couldn't be read. Try again, or remove the connector and add it again.";

// Read an app's metadata document: { clientId, clientName, redirectUris,
// cimd: true } or { error } in words for the consent page (never the detail
// of what went wrong: that would tell a prober about the network).
// `get(url)` is the reader (httpsText); tests give their own.
// Could a metadata document be read from this address at all? A public name
// on the usual port; never an IP address or a home or office network's name.
function readableAddress(url) {
  if (!isCimdClientId(url)) return false;
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  return !((u.port && u.port !== "443") || !host.includes(".") || isIP(host.replace(/^\[|\]$/g, "")) || /(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(host));
}

export async function readClientMetadata(url, { get = httpsText } = {}) {
  if (!readableAddress(url)) return { error: "The app's id isn't a valid address." };
  let res;
  try { res = await get(url); } catch { return { error: CANT_READ }; }
  if (!res || res.over || res.status !== 200 || !/^application\/([a-z.+-]*\+)?json\b/i.test(String(res.type).trim())) return { error: CANT_READ };
  let doc;
  try { doc = JSON.parse(res.text); } catch { return { error: CANT_READ }; }
  if (!doc || typeof doc !== "object" || doc.client_id !== url) return { error: "The app's details don't match its id." };
  return clientFromDocument(url, doc);
}

// What a metadata document says, as this server uses it. An app may offer
// several ways to prove itself at the token endpoint (ChatGPT: none and
// private_key_jwt); this server offers only "none" (a public app, with PKCE),
// so an app must list that among its methods. Fields it doesn't know, and
// grant types beyond the two it uses, are passed over.
export function clientFromDocument(url, doc) {
  const host = new URL(url).hostname.toLowerCase();
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > MAX_DOC_REDIRECTS || uris.some((r) => redirectUriProblem(r))) {
    return { error: "The app's details list no usable return address." };
  }
  const methods = Array.isArray(doc.token_endpoint_auth_methods_supported) ? doc.token_endpoint_auth_methods_supported
    : [doc.token_endpoint_auth_method ?? "none"];
  if (!methods.includes("none")) return { error: "This app signs in a way Football MGR doesn't offer yet." };
  if (doc.grant_types !== undefined && !(Array.isArray(doc.grant_types) && doc.grant_types.includes("authorization_code"))) {
    return { error: "This app signs in a way Football MGR doesn't offer yet." };
  }
  return { clientId: url, clientName: cleanText(doc.client_name, MAX_CLIENT_NAME) || host, redirectUris: uris, authMethod: "none", cimd: true };
}

// Registered apps ---------------------------------------------------------------

const ERR = (description) => ({ error: "invalid_client_metadata", error_description: description });

// RFC 7591 registration. Returns { status, body }. Every app gets a
// client_secret, even one that says it is public: some (Perplexity) fail
// without one. The secret is stored only as its SHA-256.
export async function registerClient(meta) {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return { status: 400, body: ERR("The body must be a JSON object.") };
  const uris = meta.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > MAX_REDIRECTS) return { status: 400, body: { error: "invalid_redirect_uri", error_description: `redirect_uris must list 1 to ${MAX_REDIRECTS} addresses.` } };
  for (const r of uris) {
    const problem = redirectUriProblem(r);
    if (problem) return { status: 400, body: { error: "invalid_redirect_uri", error_description: problem } };
  }
  // Unsaid, RFC 7591 makes it client_secret_basic; some public apps leave it
  // out, so then the secret is checked if sent but not required.
  const method = meta.token_endpoint_auth_method ?? "client_secret_basic";
  const secretOptional = method === "none" || meta.token_endpoint_auth_method === undefined;
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) return { status: 400, body: ERR("token_endpoint_auth_method must be none, client_secret_post or client_secret_basic.") };
  const grantTypes = meta.grant_types ?? ["authorization_code", "refresh_token"];
  if (!Array.isArray(grantTypes) || !grantTypes.length || grantTypes.some((g) => !["authorization_code", "refresh_token"].includes(g))) return { status: 400, body: ERR("grant_types may be authorization_code and refresh_token.") };
  const responseTypes = meta.response_types ?? ["code"];
  if (!Array.isArray(responseTypes) || responseTypes.some((t) => t !== "code")) return { status: 400, body: ERR("response_types may only be code.") };
  const clientName = cleanText(meta.client_name, MAX_CLIENT_NAME);
  const clientId = "fmgr_c_" + crypto.randomBytes(16).toString("base64url");
  const secret = newToken("fmgr_cs_");
  const issuedAt = Math.floor(Date.now() / 1000);
  await mcpPut("client", clientId, { clientName, redirectUris: uris, authMethod: method, secretOptional, secretHash: sha256(secret), createdAt: new Date().toISOString() }, NEW_CLIENT_SECONDS);
  const body = {
    client_id: clientId,
    client_secret: secret,
    client_id_issued_at: issuedAt,
    client_secret_expires_at: 0,
    redirect_uris: uris,
    token_endpoint_auth_method: method,
    grant_types: grantTypes,
    response_types: responseTypes
  };
  if (clientName) body.client_name = clientName;
  if (typeof meta.scope === "string") body.scope = meta.scope;
  return { status: 201, body };
}

// The app a client_id names: { clientId, clientName, redirectUris,
// authMethod, secretHash?, cimd?, trusted? } or { error }. A metadata
// document is read only from the consent page (`fetch`), and a failure is
// remembered for a minute; the token endpoint never reads one
// (`fetch: false`): a code or refresh token is already bound to the app that
// asked for it.
//
// How many documents are read is limited, so the site can't be used to make
// requests to the world: 30 per sender (senderOf, below) in ten
// minutes, and 300 for the whole site. A sender over its own limit is turned
// away before it counts towards the site's, so it takes many senders, not
// one, to use that up; and the well-known assistants (ChatGPT, Grok, Claude
// Code, Cursor for Grok Bot: lib/mcp/knownClients.js) aren't counted at all (each is read at most
// once in five minutes, as it is kept that long), so nobody can stop
// families connecting them by asking for made-up apps.
const CIMD_PER_SENDER = 30;
const CIMD_SITE = 300;
const BUSY = "Too many sign-ins are being started right now. Try again in a few minutes.";
export async function findClient(clientId, { fetch = true, sender = "unknown", get } = {}) {
  if (typeof clientId !== "string" || !clientId) return { error: "The sign-in request names no app." };
  if (clientId.startsWith("fmgr_c_")) {
    const rec = await mcpGet("client", clientId);
    if (!rec) return { error: "That app isn't registered here, or its registration has run out. Remove the connector and add it again." };
    // A club app (lib/mcp/clubApps.js): its return addresses were set by the
    // club's super admin, so a sign-in that goes wrong may go back to it.
    return rec.club ? { clientId, ...rec, trusted: true } : { clientId, ...rec };
  }
  if (!isCimdClientId(clientId)) return { error: "That app isn't registered here." };
  const known = !!KNOWN_CLIENT_DOCUMENTS[clientId];
  const key = sha256(clientId);
  const cached = await mcpGet("cimd", key);
  if (cached) return known ? { ...cached, trusted: true } : cached;
  if (!fetch) return { clientId, clientName: new URL(clientId).hostname, redirectUris: [], authMethod: "none", cimd: true };
  const failed = await mcpGet("cimdfail", key);
  if (failed) return { error: failed.error };
  if (!readableAddress(clientId)) return { error: "The app's id isn't a valid address." };
  if (!known) {
    if ((await countHit(`mcp:cimd:from:${sender}`, 600).catch(() => 0)) > CIMD_PER_SENDER) return { error: BUSY };
    if ((await countHit("mcp:cimd:all", 600).catch(() => 0)) > CIMD_SITE) return { error: BUSY };
  }
  let read = await readClientMetadata(clientId, get ? { get } : {});
  if (read.error && known) {
    console.warn("[oauth] using the pinned copy of", clientId, "-", read.error);
    read = clientFromDocument(clientId, KNOWN_CLIENT_DOCUMENTS[clientId]);
  }
  if (read.error) await mcpPut("cimdfail", key, { error: read.error }, CIMD_FAIL_SECONDS);
  else await mcpPut("cimd", key, read, CIMD_SECONDS);
  // `trusted`: one of the well-known assistants, whose return addresses are
  // its maker's own, so a sign-in that goes wrong may be sent back to it
  // (lib/mcp/authorize.js checkAuthorizeRequest).
  return known && !read.error ? { ...read, trusted: true } : read;
}

// An app in use keeps its registration for another 180 days. A club app
// never runs out, so is left as it is.
export async function keepClient(client) {
  if (!client || client.cimd || client.club || !client.clientId?.startsWith("fmgr_c_")) return;
  const { clientId, exp, ...rec } = client;
  await mcpPut("client", clientId, rec, CLIENT_SECONDS).catch(() => {});
}

// Does the secret an app sent match? An app that registered as confidential
// must send it; a public one (or one that didn't say) is let through without
// one on PKCE alone, which every sign-in needs; a secret sent must be right.
export function clientSecretOk(client, secret) {
  if (secret === undefined || secret === null || secret === "") return !!client && (client.authMethod === "none" || !!client.secretOptional);
  if (!client?.secretHash) return false;
  const a = Buffer.from(sha256(secret));
  const b = Buffer.from(client.secretHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// The client's id and secret from a token or revoke request: HTTP Basic
// (RFC 6749 §2.3.1, each part form-encoded) or the form's own fields.
export function clientCredentials(req, form) {
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Basic\s+([A-Za-z0-9+/=]+)\s*$/i);
  if (m) {
    const raw = Buffer.from(m[1], "base64").toString("utf8");
    const at = raw.indexOf(":");
    if (at > 0) {
      const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
      return { clientId: dec(raw.slice(0, at)), secret: dec(raw.slice(at + 1)), basic: true };
    }
  }
  return { clientId: form.get("client_id") || "", secret: form.get("client_secret") || "", basic: false };
}

// Headers every OAuth answer carries: no caching, and open to browser-based
// MCP clients (the MCP Inspector) on any origin. No cookies are read by
// these endpoints, so that is safe.
export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name, last-event-id, x-api-key, x-auth-token",
  "access-control-expose-headers": "www-authenticate, mcp-session-id, mcp-protocol-version",
  "access-control-max-age": "86400"
};
export const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };

// The address a sign-in's answer goes back to, with its parameters added.
export function backTo(redirectUri, params) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, v);
  return u.toString();
}

// A hash of where a request came from, for rate limits (never stored whole):
// the last address in X-Forwarded-For, the one the site's own proxy added
// (the first is whatever the sender claimed). An IPv6 address counts as its
// /64 network: one internet connection (one home, one rented server) is
// given a whole /64, so one sender could otherwise count as billions.
export function senderOf(req) {
  const hops = String(req.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return sha256(addressGroup(hops[hops.length - 1] || req.headers.get("x-real-ip") || "unknown")).slice(0, 24);
}
export function addressGroup(ip) {
  // Azure App Service writes the address with its port ("203.0.113.7:51234",
  // "[2001:db8::1]:51234"), and the port changes with every connection.
  const raw = String(ip).trim().replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, "$1").replace(/^\[([^\]]*)\](?::\d+)?$/, "$1");
  const a = raw.replace(/%.*$/, "").toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  if (mapped) return mapped[1];
  if (isIP(a) !== 6) return a;
  const [head, tail = ""] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = a.includes("::") && tail ? tail.split(":") : [];
  const groups = a.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":") + "::/64";
}
