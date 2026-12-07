// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

// next/font only works inside a Next build: the page needs only its class names.
vi.mock("@/components/site/fonts", () => ({ FONT_VARIABLES: "fonts" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));
vi.mock("next-auth/react", () => ({ signIn() {}, signOut() {} }));

import SignInPage from "@/components/site/SignInPage";
import Icon from "@/components/site/Icon";
import { DCLogic } from "@/components/site/dcLogic";
import { signInSite } from "@/lib/signInSite";

// The sign-in page against the design canvas's two artboards, element by
// element: Login.dc.html ("Sign in") and LoginClub.dc.html ("Sign in at
// olympicfc.footballmgr.au"). Each artboard is run with its own script, in each
// state its "screen" setting and its taps reach, and the page is brought to the
// same state the way a person would. Their markup, classes and words must
// match, with the canvas's links mapped as scripts/public-site/convert.mjs maps
// them, and its crest as lib/clubs.js's (the same crest, larger). The canvas's
// side is what its runtime draws, not only its template: the words it fills in
// each sit in a span, which its stylesheet styles on the club's row.
afterEach(cleanup);

const DESIGN = path.resolve(__dirname, "../design/public-site-2026-12");
const DEV_HOST = "team-dashboard-dev.onrender.com";
const EMAIL = "mum@a.com";
const CREST = "./assets/80634a4635d7f8283cf106c4d2b42a9c.png";
const PROVIDERS = { google: { id: "google" }, "microsoft-entra-id": { id: "microsoft-entra-id" }, resend: { id: "resend" } };
const FOR = { "Club.dc.html": "/for/clubs", "Team.dc.html": "/for/teams", "Coach.dc.html": "/for/coaches", "Manager.dc.html": "/for/managers", "Parent.dc.html": "/for/parents", "Player.dc.html": "/for/players" };

beforeEach(() => {
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => PROVIDERS }));
});

function artboard(file) {
  const doc = new DOMParser().parseFromString(fs.readFileSync(path.join(DESIGN, file), "utf8"), "text/html");
  const script = doc.querySelector("script[data-dc-script]");
  const Component = new Function("DCLogic", script.textContent + "\nreturn Component;")(DCLogic);
  return { doc, Component, settings: JSON.parse(script.getAttribute("data-props")) };
}
const BOARDS = { "Login.dc.html": artboard("Login.dc.html"), "LoginClub.dc.html": artboard("LoginClub.dc.html") };

// The addresses: each artboard where it shows, and where its links go there.
const VARIANTS = [
  { name: "Login.dc.html at www.footballmgr.au", file: "Login.dc.html", host: "www.footballmgr.au", env: {}, main: "/" },
  { name: "Login.dc.html at an address that isn't a club's (the development site)", file: "Login.dc.html", host: DEV_HOST, env: { APP_ENV: "development" }, main: "/welcome" },
  { name: "LoginClub.dc.html at olympicfc.footballmgr.au", file: "LoginClub.dc.html", host: "olympicfc.footballmgr.au", env: {}, main: "https://www.footballmgr.au/", login: "https://www.footballmgr.au/login" },
  { name: "LoginClub.dc.html on the development site with SITE_CLUB=olympic-fc", file: "LoginClub.dc.html", host: DEV_HOST, env: { APP_ENV: "development", SITE_CLUB: "olympic-fc" }, main: "/welcome", login: "/login" }
];

// The card's states: the canvas's "screen" setting and state, and the same on the page.
const STATES = [
  { name: "sign in", canvas: { screen: "sign in" }, page: {} },
  { name: "sign in, an email typed", canvas: { screen: "sign in", state: { loginEmail: EMAIL } }, page: { type: EMAIL } },
  { name: "sign in, the club list open", picker: true, canvas: { screen: "sign in", state: { clubOpen: true } }, page: { open: true } },
  { name: "sign in, Olympic FC picked, an email typed", picker: true, canvas: { screen: "sign in", club: "Olympic FC", state: { loginEmail: EMAIL } }, page: { pick: true, type: EMAIL } },
  { name: "check your email", canvas: { screen: "check your email", state: { loginEmail: EMAIL } }, page: { type: EMAIL, send: true } },
  { name: "check your email, with Olympic FC picked", picker: true, canvas: { screen: "check your email", state: { club: "olympic", loginEmail: EMAIL } }, page: { pick: true, type: EMAIL, send: true } },
  { name: "link expired", canvas: { screen: "link expired" }, page: { error: "expired" } },
  { name: "no team for this email", canvas: { screen: "no team for this email", state: { loginEmail: EMAIL } }, page: { screen: "noteam", email: EMAIL } }
];

// The canvas's values in a state: its own script, run as the canvas runs it.
function canvasValues(file, { screen: shown, club = "none", state = {} }) {
  const { Component } = BOARDS[file];
  const logic = new Component({ highlight: "gold", stripes: "on", club, screen: shown });
  logic.state = { ...state };
  return logic.renderVals();
}
const lookup = (vals, ref) => ref.split(".").reduce((o, k) => (o == null ? undefined : o[k]), vals);
const tpl = (s) => s.match(/^\{\{\s*([\w.]+)\s*\}\}$/)[1];
// An attribute's {{ }}: the value, written in.
const fill = (s, vals) => s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, ref) => String(lookup(vals, ref) ?? ""));
// Text's {{ }}, as the canvas's runtime draws it (_runtime/support.js): each
// value in a <span> of its own, which the canvas's stylesheet can style (its
// class, "sc-interp", is the runtime's own and styled only in its editor).
// No value draws nothing, and an empty one an empty span, which shows nothing,
// so the page leaves it out.
const fillText = (s, vals) => s.split(/\{\{\s*([\w.]+)\s*\}\}/g).flatMap((part, i) => {
  if (i % 2 === 0) return [part];
  const v = lookup(vals, part);
  return v == null || typeof v === "boolean" || v === "" ? [] : [node("span", {}, [String(v)])];
});

// One shape for both: an element is { tag, attrs, children }, text a string.
function node(tag, attrs, children) {
  const out = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") out[k] = v.split(/\s+/).filter((c) => c && c !== "fonts").sort().join(" ");
    else if (k === "style") out[k] = v.split(";").map((d) => d.trim()).filter(Boolean).map((d) => d.slice(0, d.indexOf(":")).trim() + ":" + d.slice(d.indexOf(":") + 1).trim()).join(";");
    else out[k] = v;
  }
  // Whitespace as it shows: runs of it are one space, and none at either end of an element.
  const kids = [];
  for (const c of children) {
    if (typeof c === "string" && typeof kids[kids.length - 1] === "string") kids[kids.length - 1] += c;
    else kids.push(c);
  }
  const text = kids.map((c) => (typeof c === "string" ? c.replace(/\s+/g, " ") : c));
  if (typeof text[0] === "string") text[0] = text[0].trimStart();
  if (typeof text[text.length - 1] === "string") text[text.length - 1] = text[text.length - 1].trimEnd();
  return { tag, attrs: out, children: text.filter((c) => c !== "" && c !== " ") };
}

function fromCanvas(el, vals, map) {
  const out = [];
  for (const n of el.childNodes) {
    if (n.nodeType === 3) { out.push(...fillText(n.nodeValue, vals)); continue; }
    if (n.nodeType !== 1) continue;
    if (n.localName === "sc-if") {
      if (lookup(vals, tpl(n.getAttribute("value")))) out.push(...fromCanvas(n, vals, map));
      continue;
    }
    if (n.localName === "x-import") {
      expect(n.getAttribute("component-from-global-scope")).toMatch(/\.Icon$/);
      out.push(...iconNodes(n.getAttribute("name"), Number(n.getAttribute("size"))));
      continue;
    }
    const attrs = {};
    for (const { name, value } of n.attributes) {
      if (/^on/.test(name) || name.startsWith("hint-")) continue; // its taps, and its editor's notes
      const v = fill(value, vals);
      attrs[name] = name === "href" ? map.href(v) : name === "src" ? map.src(v) : v;
    }
    out.push(node(n.localName, attrs, fromCanvas(n, vals, map)));
  }
  return out;
}

// What the page adds for the people using it, none of which changes the look:
// the email button can't be pressed until it's ready, the club list says
// whether it's open, and the team code's field takes the keyboard.
const PAGE_ONLY = new Set(["disabled", "aria-expanded", "autofocus"]);
function fromPage(el) {
  const out = [];
  for (const n of el.childNodes) {
    if (n.nodeType === 3) { out.push(n.nodeValue); continue; }
    if (n.nodeType !== 1) continue;
    const attrs = {};
    for (const { name, value } of n.attributes) if (!PAGE_ONLY.has(name)) attrs[name] = value;
    out.push(node(n.localName, attrs, fromPage(n)));
  }
  return out;
}

// The design system's icon, which the canvas imports, as components/site/Icon.jsx draws it.
function iconNodes(name, size) {
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(<Icon name={name} size={size} />);
  expect(box.children.length, "icon " + name).toBe(1);
  return fromPage(box);
}

const print = (nodes, indent = "") => nodes.map((n) => (typeof n === "string"
  ? indent + JSON.stringify(n)
  : indent + "<" + n.tag + Object.entries(n.attrs).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ` ${k}=${JSON.stringify(v)}`).join("") + ">"
    + (n.children.length ? "\n" + print(n.children, indent + "  ") : ""))).join("\n");

// The canvas's links and upload, where they go on the page (convert.mjs's mapping).
function mapping(v) {
  return {
    href(h) {
      if (h.startsWith("#")) return h;
      const [file, frag] = h.split("#");
      const to = file === "Main.dc.html" ? v.main : file === "Login.dc.html" ? v.login : FOR[file];
      if (!to) throw new Error("a canvas link with nowhere to go: " + h);
      return to + (frag ? "#" + frag : "");
    },
    src(s) {
      if (s !== CREST) throw new Error("an unknown upload: " + s);
      return "/crests/olympic-fc.png";
    }
  };
}

function canvasMarkup(v, state) {
  const vals = canvasValues(v.file, state.canvas);
  const root = BOARDS[v.file].doc.querySelector(".fm-root");
  return print(fromCanvas({ childNodes: [root] }, vals, mapping(v)));
}

async function pageMarkup(v, state) {
  const { screen: shown, email, error, open, pick, type, send } = state.page;
  const { container } = render(<SignInPage host={v.host} env={v.env} screen={shown} email={email} error={error} />);
  if (!shown) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  if (open || pick) fireEvent.click(screen.getByRole("button", { name: "Choose your club (optional)" }));
  if (pick) fireEvent.click(screen.getByRole("button", { name: /^Olympic FC/ }));
  if (type) fireEvent.change(screen.getByLabelText("Your email"), { target: { value: type } });
  if (send) fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
  return print(fromPage({ childNodes: [container.querySelector(".fm-root")] }));
}

describe.each(VARIANTS.map((v) => [v.name, v]))("%s", (_, v) => {
  const states = STATES.filter((s) => !s.picker || v.file === "Login.dc.html");

  it.each(states.map((s) => [s.name, s]))("%s: the canvas's markup, classes and words", async (__, state) => {
    const want = canvasMarkup(v, state);
    // a canvas state that draws nothing would prove nothing
    expect(want).toMatch(/fm-si-card/);
    expect(await pageMarkup(v, state)).toBe(want);
  });

  it("has the artboard's title", () => {
    expect(signInSite({ host: v.host, env: v.env }).title).toBe(BOARDS[v.file].doc.title);
  });
});

describe("the artboards", () => {
  it("have the four screens the page shows, and the canvas's Login has the clubs the picker lists", () => {
    for (const file of Object.keys(BOARDS)) {
      expect(BOARDS[file].settings.screen.options, file).toEqual(["sign in", "check your email", "link expired", "no team for this email"]);
      expect(new Set(STATES.map((s) => s.canvas.screen))).toEqual(new Set(BOARDS[file].settings.screen.options));
    }
    expect(BOARDS["Login.dc.html"].settings.club.options).toEqual(["none", "Olympic FC"]);
    expect(BOARDS["LoginClub.dc.html"].settings.club).toBeUndefined();
  });

  it("fill the window below the footer in its green, as the page does", () => {
    for (const { doc } of Object.values(BOARDS)) expect(doc.querySelector("helmet style").textContent).toContain("body{margin:0;background:#0A2A1B}");
    expect(fs.readFileSync(path.resolve(__dirname, "../public/site-assets/fm.css"), "utf8")).toContain("html:has(.fm-si){background:#0A2A1B}");
  });
});
