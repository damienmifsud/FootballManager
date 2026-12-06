import { describe, it, expect } from "vitest";
import {
  showPricing, pageFor, OVERVIEW, FOR_PAGES, overviewPath, indexable, metadataForPage, robotsTxt, sitemapXml, SITE_ORIGIN
} from "@/lib/publicSite";
import { SITE_PAGES } from "@/components/site/content";

// FootballMGR's public site (lib/publicSite.js): which page is where, what it
// tells search engines and the apps a link is shared to, and whether prices show.
const MAIN = "www.footballmgr.au";
const DEV = { APP_ENV: "development" };

describe("the public site's pages", () => {
  it("are the canvas's seven: the overview and one page for each side of a team, under /for", () => {
    expect(SITE_PAGES.map((p) => p.key)).toEqual(["overview", "clubs", "teams", "coaches", "managers", "parents", "players"]);
    expect(OVERVIEW.route).toBeNull();
    expect(FOR_PAGES.map((p) => p.route)).toEqual(["/for/clubs", "/for/teams", "/for/coaches", "/for/managers", "/for/parents", "/for/players"]);
  });

  it("each has its canvas title and the hero's own words as its description", () => {
    for (const p of SITE_PAGES) {
      expect(p.title, p.key).toMatch(/^FootballMGR · |· FootballMGR$/);
      expect(p.description.length, p.key).toBeGreaterThan(40);
    }
    expect(OVERVIEW.title).toBe("FootballMGR · Saturday, sorted");
  });

  it("pageFor finds a /for page by its name, and nothing else", () => {
    expect(pageFor("clubs").key).toBe("clubs");
    for (const who of ["overview", "nobody", "", undefined, "Clubs", "__proto__", "constructor"]) expect(pageFor(who), String(who)).toBeNull();
  });

  it("the overview is \"/\" on FootballMGR's own address and /welcome anywhere else", () => {
    expect(overviewPath(MAIN)).toBe("/");
    expect(overviewPath("footballmgr.au")).toBe("/");
    for (const host of ["olympicfc.footballmgr.au", "dev.example.onrender.com", "localhost:3000", ""]) expect(overviewPath(host), host).toBe("/welcome");
  });
});

describe("prices", () => {
  it("show only when SHOW_PRICING is 1", () => {
    expect(showPricing({ SHOW_PRICING: "1" })).toBe(true);
    expect(showPricing({ SHOW_PRICING: " 1 " })).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes", "on", "2"]) expect(showPricing({ SHOW_PRICING: v }), String(v)).toBe(false);
    expect(showPricing({})).toBe(false);
  });
});

describe("search engines", () => {
  it("index FootballMGR's own address only: never a development site or a club's address", () => {
    expect(indexable({ host: MAIN, env: {} })).toBe(true);
    expect(indexable({ host: MAIN, env: DEV })).toBe(false);
    for (const host of ["olympicfc.footballmgr.au", "x.onrender.com", ""]) expect(indexable({ host, env: {} }), host).toBe(false);
  });

  it("robots.txt lets them in on the main site, with the sitemap, and turns them away everywhere else", () => {
    expect(robotsTxt({ host: MAIN, env: {} })).toBe(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`);
    for (const [host, env] of [[MAIN, DEV], ["olympicfc.footballmgr.au", {}], ["x.onrender.com", {}]]) {
      expect(robotsTxt({ host, env }), host).toBe("User-agent: *\nDisallow: /\n");
    }
  });

  it("the sitemap lists the seven pages at www.footballmgr.au", () => {
    const xml = sitemapXml();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["/", "/for/clubs", "/for/teams", "/for/coaches", "/for/managers", "/for/parents", "/for/players"].map((p) => "https://www.footballmgr.au" + p));
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it("each page is filed under its main-site address and says noindex anywhere but there", () => {
    const coaches = pageFor("coaches");
    const main = metadataForPage(coaches, { host: MAIN, env: {} });
    expect(main.title).toBe(coaches.title);
    expect(main.description).toBe(coaches.description);
    expect(main.alternates.canonical).toBe("https://www.footballmgr.au/for/coaches");
    expect(main.robots).toEqual({ index: true, follow: true });
    expect(metadataForPage(OVERVIEW, { host: MAIN, env: {} }).alternates.canonical).toBe("https://www.footballmgr.au/");
    for (const [host, env] of [[MAIN, DEV], ["olympicfc.footballmgr.au", {}]]) {
      expect(metadataForPage(coaches, { host, env }).robots, host).toEqual({ index: false, follow: false });
    }
  });

  it("a shared link shows the page's title and words over the logo tile", () => {
    const m = metadataForPage(OVERVIEW, { host: MAIN, env: {} });
    expect(m.openGraph).toMatchObject({ type: "website", locale: "en_AU", siteName: "FootballMGR", url: "https://www.footballmgr.au/", title: OVERVIEW.title, description: OVERVIEW.description });
    expect(m.openGraph.images).toEqual([{ url: "https://www.footballmgr.au/share.png", width: 1200, height: 630, alt: "FootballMGR" }]);
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: ["https://www.footballmgr.au/share.png"] });
  });
});
