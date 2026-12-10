// @vitest-environment jsdom
// A save the hub sends after an await can go once the hub has been left: a
// client-side Back to the league page for another of the coach's teams, say,
// whose page view is that team's by then. Every request the hub and its parts
// make names the hub's own team and hat, as the hub was opened, so such a save
// still goes to the hub's team: the server takes the team a request names.
// next/dynamic is the App Router's own, as in HubIdentity.test.jsx.
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/dynamic", async () => {
  const mod = await import("next/dist/shared/lib/app-dynamic.js");
  return { default: typeof mod.default === "function" ? mod.default : mod };
});
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
// A photo is made smaller before it is saved: held here until the test lets it go.
const photo = { release: null };
vi.mock("@/lib/clientImage", () => ({ downscaleImage: vi.fn(() => new Promise((r) => { photo.release = r; })) }));

import DashboardHost from "@/components/DashboardHost";
import LeaguePage from "@/components/LeaguePage";
import { getPageView } from "@/lib/pageView";
import { applySquadChanges } from "@/lib/competitions";

const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const teamB = (more = {}) => ({
  team: { name: "Bravo FC", division: "Div", ageGroup: "U9", coachPin: "", headCoach: "C", assistantCoach: "D" },
  players: [{ id: "pb1", name: "Bella Brown", number: 1, position: "MID" }, { id: "pb2", name: "Bo Black", number: 2, position: "DEF" }],
  fixtures: [{ id: "fb1", status: "upcoming", dateISO: iso(3), time: "09:00", opponent: "Wests", homeAway: "H", venue: "Park", availability: {} }],
  sessions: [], isSample: false, ...more
});
// A coach of two teams, signed in: the league page is team A's, the hub team B's.
const coach = { role: "coach", playerIds: [], playerNames: [] };
const meB = {
  mode: "account", email: "c@x.test", admin: false, clubAdmin: false, teamSlug: "team-b", teamName: "Bravo FC", ...coach, hats: [coach],
  teams: [{ teamSlug: "team-a", teamName: "Alpha FC", hats: [coach], mine: true }, { teamSlug: "team-b", teamName: "Bravo FC", hats: [coach], mine: true }],
  canSwitch: true, memberships: []
};
const LEAGUE_A = { team: "team-a", role: "coach" };
const HUB_B = { team: "team-b", role: "coach" };
const answer = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", ...headers } });
const never = () => new Promise(() => {});

let calls; // every request: method, url, the team and hat it names, its body
let route; // the test's own answers, before the defaults below
beforeEach(() => {
  calls = [];
  route = () => undefined;
  photo.release = null;
  vi.stubGlobal("fetch", vi.fn((url, init = {}) => {
    const method = init.method || "GET";
    const h = init.headers || {};
    calls.push({ method, url: String(url), team: h["X-Page-Team"], role: h["X-Page-Role"], body: init.body ? JSON.parse(init.body) : undefined });
    const own = route(String(url), method);
    if (own) return own;
    if (url === "/api/data" && method === "GET") return Promise.resolve(answer(teamB(), { "X-Team-Slug": "team-b" }));
    if (url === "/api/data" && method === "POST") return Promise.resolve(answer({ ok: true }));
    if (url === "/api/me") return Promise.resolve(answer(meB));
    // The league page's own requests: never answered.
    if (/^\/api\/(league|feedinfo|sync)/.test(String(url))) return never();
    return Promise.resolve(new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } }));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const sent = (method, url) => calls.filter((c) => c.method === method && c.url === url);
const nav = async (label) => fireEvent.click(within(await screen.findByRole("navigation", {}, { timeout: 4000 })).getByText(label));

// The league page for team A, then its back arrow to the hub for team B; the
// hub's own requests are made once it has loaded.
async function hubFromLeague() {
  const page = render(<LeaguePage view={LEAGUE_A} />);
  page.rerender(<DashboardHost view={HUB_B} />);
  await screen.findByRole("button", { name: "Viewing as" }, { timeout: 4000 });
  expect(getPageView()).toEqual(HUB_B);
  return page;
}
// Back: the league page for team A again, whose view is the page's by then.
function back(page) {
  page.rerender(<LeaguePage view={LEAGUE_A} />);
  expect(getPageView()).toEqual(LEAGUE_A);
}

describe("a save the hub sends after it has been left by Back", () => {
  it("a player's photo, made smaller while Back is pressed, is saved for the hub's team", async () => {
    const page = await hubFromLeague();
    await nav("Squad");
    fireEvent.click(await screen.findByText("Bella Brown"));
    const input = await waitFor(() => { const el = document.querySelector(".ph-photo-btn input[type=file]"); if (!el) throw new Error("no photo button yet"); return el; });
    fireEvent.change(input, { target: { files: [new File(["x"], "p.png", { type: "image/png" })] } });
    await waitFor(() => expect(photo.release).toBeTypeOf("function"));
    back(page);
    photo.release("data:image/png;base64,AAAA");
    await waitFor(() => expect(sent("POST", "/api/data")).toHaveLength(1));
    const [save] = sent("POST", "/api/data");
    expect([save.team, save.role]).toEqual(["team-b", "coach"]);
    expect(save.body.team.name).toBe("Bravo FC");
    expect(save.body.players[0].photo).toBe("data:image/png;base64,AAAA");
  });

  it("the sample a team with no document starts from is saved for the hub's team when its read answers after Back", async () => {
    let read;
    route = (url, method) => (url === "/api/data" && method === "GET"
      ? new Promise((r) => { read = () => r(answer(null, { "X-Team-Slug": "team-b" })); })
      : url === "/api/me" ? never() : undefined);
    const page = render(<LeaguePage view={LEAGUE_A} />);
    page.rerender(<DashboardHost view={HUB_B} />);
    await waitFor(() => expect(read).toBeTypeOf("function"), { timeout: 4000 });
    expect(sent("GET", "/api/data").map((c) => c.team)).toEqual(["team-b"]);
    back(page);
    read(); // team B has no document yet
    await waitFor(() => expect(sent("POST", "/api/data")).toHaveLength(1));
    const [save] = sent("POST", "/api/data");
    expect([save.team, save.role]).toEqual(["team-b", "coach"]);
    expect(save.body.isSample).toBe(true);
    // The read's quiet sync goes once it has answered, so after Back too.
    expect(sent("GET", "/api/sync?ifStale=1").map((c) => [c.team, c.role])).toEqual([["team-b", "coach"]]);
  });

  it("a competition squad pick waiting behind one still out goes to the hub's team when it is sent after Back", async () => {
    // Asked by a part of the hub (the squads card in Team settings): each
    // pick waits for the one before it to answer.
    let first;
    route = (url, method) => {
      if (url === "/api/competition-squad" && method === "GET") return Promise.resolve(answer({ competitions: [{ id: "cprem", name: "Premier" }] }));
      if (url === "/api/competition-squad" && method === "POST") {
        // Everyone off puts both in; Bella's switch then takes her out.
        return sent("POST", url).length === 1
          ? new Promise((r) => { first = () => r(answer({ ok: true, playerIds: ["pb1", "pb2"], onTeam: ["pb1", "pb2"] })); })
          : Promise.resolve(answer({ ok: true, playerIds: ["pb2"], onTeam: ["pb1", "pb2"] }));
      }
      return undefined;
    };
    const page = await hubFromLeague();
    fireEvent.click(screen.getByRole("button", { name: "Viewing as" }));
    fireEvent.click(await screen.findByText("Team settings"));
    // Every group down the page, as the tests below look across them.
    fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
    fireEvent.click(await screen.findByRole("switch", { name: "Everyone is in the Premier squad" }));
    await waitFor(() => expect(first).toBeTypeOf("function"));
    fireEvent.click(await screen.findByRole("switch", { name: "Bella Brown is in the Premier squad" }));
    expect(sent("POST", "/api/competition-squad")).toHaveLength(1); // waits its turn
    back(page);
    first();
    await waitFor(() => expect(sent("POST", "/api/competition-squad")).toHaveLength(2));
    const [, pick] = sent("POST", "/api/competition-squad");
    expect(pick.body).toEqual({ comp: "cprem", changes: [{ player: "pb1", in: false }] });
    expect([pick.team, pick.role]).toEqual(["team-b", "coach"]);
  });

  it("a hub left and opened again while a squad save is out joins it: the coach's last switch is what is stored", async () => {
    // The server's squads, each save's switches put over them as the route does.
    const squads = {};
    let first;
    const store = (body) => {
      const { playerIds } = applySquadChanges(squads[body.comp], body.changes, teamB().players);
      if (playerIds === null) delete squads[body.comp]; else squads[body.comp] = playerIds;
      return answer({ ok: true, comp: body.comp, playerIds, onTeam: ["pb1", "pb2"] });
    };
    route = (url, method) => {
      if (url === "/api/data" && method === "GET") return Promise.resolve(answer(teamB({ competitionSquads: { ...squads } }), { "X-Team-Slug": "team-b" }));
      if (url === "/api/competition-squad" && method === "GET") return Promise.resolve(answer({ competitions: [{ id: "cprem", name: "Premier" }] }));
      if (url === "/api/competition-squad" && method === "POST") {
        const body = calls.at(-1).body;
        return sent("POST", url).length === 1
          ? new Promise((r) => { first = () => r(store(body)); })
          : Promise.resolve(store(body));
      }
      return undefined;
    };
    const settings = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Viewing as" }));
      fireEvent.click(await screen.findByText("Team settings"));
      // Every group down the page, as the tests below look across them.
      fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
    };
    const bella = () => screen.findByRole("switch", { name: "Bella Brown is in the Premier squad" });
    const page = await hubFromLeague();
    await settings();
    fireEvent.click(await screen.findByRole("switch", { name: "Everyone is in the Premier squad" }));
    await waitFor(() => expect(first).toBeTypeOf("function"));
    fireEvent.click(await bella()); // Bella off, waiting its turn
    back(page);
    page.rerender(<DashboardHost view={HUB_B} />);
    await screen.findByRole("button", { name: "Viewing as" }, { timeout: 4000 });
    await settings();
    // The hub opened again shows the coach's switches, though its document was read without them.
    expect((await bella()).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(await bella()); // Bella back on
    expect(sent("POST", "/api/competition-squad")).toHaveLength(1); // waits behind the save still out
    first();
    await waitFor(() => expect(sent("POST", "/api/competition-squad")).toHaveLength(2));
    await waitFor(() => expect(squads).toEqual({ cprem: ["pb1", "pb2"] }));
    expect(sent("POST", "/api/competition-squad")[1].body.changes).toEqual([{ player: "pb1", in: false }, { player: "pb1", in: true }]);
    await waitFor(async () => expect((await bella()).getAttribute("aria-checked")).toBe("true"));
  });

  it("what was said about a squad save answered before the hub was left is not said again on the hub opened again", async () => {
    route = (url, method) => {
      if (url === "/api/competition-squad" && method === "GET") return Promise.resolve(answer({ competitions: [{ id: "cprem", name: "Premier" }] }));
      if (url === "/api/competition-squad" && method === "POST") return Promise.resolve(new Response("{}", { status: 500, headers: { "Content-Type": "application/json" } }));
      return undefined;
    };
    const settings = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Viewing as" }));
      fireEvent.click(await screen.findByText("Team settings"));
      // Every group down the page, as the tests below look across them.
      fireEvent.click(within(screen.getByRole("group", { name: "Team settings sections" })).getByRole("button", { name: "All" }));
    };
    const page = await hubFromLeague();
    await settings();
    fireEvent.click(await screen.findByRole("switch", { name: "Everyone is in the Premier squad" }));
    await screen.findByRole("alert");
    back(page);
    page.rerender(<DashboardHost view={HUB_B} />);
    await screen.findByRole("button", { name: "Viewing as" }, { timeout: 4000 });
    await settings();
    await screen.findByRole("switch", { name: "Everyone is in the Premier squad" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an import's season, written once its sessions are saved, goes to the hub's team when that save answers after Back", async () => {
    // Asked by a part of the hub (the import sheet), not the hub itself. The
    // sessions are saved as Add is tapped, before Back can be pressed: only
    // the season, written once that save has answered, can go after Back.
    const Y = new Date().getFullYear() + 1;
    let saved;
    route = (url, method) => {
      if (url === "/api/data" && method === "GET") return Promise.resolve(answer(teamB({ fixtures: [] }), { "X-Team-Slug": "team-b" }));
      if (url === "/api/data" && method === "POST") return new Promise((r) => { saved = () => r(answer({ ok: true })); });
      if (url === "/api/team-settings") return Promise.resolve(answer({ team: { season: calls.at(-1).body.season } }));
      return undefined;
    };
    const page = await hubFromLeague();
    await nav("Calendar");
    fireEvent.click(await screen.findByText("Import training"));
    fireEvent.change(await screen.findByLabelText("Training list"), { target: { value: `10/02/${Y}, 16:30, 17:30, Home Ground\n17/02/${Y}, 16:30, 17:30, Home Ground` } });
    expect(screen.getByRole("switch", { name: "Extend the season to fit" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(document.querySelector(".sheet .btn"));
    const [docSave] = sent("POST", "/api/data"); // sent as Add is tapped
    expect(docSave.body.sessions.map((s) => s.dateISO)).toEqual([`${Y}-02-10`, `${Y}-02-17`]);
    await waitFor(() => expect(saved).toBeTypeOf("function"));
    back(page);
    saved();
    await waitFor(() => expect(sent("POST", "/api/team-settings")).toHaveLength(1));
    expect(sent("POST", "/api/data")).toHaveLength(1);
    const [season] = sent("POST", "/api/team-settings");
    expect([season.team, season.role]).toEqual(["team-b", "coach"]);
    expect(season.body.season.endISO).toBe(`${Y}-02-17`);
  });
});
