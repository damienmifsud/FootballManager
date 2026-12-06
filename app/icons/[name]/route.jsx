import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { siteIdentity, hostFrom, iconSpec } from "@/lib/siteIdentity";

// The site's icons, drawn when asked for: /icons/icon-192.png, icon-512.png,
// maskable-512.png and apple-180.png. A phone puts one on its home screen, and
// a browser shows one on the tab. Whose they are follows the site, and what to
// draw is lib/siteIdentity.js's to say (iconSpec): this only draws it.
// The sign-in gate lets them through signed out (PUBLIC_PATHS, lib/access.js).

// The FootballMGR mark: "FM" set in Anton and outlined, so no font is loaded
// to draw it. Neither drawing has any text in it.
const MARK = {
  width: 2230, height: 1760,
  d: "M0 1760V0H704V343H354V623H686V962H354V1760ZM858 1760V0H1394L1542 1073L1689 0H2230V1760H1908V492L1706 1760H1390L1176 492V1760Z"
};

// Kept an hour by the browser or phone that asked, and by nothing in between.
// An hour, not ImageResponse's own year-long "immutable", so a wrong crest
// doesn't stay pinned. "private", because whose icon is drawn follows the
// address the request names (x-forwarded-host, which the person asking can
// set), while a cache in front of the site keeps one picture per link: a
// shared copy could hand one visitor's choice to every phone for an hour.
const HEADERS = { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" };

// A club's crest, read from public/crests on this server and handed to the
// drawing whole, so nothing is fetched over the network to draw an icon. A
// crest that can't be read is an error. One that reads but is cut short would
// draw as the bare ground, so test/homeScreen.test.js checks every crest is a
// whole PNG before it ships.
async function crestImage(crest) {
  const file = path.join(process.cwd(), "public", "crests", path.basename(crest));
  return "data:image/png;base64," + (await readFile(file)).toString("base64");
}

// A whole, even number of pixels: the icons are an even number across, and
// artwork an odd number across can't sit in the middle of one. It lands half a
// pixel to one side.
const even = (n) => 2 * Math.round(n / 2);

async function artwork(spec) {
  if (spec.art === "crest") {
    const across = even(spec.size * spec.share);
    return <img src={await crestImage(spec.crest)} width={across} height={across} style={{ borderRadius: "50%", objectFit: "cover" }} />;
  }
  const tall = even(spec.size * spec.share);
  return (
    <svg width={even(tall * MARK.width / MARK.height)} height={tall} viewBox={`0 0 ${MARK.width} ${MARK.height}`}>
      <path d={MARK.d} fill="#FFFFFF" />
    </svg>
  );
}

async function draw(spec) {
  const drawing = (
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: spec.ground }}>
      {await artwork(spec)}
    </div>
  );
  // Drawn in full before anything is sent, so a drawing that fails is an
  // error (a 500, kept by nobody), not half an icon a browser then keeps.
  return new ImageResponse(drawing, { width: spec.size, height: spec.size }).arrayBuffer();
}

// Each icon is drawn once and kept while the server runs: there are only a
// few, and anyone can ask for them, signed in or not. One that fails to draw
// is not kept, so the next request tries again.
const drawn = new Map();
function pngFor(spec) {
  const key = JSON.stringify(spec);
  if (!drawn.has(key)) {
    const png = draw(spec);
    drawn.set(key, png);
    png.catch(() => drawn.delete(key));
  }
  return drawn.get(key);
}

export async function GET(req, { params }) {
  const { name } = await params;
  const spec = iconSpec(siteIdentity({ host: hostFrom(req.headers) }), name);
  if (!spec) return new Response("Not found", { status: 404 });
  const png = await pngFor(spec);
  return new Response(png, { headers: { ...HEADERS, "Content-Length": String(png.byteLength) } });
}
