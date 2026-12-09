import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

// While an AI assistant's tool call runs, auth() answers with the person the
// assistant's token belongs to (lib/mcp/caller.js), and never reads the
// cookies of the request being served; outside a tool call it is Auth.js's
// own. NextAuth itself is a stand-in here, so only the wrapper is tested.
// Every address is made up.
const { nextAuthAuth } = vi.hoisted(() => ({ nextAuthAuth: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: { GET: vi.fn(), POST: vi.fn() }, auth: nextAuthAuth, signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock("next-auth/providers/resend", () => ({ default: vi.fn() }));
vi.mock("@auth/upstash-redis-adapter", () => ({ UpstashRedisAdapter: vi.fn() }));
vi.mock("@upstash/redis", () => ({ Redis: class {} }));

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret";
  nextAuthAuth.mockReset();
  nextAuthAuth.mockResolvedValue({ user: { email: "cookie-owner@example.com" } });
});

describe("auth() and the tool caller", () => {
  it("with no AUTH_SECRET nobody is signed in, and Auth.js is never asked", async () => {
    delete process.env.AUTH_SECRET;
    const { auth } = await import("@/auth");
    expect(await auth()).toBeNull();
    expect(nextAuthAuth).not.toHaveBeenCalled();
  });

  it("outside a tool call is Auth.js's own answer", async () => {
    const { auth } = await import("@/auth");
    expect(await auth()).toEqual({ user: { email: "cookie-owner@example.com" } });
    expect(nextAuthAuth).toHaveBeenCalledTimes(1);
  });

  it("inside a tool call answers with the caller and never asks Auth.js", async () => {
    const { auth } = await import("@/auth");
    const { runAsCaller } = await import("@/lib/mcp/caller");
    const session = await runAsCaller({ email: "parent@example.com" }, () => auth());
    expect(session).toEqual({ user: { email: "parent@example.com" } });
    expect(nextAuthAuth).not.toHaveBeenCalled();
  });

  it("a caller with no email is nobody signed in, whatever cookies the request carries", async () => {
    const { auth } = await import("@/auth");
    const { runAsCaller } = await import("@/lib/mcp/caller");
    expect(await runAsCaller({ email: null }, () => auth())).toBeNull();
    expect(nextAuthAuth).not.toHaveBeenCalled();
  });

  it("calls with arguments (the wrapper and request forms) always go to Auth.js", async () => {
    const { auth } = await import("@/auth");
    const { runAsCaller } = await import("@/lib/mcp/caller");
    await runAsCaller({ email: "parent@example.com" }, () => auth({ some: "request" }));
    expect(nextAuthAuth).toHaveBeenCalledWith({ some: "request" });
  });

  it("the caller is gone once the tool call is over, even for a promise made inside it", async () => {
    const { auth } = await import("@/auth");
    const { runAsCaller, currentCaller } = await import("@/lib/mcp/caller");
    let later;
    await runAsCaller({ email: "parent@example.com" }, async () => { later = Promise.resolve(); });
    await later;
    expect(currentCaller()).toBeUndefined();
    expect(await auth()).toEqual({ user: { email: "cookie-owner@example.com" } });
  });

  it("two tool calls running at once each see only their own caller", async () => {
    const { auth } = await import("@/auth");
    const { runAsCaller } = await import("@/lib/mcp/caller");
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const one = runAsCaller({ email: "one@example.com" }, async () => { await tick(); return (await auth()).user.email; });
    const two = runAsCaller({ email: "two@example.com" }, async () => { await tick(); return (await auth()).user.email; });
    expect(await Promise.all([one, two])).toEqual(["one@example.com", "two@example.com"]);
  });

  it("holds a team as the slug it was given, whatever its shape (TEAMS slugs may have _ in them)", async () => {
    const { runAsCaller, onTeam, currentCaller } = await import("@/lib/mcp/caller");
    await runAsCaller({ email: "a@example.com" }, async () => {
      expect(onTeam("u8_white", "coach", () => currentCaller())).toMatchObject({ email: "a@example.com", team: "u8_white", as: "coach" });
      expect(onTeam("U8.White", "parent", () => currentCaller().team)).toBe("U8.White");
    });
  });

  it("refuses a team or hat it can't hold, instead of holding none and letting the route pick a team", async () => {
    const { runAsCaller, onTeam } = await import("@/lib/mcp/caller");
    const ran = vi.fn();
    expect(() => runAsCaller({ email: "a@example.com", team: "u8\nwhite" }, ran)).toThrow();
    expect(() => runAsCaller({ email: "a@example.com", team: 8 }, ran)).toThrow();
    expect(() => runAsCaller({ email: "a@example.com", team: "x".repeat(201) }, ran)).toThrow();
    expect(() => runAsCaller({ email: "a@example.com", team: "u8", as: "admin" }, ran)).toThrow();
    await runAsCaller({ email: "a@example.com" }, async () => {
      expect(() => onTeam(undefined, "coach", ran)).toThrow();
      expect(() => onTeam("", "coach", ran)).toThrow();
    });
    expect(ran).not.toHaveBeenCalled();
  });

  it("a caller can't be changed by whoever holds it", async () => {
    const { runAsCaller, currentCaller } = await import("@/lib/mcp/caller");
    await runAsCaller({ email: "a@example.com" }, async () => {
      expect(() => { currentCaller().email = "admin@example.com"; }).toThrow();
      expect(currentCaller().email).toBe("a@example.com");
    });
  });
});

// The wrapper is the only thing between a tool call and the outer request's
// cookies. A route or lib that read next/headers itself would see the
// assistant's request instead of the person's, so none may.
describe("no route or lib reads next/headers", () => {
  const roots = ["app/api", "lib"].map((d) => path.join(process.cwd(), d));
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|jsx|mjs)$/.test(e.name)) files.push(p);
    }
  };
  roots.forEach(walk);
  // Read only by pages as they render (app/page.jsx, app/league/page.jsx),
  // never by a route, so a tool call can't reach them: checked below.
  const PAGE_ONLY = ["lib/openedView.js"];
  it("finds the files", () => expect(files.length).toBeGreaterThan(20));
  it.each(files.map((f) => [path.relative(process.cwd(), f)]).filter(([rel]) => !PAGE_ONLY.includes(rel.split(path.sep).join("/"))))("%s", (rel) => {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    expect(src).not.toMatch(/(?:from|import|require)\s*\(?\s*["']next\/headers(?:\.js)?["']/);
  });
  // However the import is written: `@/lib/openedView`, with `.js` or not, a
  // path from the file (`./openedView`, `../lib/openedView.js`), `import("…")`,
  // `import "…"` or require.
  it.each(PAGE_ONLY)("%s is imported by no route or lib", (only) => {
    const name = path.basename(only, ".js");
    const uses = new RegExp(`(?:from|import|require)\\s*\\(?\\s*["'](?:@/|\\.{1,2}/)[^"'\\n]*\\b${name}(?:\\.js)?["']`);
    for (const f of files) expect([path.relative(process.cwd(), f), uses.test(fs.readFileSync(f, "utf8"))]).toEqual([path.relative(process.cwd(), f), false]);
  });
});
