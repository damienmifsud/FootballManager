// FootballMGR's public site: the page about the service and one page for each
// side of a team (components/site, built from the design canvas by
// scripts/public-site/convert.mjs). Which page is where, what it tells search
// engines and the apps a link is shared to, and whether prices show.
//
// Pure, with plain inputs, so it tests like lib/access.js.
import { SITE_PAGES } from "@/components/site/content";
import { isMainSite, SITE_DOMAIN } from "@/lib/siteIdentity";
import { isDevSite } from "@/lib/siteEnv";

// The address the public site is indexed and shared at.
export const SITE_ORIGIN = "https://www." + SITE_DOMAIN;
export const SHARE_IMAGE = "/share.png";

// Prices show only when the server is started with SHOW_PRICING=1. Off unless
// set, so they can be turned on later without a code change: until then every
// page builds its "coming soon" copy and leaves the priced copy out of the page.
export function showPricing(env = process.env) {
  return String(env?.SHOW_PRICING || "").trim() === "1";
}

// The overview, and the page for one side of a team (/for/<key>), or null.
export const OVERVIEW = SITE_PAGES.find((p) => p.key === "overview");
export function pageFor(who) {
  const page = SITE_PAGES.find((p) => p.key === who && p.route);
  return page || null;
}
export const FOR_PAGES = SITE_PAGES.filter((p) => p.route);

// Where the overview is at this address. On FootballMGR's own address it is
// "/" (app/page.jsx); anywhere else "/" is a team's, so it is /welcome.
export const overviewPath = (host) => (isMainSite(host) ? "/" : "/welcome");

// A page's path on the main site, where it is indexed.
const pathOf = (page) => page.route || "/";

// Search engines may index FootballMGR's own address only: never a development
// site, and never a club's address, where the same pages also open.
export function indexable({ host, env = process.env } = {}) {
  return isMainSite(host) && !isDevSite(env);
}

// The page's own tags (generateMetadata), over the site's from app/layout.jsx:
// its title and description, the address it is filed under, and the card an
// app draws when the link is shared (the logo tile, app/share.png).
export function metadataForPage(page, { host, env = process.env } = {}) {
  const url = SITE_ORIGIN + pathOf(page);
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: url },
    openGraph: {
      type: "website", locale: "en_AU", siteName: "FootballMGR", url,
      title: page.title, description: page.description,
      images: [{ url: SITE_ORIGIN + SHARE_IMAGE, width: 1200, height: 630, alt: "FootballMGR" }]
    },
    twitter: { card: "summary_large_image", title: page.title, description: page.description, images: [SITE_ORIGIN + SHARE_IMAGE] },
    robots: indexable({ host, env }) ? { index: true, follow: true } : { index: false, follow: false }
  };
}

// robots.txt: the main site lets search engines in and names its sitemap.
// Every other address (a development site, a club's) turns them away.
export function robotsTxt({ host, env = process.env } = {}) {
  if (!indexable({ host, env })) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}

// sitemap.xml: the public site's pages, at the main site's address.
export function sitemapXml() {
  const urls = SITE_PAGES.map((p) => `  <url><loc>${SITE_ORIGIN + pathOf(p)}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
