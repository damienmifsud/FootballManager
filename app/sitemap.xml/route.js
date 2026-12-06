import { hostFrom } from "@/lib/siteIdentity";
import { indexable, sitemapXml } from "@/lib/publicSite";

// sitemap.xml: the public site's pages at www.footballmgr.au. Served there
// only: anywhere else robots.txt turns search engines away, and there is no
// sitemap to find (lib/publicSite.js). Open to anyone (lib/access.js).
export async function GET(req) {
  if (!indexable({ host: hostFrom(req.headers) })) return new Response("Not found", { status: 404 });
  return new Response(sitemapXml(), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "private, max-age=3600" }
  });
}
