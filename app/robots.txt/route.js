import { hostFrom } from "@/lib/siteIdentity";
import { robotsTxt } from "@/lib/publicSite";

// robots.txt: search engines may index FootballMGR's own address only, never a
// development site or a club's address (lib/publicSite.js). Open to anyone
// (lib/access.js).
export async function GET(req) {
  return new Response(robotsTxt({ host: hostFrom(req.headers) }), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, max-age=3600" }
  });
}
