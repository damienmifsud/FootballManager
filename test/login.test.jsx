// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

// next/font only works inside a Next build: the page needs only its class names.
vi.mock("@/components/site/fonts", () => ({ FONT_VARIABLES: "fonts" }));
const { push, refresh, signIn, signOut, asked } = vi.hoisted(() => ({
  push: vi.fn(), refresh: vi.fn(), signIn: vi.fn(), signOut: vi.fn(), asked: { headers: {} }
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("next-auth/react", () => ({ signIn, signOut }));
vi.mock("next/headers", () => ({ headers: async () => ({ get: (name) => asked.headers[name] ?? null }) }));

import LoginPage, { generateMetadata } from "@/app/login/page";
import SignInPage from "@/components/site/SignInPage";
import { SITE_CSS } from "@/components/site/content";

// Sign in (app/login/page.jsx, components/site/SignInPage.jsx and SignInCard.jsx),
// in the public site's look: the canvas's "Sign in" at www.footballmgr.au and
// any address that isn't a club's, its club version at a club's own address.
// Every behaviour the old page had is asserted here too: the providers from
// /api/auth/providers, the email link, and what it says with no way to sign in.
const WWW = "www.footballmgr.au";
const CLUB = "olympicfc.footballmgr.au";
const DEV_HOST = "team-dashboard-dev.onrender.com";
const PROD = {};

let providersReply;
let loginReply;
const jsonResponse = (ok, body) => ({ ok, json: async () => body });
beforeEach(() => {
  providersReply = null;
  loginReply = { ok: true };
  asked.headers = {};
  window.history.replaceState(null, "", "/login");
  global.fetch = vi.fn(async (url, opts) => {
    if (String(url).includes("/api/auth/providers")) {
      if (providersReply instanceof Promise) return providersReply;
      return jsonResponse(true, providersReply);
    }
    if (String(url).includes("/api/login")) return jsonResponse(loginReply.ok, {});
    throw new Error("unexpected fetch " + url + " " + JSON.stringify(opts));
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const GOOGLE = { google: { id: "google", name: "Google" } };
const MICROSOFT = { "microsoft-entra-id": { id: "microsoft-entra-id", name: "Microsoft" } };
const APPLE = { apple: { id: "apple", name: "Apple" } };
const RESEND = { resend: { id: "resend", name: "Resend" } };
const ALL = { ...GOOGLE, ...MICROSOFT, ...RESEND };

// The footer's "©" counts as a pictograph to Unicode, but isn't an emoji.
const EMOJI = /(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}/u;
const bodyText = () => document.body.textContent || "";
const show = (props = {}) => render(<SignInPage host={WWW} env={PROD} {...props} />);
const card = () => document.querySelector(".fm-si-card");
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const hrefOf = (name) => screen.getByRole("link", { name }).getAttribute("href");
// Let the providers lookup land.
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("/login", () => {
  it("is the page for the address asked, with the artboard's title", async () => {
    providersReply = ALL;
    asked.headers = { host: WWW };
    expect(await generateMetadata()).toEqual({ title: "Sign in · FootballMGR" });
    render(await LoginPage({ searchParams: Promise.resolve({}) }));
    expect(heading()).toBe("Sign in to your team.");
    expect(screen.getByRole("navigation", { name: "Who it's for" })).toBeTruthy();
    cleanup();
    asked.headers = { "x-forwarded-host": CLUB, host: "srv-abc:10000" };
    expect(await generateMetadata()).toEqual({ title: "Sign in · Olympic FC team hub" });
    render(await LoginPage({ searchParams: Promise.resolve({}) }));
    expect(heading()).toBe("Sign in to Olympic FC.");
    expect(screen.queryByRole("navigation", { name: "Who it's for" })).toBeNull();
    await settle();
  });

  it("hands ?error= to the card: Verification is the expired card, anything else the form with one line", async () => {
    providersReply = ALL;
    asked.headers = { host: CLUB };
    render(await LoginPage({ searchParams: Promise.resolve({ error: "Verification" }) }));
    expect(screen.getByRole("alert").textContent).toContain("That link has expired");
    await settle();
    cleanup();
    render(await LoginPage({ searchParams: Promise.resolve({ error: "OAuthCallbackError" }) }));
    await screen.findByRole("button", { name: "Continue with Google" });
    expect(screen.getByRole("alert").textContent).toBe("That sign-in didn't work. Try again.");
  });

  it("loads the site's stylesheet and fonts, on the canvas's .fm-root with its gold highlight", async () => {
    providersReply = ALL;
    // Each version's own markup, as the server sends it: React moves the <link>
    // into <head> and keeps it there across tests, so the document can't tell
    // which version put it there.
    for (const host of [WWW, CLUB]) {
      expect(renderToStaticMarkup(<SignInPage host={host} env={PROD} />), host).toContain(`<link rel="stylesheet" href="${SITE_CSS}"`);
    }
    const { container } = show();
    const root = container.querySelector(".fm-root");
    expect(root.id).toBe("top");
    expect(root.className).toBe("fm-root pricing-off fonts");
    expect(root.style.getPropertyValue("--fm-hi")).toBe("#F2C43D");
    expect(root.querySelector("section.fm-hero.fm-dark.fm-stripes.fm-si .fm-si-in .fm-si-card")).toBeTruthy();
    await settle();
  });
});

describe("www.footballmgr.au, and any address that isn't a club's", () => {
  beforeEach(() => { providersReply = ALL; });

  it("has the site's header and footer, linking to the site's pages, with Sign in as this page", async () => {
    show();
    const nav = screen.getByRole("navigation", { name: "Who it's for" });
    expect([...nav.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Clubs", "/for/clubs"], ["Teams", "/for/teams"], ["Coaches", "/for/coaches"], ["Managers", "/for/managers"],
      ["Parents", "/for/parents"], ["Players", "/for/players"], ["Pricing", "/#plans"]
    ]);
    expect(hrefOf("FootballMGR home")).toBe("/");
    const signin = document.querySelector(".fm-top .fm-signin");
    expect([signin.textContent, signin.getAttribute("href"), signin.getAttribute("aria-current")]).toEqual(["Sign in", "#top", "page"]);
    expect(document.querySelector(".fm-top-cta .fm-btn").getAttribute("href")).toBe("/#register");
    expect(screen.getByRole("navigation", { name: "Who it's for, by page" }).querySelector("a").getAttribute("href")).toBe("/");
    const foot = screen.getByRole("navigation", { name: "Footer" });
    expect([...foot.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/", "/for/clubs", "/for/teams", "/for/coaches", "/for/managers", "/for/parents", "/for/players", "/#plans", "#top"]);
    expect(bodyText()).toContain("Built by a junior coach at Olympic FC, Brisbane.");
    expect(screen.getByRole("link", { name: "Register interest" }).getAttribute("href")).toBe("/#register");
    await settle();
  });

  it("links to the overview at /welcome on an address that isn't FootballMGR's own", async () => {
    show({ host: DEV_HOST, env: { APP_ENV: "development" } });
    expect(hrefOf("FootballMGR home")).toBe("/welcome");
    expect(within(screen.getByRole("navigation", { name: "Who it's for" })).getByRole("link", { name: "Pricing" }).getAttribute("href")).toBe("/welcome#plans");
    expect(document.querySelector(".fm-si-more a").getAttribute("href")).toBe("/welcome#register");
    expect(heading()).toBe("Sign in to your team.");
    await settle();
  });

  it("has the optional club picker, which brands the card in place, and Change club undoes it", async () => {
    show();
    await screen.findByRole("button", { name: "Continue with Google" });
    expect(card().className).toBe("fm-form fm-si-card club-off");
    expect(card().style.getPropertyValue("--club")).toBe("transparent");
    expect(document.querySelector(".fm-si-label").textContent).toBe("Your club");
    const pickBtn = screen.getByRole("button", { name: "Choose your club (optional)" });
    expect(pickBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".fm-si-list")).toBeNull();
    expect(document.querySelector(".fm-form-fine").textContent).toBe("No password. Use the email the club or coach has for you, and we'll send a link that signs you in on this phone.");

    fireEvent.click(pickBtn);
    expect(pickBtn.getAttribute("aria-expanded")).toBe("true");
    const list = document.querySelector(".fm-si-list");
    const options = list.querySelectorAll("button.fm-si-opt");
    expect(options.length).toBe(1);
    expect(options[0].textContent).toBe("Olympic FColympicfc.footballmgr.au");
    expect(options[0].querySelector("img").getAttribute("src")).toBe("/crests/olympic-fc.png");
    expect(list.querySelector(".fm-si-none").textContent).toBe("Club not here? It may not be on FootballMGR yet. Sign in below with your email.");
    fireEvent.click(pickBtn);
    expect(document.querySelector(".fm-si-list")).toBeNull();

    fireEvent.click(pickBtn);
    fireEvent.click(screen.getByRole("button", { name: /Olympic FC/ }));
    expect(card().className).toBe("fm-form fm-si-card club-on");
    expect(card().style.getPropertyValue("--club")).toBe("#C8102E");
    const row = card().querySelector(".fm-si-club");
    expect(row.querySelector("img").getAttribute("src")).toBe("/crests/olympic-fc.png");
    expect(row.querySelector(".fm-si-club-t").textContent).toBe("Olympic FCTeam hubolympicfc.footballmgr.au");
    expect(heading()).toBe("Sign in to Olympic FC.");
    expect(document.querySelector(".fm-form-fine").textContent).toBe("No password. Use the email Olympic FC has for you, and we'll send a link that signs you in on this phone.");
    expect(screen.queryByRole("button", { name: "Choose your club (optional)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Change club" }));
    expect(card().className).toBe("fm-form fm-si-card club-off");
    expect(card().querySelector(".fm-si-club")).toBeNull();
    expect(heading()).toBe("Sign in to your team.");
    expect(screen.getByRole("button", { name: "Choose your club (optional)" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("signs in the same whether a club is picked or not: picking changes only the look", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Choose your club (optional)" }));
    fireEvent.click(screen.getByRole("button", { name: /Olympic FC/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue with Microsoft" }));
    expect(signIn).toHaveBeenLastCalledWith("microsoft-entra-id", { callbackUrl: "/" });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "mum@a.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    expect(signIn).toHaveBeenLastCalledWith("resend", { email: "mum@a.com", callbackUrl: "/", redirect: false });
    expect(screen.getByRole("status").textContent).toContain("Check your email");
    // The card stays the club's.
    expect(card().className).toBe("fm-form fm-si-card club-on");
  });
});

describe("a club's own address", () => {
  beforeEach(() => { providersReply = ALL; });

  it("is the club version: a slim top bar and footer, and the club's crest, name, address, colour band and colour button", async () => {
    const { container } = show({ host: CLUB });
    await screen.findByRole("button", { name: "Continue with Google" });
    expect(container.querySelector("header.fm-top.fm-top-slim")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(container.querySelector(".fm-subnav")).toBeNull();
    expect(hrefOf("FootballMGR")).toBe("https://www.footballmgr.au/");
    expect(hrefOf("About FootballMGR")).toBe("https://www.footballmgr.au/");

    expect(heading()).toBe("Sign in to Olympic FC.");
    expect(card().className).toBe("fm-form fm-si-card club-on");
    expect(card().style.getPropertyValue("--club")).toBe("#C8102E");
    const row = card().querySelector(".fm-si-club");
    expect(row.querySelector("img").getAttribute("src")).toBe("/crests/olympic-fc.png");
    expect([...row.querySelectorAll(".fm-si-club-t > *")].map((e) => e.textContent)).toEqual(["Olympic FC", "Team hub", "olympicfc.footballmgr.au"]);
    expect(hrefOf("Not Olympic FC?")).toBe("https://www.footballmgr.au/login");
    expect(screen.queryByRole("button", { name: "Change club" })).toBeNull();
    expect(screen.queryByText("Your club")).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose your club (optional)" })).toBeNull();
    const send = screen.getByRole("button", { name: "Email me a sign-in link" });
    expect(send.className).toBe("fm-btn fm-btn-hi fm-btn-block fm-si-send wait");
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "mum@a.com" } });
    expect(send.className).toBe("fm-btn fm-btn-hi fm-btn-block fm-si-send ready");
    expect(container.querySelector(".fm-form-fine").textContent).toBe("No password. Use the email Olympic FC has for you, and we'll send a link that signs you in on this phone.");
    expect(container.querySelector(".fm-si-more").textContent).toBe("Not on a team yet? Your coach or team manager adds your email to the team.");

    const foot = container.querySelector("footer.fm-foot.fm-foot-slim");
    expect([...foot.querySelectorAll(".fm-foot-fine span")].map((s) => s.textContent)).toEqual(["Olympic FC team hub, on FootballMGR.", "© 2026 FootballMGR · footballmgr.au"]);
    expect(bodyText()).not.toContain("Built by a junior coach");
  });

  it("on the development site, About FootballMGR and Not Olympic FC? stay on it", async () => {
    show({ host: DEV_HOST, env: { APP_ENV: "development", SITE_CLUB: "olympic-fc" } });
    expect(heading()).toBe("Sign in to Olympic FC.");
    expect(hrefOf("About FootballMGR")).toBe("/welcome");
    expect(hrefOf("FootballMGR")).toBe("/welcome");
    expect(hrefOf("Not Olympic FC?")).toBe("/login");
    await settle();
  });
});

describe("the card's states", () => {
  beforeEach(() => { providersReply = ALL; });

  it("Check your email: after the link is sent, and Use a different email goes back with the address kept", async () => {
    show({ host: CLUB });
    const input = await screen.findByLabelText("Your email");
    fireEvent.change(input, { target: { value: "mum@a.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    expect(signIn).toHaveBeenCalledWith("resend", { email: "mum@a.com", callbackUrl: "/", redirect: false });
    const done = screen.getByRole("status");
    expect(done.className).toBe("fm-done");
    expect(within(done).getByText("Check your email")).toBeTruthy();
    expect(done.querySelector("p").textContent).toBe("We sent a sign-in link to mum@a.com. It signs you in on this phone.");
    expect(done.querySelector(".fm-si-mail").textContent).toBe("mum@a.com");
    expect(done.querySelector(".fm-num.gk svg")).toBeTruthy();
    // As on the canvas, the form goes: the club's branding stays.
    expect(screen.queryByLabelText("Your email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
    expect(card().querySelector(".fm-si-club")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.getByLabelText("Your email").value).toBe("mum@a.com");
    expect(screen.queryByText("Check your email")).toBeNull();
  });

  it("That link has expired (?error=Verification): Send a new link goes back to the form, and off the error's address", async () => {
    window.history.replaceState(null, "", "/login?error=Verification");
    show({ error: "expired" });
    const alert = screen.getByRole("alert");
    expect(alert.className).toBe("fm-done");
    expect(alert.querySelector("b").textContent).toBe("That link has expired");
    expect(alert.querySelector("p").textContent).toBe("Each sign-in link works once, and only for a limited time. Send yourself a new one.");
    expect(alert.querySelector(".fm-num:not(.gk) svg")).toBeTruthy();
    await settle();
    expect(screen.queryByLabelText("Your email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
    const again = screen.getByRole("button", { name: "Send a new link" });
    expect(again.className).toBe("fm-btn fm-btn-hi fm-btn-block fm-si-send ready");
    fireEvent.click(again);
    expect(screen.queryByText("That link has expired")).toBeNull();
    expect(screen.getByLabelText("Your email").value).toBe("");
    expect(screen.getByRole("button", { name: "Choose your club (optional)" })).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe("/login");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("any other ?error= shows the form with one line, until a link is sent", async () => {
    window.history.replaceState(null, "", "/login?error=OAuthCallbackError");
    show({ host: CLUB, error: "failed" });
    const input = await screen.findByLabelText("Your email");
    const line = screen.getByRole("alert");
    expect([line.tagName, line.className, line.textContent]).toEqual(["P", "fm-err", "That sign-in didn't work. Try again."]);
    // over the email button, as the register form's error line sits over its
    expect(line.nextElementSibling.textContent).toBe("Email me a sign-in link");
    expect(screen.queryByText("That link has expired")).toBeNull();
    fireEvent.change(input, { target: { value: "mum@a.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("the error line shows with Google and Microsoft alone too", async () => {
    providersReply = { ...GOOGLE, ...MICROSOFT };
    show({ error: "failed" });
    await screen.findByRole("button", { name: "Continue with Microsoft" });
    expect(screen.getByRole("alert").textContent).toBe("That sign-in didn't work. Try again.");
  });
});

describe("No team for this email (app/page.jsx)", () => {
  it("says the email is on no team at the club, with Sign out, in the club's version", () => {
    document.cookie = "team_slug=u9-reds; path=/";
    document.cookie = "act_as=parent; path=/";
    show({ host: CLUB, screen: "noteam", email: "mum@a.com" });
    expect(heading()).toBe("Sign in to Olympic FC.");
    const done = screen.getByRole("status");
    expect(done.querySelector("b").textContent).toBe("No team for this email");
    expect(done.querySelector("p").textContent).toBe("mum@a.com isn't on a team at Olympic FC yet. Ask your coach to add it to your child's record, or to your own if you play, then sign in again.");
    expect(done.querySelector(".fm-si-mail").textContent).toBe("mum@a.com");
    expect(screen.queryByLabelText("Your email")).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
    const out = screen.getByRole("button", { name: "Sign out" });
    expect(out.className).toBe("fm-btn fm-btn-out");
    fireEvent.click(out);
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    expect(document.cookie).not.toMatch(/team_slug|act_as/);
  });

  it("in the www version, the email isn't on a team, at no club in particular", () => {
    show({ host: DEV_HOST, env: { APP_ENV: "development" }, screen: "noteam", email: "mum@a.com" });
    expect(screen.getByRole("status").querySelector("p").textContent).toBe("mum@a.com isn't on a team yet. Ask your coach to add it to your child's record, or to your own if you play, then sign in again.");
    expect(screen.queryByRole("button", { name: "Choose your club (optional)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("keeps the view-as words for a super admin viewing as someone on no team, with the way back to club admin", () => {
    show({ host: CLUB, screen: "noteam", email: "nobody@x.com", viewAs: true });
    const done = screen.getByRole("status");
    expect(done.querySelector("b").textContent).toBe("No team for this email");
    expect(done.querySelector("p").textContent).toBe("You're viewing as nobody@x.com, who has no team access. Head back to /admin to exit view-as.");
    expect(within(done).getByRole("link", { name: "/admin" }).getAttribute("href")).toBe("/admin");
    const back = within(done).getByRole("link", { name: "Back to club admin" });
    expect([back.className, back.getAttribute("href")]).toEqual(["fm-btn fm-btn-out", "/admin"]);
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("No teams yet: a club with no teams sends its super admin, or a club admin, to club admin", () => {
    show({ host: CLUB, screen: "noteams", admin: "super" });
    let done = screen.getByRole("status");
    expect(done.querySelector("b").textContent).toBe("No teams yet");
    expect(done.querySelector("p").textContent).toBe("You're the club's super admin. Create the first team to get started.");
    const open = within(done).getByRole("link", { name: "Open club admin" });
    expect([open.className, open.getAttribute("href")]).toEqual(["fm-btn fm-btn-hi fm-btn-block fm-si-send ready", "/admin"]);
    expect(card().className).toBe("fm-form fm-si-card club-on");
    cleanup();
    show({ host: CLUB, screen: "noteams", admin: "club" });
    done = screen.getByRole("status");
    expect(done.querySelector("p").textContent).toBe("You're a club admin. Create the first team to get started.");
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("what the old sign-in page did, kept", () => {
  it("shows a loading line inside the card while providers are unknown", async () => {
    let resolve;
    providersReply = new Promise((r) => { resolve = r; });
    show({ host: CLUB });
    expect(card().textContent).toContain("Loading…");
    expect(screen.queryByLabelText("Team code")).toBeNull();
    expect(screen.queryByLabelText("Your email")).toBeNull();
    await act(async () => resolve(jsonResponse(true, ALL)));
    expect(await screen.findByLabelText("Your email")).toBeTruthy();
    expect(card().textContent).not.toContain("Loading…");
  });

  describe("no way to sign in (no providers set up, or the list couldn't be read)", () => {
    beforeEach(() => { providersReply = {}; });

    it("says so in the card, with no form: there is no team code to type", async () => {
      show({ host: CLUB });
      const line = await screen.findByText("Sign-in isn't available right now. Try again in a few minutes.");
      expect([line.className, line.getAttribute("role")]).toEqual(["fm-err", "alert"]);
      expect(line.closest(".fm-si-card")).toBe(card());
      // still the club's card
      expect(card().className).toBe("fm-form fm-si-card club-on");
      expect(screen.queryByLabelText("Team code")).toBeNull();
      expect(screen.queryByRole("button", { name: "Let me in" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Continue with/ })).toBeNull();
      expect(screen.queryByLabelText("Your email")).toBeNull();
      expect(global.fetch.mock.calls.some(([u]) => String(u).includes("/api/login"))).toBe(false);
    });

    it("on www, with no club picker", async () => {
      show();
      await screen.findByText(/Sign-in isn't available right now/);
      expect(screen.queryByRole("button", { name: "Choose your club (optional)" })).toBeNull();
      expect(heading()).toBe("Sign in to your team.");
    });
  });

  describe("account mode with Google + Resend", () => {
    beforeEach(() => { providersReply = { ...GOOGLE, ...RESEND }; });

    it("shows the Google button, the divider and the email form, and no Microsoft", async () => {
      show();
      const google = await screen.findByRole("button", { name: "Continue with Google" });
      expect(google.className).toBe("fm-btn fm-btn-out fm-btn-block");
      expect(google.parentElement.className).toBe("fm-si-sso");
      expect(screen.queryByRole("button", { name: "Continue with Microsoft" })).toBeNull();
      expect(document.querySelector(".fm-si-or").textContent).toBe("or");
      expect(document.querySelector(".fm-si-or").getAttribute("aria-hidden")).toBe("true");
      const input = screen.getByLabelText("Your email");
      expect([input.getAttribute("type"), input.getAttribute("placeholder"), input.getAttribute("autocomplete"), input.getAttribute("inputmode")]).toEqual(["email", "you@example.com", "email", "email"]);
      expect(screen.queryByLabelText("Team code")).toBeNull();
    });

    it("SSO buttons call signIn with the provider id", async () => {
      show();
      fireEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
      expect(signIn).toHaveBeenCalledWith("google", { callbackUrl: "/" });
    });

    it("the email button wakes up once the field holds an @, then sends the link", async () => {
      show();
      const input = await screen.findByLabelText("Your email");
      const btn = screen.getByRole("button", { name: "Email me a sign-in link" });
      expect([btn.disabled, btn.className]).toEqual([true, "fm-btn fm-btn-hi fm-btn-block fm-si-send wait"]);
      fireEvent.change(input, { target: { value: "mum" } });
      expect(btn.disabled).toBe(true);
      // Enter with no @ does nothing.
      fireEvent.keyDown(input, { key: "Enter" });
      expect(signIn).not.toHaveBeenCalled();
      fireEvent.change(input, { target: { value: "mum@a.com" } });
      expect([btn.disabled, btn.className]).toEqual([false, "fm-btn fm-btn-hi fm-btn-block fm-si-send ready"]);
      fireEvent.click(btn);
      expect(signIn).toHaveBeenCalledWith("resend", { email: "mum@a.com", callbackUrl: "/", redirect: false });
      expect(screen.getByText("Check your email")).toBeTruthy();
    });

    it("Enter in the email field sends, trimmed", async () => {
      show();
      const input = await screen.findByLabelText("Your email");
      fireEvent.change(input, { target: { value: " dad@a.com " } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(signIn).toHaveBeenCalledWith("resend", { email: "dad@a.com", callbackUrl: "/", redirect: false });
      expect(screen.getByRole("status").querySelector("p").textContent).toBe("We sent a sign-in link to dad@a.com. It signs you in on this phone.");
    });
  });

  it("shows both SSO buttons when Google and Microsoft are configured, Microsoft second", async () => {
    providersReply = ALL;
    show();
    await screen.findByRole("button", { name: "Continue with Google" });
    fireEvent.click(screen.getByRole("button", { name: "Continue with Microsoft" }));
    expect(signIn).toHaveBeenCalledWith("microsoft-entra-id", { callbackUrl: "/" });
    const buttons = [...document.querySelectorAll(".fm-si-sso button")].map((b) => b.textContent);
    expect(buttons).toEqual(["Continue with Google", "Continue with Microsoft"]);
  });

  it("shows Continue with Apple when Apple is configured, last of the three", async () => {
    providersReply = { ...ALL, ...APPLE };
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Continue with Apple" }));
    expect(signIn).toHaveBeenCalledWith("apple", { callbackUrl: "/" });
    const buttons = [...document.querySelectorAll(".fm-si-sso button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Continue with Google", "Continue with Microsoft", "Continue with Apple"]);
    expect(buttons[2].className).toBe("fm-btn fm-btn-out fm-btn-block");
    expect(document.querySelector(".fm-si-or")).toBeTruthy();
  });

  it("Apple alone shows its button, with no divider and no email form", async () => {
    providersReply = { ...APPLE };
    show();
    await screen.findByRole("button", { name: "Continue with Apple" });
    expect(document.querySelector(".fm-si-or")).toBeNull();
    expect(screen.queryByLabelText("Your email")).toBeNull();
  });

  it("someone who hid their email from Apple is told how to share it, not that a made-up address is on no team", () => {
    show({ host: CLUB, screen: "noteam", email: "abc123@privaterelay.appleid.com" });
    const done = screen.getByRole("status");
    expect(done.querySelector("b").textContent).toBe("No team for this email");
    expect(done.querySelector("p").textContent).toBe("You signed in with Apple and chose Hide My Email, so your team can't be found. On your iPhone, open Settings, your name, Sign in with Apple, FootballMGR, and stop using Apple ID. Then sign in again and choose Share My Email, with the email your coach has for you.");
    expect(done.textContent).not.toContain("privaterelay");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  describe("a mobile and a code on WhatsApp", () => {
    const WHATSAPP = { whatsapp: { id: "whatsapp", name: "WhatsApp" } };
    let codeReply, assign;
    beforeEach(() => {
      providersReply = { ...GOOGLE, ...WHATSAPP, ...RESEND };
      codeReply = { ok: true, status: 200 };
      const providers = global.fetch;
      global.fetch = vi.fn(async (url, opts) => (String(url).includes("/api/sign-in-code") ? codeReply : providers(url, opts)));
      assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, origin: "https://olympicfc.footballmgr.au", href: "https://olympicfc.footballmgr.au/login", assign });
    });
    afterEach(() => { vi.unstubAllGlobals(); });
    const sent = () => global.fetch.mock.calls.filter(([url]) => String(url).includes("/api/sign-in-code"));

    it("is the card's main button, with the email link outlined under it", async () => {
      show({ host: CLUB });
      const send = await screen.findByRole("button", { name: "Send me a code on WhatsApp" });
      expect(send.disabled).toBe(true);
      expect(send.className).toBe("fm-btn fm-btn-hi fm-btn-block fm-si-send wait");
      expect(screen.getByRole("button", { name: "Email me a sign-in link" }).className).toBe("fm-btn fm-btn-out fm-btn-block");
      expect(document.querySelectorAll(".fm-si-or").length).toBe(2);
      expect(card().textContent).toContain("Use the mobile or email Olympic FC has for you, and we'll send a code on WhatsApp or a link by email that signs you in on this phone.");
      const order = [...card().querySelectorAll("button.fm-btn")].map((b) => b.textContent);
      expect(order).toEqual(["Continue with Google", "Send me a code on WhatsApp", "Email me a sign-in link"]);
    });

    it("sends the code, then the code signs the person in and takes them on", async () => {
      signIn.mockResolvedValue({ ok: true, error: undefined });
      show({ host: CLUB });
      fireEvent.change(await screen.findByLabelText("Your mobile"), { target: { value: "0412 345 678" } });
      fireEvent.click(screen.getByRole("button", { name: "Send me a code on WhatsApp" }));
      const code = await screen.findByLabelText("Your code");
      expect(JSON.parse(sent()[0][1].body)).toEqual({ mobile: "+61412345678" });
      expect(screen.getByRole("status").textContent).toBe("If 0412 345 678 is on a team, we've sent it a 6-digit code on WhatsApp. It works once, for 10 minutes.");
      expect(code.getAttribute("autocomplete")).toBe("one-time-code");
      const go = screen.getByRole("button", { name: "Sign in" });
      expect(go.disabled).toBe(true);
      fireEvent.change(code, { target: { value: "042 917" } });
      expect(code.value).toBe("042917");
      fireEvent.click(go);
      await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
      expect(signIn).toHaveBeenCalledWith("whatsapp", { mobile: "+61412345678", code: "042917", callbackUrl: "/", redirect: false });
    });

    it("says a wrong code didn't work, and lets them go back", async () => {
      signIn.mockResolvedValue({ ok: true, error: "CredentialsSignin" });
      show({ host: CLUB });
      fireEvent.change(await screen.findByLabelText("Your mobile"), { target: { value: "0412345678" } });
      fireEvent.click(screen.getByRole("button", { name: "Send me a code on WhatsApp" }));
      fireEvent.change(await screen.findByLabelText("Your code"), { target: { value: "000000" } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      expect((await screen.findByRole("alert")).textContent).toBe("That code didn't work. Check it, or send a new one.");
      expect(assign).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Use a different number" }));
      expect(screen.getByLabelText("Your mobile").value).toBe("0412345678");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says so when the number isn't a mobile, when too many were asked for, and when it couldn't be sent", async () => {
      show({ host: CLUB });
      const input = await screen.findByLabelText("Your mobile");
      const send = screen.getByRole("button", { name: "Send me a code on WhatsApp" });
      fireEvent.change(input, { target: { value: "07 3123 4567" } });
      fireEvent.click(send);
      expect(screen.getByRole("alert").textContent).toBe("That doesn't look like a mobile number.");
      expect(sent().length).toBe(0);
      fireEvent.change(input, { target: { value: "0412 345 678" } });
      expect(screen.queryByRole("alert")).toBeNull();
      codeReply = { ok: false, status: 429 };
      fireEvent.click(send);
      expect((await screen.findByRole("alert")).textContent).toBe("Too many codes for now. Try again in 15 minutes, or use your email.");
      codeReply = { ok: false, status: 503 };
      fireEvent.click(send);
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("We couldn't send a code. Sign in with your email instead."));
      expect(screen.queryByLabelText("Your code")).toBeNull();
    });

    it("at www, takes the number to the address sign-in finishes at, where it arrives filled in", async () => {
      vi.stubGlobal("location", { ...window.location, origin: "https://www.footballmgr.au", assign });
      show({ host: WWW, env: { AUTH_URL: "https://olympicfc.footballmgr.au" }, callbackUrl: "/connect" });
      fireEvent.change(await screen.findByLabelText("Your mobile"), { target: { value: "0412 345 678" } });
      fireEvent.click(screen.getByRole("button", { name: "Send me a code on WhatsApp" }));
      expect(assign).toHaveBeenCalledWith("https://olympicfc.footballmgr.au/login?mobile=%2B61412345678&callbackUrl=%2Fconnect");
      expect(sent().length).toBe(0);
      cleanup();
      asked.headers = { host: CLUB };
      render(await LoginPage({ searchParams: Promise.resolve({ mobile: "+61412345678" }) }));
      expect((await screen.findByLabelText("Your mobile")).value).toBe("0412 345 678");
      cleanup();
      render(await LoginPage({ searchParams: Promise.resolve({ mobile: "<script>" }) }));
      expect((await screen.findByLabelText("Your mobile")).value).toBe("");
    });

    it("alone, is the whole form, with its own fine print", async () => {
      providersReply = { ...WHATSAPP };
      show({ host: CLUB, error: "failed" });
      await screen.findByLabelText("Your mobile");
      expect(document.querySelector(".fm-si-or")).toBeNull();
      expect(screen.queryByLabelText("Your email")).toBeNull();
      expect(screen.getByRole("alert").textContent).toBe("That sign-in didn't work. Try again.");
      expect(card().textContent).toContain("Use the mobile Olympic FC has for you, and we'll send a code to it on WhatsApp.");
    });
  });

  it("Microsoft without Google shows only the Microsoft button", async () => {
    providersReply = { ...MICROSOFT, ...RESEND };
    show();
    await screen.findByRole("button", { name: "Continue with Microsoft" });
    expect([...document.querySelectorAll(".fm-si-sso button")].map((b) => b.textContent)).toEqual(["Continue with Microsoft"]);
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
  });

  it("email-link-only mode has no divider and no SSO buttons", async () => {
    providersReply = { ...RESEND };
    show();
    await screen.findByLabelText("Your email");
    expect(document.querySelector(".fm-si-or")).toBeNull();
    expect(document.querySelector(".fm-si-sso")).toBeNull();
    expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeTruthy();
  });

  it("SSO-only mode shows the buttons with no divider and no email form", async () => {
    providersReply = { ...GOOGLE };
    show();
    await screen.findByRole("button", { name: "Continue with Google" });
    expect(document.querySelector(".fm-si-or")).toBeNull();
    expect(screen.queryByLabelText("Your email")).toBeNull();
  });

  it("a failed provider lookup says sign-in isn't available, and offers no team code", async () => {
    global.fetch = vi.fn(async () => { throw new Error("offline"); });
    show();
    expect(await screen.findByText(/Sign-in isn't available right now/)).toBeTruthy();
    expect(screen.queryByLabelText("Team code")).toBeNull();
  });

  it("renders no emoji in any state", async () => {
    providersReply = ALL;
    show();
    const input = await screen.findByLabelText("Your email");
    expect(bodyText()).not.toMatch(EMOJI);
    fireEvent.change(input, { target: { value: "mum@a.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    expect(bodyText()).not.toMatch(EMOJI);
    cleanup();
    for (const props of [{ error: "expired" }, { error: "failed" }, { screen: "noteam", email: "a@b.c" }, { screen: "noteam", email: "a@b.c", viewAs: true }, { screen: "noteams", admin: "super" }]) {
      show({ host: CLUB, ...props });
      expect(bodyText(), JSON.stringify(props)).not.toMatch(EMOJI);
      await settle();
      cleanup();
    }
    providersReply = {};
    show();
    await screen.findByText(/Sign-in isn't available right now/);
    expect(bodyText()).not.toMatch(EMOJI);
  });
});
