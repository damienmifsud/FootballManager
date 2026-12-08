import { describe, it, expect } from "vitest";
import { signInSite, signInError, SITE_CLUBS } from "@/lib/signInSite";
import { CLUBS, clubByKey } from "@/lib/clubs";

// Which sign-in page an address gets (lib/signInSite.js): the canvas's "Sign
// in" at FootballMGR's own address and anywhere that isn't a club's, the club
// version at a club's own, and where each one's links go.
const PROD = {};
const DEV = { APP_ENV: "development" };
const OLYMPIC = { key: "olympic-fc", name: "Olympic FC", crest: "/crests/olympic-fc.png", colour: "#C8102E", address: "olympicfc.footballmgr.au" };

describe("the club picker's list", () => {
  it("is the clubs in lib/clubs.js with their own address, today only Olympic FC, in red", () => {
    expect(SITE_CLUBS).toEqual([OLYMPIC]);
    expect(CLUBS.filter((c) => c.site).map((c) => c.key)).toEqual(["olympic-fc"]);
    expect(clubByKey("olympic-fc").colour).toBe("#C8102E");
  });
});

describe("signInSite", () => {
  it("gives www.footballmgr.au the canvas's \"Sign in\", with the picker, whatever SITE_CLUB says", () => {
    for (const host of ["www.footballmgr.au", "footballmgr.au", "WWW.FootballMGR.au:443"]) {
      for (const env of [PROD, DEV, { SITE_CLUB: "olympic-fc" }, { SITE_CLUB: "none" }]) {
        expect(signInSite({ host, env }), host + JSON.stringify(env)).toEqual({ kind: "main", title: "Sign in · FootballMGR", home: "/", clubs: [OLYMPIC] });
      }
    }
  });

  it("gives any address that isn't a club's the same, its links to the overview at /welcome", () => {
    for (const host of ["team-dashboard.onrender.com", "team-dashboard-dev.onrender.com", "localhost:3000", "www.olympicfc.footballmgr.au", "nobody.footballmgr.au", ""]) {
      expect(signInSite({ host, env: PROD }), host).toEqual({ kind: "main", title: "Sign in · FootballMGR", home: "/welcome", clubs: [OLYMPIC] });
    }
  });

  it("gives a club's own address its version, whose links go to FootballMGR's own address", () => {
    expect(signInSite({ host: "olympicfc.footballmgr.au", env: PROD })).toEqual({
      kind: "club", title: "Sign in · Olympic FC team hub", club: OLYMPIC,
      about: "https://www.footballmgr.au/", change: "https://www.footballmgr.au/login"
    });
    expect(signInSite({ host: "OlympicFC.footballmgr.au.", env: PROD }).kind).toBe("club");
    // SITE_CLUB "none" says the address is nobody's.
    expect(signInSite({ host: "olympicfc.footballmgr.au", env: { SITE_CLUB: "none" } }).kind).toBe("main");
  });

  it("on a development site, SITE_CLUB picks the version, and the club version's links stay on the site", () => {
    const host = "team-dashboard-dev.onrender.com";
    expect(signInSite({ host, env: { ...DEV, SITE_CLUB: "olympic-fc" } })).toEqual({
      kind: "club", title: "Sign in · Olympic FC team hub", club: OLYMPIC, about: "/welcome", change: "/login"
    });
    for (const env of [DEV, { ...DEV, SITE_CLUB: "none" }, { ...DEV, SITE_CLUB: "no-such-club" }]) {
      expect(signInSite({ host, env }).kind, JSON.stringify(env)).toBe("main");
    }
  });

  it("shows a club named by SITE_CLUB that has no address of its own at the page's address, in its colours on the team hub", () => {
    const site = signInSite({ host: "Lions.example.com:8080", env: { ...DEV, SITE_CLUB: "lions-fc" } });
    expect(site.kind).toBe("club");
    expect(site.title).toBe("Sign in · Lions FC team hub");
    expect(site.club).toEqual({ key: "lions-fc", name: "Lions FC", crest: "/crests/lions-fc.png", colour: "#C2410C", address: "lions.example.com" });
  });
});

describe("signInError", () => {
  it("is the expired card for a used or out-of-date link, a line over the form for any other error, and nothing without one", () => {
    expect(signInError("Verification")).toBe("expired");
    expect(signInError(["Verification", "x"])).toBe("expired");
    for (const e of ["Configuration", "AccessDenied", "OAuthCallbackError", "OAuthAccountNotLinked", "MissingCSRF", "verification", "anything"]) {
      expect(signInError(e), e).toBe("failed");
    }
    for (const e of [undefined, null, "", "  ", []]) expect(signInError(e), String(e)).toBeNull();
  });
});
