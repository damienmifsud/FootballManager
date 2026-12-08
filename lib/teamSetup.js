// Per-team settings for the /admin wizard and the coach's team setup: feature
// flags, what parents see, match-day rules, who may use Suggest, coach-only player fields, the
// match format and the season window. Everything lives on the team document (data.team.*) so the
// dashboard can gate its UI; absent values fall back to sensible defaults
// (features: fruit and goalkeeper duty on, focus on, jersey duty — a new
// duty — off). All pure; the routes call the sanitize* guards server-side.
import { defaultFormatForAgeGroup, parseFormation, fallbackFormation } from "@/lib/planner";
import { ruleLabel } from "@/lib/lineup";
import { kitColour, clubEntry } from "@/lib/clubDirectory";

// Rule text as the coach reads it (rule 1 follows the period count).
export { ruleLabel };

const uid = () => Math.random().toString(36).slice(2, 9);

// ---- Team code -------------------------------------------------------------
// Every team has a code ("red-kanga-42"): the password that picks the team in
// team-code mode, where nobody signs in with an email. With account sign-in,
// the only mode the team setup runs in, nobody types it, so the server makes
// one up when the setup sends none. It must still be unique across teams.
const CODE_WORDS_A = ["red", "gold", "swift", "lucky", "mighty", "brave", "flying", "rapid"];
const CODE_WORDS_B = ["kanga", "roo", "striker", "keeper", "winger", "boot", "goal", "eagle"];
export function friendlyCode() {
  const r = new Uint32Array(3);
  globalThis.crypto.getRandomValues(r);
  return `${CODE_WORDS_A[r[0] % CODE_WORDS_A.length]}-${CODE_WORDS_B[r[1] % CODE_WORDS_B.length]}-${10 + (r[2] % 90)}`;
}

export const DEFAULT_FEATURES = { fruitDuty: true, jerseyDuty: false, gkDuty: true, focus: true, suggest: false, sessionPlans: false, unityTrophy: false };
export const FEATURE_LABELS = {
  fruitDuty: "Fruit duty",
  jerseyDuty: "Jersey duty",
  gkDuty: "Goalkeeper duty",
  focus: "Focus of the week",
  suggest: "Suggest (AI lineup)",
  sessionPlans: "Session plans",
  unityTrophy: "Unity Trophy"
};

// The effective flags for a team object ({} tolerated).
export function teamFeatures(team) {
  return { ...DEFAULT_FEATURES, ...(team?.features || {}) };
}

// Server-side guard: only known keys, coerced to booleans, on top of defaults.
export function sanitizeFeatures(input) {
  const out = { ...DEFAULT_FEATURES };
  if (input && typeof input === "object") {
    for (const k of Object.keys(DEFAULT_FEATURES)) {
      if (k in input) out[k] = !!input[k];
    }
  }
  return out;
}

// Staff rows for the team header / Squad tab (same shape getStaff() reads).
export const STAFF_ROLES = ["Head coach", "Assistant coach", "Manager"];
// The most staff a team can have: Team settings' Team staff and Club admin's
// form stop there, and a save of more is refused rather than cut short.
export const STAFF_MAX = 20;
export function sanitizeStaff(input, max = STAFF_MAX) {
  if (!Array.isArray(input)) return [];
  return input.map((s) => {
    const name = String(s?.name || "").trim().slice(0, 80);
    if (!name) return null;
    return {
      role: String(s?.role || "").trim().slice(0, 40) || "Coach",
      name,
      mobile: String(s?.mobile || "").replace(/\D/g, "").slice(0, 15),
      email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s?.email || "").trim()) ? String(s.email).trim().toLowerCase() : "",
      photo: ""
    };
  }).filter(Boolean).slice(0, max);
}
// The refusal for a staff list longer than STAFF_MAX, or null.
export function staffError(input) {
  const named = Array.isArray(input) ? input.filter((s) => String(s?.name || "").trim()).length : 0;
  return named > STAFF_MAX ? `A team can have at most ${STAFF_MAX} staff members.` : null;
}

// The team's staff as the team page shows them: its staff list, or for a team
// from before there was one, its head coach, assistant coach and manager.
export function getStaff(team) {
  const t = team || {};
  if (Array.isArray(t.staff)) return t.staff;
  return [
    { role: "Head coach", name: t.headCoach || "", mobile: t.headCoachContact || "", email: "", photo: "" },
    { role: "Assistant coach", name: t.assistantCoach || "", mobile: t.assistantCoachContact || "", email: "", photo: "" },
    { role: "Manager", name: t.manager || "", mobile: t.managerContact || "", email: "", photo: "" }
  ].filter((s) => s.name);
}

// Logos arrive as downscaled data URLs from the client; refuse anything else
// (or anything suspiciously large — the client shrinks to ~10-20KB).
export function sanitizeLogo(input, maxLen = 300000) {
  const s = String(input || "");
  return s.startsWith("data:image/") && s.length <= maxLen ? s : "";
}

// Turn the wizard's training rows into the dashboard's weekly session shape —
// the same one the calendar tab, the ICS feed (RRULE) and RSVPs already
// understand, so seeded sessions appear in every subscribed calendar exactly
// like Squadi-synced games do.
// Rows: { weekday: 0-6 (JS getDay), time: "HH:MM", endTime?: "HH:MM", location?, title? }
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export function sanitizeTrainingSessions(input, max = 7) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, max).map((r) => {
    if (!r) return null;
    const weekday = Number(r.weekday);
    const time = String(r.time || "").trim();
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !TIME_RE.test(time)) return null;
    const endTime = TIME_RE.test(String(r.endTime || "").trim()) ? String(r.endTime).trim() : "";
    return {
      id: uid(),
      title: String(r.title || "").trim().slice(0, 60) || "Training",
      kind: "training",
      recur: "weekly",
      weekday,
      time,
      ...(endTime ? { endTime } : {}),
      location: String(r.location || "").trim().slice(0, 120),
      notes: ""
    };
  }).filter(Boolean);
}

// ---- What parents see -----------------------------------------------------
// Coach-controlled visibility of match-day info for parent/viewer accounts.
// Same shape as the feature flags: known keys only, booleans, on top of defaults.
export const DEFAULT_PARENTS_SEE = {
  planBeforeKickoff: false,
  liveScore: true,
  liveLineup: true,
  ownChildMinutes: false,
  everyoneMinutes: false,
  unityTrophy: false
};
export const PARENTS_SEE_LABELS = {
  planBeforeKickoff: "Lineup and sub plan before kick-off",
  liveScore: "Live score and clock",
  liveLineup: "Who's on the pitch on game day",
  ownChildMinutes: "Their own child's minutes after the game",
  everyoneMinutes: "Everyone's minutes after the game",
  unityTrophy: "The Unity Trophy's games and leaderboard"
};
// Grouping for the settings UI, in the order the game unfolds.
export const PARENTS_SEE_GROUPS = [
  { title: "Before kick-off", keys: ["planBeforeKickoff"] },
  { title: "During the game", keys: ["liveScore", "liveLineup"] },
  { title: "After the game", keys: ["ownChildMinutes", "everyoneMinutes"] },
  { title: "At training", keys: ["unityTrophy"] }
];
// The groups a team's settings offer: a switch for something the team doesn't
// use (the Unity Trophy, off in its features) is left out.
export function parentsSeeGroups(features) {
  const on = { ...DEFAULT_FEATURES, ...(features || {}) };
  return PARENTS_SEE_GROUPS.map((g) => ({ ...g, keys: g.keys.filter((k) => k !== "unityTrophy" || on.unityTrophy) })).filter((g) => g.keys.length);
}
// Whether parents and players are shown the Unity Trophy: the team uses it,
// and its coach has switched it on for them.
export function parentsSeeUnity(team) {
  return !!teamFeatures(team).unityTrophy && !!teamParentsSee(team).unityTrophy;
}

// The effective parent-visibility flags for a team object ({} tolerated).
export function teamParentsSee(team) {
  return { ...DEFAULT_PARENTS_SEE, ...(team?.parentsSee || {}) };
}

// Server-side guard: only known keys, coerced to booleans, on top of defaults.
export function sanitizeParentsSee(input) {
  const out = { ...DEFAULT_PARENTS_SEE };
  if (input && typeof input === "object") {
    for (const k of Object.keys(DEFAULT_PARENTS_SEE)) {
      if (k in input) out[k] = !!input[k];
    }
  }
  return out;
}

// ---- Playing kit ----------------------------------------------------------
// A team has two kits: home and away. It wears one of them as a rule
// (team.strip, set in team setup), and the coach can switch any one game to
// the other for a colour clash (fixture.strip, on the game's Edit sheet).
// Both hold "Red" for the home kit and "Blue" for the away kit, as games
// always have: those were the two kits' colours when the app was one club's,
// and they are still what is stored, whatever colour the kits are now.
// The colours themselves are the team's (team.kit: { home, away }, palette
// keys from lib/clubDirectory.js), chosen in team setup. A team with none
// chosen has the red home kit and blue away kit it always had.
export const KITS = [
  { strip: "Red", side: "Home", name: "home kit", colour: "red", hex: kitColour("red").hex },
  { strip: "Blue", side: "Away", name: "away kit", colour: "blue", hex: kitColour("blue").hex }
];
const KIT_SIDES = ["home", "away"];

// Server-side guard: "Red" or "Blue", anything else is "" (no kit set).
export const sanitizeStrip = (v) => (KITS.some((k) => k.strip === v) ? v : "");

// Server-side guard for the kits' colours: { home, away }, each a palette
// key. A colour that isn't in the palette is dropped, so {} means none set.
export function sanitizeKit(input) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const side of KIT_SIDES) if (typeof input[side] === "string" && kitColour(input[side])) out[side] = input[side];
  return out;
}

// The kits' colours as stored (`stored`), with the colour of each kit that
// was sent (`sent`, { home?, away? }) put over it: a palette key sets that
// kit's colour; "" or null takes it away. A kit not sent keeps its colour,
// so two people changing one kit each don't undo each other. Anything else
// sent for a kit leaves it as it is.
export function kitOver(stored, sent) {
  const out = sanitizeKit(stored);
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) return out;
  for (const side of KIT_SIDES) {
    if (!(side in sent)) continue;
    const v = sent[side];
    if (v === "" || v === null) delete out[side];
    else if (typeof v === "string" && kitColour(v)) out[side] = v;
  }
  return out;
}

// Server-side guard for the team's club: the directory's key when it is one
// of its clubs (picked from the list, or its name typed exactly), otherwise
// the name as typed, trimmed, at most 80 characters. "" for no club.
export function sanitizeClub(input) {
  if (typeof input !== "string") return "";
  const text = input.replace(/\s+/g, " ").trim().slice(0, 80);
  return clubEntry(text)?.key || text;
}

// The team's two kits, in its colours: [home, away], each { strip, side,
// name, colour (in words), hex }. A side with no colour chosen keeps the
// colour and the word it always had ("red", "blue").
export function teamKits(team) {
  const chosen = sanitizeKit(team?.kit);
  return KITS.map((k) => {
    const c = kitColour(chosen[k.side.toLowerCase()]);
    return c ? { ...k, colour: c.name, hex: c.hex } : { ...k };
  });
}

// The kit for a game: the game's own when the coach switched it, else the
// team's, in the team's colours. { strip, side, name, colour, hex, from:
// "game" | "team" }, or null when neither says (the team has no kit set and
// the game wasn't given one).
export function gameKit(team, f) {
  const kits = teamKits(team);
  const own = kits.find((k) => k.strip === f?.strip);
  if (own) return { ...own, from: "game" };
  const usual = kits.find((k) => k.strip === team?.strip);
  return usual ? { ...usual, from: "team" } : null;
}

// A kit on a small label, by its colour: "Red kit", "Sky blue kit".
export const kitLabel = (k) => (k ? `${k.colour[0].toUpperCase()}${k.colour.slice(1)} kit` : "");

// ---- Match-day rules ------------------------------------------------------
// The planner's auto-fill (lib/lineup.js) honours team.rules in priority order
// (earlier beats later). Built-in rules have fixed text and can be switched
// off but never deleted; the coach can add short custom rules of their own.
// Rule 1's stored text is only a fallback: screens show ruleLabel(rule,
// format), which follows the game's halves, thirds or quarters.
export const BUILTIN_RULES = {
  "bi-period": "Everyone available plays in every half",
  "bi-gk-break": "Keeper changes only at the break",
  "bi-rating-zero": "Nobody plays a spot they're rated 0 in",
  "bi-weak-wide": "Less confident players start out wide, not through the middle",
  "bi-no-double-bench": "Nobody sits out two blocks in a row",
  "bi-sticky-positions": "Players come back on in the position they left"
};
// All six are seeded, switched on, in this order.
const DEFAULT_RULE_IDS = Object.keys(BUILTIN_RULES);
const builtinRule = (id, off) => ({ id, text: BUILTIN_RULES[id], builtin: true, ...(off ? { off: true } : {}) });
// Seeded when a team has no rules yet, in this priority order.
export const DEFAULT_RULES = DEFAULT_RULE_IDS.map((id) => builtinRule(id, false));
export const MAX_RULES = 20;
const RULE_ID_RE = /^[a-z0-9_-]{1,24}$/i;
const isBuiltinId = (id) => typeof id === "string" && Object.prototype.hasOwnProperty.call(BUILTIN_RULES, id);

// The effective rules for a team object: its own list, else a fresh copy of
// the defaults (never the shared DEFAULT_RULES array itself). A team saved
// before all six built-ins were seeded gets the missing ones appended,
// switched on (the same list comes back unchanged when nothing is missing).
export function teamRules(team) {
  const rules = team?.rules;
  if (Array.isArray(rules) && rules.length) {
    const have = new Set(rules.map((r) => r?.id));
    const missing = DEFAULT_RULE_IDS.filter((id) => !have.has(id));
    return missing.length ? [...rules, ...missing.map((id) => builtinRule(id, false))] : rules;
  }
  return DEFAULT_RULES.map((r) => ({ ...r }));
}

// Server-side guard for team.rules. Keeps order, caps the list, drops
// duplicate ids (first wins), forces built-in text/flag, tidies custom rules
// and re-appends any of the seeded built-ins the client left out.
export function sanitizeRules(input) {
  if (!Array.isArray(input)) return DEFAULT_RULES.map((r) => ({ ...r }));
  const kept = [];
  const seen = new Set();
  // Read the whole list first: the cap is applied after the seeded built-ins are
  // guaranteed, so a built-in ranked past the cap keeps its on/off state.
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    let rule;
    if (isBuiltinId(raw.id)) {
      rule = builtinRule(raw.id, !!raw.off);
    } else {
      const text = String(raw.text ?? "").trim().slice(0, 160);
      if (!text) continue;
      const id = typeof raw.id === "string" && RULE_ID_RE.test(raw.id) ? raw.id : "r_" + uid();
      rule = {
        id,
        text,
        builtin: false,
        ...(Number.isFinite(raw.createdAt) ? { createdAt: raw.createdAt } : {}),
        ...(raw.off ? { off: true } : {})
      };
    }
    if (seen.has(rule.id)) continue;
    seen.add(rule.id);
    kept.push(rule);
  }
  // Built-ins can't be deleted: anything seeded that went missing comes back on.
  for (const id of DEFAULT_RULE_IDS) {
    if (!seen.has(id)) kept.push(builtinRule(id, false));
  }
  // If re-appending pushed us over the cap, the lowest-priority custom rules go.
  while (kept.length > MAX_RULES) {
    const i = kept.findLastIndex((r) => !r.builtin);
    if (i < 0) break;
    kept.splice(i, 1);
  }
  return kept;
}

// The changes a Lineup rules card made, applied in order to the team's rules
// as they are now (teamRules), so a rule another coach has added, removed,
// switched or moved since that page loaded stays as they left it. Each change
// is one of:
//   { id, off }              switch that rule off (true) or on (false)
//   { add: { id, text, createdAt } }   a new rule, at the end
//   { remove: id }           delete that rule (built-ins can't be deleted)
//   { move: id, before }     put that rule just before `before`, or last when
//                            `before` is null
//   { move: id, after }      put that rule just after `after`
// A move is sent next to the rule it was dropped on (before it when dragged
// up, after it when dragged down), so it goes where the coach put it even if
// other rules have moved since that page loaded. Made twice, a change ends as
// it did once. A change to a rule that has gone, or a move next to one that
// has, is left out. An add with no room (MAX_RULES) is left out too, and
// `full` says so. The result still goes through sanitizeRules.
export function applyRuleChanges(rules, changes) {
  let list = (Array.isArray(rules) ? rules : []).map((r) => ({ ...r }));
  let full = false;
  for (const c of Array.isArray(changes) ? changes : []) {
    if (!c || typeof c !== "object" || Array.isArray(c)) continue;
    if (c.add && typeof c.add === "object" && !Array.isArray(c.add)) {
      if (typeof c.add.id === "string" && list.some((r) => r.id === c.add.id)) continue;
      if (list.length >= MAX_RULES) { full = true; continue; }
      list.push({ id: c.add.id, text: c.add.text, builtin: false, ...(Number.isFinite(c.add.createdAt) ? { createdAt: c.add.createdAt } : {}) });
    } else if (typeof c.remove === "string") {
      list = list.filter((r) => r.id !== c.remove || isBuiltinId(r.id));
    } else if (typeof c.move === "string") {
      const after = typeof c.after === "string" ? c.after : null;
      const anchor = after ?? (typeof c.before === "string" ? c.before : null);
      const from = list.findIndex((r) => r.id === c.move);
      if (from < 0 || anchor === c.move) continue;
      const [it] = list.splice(from, 1);
      const at = anchor === null ? -1 : list.findIndex((r) => r.id === anchor);
      // Next to a rule that has gone: left where it was.
      const to = anchor === null ? list.length : at < 0 ? from : after !== null ? at + 1 : at;
      list.splice(to, 0, it);
    } else if (typeof c.id === "string" && typeof c.off === "boolean") {
      list = list.map((r) => {
        if (r.id !== c.id) return r;
        const { off, ...rest } = r;
        return c.off ? { ...rest, off: true } : rest;
      });
    }
  }
  return { rules: list, full };
}

// ---- Coach-only player fields ---------------------------------------------
// Position ratings (0-5, null = not rated) and a private note per player.
const RATING_KEYS = ["GK", "DEF", "MID", "FWD"];
const sanitizeRating = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.min(5, Math.max(0, Math.round(v))) : null);
export function sanitizeCoachFields(input) {
  const ratings = {};
  const src = input && typeof input === "object" ? input : {};
  const rawRatings = src.ratings && typeof src.ratings === "object" ? src.ratings : {};
  for (const k of RATING_KEYS) ratings[k] = sanitizeRating(rawRatings[k]);
  return { ratings, note: String(src.note ?? "").trim().slice(0, 400) };
}

// ---- Match format ---------------------------------------------------------
// Full format object on top of the age-group default. Numbers are rounded and
// clamped; the formation (the home shape) must fit the outfield count or it
// falls back to the planner's default shape for that many players.
const MAX_FORMATION_ROWS = 5, MAX_PLAYERS_PER_ROW = 6;
// Numbers and numeric strings (form fields) only — null/booleans/junk keep the default.
const clampInt = (v, lo, hi, fallback) => {
  const raw = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  const n = Math.round(raw);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
export function formationFits(formation, outfield) {
  const rows = parseFormation(formation);
  return rows.length > 0 && rows.length <= MAX_FORMATION_ROWS
    && rows.every((n) => n <= MAX_PLAYERS_PER_ROW)
    && rows.reduce((s, n) => s + n, 0) === outfield;
}
export function sanitizeMatchFormat(input, ageGroup) {
  const base = defaultFormatForAgeGroup(ageGroup);
  if (!input || typeof input !== "object") return base;
  const out = { ...base };
  if ("gameLength" in input) out.gameLength = clampInt(input.gameLength, 10, 120, base.gameLength);
  if ("periods" in input) out.periods = clampInt(input.periods, 1, 4, base.periods);
  if ("playersOnField" in input) out.playersOnField = clampInt(input.playersOnField, 3, 11, base.playersOnField);
  if ("hasGK" in input) out.hasGK = !!input.hasGK;
  if ("subInterval" in input) out.subInterval = clampInt(input.subInterval, 2, 45, base.subInterval);
  const outfield = out.playersOnField - (out.hasGK ? 1 : 0);
  const candidate = "formation" in input ? String(input.formation ?? "").trim().slice(0, 20) : out.formation;
  out.formation = formationFits(candidate, outfield) ? candidate : fallbackFormation(outfield);
  return out;
}

// ---- Season window ---------------------------------------------------------
// The dates a team's season runs between. Weekly training only expands inside
// this window and the calendar tab only navigates across it, so seeded
// sessions no longer show "forever" and a 2027 (or a summer 2026/27) season
// is just a matter of setting the dates. Stored as team.season =
// { startISO, endISO }; unset means "follow the current calendar year".
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const validISO = (s) => typeof s === "string" && DATE_RE.test(s) && isoOf(new Date(s + "T00:00:00")) === s;
const SEASON_MAX_MONTHS = 18;

// The season a new team is set up for (components/TeamWizard.jsx): the whole
// of this year, 1 January to 31 December. This is the one place to change
// each year. A team already set up keeps the season it has.
export const SEASON_YEAR = 2027;

// Server-side guard: both dates valid, start on or before end, and the span
// no longer than 18 months. Anything else is "unset" (null).
export function sanitizeSeason(input) {
  if (!input || typeof input !== "object") return null;
  const startISO = String(input.startISO || "").trim();
  const endISO = String(input.endISO || "").trim();
  if (!validISO(startISO) || !validISO(endISO) || startISO > endISO) return null;
  const cap = new Date(startISO + "T00:00:00");
  cap.setMonth(cap.getMonth() + SEASON_MAX_MONTHS);
  if (endISO > isoOf(cap)) return null;
  return { startISO, endISO };
}

// The effective window for a team: its stored season, else the whole calendar
// year of `todayISO` (so an unset team follows the current year and rolls over
// on 1 January).
export function teamSeason(team, todayISO = isoOf(new Date())) {
  const stored = sanitizeSeason(team?.season);
  if (stored) return stored;
  const year = String(todayISO || isoOf(new Date())).slice(0, 4);
  return { startISO: `${year}-01-01`, endISO: `${year}-12-31` };
}

// "2026" when the window sits inside one year, else "2026/27".
export function seasonLabel(season) {
  const y1 = String(season?.startISO || "").slice(0, 4);
  const y2 = String(season?.endISO || "").slice(0, 4);
  if (!y1 || !y2 || y1 === y2) return y1 || y2;
  return `${y1}/${y2.slice(2)}`;
}

// The distinct calendar years the window touches, ascending.
export function seasonYears(season) {
  const y1 = parseInt(String(season?.startISO || "").slice(0, 4), 10);
  const y2 = parseInt(String(season?.endISO || "").slice(0, 4), 10);
  if (!Number.isFinite(y1) || !Number.isFinite(y2)) return [];
  const out = [];
  for (let y = y1; y <= y2; y++) out.push(y);
  return out;
}

// Every { year, month } (month 0-11) from the start month to the end month
// inclusive — the months the calendar tab can show.
export function seasonMonths(season) {
  const s = String(season?.startISO || ""), e = String(season?.endISO || "");
  if (!DATE_RE.test(s) || !DATE_RE.test(e) || s > e) return [];
  const out = [];
  let year = +s.slice(0, 4), month = +s.slice(5, 7) - 1;
  const endYear = +e.slice(0, 4), endMonth = +e.slice(5, 7) - 1;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    out.push({ year, month });
    month += 1;
    if (month > 11) { month = 0; year += 1; }
  }
  return out;
}

// ---- Suggest (the AI lineup fill) -------------------------------------------
// Suggest calls the model, which the site's owner pays for, so it is off
// unless the super admin turns it on for the team (features.suggest, in the
// team setup's Extras) and then ticks which of the team's coaches may use it
// (team.suggestCoaches, emails). A club admin's save never changes either
// (app/api/teams/route.js). Coach-only:
// a parent or viewer never gets it, and lib/visibility strips the list for them.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export function sanitizeSuggestCoaches(input, max = 20) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const raw of input) {
    const e = String(raw || "").trim().toLowerCase();
    if (EMAIL_RE.test(e) && !out.includes(e)) out.push(e);
    if (out.length >= max) break;
  }
  return out;
}
// May this login use Suggest on this team? `team` is the team document's
// team object; `email` the signed-in coach's (none in team-code mode, which
// has no per-coach identity, so no Suggest there).
export function canSuggest(team, email) {
  if (!teamFeatures(team).suggest) return false;
  const e = String(email || "").trim().toLowerCase();
  return !!e && sanitizeSuggestCoaches(team?.suggestCoaches).includes(e);
}
