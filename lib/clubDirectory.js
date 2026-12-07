// The clubs the app knows by name, built in so team setup can offer them as
// the admin types (components/TeamWizard.jsx), and the colours a playing kit
// can be. Choosing a club here decides the logo a team shows (the club's
// crest, when lib/clubs.js has artwork for it) and pre-fills its home and
// away kit colours. All pure: no network, nothing stored.
import { clubByKey } from "@/lib/clubs";

// The colours a kit can be. `key` is what a team's document holds
// (team.kit.home / team.kit.away), `name` how it is said in a sentence
// ("Home kit (sky blue)") and `hex` the swatch, and the shirts on the match
// day planner's pitch. Red and royal blue are the two the app has always
// drawn its kits in, so a team that never chose colours looks as it did.
export const KIT_COLOURS = [
  { key: "red", name: "red", hex: "#C8102E" },
  { key: "maroon", name: "maroon", hex: "#7A1F3D" },
  { key: "orange", name: "orange", hex: "#F27A1A" },
  { key: "yellow", name: "yellow", hex: "#F5C518" },
  { key: "green", name: "green", hex: "#1E9E4A" },
  { key: "dark-green", name: "dark green", hex: "#0F5132" },
  { key: "sky", name: "sky blue", hex: "#6CB4EE" },
  { key: "blue", name: "royal blue", hex: "#2857C4" },
  { key: "navy", name: "navy", hex: "#14213D" },
  { key: "purple", name: "purple", hex: "#6B3FB8" },
  { key: "pink", name: "pink", hex: "#E86AA6" },
  { key: "white", name: "white", hex: "#FFFFFF" },
  { key: "grey", name: "grey", hex: "#8A9099" },
  { key: "black", name: "black", hex: "#111418" },
  { key: "brown", name: "brown", hex: "#6B4423" }
];

// A palette colour by its key, or null for anything else.
export const kitColour = (key) => KIT_COLOURS.find((c) => c.key === key) || null;

// One entry per club: { key, name, also, kit, squadiOrg }.
//   key: where the club is already in lib/clubs.js CLUBS it is the SAME key,
//     so its crest is found with clubByKey(key). Only the club itself is
//     listed, never its colour-named sides (olympic-red, lions-orange).
//   also: other ways the name is written, which the search and an exact match
//     also answer to.
//   kit: the club's home and away jersey colours (palette keys), where known.
//     They were read off the pictures in Football Queensland's kit register
//     for the FQ Academy, 2026
//     (https://footballqueensland.com.au/wp-content/uploads/2026/02/FQ-Kit-Register-2026-FQ-Academy.pdf):
//     the jersey's main colour only, not shorts, socks or trim. They are a
//     starting point for team setup, which the admin can change; a club not
//     in the register, or with only one jersey pictured, has none or one.
//   squadiOrg: the club's organisation number on Squadi. Null for every club
//     for now: a later stage fills these in, to find a team's draw from its
//     club. Nothing reads it yet.
const club = (key, name, kit, also) => ({ key, name, ...(also ? { also } : {}), ...(kit ? { kit } : {}), squadiOrg: null });
export const CLUB_DIRECTORY = [
  club("brighton-bulldogs", "Brighton Bulldogs", { home: "white", away: "red" }),
  club("brisbane-city", "Brisbane City FC", { home: "sky", away: "navy" }),
  club("brisbane-strikers", "Brisbane Strikers", null, ["Brisbane Strikers FC"]),
  club("caboolture-sports", "Caboolture Sports FC"),
  club("capalaba", "Capalaba FC", null, ["Capalaba Bulldogs"]),
  club("coomera", "Coomera", { home: "maroon", away: "sky" }, ["Coomera Colts", "Coomera FC"]),
  club("eastern-suburbs", "Eastern Suburbs FC", { home: "brown", away: "white" }, ["Easts", "Easts FC"]),
  club("gold-coast-knights", "Gold Coast Knights FC", { home: "maroon", away: "black" }),
  club("gold-coast-united", "Gold Coast United FC", { home: "dark-green", away: "sky" }),
  club("grange-thistle", "Grange Thistle", { home: "orange", away: "sky" }, ["Grange Thistle FC"]),
  club("holland-park-hawks", "Holland Park Hawks", { home: "red", away: "grey" }, ["Holland Park Hawks FC"]),
  club("ipswich-fc", "Ipswich FC"),
  club("ipswich-knights", "Ipswich Knights", { home: "green" }, ["Ipswich Knights FC"]),
  club("lions-fc", "Lions FC", { home: "orange", away: "white" }, ["Queensland Lions"]),
  club("logan-lightning", "Logan Lightning FC", { home: "maroon", away: "white" }),
  club("magic-united", "Magic United", { home: "blue", away: "white" }, ["Magic United FC"]),
  club("mitchelton", "Mitchelton FC", { home: "dark-green", away: "grey" }),
  club("mfc-kangaroos", "Moggill FC (MFC Kangaroos)", null, ["Moggill FC", "MFC Kangaroos"]),
  club("moreton-city-excelsior", "Moreton City Excelsior FC", { home: "black", away: "white" }, ["Moreton City"]),
  club("noosa-lions", "Noosa Lions", null, ["Noosa Lions FC"]),
  club("north-lakes-united", "North Lakes United", { home: "blue", away: "grey" }, ["North Lakes United FC"]),
  club("north-star", "North Star FC"),
  club("olympic-fc", "Olympic FC", { home: "red", away: "navy" }, ["Brisbane Olympic"]),
  club("oxley-united", "Oxley United FC"),
  club("peninsula-power", "Peninsula Power", { home: "blue", away: "white" }, ["Peninsula Power FC"]),
  club("pine-hills", "Pine Hills FC"),
  club("redlands-united", "Redlands United", { home: "red", away: "black" }, ["Redlands United FC"]),
  club("ripley-valley", "Ripley Valley FC"),
  club("robina-city", "Robina City", { home: "navy", away: "white" }, ["Robina City FC"]),
  club("rochedale-rovers", "Rochedale Rovers FC", { home: "yellow", away: "blue" }),
  club("samford-rangers", "Samford Rangers", { home: "sky", away: "black" }, ["Samford Rangers FC"]),
  club("southside-eagles", "Southside Eagles", null, ["Southside Eagles FC"]),
  club("springfield-united", "Springfield United FC"),
  club("st-george", "St George Willawong FC", null, ["St George Willawong", "Saint George Willawong FC"]),
  club("sunshine-coast-wanderers", "Sunshine Coast Wanderers", { home: "black", away: "yellow" }, ["Sunshine Coast Wanderers FC"]),
  club("swq-thunder", "SWQ Thunder", null, ["South West Queensland Thunder"]),
  club("taringa-rovers", "Taringa Rovers", { home: "blue", away: "white" }, ["Taringa Rovers FC"]),
  club("the-gap", "The Gap FC", { home: "yellow", away: "pink" }),
  club("uqfc", "UQFC", { home: "sky", away: "white" }, ["UQ FC", "University of Queensland FC"]),
  club("virginia-united", "Virginia United", { home: "red", away: "white" }, ["Virginia United FC"]),
  club("wynnum-wolves", "Wynnum Wolves FC", { home: "yellow", away: "white" })
];

// A name as typed, for comparing: lower case, single spaces.
const typed = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
// A name with its case, spacing and punctuation taken out, for an exact
// match: "uq fc", "UQFC" and "U.Q.F.C." are the same club.
const squashed = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const namesOf = (c) => [c.name, ...(c.also || [])];

// The clubs to offer for what has been typed so far: those with a name (or
// another spelling) that starts with it first, then those with it anywhere
// in a name, each group in the directory's (alphabetical) order. Nothing for
// an empty box.
export function searchClubs(q, max = 8) {
  const text = typed(q);
  if (!text) return [];
  const starts = [], within = [];
  for (const c of CLUB_DIRECTORY) {
    const names = namesOf(c).map(typed);
    if (names.some((n) => n.startsWith(text))) starts.push(c);
    else if (names.some((n) => n.includes(text))) within.push(c);
  }
  return [...starts, ...within].slice(0, Math.max(0, max));
}

// The directory's entry for a team's club: by its key, or by its name (or
// another spelling) written exactly, whatever the case, spacing or
// punctuation. Null for a club that isn't in the directory.
export function clubEntry(v) {
  if (typeof v !== "string" || !v.trim()) return null;
  const key = v.trim();
  const byKey = CLUB_DIRECTORY.find((c) => c.key === key);
  if (byKey) return byKey;
  const s = squashed(v);
  if (!s) return null;
  return CLUB_DIRECTORY.find((c) => namesOf(c).some((n) => squashed(n) === s)) || null;
}

// A team's club in words: the directory's name for it, else what was typed.
export const clubName = (v) => clubEntry(v)?.name || (typeof v === "string" ? v.trim() : "");

// The built-in crest for a team's club (a path in public/crests), or "" when
// the club isn't in the directory or has no artwork here.
export const clubCrest = (v) => clubByKey(clubEntry(v)?.key)?.crest || "";

// Whether two kit colours are too alike to tell two teams apart on a pitch:
// the same colour, or one of these close pairs. The list is kept short on
// purpose, to the pairs a referee would ask one team to change for: dark
// against dark and the neighbouring shades of one colour. Anything not a
// palette colour never clashes.
const CLOSE = [
  ["red", "maroon"], ["red", "orange"], ["maroon", "brown"],
  ["orange", "yellow"],
  ["green", "dark-green"],
  ["sky", "blue"], ["blue", "navy"], ["navy", "black"], ["navy", "purple"],
  ["white", "grey"]
];
export function coloursClash(a, b) {
  if (!kitColour(a) || !kitColour(b)) return false;
  return a === b || CLOSE.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}
