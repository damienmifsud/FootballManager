// FootballMGR's sign-in page (/login, components/site/SignInPage.jsx), built
// from the design canvas's two sign-in artboards (design/public-site-2026-12):
// which one an address gets, its title, and where its links go. Pure, with
// plain inputs, so it tests like lib/access.js.
//
//   "main" - Login.dc.html, "Sign in": www.footballmgr.au, and any address
//            that isn't a club's. The site's header and footer, and a "Your
//            club" picker listing the clubs that have their own address.
//   "club" - LoginClub.dc.html: a club's own address (siteIdentity kind
//            "club"; on a development site, SITE_CLUB decides). A slim top bar
//            and footer, and the club's branding on the card.
import { CLUBS, clubByKey } from "@/lib/clubs";
import { CLUB_THEMES, themeKey } from "@/lib/clubTheme";
import { isMainSite, siteIdentity, SITE_DOMAIN } from "@/lib/siteIdentity";
import { isDevSite } from "@/lib/siteEnv";
import { SITE_ORIGIN, overviewPath } from "@/lib/publicSite";

// A club as the card shows it: its crest (public/crests), its colour (its own,
// else its colours on the team hub, lib/clubTheme.js), and its
// own address. A club with no colour of its own yet is shown in FootballMGR's
// green (SignInCard.jsx). One with no address of its own (named by SITE_CLUB)
// shows the address the page is at.
function clubCard(club, host = "") {
  const address = club.site ? club.site + "." + SITE_DOMAIN : String(host).trim().toLowerCase().replace(/:\d+$/, "");
  return { key: club.key, name: club.name, crest: club.crest, colour: club.colour || CLUB_THEMES[themeKey(club.key)] || null, address };
}

// The "Your club" picker's list: the clubs with their own address (lib/clubs.js `site`).
export const SITE_CLUBS = CLUBS.filter((c) => c.site).map((c) => clubCard(c));

// The sign-in page for the address `host`:
//   { kind: "main", title, home, clubs } - home: where the overview is, for the
//       canvas's links to the site's pages ("/" at www, else /welcome)
//   { kind: "club", title, club, about, change } - about: "About FootballMGR"
//       and the logo; change: "Not Olympic FC?". Both go to FootballMGR's own
//       address, except on a development site, where they stay on it.
// FootballMGR's own address is always "main", whatever SITE_CLUB says.
export function signInSite({ host, env = process.env } = {}) {
  const id = isMainSite(host) ? null : siteIdentity({ host, env });
  const club = id && id.kind === "club" ? clubByKey(id.key) : null;
  if (!club) return { kind: "main", title: "Sign in · FootballMGR", home: overviewPath(host), clubs: SITE_CLUBS };
  const dev = isDevSite(env);
  return {
    kind: "club",
    title: `Sign in · ${club.name} team hub`,
    club: clubCard(club, host),
    about: dev ? overviewPath(host) : SITE_ORIGIN + "/",
    change: dev ? "/login" : SITE_ORIGIN + "/login"
  };
}

// What /login's ?error= asks the card for. Auth.js sends a sign-in that went
// wrong back here (auth.config.js pages): "Verification" is a sign-in link
// already used or out of date, which gets "That link has expired"; anything
// else gets the form with one line over it. null for none.
export function signInError(value) {
  const error = String((Array.isArray(value) ? value[0] : value) ?? "").trim();
  if (!error) return null;
  return error === "Verification" ? "expired" : "failed";
}

// Where to go once signed in, from /login's ?callbackUrl=: only back to an
// AI assistant's consent page (app/oauth/authorize), /connect or the club's
// chat (/assistant), the pages that send people here and want them back, and
// never another address ("//evil.example", "/\\evil", a tab hidden in the
// path). "/" otherwise.
const RETURN_PATHS = ["/oauth/authorize", "/connect", "/assistant"];
export function returnTo(value) {
  const v = String((Array.isArray(value) ? value[0] : value) ?? "");
  if (!v.startsWith("/") || v.startsWith("//") || v.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(v)) return "/";
  let u;
  try { u = new URL(v, "https://site.invalid"); } catch { return "/"; }
  if (u.origin !== "https://site.invalid" || !RETURN_PATHS.includes(u.pathname)) return "/";
  return u.pathname + u.search;
}

// The address sign-in finishes at (AUTH_URL's), when that isn't the address
// asked for: "https://olympicfc.footballmgr.au" at www.footballmgr.au, "" at
// the club's own. A sign-in with a mobile and a code has to be done there, as
// it signs the person in at the address it is typed at.
export function finishAt({ host, env = process.env } = {}) {
  let url;
  try { url = new URL(String(env?.AUTH_URL || env?.NEXTAUTH_URL || "").trim()); } catch { return ""; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  const here = String(host || "").trim().toLowerCase().replace(/\.$/, "");
  return !here || url.host.toLowerCase() === here ? "" : url.origin;
}
