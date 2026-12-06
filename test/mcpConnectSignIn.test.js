import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// middleware.js sending someone signed out to /login: from /connect (opened
// from a link, say), they come back to /connect once signed in, as
// lib/signInSite.js returnTo allows. Auth.js's own wrapper is a stand-in that
// passes the request straight through, with no session on it.
vi.mock("next-auth", () => ({ default: () => ({ auth: (handler) => handler }) }));
vi.mock("@/auth.config", () => ({ authConfig: {} }));

const ORIGIN = "https://club.example.test";
let env, middleware;
beforeEach(async () => {
  vi.resetModules();
  env = { ...process.env };
  process.env.AUTH_SECRET = "test-secret";
  middleware = (await import("@/middleware")).default;
});
afterEach(() => { process.env = env; });

const visit = async (path) => {
  const req = new NextRequest(ORIGIN + path);
  req.auth = null; // signed out
  return middleware(req);
};

describe("signing in from a page that wants the person back", () => {
  it("/connect sends them to sign in with the way back, which /login honours", async () => {
    const { returnTo } = await import("@/lib/signInSite");
    const res = await visit("/connect");
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get("location"));
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("callbackUrl")).toBe("/connect");
    expect(returnTo(to.searchParams.get("callbackUrl"))).toBe("/connect");
  });

  it("keeps /connect's own query on the way back", async () => {
    const to = new URL((await visit("/connect?from=readme")).headers.get("location"));
    expect([...to.searchParams.keys()]).toEqual(["callbackUrl"]);
    expect(to.searchParams.get("callbackUrl")).toBe("/connect?from=readme");
  });

  it("/assistant, the club's chat, sent to families as a link, comes back the same way", async () => {
    const { returnTo } = await import("@/lib/signInSite");
    const to = new URL((await visit("/assistant")).headers.get("location"));
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("callbackUrl")).toBe("/assistant");
    expect(returnTo(to.searchParams.get("callbackUrl"))).toBe("/assistant");
    for (const v of ["/assistantX", "/assistant/../admin", "//evil.example/assistant", "https://evil.example/assistant"]) expect(returnTo(v)).toBe("/");
  });

  it("other pages go to sign in as before, with no way back added", async () => {
    const to = new URL((await visit("/u8")).headers.get("location"));
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.has("callbackUrl")).toBe(false);
    expect((await visit("/api/mcp-tokens")).status).toBe(401);
  });
});
