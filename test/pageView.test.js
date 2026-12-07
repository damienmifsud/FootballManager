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

  it("leaving a page clears its view, but never a newer page's, even for the same team in the same hat", () => {
    const first = pv.setPageView({ team: "a", role: "coach" });
    const second = pv.setPageView({ team: "b", role: "coach" });
    pv.clearPageView(first);
    expect(pv.getPageView()).toEqual({ team: "b", role: "coach" });
    // /league replaced by / for the same team and hat: the league page's leaving keeps the hub's view.
    const hub = pv.setPageView({ team: "b", role: "coach" });
    pv.clearPageView(second);
    expect(pv.getPageView()).toEqual({ team: "b", role: "coach" });
    pv.clearPageView(hub);
    expect(pv.getPageView()).toBe(null);
    pv.clearPageView(null); // no token: nothing happens
    expect(pv.getPageView()).toBe(null);
  });

  it("names a given view's headers (headersFor), whatever the page's view is now", () => {
    expect(pv.headersFor({ team: "u9 kangaroos/white", role: "coach" })).toEqual({ "X-Page-Team": "u9%20kangaroos%2Fwhite", "X-Page-Role": "coach" });
    expect(pv.headersFor({ team: "a", viewingAs: true })).toEqual({ "X-Page-Team": "a", "X-Page-Viewing-As": "1" });
    expect(pv.headersFor({ team: "a", role: "" })).toEqual({ "X-Page-Team": "a" });
    expect(pv.headersFor({ role: "coach" })).toEqual({});
    expect(pv.headersFor(null)).toEqual({});
    expect(pv.headersFor(undefined)).toEqual({});
  });

  it("a request given headers taken earlier sends those, not the page's view as it is now; {} names nothing", async () => {
    const earlier = pv.headersFor({ team: "a", role: "coach" });
    pv.setPageView({ team: "b", role: "coach" }); // another page since
    await pv.apiFetch("/api/team-settings", { method: "POST", headers: { "Content-Type": "application/json" } }, earlier);
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/json", "X-Page-Team": "a", "X-Page-Role": "coach" });
    await pv.apiFetch("/api/team-settings", { method: "POST" }, {});
    expect(fetchMock.mock.calls[1][1]).toEqual({ method: "POST" });
    // Not given (undefined): the page's view as it is now.
    await pv.apiFetch("/api/team-settings", { method: "POST" }, undefined);
    expect(fetchMock.mock.calls[2][1].headers).toEqual({ "X-Page-Team": "b", "X-Page-Role": "coach" });
  });

  it("names the team an answer from /api/data is for, decoded, or nothing", () => {
    const answer = (h) => ({ headers: new Headers(h) });
    expect(pv.answerTeam(answer({ "X-Team-Slug": "u9%20kangaroos%2Fwhite" }))).toBe("u9 kangaroos/white");
    expect(pv.answerTeam(answer({ "X-Team-Slug": "a" }))).toBe("a");
    expect(pv.answerTeam(answer({}))).toBe(null);
    expect(pv.answerTeam(answer({ "X-Team-Slug": "%E0%A4%A" }))).toBe(null);
    expect(pv.answerTeam({})).toBe(null);
  });
});
