// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

// next/font only works inside a Next build: the pages need only its class names.
vi.mock("@/components/site/fonts", () => ({ FONT_VARIABLES: "fonts" }));

import SitePage from "@/components/site/SitePage";
import { SITE_PAGES } from "@/components/site/content";
import { PHONES } from "@/components/site/phones";

// The public site's pages (components/site), built from the design canvas by
// scripts/public-site/convert.mjs. The canvas is the source of the words.
afterEach(cleanup);

// jsdom draws nothing, so has no scrolling: the phones' opening scroll
// (components/site/PhoneScroll.jsx) and an Ask question's scroll to its phone.
Element.prototype.scrollTo = function () {};
Element.prototype.scrollIntoView = function () {};

const DESIGN = path.resolve(__dirname, "../design/public-site-2026-12");
const FILES = { overview: "Main", clubs: "Club", teams: "Team", coaches: "Coach", managers: "Manager", parents: "Parent", players: "Player" };
const OFF = {}; const ON = { SHOW_PRICING: "1" };
const show = (page, { host = "www.footballmgr.au", env = OFF } = {}) => render(<SitePage page={page} host={host} env={env} />);
const squash = (s) => s.replace(/\s+/g, "");

// The words a page shows, without its phones (their own demo data) and the
// parts the canvas fills in as it runs (lists and the form's other states).
function canvasWords(file, priced) {
  const doc = new DOMParser().parseFromString(fs.readFileSync(path.join(DESIGN, file + ".dc.html"), "utf8"), "text/html");
  const root = doc.querySelector(".fm-root");
  root.querySelectorAll(`dc-import, sc-for, sc-if[value*="sent"]:not([value*="notSent"]), sc-if[value*="hasErr"], ${priced ? ".p-off" : ".p-on"}`).forEach((e) => e.remove());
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
      const ok = routes.has(href) || /^#[a-z-]+$/.test(href) || href.startsWith("mailto:?") || href.startsWith("https://wa.me/?text=");
      expect(ok, href).toBe(true);
      if (href.startsWith("#") && href !== "#top") expect(container.querySelector(href), href).toBeTruthy();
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

  it("shows its phones as their opening screens, which can't be tapped yet", () => {
    const { container } = show(page);
    const phones = container.querySelectorAll(".fm-phone-host");
    expect(phones.length).toBeGreaterThan(0);
    for (const p of phones) {
      expect(Object.hasOwn(PHONES, p.dataset.phone)).toBe(true);
      expect(p.hasAttribute("inert")).toBe(true);
      expect(p.querySelector(".fm-phone, figure")).toBeTruthy();
    }
  });
});

describe("the register form", () => {
  const overview = SITE_PAGES.find((p) => p.key === "overview");
  const clubs = SITE_PAGES.find((p) => p.key === "clubs");

  it("starts on the page's own role and team count", () => {
    let form = show(overview).container.querySelector(".fm-form");
    expect([...form.querySelectorAll(".fm-chip.on")].map((b) => b.textContent)).toEqual(["Coach", "1"]);
    cleanup();
    form = show(clubs).container.querySelector(".fm-form");
    expect([...form.querySelectorAll(".fm-chip.on")].map((b) => b.textContent)).toEqual(["Club admin", "6 or more"]);
  });

  it("asks for an email, then says you're on the list, and starts again for another", () => {
    const form = show(clubs).container.querySelector(".fm-form");
    const f = within(form);
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    expect(f.getByRole("alert").textContent).toBe("Add your email address so we can reach you.");
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    expect(f.queryByRole("alert")).toBeNull();
    fireEvent.click(f.getByRole("button", { name: "Coach" }));
    expect(f.getByRole("button", { name: "Coach" }).getAttribute("aria-pressed")).toBe("true");
    expect(f.getByRole("button", { name: "Club admin" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    expect(f.getByRole("status").textContent).toContain("You're on the list");
    fireEvent.click(f.getByRole("button", { name: "Register another club" }));
    expect(f.getByLabelText("Email").value).toBe("");
  });

  it("sends nothing anywhere yet", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("no fetch"); });
    const f = within(show(overview).container.querySelector(".fm-form"));
    fireEvent.change(f.getByLabelText("Email"), { target: { value: "sam@example.com" } });
    fireEvent.click(f.getByRole("button", { name: "Register interest" }));
    expect(f.getByRole("status")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("the page's other taps", () => {
  it("an Ask question shows as picked", () => {
    const { container } = show(SITE_PAGES.find((p) => p.key === "parents"));
    const q = container.querySelector(".fm-q");
    fireEvent.click(q);
    expect(q.className).toMatch(/\bon\b/);
  });

  it("the Teams page's kit picker takes a colour and a name", () => {
    const { container } = show(SITE_PAGES.find((p) => p.key === "teams"));
    fireEvent.click(screen.getByRole("button", { name: "Green" }));
    expect(container.querySelector(".fm-swatch.on").getAttribute("aria-label")).toBe("Green");
    const name = screen.getByLabelText("Try it with your team's name");
    fireEvent.change(name, { target: { value: "Southbank United U11" } });
    expect(name.value).toBe("Southbank United U11");
  });
});
