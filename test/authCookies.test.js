import { describe, it, expect, afterEach, vi } from "vitest";
import { Auth } from "@auth/core";
import { checkCookieDomain, checkCookies, CHECK_COOKIES } from "@/lib/authCookies";

// Sign-in can start on www.footballmgr.au and finish at AUTH_URL's address
// (olympicfc.footballmgr.au), so the one-time checks it leaves in cookies are
// kept for the whole domain there (lib/authCookies.js). Nothing else moves.

afterEach(() => { vi.unstubAllEnvs(); });

describe("where the check cookies are kept", () => {
  it("for all of footballmgr.au when AUTH_URL is a footballmgr.au address over https", () => {
    for (const AUTH_URL of [
      "https://olympicfc.footballmgr.au", "https://olympicfc.footballmgr.au/", "https://www.footballmgr.au",
      "https://footballmgr.au", "https://OlympicFC.FootballMGR.au", "https://olympicfc.footballmgr.au.:443/"
    ]) expect(checkCookieDomain({ AUTH_URL }), AUTH_URL).toBe("footballmgr.au");
    expect(checkCookieDomain({ NEXTAUTH_URL: "https://olympicfc.footballmgr.au" })).toBe("footballmgr.au");
  });

  // A development site on onrender.com, a local run, or an address that only
  // looks like the domain keeps Auth.js's default: the address that set them.
  it("for the address that set them anywhere else, as Auth.js does by default", () => {
    for (const AUTH_URL of [
      undefined, "", "not a url", "http://olympicfc.footballmgr.au", "http://localhost:3000",
      "https://team-dashboard-dev.onrender.com", "https://footballmgr.au.evil.com", "https://evilfootballmgr.au",
      "https://olympicfc.footballmgr.au@evil.com"
    ]) expect(checkCookieDomain({ AUTH_URL }), String(AUTH_URL)).toBe(null);
    expect(checkCookieDomain({})).toBe(null);
  });

  it("names only the PKCE, state and nonce cookies: never the session or CSRF cookie", () => {
    expect(CHECK_COOKIES).toEqual(["pkceCodeVerifier", "state", "nonce"]);
    expect(checkCookies({ AUTH_URL: "https://olympicfc.footballmgr.au" })).toEqual({
      pkceCodeVerifier: { options: { domain: "footballmgr.au" } },
      state: { options: { domain: "footballmgr.au" } },
      nonce: { options: { domain: "footballmgr.au" } }
    });
    expect(checkCookies({ AUTH_URL: "https://team-dashboard-dev.onrender.com" })).toEqual({});
  });

  it("is what auth.config.js gives Auth.js, read from AUTH_URL when the site starts", async () => {
    const load = async () => { vi.resetModules(); return (await import("@/auth.config")).authConfig; };
    vi.stubEnv("AUTH_URL", "https://olympicfc.footballmgr.au");
    expect((await load()).cookies).toEqual(checkCookies({ AUTH_URL: "https://olympicfc.footballmgr.au" }));
    vi.stubEnv("AUTH_URL", "https://team-dashboard-dev.onrender.com");
    expect((await load()).cookies).toEqual({});
  });
});

// Auth.js itself, given those cookies: a sign-in started from www (which
// next-auth hands to Auth.js as AUTH_URL's address) and sent off to the
// provider. A stand-in provider with its own addresses, so nothing is fetched.
describe("a sign-in started with them", () => {
  const PROVIDER = {
    id: "idp", name: "IdP", type: "oauth", clientId: "id", clientSecret: "secret",
    authorization: { url: "https://idp.example/authorize", params: { scope: "openid email" } },
    token: "https://idp.example/token", userinfo: "https://idp.example/userinfo",
    checks: ["pkce", "state", "nonce"]
  };
  const BASE = "https://olympicfc.footballmgr.au/api/auth";
  const config = (cookies) => ({ providers: [PROVIDER], secret: "test-secret-test-secret-test-secret", trustHost: true, basePath: "/api/auth", session: { strategy: "jwt" }, cookies });

  // Every cookie the response sets: name -> the attributes after its value.
  const setCookies = (res) => Object.fromEntries(res.headers.getSetCookie().map((c) => {
    const [pair, ...attrs] = c.split(";").map((s) => s.trim());
    return [pair.slice(0, pair.indexOf("=")), attrs.map((a) => a.toLowerCase())];
  }));

  const signIn = async (cookies) => {
    const csrfRes = await Auth(new Request(BASE + "/csrf"), config(cookies));
    const { csrfToken } = await csrfRes.json();
    const csrfCookie = csrfRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const res = await Auth(new Request(BASE + "/signin/idp", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: csrfCookie },
      body: new URLSearchParams({ csrfToken, callbackUrl: "/" })
    }), config(cookies));
    return { csrfRes, res };
  };

  it("keeps PKCE, state and nonce for footballmgr.au, and nothing else", async () => {
    const { csrfRes, res } = await signIn(checkCookies({ AUTH_URL: "https://olympicfc.footballmgr.au" }));
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")).origin).toBe("https://idp.example");
    const set = setCookies(res);
    for (const name of ["__Secure-authjs.pkce.code_verifier", "__Secure-authjs.state", "__Secure-authjs.nonce"]) {
      expect(set[name], name).toContain("domain=footballmgr.au");
    }
    const csrf = setCookies(csrfRes)["__Host-authjs.csrf-token"];
    expect(csrf).toBeTruthy();
    expect(csrf.some((a) => a.startsWith("domain="))).toBe(false);
    for (const [name, attrs] of Object.entries(set)) {
      if (!/pkce|state|nonce/.test(name)) expect(attrs.some((a) => a.startsWith("domain=")), name).toBe(false);
    }
  });

  it("without them, keeps every cookie for the address that set it, as before", async () => {
    const { res } = await signIn(checkCookies({ AUTH_URL: "https://team-dashboard-dev.onrender.com" }));
    expect(res.status).toBe(302);
    const set = setCookies(res);
    expect(set["__Secure-authjs.pkce.code_verifier"]).toBeTruthy();
    for (const [name, attrs] of Object.entries(set)) expect(attrs.some((a) => a.startsWith("domain=")), name).toBe(false);
  });
});
