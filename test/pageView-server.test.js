import { describe, it, expect } from "vitest";

// On the server lib/pageView.js is one module for every request, so a page's
// view is never kept there: DashboardHost renders on the server too.
describe("lib/pageView on the server", () => {
  it("keeps no view, so no request on the server could carry another person's", async () => {
    const pv = await import("@/lib/pageView");
    expect(typeof window).toBe("undefined");
    pv.setPageView({ team: "a", role: "coach" });
    expect(pv.getPageView()).toBe(null);
    expect(pv.pageHeaders()).toEqual({});
  });
});
