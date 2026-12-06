// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// lib/pageView.js: the team, hat and view-as a team's page was opened with,
// named on every request the page makes (lib/viewer.js reads the headers).
let pv, fetchMock;
beforeEach(async () => {
  vi.resetModules();
  pv = await import("@/lib/pageView");
  fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("lib/pageView", () => {
  it("names nothing until a page sets its view, and requests go as before", async () => {
    expect(pv.getPageView()).toBe(null);
    expect(pv.pageHeaders()).toEqual({});
    const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };
    await pv.apiFetch("/api/data", init);
    expect(fetchMock).toHaveBeenCalledWith("/api/data", init);
  });

  it("names the page's team (URI-encoded), hat and view-as on every request through apiFetch", async () => {
    pv.setPageView({ team: "u9 kangaroos/white", role: "parent", viewingAs: true });
    expect(pv.pageHeaders()).toEqual({ "X-Page-Team": "u9%20kangaroos%2Fwhite", "X-Page-Role": "parent", "X-Page-Viewing-As": "1" });
    await pv.apiFetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(fetchMock.mock.calls[0][1]).toEqual({
      method: "POST", body: "{}",
      headers: { "Content-Type": "application/json", "X-Page-Team": "u9%20kangaroos%2Fwhite", "X-Page-Role": "parent", "X-Page-Viewing-As": "1" }
    });
    await pv.apiFetch("/api/me");
    expect(fetchMock.mock.calls[1][1].headers).toEqual(pv.pageHeaders());
  });

  it("a header the caller set itself stays, in a plain object or a Headers", async () => {
    pv.setPageView({ team: "a", role: "coach" });
    await pv.apiFetch("/api/x", { headers: { "X-Page-Team": "mine" } });
    expect(fetchMock.mock.calls[0][1].headers["X-Page-Team"]).toBe("mine");
    await pv.apiFetch("/api/x", { headers: new Headers({ "x-page-team": "mine" }) });
    const h = fetchMock.mock.calls[1][1].headers;
    expect([h.get("X-Page-Team"), h.get("X-Page-Role")]).toEqual(["mine", "coach"]);
  });

  it("a view without a team names nothing; only what's there is named", () => {
    for (const bad of [null, undefined, {}, { team: "" }, { team: 7, role: "coach" }]) {
      pv.setPageView(bad);
      expect(pv.pageHeaders()).toEqual({});
    }
    pv.setPageView({ team: "a" }); // team-code mode: no hats
    expect(pv.pageHeaders()).toEqual({ "X-Page-Team": "a" });
  });

  it("leaving a page clears its view, but never a newer page's", () => {
    const first = { team: "a", role: "coach" }, second = { team: "b", role: "coach" };
    pv.setPageView(first);
    pv.setPageView(second);
    pv.clearPageView(first);
    expect(pv.getPageView()).toEqual(second);
    pv.clearPageView(second);
    expect(pv.getPageView()).toBe(null);
  });
});
