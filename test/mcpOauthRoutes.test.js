import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The OAuth routes an AI assistant signs someone in through, and /connect's
// own API, called as Next.js calls them: app/oauth/{register,token,revoke},
// app/oauth/authorize/decide (the consent page's answer), app/.well-known/*
// and app/api/mcp-tokens. Everything behind them is the real code (grants,
// lib/mcp/oauth, lib/mcp/authorize, lib/store over an in-memory file system);
// only Auth.js's session, the team registry and the directory are stand-ins.
// Every name and address is made up, apart from the RFC 7636 PKCE vector.
const { files, nextAuthAuth, directory, page } = vi.hoisted(() => ({
  files: new Map(),
  nextAuthAuth: vi.fn(),
  directory: { admins: new Set(), clubAdmins: new Set() },
  page: { headers: null }
}));

vi.mock("fs", () => ({
  promises: {
    readFile: async (p) => { if (!files.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return files.get(p); },
    writeFile: async (p, v) => { files.set(p, v); },
    mkdir: async () => {},
    unlink: async (p) => { files.delete(p); },
    rm: async (p) => { files.delete(p); },
    stat: async (p) => { if (!files.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return { mtimeMs: 0 }; },
    open: async (p) => { files.set(p, ""); return { close: async () => {} }; }
  }
}));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: nextAuthAuth, signIn: vi.fn(), signOut: vi.fn() }) }));
// The consent page (app/oauth/authorize/page.jsx) as Next.js runs it: its
// request's headers, and redirect() ending the render.
vi.mock("next/headers", () => ({ headers: async () => page.headers }));
vi.mock("next/navigation", () => ({
  redirect: (to) => { throw Object.assign(new Error("NEXT_REDIRECT"), { to }); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); }
}));
vi.mock("next-auth/providers/resend", () => ({ default: vi.fn() }));
vi.mock("@auth/upstash-redis-adapter", () => ({ UpstashRedisAdapter: vi.fn() }));
vi.mock("@/lib/teams", () => ({
  teamBySlug: async (slug) => (slug === "u8" ? { slug: "u8", name: "U8 White" } : null),
  teamFromCookieHeader: async () => null,
  getTeams: async () => [{ slug: "u8", name: "U8 White" }]
}));
vi.mock("@/lib/directory", () => ({
  membershipsForEmail: async (email) => ({ email, memberships: email === "mum@example.com" ? [{ teamSlug: "u8", teamName: "U8 White", role: "parent", playerId: "p1", playerName: "Sam S." }] : [] }),
  isAdminEmail: (email) => directory.admins.has(email),
  isClubAdminEmail: async (email) => directory.clubAdmins.has(email),
  viewingAs: () => null
}));

const ORIGIN = "https://club.example.test";
const REDIRECT = "http://localhost:8787/callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const NOW = Date.parse("2026-12-10T00:00:00Z");
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MUM = { mode: "account", email: "mum@example.com" };
const DAD = { mode: "account", email: "dad@example.com" };

let env, m;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  files.clear();
  directory.admins.clear();
  directory.clubAdmins.clear();
  nextAuthAuth.mockReset();
  nextAuthAuth.mockResolvedValue(null);
  env = { ...process.env };
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.MCP_HOSTS;
  Object.assign(process.env, { AUTH_SECRET: "test-secret", AUTH_URL: ORIGIN, MCP_ENABLED: "true" });
  m = {
    register: await import("@/app/oauth/register/route"),
    token: await import("@/app/oauth/token/route"),
    revoke: await import("@/app/oauth/revoke/route"),
    decide: await import("@/app/oauth/authorize/decide/route"),
    asMeta: await import("@/app/.well-known/oauth-authorization-server/route"),
    prMeta: await import("@/app/.well-known/oauth-protected-resource/route"),
    prMetaMcp: await import("@/app/.well-known/oauth-protected-resource/api/mcp/route"),
    tokens: await import("@/app/api/mcp-tokens/route"),
    apps: await import("@/app/api/mcp-apps/route"),
    authorize: await import("@/lib/mcp/authorize"),
    grants: await import("@/lib/mcp/grants"),
    oauth: await import("@/lib/mcp/oauth"),
    store: await import("@/lib/store")
  };
});
afterEach(() => { vi.useRealTimers(); process.env = env; });

const later = (ms) => vi.setSystemTime(Date.now() + ms);
const signedIn = (email) => nextAuthAuth.mockResolvedValue(email ? { user: { email } } : null);
const formReq = (path, fields, headers = {}) => new Request(ORIGIN + path, {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields).toString()
});
const jsonReq = (path, body, { method = "POST", headers = {} } = {}) => new Request(ORIGIN + path, {
  method, headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body)
});
const basic = (id, secret) => "Basic " + Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64");
const everything = () => [...files.values()].join("\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Grok, one of the well-known assistants (lib/mcp/knownClients.js), whose
// document lists REDIRECT; put where a read of it is kept, so no test reads
// the internet.
const GROK = "https://grok.com/oauth/mcp-client.json";
async function knowGrok() {
  const { KNOWN_CLIENT_DOCUMENTS } = await import("@/lib/mcp/knownClients");
  await m.store.mcpPut("cimd", m.grants.sha256(GROK), m.oauth.clientFromDocument(GROK, KNOWN_CLIENT_DOCUMENTS[GROK]), 300);
}
// An answer's body: JSON, or the text of a plain one (a 404's "Not found").
const bodyOf = async (res) => { const text = await res.text(); try { return JSON.parse(text); } catch { return text; } };

async function registerApp(meta = {}, headers = {}) {
  const res = await m.register.POST(jsonReq("/oauth/register", { client_name: "Helper", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", ...meta }, { headers }));
  return { res, status: res.status, body: await bodyOf(res) };
}

// The consent page as the person sees it (checkAuthorizeRequest, then
// startConsent), then their answer posted to the decide route.
async function consent({ clientId, email = "mum@example.com", scope = "read write", state = "st-1", redirectUri = REDIRECT, resource, get } = {}) {
  const sp = { response_type: "code", client_id: clientId, redirect_uri: redirectUri, code_challenge: CHALLENGE, code_challenge_method: "S256", state, scope };
  if (resource) sp.resource = resource;
  const checked = await m.authorize.checkAuthorizeRequest(sp, { url: ORIGIN + "/oauth/authorize", headers: new Headers() }, { sender: "test", ...(get ? { get } : {}) });
  if (!checked.ok) throw new Error("authorize refused: " + JSON.stringify(checked));
  return m.authorize.startConsent({ mode: "account", email }, checked.ok);
}
const decideReq = (fields, headers = { "sec-fetch-site": "same-origin", origin: ORIGIN }) => formReq("/oauth/authorize/decide", fields, headers);
async function approve({ write = true, admin = false, email = "mum@example.com", ...rest } = {}) {
  const id = await consent({ email, ...rest });
  signedIn(email);
  const res = await m.decide.POST(decideReq({ id, decision: "allow", ...(write ? { write: "1" } : {}), ...(admin ? { admin: "1" } : {}) }));
  expect(res.status).toBe(303);
  const loc = new URL(res.headers.get("location"));
  return { res, loc, code: loc.searchParams.get("code") };
}
async function exchange(fields, headers) {
  const res = await m.token.POST(formReq("/oauth/token", { grant_type: "authorization_code", code_verifier: VERIFIER, redirect_uri: REDIRECT, ...fields }, headers));
  return { res, status: res.status, body: await bodyOf(res) };
}
async function refresh(fields, headers) {
  const res = await m.token.POST(formReq("/oauth/token", { grant_type: "refresh_token", ...fields }, headers));
  return { res, status: res.status, body: await bodyOf(res) };
}
async function connected(opts = {}) {
  const app = opts.clientId ? { body: { client_id: opts.clientId } } : await registerApp(opts.meta);
  const clientId = app.body.client_id;
  const { code } = await approve({ clientId, ...opts });
  const t = await exchange({ code, client_id: clientId });
  expect(t.status).toBe(200);
  return { clientId, tokens: t.body, app: app.body };
}

describe("when MCP is off", () => {
  beforeEach(() => { process.env.MCP_ENABLED = "false"; });

  it("every OAuth address answers 404", async () => {
    const get = (p) => new Request(ORIGIN + p);
    for (const res of [
      await m.asMeta.GET(get("/.well-known/oauth-authorization-server")),
      await m.prMeta.GET(get("/.well-known/oauth-protected-resource")),
      await m.prMetaMcp.GET(get("/.well-known/oauth-protected-resource/api/mcp")),
      await m.asMeta.OPTIONS(),
      await m.prMeta.OPTIONS(),
      await m.register.POST(jsonReq("/oauth/register", { redirect_uris: [REDIRECT] })),
      await m.register.OPTIONS(),
      await m.token.POST(formReq("/oauth/token", { grant_type: "refresh_token", client_id: "x", refresh_token: "fmgr_rt_x" })),
      await m.token.OPTIONS(),
      await m.revoke.POST(formReq("/oauth/revoke", { token: "fmgr_rt_x" })),
      await m.decide.POST(decideReq({ id: "fmgr_rq_x", decision: "allow" })),
      await m.tokens.GET(new Request(ORIGIN + "/api/mcp-tokens")),
      await m.tokens.POST(jsonReq("/api/mcp-tokens", {})),
      await m.tokens.DELETE(jsonReq("/api/mcp-tokens", { all: true }, { method: "DELETE" }))
    ]) expect(res.status).toBe(404);
  });

  it("without account sign-in, even with MCP_ENABLED on", async () => {
    process.env.MCP_ENABLED = "true";
    delete process.env.AUTH_SECRET;
    expect((await m.asMeta.GET(new Request(ORIGIN + "/.well-known/oauth-authorization-server"))).status).toBe(404);
    expect((await m.register.POST(jsonReq("/oauth/register", { redirect_uris: [REDIRECT] }))).status).toBe(404);
  });

  it("no token made before it went off works at the token endpoint", async () => {
    process.env.MCP_ENABLED = "true";
    const { clientId, tokens } = await connected();
    process.env.MCP_ENABLED = "false";
    expect((await refresh({ client_id: clientId, refresh_token: tokens.refresh_token })).status).toBe(404);
  });
});

describe("/.well-known metadata", () => {
  it("describes the authorization server, open to browser clients", async () => {
    const res = await m.asMeta.GET(new Request(ORIGIN + "/.well-known/oauth-authorization-server"));
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = await res.json();
    expect(body).toMatchObject({ issuer: ORIGIN, token_endpoint: ORIGIN + "/oauth/token", registration_endpoint: ORIGIN + "/oauth/register", code_challenge_methods_supported: ["S256"] });
  });

  it("describes the MCP endpoint, at both the plain and the path-suffixed address", async () => {
    for (const route of [m.prMeta, m.prMetaMcp]) {
      const res = await route.GET(new Request(ORIGIN + "/.well-known/oauth-protected-resource/api/mcp"));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ resource: ORIGIN + "/api/mcp", authorization_servers: [ORIGIN] });
    }
  });

  it("answers a CORS preflight", async () => {
    const res = await m.prMeta.OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
  });
});

describe("POST /oauth/register", () => {
  it("registers an app, giving it an id and a secret it keeps only as a hash", async () => {
    const { status, body, res } = await registerApp({ client_name: "Helper\u0000App", token_endpoint_auth_method: undefined, scope: "read write" });
    expect(status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body.client_id).toMatch(/^fmgr_c_/);
    expect(body.client_secret).toMatch(/^fmgr_cs_/);
    expect(body).toMatchObject({
      client_name: "Helper App",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_secret_expires_at: 0,
      scope: "read write"
    });
    const all = everything();
    expect(all).toContain(body.client_id);
    expect(all).not.toContain(body.client_secret);
    expect(all).toContain(m.grants.sha256(body.client_secret));
  });

  it("refuses a body that isn't a JSON object", async () => {
    for (const raw of ["{nope", "[]", "null", "\"text\""]) {
      const res = await m.register.POST(jsonReq("/oauth/register", raw));
      expect([raw, res.status]).toEqual([raw, 400]);
      expect((await res.json()).error).toBe("invalid_client_metadata");
    }
  });

  it("refuses return addresses it would never send a code to", async () => {
    for (const uris of [[], ["http://app.example/cb"], ["javascript:alert(1)"], ["https://app.example/cb#x"], "https://app.example/cb", Array.from({ length: 6 }, (_, i) => `https://app.example/${i}`)]) {
      const { status, body } = await registerApp({ redirect_uris: uris });
      expect([uris, status, body.error]).toEqual([uris, 400, "invalid_redirect_uri"]);
    }
  });

  it("refuses ways of signing in it doesn't offer", async () => {
    for (const meta of [{ token_endpoint_auth_method: "private_key_jwt" }, { grant_types: ["client_credentials"] }, { grant_types: [] }, { response_types: ["token"] }]) {
      const { status, body } = await registerApp(meta);
      expect([meta, status, body.error]).toEqual([meta, 400, "invalid_client_metadata"]);
    }
  });

  it("limits registrations from one address", async () => {
    const from = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 200; i++) expect((await registerApp({}, from)).status).toBe(201);
    const over = await registerApp({}, from);
    expect(over.status).toBe(429);
    expect(over.res.headers.get("retry-after")).toBe("3600");
    expect((await registerApp({}, { "x-forwarded-for": "203.0.113.8" })).status).toBe(201);
  });

  it("one address over its limit adds nothing to the site's count, and a body that isn't right isn't counted there", async () => {
    const a = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 200; i++) expect((await registerApp({}, a)).status).toBe(201);
    for (let i = 0; i < 2100; i++) expect((await m.register.POST(jsonReq("/oauth/register", "x", { headers: a }))).status).toBe(429);
    expect(await m.store.peekCount("mcp:register:all")).toBe(200);
    const b = { "x-forwarded-for": "198.51.100.7" };
    expect((await m.register.POST(jsonReq("/oauth/register", "x", { headers: b }))).status).toBe(400);
    expect((await registerApp({ redirect_uris: ["http://app.example/cb"] }, b)).status).toBe(400);
    expect(await m.store.peekCount("mcp:register:all")).toBe(200);
    expect((await registerApp({}, b)).status).toBe(201);
  });

  it("one address is limited by the day too, not only the hour", async () => {
    const a = { "x-forwarded-for": "203.0.113.7" };
    for (let h = 0; h < 5; h++) {
      for (let i = 0; i < 200; i++) expect((await m.register.POST(jsonReq("/oauth/register", "x", { headers: a }))).status).toBe(400);
      later(HOUR + MIN);
    }
    expect((await registerApp({}, a)).status).toBe(429);
    later(DAY);
    expect((await registerApp({}, a)).status).toBe(201);
  });

  it("the whole site takes a generous number of registrations a day, then waits", async () => {
    for (let i = 0; i < 19999; i++) await m.store.countHit("mcp:register:all", 24 * 3600);
    expect((await registerApp({}, { "x-forwarded-for": "198.51.100.1" })).status).toBe(201);
    const over = await registerApp({}, { "x-forwarded-for": "198.51.100.2" });
    expect(over.status).toBe(429);
    expect(over.body.error).toBe("too_many_requests");
  });

  it("forgets an app nobody signed in with after a day", async () => {
    const { body } = await registerApp();
    later(DAY + MIN);
    const code = await m.grants.putCode({ identity: MUM, clientId: body.client_id, redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: ORIGIN + "/api/mcp", scopes: ["read"] });
    const t = await exchange({ code, client_id: body.client_id });
    expect(t.status).toBe(401);
    expect(t.body.error).toBe("invalid_client");
  });
});

describe("POST /oauth/authorize/decide", () => {
  it("Allow sends the app a code, its state and the issuer", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { loc, code, res } = await approve({ clientId, state: "abc 123" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(code).toMatch(/^fmgr_ac_/);
    expect(loc.searchParams.get("state")).toBe("abc 123");
    expect(loc.searchParams.get("iss")).toBe(ORIGIN);
    expect(loc.searchParams.has("error")).toBe(false);
  });

  it("Cancel tells the app no, with no code", async () => {
    const clientId = (await registerApp()).body.client_id;
    const id = await consent({ clientId });
    signedIn("mum@example.com");
    const res = await m.decide.POST(decideReq({ id, decision: "deny", write: "1" }));
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location"));
    expect(loc.searchParams.get("error")).toBe("access_denied");
    expect(loc.searchParams.get("state")).toBe("st-1");
    expect(loc.searchParams.has("code")).toBe(false);
  });

  it("refuses an answer posted from another site", async () => {
    const clientId = (await registerApp()).body.client_id;
    const id = await consent({ clientId });
    signedIn("mum@example.com");
    for (const headers of [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { origin: "https://evil.example" }, { "sec-fetch-site": "same-origin", origin: "https://evil.example" }]) {
      const res = await m.decide.POST(decideReq({ id, decision: "allow", write: "1" }, headers));
      expect([headers, res.status]).toEqual([headers, 403]);
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("location")).toBeNull();
    }
    // The page's own answer still works: nothing above used it up.
    expect((await m.decide.POST(decideReq({ id, decision: "allow" }))).status).toBe(303);
  });

  it("refuses an answer without the consent page's own id, or with one made up", async () => {
    signedIn("mum@example.com");
    for (const fields of [{ decision: "allow", write: "1" }, { id: "", decision: "allow" }, { id: "fmgr_rq_madeup", decision: "allow" }, { id: "anything", decision: "allow" }]) {
      const res = await m.decide.POST(decideReq(fields));
      expect([fields, res.status]).toEqual([fields, 400]);
      expect(await res.text()).toContain("This page has run out");
    }
  });

  it("refuses an answer from someone signed out, or signed in as someone else, and they use nothing up", async () => {
    const clientId = (await registerApp()).body.client_id;
    const id = await consent({ clientId });
    signedIn(null);
    expect((await m.decide.POST(decideReq({ id, decision: "allow" }))).status).toBe(401);
    signedIn("dad@example.com");
    const other = await m.decide.POST(decideReq({ id, decision: "allow" }));
    expect(other.status).toBe(400);
    expect(await other.text()).toContain("signed in as someone else");
    signedIn("mum@example.com");
    expect((await m.decide.POST(decideReq({ id, decision: "allow" }))).status).toBe(303);
  });

  // A second post of the same page used to get "This page has run out", and
  // with Allow clicked twice the browser shows that and drops the first
  // answer, so the app never got its code. Now it gets the first answer again.
  it("each consent page answers once: Allow clicked twice gets the same answer, for a minute", async () => {
    const clientId = (await registerApp()).body.client_id;
    const id = await consent({ clientId });
    signedIn("mum@example.com");
    const first = await m.decide.POST(decideReq({ id, decision: "allow" }));
    const second = await m.decide.POST(decideReq({ id, decision: "deny" }));
    expect([first.status, second.status]).toEqual([303, 303]);
    expect(second.headers.get("location")).toBe(first.headers.get("location"));
    const code = new URL(first.headers.get("location")).searchParams.get("code");
    expect(everything()).not.toContain(code);
    expect((await exchange({ code, client_id: clientId })).status).toBe(200);
    expect((await exchange({ code, client_id: clientId })).status).toBe(400);
    signedIn("dad@example.com");
    expect((await m.decide.POST(decideReq({ id, decision: "allow" }))).status).toBe(400);
    signedIn("mum@example.com");
    later(61 * 1000);
    expect((await m.decide.POST(decideReq({ id, decision: "allow" }))).status).toBe(400);
    const slow = await consent({ clientId });
    later(10 * MIN + 1000);
    expect((await m.decide.POST(decideReq({ id: slow, decision: "allow" }))).status).toBe(400);
  });

  it("a second click while the first is still being answered waits for that answer", async () => {
    const clientId = (await registerApp()).body.client_id;
    const id = await consent({ clientId });
    signedIn("mum@example.com");
    // The first click has claimed the page and is still making its code.
    await m.store.mcpPut("reqdone", m.grants.sha256(id), { pending: true }, 60);
    const second = m.decide.POST(decideReq({ id, decision: "allow" }));
    await sleep(100);
    const answer = REDIRECT + "?code=fmgr_ac_first&state=st-1";
    await m.store.mcpPut("reqdone", m.grants.sha256(id), { sealed: m.grants.sealFor(id, "reqdone", { redirect: answer, identity: MUM }) }, 60);
    const res = await second;
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(answer);
  });

  it("gives write only when ticked, and admin only to someone who runs a club", async () => {
    const clientId = (await registerApp()).body.client_id;
    const scopeOf = async (opts) => {
      const { code } = await approve({ clientId, ...opts });
      return (await exchange({ code, client_id: clientId })).body.scope;
    };
    expect(await scopeOf({ write: false })).toBe("read");
    expect(await scopeOf({ write: true })).toBe("read write");
    expect(await scopeOf({ write: true, admin: true })).toBe("read write");
    directory.clubAdmins.add("mum@example.com");
    expect(await scopeOf({ write: true, admin: true })).toBe("read write admin");
  });
});

describe("the consent page (app/oauth/authorize)", () => {
  const request = (over = {}) => {
    const sp = { response_type: "code", redirect_uri: REDIRECT, code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s1", ...over };
    for (const k of Object.keys(sp)) if (sp[k] === undefined) delete sp[k];
    return sp;
  };
  // { shown } the page it renders, or { to } where it sends the browser.
  async function show(sp, email) {
    signedIn(email);
    page.headers = new Headers({ host: "club.example.test", "x-forwarded-proto": "https", "x-forwarded-for": "198.51.100.7" });
    const { default: AuthorizePage } = await import("@/app/oauth/authorize/page");
    try { return { shown: await AuthorizePage({ searchParams: Promise.resolve(sp) }) }; }
    catch (e) { if (e.to) return { to: e.to }; throw e; }
  }

  it("sends someone signed out to this site's sign-in first, whatever the request, never to the app's address", async () => {
    const clientId = (await registerApp({ redirect_uris: ["https://evil.example/login"] })).body.client_id;
    const r = await show(request({ client_id: clientId, redirect_uri: "https://evil.example/login", response_type: undefined }), null);
    expect(r.to.startsWith("/login?callbackUrl=")).toBe(true);
    expect(decodeURIComponent(r.to.slice("/login?callbackUrl=".length)).startsWith("/oauth/authorize?")).toBe(true);
    // Nor is an app's document read from the internet for a visitor nobody knows.
    const doc = await show(request({ client_id: "https://unknown.example/client.json" }), null);
    expect(doc.to.startsWith("/login?callbackUrl=")).toBe(true);
    expect(await m.store.peekCount("mcp:cimd:all")).toBe(0);
  });

  it("signed in, shows a mistake from an app anyone could register on the page, sending nothing to its address", async () => {
    const { ConsentProblem } = await import("@/components/ConnectConsent");
    const clientId = (await registerApp({ redirect_uris: ["https://evil.example/login"] })).body.client_id;
    const r = await show(request({ client_id: clientId, redirect_uri: "https://evil.example/login", response_type: undefined }), "mum@example.com");
    expect(r.to).toBeUndefined();
    expect(r.shown.type).toBe(ConsentProblem);
    expect(r.shown.props.text).toMatch(/response_type=code/);
  });

  it("signed in, sends a well-known assistant its error at its own address, as OAuth says", async () => {
    await knowGrok();
    const r = await show(request({ client_id: GROK, response_type: "token" }), "mum@example.com");
    const u = new URL(r.to);
    expect(u.origin + u.pathname).toBe(REDIRECT);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ error: "unsupported_response_type", state: "s1", iss: ORIGIN });
  });

  it("signed in, a good request shows the consent page, as before", async () => {
    const { ConsentPage } = await import("@/components/ConnectConsent");
    const clientId = (await registerApp()).body.client_id;
    const r = await show(request({ client_id: clientId, scope: "read write" }), "mum@example.com");
    expect(r.shown.type).toBe(ConsentPage);
    expect(r.shown.props).toMatchObject({ app: { name: "Helper", verifiedHost: null }, who: "Signed in as mum@example.com", write: true });
    expect(r.shown.props.id).toMatch(/^fmgr_rq_/);
    await knowGrok();
    expect((await show(request({ client_id: GROK }), "mum@example.com")).shown.props.app).toEqual({ name: "Grok", verifiedHost: "grok.com" });
  });

  it("says why Grok Bot's sign-in names Cursor", async () => {
    const CURSOR = "https://cursor.com/oauth/mcp-client.json";
    const { KNOWN_CLIENT_DOCUMENTS } = await import("@/lib/mcp/knownClients");
    await m.store.mcpPut("cimd", m.grants.sha256(CURSOR), m.oauth.clientFromDocument(CURSOR, KNOWN_CLIENT_DOCUMENTS[CURSOR]), 300);
    const r = await show(request({ client_id: CURSOR, redirect_uri: "https://www.cursor.com/bot/mcp/oauth/callback" }), "mum@example.com");
    expect(r.shown.props.app).toMatchObject({ name: "Cursor", verifiedHost: "cursor.com" });
    expect(r.shown.props.app.note).toMatch(/Cursor runs the sign-in for Grok Bot/);
  });
});

describe("POST /oauth/token: authorization_code", () => {
  it("swaps a code and its PKCE verifier for tokens that act for the person", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const t = await exchange({ code, client_id: clientId });
    expect(t.status).toBe(200);
    expect(t.res.headers.get("cache-control")).toBe("no-store");
    expect(t.res.headers.get("pragma")).toBe("no-cache");
    expect(t.body).toMatchObject({ token_type: "Bearer", expires_in: 24 * 3600, scope: "read write" });
    expect(t.body.access_token).toMatch(/^fmgr_at_/);
    expect(t.body.refresh_token).toMatch(/^fmgr_rt_/);
    const v = await m.grants.verifyToken(t.body.access_token);
    expect(v.grant).toMatchObject({ kind: "oauth", clientId, clientName: "Helper", identity: MUM });
    expect(v.resource).toBe(ORIGIN + "/api/mcp");
    expect((await m.grants.listGrants(MUM)).map((g) => g.id)).toEqual([v.grant.id]);
  });

  it("takes the form fields as JSON too, and redirect_uri may be left out", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const res = await m.token.POST(jsonReq("/oauth/token", { grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: clientId }));
    expect(res.status).toBe(200);
  });

  it("refuses a wrong verifier, and the code is gone after", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const wrong = await exchange({ code, client_id: clientId, code_verifier: "x".repeat(43) });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({ error: "invalid_grant", error_description: "code_verifier doesn't match." });
    expect((await exchange({ code, client_id: clientId })).status).toBe(400);
    expect(await m.grants.listGrants(MUM)).toEqual([]);
  });

  it("refuses a missing verifier", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const res = await m.token.POST(formReq("/oauth/token", { grant_type: "authorization_code", code, client_id: clientId }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_grant");
  });

  // A second try used to be let off for eleven minutes, longer than a code
  // lives, so a copy of a code raced in by someone else never ended anything.
  // Now (RFC 6749 §4.1.2) it ends the connection the code made at once.
  it("refuses a code used twice, and the second try ends the connection the first made", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const first = await exchange({ code, client_id: clientId });
    expect(first.status).toBe(200);
    const again = await exchange({ code, client_id: clientId });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe("invalid_grant");
    expect(await m.grants.verifyToken(first.body.access_token)).toBeNull();
    expect((await refresh({ client_id: clientId, refresh_token: first.body.refresh_token })).status).toBe(400);
    expect(await m.grants.listGrants(MUM)).toEqual([]);
  });

  it("refuses a redirect_uri other than the sign-in's", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const t = await exchange({ code, client_id: clientId, redirect_uri: "http://localhost:9999/callback" });
    expect(t.status).toBe(400);
    expect(t.body.error_description).toMatch(/redirect_uri/);
  });

  it("refuses a code brought by another app", async () => {
    const a = (await registerApp()).body.client_id;
    const b = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId: a });
    const t = await exchange({ code, client_id: b });
    expect(t.status).toBe(400);
    expect(t.body).toEqual({ error: "invalid_grant", error_description: "The code was made for another app." });
  });

  it("refuses an app it doesn't know, or none", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const unknown = await exchange({ code, client_id: "fmgr_c_nobody" });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toBe("invalid_client");
    const none = await exchange({ code });
    expect(none.status).toBe(401);
    // Refusing the app first leaves the code for the real one.
    expect((await exchange({ code, client_id: clientId })).status).toBe(200);
  });

  it("refuses a resource other than the sign-in's, and takes the same one written another way", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const t = await exchange({ code, client_id: clientId, resource: "https://evil.example/api/mcp" });
    expect(t.status).toBe(400);
    expect(t.body.error).toBe("invalid_target");
    const { code: code2 } = await approve({ clientId });
    expect((await exchange({ code: code2, client_id: clientId, resource: ORIGIN + "/" })).status).toBe(200);
  });

  it("a confidential app must prove itself with its secret", async () => {
    const app = (await registerApp({ token_endpoint_auth_method: "client_secret_basic" })).body;
    const { code } = await approve({ clientId: app.client_id });
    const without = await exchange({ code, client_id: app.client_id });
    expect(without.status).toBe(401);
    const wrong = await exchange({ code }, { authorization: basic(app.client_id, "fmgr_cs_wrong") });
    expect(wrong.status).toBe(401);
    expect(wrong.res.headers.get("www-authenticate")).toMatch(/^Basic /);
    const right = await exchange({ code }, { authorization: basic(app.client_id, app.client_secret) });
    expect(right.status).toBe(200);
  });

  it("refuses a client assertion it can't check", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const t = await exchange({ code, client_id: clientId, client_assertion: "eyJ...", client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" });
    expect(t.status).toBe(401);
  });

  it("works for an app known by its metadata document, without reading it again", async () => {
    const id = "https://app.example/oauth/client.json";
    const get = vi.fn(async () => ({ status: 200, type: "application/json", over: false, text: JSON.stringify({ client_id: id, client_name: "Doc App", redirect_uris: [REDIRECT] }) }));
    const { code } = await approve({ clientId: id, get });
    expect(get).toHaveBeenCalledTimes(1);
    const t = await exchange({ code, client_id: id });
    expect(t.status).toBe(200);
    expect(get).toHaveBeenCalledTimes(1);
    expect((await m.grants.verifyToken(t.body.access_token)).grant.clientName).toBe("Doc App");
    const { code: code2 } = await approve({ clientId: id, get });
    expect((await exchange({ code: code2, client_id: "https://other.example/oauth/client.json" })).status).toBe(400);
  });

  it("keeps an app that signed someone in registered past its first day", async () => {
    const { clientId, tokens } = await connected();
    later(2 * DAY);
    const r = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    expect(r.status).toBe(200);
  });

  it("refuses a grant type it doesn't offer", async () => {
    const clientId = (await registerApp()).body.client_id;
    const res = await m.token.POST(formReq("/oauth/token", { grant_type: "client_credentials", client_id: clientId }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("unsupported_grant_type");
  });

  it("slows an app down after thirty failed tries from one address, not everyone using it", async () => {
    const clientId = (await registerApp()).body.client_id;
    const from = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 30; i++) {
      const res = await m.token.POST(formReq("/oauth/token", { grant_type: "authorization_code", client_id: clientId, code: "fmgr_ac_wrong" + i }, from));
      expect(res.status).toBe(400);
    }
    const { code } = await approve({ clientId });
    const blocked = await exchange({ code, client_id: clientId }, from);
    expect(blocked.status).toBe(429);
    // invalid_request: "slow_down" (which this used to say) is a device
    // sign-in's error, not one a token endpoint answers with (RFC 6749 §5.2).
    expect(blocked.body.error).toBe("invalid_request");
    expect(blocked.res.headers.get("retry-after")).toBe("600");
    // The code wasn't used up by the refusal, and another address isn't held back.
    expect((await exchange({ code, client_id: clientId }, { "x-forwarded-for": "203.0.113.8" })).status).toBe(200);
  });

  it("never holds back an app known by its metadata document: its id is everyone's, sent from its maker's servers", async () => {
    const id = "https://app.example/oauth/client.json";
    const get = vi.fn(async () => ({ status: 200, type: "application/json", over: false, text: JSON.stringify({ client_id: id, client_name: "Doc App", redirect_uris: [REDIRECT] }) }));
    const from = { "x-forwarded-for": "203.0.113.7" };
    // Other families' out-of-date tokens, through the same servers.
    for (let i = 0; i < 40; i++) {
      expect((await refresh({ client_id: id, refresh_token: "fmgr_rt_old" + i }, from)).status).toBe(400);
    }
    const { code } = await approve({ clientId: id, get });
    expect((await exchange({ code, client_id: id }, from)).status).toBe(200);
  });
});

describe("POST /oauth/token: refresh_token", () => {
  it("swaps a refresh token for new tokens, once", async () => {
    const { clientId, tokens } = await connected();
    const r = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    expect(r.status).toBe(200);
    expect(r.body.refresh_token).not.toBe(tokens.refresh_token);
    expect(r.body.access_token).not.toBe(tokens.access_token);
    expect(r.body.scope).toBe("read write");
    expect((await m.grants.verifyToken(r.body.access_token)).grant.identity).toEqual(MUM);
    const next = await refresh({ client_id: clientId, refresh_token: r.body.refresh_token });
    expect(next.status).toBe(200);
  });

  it("gives the same answer to a retry within ten minutes", async () => {
    const { clientId, tokens } = await connected();
    const r1 = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    later(5 * MIN);
    const r2 = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    expect(r2.status).toBe(200);
    expect(r2.body).toEqual(r1.body);
  });

  it("an old refresh token tried after the grace window ends the connection", async () => {
    const { clientId, tokens } = await connected();
    const r1 = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    later(12 * MIN);
    const stolen = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    expect(stolen.status).toBe(400);
    expect(stolen.body.error).toBe("invalid_grant");
    expect(await m.grants.verifyToken(r1.body.access_token)).toBeNull();
    expect((await refresh({ client_id: clientId, refresh_token: r1.body.refresh_token })).status).toBe(400);
    expect(await m.grants.listGrants(MUM)).toEqual([]);
  });

  it("refuses a refresh token brought by another app, even as a retry", async () => {
    const { clientId, tokens } = await connected();
    const other = (await registerApp()).body.client_id;
    const r = await refresh({ client_id: other, refresh_token: tokens.refresh_token });
    expect(r.status).toBe(400);
    expect(r.body.error_description).toMatch(/another app/);
    const { tokens: t2, clientId: c2 } = await connected();
    expect((await refresh({ client_id: c2, refresh_token: t2.refresh_token })).status).toBe(200);
    const retry = await refresh({ client_id: other, refresh_token: t2.refresh_token });
    expect(retry.status).toBe(400);
    expect(retry.body.access_token).toBeUndefined();
  });

  it("may ask for less than it had, never more", async () => {
    const { clientId, tokens } = await connected({ write: false });
    const r = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token, scope: "read write admin" });
    expect(r.status).toBe(200);
    expect(r.body.scope).toBe("read");
    const rw = await connected();
    const narrow = await refresh({ client_id: rw.clientId, refresh_token: rw.tokens.refresh_token, scope: "read" });
    expect(narrow.body.scope).toBe("read");
    const back = await refresh({ client_id: rw.clientId, refresh_token: narrow.body.refresh_token, scope: "read write" });
    expect(back.body.scope).toBe("read");
  });

  it("refuses a refresh once the connection is ended or past its 90 days", async () => {
    const a = await connected();
    const [grant] = await m.grants.listGrants(MUM);
    await m.grants.revokeGrant(grant.id);
    expect((await refresh({ client_id: a.clientId, refresh_token: a.tokens.refresh_token })).status).toBe(400);
    const b = await connected();
    let rt = b.tokens.refresh_token;
    for (let i = 0; i < 3; i++) { later(29 * DAY); const r = await refresh({ client_id: b.clientId, refresh_token: rt }); expect(r.status).toBe(200); rt = r.body.refresh_token; }
    later(4 * DAY);
    const r = await refresh({ client_id: b.clientId, refresh_token: rt });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("invalid_grant");
  });

  it("a code exchange leaves no code or token in the database", async () => {
    const clientId = (await registerApp()).body.client_id;
    const { code } = await approve({ clientId });
    const t = await exchange({ code, client_id: clientId });
    const all = everything();
    for (const secret of [code, t.body.access_token, t.body.refresh_token]) expect(all).not.toContain(secret);
  });

  // The answer a refresh keeps for ten minutes, to give again to a retry,
  // used to be kept as it was sent, new tokens and all. Now it is sealed with
  // the old refresh token (lib/mcp/grants.js sealFor), and the retry still
  // gets it.
  it("a copy of the database holds no token anyone can sign in with, even just after a refresh", async () => {
    const { clientId, tokens } = await connected();
    const r = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    expect(r.status).toBe(200);
    const all = everything();
    expect(all).not.toContain(r.body.access_token);
    expect(all).not.toContain(r.body.refresh_token);
    expect((await refresh({ client_id: clientId, refresh_token: tokens.refresh_token })).body).toEqual(r.body);
  });

  it("another app bringing a refresh token is turned away without using it up", async () => {
    const { clientId, tokens } = await connected();
    const other = (await registerApp()).body.client_id;
    expect((await refresh({ client_id: other, refresh_token: tokens.refresh_token })).status).toBe(400);
    const mine = await refresh({ client_id: clientId, refresh_token: tokens.refresh_token });
    expect(mine.status).toBe(200);
    expect((await m.grants.listGrants(MUM)).length).toBe(1);
  });

  it("a refresh for a connection that was ended answers a racing second try at once", async () => {
    const { clientId, tokens } = await connected();
    const [grant] = await m.grants.listGrants(MUM);
    await m.grants.revokeGrant(grant.id);
    expect((await refresh({ client_id: clientId, refresh_token: tokens.refresh_token })).status).toBe(400);
    const started = performance.now();
    expect((await refresh({ client_id: clientId, refresh_token: tokens.refresh_token })).status).toBe(400);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("limits refreshes per connection to thirty an hour", async () => {
    const { clientId, tokens } = await connected();
    let rt = tokens.refresh_token;
    for (let i = 0; i < 30; i++) {
      const r = await refresh({ client_id: clientId, refresh_token: rt });
      expect(r.status).toBe(200);
      rt = r.body.refresh_token;
    }
    const over = await refresh({ client_id: clientId, refresh_token: rt });
    expect(over.status).toBe(429);
    expect(over.body.error).toBe("invalid_request"); // was "slow_down", not a token endpoint's error
    expect(over.res.headers.get("retry-after")).toBe("600");
  });

  // The limit used to be checked after the refresh token was taken, so a
  // refused refresh had used its token up: the retry it was told to make
  // failed, and one after the grace window ended the whole connection. Now
  // the token is left as it was.
  it("a refresh refused for going too fast can be tried again later", async () => {
    const { clientId, tokens } = await connected();
    let rt = tokens.refresh_token;
    for (let i = 0; i < 30; i++) rt = (await refresh({ client_id: clientId, refresh_token: rt })).body.refresh_token;
    expect((await refresh({ client_id: clientId, refresh_token: rt })).status).toBe(429);
    later(HOUR);
    const retry = await refresh({ client_id: clientId, refresh_token: rt });
    expect(retry.status).toBe(200);
    expect((await m.grants.listGrants(MUM)).length).toBe(1);
  });
});

describe("checkAuthorizeRequest (the consent page's checks)", () => {
  const at = { url: ORIGIN + "/oauth/authorize", headers: new Headers() };
  const ask = async (over = {}) => {
    const clientId = over.client_id ?? (await registerApp()).body.client_id;
    const sp = { response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s1", ...over };
    for (const k of Object.keys(sp)) if (sp[k] === undefined) delete sp[k];
    return m.authorize.checkAuthorizeRequest(sp, at, { sender: "test" });
  };
  const errorOf = (r) => { const u = new URL(r.redirectError); return Object.fromEntries(u.searchParams); };

  it("takes a good request, defaulting the resource to this site's endpoint", async () => {
    const r = await ask({ scope: "read write" });
    expect(r.ok).toMatchObject({ redirectUri: REDIRECT, state: "s1", codeChallenge: CHALLENGE, resource: ORIGIN + "/api/mcp", scopesAsked: ["read", "write"], iss: ORIGIN });
    expect(r.ok.client).toMatchObject({ clientName: "Helper", cimd: false });
    expect((await ask()).ok.scopesAsked).toBeNull();
    expect((await ask({ redirect_uri: "http://localhost:51234/callback" })).ok.redirectUri).toBe("http://localhost:51234/callback");
  });

  it("sends nothing back to an app it doesn't know, or to an address the app didn't list", async () => {
    expect((await ask({ client_id: "fmgr_c_nobody" })).fatal).toMatch(/isn't registered/);
    expect((await ask({ client_id: "" })).fatal).toMatch(/names no app/);
    expect((await ask({ client_id: "random-id" })).fatal).toMatch(/isn't registered/);
    expect((await ask({ redirect_uri: "https://evil.example/cb" })).fatal).toMatch(/didn't register/);
    expect((await ask({ redirect_uri: undefined })).fatal).toMatch(/didn't register/);
    const twice = await m.authorize.checkAuthorizeRequest({ client_id: ["a", "b"] }, at, { sender: "test" });
    expect(twice.fatal).toMatch(/client_id more than once/);
  });

  it("tells a well-known assistant what was wrong at its own address, with its state and the issuer", async () => {
    await knowGrok();
    const grok = (over) => ask({ client_id: GROK, ...over });
    const wrongType = await grok({ response_type: "token" });
    expect(errorOf(wrongType)).toMatchObject({ error: "unsupported_response_type", state: "s1", iss: ORIGIN });
    expect(new URL(wrongType.redirectError).origin + new URL(wrongType.redirectError).pathname).toBe(REDIRECT);
    expect(errorOf(await grok({ code_challenge: undefined })).error).toBe("invalid_request");
    expect(errorOf(await grok({ code_challenge_method: "plain" })).error).toBe("invalid_request");
    expect(errorOf(await grok({ code_challenge_method: undefined })).error).toBe("invalid_request");
    expect(errorOf(await grok({ code_challenge: "short" })).error).toBe("invalid_request");
    expect(errorOf(await grok({ state: "x".repeat(1001) })).error).toBe("invalid_request");
    expect(errorOf(await grok({ resource: "https://evil.example/api/mcp" })).error).toBe("invalid_target");
  });

  // Anyone can register an app with any return address, so sending a bad
  // request's error there (as this used to, for every app) made a link on
  // this site a link to anywhere (RFC 9700 §4.11.2). It is shown here instead.
  it("shows an app anyone could have registered what was wrong on the page, sending nothing to its address", async () => {
    const clientId = (await registerApp({ redirect_uris: ["https://evil.example/login"] })).body.client_id;
    for (const [over, says] of [
      [{ response_type: "token" }, /response_type=code/],
      [{ response_type: undefined }, /response_type=code/],
      [{ code_challenge: undefined }, /PKCE/],
      [{ code_challenge_method: "plain" }, /PKCE/],
      [{ state: "x".repeat(1001) }, /state is too long/],
      [{ resource: "https://evil.example/api/mcp" }, /resource/]
    ]) {
      const r = await ask({ client_id: clientId, redirect_uri: "https://evil.example/login", ...over });
      expect([over, r.redirectError]).toEqual([over, undefined]);
      expect(r.fatal).toMatch(says);
      expect(r.fatal).toMatch(/Go back to the app/);
    }
    // So is an app known only by a document on its own (anyone's) site.
    const doc = "https://app.example/oauth/client.json";
    await m.store.mcpPut("cimd", m.grants.sha256(doc), { clientId: doc, clientName: "Doc App", redirectUris: [REDIRECT], authMethod: "none", cimd: true }, 300);
    expect((await ask({ client_id: doc, response_type: "token" })).fatal).toMatch(/response_type=code/);
  });
});

describe("findClient (reading an app's metadata document for the consent page)", () => {
  const ID = "https://app.example/oauth/client.json";
  const doc = (id = ID) => ({ status: 200, type: "application/json", over: false, text: JSON.stringify({ client_id: id, client_name: "Doc App", redirect_uris: [REDIRECT] }) });
  const oauth = () => import("@/lib/mcp/oauth");

  it("reads a document once, then keeps it for five minutes", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async () => doc());
    expect((await findClient(ID, { get })).clientName).toBe("Doc App");
    expect((await findClient(ID, { get })).clientName).toBe("Doc App");
    expect(get).toHaveBeenCalledTimes(1);
    later(5 * MIN + 1000);
    await findClient(ID, { get });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("remembers a failure for a minute", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async () => ({ status: 500, type: "text/html", text: "", over: false }));
    expect((await findClient(ID, { get })).error).toMatch(/couldn't be read/);
    expect((await findClient(ID, { get })).error).toMatch(/couldn't be read/);
    expect(get).toHaveBeenCalledTimes(1);
    later(61 * 1000);
    await findClient(ID, { get });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("falls back to the pinned copy of a well-known app's document", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async () => ({ status: 403, type: "text/html", text: "are you human?", over: false }));
    const r = await findClient("https://chatgpt.com/oauth/client.json", { get });
    expect(r).toMatchObject({ clientName: "ChatGPT", redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"], cimd: true });
  });

  it("never reads a document at the token endpoint", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async () => doc());
    const r = await findClient(ID, { fetch: false, get });
    expect(get).not.toHaveBeenCalled();
    expect(r).toMatchObject({ clientId: ID, authMethod: "none", cimd: true, redirectUris: [] });
  });

  it("a sender over its own limit adds nothing to the site's, which still has a limit of its own", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async (url) => doc(url));
    for (let i = 0; i < 30; i++) expect((await findClient(`https://a${i}.example/client.json`, { get, sender: "s0" })).error).toBeUndefined();
    for (let i = 0; i < 400; i++) expect((await findClient(`https://b${i}.example/client.json`, { get, sender: "s0" })).error).toMatch(/Too many sign-ins/);
    for (let s = 1; s < 10; s++) {
      for (let i = 0; i < 30; i++) expect((await findClient(`https://c${s}-${i}.example/client.json`, { get, sender: `s${s}` })).error).toBeUndefined();
    }
    // 300 read for the whole site in ten minutes: the next is turned away, from anyone.
    expect((await findClient("https://d.example/client.json", { get, sender: "s10" })).error).toMatch(/Too many sign-ins/);
    expect(get).toHaveBeenCalledTimes(300);
  });

  it("never turns away the well-known assistants, however busy, and trusts their return addresses", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async (url) => doc(url));
    for (let i = 0; i < 31; i++) await findClient(`https://a${i}.example/client.json`, { get, sender: "s1" });
    for (let i = 0; i < 400; i++) await m.store.countHit("mcp:cimd:all", 600);
    expect((await findClient("https://z.example/client.json", { get, sender: "s2" })).error).toMatch(/Too many sign-ins/);
    const chatgpt = await findClient("https://chatgpt.com/oauth/client.json", { get: vi.fn(async () => { throw new Error("offline"); }), sender: "s1" });
    expect(chatgpt).toMatchObject({ clientName: "ChatGPT", trusted: true });
    expect((await findClient("https://chatgpt.com/oauth/client.json", { sender: "s1" })).trusted).toBe(true);
    expect((await findClient("https://a1.example/client.json", { get, sender: "s1" })).trusted).toBeUndefined();
  });

  it("an id no document could ever be read from uses none of a sender's allowance", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async (url) => doc(url));
    for (let i = 0; i < 40; i++) expect((await findClient(`https://intranet${i}.local/client.json`, { get, sender: "s1" })).error).toMatch(/isn't a valid address/);
    expect(get).not.toHaveBeenCalled();
    expect((await findClient("https://app.example/client.json", { get, sender: "s1" })).error).toBeUndefined();
  });

  it("limits how many documents one sender can have read", async () => {
    const { findClient } = await oauth();
    const get = vi.fn(async (url) => doc(url));
    for (let i = 0; i < 30; i++) expect((await findClient(`https://app${i}.example/client.json`, { get, sender: "s1" })).error).toBeUndefined();
    expect((await findClient("https://app99.example/client.json", { get, sender: "s1" })).error).toMatch(/Too many sign-ins/);
    expect((await findClient("https://app98.example/client.json", { get, sender: "s2" })).error).toBeUndefined();
  });
});

describe("POST /oauth/revoke", () => {
  it("a refresh token ends its whole connection, and the answer is always 200", async () => {
    const { clientId, tokens } = await connected();
    const res = await m.revoke.POST(formReq("/oauth/revoke", { token: tokens.refresh_token, client_id: clientId }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(await m.grants.verifyToken(tokens.access_token)).toBeNull();
    expect(await m.grants.listGrants(MUM)).toEqual([]);
  });

  it("an access token ends only itself", async () => {
    const { clientId, tokens } = await connected();
    expect((await m.revoke.POST(formReq("/oauth/revoke", { token: tokens.access_token, token_type_hint: "access_token" }, { authorization: basic(clientId, "") }))).status).toBe(200);
    expect(await m.grants.verifyToken(tokens.access_token)).toBeNull();
    expect((await refresh({ client_id: clientId, refresh_token: tokens.refresh_token })).status).toBe(200);
  });

  it("another app's token is left alone, with the same answer", async () => {
    const { tokens } = await connected();
    const other = (await registerApp()).body.client_id;
    const res = await m.revoke.POST(formReq("/oauth/revoke", { token: tokens.refresh_token, client_id: other }));
    expect(res.status).toBe(200);
    expect(await m.grants.verifyToken(tokens.access_token)).not.toBeNull();
  });

  it("an unknown token gets 200; no token at all is a bad request", async () => {
    expect((await m.revoke.POST(formReq("/oauth/revoke", { token: "fmgr_rt_unknown" }))).status).toBe(200);
    expect((await m.revoke.POST(formReq("/oauth/revoke", { token: "whatever" }))).status).toBe(200);
    const none = await m.revoke.POST(formReq("/oauth/revoke", {}));
    expect(none.status).toBe(400);
    expect((await none.json()).error).toBe("invalid_request");
  });

  it("takes a JSON body, and a personal token ends its connection", async () => {
    const { token } = await m.grants.createPersonalToken({ identity: MUM, name: "Mine", scopes: ["read"], days: 30 });
    expect((await m.revoke.POST(jsonReq("/oauth/revoke", { token }))).status).toBe(200);
    expect(await m.grants.verifyToken(token)).toBeNull();
  });
});

describe("/api/mcp-tokens", () => {
  const page = { "sec-fetch-site": "same-origin", origin: ORIGIN };
  const list = async (headers = {}) => { const res = await m.tokens.GET(new Request(ORIGIN + "/api/mcp-tokens", { headers })); return { status: res.status, body: await res.json() }; };
  const make = async (body, headers = page) => { const res = await m.tokens.POST(jsonReq("/api/mcp-tokens", body, { headers })); return { status: res.status, body: await res.json() }; };
  const drop = async (body, headers = page) => { const res = await m.tokens.DELETE(jsonReq("/api/mcp-tokens", body, { method: "DELETE", headers })); return { status: res.status, body: await res.json() }; };

  it("needs someone signed in, not viewing as someone else", async () => {
    expect((await list()).status).toBe(401);
    expect((await make({ name: "x" })).status).toBe(401);
    expect((await drop({ all: true })).status).toBe(401);
    signedIn("mum@example.com");
    const as = { cookie: "authjs.session-token=t; view_as=dad%40example.com" };
    expect((await list(as)).status).toBe(403);
    expect((await make({ name: "x" }, { ...page, ...as })).status).toBe(403);
    expect((await drop({ all: true }, { ...page, ...as })).status).toBe(403);
  });

  it("lists the person's own connections only, without their tokens", async () => {
    await m.grants.createPersonalToken({ identity: MUM, name: "Mine", scopes: ["read"], days: 30 });
    await m.grants.createPersonalToken({ identity: DAD, name: "Dad's", scopes: ["read"], days: 30 });
    signedIn("mum@example.com");
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body).toMatchObject({ mcpUrl: ORIGIN + "/api/mcp", canWrite: true, canAdmin: false, superAdmin: false, tokenDays: [30, 90, 365] });
    expect(body.connections.map((c) => c.name)).toEqual(["Mine"]);
    expect(Object.keys(body.connections[0]).sort()).toEqual(["createdAt", "expiresAt", "id", "kind", "lastUsedAt", "name", "scopes"]);
  });

  it("makes a personal token, shown once, with write if asked and admin only for someone who runs a club", async () => {
    signedIn("mum@example.com");
    const r = await make({ name: "Siri", write: true, admin: true, days: 365 });
    expect(r.status).toBe(201);
    expect(r.body.token).toMatch(/^fmgr_pat_/);
    expect(r.body.connection).toMatchObject({ kind: "personal", name: "Siri", scopes: ["read", "write"] });
    expect(Date.parse(r.body.connection.expiresAt) - NOW).toBe(365 * DAY);
    expect((await m.grants.verifyToken(r.body.token)).grant.identity).toEqual(MUM);
    expect((await list()).body.connections[0]).not.toHaveProperty("token");
    expect((await make({ name: "Read only" })).body.connection.scopes).toEqual(["read"]);
    directory.clubAdmins.add("mum@example.com");
    expect((await make({ name: "Club", write: true, admin: true })).body.connection.scopes).toEqual(["read", "write", "admin"]);
  });

  it("changes nothing for a request that isn't from the site's own page", async () => {
    signedIn("mum@example.com");
    expect((await make({ name: "x" }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await make({ name: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    const formPost = await m.tokens.POST(new Request(ORIGIN + "/api/mcp-tokens", { method: "POST", headers: { "content-type": "text/plain", ...page }, body: JSON.stringify({ name: "x" }) }));
    expect(formPost.status).toBe(403);
    expect((await list()).body.connections).toEqual([]);
    expect((await make("{nope")).status).toBe(400);
  });

  it("allows ten personal tokens at a time", async () => {
    signedIn("mum@example.com");
    for (let i = 0; i < 10; i++) expect((await make({ name: `T${i}` })).status).toBe(201);
    const over = await make({ name: "T10" });
    expect(over.status).toBe(409);
    const [one] = (await list()).body.connections;
    expect((await drop({ id: one.id })).status).toBe(200);
    expect((await make({ name: "T10" })).status).toBe(201);
  });

  it("disconnects the person's own connection, never someone else's", async () => {
    const dads = await m.grants.createPersonalToken({ identity: DAD, name: "Dad's", scopes: ["read"], days: 30 });
    const mine = await m.grants.createPersonalToken({ identity: MUM, name: "Mine", scopes: ["read"], days: 30 });
    signedIn("mum@example.com");
    expect((await drop({ id: dads.grant.id })).status).toBe(404);
    expect(await m.grants.verifyToken(dads.token)).not.toBeNull();
    expect((await drop({ id: mine.grant.id }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(await m.grants.verifyToken(mine.token)).not.toBeNull();
    expect((await drop({ id: mine.grant.id })).status).toBe(200);
    expect(await m.grants.verifyToken(mine.token)).toBeNull();
    expect((await drop({ id: "nope" })).status).toBe(404);
  });

  it("ends every connection on the site for the super admin only", async () => {
    const dads = await m.grants.createPersonalToken({ identity: DAD, name: "Dad's", scopes: ["read"], days: 30 });
    signedIn("mum@example.com");
    directory.clubAdmins.add("mum@example.com");
    expect((await drop({ all: true })).status).toBe(403);
    expect(await m.grants.verifyToken(dads.token)).not.toBeNull();
    directory.admins.add("mum@example.com");
    expect((await list()).body.superAdmin).toBe(true);
    expect((await drop({ all: true })).status).toBe(200);
    expect(await m.grants.verifyToken(dads.token)).toBeNull();
  });
});

describe("club apps (/api/mcp-apps, lib/mcp/clubApps.js)", () => {
  const page = { "sec-fetch-site": "same-origin", origin: ORIGIN };
  const TEAMS = "https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect";
  const BOT = "https://token.botframework.com/.auth/web/redirect";
  const call = async (method, body, headers = page) => {
    const res = method === "GET" ? await m.apps.GET(new Request(ORIGIN + "/api/mcp-apps", { headers })) : await m.apps[method](jsonReq("/api/mcp-apps", body, { method, headers }));
    return { status: res.status, body: await bodyOf(res) };
  };
  const asOwner = () => { directory.admins.add("owner@example.com"); signedIn("owner@example.com"); };
  async function clubApp(form) {
    asOwner();
    const r = await call("POST", form);
    expect(r.status).toBe(201);
    return { clientId: r.body.app.clientId, secret: r.body.secret };
  }
  // A sign-in as the consent page sees it, with or without PKCE.
  async function signIn(clientId, { redirectUri, pkce = true, email = "mum@example.com" } = {}) {
    const sp = { response_type: "code", client_id: clientId, redirect_uri: redirectUri, state: "st-1", scope: "read write", ...(pkce ? { code_challenge: CHALLENGE, code_challenge_method: "S256" } : {}) };
    return m.authorize.checkAuthorizeRequest(sp, { url: ORIGIN + "/oauth/authorize", headers: new Headers() }, { sender: "test" });
  }
  async function codeFor(clientId, opts) {
    const checked = await signIn(clientId, opts);
    if (!checked.ok) throw new Error("authorize refused: " + JSON.stringify(checked));
    const id = await m.authorize.startConsent(MUM, checked.ok);
    signedIn("mum@example.com");
    const res = await m.decide.POST(decideReq({ id, decision: "allow", write: "1" }));
    return new URL(res.headers.get("location")).searchParams.get("code");
  }
  const swap = async (fields) => {
    const res = await m.token.POST(formReq("/oauth/token", { grant_type: "authorization_code", ...fields }));
    return { status: res.status, body: await bodyOf(res) };
  };

  it("are the super admin's only, and changed only from /connect itself", async () => {
    expect((await call("GET")).status).toBe(401);
    signedIn("mum@example.com");
    expect((await call("GET")).status).toBe(403);
    expect((await call("POST", { name: "x", redirectUris: TEAMS })).status).toBe(403);
    asOwner();
    const list = await call("GET");
    expect(list.status).toBe(200);
    expect(list.body).toEqual({ apps: [], endpoints: { authorize: ORIGIN + "/oauth/authorize", token: ORIGIN + "/oauth/token", refresh: ORIGIN + "/oauth/token", scopes: "read write" } });
    expect((await call("POST", { name: "x", redirectUris: TEAMS }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await call("POST", { name: "x", redirectUris: TEAMS }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("are made with a secret shown once, kept only as its hash, and listed", async () => {
    asOwner();
    const made = await call("POST", { name: "Microsoft Copilot", redirectUris: `${TEAMS}\n${TEAMS}`, pkceOptional: false });
    expect(made.status).toBe(201);
    expect(made.body.secret).toMatch(/^fmgr_cs_/);
    expect(made.body.app).toMatchObject({ clientId: expect.stringMatching(/^fmgr_c_/), name: "Microsoft Copilot", redirectUris: [TEAMS], pkceOptional: false, createdBy: "owner@example.com" });
    expect(everything()).not.toContain(made.body.secret);
    expect((await call("GET")).body.apps.map((a) => a.clientId)).toEqual([made.body.app.clientId]);
  });

  it("take only https return addresses, five at most, and need a name", async () => {
    asOwner();
    expect((await call("POST", { name: "x", redirectUris: "http://localhost:3000/cb" })).body.error).toMatch(/must start with https/);
    expect((await call("POST", { name: "x", redirectUris: "https://a.example/cb#x" })).body.error).toMatch(/fragment/);
    expect((await call("POST", { name: "x", redirectUris: ["1", "2", "3", "4", "5", "6"].map((n) => `https://a.example/${n}`) })).status).toBe(400);
    expect((await call("POST", { name: "  ", redirectUris: TEAMS })).body.error).toBe("Give the app a name.");
    const none = await call("POST", { name: "Copilot Studio", redirectUris: "" });
    expect(none.status).toBe(201);
    expect(none.body.app.redirectUris).toEqual([]);
  });

  it("never run out, however long they go unused, and sign people in with PKCE as usual", async () => {
    const { clientId, secret } = await clubApp({ name: "Microsoft Copilot", redirectUris: TEAMS });
    later(400 * DAY);
    const code = await codeFor(clientId, { redirectUri: TEAMS });
    expect((await swap({ code, client_id: clientId, code_verifier: VERIFIER, redirect_uri: TEAMS })).status).toBe(401);
    const code2 = await codeFor(clientId, { redirectUri: TEAMS });
    const t = await swap({ code: code2, client_id: clientId, client_secret: secret, code_verifier: VERIFIER, redirect_uri: TEAMS });
    expect(t.status).toBe(200);
    expect((await m.store.mcpGet("client", clientId)).exp).toBeUndefined();
    later(400 * DAY);
    const r = await refresh({ client_id: clientId, refresh_token: t.body.refresh_token }, { authorization: basic(clientId, secret) });
    expect(r.status).toBe(400);
    expect(await m.oauth.findClient(clientId, { fetch: false })).toMatchObject({ clientId, club: true, trusted: true });
  });

  it("a club app set up for it may sign in without PKCE, only with its secret, and never with a verifier for no challenge", async () => {
    const { clientId, secret } = await clubApp({ name: "Copilot Studio chat", redirectUris: BOT, pkceOptional: true });
    const checked = await signIn(clientId, { redirectUri: BOT, pkce: false });
    expect(checked.ok.codeChallenge).toBe(null);
    let code = await codeFor(clientId, { redirectUri: BOT, pkce: false });
    expect((await swap({ code, client_id: clientId, redirect_uri: BOT })).status).toBe(401);
    code = await codeFor(clientId, { redirectUri: BOT, pkce: false });
    expect((await swap({ code, client_id: clientId, client_secret: secret, redirect_uri: BOT, code_verifier: VERIFIER })).body.error).toBe("invalid_grant");
    code = await codeFor(clientId, { redirectUri: BOT, pkce: false });
    const ok = await swap({ code, client_id: clientId, client_secret: secret, redirect_uri: BOT });
    expect(ok.status).toBe(200);
    expect(ok.body.scope).toBe("read write");
    // Sent anyway, PKCE is checked.
    code = await codeFor(clientId, { redirectUri: BOT });
    expect((await swap({ code, client_id: clientId, client_secret: secret, redirect_uri: BOT })).body.error).toBe("invalid_grant");
  });

  it("without that, PKCE stays required: a club app's error goes back to it, any other app's is shown", async () => {
    const { clientId } = await clubApp({ name: "Microsoft Copilot", redirectUris: TEAMS });
    const club = await signIn(clientId, { redirectUri: TEAMS, pkce: false });
    expect(new URL(club.redirectError).searchParams.get("error")).toBe("invalid_request");
    const other = (await registerApp()).body.client_id;
    expect((await signIn(other, { redirectUri: REDIRECT, pkce: false })).fatal).toMatch(/PKCE/);
    // A self-registered app can't make itself a club app.
    const sneaky = (await registerApp({ club: true, pkceOptional: true })).body.client_id;
    expect((await signIn(sneaky, { redirectUri: REDIRECT, pkce: false })).fatal).toMatch(/PKCE/);
  });

  it("can have their return addresses changed, and a new secret that ends the old one", async () => {
    const { clientId, secret } = await clubApp({ name: "Copilot Studio", redirectUris: "", pkceOptional: true });
    const callback = "https://global.consent.azure-apim.net/redirect/fmgr-123";
    expect((await signIn(clientId, { redirectUri: callback })).fatal).toBeTruthy();
    const changed = await call("PATCH", { clientId, name: "Copilot Studio", redirectUris: callback, pkceOptional: true });
    expect(changed.body.app.redirectUris).toEqual([callback]);
    expect((await signIn(clientId, { redirectUri: callback })).ok).toBeTruthy();
    asOwner();
    const fresh = await call("POST", { clientId, newSecret: true });
    expect(fresh.body.secret).toMatch(/^fmgr_cs_/);
    const code = await codeFor(clientId, { redirectUri: callback });
    expect((await swap({ code, client_id: clientId, client_secret: secret, code_verifier: VERIFIER, redirect_uri: callback })).status).toBe(401);
    const code2 = await codeFor(clientId, { redirectUri: callback });
    expect((await swap({ code: code2, client_id: clientId, client_secret: fresh.body.secret, code_verifier: VERIFIER, redirect_uri: callback })).status).toBe(200);
  });

  it("taken away, sign no one in and refresh nothing; only club apps can be changed here", async () => {
    const { clientId, secret } = await clubApp({ name: "Microsoft Copilot", redirectUris: TEAMS });
    const code = await codeFor(clientId, { redirectUri: TEAMS });
    const t = await swap({ code, client_id: clientId, client_secret: secret, code_verifier: VERIFIER, redirect_uri: TEAMS });
    asOwner();
    expect((await call("DELETE", { clientId })).body).toEqual({ ok: true });
    expect((await call("GET")).body.apps).toEqual([]);
    expect((await signIn(clientId, { redirectUri: TEAMS })).fatal).toBeTruthy();
    expect((await refresh({ client_id: clientId, client_secret: secret, refresh_token: t.body.refresh_token })).status).toBe(401);
    const other = (await registerApp()).body.client_id;
    asOwner();
    expect((await call("DELETE", { clientId: other })).status).toBe(400);
    expect((await call("PATCH", { clientId: other, name: "x", redirectUris: TEAMS })).status).toBe(400);
    expect((await call("POST", { clientId: other, newSecret: true })).status).toBe(400);
    expect(await m.oauth.findClient(other, { fetch: false })).toMatchObject({ clientId: other });
  });

  it("aren't held back by other people's failed tries: one id is everyone's, from Microsoft's few servers", async () => {
    const { clientId, secret } = await clubApp({ name: "Copilot Studio chat", redirectUris: BOT, pkceOptional: true });
    const microsoft = { "x-forwarded-for": "52.0.0.1" };
    for (let i = 0; i < 31; i++) {
      const res = await m.token.POST(formReq("/oauth/token", { grant_type: "authorization_code", client_id: clientId, client_secret: "fmgr_cs_wrong", code: "fmgr_ac_x" + i }, microsoft));
      expect(res.status).toBe(401);
    }
    for (let i = 0; i < 31; i++) {
      const res = await m.token.POST(formReq("/oauth/token", { grant_type: "refresh_token", client_id: clientId, client_secret: secret, refresh_token: "fmgr_rt_gone" + i }, microsoft));
      expect(res.status).toBe(400);
    }
    const code = await codeFor(clientId, { redirectUri: BOT, pkce: false });
    const res = await m.token.POST(formReq("/oauth/token", { grant_type: "authorization_code", client_id: clientId, client_secret: secret, code, redirect_uri: BOT }, microsoft));
    expect(res.status).toBe(200);
  });
});
