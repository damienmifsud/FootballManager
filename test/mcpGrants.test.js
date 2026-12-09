import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// lib/mcp/grants.js: who an AI assistant acts for, and the tokens that say
// so. The real lib/store.js runs on its local-file fallback (no Upstash
// settings), over an in-memory file system, so records expire by their own
// `exp` as they do on a development computer. Only Date is faked, so time
// can be moved on past a token's life or a reuse grace window. Every name
// and address is made up.
const { files, hooks } = vi.hoisted(() => ({ files: new Map(), hooks: { beforeRead: null } }));

vi.mock("@/lib/mobileSignIn", () => ({ mobileStillBacks: vi.fn() }));
vi.mock("fs", () => ({
  promises: {
    readFile: async (p) => {
      // A test may step in just before a file is read, to run something
      // between two steps of the code under test (a race, made deterministic).
      if (hooks.beforeRead) { const r = hooks.beforeRead(p); if (r) await r; }
      if (!files.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return files.get(p); },
    writeFile: async (p, v) => { files.set(p, v); },
    mkdir: async () => {},
    unlink: async (p) => { files.delete(p); },
    rm: async (p) => { files.delete(p); },
    stat: async (p) => { if (!files.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return { mtimeMs: 0 }; },
    open: async (p) => { files.set(p, ""); return { close: async () => {} }; }
  }
}));

const NOW = Date.parse("2026-12-10T00:00:00Z");
const MIN = 60 * 1000;
const DAY = 24 * 3600 * 1000;
const MUM = { mode: "account", email: "mum@example.com" };
const DAD = { mode: "account", email: "dad@example.com" };

let g, store, env;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  files.clear();
  hooks.beforeRead = null;
  env = { ...process.env };
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.AUTH_SECRET = "test-secret";
  g = await import("@/lib/mcp/grants");
  store = await import("@/lib/store");
});
afterEach(() => { vi.useRealTimers(); process.env = env; });

const later = (ms) => vi.setSystemTime(Date.now() + ms);
const appGrant = (over = {}) => g.createGrant({ identity: MUM, kind: "oauth", clientId: "fmgr_c_app", clientName: "Helper", scopes: ["read", "write"], resource: "https://club.example.test/api/mcp", ...over });
const everything = () => [...files.values()].join("\n");

describe("scopes and identities", () => {
  it("cleanScopes keeps the known ones, in order, and always read", () => {
    expect(g.cleanScopes("admin bogus write")).toEqual(["read", "write", "admin"]);
    expect(g.cleanScopes(["write"])).toEqual(["read", "write"]);
    expect(g.cleanScopes("")).toEqual(["read"]);
    expect(g.cleanScopes(undefined)).toEqual(["read"]);
    expect(g.cleanScopes("WRITE")).toEqual(["read"]);
  });

  it("a session made with a mobile gives an identity that lasts only while the mobile still backs the email", async () => {
    const identity = await g.identityFrom({ auth: async () => ({ user: { email: "Mum@Example.com" }, viaMobile: "+61412345678" }) });
    expect(identity).toEqual({ ...MUM, mobile: "+61412345678" });
    const { mobileStillBacks } = await import("@/lib/mobileSignIn");
    const still = vi.mocked(mobileStillBacks);
    still.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await g.identityStillValid(identity)).toBe(true);
    expect(await g.identityStillValid(identity)).toBe(false);
    expect(still).toHaveBeenCalledWith("+61412345678", MUM.email);
    expect(await g.identityStillValid(MUM)).toBe(true);
    expect((await g.createGrant({ identity, kind: "personal", scopes: ["read"], days: 30 })).identity).toEqual(identity);
  });

  it("identityFrom takes the session's email, lower-cased, only with account sign-in on", async () => {
    expect(await g.identityFrom({ auth: async () => ({ user: { email: " Mum@Example.com " } }) })).toEqual(MUM);
    expect(await g.identityFrom({ auth: async () => null })).toBeNull();
    expect(await g.identityFrom({ auth: async () => ({ user: {} }) })).toBeNull();
    delete process.env.AUTH_SECRET;
    const auth = vi.fn(async () => ({ user: { email: "mum@example.com" } }));
    expect(await g.identityFrom({ auth })).toBeNull();
    expect(auth).not.toHaveBeenCalled();
  });

  it("sameIdentity compares emails without case, and accounts only", () => {
    expect(g.sameIdentity(MUM, { mode: "account", email: "MUM@example.com" })).toBe(true);
    expect(g.sameIdentity(MUM, DAD)).toBe(false);
    expect(g.sameIdentity(MUM, null)).toBe(false);
    expect(g.sameIdentity({ mode: "code", email: "mum@example.com" }, MUM)).toBe(false);
  });

  it("ownerKey names an account by its email", () => {
    expect(g.ownerKey({ mode: "account", email: " Mum@Example.com" })).toBe("email:mum@example.com");
    expect(g.ownerKey({ mode: "account" })).toBeNull();
    expect(g.ownerKey(null)).toBeNull();
  });
});

describe("createGrant", () => {
  it("makes an app's grant for 90 days, for the person and the scopes asked", async () => {
    const grant = await appGrant({ identity: { mode: "account", email: " Mum@Example.COM " }, scopes: ["write", "bogus"] });
    expect(grant).toMatchObject({
      kind: "oauth",
      identity: MUM,
      owner: "email:mum@example.com",
      clientId: "fmgr_c_app",
      clientName: "Helper",
      scopes: ["read", "write"],
      resource: "https://club.example.test/api/mcp",
      epoch: 0,
      lastUsedAt: null
    });
    expect(Date.parse(grant.expiresAt) - NOW).toBe(90 * DAY);
    expect((await g.getGrant(grant.id)).id).toBe(grant.id);
    expect((await store.getMcpLog()).map((e) => e.event)).toContain("app connected");
  });

  it("needs someone to act for", async () => {
    await expect(g.createGrant({ identity: null, kind: "oauth", scopes: ["read"] })).rejects.toThrow("no identity");
    await expect(g.createGrant({ identity: { mode: "account" }, kind: "oauth", scopes: ["read"] })).rejects.toThrow("no identity");
  });

  it("gives a personal token one of the offered lives, else 90 days", async () => {
    for (const [days, want] of [[30, 30], ["365", 365], [90, 90], [7, 90], [undefined, 90], [1000, 90]]) {
      const grant = await g.createGrant({ identity: MUM, kind: "personal", scopes: ["read"], days });
      expect([days, (Date.parse(grant.expiresAt) - NOW) / DAY]).toEqual([days, want]);
      expect(grant.kind).toBe("personal");
    }
  });

  it("cleans the name it is given, and names it when it isn't", async () => {
    expect((await appGrant({ clientName: "" })).clientName).toBe("AI assistant");
    expect((await g.createGrant({ identity: MUM, kind: "personal", scopes: ["read"] })).clientName).toBe("Personal token");
    const odd = await appGrant({ clientName: "Ev\u0000il\n\nApp " + "x".repeat(100) });
    expect(odd.clientName).not.toMatch(/[\u0000-\u001f]/);
    expect(odd.clientName.startsWith("Ev il App x")).toBe(true);
    expect(odd.clientName).toHaveLength(60);
  });

  it("ends by itself on its date", async () => {
    const grant = await appGrant();
    later(90 * DAY - MIN);
    expect(await g.getGrant(grant.id)).not.toBeNull();
    later(2 * MIN);
    expect(await g.getGrant(grant.id)).toBeNull();
  });
});

describe("issueTokens and verifyToken", () => {
  it("issues a day's access token and a refresh token, kept only as hashes", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    expect(t.access_token).toMatch(/^fmgr_at_[A-Za-z0-9_-]{43}$/);
    expect(t.refresh_token).toMatch(/^fmgr_rt_[A-Za-z0-9_-]{43}$/);
    expect(t).toMatchObject({ token_type: "Bearer", expires_in: 24 * 3600, scope: "read write" });
    const all = everything();
    expect(all).not.toContain(t.access_token);
    expect(all).not.toContain(t.refresh_token);
    expect(all).toContain(g.sha256(t.access_token));
    expect(all).toContain(g.sha256(t.refresh_token));
  });

  it("verifies an access token as its grant, scopes and resource", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    const v = await g.verifyToken(t.access_token);
    expect(v.grant.id).toBe(grant.id);
    expect(v.grant.identity).toEqual(MUM);
    expect(v.scopes).toEqual(["read", "write"]);
    expect(v.resource).toBe("https://club.example.test/api/mcp");
  });

  it("may narrow the scopes, never widen them", async () => {
    const grant = await appGrant({ scopes: ["read"] });
    const wide = await g.issueTokens(grant, { scopes: ["read", "write", "admin"] });
    expect(wide.scope).toBe("read");
    expect((await g.verifyToken(wide.access_token)).scopes).toEqual(["read"]);
    const rw = await appGrant();
    const narrow = await g.issueTokens(rw, { scopes: ["read"] });
    expect(narrow.scope).toBe("read");
    expect((await g.verifyToken(narrow.access_token)).scopes).toEqual(["read"]);
  });

  it("refuses anything that isn't a live access or personal token", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    expect(await g.verifyToken(t.refresh_token)).toBeNull();
    expect(await g.verifyToken("fmgr_at_" + "A".repeat(43))).toBeNull();
    expect(await g.verifyToken(t.access_token.replace("fmgr_at_", "fmgr_pat_"))).toBeNull();
    expect(await g.verifyToken(t.access_token + "x".repeat(200))).toBeNull();
    expect(await g.verifyToken(undefined)).toBeNull();
    expect(await g.verifyToken({})).toBeNull();
  });

  it("an access token lasts a day", async () => {
    const t = await g.issueTokens(await appGrant());
    later(DAY - MIN);
    expect(await g.verifyToken(t.access_token)).not.toBeNull();
    later(2 * MIN);
    expect(await g.verifyToken(t.access_token)).toBeNull();
  });

  it("never outlives its grant", async () => {
    const grant = await appGrant();
    later(90 * DAY - 3600 * 1000);
    const t = await g.issueTokens(grant);
    expect(t.expires_in).toBe(3600);
    later(3600 * 1000 + 1000);
    expect(await g.verifyToken(t.access_token)).toBeNull();
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
  });

  it("stops working when account sign-in is turned off", async () => {
    const t = await g.issueTokens(await appGrant());
    delete process.env.AUTH_SECRET;
    expect(await g.verifyToken(t.access_token)).toBeNull();
  });

  it("notes when it was last used, at most every ten minutes", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.verifyToken(t.access_token);
    const first = (await g.getGrant(grant.id)).lastUsedAt;
    expect(first).toBe(new Date(NOW).toISOString());
    later(5 * MIN);
    await g.verifyToken(t.access_token);
    expect((await g.getGrant(grant.id)).lastUsedAt).toBe(first);
    later(6 * MIN);
    await g.verifyToken(t.access_token);
    expect((await g.getGrant(grant.id)).lastUsedAt).toBe(new Date(Date.now()).toISOString());
  });
});

describe("takeRefresh", () => {
  it("swaps a refresh token once, for its grant, app, scopes and resource", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    const rec = await g.takeRefresh(t.refresh_token);
    expect(rec).toMatchObject({ grantId: grant.id, clientId: "fmgr_c_app", scopes: ["read", "write"], resource: "https://club.example.test/api/mcp" });
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
  });

  it("refuses anything that isn't a refresh token", async () => {
    const t = await g.issueTokens(await appGrant());
    expect(await g.takeRefresh(t.access_token)).toBeNull();
    expect(await g.takeRefresh("fmgr_rt_unknown")).toBeNull();
    expect(await g.takeRefresh(null)).toBeNull();
  });

  it("gives the first answer again to a retry within ten minutes", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.takeRefresh(t.refresh_token);
    const answer = await g.issueTokens(grant);
    await g.rememberRefreshAnswer(t.refresh_token, { clientId: "fmgr_c_app", answer });
    later(9 * MIN);
    const again = await g.takeRefresh(t.refresh_token);
    expect(again).toMatchObject({ clientId: "fmgr_c_app", answer });
    expect(await g.getGrant(grant.id)).not.toBeNull();
  });

  it("a second try just past the ten minutes is refused, without ending the connection", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.takeRefresh(t.refresh_token);
    const answer = await g.issueTokens(grant);
    await g.rememberRefreshAnswer(t.refresh_token, { clientId: "fmgr_c_app", answer });
    later(10.5 * MIN);
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
    expect(await g.getGrant(grant.id)).not.toBeNull();
    expect(await g.verifyToken(answer.access_token)).not.toBeNull();
  });

  it("a used refresh token tried again after the grace window is taken for stolen: the connection ends", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.takeRefresh(t.refresh_token);
    const answer = await g.issueTokens(grant);
    await g.rememberRefreshAnswer(t.refresh_token, { clientId: "fmgr_c_app", answer });
    later(12 * MIN);
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
    expect(await g.getGrant(grant.id)).toBeNull();
    expect(await g.verifyToken(answer.access_token)).toBeNull();
    expect((await store.getMcpLog()).map((e) => e.event)).toContain("refresh token used twice: connection ended");
  });

  it("keeps a refresh's answer sealed: nothing in the database can be signed in with, and only the old token opens it", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.takeRefresh(t.refresh_token);
    const answer = await g.issueTokens(grant);
    await g.rememberRefreshAnswer(t.refresh_token, { clientId: "fmgr_c_app", answer });
    const all = everything();
    expect(all).not.toContain(answer.access_token);
    expect(all).not.toContain(answer.refresh_token);
    const kept = await store.mcpGet("rtgrace", g.sha256(t.refresh_token));
    expect(kept).toMatchObject({ clientId: "fmgr_c_app" });
    expect(kept.answer).toBeUndefined();
    expect(g.openWith(t.refresh_token, "rtgrace", kept.sealed)).toEqual(answer);
    expect(g.openWith(answer.refresh_token, "rtgrace", kept.sealed)).toBeNull();
    expect(g.openWith(t.refresh_token, "reqdone", kept.sealed)).toBeNull();
    expect(g.openWith(t.refresh_token, "rtgrace", { ...kept.sealed, ct: kept.sealed.ct.slice(0, -2) + "AA" })).toBeNull();
    expect(g.openWith(t.refresh_token, "rtgrace", null)).toBeNull();
  });

  it("two refreshes racing: the second waits for the first's answer, rather than being told to sign in again", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    expect(await g.takeRefresh(t.refresh_token)).not.toBeNull();
    // The second arrives while the first is still making its answer.
    const second = g.takeRefresh(t.refresh_token);
    await new Promise((r) => setTimeout(r, 100));
    const answer = await g.issueTokens(grant);
    await g.rememberRefreshAnswer(t.refresh_token, { clientId: "fmgr_c_app", answer });
    expect(await second).toMatchObject({ clientId: "fmgr_c_app", answer });
    expect(await g.getGrant(grant.id)).not.toBeNull();
  });

  it("a second refresh that saw the token a moment ago waits too, even before the first has noted its use", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    // The first has taken the token's record, and not yet noted it as used.
    expect(await store.mcpTake("rt", g.sha256(t.refresh_token))).not.toBeNull();
    const second = g.takeRefresh(t.refresh_token, { justSeen: true });
    await new Promise((r) => setTimeout(r, 100));
    const answer = await g.issueTokens(grant);
    await g.rememberRefreshAnswer(t.refresh_token, { clientId: "fmgr_c_app", answer });
    expect(await second).toMatchObject({ answer });
  });

  it("a second refresh racing one that was refused is refused at once, and ends nothing", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.takeRefresh(t.refresh_token);
    const second = g.takeRefresh(t.refresh_token);
    await new Promise((r) => setTimeout(r, 50));
    const started = performance.now();
    await g.refreshNotAnswered(t.refresh_token, { clientId: "fmgr_c_app" });
    expect(await second).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(await g.getGrant(grant.id)).not.toBeNull();
    // The same "no" for a retry inside the ten minutes; nothing taken for stolen.
    later(5 * MIN);
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
    expect(await g.getGrant(grant.id)).not.toBeNull();
  });

  it("a made-up refresh token, or one used long ago, is answered at once", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    let started = performance.now();
    expect(await g.takeRefresh("fmgr_rt_" + "B".repeat(43))).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
    await g.takeRefresh(t.refresh_token);
    later(MIN);
    started = performance.now();
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(await g.getGrant(grant.id)).not.toBeNull();
  });

  it("peekRefresh reads a refresh token's record without using it up", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    expect(await g.peekRefresh(t.refresh_token)).toMatchObject({ grantId: grant.id, clientId: "fmgr_c_app" });
    expect(await g.peekRefresh(t.access_token)).toBeNull();
    expect(await g.peekRefresh(null)).toBeNull();
    expect(await g.takeRefresh(t.refresh_token)).toMatchObject({ grantId: grant.id });
    expect(await g.peekRefresh(t.refresh_token)).toBeNull();
  });

  it("a refresh token lasts thirty days", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    later(30 * DAY + MIN);
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
    // Running out isn't reuse: the connection itself is untouched.
    expect(await g.getGrant(grant.id)).not.toBeNull();
  });
});

describe("one-time codes", () => {
  const record = { identity: MUM, clientId: "fmgr_c_app", redirectUri: "https://app.example/cb", codeChallenge: "c".repeat(43), resource: null, scopes: ["read"] };

  it("works once, and only for five minutes", async () => {
    const code = await g.putCode(record);
    expect(code).toMatch(/^fmgr_ac_/);
    expect(everything()).not.toContain(code);
    const rec = await g.takeCode(code);
    expect(rec).toMatchObject(record);
    expect(rec.hash).toBe(g.sha256(code));
    expect(await g.takeCode(code)).toBeNull();
    const late = await g.putCode(record);
    later(5 * MIN + 1000);
    expect(await g.takeCode(late)).toBeNull();
    expect(await g.takeCode("not-a-code")).toBeNull();
  });

  // A code used again ends the grant it made at once, with no grace (it used
  // to get the refresh token's eleven minutes, longer than a code lives, so
  // a copy raced in by someone else never ended anything).
  it("a code that made a grant, tried again, ends that grant at once", async () => {
    const grant = await appGrant();
    const code = await g.putCode(record);
    const rec = await g.takeCode(code);
    await g.codeMadeGrant(rec.hash, grant.id);
    later(2 * 1000);
    expect(await g.takeCode(code)).toBeNull();
    expect(await g.getGrant(grant.id)).toBeNull();
    expect((await store.getMcpLog()).map((e) => e.event)).toContain("code used twice: connection ended");
  });

  it("a code tried again before it made anything ends nothing", async () => {
    const grant = await appGrant();
    const code = await g.putCode(record);
    await g.takeCode(code);
    expect(await g.takeCode(code)).toBeNull();
    expect(await g.getGrant(grant.id)).not.toBeNull();
  });
});

describe("revoking", () => {
  it("revokeGrant ends a grant and every token it has", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    expect(await g.revokeGrant(grant.id)).toBe(true);
    expect(await g.getGrant(grant.id)).toBeNull();
    expect(await g.verifyToken(t.access_token)).toBeNull();
    expect(await g.listGrants(MUM)).toEqual([]);
    expect(await store.mcpIndexList("email:mum@example.com")).toEqual([]);
    expect(await g.revokeGrant(grant.id)).toBe(false);
    expect(await g.revokeGrant("no-such-grant")).toBe(false);
  });

  it("revokeToken: an access token ends only itself", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.revokeToken(t.access_token);
    expect(await g.verifyToken(t.access_token)).toBeNull();
    expect(await g.getGrant(grant.id)).not.toBeNull();
    expect(await g.takeRefresh(t.refresh_token)).not.toBeNull();
  });

  it("revokeToken: a refresh token ends its whole connection", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.revokeToken(t.refresh_token, { clientId: "fmgr_c_app" });
    expect(await g.getGrant(grant.id)).toBeNull();
    expect(await g.verifyToken(t.access_token)).toBeNull();
    expect(await g.takeRefresh(t.refresh_token)).toBeNull();
  });

  it("revokeToken: an app can't end another app's connection", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    await g.revokeToken(t.refresh_token, { clientId: "fmgr_c_other" });
    await g.revokeToken(t.access_token, { clientId: "fmgr_c_other" });
    expect(await g.getGrant(grant.id)).not.toBeNull();
    expect(await g.verifyToken(t.access_token)).not.toBeNull();
  });

  it("revokeToken ignores what it doesn't know", async () => {
    await expect(g.revokeToken("fmgr_rt_unknown")).resolves.toBeUndefined();
    await expect(g.revokeToken("something else")).resolves.toBeUndefined();
    await expect(g.revokeToken(undefined)).resolves.toBeUndefined();
  });

  // verifyToken reads the grant, then writes it back with a new lastUsedAt.
  // If the person disconnects it on /connect between that read and that
  // write, the write used to put the grant back: its tokens worked again for
  // the rest of its 90 days, and it was gone from their list on /connect, so
  // they couldn't end it. Now the write is made only over a grant that is
  // still there (lib/store.js onlyIfExists). Here the revoke is run at that
  // exact moment (as the epoch is read, after the grant was).
  it("a connection ended while one of its calls is being checked stays ended", async () => {
    const grant = await appGrant();
    const t = await g.issueTokens(grant);
    let done = false;
    hooks.beforeRead = (p) => {
      if (done || !p.endsWith("mcp.epoch.json")) return null;
      done = true;
      return g.revokeGrant(grant.id, { why: "disconnected on /connect" });
    };
    expect(await g.verifyToken(t.access_token)).toBeNull();
    hooks.beforeRead = null;
    expect(done).toBe(true);
    expect(await g.listGrants(MUM)).toEqual([]);
    expect(await g.getGrant(grant.id)).toBeNull();
    expect(await g.verifyToken(t.access_token)).toBeNull();
    expect(await g.takeRefresh(t.refresh_token)).not.toBeNull(); // the token's own record is there...
    expect(await g.getGrant(grant.id)).toBeNull();                // ...but leads nowhere
  });

  it("remembering a default team for a connection being ended doesn't bring it back", async () => {
    const { grant, token } = await g.createPersonalToken({ identity: MUM, name: "A", scopes: ["read"], days: 90 });
    let done = false;
    hooks.beforeRead = (p) => {
      if (done || !p.endsWith("mcp.epoch.json")) return null;
      done = true;
      return g.revokeGrant(grant.id, { why: "disconnected on /connect" });
    };
    expect(await g.setGrantPrefs(grant.id, { team: "u8" })).toBeNull();
    hooks.beforeRead = null;
    expect(done).toBe(true);
    expect(await g.getGrant(grant.id)).toBeNull();
    expect(await g.verifyToken(token)).toBeNull();
  });

  it("revokeAll ends every connection on the site, and later ones still work", async () => {
    const mine = await appGrant();
    const mineT = await g.issueTokens(mine);
    const { token: dadPat } = await g.createPersonalToken({ identity: DAD, name: "Dad's", scopes: ["read"], days: 30 });
    expect(await g.revokeAll(MUM)).toBe(1);
    expect(await g.getGrant(mine.id)).toBeNull();
    expect(await g.verifyToken(mineT.access_token)).toBeNull();
    expect(await g.verifyToken(dadPat)).toBeNull();
    expect(await g.listGrants(DAD)).toEqual([]);
    expect(await store.mcpIndexList("email:dad@example.com")).toEqual([]);
    const fresh = await appGrant();
    expect(fresh.epoch).toBe(1);
    const freshT = await g.issueTokens(fresh);
    expect((await g.verifyToken(freshT.access_token)).grant.id).toBe(fresh.id);
    expect(await g.revokeAll(MUM)).toBe(2);
    expect(await g.verifyToken(freshT.access_token)).toBeNull();
    expect((await store.getMcpLog()).map((e) => e.event)).toContain("every connection ended");
  });
});

describe("listGrants", () => {
  it("lists only the person's own live connections, newest first", async () => {
    const a = await appGrant();
    later(MIN);
    const { grant: b } = await g.createPersonalToken({ identity: MUM, name: "Mine", scopes: ["read"], days: 30 });
    later(MIN);
    await g.createPersonalToken({ identity: DAD, name: "Dad's", scopes: ["read"], days: 30 });
    const list = await g.listGrants(MUM);
    expect(list.map((x) => x.id)).toEqual([b.id, a.id]);
    expect((await g.listGrants({ mode: "account", email: "MUM@EXAMPLE.COM" })).map((x) => x.id)).toEqual([b.id, a.id]);
    expect((await g.listGrants(DAD)).map((x) => x.clientName)).toEqual(["Dad's"]);
    expect(await g.listGrants(null)).toEqual([]);
    expect(await g.listGrants({ mode: "account", email: "nobody@example.com" })).toEqual([]);
  });

  it("tidies out connections that have run out", async () => {
    const { grant: short } = await g.createPersonalToken({ identity: MUM, name: "Short", scopes: ["read"], days: 30 });
    const long = await appGrant();
    later(31 * DAY);
    expect((await g.listGrants(MUM)).map((x) => x.id)).toEqual([long.id]);
    expect(await store.mcpIndexList("email:mum@example.com")).toEqual([long.id]);
    expect(short.id).not.toBe(long.id);
  });
});

describe("personal tokens", () => {
  it("are shown once, kept as a hash, and work until their date", async () => {
    const { token, grant } = await g.createPersonalToken({ identity: MUM, name: "Siri shortcut", scopes: ["read", "write"], days: 30 });
    expect(token).toMatch(/^fmgr_pat_[A-Za-z0-9_-]{43}$/);
    expect(grant).toMatchObject({ kind: "personal", clientName: "Siri shortcut", scopes: ["read", "write"], clientId: null, resource: null });
    expect(everything()).not.toContain(token);
    expect(grant.patHash).toBe(g.sha256(token));
    const v = await g.verifyToken(token);
    expect(v.grant.id).toBe(grant.id);
    expect(v.scopes).toEqual(["read", "write"]);
    expect(v.resource).toBeNull();
    later(30 * DAY + MIN);
    expect(await g.verifyToken(token)).toBeNull();
  });

  it("end with their grant, on /connect or by revoking the token itself", async () => {
    const a = await g.createPersonalToken({ identity: MUM, name: "A", scopes: ["read"], days: 90 });
    await g.revokeGrant(a.grant.id);
    expect(await g.verifyToken(a.token)).toBeNull();
    expect(await store.mcpGet("pat", g.sha256(a.token))).toBeNull();
    const b = await g.createPersonalToken({ identity: MUM, name: "B", scopes: ["read"], days: 90 });
    await g.revokeToken(b.token);
    expect(await g.verifyToken(b.token)).toBeNull();
    expect(await g.getGrant(b.grant.id)).toBeNull();
  });

  it("remember a default team and role", async () => {
    const { grant } = await g.createPersonalToken({ identity: MUM, name: "A", scopes: ["read"], days: 90 });
    const saved = await g.setGrantPrefs(grant.id, { team: "u8", as: "parent", extra: "ignored" });
    expect(saved.prefs).toEqual({ team: "u8", as: "parent" });
    expect((await g.getGrant(grant.id)).prefs).toEqual({ team: "u8", as: "parent" });
    expect(await g.setGrantPrefs("no-such-grant", { team: "u8" })).toBeNull();
  });
});
