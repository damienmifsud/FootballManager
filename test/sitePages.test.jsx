// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";

// next/font only works inside a Next build: the pages need only its class names.
vi.mock("@/components/site/fonts", () => ({ FONT_VARIABLES: "fonts" }));

import SitePage from "@/components/site/SitePage";
import { SITE_PAGES } from "@/components/site/content";

// The public site's pages (components/site), built from the design canvas by
// scripts/public-site/convert.mjs. The canvas is the source of the words.
afterEach(cleanup);

// jsdom draws nothing, so has no scrolling: the phones scroll to where they
// open, and an Ask question scrolls to its phone.
Element.prototype.scrollTo = function () {};
Element.prototype.scrollIntoView = function () {};

const DESIGN = path.resolve(__dirname, "../design/public-site-2026-12");
const FILES = { overview: "Main", clubs: "Club", teams: "Team", coaches: "Coach", managers: "Manager", parents: "Parent", players: "Player" };
const OFF = {}; const ON = { SHOW_PRICING: "1" };
const show = (page, { host = "www.footballmgr.au", env = OFF } = {}) => render(<SitePage page={page} host={host} env={env} />);
const squash = (s) => s.replace(/\s+/g, "");

// The words a page shows, without its phones (their own demo data) and the
// parts the canvas fills in as it runs (lists and the form's other states:
// the team search's results, a team or club picked, a team described). Of
// the headlines the canvas offers, the page has the one it is set to.
function canvasWords(file, priced) {
  const doc = new DOMParser().parseFromString(fs.readFileSync(path.join(DESIGN, file + ".dc.html"), "utf8"), "text/html");
  const root = doc.querySelector(".fm-root");
  const hls = [...root.querySelectorAll(".fm-hl")];
  if (hls.length) {
    const { headline } = JSON.parse(doc.querySelector("script[data-props]").getAttribute("data-props"));
    hls.forEach((e, i) => { if (i !== headline.options.indexOf(headline.default)) e.remove(); });
  }
  root.querySelectorAll(`dc-import, sc-for, sc-if[value*="sent"]:not([value*="notSent"]), sc-if[value*="hasErr"], ${priced ? ".p-off" : ".p-on"}`).forEach((e) => e.remove());
  root.querySelectorAll(`sc-if[value*="typing"], sc-if[value*="picked"], sc-if[value*="manual"]`).forEach((e) => e.remove());
  return squash(root.textContent);
}
function pageWords(container) {
  const root = container.querySelector(".fm-root").cloneNode(true);
  root.querySelectorAll(".fm-phone-host, .fm-q, .fm-chip, .fm-swatch").forEach((e) => e.remove());
  return squash(root.textContent);
}

describe.each(SITE_PAGES.map((p) => [p.key, p]))("the %s page", (key, page) => {
  it("has the canvas's words, word for word, with prices off and with them on", () => {
    for (const [env, priced] of [[OFF, false], [ON, true]]) {
      const { container } = show(page, { env });
      expect(pageWords(container), priced ? "priced" : "coming soon").toBe(canvasWords(FILES[key], priced));
      cleanup();
    }
  });

  it("leaves the prices out of the page until SHOW_PRICING=1", () => {
    const off = show(page).container;
    expect(off.querySelector(".fm-root").className).toMatch(/\bpricing-off\b/);
    for (const el of off.querySelectorAll(".p-on")) {
      expect(el.hidden).toBe(true);
      expect(el.textContent).toBe("");
    }
    expect(off.textContent).not.toMatch(/A\$99|A\$8\.25|30 days/);
    cleanup();
    const on = show(page, { env: ON }).container;
    expect(on.querySelector(".fm-root").className).toMatch(/\bpricing-on\b/);
    for (const el of on.querySelectorAll(".p-off")) expect(el.textContent).toBe("");
  });

  it("links only to its own site's pages, its sections, sign-in and the ways to tell a coach", () => {
    const { container } = show(page);
    const routes = new Set(["/", "/login", ...SITE_PAGES.filter((p) => p.route).map((p) => p.route)]);
    for (const a of container.querySelectorAll("a")) {
      const href = a.getAttribute("href");
      const [route, anchor] = href.split("#");
      const ok = routes.has(href) || /^#[a-z-]+$/.test(href) || href.startsWith("mailto:?") || href.startsWith("https://wa.me/?text=")
        || (routes.has(route) && /^[a-z-]+$/.test(anchor || ""));
      expect(ok, href).toBe(true);
      if (href.startsWith("#") && href !== "#top") expect(container.querySelector(href), href).toBeTruthy();
      // A section of another page: that page has it.
      if (route && anchor) {
        const other = SITE_PAGES.find((p) => (p.route || "/") === route);
        const there = render(<SitePage page={other} host="www.footballmgr.au" env={OFF} />);
        expect(there.container.querySelector("#" + anchor), href).toBeTruthy();
        there.unmount();
      }
    }
    expect(container.innerHTML).not.toMatch(/\.dc\.html|"\.\/assets|\{\{|footballmgr\.au\/login|_blob|sc-interp|data-dc-tpl/);
  });

  it("links back to the overview where it is: \"/\" on the main site, /welcome on any other address", () => {
    const back = (container) => [...container.querySelectorAll("a")].map((a) => a.getAttribute("href")).filter((h) => h === "/" || h === "/welcome");
    if (key === "overview") return;
    expect(back(show(page).container).every((h) => h === "/")).toBe(true);
    cleanup();
    const elsewhere = back(show(page, { host: "olympicfc.footballmgr.au" }).container);
    expect(elsewhere.length).toBeGreaterThan(0);
    expect(elsewhere.every((h) => h === "/welcome")).toBe(true);
  });

  it("shows the canvas's phones, working: they can be tapped", () => {
    const { container } = show(page);
    const phones = container.querySelectorAll(".fm-phone-host");
    expect(phones.length).toBe(fs.readFileSync(path.join(DESIGN, FILES[key] + ".dc.html"), "utf8").match(/<dc-import /g).length);
    for (const p of phones) {
      expect(["App", "Planner", "WhosIn", "Ratings", "MyTeams"]).toContain(p.dataset.phone);
      expect(p.closest("[inert]")).toBeNull();
      expect(p.querySelector("figure.fm-phone button")).toBeTruthy();
    }
  });
});

describe("the register form", () => {
  const overview = SITE_PAGES.find((p) => p.key === "overview");
  const clubs = SITE_PAGES.find((p) => p.key === "clubs");
  // The site's answer to an entry, as /api/register-interest gives it, and
  // to a search, as /api/find-team gives it.
  let answer, found;
  const sent = () => fetch.mock.calls.filter(([url]) => url === "/api/register-interest");
  beforeEach(() => {
    answer = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    found = () => [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => (String(url).startsWith("/api/find-team")
      ? { ok: true, status: 200, json: async () => ({ results: found(new URL(url, "https://x").searchParams) }) }
      : answer()));
  });
  afterEach(() => vi.restoreAllMocks());

  it("starts on the page's own role and team count", () => {
    let form = show(overview).container.querySelector(".fm-form");
    expect([...form.querySelectorAll(".fm-chip.on")].map((b) => b.textContent)).toEqual(["Coach", "1"]);
    cleanup();
    form = show(clubs).container.querySelector(".fm-form");
    expect([...form.querySelectorAll(".fm-chip.on")].map((b) => b.textContent)).toEqual(["Club admin", "6 or more"]);
  });

  it("asks for an email, then sends the entry with the page it came from, says you're on the list, and starts again for another", async () => {
    const form = show(clubs).container.querySelector(".fm-form");
    const f = within(form);
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    expect(f.getByRole("alert").textContent).toBe("Add your email address so we can reach you.");
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.change(f.getByLabelText("Your name"), { target: { value: " Sam Walker " } });
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com " } });
    fireEvent.change(f.getByLabelText("Find your club"), { target: { value: "Southbank United" } });
    fireEvent.click(f.getByRole("button", { name: "Not listed? Use \u201cSouthbank United\u201d" }));
    expect(f.getByText("Not found on Squadi")).toBeTruthy();
    expect(f.queryByRole("alert")).toBeNull();
    fireEvent.click(f.getByRole("button", { name: "Coach" }));
    expect(f.getByRole("button", { name: "Coach" }).getAttribute("aria-pressed")).toBe("true");
    expect(f.getByRole("button", { name: "Club admin" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(f.getByRole("status").textContent).toContain("You're on the list"));
    expect(sent()).toHaveLength(1);
    const [url, init] = sent()[0];
    expect([url, init.method, init.headers["Content-Type"]]).toEqual(["/api/register-interest", "POST", "application/json"]);
    expect(JSON.parse(init.body)).toEqual({
      name: "Sam Walker", email: "sam@example.com", club: "Southbank United", role: "Coach", teams: "6 or more", page: "clubs",
      team: { found: false, club: "Southbank United", clubListed: false }
    });
    fireEvent.click(f.getByRole("button", { name: "Register another club" }));
    expect(f.getByLabelText("Email").value).toBe("");
  });

  it("says so when the entry didn't go, keeps what was typed, and sends it when tried again", async () => {
    const f = within(show(overview).container.querySelector(".fm-form"));
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    answer = () => ({ ok: false, status: 503, json: async () => ({ error: "not kept" }) });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(f.getByRole("alert").textContent).toBe("That didn't go through. Check your connection and try again."));
    expect(f.queryByRole("status")).toBeNull();
    expect(f.getByLabelText("Email").value).toBe("sam@example.com");

    fetch.mockImplementationOnce(async () => { throw new TypeError("offline"); });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(f.getByRole("alert").textContent).toBe("That didn't go through. Check your connection and try again."));

    answer = () => ({ ok: false, status: 429, json: async () => ({ error: "too many" }) });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(f.getByRole("alert").textContent).toBe("That's a lot of tries in a row. Please wait a few minutes, then try again."));

    answer = () => ({ ok: false, status: 400, json: async () => ({ error: "email" }) });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(f.getByRole("alert").textContent).toBe("Add your email address so we can reach you."));

    answer = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(f.getByRole("status").textContent).toContain("You're on the list"));
    expect(JSON.parse(fetch.mock.calls.at(-1)[1].body)).toMatchObject({ email: "sam@example.com", role: "Coach", teams: "1", page: "overview" });
  });

  it("finds a team in the synced draws, and sends it with the entry", async () => {
    found = (q) => (q.get("kind") === "team" && /u9/i.test(q.get("q"))
      ? [{ name: "Olympic FC U9 Reds", club: "Olympic FC", age: "U9", gender: "", olympic: true },
        { name: "Lions FC U9 Girls Blue", club: "Lions FC", age: "U9", gender: "Girls", olympic: false }]
      : []);
    const f = within(show(overview).container.querySelector(".fm-form"));
    const search = f.getByLabelText("Find your team");
    fireEvent.change(search, { target: { value: "o" } });
    expect(f.queryByRole("button", { name: /Can't find your team/ })).toBeNull();
    fireEvent.change(search, { target: { value: "lions u9" } });
    await waitFor(() => expect(f.getByRole("button", { name: /Lions FC U9 Girls Blue/ })).toBeTruthy());
    const searched = fetch.mock.calls.filter(([url]) => String(url).startsWith("/api/find-team"));
    expect(searched.map(([url]) => url)).toEqual(["/api/find-team?kind=team&q=lions%20u9"]);
    expect(f.getByRole("button", { name: /Lions FC U9 Girls Blue/ }).textContent).toContain("U9 · Girls");
    expect(f.getByRole("button", { name: /Lions FC U9 Girls Blue/ }).querySelector(".fm-find-ini").textContent).toBe("L");
    expect(f.getByRole("button", { name: /Olympic FC U9 Reds/ }).querySelector("img.fm-find-crest")).toBeTruthy();
    fireEvent.click(f.getByRole("button", { name: /Lions FC U9 Girls Blue/ }));
    expect(f.getByText("Your team")).toBeTruthy();
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(JSON.parse(sent()[0][1].body)).toMatchObject({
      club: "Lions FC", team: { found: true, name: "Lions FC U9 Girls Blue", club: "Lions FC", age: "U9", gender: "Girls" }
    });
  });

  it("says when no team matches, and takes one described instead: its club, age group, boys or girls and division", async () => {
    found = (q) => (q.get("kind") === "club" && /sea/i.test(q.get("q")) ? [{ name: "Seaside FC", olympic: false }] : []);
    const f = within(show(overview).container.querySelector(".fm-form"));
    fireEvent.change(f.getByLabelText("Find your team"), { target: { value: "seaside u10" } });
    await waitFor(() => expect(f.getByRole("status").textContent).toBe("No team matches that. Try just your club's name."));
    fireEvent.click(f.getByRole("button", { name: "Can't find your team? Tell us about it" }));
    fireEvent.change(f.getByLabelText("Your club"), { target: { value: "seasi" } });
    await waitFor(() => expect(f.getByRole("button", { name: /^Seaside FC$/ })).toBeTruthy());
    fireEvent.click(f.getByRole("button", { name: /^Seaside FC$/ }));
    expect(f.getByText("From Squadi")).toBeTruthy();
    for (const chip of ["U10", "Girls", "Not sure"]) fireEvent.click(f.getByRole("button", { name: chip }));
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(JSON.parse(sent()[0][1].body)).toMatchObject({
      club: "Seaside FC", team: { found: false, club: "Seaside FC", clubListed: true, age: "U10", gender: "Girls", division: "Not sure" }
    });
    await waitFor(() => expect(f.getByRole("status").textContent).toContain("You're on the list"));
    fireEvent.click(f.getByRole("button", { name: /^Register another/ }));
    expect(f.getByLabelText("Find your team").value).toBe("");
  });

  it("sends only the way showing: a club picked and left behind never goes", async () => {
    found = (q) => (q.get("kind") === "club" ? [{ name: "Lions FC", olympic: false }]
      : [{ name: "Olympic FC U9 Reds", club: "Olympic FC", age: "U9", gender: "", olympic: true }]);
    const f = within(show(overview).container.querySelector(".fm-form"));
    const toManual = async () => {
      fireEvent.change(f.getByLabelText("Find your team"), { target: { value: "zz" } });
      await waitFor(() => expect(f.getByRole("button", { name: "Can't find your team? Tell us about it" })).toBeTruthy());
      fireEvent.click(f.getByRole("button", { name: "Can't find your team? Tell us about it" }));
      fireEvent.change(f.getByLabelText("Your club"), { target: { value: "lions" } });
      await waitFor(() => expect(f.getByRole("button", { name: /^Lions FC$/ })).toBeTruthy());
      fireEvent.click(f.getByRole("button", { name: /^Lions FC$/ }));
      fireEvent.click(f.getByRole("button", { name: "U10" }));
      fireEvent.click(f.getByRole("button", { name: "Search for your team instead" }));
    };
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    // left for a team found: the team's club, not the one left behind
    await toManual();
    fireEvent.change(f.getByLabelText("Find your team"), { target: { value: "olympic u9" } });
    await waitFor(() => expect(f.getByRole("button", { name: /Olympic FC U9 Reds/ })).toBeTruthy());
    fireEvent.click(f.getByRole("button", { name: /Olympic FC U9 Reds/ }));
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(JSON.parse(sent()[0][1].body)).toMatchObject({ club: "Olympic FC", team: { found: true, club: "Olympic FC" } });
    // left for a search not finished: no team, no club
    await waitFor(() => expect(f.getByRole("status").textContent).toContain("You're on the list"));
    fireEvent.click(f.getByRole("button", { name: /^Register another/ }));
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    await toManual();
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    const body = JSON.parse(sent()[1][1].body);
    expect([body.club, body.team]).toEqual(["", null]);
  });

  it("never says no team matches when the search itself failed", async () => {
    const f = within(show(overview).container.querySelector(".fm-form"));
    fetch.mockImplementation(async (url) => (String(url).startsWith("/api/find-team") ? { ok: false, status: 503, json: async () => ({ error: "unavailable" }) } : answer()));
    fireEvent.change(f.getByLabelText("Find your team"), { target: { value: "olympic" } });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(f.queryByText("No team matches that. Try just your club's name.")).toBeNull();
    expect(f.getByRole("button", { name: "Can't find your team? Tell us about it" })).toBeTruthy();
    fetch.mockImplementation(async () => { throw new TypeError("offline"); });
    fireEvent.change(f.getByLabelText("Find your team"), { target: { value: "olympic u9" } });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(f.queryByText("No team matches that. Try just your club's name.")).toBeNull();
  });

  it("sends an entry once, however many times the button is tapped while it's on its way", async () => {
    let arrive;
    answer = () => new Promise((resolve) => { arrive = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true }) }); });
    const f = within(show(overview).container.querySelector(".fm-form"));
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    const button = f.getByRole("button", { name: "Register interest" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(arrive).toBeTypeOf("function"));
    expect(fetch).toHaveBeenCalledTimes(1);
    arrive();
    await waitFor(() => expect(f.getByRole("status").textContent).toContain("You're on the list"));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("the page's other taps", () => {
  it("an Ask question shows as picked, and the phone beside it answers it", async () => {
    const { container } = show(SITE_PAGES.find((p) => p.key === "parents"));
    const q = container.querySelector(".fm-q");
    fireEvent.click(q);
    expect(q.className).toMatch(/\bon\b/);
    const phone = container.querySelector("#ask-phone");
    await waitFor(() => expect(phone.textContent).toContain(q.textContent), { timeout: 3000 });
  });

  it("the Teams page's kit picker takes a colour and a name", () => {
    const { container } = show(SITE_PAGES.find((p) => p.key === "teams"));
    fireEvent.click(screen.getByRole("button", { name: "Green" }));
    expect(container.querySelector(".fm-swatch.on").getAttribute("aria-label")).toBe("Green");
    const name = screen.getByLabelText("Try it with your team's name");
    fireEvent.change(name, { target: { value: "Southbank United U11" } });
    expect(name.value).toBe("Southbank United U11");
    // and the phone beside it wears them
    const phone = container.querySelector('.fm-phone-host[data-phone="App"]');
    expect(phone.textContent).toContain("Southbank United U11");
    expect(phone.innerHTML).toMatch(/#17703D/i);
  });
});

describe("the phones", () => {
  it("Who's in: a coach marks a player In, then Nudge writes the reminder for the group", () => {
    const { container } = show(SITE_PAGES.find((p) => p.key === "managers"));
    const phone = container.querySelector('.fm-phone-host[data-phone="WhosIn"]');
    const p = within(phone);
    const tiles = () => [...phone.querySelectorAll(".wi-tile .v")].map((t) => t.textContent);
    expect(tiles()).toEqual(["7", "1", "2"]);
    fireEvent.click(phone.querySelector(".av-seg button.in.fm-pulse"));
    expect(tiles()).toEqual(["8", "1", "1"]);
    expect(p.getByRole("status").textContent).toMatch(/'s in for Saturday$/);
    fireEvent.click(p.getByRole("button", { name: /^Nudge the 1 who hasn't replied$/ }));
    expect(phone.querySelector(".fm-copied").textContent).toContain("Still need In or Out from Zara.");
    fireEvent.click(p.getByRole("button", { name: "Start again" }));
    expect(tiles()).toEqual(["7", "1", "2"]);
  });

  it("each keeps its own state: two of the same phone on a page don't move together", () => {
    const { container } = show(SITE_PAGES.find((p) => p.key === "coaches"));
    const planners = container.querySelectorAll('.fm-phone-host[data-phone="Planner"]');
    expect(planners.length).toBeGreaterThan(1);
    const other = planners[1].innerHTML;
    const btn = [...planners[0].querySelectorAll(".fm-screen button")].find((b) => !/Back/.test(b.getAttribute("aria-label") || ""));
    fireEvent.click(btn);
    expect(planners[1].innerHTML).toBe(other);
  });
});
