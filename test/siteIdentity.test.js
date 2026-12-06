import { describe, it, expect } from "vitest";
import { siteIdentity, hostFrom, manifestFor, metadataFor, iconSpec, ICON_NAMES, PAPER, DESCRIPTION, isMainSite } from "@/lib/siteIdentity";
import { CLUBS, clubByKey } from "@/lib/clubs";

// Who a site is on a phone's home screen: a club's own site carries the club's
// name and crest, any other address is FootballMGR, and a development site
// says so. An iPhone keeps what it was given at install, so every case here is
// one a family's phone could be holding.

const OLYMPIC = { kind: "club", key: "olympic-fc", name: "Olympic FC Team Hub", shortName: "Olympic FC", crest: "/crests/olympic-fc.png", dev: false };
const FMGR = { kind: "product", key: "fmgr", name: "FootballMGR", shortName: "FootballMGR", crest: null, dev: false };
const DEV = { APP_ENV: "development" };
const at = (host, env = {}) => siteIdentity({ host, env });

describe("siteIdentity: the address decides", () => {
  it("a club's own address is that club, whatever its letter case or port", () => {
    expect(at("olympicfc.footballmgr.au")).toEqual(OLYMPIC);
    expect(at("OlympicFC.FootballMGR.au:443")).toEqual(OLYMPIC);
    expect(at(" olympicfc.footballmgr.au. ")).toEqual(OLYMPIC);
  });

  it("any other address is FootballMGR", () => {
    for (const host of [
      "footballmgr.au", "www.footballmgr.au", "a.olympicfc.footballmgr.au", ".footballmgr.au", "olympicfc.footballmgr.au.evil.com",
      "olympicfcfootballmgr.au", "olympicfc.footballmgr.au@evil.com", "olympic-fc.footballmgr.au", "team-dashboard-dev.onrender.com",
      "localhost:3000", "[::1]:3000", "", null, undefined
    ]) expect(at(host), String(host)).toEqual(FMGR);
  });

  it("with nothing passed at all it is still FootballMGR", () => {
    expect(siteIdentity({ env: {} })).toEqual(FMGR);
    expect(siteIdentity().kind).toBe("product");
  });

  it("only Olympic FC has a site of its own so far, and no two clubs share one", () => {
    const sites = CLUBS.filter((c) => c.site).map((c) => [c.key, c.site]);
    expect(sites).toEqual([["olympic-fc", "olympicfc"]]);
    for (const [, site] of sites) expect(site).toMatch(/^[a-z0-9-]+$/);
  });
});

describe("siteIdentity: SITE_CLUB overrides the address", () => {
  it("a club's key makes any address that club", () => {
    for (const host of ["team-dashboard-dev.onrender.com", "footballmgr.au", "hub.olympicfc.com.au", ""]) {
      expect(at(host, { SITE_CLUB: "olympic-fc" }), host).toEqual(OLYMPIC);
    }
    expect(at("olympicfc.footballmgr.au", { SITE_CLUB: "lions-fc" })).toEqual({
      kind: "club", key: "lions-fc", name: "Lions FC Team Hub", shortName: "Lions FC", crest: "/crests/lions-fc.png", dev: false
    });
  });

  it("\"none\" makes even the club's own address FootballMGR", () => {
    expect(at("olympicfc.footballmgr.au", { SITE_CLUB: "none" })).toEqual(FMGR);
    expect(at("olympicfc.footballmgr.au", { SITE_CLUB: " None " })).toEqual(FMGR);
  });

  it("is read whatever its letter case or spacing", () => {
    expect(at("x.onrender.com", { SITE_CLUB: " Olympic-FC " })).toEqual(OLYMPIC);
  });

  it("a value that is no club's key is ignored, so the address decides", () => {
    for (const SITE_CLUB of ["typo", "olympicfc", "olympic fc", "Olympic FC", "fmgr", "constructor", "__proto__", "", "   "]) {
      expect(at("olympicfc.footballmgr.au", { SITE_CLUB }), SITE_CLUB).toEqual(OLYMPIC);
      expect(at("team-dashboard-dev.onrender.com", { SITE_CLUB }), SITE_CLUB).toEqual(FMGR);
    }
  });
});

describe("siteIdentity: a development site says so", () => {
  it("is \"Dev site\" under the icon and \"Dev · \" in front of the full name, for a club and for FootballMGR", () => {
    expect(at("x.onrender.com", { ...DEV, SITE_CLUB: "olympic-fc" })).toEqual({ ...OLYMPIC, name: "Dev · Olympic FC Team Hub", shortName: "Dev site", dev: true });
    expect(at("x.onrender.com", { ...DEV, SITE_CLUB: "none" })).toEqual({ ...FMGR, name: "Dev · FootballMGR", shortName: "Dev site", dev: true });
    expect(at("x.onrender.com", DEV)).toEqual({ ...FMGR, name: "Dev · FootballMGR", shortName: "Dev site", dev: true });
    expect(at("olympicfc.footballmgr.au", DEV)).toEqual({ ...OLYMPIC, name: "Dev · Olympic FC Team Hub", shortName: "Dev site", dev: true });
  });

  it("the real site's names carry no \"Dev\"", () => {
    for (const id of [at("olympicfc.footballmgr.au"), at("footballmgr.au"), at("x", { APP_ENV: "production", SITE_CLUB: "olympic-fc" })]) {
      expect(id.dev).toBe(false);
      expect(id.name + id.shortName).not.toMatch(/dev/i);
    }
  });
});

describe("hostFrom", () => {
  it("prefers x-forwarded-host to host", () => {
    expect(hostFrom(new Headers({ "x-forwarded-host": "olympicfc.footballmgr.au", host: "team-dashboard.onrender.com" }))).toBe("olympicfc.footballmgr.au");
    expect(hostFrom(new Headers({ host: "localhost:3000" }))).toBe("localhost:3000");
    expect(hostFrom(new Headers({ "x-forwarded-host": "", host: "localhost:3000" }))).toBe("localhost:3000");
  });

  it("takes the first of several", () => {
    expect(hostFrom(new Headers({ "x-forwarded-host": "olympicfc.footballmgr.au, proxy.internal", host: "10.0.0.1" }))).toBe("olympicfc.footballmgr.au");
    expect(hostFrom(new Headers({ host: "a.example.com,b.example.com" }))).toBe("a.example.com");
  });

  it("is empty with no address to read", () => {
    expect(hostFrom(new Headers())).toBe("");
    expect(hostFrom(null)).toBe("");
    expect(hostFrom(undefined)).toBe("");
    expect(hostFrom({})).toBe("");
  });

  it("with siteIdentity: the forwarded address is the one that decides", () => {
    const headers = new Headers({ "x-forwarded-host": "OlympicFC.footballmgr.au:443, edge.internal", host: "srv-abc:10000" });
    expect(siteIdentity({ host: hostFrom(headers), env: {} })).toEqual(OLYMPIC);
  });
});

describe("manifestFor", () => {
  const ICONS = [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
  ];
  const REST = {
    description: "Fixtures, results, training, duties and stats.", id: "/", start_url: "/", scope: "/", display: "standalone",
    background_color: "#F4F4F3", theme_color: "#F4F4F3", lang: "en-AU", icons: ICONS
  };

  it("a club's site installs under the club's name", () => {
    expect(manifestFor(at("olympicfc.footballmgr.au"))).toEqual({ name: "Olympic FC Team Hub", short_name: "Olympic FC", ...REST });
  });

  it("any other site installs as FootballMGR", () => {
    expect(manifestFor(at("footballmgr.au"))).toEqual({ name: "FootballMGR", short_name: "FootballMGR", ...REST });
  });

  it("a development site installs as \"Dev site\"", () => {
    expect(manifestFor(at("x.onrender.com", { ...DEV, SITE_CLUB: "olympic-fc" }))).toEqual({ name: "Dev · Olympic FC Team Hub", short_name: "Dev site", ...REST });
    expect(manifestFor(at("x.onrender.com", { ...DEV, SITE_CLUB: "none" }))).toEqual({ name: "Dev · FootballMGR", short_name: "Dev site", ...REST });
  });

  it("its icons are PNG only, each one the site serves, and it is plain JSON", () => {
    const m = manifestFor(at("olympicfc.footballmgr.au"));
    for (const icon of m.icons) {
      expect(icon.type).toBe("image/png");
      expect(icon.src).toMatch(/^\/icons\/[a-z0-9-]+\.png$/);
      expect(ICON_NAMES).toContain(icon.src.replace("/icons/", ""));
      expect(iconSpec(at("olympicfc.footballmgr.au"), icon.src.replace("/icons/", "")).size + "x" + iconSpec(at("olympicfc.footballmgr.au"), icon.src.replace("/icons/", "")).size).toBe(icon.sizes);
    }
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
    expect([PAPER, DESCRIPTION]).toEqual(["#F4F4F3", "Fixtures, results, training, duties and stats."]);
  });
});

describe("metadataFor", () => {
  it("the title is the site's full name, and an iPhone is offered the short one", () => {
    expect(metadataFor(at("olympicfc.footballmgr.au"))).toEqual({
      title: "Olympic FC Team Hub",
      description: "Fixtures, results, training, duties and stats.",
      icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-180.png" },
      appleWebApp: { capable: true, title: "Olympic FC", statusBarStyle: "default" },
      other: { "apple-mobile-web-app-capable": "yes" }
    });
    expect(metadataFor(at("footballmgr.au"))).toMatchObject({ title: "FootballMGR", appleWebApp: { title: "FootballMGR" } });
    expect(metadataFor(at("x.onrender.com", { ...DEV, SITE_CLUB: "olympic-fc" }))).toMatchObject({ title: "Dev · Olympic FC Team Hub", appleWebApp: { title: "Dev site" } });
  });

  it("both icons it names are ones the site serves", () => {
    const { icons } = metadataFor(at("footballmgr.au"));
    for (const href of Object.values(icons)) expect(ICON_NAMES).toContain(href.replace("/icons/", ""));
  });

  // Next writes `capable` as mobile-web-app-capable only. An iPhone before
  // iOS 26 knows Apple's spelling, so the site says it both ways.
  it("says it opens full screen in Apple's own spelling too, for an older iPhone", () => {
    for (const id of [at("olympicfc.footballmgr.au"), at("footballmgr.au"), at("x.onrender.com", DEV)]) {
      expect(metadataFor(id).appleWebApp.capable).toBe(true);
      expect(metadataFor(id).other).toEqual({ "apple-mobile-web-app-capable": "yes" });
    }
  });
});

describe("iconSpec", () => {
  const club = at("olympicfc.footballmgr.au"), product = at("footballmgr.au");
  const devClub = at("x.onrender.com", { ...DEV, SITE_CLUB: "olympic-fc" }), devProduct = at("x.onrender.com", DEV);

  it("the four icons a site serves", () => {
    expect(ICON_NAMES).toEqual(["icon-192.png", "icon-512.png", "maskable-512.png", "apple-180.png"]);
  });

  it("a club's icon is its crest in a circle on white, drawn smaller where the phone may crop it", () => {
    const crest = { ground: "#FFFFFF", art: "crest", crest: "/crests/olympic-fc.png" };
    expect(iconSpec(club, "icon-192.png")).toEqual({ size: 192, share: 0.84, ...crest });
    expect(iconSpec(club, "icon-512.png")).toEqual({ size: 512, share: 0.84, ...crest });
    expect(iconSpec(club, "maskable-512.png")).toEqual({ size: 512, share: 0.72, ...crest });
    expect(iconSpec(club, "apple-180.png")).toEqual({ size: 180, share: 0.84, ...crest });
  });

  it("the FootballMGR icon is the FM mark on near-black, the same drawing whatever the crop", () => {
    const mark = { ground: "#15171A", art: "mark", share: 0.36 };
    expect(iconSpec(product, "icon-192.png")).toEqual({ size: 192, ...mark });
    expect(iconSpec(product, "icon-512.png")).toEqual({ size: 512, ...mark });
    expect(iconSpec(product, "maskable-512.png")).toEqual({ size: 512, ...mark });
    expect(iconSpec(product, "apple-180.png")).toEqual({ size: 180, ...mark });
  });

  it("a development site's icons are the same on navy, the colour of its strip", () => {
    for (const name of ICON_NAMES) {
      expect(iconSpec(devClub, name), name).toEqual({ ...iconSpec(club, name), ground: "#1F3A5F" });
      expect(iconSpec(devProduct, name), name).toEqual({ ...iconSpec(product, name), ground: "#1F3A5F" });
    }
  });

  it("a maskable icon's artwork stays inside the circle a phone may crop it to (80% across)", () => {
    for (const id of [club, product, devClub, devProduct]) {
      const s = iconSpec(id, "maskable-512.png");
      // A crest is a circle `share` across. The mark is `share` tall and 2230:1760 wide: its corners are the furthest point.
      const reach = s.art === "crest" ? s.share : Math.hypot(s.share, s.share * 2230 / 1760);
      expect(reach).toBeLessThanOrEqual(0.8);
    }
  });

  it("every club in the registry can be drawn", () => {
    for (const c of CLUBS) {
      const s = iconSpec(siteIdentity({ host: "", env: { SITE_CLUB: c.key } }), "icon-512.png");
      expect(s, c.key).toMatchObject({ art: "crest", crest: clubByKey(c.key).crest });
    }
  });

  it("is null for a name that is no icon", () => {
    for (const name of ["nope.png", "icon-192", "icon-193.png", "ICON-192.PNG", "icon-192.png/", "../crests/olympic-fc.png", "constructor", "__proto__", "toString", "", null, undefined, 192]) {
      expect(iconSpec(club, name), String(name)).toBeNull();
      expect(iconSpec(product, name), String(name)).toBeNull();
    }
    expect(iconSpec(null, "icon-192.png")).toBeNull();
  });
});

// Where "/" is FootballMGR's page about the service, not a team's. The address
// alone decides: SITE_CLUB can't put a development site's team out of reach.
describe("isMainSite", () => {
  it("is footballmgr.au and www.footballmgr.au, however they are written", () => {
    for (const host of ["www.footballmgr.au", "footballmgr.au", "WWW.FootballMGR.au", "www.footballmgr.au:443", " www.footballmgr.au. "]) {
      expect(isMainSite(host), host).toBe(true);
    }
  });

  it("is no club's address, no development site and nothing that only looks like it", () => {
    for (const host of [
      "olympicfc.footballmgr.au", "www.olympicfc.footballmgr.au", "a.www.footballmgr.au", "wwwfootballmgr.au", "www.footballmgr.au.evil.com",
      "footballmgr.au.evil.com", "www.footballmgr.com", "team-dashboard.onrender.com", "team-dashboard-dev.onrender.com", "localhost:3000", "", undefined
    ]) expect(isMainSite(host), String(host)).toBe(false);
  });
});
