// A team's club colours on the dashboard. The app began as Olympic FC's, so
// its brand colour (--pitch, and the light and dark shades made from it) is
// Olympic red. A team of another club the app knows wears that club's colour
// instead: the page stays white, and every red that is the brand (buttons,
// the active tab, headings, links, today on the calendar) becomes the club's.
// Reds that MEAN something (a player who is out, a loss) stay red.
//
// Each colour is the club's own, taken from its crest (public/crests) and,
// where that colour is too light to carry white text (the orange of Easts or
// Lions, the gold of Wynnum), darkened until white text on it reads (WCAG AA,
// 4.5:1). test/clubTheme.test.js holds every colour to that.
//
// All pure: no network, nothing stored.
import { clubKeyFor } from "@/lib/clubs";
import { clubEntry } from "@/lib/clubDirectory";

export const DEFAULT_THEME = "#C8102E"; // Olympic red, the app's own

// key (as in lib/clubDirectory.js and lib/clubs.js) -> the club's colour.
export const CLUB_THEMES = {
  "olympic-fc": "#C8102E",             // red
  "eastern-suburbs": "#C2410C",        // Tigers orange
  "lions-fc": "#C2410C",               // Lions orange
  "brisbane-city": "#0B4F82",          // City blue
  "gold-coast-knights": "#B91C1C",     // Knights red
  "gold-coast-united": "#0A3A8C",      // United navy
  "moreton-city-excelsior": "#B0182F", // Excelsior crimson
  "rochedale-rovers": "#157A3E",       // Rovers green
  "logan-lightning": "#8F0F23",        // Lightning maroon
  "wynnum-wolves": "#7A6200",          // Wolves gold
  "peninsula-power": "#1D4ED8",        // Power blue
  "sunshine-coast-wanderers": "#26221A", // Wanderers black
  "redlands-united": "#B91C1C",        // Redlands red
  "brisbane-strikers": "#1E40AF",      // Strikers blue
  "springfield-united": "#0B2C6B",     // Springfield navy
  "st-george": "#1B2A5C",              // St George navy
  "oxley-united": "#C81414",           // Oxley red
  "mitchelton": "#14532D",             // Mitchelton green
  "holland-park-hawks": "#B91C1C"      // Hawks red
};

// A club's coloured sides (lib/clubs.js) wear the club's colour.
const SIDES = { "olympic-red": "olympic-fc", "lions-orange": "lions-fc", "lions-blue": "lions-fc", "springfield-strikers": "springfield-united" };

// The club a team belongs to, as a key: the club chosen in team setup
// (team.club: a directory key, or a club's name as typed), else the club its
// name says (e.g. "Lions FC U9 Orange"). Null when neither is a club we know.
export function teamClubKey(team) {
  if (!team) return null;
  const chosen = typeof team.club === "string" ? team.club.trim() : "";
  if (chosen) {
    const k = clubEntry(chosen)?.key || clubKeyFor(chosen);
    if (k) return SIDES[k] || k;
    return null; // a club was named that we don't know: keep the app's own colour
  }
  const k = clubKeyFor(team.name);
  return k ? SIDES[k] || k : null;
}

// The colour a team's pages are drawn in.
export const teamColour = (team) => CLUB_THEMES[teamClubKey(team)] || DEFAULT_THEME;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
// Part `t` of the way from colour a to colour b.
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));

// WCAG relative luminance and contrast ratio, for the tests and for anyone
// adding a club.
export function luminance(h) {
  const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// The brand tokens for a colour: the colour itself, a dark shade (pressed
// buttons, deep headings), a light tint (the active tab, home tags, today)
// and a fainter one (your own child's row).
export function themeTokens(colour) {
  return {
    "--pitch": colour,
    "--pitch-d": mix(colour, "#000000", 0.4),
    "--pitch-tint": mix(colour, "#FFFFFF", 0.9),
    "--row-mine": mix(colour, "#FFFFFF", 0.96)
  };
}

// The pages that wear the colours: the dashboard (its tokens are on :root),
// the sign-in shell's splash pages and My teams (.auth, components/AuthShell.jsx)
// and club admin and the league page (.adm, components/AdminShell.jsx). Each
// stylesheet sets its own tokens; "html " in front outranks them all.
const SCOPE = "html:root,html .auth,html .adm";
const rule = (colour) => SCOPE + "{" + Object.entries(themeTokens(colour)).map(([k, v]) => `${k}:${v};`).join("") + "}";

// The dashboard's stylesheet for its team's colours. Always written, even for
// Olympic red: the page may have been drawn first in another club's colours
// (the club_theme cookie, below, from a team opened before), and the team now
// open decides.
export const themeCss = (team) => rule(teamColour(team));

// The club a browser last opened a team of, kept so the pages around the
// dashboard (club admin, My teams, the splash pages) wear the same colours.
// The dashboard writes it (lib/clubTheme.js rememberClub); signing out drops it.
export const THEME_COOKIE = "club_theme";

// A club key with colours of its own, or null: what the cookie may hold.
export function themeKey(v) {
  const k = String(v || "").trim();
  const key = SIDES[k] || k;
  return Object.prototype.hasOwnProperty.call(CLUB_THEMES, key) ? key : null;
}

// The root layout's stylesheet for club `key` (a club's own address, else the
// cookie): "" for none, or for Olympic, so those pages are exactly as they were.
export function pageThemeCss(key) {
  const k = themeKey(key);
  return k && CLUB_THEMES[k] !== DEFAULT_THEME ? rule(CLUB_THEMES[k]) : "";
}

// Keep the club of the team now open (browser only). A team of a club with no
// colours of its own forgets it, so the pages around go back to Olympic red.
export function rememberClub(team) {
  if (typeof document === "undefined") return;
  const k = themeKey(teamClubKey(team));
  document.cookie = k
    ? `${THEME_COOKIE}=${k}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
    : `${THEME_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

// The club a club admin (or super admin) runs, for club admin's colours:
// the club of the teams they hold a role of their own on (coach, parent,
// player: memberships without `club`, lib/directory.js), else the club most
// of the site's teams belong to. Only clubs with colours count; null when no
// team names one. `teams`: [{ slug, team }] with each team's document's team.
export function adminClubKey(memberships, teams) {
  const keyOf = new Map((teams || []).map((t) => [t.slug, themeKey(teamClubKey(t.team))]));
  const most = (slugs) => {
    const n = new Map();
    for (const s of new Set(slugs)) { const k = keyOf.get(s); if (k) n.set(k, (n.get(k) || 0) + 1); }
    let best = null;
    for (const [k, c] of n) if (!best || c > n.get(best)) best = k;
    return best;
  };
  const own = (memberships || []).filter((m) => m && !m.club).map((m) => m.teamSlug);
  return most(own) || most((teams || []).map((t) => t.slug));
}

// Club admin's stylesheet for the admin's club: written even for Olympic, so
// it stands over another club's colours the club_theme cookie put on the
// page. "" for no club, which leaves the cookie's.
export function adminThemeCss(key) {
  const k = themeKey(key);
  return k ? rule(CLUB_THEMES[k]) : "";
}
