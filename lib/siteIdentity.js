// Who a site is to the phone it is installed on: the name under its icon and
// the picture on it. A club's own site (olympicfc.footballmgr.au) carries that
// club's name and crest; any other address is FootballMGR. The manifest
// (app/manifest.js), the icons (app/icons/[name]/route.jsx) and the page's own
// tags (app/layout.jsx) all ask here, so they can never disagree.
//
// Pure, with plain inputs, so it tests like lib/access.js. An iPhone keeps the
// name and icon it was given when the site was added to its home screen, so
// what this returns for a live site should change only on purpose.
import { CLUBS, clubByKey } from "@/lib/clubs";
import { isDevSite } from "@/lib/siteEnv";

// A club's site is one label in front of this: <label>.footballmgr.au, matched
// to the club's `site` in lib/clubs.js.
export const SITE_DOMAIN = "footballmgr.au";

// The page ground (--paper), which is also the colour a phone puts around the
// installed app: its status bar, and on Android the screen shown as it opens.
export const PAPER = "#F4F4F3";
export const DESCRIPTION = "Fixtures, results, training, duties and stats.";

// What an icon is drawn on. A development site's is navy, the colour of its
// strip across the page (components/DevBanner.jsx), so its icon is never taken
// for the real one's on a phone that has both.
const GROUND_CLUB = "#FFFFFF";
const GROUND_PRODUCT = "#15171A";
const GROUND_DEV = "#1F3A5F";

// The icons a site serves, by file name, each a square of `size` pixels.
// `maskable` is the one Android may crop to any shape, a circle at the
// tightest, so its artwork sits further inside the edge.
const ICONS = {
  "icon-192.png": { size: 192 },
  "icon-512.png": { size: 512 },
  "maskable-512.png": { size: 512, maskable: true },
  "apple-180.png": { size: 180 }
};
export const ICON_NAMES = Object.keys(ICONS);
const iconPath = (name) => "/icons/" + name;

// How much of the icon its artwork takes. A crest is a circle this share of
// the icon across; inside 80% is safe from any crop a maskable icon can get.
// The FM mark is this share of the icon tall (and, at its own proportions,
// 45.6% across), which is inside that circle already.
const CREST_SHARE = 0.84;
const CREST_SHARE_MASKABLE = 0.72;
const MARK_SHARE = 0.36;

// The first of a header's values. A chain of proxies can leave several,
// comma-separated; the first is the address the person asked for.
const first = (value) => String(value || "").split(",")[0].trim();

// The address a request was made to, as the app/api/feedinfo route reads it.
export function hostFrom(headers) {
  const get = (name) => (headers && typeof headers.get === "function" ? headers.get(name) : "");
  return first(get("x-forwarded-host")) || first(get("host"));
}

// An address as it is compared: lower-cased, any port and final dot dropped.
const normalise = (host) => String(host || "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

// The club whose site this address is, or null: exactly one label in front of
// footballmgr.au, and that label a club's `site`. So footballmgr.au itself,
// www.footballmgr.au and a.olympicfc.footballmgr.au are nobody's.
function clubForHost(host) {
  const address = normalise(host);
  const tail = "." + SITE_DOMAIN;
  if (!address.endsWith(tail)) return null;
  const label = address.slice(0, -tail.length);
  if (!label || label.includes(".")) return null;
  return CLUBS.find((c) => c.site === label) || null;
}

// FootballMGR's own address, footballmgr.au or www.footballmgr.au, where "/"
// is the public site's overview (components/site, lib/publicSite.js) and not a team's.
// The address alone decides, never SITE_CLUB: a development site, or the
// service's onrender.com address, keeps its team at "/" and shows the page at
// /welcome. footballmgr.au itself is redirected to www by Render before the
// app sees it, but would get the same page if it ever weren't.
export function isMainSite(host) {
  const address = normalise(host);
  return address === SITE_DOMAIN || address === "www." + SITE_DOMAIN;
}

// The club this site is, or null for FootballMGR. SITE_CLUB in the site's
// settings is asked first: "none", or a club's key in lib/clubs.js. It is for
// a development site and for a club on its own domain, whose addresses say
// nothing. Any other value is ignored, so a typo can't change a live site's
// icon: the address decides, as if it were not set.
function siteClub(host, env) {
  const set = String(env?.SITE_CLUB || "").trim().toLowerCase();
  if (set === "none") return null;
  return (set && clubByKey(set)) || clubForHost(host);
}

// { kind, key, name, shortName, crest, dev } for the site at `host`.
//   name      - in full: the page title and the installed app's name
//   shortName - under the icon on the home screen
//   crest     - the club's crest in public/crests, or null for the FM mark
// A development site says so in both names, whoever it is.
export function siteIdentity({ host, env = process.env } = {}) {
  const dev = isDevSite(env);
  const club = siteClub(host, env);
  const id = club
    ? { kind: "club", key: club.key, name: club.name + " Team Hub", shortName: club.name, crest: club.crest }
    : { kind: "product", key: "fmgr", name: "FootballMGR", shortName: "FootballMGR", crest: null };
  return dev ? { ...id, name: "Dev · " + id.name, shortName: "Dev site", dev } : { ...id, dev };
}

// The web app manifest: what a phone reads to install the site. Icons are PNG
// only: an SVG among them has made an iPhone fall back to a letter of its own.
export function manifestFor(identity) {
  return {
    name: identity.name,
    short_name: identity.shortName,
    description: DESCRIPTION,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: PAPER,
    theme_color: PAPER,
    lang: "en-AU",
    icons: [
      { src: iconPath("icon-192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: iconPath("icon-512.png"), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: iconPath("maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" }
    ]
  };
}

// The page's own tags (app/layout.jsx). The title is the site's name in full.
// The apple ones are what an iPhone goes by when the site is added to its
// home screen: the picture, and the name it offers. Its status bar keeps dark
// text ("default"), as the page under it is light.
// Next writes `capable` as mobile-web-app-capable only. An iPhone before iOS 26
// opens the site full screen for the manifest or for Apple's own spelling of
// that tag, so `other` adds it: full screen then doesn't rest on the manifest
// alone having been read at the moment the site was added.
export function metadataFor(identity) {
  return {
    title: identity.name,
    description: DESCRIPTION,
    icons: { icon: iconPath("icon-192.png"), apple: iconPath("apple-180.png") },
    appleWebApp: { capable: true, title: identity.shortName, statusBarStyle: "default" },
    other: { "apple-mobile-web-app-capable": "yes" }
  };
}

// What to draw for the icon called `name`, or null if there is no such icon:
//   { size, ground, art: "crest", crest, share } - the club's crest, cut to a
//       circle `share` of the icon across, centred on a flat ground
//   { size, ground, art: "mark", share }         - the white FM mark, `share`
//       of the icon tall, centred; the same drawing whatever the crop
export function iconSpec(identity, name) {
  const icon = Object.hasOwn(ICONS, name) ? ICONS[name] : null;
  if (!icon || !identity) return null;
  if (identity.kind === "club" && identity.crest) {
    return {
      size: icon.size, ground: identity.dev ? GROUND_DEV : GROUND_CLUB,
      art: "crest", crest: identity.crest, share: icon.maskable ? CREST_SHARE_MASKABLE : CREST_SHARE
    };
  }
  return { size: icon.size, ground: identity.dev ? GROUND_DEV : GROUND_PRODUCT, art: "mark", share: MARK_SHARE };
}
