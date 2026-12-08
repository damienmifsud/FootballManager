// Pure access-decision helpers for the edge middleware. Deliberately free of
// NextAuth / NextResponse so the routing rules stay edge-safe and can be unit
// tested without standing up the whole auth stack.

// "/manifest.webmanifest" and "/icons" are what a phone reads to put the site
// on its home screen (app/manifest.js, app/icons). A browser asks for the
// manifest without the sign-in cookie, and both show only what the sign-in page
// already does: the site's name and crest. The public site (lib/publicSite.js,
// components/site) is open to anyone: "/welcome", its overview, and "/for",
// its page for each side of a team, with what they load ("/site-assets": the
// stylesheet and a demo crest), the picture shown when a link to them is
// shared ("/share.png"), and what search engines read ("/robots.txt",
// "/sitemap.xml"), and where its register interest form sends an entry
// ("/api/register-interest", which itself lets only the super admin read them).
// None of it holds any team's data, only what the service is, its demo phones
// and the way to sign in.
// AI assistants (MCP, lib/mcp): "/api/mcp" takes a Bearer token, which the
// route checks itself, and answers 401 with the address of its sign-in
// details ("/.well-known"); "/oauth" is that sign-in: the consent page checks
// who is signed in itself (so it can send someone to /login and back), and
// the token, registration and revocation endpoints are for the apps.
// "/api/session-plan/inbox/notify" is where Microsoft says mail has arrived
// and a scheduled job may look for plans sent by email: the route checks
// Microsoft's secret and the job's key itself, and holds nothing to read.
export const PUBLIC_PATHS = ["/login", "/api/auth", "/api/login", "/api/calendar", "/api/sync", "/crests", "/manifest.webmanifest", "/icons",
  "/welcome", "/for", "/site-assets", "/share.png", "/robots.txt", "/sitemap.xml", "/api/register-interest",
  "/api/mcp", "/.well-known", "/oauth", "/api/session-plan/inbox/notify"];

// A path is public if it equals a public entry or sits under it ("/x/..."),
// so "/loginX" is NOT public — only "/login" and "/login/...".
export function isPublicPath(pathname) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

// Routes a scheduled job reaches with its key (CRON_SECRET as a Bearer token,
// lib/cronAuth.js). A request to one of these that carries a Bearer token is
// passed on to the route, which checks the key itself and treats anything else
// as an ordinary signed-out request. Exact paths only. (/api/sync is public
// outright, as it always was: a pinger may send its key as ?key=.)
export const KEYED_PATHS = ["/api/dribl"];
export const isKeyedPath = (pathname) => KEYED_PATHS.includes(pathname);

// Does an Authorization header carry a Bearer token? Whether it is the right
// one is for the route to say.
export const hasBearer = (header) => /^Bearer \S/.test(typeof header === "string" ? header : "");

// Valid legacy (team-code) session cookie values, from TEAMS or SITE_PASSWORD.
export function legacyPasswords(env = process.env) {
  if (env.TEAMS) {
    try { return JSON.parse(env.TEAMS).map((t) => t && t.password).filter(Boolean); } catch {}
  }
  return env.SITE_PASSWORD ? [env.SITE_PASSWORD] : [];
}

// What should the middleware do with this request? Returns:
//   "allow"        - let it through
//   "unauthorized" - API request, respond 401
//   "login"        - page request, redirect to /login
// Inputs are plain values so the decision is trivially testable:
//   authOn    - account login (AUTH_SECRET) enabled
//   authed    - request carries a valid Auth.js session
//   cookie    - already URL-decoded site_auth cookie (legacy mode)
//   passwords - valid legacy passwords (from legacyPasswords())
//   bearer    - the request carries a Bearer token (hasBearer())
//   mainSite  - made to FootballMGR's own address (isMainSite(), lib/siteIdentity.js),
//               where "/" is the public site's overview, open to anyone
export function decideAccess({ pathname, authOn, authed, cookie, passwords, bearer = false, mainSite = false }) {
  if (isPublicPath(pathname)) return "allow";
  if (mainSite && pathname === "/") return "allow";
  if (bearer && isKeyedPath(pathname)) return "allow";
  const ok = authOn ? !!authed : (!!cookie && passwords.includes(cookie));
  if (ok) return "allow";
  return pathname.startsWith("/api/") ? "unauthorized" : "login";
}
