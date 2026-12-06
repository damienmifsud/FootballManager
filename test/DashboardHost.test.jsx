// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { StrictMode, useEffect } from "react";
import { render, cleanup } from "@testing-library/react";

// components/DashboardHost.jsx sets the view the page was opened with
// (lib/pageView.js) for every request the dashboard makes. The dashboard asks
// for its team in its own effects, which run before its parent's, so the view
// must already be set by then: on the first mount, on React's strict-mode
// remount, and when one page replaces another opened for the same team in
// the same hat (the leaving page's cleanup must not wipe it). The dashboard
// here is a stand-in that notes the view each time its effect runs, as the
// real one's load does.
const { seen } = vi.hoisted(() => ({ seen: [] }));
vi.mock("next/dynamic", async () => {
  const { getPageView } = await import("@/lib/pageView");
  return {
    default: () => function DashboardStandIn({ view }) {
      useEffect(() => { seen.push({ asked: getPageView(), view }); }, []);
      return null;
    }
  };
});
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));
import DashboardHost from "@/components/DashboardHost";
import LeaguePage from "@/components/LeaguePage";
import { getPageView } from "@/lib/pageView";

const VIEW = { team: "u9-white", role: "coach" };
afterEach(() => { cleanup(); seen.length = 0; vi.unstubAllGlobals(); });

describe("DashboardHost", () => {
  it("the dashboard's first requests already carry the view", () => {
    render(<DashboardHost view={VIEW} />);
    expect(seen.map((s) => s.asked)).toEqual([VIEW]);
    expect(getPageView()).toEqual(VIEW);
  });

  it("and again on React's strict-mode remount", () => {
    render(<StrictMode><DashboardHost view={VIEW} /></StrictMode>);
    expect(seen.length).toBe(2);
    expect(seen.map((s) => s.asked)).toEqual([VIEW, VIEW]);
    expect(getPageView()).toEqual(VIEW);
  });

  it("a page replacing another opened for the same team in the same hat keeps its view", () => {
    const { rerender } = render(<DashboardHost key="league" view={VIEW} />);
    rerender(<DashboardHost key="hub" view={{ ...VIEW }} />);
    expect(seen.map((s) => s.asked)).toEqual([VIEW, VIEW]);
    expect(getPageView()).toEqual(VIEW);
  });

  it("a page replacing another for a different team asks with its own", () => {
    const { rerender } = render(<DashboardHost key="a" view={VIEW} />);
    rerender(<DashboardHost key="b" view={{ team: "u10-blue", role: "parent" }} />);
    expect(seen.map((s) => s.asked)).toEqual([VIEW, { team: "u10-blue", role: "parent" }]);
  });

  it("the league page and the hub, for the same team in the same hat, in turn (Back and Forward): the hub asks with its view", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {}))); // the league page's own requests never answer
    const { rerender } = render(<LeaguePage view={VIEW} />);
    expect(getPageView()).toEqual(VIEW);
    rerender(<DashboardHost view={{ ...VIEW }} />);
    rerender(<LeaguePage view={{ ...VIEW }} />);
    expect(getPageView()).toEqual(VIEW);
    rerender(<DashboardHost view={{ ...VIEW }} />);
    expect(seen.map((s) => s.asked)).toEqual([VIEW, VIEW]);
    expect(getPageView()).toEqual(VIEW);
  });

  it("leaving lets go of the view, and a page with none sets none", () => {
    render(<DashboardHost view={VIEW} />);
    cleanup();
    expect(getPageView()).toBeNull();
    render(<DashboardHost />);
    expect(seen.at(-1).asked).toBeNull();
  });
});
