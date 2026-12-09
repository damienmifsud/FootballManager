import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fakeRequest } from "./helpers/fakeRequest";
import { decodePng } from "./helpers/png";
import { CLUBS } from "@/lib/clubs";

// What a phone reads to put the site on its home screen: the page's own tags
// (app/layout.jsx), the manifest (app/manifest.js) and the icons
// (app/icons/[name]/route.jsx). Each follows the site, from the address the
// request was made to. Whose name and crest that is, is lib/siteIdentity.js's
// to say (test/siteIdentity.test.js); these are the three that ask it.
const { asked } = vi.hoisted(() => ({ asked: { headers: {}, cookies: {} } }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(asked.headers),
  cookies: async () => ({ get: (k) => (k in asked.cookies ? { value: asked.cookies[k] } : undefined) })
}));

afterEach(() => { asked.headers = {}; asked.cookies = {}; vi.unstubAllEnvs(); });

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
    const html = await RootLayout({ children: "page" });
    expect(html.type).toBe("html");
    const kids = [].concat(html.props.children);
    expect(kids.map((k) => k.type)).toEqual(["body"]);
    expect(kids[0].props.style.background).toBe("#F4F4F3");
  });

  // lib/clubTheme.js: the club of the team last opened (the club_theme
  // cookie) colours the pages around the dashboard; Olympic's adds nothing.
  it("the pages wear the club colours the club_theme cookie names, and only a club's", async () => {
    const { default: RootLayout } = await layout();
    const styleOf = async () => {
      const body = [].concat((await RootLayout({ children: "page" })).props.children)[0];
      const style = [].concat(body.props.children).find((k) => k && k.type === "style");
      return style ? style.props.children : "";
    };
    asked.headers = ELSEWHERE;
    asked.cookies = { club_theme: "eastern-suburbs" };
    expect(await styleOf()).toContain("--pitch:#C2410C;");
    asked.cookies = { club_theme: "olympic-fc" };
    expect(await styleOf()).toBe("");
    asked.cookies = { club_theme: "}body{display:none" };
    expect(await styleOf()).toBe("");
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

const icon = async (name, headers = {}) => (await import("@/app/icons/[name]/route")).GET(fakeRequest({ headers }), { params: Promise.resolve({ name }) });

describe("the icons", () => {
  // A PNG says its own size: width at bytes 16-19, height at 20-23.
  const sizeOf = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];

  // Kept by the phone or browser that asked, and by no cache in between:
  // whose icon it is follows an address the request itself names.
  it("each of the four is drawn as a PNG of its own size, kept an hour by whoever asked and no longer", async () => {
    settle();
    for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["maskable-512.png", 512], ["apple-180.png", 180]]) {
      for (const headers of [OLYMPIC, ELSEWHERE]) {
        const res = await icon(name, headers);
        expect(res.status, name).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/png");
        expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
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

// What an iPhone keeps from the day it is added, so the picture itself is
// checked, not only its size.
describe("what the icons show", () => {
  const picture = async (name, headers) => decodePng(Buffer.from(await (await icon(name, headers)).arrayBuffer()));
  // The box around everything that isn't the ground.
  function artBox(img, ground) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
    let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const h = img.hex(x, y), d = Math.abs(parseInt(h.slice(1, 3), 16) - r) + Math.abs(parseInt(h.slice(3, 5), 16) - g) + Math.abs(parseInt(h.slice(5, 7), 16) - b);
      if (d > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
    return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, left: x0, right: img.width - 1 - x1, top: y0, bottom: img.height - 1 - y1 };
  }
  const corners = (img) => [img.hex(0, 0), img.hex(img.width - 1, 0), img.hex(0, img.height - 1), img.hex(img.width - 1, img.height - 1)];
  const opaque = (img) => { for (let y = 0; y < img.height; y += 7) for (let x = 0; x < img.width; x += 7) if (img.alpha(x, y) !== 255) return false; return true; };

  it("FootballMGR's: the white FM mark, 36% of the icon tall, in the middle, on near-black (navy on a development site)", async () => {
    for (const [setUp, ground] of [[settle, "#15171A"], [() => onDev("none"), "#1F3A5F"]]) {
      setUp();
      const img = await picture("icon-512.png", ELSEWHERE), box = artBox(img, ground);
      expect(corners(img)).toEqual([ground, ground, ground, ground]);
      expect(opaque(img)).toBe(true);
      // 36% of 512 is 184 tall; the mark's own proportions (2230 by 1760) make it 233 to 234 across.
      expect(box.h).toBeGreaterThanOrEqual(182); expect(box.h).toBeLessThanOrEqual(186);
      expect(box.w).toBeGreaterThanOrEqual(231); expect(box.w).toBeLessThanOrEqual(236);
      expect(Math.abs(box.left - box.right)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.top - box.bottom)).toBeLessThanOrEqual(1);
      // Points on the mark, in its own units: the ends of the F and the M are
      // white; the gap between the letters, the space under the F's arm and the
      // notch in the top of the M are ground.
      const at = (u, v) => img.hex(Math.round(box.x0 + (u / 2230) * box.w), Math.round(box.y0 + (v / 1760) * box.h));
      for (const [u, v] of [[150, 150], [150, 1735], [2100, 150], [2100, 1735], [1000, 1735], [1542, 1735]]) expect(at(u, v), `${u},${v}`).toBe("#FFFFFF");
      for (const [u, v] of [[781, 150], [530, 1300], [1542, 500]]) expect(at(u, v), `${u},${v}`).toBe(ground);
      // The same drawing whatever the crop.
      const maskable = Buffer.from(await (await icon("maskable-512.png", ELSEWHERE)).arrayBuffer());
      expect(maskable.equals(Buffer.from(await (await icon("icon-512.png", ELSEWHERE)).arrayBuffer()))).toBe(true);
    }
  }, 30000);

  // A crest whose artwork runs to its corners, so a crest left square would show.
  it("a club's: its crest cut to a circle 84% of the icon across, 72% where a phone may crop it, in the middle, on white (navy on a development site)", async () => {
    for (const [setUp, ground] of [[() => vi.stubEnv("SITE_CLUB", "mfc-kangaroos"), "#FFFFFF"], [() => onDev("mfc-kangaroos"), "#1F3A5F"]]) {
      settle(); setUp();
      for (const [name, across] of [["icon-512.png", 430], ["maskable-512.png", 368]]) {
        const img = await picture(name, ELSEWHERE), box = artBox(img, ground);
        expect(corners(img), name).toEqual([ground, ground, ground, ground]);
        expect(opaque(img), name).toBe(true);
        for (const side of [box.w, box.h]) { expect(side, name).toBeGreaterThanOrEqual(across - 2); expect(side, name).toBeLessThanOrEqual(across + 2); }
        expect(Math.abs(box.left - box.right), name).toBeLessThanOrEqual(1);
        expect(Math.abs(box.top - box.bottom), name).toBeLessThanOrEqual(1);
        // Inside the square the crest sits in, but outside its circle: ground.
        const near = Math.round(box.w * 0.08);
        for (const [x, y] of [[box.x0 + near, box.y0 + near], [box.x0 + box.w - 1 - near, box.y0 + box.h - 1 - near]]) expect(img.hex(x, y), `${name} ${x},${y}`).toBe(ground);
      }
    }
  }, 30000);

  it("a club's crest is its own: the middle of Olympic FC's icon is the middle of its crest", async () => {
    settle();
    const crest = decodePng(fs.readFileSync(path.resolve(__dirname, "..", "public", "crests", "olympic-fc.png")));
    const img = await picture("icon-512.png", OLYMPIC);
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const [a, b] = [rgb(img.hex(256, 256)), rgb(crest.hex(256, 256))];
    for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k])).toBeLessThanOrEqual(12);
  }, 30000);

  // A crest file cut short reads without complaint and draws as the bare
  // ground, which a phone would keep. So each must be a whole picture.
  it("every club's crest is a whole PNG, so no icon can come out blank", () => {
    for (const file of new Set(CLUBS.map((c) => c.crest))) {
      const buf = fs.readFileSync(path.resolve(__dirname, "..", "public", file.slice(1)));
      expect(buf.subarray(-12).toString("hex"), file).toBe("0000000049454e44ae426082");
      const img = decodePng(buf);
      expect([img.width, img.height], file).toEqual([512, 512]);
    }
  });
});
