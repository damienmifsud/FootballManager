import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";

// lib/mcp/oauth.js, the parts that need no storage: whether MCP is on, the
// addresses the site answers at, what it publishes about itself, the checks
// an AI assistant's sign-in has to pass (resource, return address, PKCE),
// and reading an app's Client ID Metadata Document (with the reader handed
// in, so nothing goes on the network). Every address and name is made up,
// apart from the site's own domain and the published RFC 7636 test vector.
import {
  mcpEnabled, publicOrigin, issuerFor, isKnownHost, ourResource, resourceAllowed,
  redirectUriProblem, redirectMatches, validChallenge, pkceMatches, isCimdClientId,
  clientFromDocument, readClientMetadata, bearerChallenge, protectedResourceMetadata,
  authorizationServerMetadata, clientSecretOk, clientCredentials, backTo, senderOf, addressGroup,
  MCP_PATH, SCOPES_SUPPORTED
} from "@/lib/mcp/oauth";
import { KNOWN_CLIENT_DOCUMENTS } from "@/lib/mcp/knownClients";
import { sha256 } from "@/lib/mcp/grants";

const ORIGIN = "https://club.example.test";
const req = (url, headers = {}) => ({ url, headers: new Headers(headers) });

let saved;
beforeEach(() => {
  saved = { ...process.env };
  for (const k of ["AUTH_URL", "NEXTAUTH_URL", "MCP_HOSTS", "RENDER_EXTERNAL_HOSTNAME", "WEBSITE_HOSTNAME", "MCP_ENABLED", "APP_ENV"]) delete process.env[k];
  Object.assign(process.env, { AUTH_SECRET: "test-secret", AUTH_URL: ORIGIN });
});
afterEach(() => { process.env = saved; });

describe("mcpEnabled", () => {
  it("is off without account sign-in, whatever MCP_ENABLED says", () => {
    expect(mcpEnabled({})).toBe(false);
    expect(mcpEnabled({ MCP_ENABLED: "true" })).toBe(false);
    expect(mcpEnabled({ MCP_ENABLED: "true", APP_ENV: "development" })).toBe(false);
  });

  it("follows MCP_ENABLED when it is set", () => {
    for (const v of ["true", "TRUE", "1", "on", "yes", " true "]) expect(mcpEnabled({ AUTH_SECRET: "s", MCP_ENABLED: v })).toBe(true);
    for (const v of ["false", "0", "off", "no", "nope"]) expect(mcpEnabled({ AUTH_SECRET: "s", MCP_ENABLED: v, APP_ENV: "development" })).toBe(false);
  });

  it("unset (or blank), is on for the development site only", () => {
    expect(mcpEnabled({ AUTH_SECRET: "s", APP_ENV: "development" })).toBe(true);
    expect(mcpEnabled({ AUTH_SECRET: "s", APP_ENV: " Development " })).toBe(true);
    expect(mcpEnabled({ AUTH_SECRET: "s", MCP_ENABLED: "  ", APP_ENV: "development" })).toBe(true);
    expect(mcpEnabled({ AUTH_SECRET: "s" })).toBe(false);
    expect(mcpEnabled({ AUTH_SECRET: "s", APP_ENV: "production" })).toBe(false);
  });

  it("reads process.env when no env is given", () => {
    process.env.MCP_ENABLED = "true";
    expect(mcpEnabled()).toBe(true);
    delete process.env.AUTH_SECRET;
    expect(mcpEnabled()).toBe(false);
  });
});

describe("isKnownHost", () => {
  it("knows FootballMGR's own addresses and each club's site", () => {
    const env = {};
    expect(isKnownHost("footballmgr.au", env)).toBe(true);
    expect(isKnownHost("www.footballmgr.au", env)).toBe(true);
    expect(isKnownHost("olympicfc.footballmgr.au", env)).toBe(true);
    expect(isKnownHost("OlympicFC.FootballMGR.au", env)).toBe(true);
    expect(isKnownHost("nobody.footballmgr.au", env)).toBe(false);
    expect(isKnownHost("footballmgr.au.evil.example", env)).toBe(false);
  });

  it("knows AUTH_URL's, NEXTAUTH_URL's, Render's, Azure's and MCP_HOSTS' addresses", () => {
    const env = { AUTH_URL: "https://club.example.test/api/auth", NEXTAUTH_URL: "https://other.example.test", RENDER_EXTERNAL_HOSTNAME: " fm-dev.onrender.com ", WEBSITE_HOSTNAME: "FM-Dev.azurewebsites.net", MCP_HOSTS: "Our-Club.example.org, , second.example.org" };
    for (const h of ["club.example.test", "other.example.test", "fm-dev.onrender.com", "fm-dev.azurewebsites.net", "our-club.example.org", "second.example.org"]) expect(isKnownHost(h, env)).toBe(true);
    expect(isKnownHost("third.example.org", env)).toBe(false);
    expect(isKnownHost("", env)).toBe(false);
    expect(isKnownHost(undefined, env)).toBe(false);
  });

  it("knows this computer, on any port", () => {
    for (const h of ["localhost", "localhost:3000", "127.0.0.1", "127.0.0.1:8080", "[::1]", "[::1]:3000", "LOCALHOST:3000"]) expect(isKnownHost(h, {})).toBe(true);
    expect(isKnownHost("localhost.evil.example", {})).toBe(false);
    expect(isKnownHost("127.0.0.2", {})).toBe(false);
  });

  it("ignores an AUTH_URL that isn't a URL", () => {
    expect(isKnownHost("garbage", { AUTH_URL: "garbage" })).toBe(false);
  });
});

describe("publicOrigin", () => {
  it("names a known address the request was made to, always https", () => {
    expect(publicOrigin(req("http://footballmgr.au/x"), {})).toBe("https://footballmgr.au");
    expect(publicOrigin(req("http://10.0.0.5:10000/x", { "x-forwarded-host": "olympicfc.footballmgr.au" }), {})).toBe("https://olympicfc.footballmgr.au");
    expect(publicOrigin(req("http://10.0.0.5:10000/x", { host: "olympicfc.footballmgr.au" }), {})).toBe("https://olympicfc.footballmgr.au");
  });

  it("prefers X-Forwarded-Host, and takes the first of a list", () => {
    const env = { MCP_HOSTS: "a.example.org,b.example.org" };
    expect(publicOrigin(req("http://internal:10000/x", { host: "b.example.org", "x-forwarded-host": "a.example.org, b.example.org" }), env)).toBe("https://a.example.org");
  });

  it("names a known address over AUTH_URL's, rather than always AUTH_URL's", () => {
    expect(publicOrigin(req("https://olympicfc.footballmgr.au/x"), { AUTH_URL: ORIGIN })).toBe("https://olympicfc.footballmgr.au");
  });

  it("this computer keeps its port and its scheme", () => {
    expect(publicOrigin(req("http://localhost:3000/x"), {})).toBe("http://localhost:3000");
    expect(publicOrigin(req("http://localhost:3000/x", { "x-forwarded-proto": "https" }), {})).toBe("https://localhost:3000");
    expect(publicOrigin(req("http://localhost:3000/x", { "x-forwarded-proto": "gopher" }), {})).toBe("http://localhost:3000");
  });

  it("answers an unknown address as AUTH_URL's", () => {
    const env = { AUTH_URL: ORIGIN + "/api/auth" };
    expect(publicOrigin(req("https://evil.example/x"), env)).toBe(ORIGIN);
    expect(publicOrigin(req(ORIGIN + "/x", { "x-forwarded-host": "evil.example" }), env)).toBe(ORIGIN);
    expect(publicOrigin(req(ORIGIN + "/x", { "x-forwarded-host": "evil.example/\"><script>" }), env)).toBe(ORIGIN);
  });

  it("with no AUTH_URL, names the address asked (tokens are still checked against known ones)", () => {
    expect(publicOrigin(req("https://evil.example/x"), {})).toBe("https://evil.example");
    expect(resourceAllowed("https://evil.example" + MCP_PATH)).toBe(false);
  });

  it("falls back to the request's own origin for a malformed host with no AUTH_URL", () => {
    expect(publicOrigin(req("https://footballmgr.au/x", { "x-forwarded-host": "bad host!" }), {})).toBe("https://footballmgr.au");
  });

  it("AUTH_URL's own address keeps AUTH_URL's scheme, so a plain-http trial on the home network doesn't loop", () => {
    const env = { AUTH_SECRET: "s", AUTH_URL: "http://192.168.1.20:3000" };
    const at = req("http://192.168.1.20:3000/oauth/authorize", { host: "192.168.1.20:3000" });
    expect(publicOrigin(at, env)).toBe("http://192.168.1.20:3000");
    // The consent page sends people on only when these differ: here they don't.
    expect(issuerFor(at, env)).toBe(publicOrigin(at, env));
    Object.assign(process.env, env);
    expect(protectedResourceMetadata(at)).toMatchObject({ resource: "http://192.168.1.20:3000/api/mcp", authorization_servers: ["http://192.168.1.20:3000"] });
    // An https AUTH_URL is unchanged, and other known addresses are still https.
    expect(publicOrigin(req("http://club.example.test/x"), { AUTH_URL: ORIGIN })).toBe(ORIGIN);
    expect(publicOrigin(req("http://footballmgr.au/x"), env)).toBe("https://footballmgr.au");
  });
});

describe("issuerFor", () => {
  it("is AUTH_URL's origin with account sign-in on, wherever the request came", () => {
    const env = { AUTH_SECRET: "s", AUTH_URL: ORIGIN + "/api/auth" };
    expect(issuerFor(req("https://olympicfc.footballmgr.au/x"), env)).toBe(ORIGIN);
  });

  it("is the address asked without account sign-in, or without a usable AUTH_URL", () => {
    expect(issuerFor(req("https://olympicfc.footballmgr.au/x"), { AUTH_URL: ORIGIN })).toBe("https://olympicfc.footballmgr.au");
    expect(issuerFor(req("https://olympicfc.footballmgr.au/x"), { AUTH_SECRET: "s", AUTH_URL: "ftp://files.example.test" })).toBe("https://olympicfc.footballmgr.au");
    expect(issuerFor(req("https://olympicfc.footballmgr.au/x"), { AUTH_SECRET: "s" })).toBe("https://olympicfc.footballmgr.au");
  });
});

describe("ourResource", () => {
  const r = req(ORIGIN + "/oauth/authorize");

  it("missing means this address's MCP endpoint", () => {
    for (const v of [undefined, null, ""]) expect(ourResource(v, r)).toBe(ORIGIN + MCP_PATH);
  });

  it("takes the endpoint, the bare address and a final slash as the same thing", () => {
    for (const v of [ORIGIN + MCP_PATH, ORIGIN + MCP_PATH + "/", ORIGIN, ORIGIN + "/", "https://CLUB.example.test/api/mcp"]) expect(ourResource(v, r)).toBe(ORIGIN + MCP_PATH);
  });

  it("accepts any of the site's own addresses", () => {
    expect(ourResource("https://olympicfc.footballmgr.au/api/mcp", r)).toBe("https://olympicfc.footballmgr.au/api/mcp");
    expect(ourResource("http://localhost:3000/api/mcp", r)).toBe("http://localhost:3000/api/mcp");
  });

  it("refuses another server, another path, http elsewhere, and anything with extras", () => {
    for (const v of [
      "https://evil.example/api/mcp",
      ORIGIN + "/api/other",
      ORIGIN + "/api/mcp/extra",
      "http://club.example.test/api/mcp",
      ORIGIN + "/api/mcp?x=1",
      ORIGIN + "/api/mcp#frag",
      "https://me:pw@club.example.test/api/mcp",
      "not a url",
      "ftp://club.example.test/api/mcp"
    ]) expect([v, ourResource(v, r)]).toEqual([v, null]);
  });
});

describe("resourceAllowed", () => {
  it("lets a personal token, which names none, through", () => {
    expect(resourceAllowed(null)).toBe(true);
    expect(resourceAllowed("")).toBe(true);
  });

  it("allows the MCP endpoint at any of the site's addresses, nothing else", () => {
    expect(resourceAllowed(ORIGIN + MCP_PATH)).toBe(true);
    expect(resourceAllowed("https://olympicfc.footballmgr.au" + MCP_PATH)).toBe(true);
    expect(resourceAllowed("http://localhost:3000" + MCP_PATH)).toBe(true);
    expect(resourceAllowed("https://evil.example" + MCP_PATH)).toBe(false);
    expect(resourceAllowed(ORIGIN + "/api/other")).toBe(false);
    expect(resourceAllowed("garbage")).toBe(false);
  });
});

describe("redirectUriProblem", () => {
  it("takes https, http to this computer, and an app's own scheme", () => {
    for (const u of ["https://app.example/callback", "http://localhost:8787/callback", "http://127.0.0.1/cb", "http://[::1]:9000/cb", "cursor://anysphere.cursor-retrieval/oauth/callback", "com.example.app:/oauth"]) {
      expect([u, redirectUriProblem(u)]).toEqual([u, null]);
    }
  });

  it("refuses a missing, overlong or unparseable address", () => {
    expect(redirectUriProblem(undefined)).toMatch(/missing or too long/);
    expect(redirectUriProblem("")).toMatch(/missing or too long/);
    expect(redirectUriProblem(42)).toMatch(/missing or too long/);
    expect(redirectUriProblem("https://app.example/" + "a".repeat(600))).toMatch(/missing or too long/);
    expect(redirectUriProblem("not a url")).toBe("redirect_uri is not a URL");
  });

  it("refuses a fragment, even an empty one", () => {
    expect(redirectUriProblem("https://app.example/cb#x")).toMatch(/fragment/);
    expect(redirectUriProblem("https://app.example/cb#")).toMatch(/fragment/);
  });

  it("refuses a user name, plain http elsewhere, and schemes a browser runs", () => {
    expect(redirectUriProblem("https://me:pw@app.example/cb")).toMatch(/user name/);
    expect(redirectUriProblem("http://app.example/cb")).toMatch(/must be localhost/);
    expect(redirectUriProblem("http://localhost.evil.example/cb")).toMatch(/must be localhost/);
    for (const u of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "blob:https://app.example/x", "ws://localhost/x", "intent://x"]) {
      expect([u, redirectUriProblem(u)]).toEqual([u, expect.stringMatching(/may not use/)]);
    }
  });
});

describe("redirectMatches", () => {
  it("matches a listed address exactly", () => {
    expect(redirectMatches(["https://app.example/cb"], "https://app.example/cb")).toBe(true);
    expect(redirectMatches(["https://app.example/cb"], "https://app.example/cb/")).toBe(false);
    expect(redirectMatches(["https://app.example/cb"], "https://app.example/cb?x=1")).toBe(false);
    expect(redirectMatches(["https://app.example/cb"], "https://app.example:8443/cb")).toBe(false);
    expect(redirectMatches(["https://app.example/cb"], "https://APP.example/cb")).toBe(false);
  });

  it("lets a loopback address differ in its port only (RFC 8252)", () => {
    expect(redirectMatches(["http://localhost/callback"], "http://localhost:53122/callback")).toBe(true);
    expect(redirectMatches(["http://127.0.0.1:8787/callback"], "http://127.0.0.1:9999/callback")).toBe(true);
    expect(redirectMatches(["http://localhost/callback"], "http://127.0.0.1:5000/callback")).toBe(false);
    expect(redirectMatches(["http://localhost/callback"], "http://localhost:5000/other")).toBe(false);
    expect(redirectMatches(["http://localhost/cb?a=1"], "http://localhost:5/cb?a=2")).toBe(false);
    expect(redirectMatches(["https://localhost/callback"], "http://localhost:5000/callback")).toBe(false);
    expect(redirectMatches(["https://app.example/cb"], "http://localhost:5000/cb")).toBe(false);
  });

  it("matches nothing given nothing", () => {
    expect(redirectMatches(["https://app.example/cb"], undefined)).toBe(false);
    expect(redirectMatches(undefined, "https://app.example/cb")).toBe(false);
    expect(redirectMatches([], "http://localhost:5/cb")).toBe(false);
    expect(redirectMatches(["http://localhost/cb"], "not a url")).toBe(false);
  });
});

describe("PKCE", () => {
  const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("RFC 7636 appendix B: the verifier matches its challenge", () => {
    expect(validChallenge(CHALLENGE)).toBe(true);
    expect(pkceMatches(VERIFIER, CHALLENGE)).toBe(true);
  });

  it("any other verifier does not", () => {
    expect(pkceMatches(VERIFIER.slice(0, -1) + "l", CHALLENGE)).toBe(false);
    const other = crypto.randomBytes(32).toString("base64url");
    expect(pkceMatches(other, CHALLENGE)).toBe(false);
  });

  it("'plain' (the verifier as its own challenge) is not S256", () => {
    expect(pkceMatches(VERIFIER, VERIFIER)).toBe(false);
  });

  it("a verifier must be 43 to 128 unreserved characters", () => {
    const sha = (v) => crypto.createHash("sha256").update(v).digest("base64url");
    const v42 = "a".repeat(42), v43 = "a".repeat(43), v128 = "b".repeat(128), v129 = "c".repeat(129);
    expect(pkceMatches(v42, sha(v42))).toBe(false);
    expect(pkceMatches(v43, sha(v43))).toBe(true);
    expect(pkceMatches(v128, sha(v128))).toBe(true);
    expect(pkceMatches(v129, sha(v129))).toBe(false);
    const odd = "a".repeat(42) + "+";
    expect(pkceMatches(odd, sha(odd))).toBe(false);
    const unreserved = "aA0-._~".repeat(7);
    expect(pkceMatches(unreserved, sha(unreserved))).toBe(true);
    expect(pkceMatches(undefined, CHALLENGE)).toBe(false);
  });

  it("a challenge must be 43 base64url characters, unpadded", () => {
    expect(validChallenge(CHALLENGE.slice(1))).toBe(false);
    expect(validChallenge(CHALLENGE + "A")).toBe(false);
    expect(validChallenge(CHALLENGE.slice(0, 42) + "=")).toBe(false);
    expect(validChallenge(CHALLENGE.slice(0, 42) + "+")).toBe(false);
    expect(validChallenge(undefined)).toBe(false);
    expect(validChallenge(123)).toBe(false);
    expect(pkceMatches(VERIFIER, CHALLENGE.slice(1))).toBe(false);
  });
});

describe("isCimdClientId", () => {
  it("is an https address with a path", () => {
    expect(isCimdClientId("https://chatgpt.com/oauth/client.json")).toBe(true);
    expect(isCimdClientId("https://app.example/oauth/client.json?v=2")).toBe(true);
  });

  it("refuses anything else, or anything a URL parser would rewrite", () => {
    for (const id of [
      "http://app.example/client.json",
      "https://app.example",
      "https://app.example/",
      "https://app.example/client.json#x",
      "https://me@app.example/client.json",
      "https://me:pw@app.example/client.json",
      "https://app.example/a/../client.json",
      "https://app.example/a/./client.json",
      "https://app.example/%2e%2e/client.json",
      "https://APP.example/client.json",
      "https://app.example:443/client.json",
      "https://app.example/" + "a".repeat(500),
      "fmgr_c_abc",
      "",
      null,
      42
    ]) expect([id, isCimdClientId(id)]).toEqual([id, false]);
  });
});

describe("clientFromDocument", () => {
  const URL_ = "https://app.example/oauth/client.json";
  const doc = (extra = {}) => ({ client_id: URL_, client_name: "Helper", redirect_uris: ["https://app.example/cb"], ...extra });

  it("takes a public app's document", () => {
    expect(clientFromDocument(URL_, doc({ token_endpoint_auth_method: "none" }))).toEqual({
      clientId: URL_, clientName: "Helper", redirectUris: ["https://app.example/cb"], authMethod: "none", cimd: true
    });
    // Unsaid, the method is "none".
    expect(clientFromDocument(URL_, doc()).error).toBeUndefined();
  });

  it("takes an app that lists 'none' among several ways to sign in (ChatGPT's)", () => {
    const r = clientFromDocument(URL_, doc({ token_endpoint_auth_method: "private_key_jwt", token_endpoint_auth_methods_supported: ["none", "private_key_jwt"], grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"] }));
    expect(r.error).toBeUndefined();
    expect(r.authMethod).toBe("none");
  });

  it("refuses an app that can only sign in some other way", () => {
    expect(clientFromDocument(URL_, doc({ token_endpoint_auth_method: "private_key_jwt" })).error).toMatch(/doesn't offer/);
    expect(clientFromDocument(URL_, doc({ token_endpoint_auth_methods_supported: ["private_key_jwt"] })).error).toMatch(/doesn't offer/);
    expect(clientFromDocument(URL_, doc({ grant_types: ["client_credentials"] })).error).toMatch(/doesn't offer/);
    expect(clientFromDocument(URL_, doc({ grant_types: "authorization_code" })).error).toMatch(/doesn't offer/);
  });

  it("needs one to ten usable return addresses (an app's own published document)", () => {
    expect(clientFromDocument(URL_, doc({ redirect_uris: [] })).error).toMatch(/no usable return address/);
    expect(clientFromDocument(URL_, doc({ redirect_uris: "https://app.example/cb" })).error).toMatch(/no usable return address/);
    expect(clientFromDocument(URL_, doc({ redirect_uris: ["https://app.example/cb", "javascript:alert(1)"] })).error).toMatch(/no usable return address/);
    expect(clientFromDocument(URL_, doc({ redirect_uris: ["http://app.example/cb"] })).error).toMatch(/no usable return address/);
    // Cursor's (Grok Bot's sign-in) lists 5 already: a sixth mustn't turn it away.
    const eleven = Array.from({ length: 11 }, (_, i) => `https://app.example/cb${i}`);
    expect(clientFromDocument(URL_, doc({ redirect_uris: eleven })).error).toMatch(/no usable return address/);
    expect(clientFromDocument(URL_, doc({ redirect_uris: eleven.slice(0, 10) })).error).toBeUndefined();
    expect(clientFromDocument(URL_, doc({ redirect_uris: eleven.slice(0, 6) })).error).toBeUndefined();
  });

  it("takes Grok Bot's sign-in (Cursor's document) as published, and a sixth address added to it", () => {
    const id = "https://cursor.com/oauth/mcp-client.json";
    const d = KNOWN_CLIENT_DOCUMENTS[id];
    expect(d.client_name).toBe("Cursor");
    const r = clientFromDocument(id, d);
    expect(r.error).toBeUndefined();
    expect(r.redirectUris).toContain("https://www.cursor.com/bot/mcp/oauth/callback");
    const more = clientFromDocument(id, { ...d, client_uri: "https://cursor.com", logo_uri: "https://cursor.com/logo.svg", client_ip_ranges_uri: "https://cursor.com/oauth/mcp-client-ip-ranges.json", redirect_uris: [...d.redirect_uris, "https://grokbuild.com/bot/mcp/oauth/callback"] });
    expect(more.error).toBeUndefined();
  });

  it("names the app by its host when it gives no name, and cleans a name it gives", () => {
    expect(clientFromDocument(URL_, doc({ client_name: undefined })).clientName).toBe("app.example");
    expect(clientFromDocument(URL_, doc({ client_name: "  \n " })).clientName).toBe("app.example");
    const tricky = clientFromDocument(URL_, doc({ client_name: "Real‮ppA\u0000\nName" })).clientName;
    expect(tricky).not.toMatch(/[\u0000-\u001f‮]/);
    expect(tricky).toBe("Real ppA Name");
    expect(clientFromDocument(URL_, doc({ client_name: "x".repeat(300) })).clientName).toHaveLength(100);
  });

  it("takes each pinned copy of a well-known app's document", () => {
    for (const [id, d] of Object.entries(KNOWN_CLIENT_DOCUMENTS)) {
      expect(isCimdClientId(id)).toBe(true);
      const r = clientFromDocument(id, d);
      expect([id, r.error]).toEqual([id, undefined]);
      expect(r.clientId).toBe(id);
      expect(r.redirectUris).toEqual(d.redirect_uris);
    }
  });
});

describe("readClientMetadata", () => {
  const URL_ = "https://app.example/oauth/client.json";
  const good = { client_id: URL_, client_name: "Helper", redirect_uris: ["https://app.example/cb"] };
  const answer = (over = {}) => vi.fn(async () => ({ status: 200, type: "application/json", text: JSON.stringify(good), over: false, ...over }));

  it("reads a good document with the reader it is given", async () => {
    const get = answer();
    const r = await readClientMetadata(URL_, { get });
    expect(get).toHaveBeenCalledWith(URL_);
    expect(r).toEqual({ clientId: URL_, clientName: "Helper", redirectUris: ["https://app.example/cb"], authMethod: "none", cimd: true });
  });

  it("takes JSON with a charset, and a +json type", async () => {
    expect((await readClientMetadata(URL_, { get: answer({ type: "application/json; charset=utf-8" }) })).error).toBeUndefined();
    expect((await readClientMetadata(URL_, { get: answer({ type: "application/vnd.example+json" }) })).error).toBeUndefined();
  });

  it("never reads an address that isn't a public name on the usual port", async () => {
    for (const id of [
      "http://app.example/client.json",
      "https://app.example:8443/client.json",
      "https://intranet/client.json",
      "https://203.0.113.5/client.json",
      "https://[2001:db8::1]/client.json",
      "https://printer.local/client.json",
      "https://wiki.corp/client.json",
      "https://nas.home/client.json",
      "https://api.internal/client.json",
      "https://x.localhost/client.json"
    ]) {
      const get = answer();
      const r = await readClientMetadata(id, { get });
      expect([id, r.error]).toEqual([id, expect.stringMatching(/isn't a valid address/)]);
      expect(get).not.toHaveBeenCalled();
    }
  });

  it("gives one plain answer, without detail, when the document can't be read", async () => {
    const cases = [
      vi.fn(async () => { throw Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:443"), { code: "ECONNREFUSED" }); }),
      answer({ status: 404 }),
      answer({ status: 302 }),
      answer({ over: true }),
      answer({ type: "text/html" }),
      answer({ type: "" }),
      answer({ text: "{not json" }),
      vi.fn(async () => null)
    ];
    for (const get of cases) {
      const r = await readClientMetadata(URL_, { get });
      expect(r.error).toMatch(/couldn't be read/);
      expect(r.error).not.toMatch(/10\.0\.0\.1|ECONN/);
    }
  });

  it("refuses a document that names another id", async () => {
    const r = await readClientMetadata(URL_, { get: answer({ text: JSON.stringify({ ...good, client_id: "https://other.example/client.json" }) }) });
    expect(r.error).toMatch(/don't match its id/);
    expect((await readClientMetadata(URL_, { get: answer({ text: "[]" }) })).error).toMatch(/don't match its id/);
    expect((await readClientMetadata(URL_, { get: answer({ text: "null" }) })).error).toMatch(/don't match its id/);
  });

  it("passes a document on to the same checks as a pinned copy", async () => {
    const r = await readClientMetadata(URL_, { get: answer({ text: JSON.stringify({ ...good, redirect_uris: ["javascript:alert(1)"] }) }) });
    expect(r.error).toMatch(/no usable return address/);
  });
});

describe("what the site publishes", () => {
  it("challenges a request without a good token, pointing at the resource metadata", () => {
    const r = req(ORIGIN + "/api/mcp");
    expect(bearerChallenge(r)).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp", scope="read write"`);
    expect(bearerChallenge(r, { error: "invalid_token" })).toBe(`Bearer error="invalid_token", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp", scope="read write"`);
  });

  it("challenges an unknown Host with AUTH_URL's address, not the one asked", () => {
    expect(bearerChallenge(req("https://evil.example/api/mcp"))).toContain(`resource_metadata="${ORIGIN}/`);
  });

  it("describes the MCP endpoint at the address asked, signed in for by AUTH_URL (RFC 9728)", () => {
    const m = protectedResourceMetadata(req("http://10.0.0.5/x", { "x-forwarded-host": "olympicfc.footballmgr.au" }));
    expect(m).toEqual({
      resource: "https://olympicfc.footballmgr.au/api/mcp",
      authorization_servers: [ORIGIN],
      scopes_supported: SCOPES_SUPPORTED,
      bearer_methods_supported: ["header"],
      resource_name: "Football MGR",
      resource_documentation: "https://olympicfc.footballmgr.au/connect"
    });
  });

  it("describes how to sign in (RFC 8414): code flow, S256 only, metadata documents welcome", () => {
    const m = authorizationServerMetadata(req("https://olympicfc.footballmgr.au/.well-known/oauth-authorization-server"));
    expect(m.issuer).toBe(ORIGIN);
    expect(m.authorization_endpoint).toBe(ORIGIN + "/oauth/authorize");
    expect(m.token_endpoint).toBe(ORIGIN + "/oauth/token");
    expect(m.registration_endpoint).toBe(ORIGIN + "/oauth/register");
    expect(m.revocation_endpoint).toBe(ORIGIN + "/oauth/revoke");
    expect(m.response_types_supported).toEqual(["code"]);
    expect(m.grant_types_supported).toEqual(["authorization_code", "refresh_token"]);
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
    expect(m.token_endpoint_auth_methods_supported).toContain("none");
    expect(m.scopes_supported).toEqual(["read", "write", "admin"]);
    expect(m.client_id_metadata_document_supported).toBe(true);
    expect(m.authorization_response_iss_parameter_supported).toBe(true);
    expect(m.service_documentation).toBe(ORIGIN + "/connect");
  });
});

describe("client credentials", () => {
  const basic = (id, secret) => "Basic " + Buffer.from(`${id}:${secret}`).toString("base64");

  it("reads HTTP Basic, each part form-encoded", () => {
    const r = { headers: new Headers({ authorization: basic("fmgr_c_abc", "s%2Bcr%3Aet+x") }) };
    expect(clientCredentials(r, new URLSearchParams("client_id=ignored"))).toEqual({ clientId: "fmgr_c_abc", secret: "s+cr:et x", basic: true });
  });

  it("falls back to the form's fields", () => {
    const r = { headers: new Headers() };
    expect(clientCredentials(r, new URLSearchParams("client_id=fmgr_c_abc&client_secret=shh"))).toEqual({ clientId: "fmgr_c_abc", secret: "shh", basic: false });
    expect(clientCredentials({ headers: new Headers({ authorization: "Basic " + Buffer.from("nocolon").toString("base64") }) }, new URLSearchParams("client_id=x"))).toEqual({ clientId: "x", secret: "", basic: false });
    expect(clientCredentials({ headers: new Headers({ authorization: "Bearer abc" }) }, new URLSearchParams())).toEqual({ clientId: "", secret: "", basic: false });
  });

  it("checks a secret only against its hash; a public app needs none", () => {
    const confidential = { clientId: "fmgr_c_a", authMethod: "client_secret_basic", secretHash: sha256("right") };
    expect(clientSecretOk(confidential, "right")).toBe(true);
    expect(clientSecretOk(confidential, "wrong")).toBe(false);
    expect(clientSecretOk(confidential, "")).toBe(false);
    expect(clientSecretOk(confidential, undefined)).toBe(false);
    expect(clientSecretOk({ ...confidential, secretOptional: true }, undefined)).toBe(true);
    expect(clientSecretOk({ ...confidential, secretOptional: true }, "wrong")).toBe(false);
    expect(clientSecretOk({ clientId: "https://app.example/c.json", authMethod: "none", cimd: true }, undefined)).toBe(true);
    expect(clientSecretOk({ clientId: "https://app.example/c.json", authMethod: "none", cimd: true }, "anything")).toBe(false);
    expect(clientSecretOk(null, undefined)).toBe(false);
  });
});

describe("small helpers", () => {
  it("backTo adds the answer to the app's address, keeping its own query and leaving out blanks", () => {
    const u = new URL(backTo("https://app.example/cb?keep=1", { code: "fmgr_ac_x", state: "", iss: ORIGIN, error: null }));
    expect(u.origin + u.pathname).toBe("https://app.example/cb");
    expect(Object.fromEntries(u.searchParams)).toEqual({ keep: "1", code: "fmgr_ac_x", iss: ORIGIN });
  });

  it("senderOf counts an IPv6 address as its /64 network, so one connection isn't billions of senders", () => {
    const of = (ip) => senderOf({ headers: new Headers({ "x-forwarded-for": ip }) });
    expect(of("2001:db8:1:2:aaaa::1")).toBe(of("2001:db8:1:2:ffff:ffff:ffff:ffff"));
    expect(of("2001:db8:1:2::1")).toBe(of("2001:0db8:0001:0002:0000:0000:0000:0009"));
    expect(of("2001:db8:1:2::1")).not.toBe(of("2001:db8:1:3::1"));
    expect(of("::ffff:203.0.113.9")).toBe(of("203.0.113.9"));
    expect(of("203.0.113.9")).not.toBe(of("203.0.113.10"));
    expect(addressGroup("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressGroup("[2001:DB8:1:2::1]")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(addressGroup("::1")).toBe("0:0:0:0::/64");
    expect(addressGroup("unknown")).toBe("unknown");
  });

  it("senderOf counts the hop the site's own proxy added, not what the sender claims", () => {
    const a = senderOf({ headers: new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }) });
    const b = senderOf({ headers: new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.9" }) });
    const c = senderOf({ headers: new Headers({ "x-forwarded-for": "203.0.113.10" }) });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{24}$/);
    expect(a).not.toContain("203.0.113.9");
  });

  it("senderOf ignores the port Azure App Service writes after the address", () => {
    const of = (ip) => senderOf({ headers: new Headers({ "x-forwarded-for": ip }) });
    expect(of("203.0.113.9:51234")).toBe(of("203.0.113.9"));
    expect(of("1.1.1.1, 203.0.113.9:6000")).toBe(of("203.0.113.9:7000"));
    expect(of("[2001:db8:1:2::1]:51234")).toBe(of("2001:db8:1:2::9"));
    expect(addressGroup("[2001:db8:1:2::1]:443")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("203.0.113.9:443")).toBe("203.0.113.9");
  });
});
