// "Find your team" / "Find your club", on the public site's register form
// (components/site/useSiteState.js, from the canvas's Main.dc.html). It
// searches what the app already holds, never Squadi itself: the teams and
// clubs seen in the Squadi draws the app syncs (the club logo library,
// lib/clubLogoStore.js) and the clubs it knows by name (lib/clubs.js).
//
// What a visitor sees of a team is only what any draw on Squadi shows: its
// name, the age group and boys or girls read from that name, and whether its
// club is Olympic FC (for the crest; any other club shows its initials).
// Nothing a team keeps in the app is searched or shown.
//
// Reading a team's name: Squadi writes them as the club, then the age group,
// then anything else ("Olympic FC U9 Reds", "Lions FC U12 Girls Blue").
//   age group  the first "U" and a number from 6 to 18, as a whole word ("U9",
//              "U-9", "U09" all read as U9). None: no age group.
//   boys/girls "Girls", "Women" or "Womens" anywhere in the name is girls;
//              "Boys" is boys. Neither: not said (most boys' teams don't say).
//   division   not in a team's name, and not kept for the draws' teams yet,
//              so the form offers "Not sure" until it is.
import { CLUBS, clubKeyFor } from "@/lib/clubs";
import { guessClubName } from "@/lib/clubLogos";

export const FIND_MIN = 2;      // characters before a search
export const FIND_MAX = 5;      // results at most
export const QUERY_MAX = 60;    // characters of a search kept
export const AGES = ["U6", "U7", "U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16", "U17", "U18"];

const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);

// "U9" from a team's name, or "".
export function ageOf(name) {
  for (const w of String(name || "").split(/[\s/()]+/)) {
    const m = /^u-?0*(\d{1,2})[a-z]?$/i.exec(w.replace(/[.,]+$/, ""));
    if (m && +m[1] >= 6 && +m[1] <= 18) return "U" + +m[1];
  }
  return "";
}

// "Girls", "Boys" or "" from a team's name.
export function genderOf(name) {
  const w = new Set(words(name));
  if (w.has("girls") || w.has("women") || w.has("womens")) return "Girls";
  if (w.has("boys")) return "Boys";
  return "";
}

// A club's name from a team's: the words before its age group. A club in the
// library is known by the names of the teams it was seen with, never its own
// ("Seaside FC U10 Girls Pearl"), so its name is read the same way.
const clubOf = (teamName) => guessClubName(String(teamName || "").replace(/\//g, " "));

const isOlympic = (name) => /^olympic/.test(clubKeyFor(name) || "");

// The index, from the logo library (cleanLibrary's shape): { teams, clubs },
// each sorted by name. Only what came from Squadi, and nothing the admin hid.
export function buildIndex(lib) {
  const clubsByRef = lib?.clubs || {};
  const hidden = lib?.manual || {};
  const teams = new Map();
  for (const [ref, t] of Object.entries(lib?.teams || {})) {
    if (!t?.name || t.from !== "Squadi" || hidden[ref]?.hidden) continue;
    const club = clubOf(clubsByRef[t.club]?.names?.[0] || t.name);
    const key = t.name.toLowerCase();
    if (teams.has(key)) continue;
    teams.set(key, { name: t.name, club, age: ageOf(t.name), gender: genderOf(t.name), olympic: isOlympic(t.name) });
  }
  const clubs = new Map();
  const addClub = (name) => {
    const n = String(name || "").trim();
    if (n && !clubs.has(n.toLowerCase())) clubs.set(n.toLowerCase(), { name: n, olympic: isOlympic(n) });
  };
  for (const c of CLUBS) if (!/ (Red|Blue|Orange)$|Strikers$/.test(c.name)) addClub(c.name);
  for (const [ref, c] of Object.entries(clubsByRef)) if (c?.from === "Squadi" && !hidden[ref]?.hidden && c.names?.[0]) addClub(clubOf(c.names[0]));
  for (const t of teams.values()) if (!clubs.has(t.club.toLowerCase())) addClub(t.club);
  const byName = (a, b) => a.name.localeCompare(b.name, "en", { numeric: true });
  return { teams: [...teams.values()].sort(byName), clubs: [...clubs.values()].sort(byName) };
}

// A search as typed, cleaned: at most QUERY_MAX characters, one line.
export const cleanQuery = (q) => String(q ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, QUERY_MAX);

// Every word typed is in the team's name, age group or boys/girls.
const matches = (text, q) => {
  const want = words(q);
  const have = words(text).join(" ");
  return want.length > 0 && want.every((w) => have.includes(w));
};

// Up to FIND_MAX teams or clubs for a search, or [] under FIND_MIN characters.
export function findTeams(index, q) {
  const query = cleanQuery(q);
  if (query.length < FIND_MIN) return [];
  return index.teams.filter((t) => matches(`${t.name} ${t.age} ${t.gender}`, query)).slice(0, FIND_MAX)
    .map(({ name, club, age, gender, olympic }) => ({ name, club, age, gender, olympic }));
}
export function findClubs(index, q) {
  const query = cleanQuery(q);
  if (query.length < FIND_MIN) return [];
  return index.clubs.filter((c) => matches(c.name, query)).slice(0, FIND_MAX).map(({ name, olympic }) => ({ name, olympic }));
}
