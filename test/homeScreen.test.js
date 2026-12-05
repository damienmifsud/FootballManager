import { describe, it, expect, vi, afterEach } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// What a phone reads to put the site on its home screen: the page's own tags
// (app/layout.jsx), the manifest (app/manifest.js) and the icons
// (app/icons/[name]/route.jsx). Each follows the site, from the address the
// request was made to. Whose name and crest that is, is lib/siteIdentity.js's
// to say (test/siteIdentity.test.js); these are the three that ask it.
const { asked } = vi.hoisted(() => ({ asked: { headers: {} } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(asked.headers) }));

afterEach(() => { asked.headers = {}; vi.unstubAllEnvs(); });

const OLYMPIC = { "x-forwarded-host": "olympicfc.footballmgr.au", host: "srv-abc:10000" };
const ELSEWHERE = { host: "team-dashboard.onrender.com" };
const onDev = (club) => { vi.stubEnv("APP_ENV", "development"); vi.stubEnv("SITE_CLUB", club); };
const settle = () => { vi.stubEnv("APP_ENV", ""); vi.stubEnv("SITE_CLUB", ""); };

describe("the manifest", () => {
  const manifest = async (headers) => { asked.headers = headers; return (await import("@/app/manifest")).default(); };

  it("names the club at the club's own address, and FootballMGR anywhere else", async () => {
    settle();
    expect(await manifest(OLYMPIC)).toMatchObject({ name: "Olympic FC Team Hub", short_name: "Olympic FC", start_url: "/", display: "standalone" });
    expect(await manifest(ELSEWHERE)).toMatchObject({ name: "FootballMGR", short_name: "FootballMGR" });
    expect(await manifest({})).toMatchObject({ name: "FootballMGR", short_name: "FootballMGR" });
  });

  it("on a development site, names what SITE_CLUB says and says it is one", async () => {
    onDev("olympic-fc");
    expect(await manifest(ELSEWHERE)).toMatchObject({ name: "Dev · Olympic FC Team Hub", short_name: "Dev site" });
    onDev("none");
    expect(await manifest(OLYMPIC)).toMatchObject({ name: "Dev · FootballMGR", short_name: "Dev site" });
  });
});

describe("the page's own tags", () => {
  const layout = () => import("@/app/layout");
  const metadata = async (headers) => { asked.headers = headers; return (await layout()).generateMetadata(); };

  it("the title is the site's name in full, in place of \"Team Dashboard\"", async () => {
    settle();
    expect((await metadata(OLYMPIC)).title).toBe("Olympic FC Team Hub");
    expect((await metadata(ELSEWHERE)).title).toBe("FootballMGR");
    onDev("olympic-fc");
    expect((await metadata(ELSEWHERE)).title).toBe("Dev · Olympic FC Team Hub");
  });

  it("an iPhone is offered the short name and the 180 px icon, and keeps its status bar's dark text", async () => {
    settle();
    expect(await metadata(OLYMPIC)).toEqual({
      title: "Olympic FC Team Hub",
      description: "Fixtures, results, training, duties and stats.",
      icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-180.png" },
      appleWebApp: { capable: true, title: "Olympic FC", statusBarStyle: "default" },
      other: { "apple-mobile-web-app-capable": "yes" }
    });
    onDev("none");
    expect((await metadata(OLYMPIC)).appleWebApp.title).toBe("Dev site");
  });

  it("one viewport, set through Next: nothing hand-written in the page's head", async () => {
    const { viewport, default: RootLayout } = await layout();
    expect(viewport).toEqual({ width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#F4F4F3" });
    const html = RootLayout({ children: "page" });
    expect(html.type).toBe("html");
    const kids = [].concat(html.props.children);
    expect(kids.map((k) => k.type)).toEqual(["body"]);
    expect(kids[0].props.style.background).toBe("#F4F4F3");
  });

  // Next sends these tags inside <head> only to the crawlers on its own list,
  // and streams them into <body> for every other browser, where a phone does
  // not look when the site is added to its home screen. next.config.js turns
  // that off for everyone.
  it("every browser gets them in <head>: Next's streaming of them is off for all", async () => {
    const config = (await import("@/next.config.js")).default;
    expect(config.htmlLimitedBots).toBeInstanceOf(RegExp);
    for (const agent of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
      "SomeBrowserNobodyHasHeardOf/1.0"
    ]) expect(config.htmlLimitedBots.test(agent), agent).toBe(true);
  });
});

describe("the icons", () => {
  const icon = async (name, headers = {}) => (await import("@/app/icons/[name]/route")).GET(fakeRequest({ headers }), { params: Promise.resolve({ name }) });
  // A PNG says its own size: width at bytes 16-19, height at 20-23.
  const sizeOf = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];

  it("each of the four is drawn as a PNG of its own size, kept for an hour and no longer", async () => {
    settle();
    for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["maskable-512.png", 512], ["apple-180.png", 180]]) {
      for (const headers of [OLYMPIC, ELSEWHERE]) {
        const res = await icon(name, headers);
        expect(res.status, name).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/png");
        expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
        const png = Buffer.from(await res.arrayBuffer());
        expect(png.subarray(0, 8).toString("latin1"), name).toBe("\x89PNG\r\n\x1a\n");
        expect(sizeOf(png), name).toEqual([size, size]);
      }
    }
  }, 30000);

  it("a club's site and FootballMGR's are different pictures, and a development site's differ again", async () => {
    settle();
    const bytes = async (headers) => Buffer.from(await (await icon("icon-192.png", headers)).arrayBuffer()).toString("base64");
    const club = await bytes(OLYMPIC), product = await bytes(ELSEWHERE);
    onDev("olympic-fc");
    const devClub = await bytes(ELSEWHERE);
    onDev("none");
    const devProduct = await bytes(OLYMPIC);
    expect(new Set([club, product, devClub, devProduct]).size).toBe(4);
  }, 30000);

  it("any other name is not found, and nothing is drawn for it", async () => {
    settle();
    for (const name of ["nope.png", "icon-192", "icon-1024.png", "favicon.ico", "olympic-fc.png", "..", "constructor"]) {
      const res = await icon(name, OLYMPIC);
      expect(res.status, name).toBe(404);
      expect(res.headers.get("content-type") || "", name).not.toMatch(/image/);
    }
  });
});
