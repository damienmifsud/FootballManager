// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The browser's storage shim reads the team's document and, without waiting,
// sets off the two fixture syncs: Squadi's on the server, then a Dribl draw's
// here in the browser. One after the other, because both write the document.
const syncDribl = vi.fn();
vi.mock("@/lib/driblSync", () => ({ syncDribl: (...a) => syncDribl(...a) }));

const json = (ok, status, body) => ({ ok, status, json: async () => body });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("clientStorage get", () => {
  let storage, releaseSync, order;
  beforeEach(async () => {
    order = [];
    syncDribl.mockReset();
    syncDribl.mockImplementation(async () => { order.push("dribl"); return { skipped: "no dribl draws" }; });
    const held = new Promise((r) => { releaseSync = r; });
    global.fetch = vi.fn(async (url) => {
      const u = String(url);
      if (u === "/api/data") return json(true, 200, { team: { name: "U9" }, fixtures: [] });
      if (u === "/api/sync?ifStale=1") { order.push("squadi asked"); await held; order.push("squadi answered"); return json(true, 200, { ok: true }); }
      throw new Error("unexpected fetch " + u);
    });
    vi.resetModules();
    storage = (await import("@/lib/clientStorage")).default;
  });
  afterEach(() => { delete global.fetch; });

  it("returns the document without waiting for either sync", async () => {
    const got = await storage.get("k", true);
    expect(JSON.parse(got.value)).toEqual({ team: { name: "U9" }, fixtures: [] });
    expect(order).toEqual(["squadi asked"]); // still unanswered, and the read is done
    releaseSync();
  });

  it("passes on the team the server names for the document, and none when it names none", async () => {
    const plain = global.fetch;
    global.fetch = vi.fn(async (url, opts) => (String(url) === "/api/data"
      ? { ...json(true, 200, { team: { name: "U9" } }), headers: new Headers({ "X-Team-Slug": "u9-blue" }) }
      : plain(url, opts)));
    expect(await storage.get("k", true)).toEqual({ value: JSON.stringify({ team: { name: "U9" } }), shared: true, team: "u9-blue" });
    global.fetch = plain; // no X-Team-Slug at all
    expect(await storage.get("k", true)).toEqual({ value: JSON.stringify({ team: { name: "U9" }, fixtures: [] }), shared: true });
    releaseSync();
  });

  it("names the team decoded, and for a team with no document yet too, so the page can check it's its own", async () => {
    const plain = global.fetch;
    let body = { team: { name: "U9" } };
    global.fetch = vi.fn(async (url, opts) => (String(url) === "/api/data"
      ? { ...json(true, 200, body), headers: new Headers({ "X-Team-Slug": "u9%20blue" }) }
      : plain(url, opts)));
    expect((await storage.get("k", true)).team).toBe("u9 blue");
    body = null;
    expect(await storage.get("k", true)).toEqual({ value: null, team: "u9 blue" });
    global.fetch = vi.fn(async (url, opts) => (String(url) === "/api/data" ? json(true, 200, null) : plain(url, opts)));
    expect(await storage.get("k", true)).toBe(null); // no document, and no team named: as before
    releaseSync();
  });

  it("asks Squadi's sync first and starts the Dribl one only once it has answered", async () => {
    await storage.get("k", true);
    await tick();
    expect(order).toEqual(["squadi asked"]);
    expect(syncDribl).not.toHaveBeenCalled();
    releaseSync();
    await vi.waitFor(() => expect(order).toEqual(["squadi asked", "squadi answered", "dribl"]));
    // The quiet sync: never forced, so the server's 15-minute throttle decides.
    // (It names the page the read was for, here none given.)
    expect(syncDribl).toHaveBeenCalledTimes(1);
    expect(syncDribl.mock.calls[0][0]).toEqual({ named: undefined });
  });

  it("a Squadi sync that cannot be reached does not stop the Dribl one, and nothing is thrown", async () => {
    global.fetch.mockImplementation(async (url) => {
      if (String(url) === "/api/data") return json(true, 200, { fixtures: [] });
      throw new TypeError("Failed to fetch");
    });
    await expect(storage.get("k", true)).resolves.toBeTruthy();
    await vi.waitFor(() => expect(syncDribl).toHaveBeenCalledTimes(1));
  });

  it("a Dribl sync that fails is nobody's problem: the read stands and nothing is left unhandled", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    syncDribl.mockImplementation(async () => { throw new Error("Dribl responded 503"); });
    releaseSync();
    await expect(storage.get("k", true)).resolves.toBeTruthy();
    await vi.waitFor(() => expect(syncDribl).toHaveBeenCalledTimes(1));
    await tick(); await tick();
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("a read that fails sets off no sync at all", async () => {
    global.fetch.mockImplementation(async () => json(false, 500, { error: "boom" }));
    await expect(storage.get("k", true)).rejects.toThrow("boom");
    await tick();
    expect(syncDribl).not.toHaveBeenCalled();
    expect(global.fetch.mock.calls.map((c) => c[0])).toEqual(["/api/data"]);
  });
});

// A team's page names the team and hat it was opened with on every request
// (lib/pageView.js), so its saves go to that team whatever another tab has
// since done to the team_slug and act_as cookies.
describe("clientStorage: the page's own team", () => {
  let storage, pageView;
  beforeEach(async () => {
    syncDribl.mockReset();
    syncDribl.mockResolvedValue({ skipped: "no dribl draws" });
    global.fetch = vi.fn(async (url) => (String(url) === "/api/data" ? json(true, 200, { team: { name: "U9" } }) : json(true, 200, { ok: true })));
    vi.resetModules();
    pageView = await import("@/lib/pageView");
    storage = (await import("@/lib/clientStorage")).default;
  });
  afterEach(() => {
    delete global.fetch;
    document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter(Boolean).forEach((k) => { document.cookie = `${k}=; path=/; max-age=0`; });
  });
  const named = (call) => call[1]?.headers || {};

  it("reads, saves and syncs name the page's team and hat", async () => {
    pageView.setPageView({ team: "u9-white", role: "coach" });
    await storage.get("k", true);
    await storage.set("k", JSON.stringify({ team: { name: "U9" } }));
    await tick();
    const calls = global.fetch.mock.calls;
    expect(calls.map((c) => c[0])).toEqual(expect.arrayContaining(["/api/data", "/api/sync?ifStale=1"]));
    for (const c of calls) expect(named(c), c[0]).toMatchObject({ "X-Page-Team": "u9-white", "X-Page-Role": "coach" });
    const save = calls.find((c) => c[1]?.method === "POST");
    expect(named(save)["Content-Type"]).toBe("application/json");
  });

  it("headers a page gives for itself are named over the page view as it is by then: the read, its syncs and the save", async () => {
    pageView.setPageView({ team: "a", role: "parent" }); // the page open by now: another team's, in another hat
    const own = pageView.headersFor({ team: "b", role: "coach" }); // the hub's, for B, as it was opened
    await storage.get("k", true, own);
    await storage.set("k", "{}", true, own);
    await tick();
    const calls = global.fetch.mock.calls;
    expect(calls.map((c) => c[0])).toEqual(expect.arrayContaining(["/api/data", "/api/sync?ifStale=1"]));
    for (const c of calls) expect(named(c), c[0]).toMatchObject({ "X-Page-Team": "b", "X-Page-Role": "coach" });
    expect(syncDribl).toHaveBeenCalledWith({ named: own });
  });

  it("names nothing on a page that set no view, as before", async () => {
    await storage.set("k", "{}");
    // The page that saved, for the save guard (lib/saveGuard.js), and no team or hat.
    expect(global.fetch).toHaveBeenCalledWith("/api/data", { method: "POST", headers: { "Content-Type": "application/json" }, body: expect.stringMatching(/^\{"_rev":0,"_page":"p[a-z0-9]+"\}$/) });
  });

  it("a refused read carries the server's words and status, for the page to show", async () => {
    global.fetch.mockImplementation(async () => json(false, 403, { error: "This page is for a team or role you can't use now. Reload the page." }));
    await expect(storage.get("k", true)).rejects.toMatchObject({ status: 403, message: "This page is for a team or role you can't use now. Reload the page." });
  });

  it("who's responding is kept for the page's team, even once another tab has chosen another", () => {
    pageView.setPageView({ team: "a", role: "parent" });
    document.cookie = "team_slug=a; path=/";
    window.identitySet({ kind: "parent", playerId: "p1" });
    expect(document.cookie).toMatch(/whoami_a=/);
    document.cookie = "team_slug=b; path=/"; // another tab opened team B
    expect(window.identityGet()).toEqual({ kind: "parent", playerId: "p1" });
    window.identitySet({ kind: "parent", playerId: "p2" });
    expect(document.cookie).not.toMatch(/whoami_b=/);
    pageView.setPageView(null); // a page with no team of its own: the cookie's, as before
    expect(window.identityGet()).toBe(null);
  });

  it("a team the page names counts as its own, over a view still left by the page before it", () => {
    const who = (playerId) => encodeURIComponent(JSON.stringify({ kind: "parent", playerId }));
    pageView.setPageView({ team: "a", role: "parent" }); // the page being left, for team A
    document.cookie = "team_slug=b; path=/";
    document.cookie = `whoami_a=${who("pa")}; path=/`;
    document.cookie = `whoami_b=${who("pb")}; path=/`;
    expect(window.identityGet("b")).toEqual({ kind: "parent", playerId: "pb" });
    window.identitySet({ kind: "parent", playerId: "pb2" }, "b");
    expect(window.identityGet("b")).toEqual({ kind: "parent", playerId: "pb2" });
    expect(window.identityGet()).toEqual({ kind: "parent", playerId: "pa" }); // A's, untouched
  });
});

// lib/saveGuard.js: a save names the page that made it, says the number the
// document was saved as, and a save the server refuses as out of date
// throws with `stale`, so the dashboard loads the team again.
describe("clientStorage set", () => {
  let storage, sent;
  beforeEach(async () => {
    sent = [];
    vi.resetModules();
    storage = (await import("@/lib/clientStorage")).default;
  });
  afterEach(() => { delete global.fetch; });

  it("names this page on every save, the same page each time, and passes on the number", async () => {
    global.fetch = vi.fn(async (url, opts) => { sent.push(JSON.parse(opts.body)); return json(true, 200, { ok: true, rev: 7 }); });
    expect(await storage.set("k", JSON.stringify({ team: { name: "U9" }, _rev: 6 }), true)).toEqual({ ok: true, rev: 7 });
    await storage.set("k", { team: { name: "U9" } }, true);
    expect(sent[0]).toMatchObject({ team: { name: "U9" }, _rev: 6 });
    expect(sent[0]._page).toMatch(/^p[a-z0-9]+$/);
    expect(sent[1]._page).toBe(sent[0]._page);
  });

  it("a save refused as out of date throws with stale and the server's words", async () => {
    global.fetch = vi.fn(async () => json(false, 412, { error: "Someone else changed this team", stale: true }));
    await expect(storage.set("k", "{}", true)).rejects.toMatchObject({ stale: true, message: "Someone else changed this team" });
  });

  it("any other refusal is not stale", async () => {
    global.fetch = vi.fn(async () => json(false, 500, { error: "boom" }));
    const e = await storage.set("k", "{}", true).catch((x) => x);
    expect(e.message).toBe("boom");
    expect(e.stale).toBeUndefined();
  });
});
