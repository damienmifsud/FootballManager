// @vitest-environment jsdom
// The hub's "who's responding" (team-code mode) is read while the dashboard
// first renders. A hub brought back by Back or Forward from the league page
// renders in the same pass as its host, once the dashboard's code has loaded,
// before the host has set its own page view: the league page's, for another
// team, is still the page view then. The hub must read its own team's.
// next/dynamic is the App Router's own (what `next build` gives the app), so
// the dashboard renders in the same pass as its host once loaded, as it does
// in the browser.
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/dynamic", async () => {
  const mod = await import("next/dist/shared/lib/app-dynamic.js");
  return { default: typeof mod.default === "function" ? mod.default : mod };
});
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

import DashboardHost from "@/components/DashboardHost";
import LeaguePage from "@/components/LeaguePage";

const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const teamB = {
  team: { name: "Bravo FC", division: "Div", ageGroup: "U9", coachPin: "", headCoach: "C", assistantCoach: "D" },
  players: [{ id: "pb1", name: "Bella Brown", number: 1, position: "MID" }, { id: "pb2", name: "Bo Black", number: 2, position: "DEF" }],
  fixtures: [{ id: "fb1", status: "upcoming", dateISO: iso(3), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Park", availability: {} }],
  sessions: [], isSample: false
};
const who = (pid, label) => encodeURIComponent(JSON.stringify({ kind: "parent", pid, label }));
const jsonAnswer = (body, headers = {}) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", ...headers } }));

beforeEach(() => {
  // A device that has used both teams' codes; another tab chose team B since.
  document.cookie = "team_slug=team-b; path=/";
  document.cookie = `whoami_team-a=${who("pa1", "Alice Adams")}; path=/`;
  document.cookie = `whoami_team-b=${who("pb1", "Bella Brown")}; path=/`;
  vi.stubGlobal("fetch", vi.fn((url, init = {}) => {
    if (url === "/api/data" && (init.method || "GET") === "GET") return jsonAnswer(teamB, { "X-Team-Slug": "team-b" });
    if (url === "/api/me") return jsonAnswer({ mode: "code" });
    if (String(url).startsWith("/api/league") || String(url).startsWith("/api/feedinfo")) return new Promise(() => {}); // the league page's own: never answered
    return Promise.resolve(new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } }));
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter(Boolean).forEach((k) => { document.cookie = `${k}=; path=/; max-age=0`; });
});

// Who the hub's Viewing-as sheet says is responding.
async function responding() {
  fireEvent.click(await screen.findByRole("button", { name: "Viewing as" }, { timeout: 4000 }));
  const text = (await screen.findByText(/Responding as|Sign in to respond/)).textContent;
  fireEvent.click(document.querySelector(".ov")); // close the sheet
  return text;
}

describe("the hub after the league page for another team", () => {
  it("says who's responding for its own team, also when Back and Forward bring it back", async () => {
    const { rerender } = render(<LeaguePage view={{ team: "team-a" }} />); // the league page for A
    rerender(<DashboardHost view={{ team: "team-b" }} />); // its back arrow: the hub for B
    expect(await responding()).toBe("Responding as Bella Brown");
    rerender(<LeaguePage view={{ team: "team-a" }} />); // Back: the league page for A
    rerender(<DashboardHost view={{ team: "team-b" }} />); // Forward: the hub for B, its code loaded
    expect(await responding()).toBe("Responding as Bella Brown");
  });
});
