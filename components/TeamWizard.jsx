"use client";
// Team setup on /admin, for the super admin and club admins. Creates teams
// live via /api/teams (no TEAMS env editing, no restarts), lists every team,
// and edits or removes them (editing an env-defined team takes it over into
// the store).
//
// Setting a team up is a guided run of steps, one showing at a time, in the
// order the questions come up: the team (its club, age group, division and
// name), who
// coaches it (their emails are their logins), where its games come from (the
// draw's link), its players and families, its training, then extras that all
// start with a sensible default, and a last check before it is created.
// Editing a team shows the same steps, minus the ones only a new team has
// (players, training, the check), with Save on every step. Every step stays
// mounted while another shows, so nothing typed, read or on its way (a link
// being read, a logo being fitted) is lost by moving between them.
//
// `scope` is who is setting up: "super" (the site's owner) or "club" (a club
// admin). What only the site's owner deals with is shown to the super admin
// alone: the calendar key, the team's ID, where it is defined,
// Remove, Suggest (the AI lineup, which the owner pays for), a draw's IDs and
// requests entered by hand, and what a Dribl link says about the opposition's
// logos (the club logo library) and the shape of Dribl's answer. The server
// holds the same lines (app/api/teams/route.js).
//
// Direction C: one hairline card in the AdminShell, team rows split by
// hairlines, numbered steps (Anton numerals), switches for on/off choices,
// lucide icons in place of glyphs.
import { useState, useEffect, useCallback, useMemo, useRef, useId } from "react";
import { Plus, RefreshCw, X, Check, ExternalLink, ChevronLeft, ChevronRight, AlertTriangle } from "lucide-react";
import { parsePlayerImport, mergeImportedStaff, PLAYER_FILE_ACCEPT } from "@/lib/majestri";
import { DEFAULT_FEATURES, FEATURE_LABELS, DEFAULT_PARENTS_SEE, PARENTS_SEE_LABELS, parentsSeeGroups, STAFF_ROLES, STAFF_MAX, seasonLabel, teamKits, sanitizeKit, SEASON_YEAR } from "@/lib/teamSetup";
import { KIT_COLOURS, searchClubs, clubEntry, clubName, clubCrest } from "@/lib/clubDirectory";
import { clubCrestOrOurs } from "@/lib/clubs";
import { squadiFinders, SQUADI_FIXTURES_PAGE } from "@/lib/squadiFinder";
import { MAX_COMPETITIONS, websiteLink, websiteLinkProblem, SEASON_NAME_MAX, GROUND_MAX, formatWords, squadiReady } from "@/lib/competitions";
import { defaultFormatForAgeGroup } from "@/lib/planner";
import { dutyMode, keeperPer, periodUnit } from "@/lib/dutyRotation";
import { parseFeedLink, feedProvider } from "@/lib/feedLinks";
import { parseMajestriLink, majestriCompUrl, majestriReady } from "@/lib/majestriDraw";
import { readDriblLink } from "@/lib/driblLink";
import { driblStatus, driblReady } from "@/lib/dribl";
import { AdminSwitch } from "@/components/AdminShell";
import LogoPicker from "@/components/LogoPicker";

// U6 and U7 play in-house games with no draw to find, so they aren't offered.
const AGE_GROUPS = ["U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16"];
// A team already saved with an age group that isn't offered keeps its chip
// while it is edited, so opening and saving its form doesn't change it.
const ageChips = (own) => (!own || AGE_GROUPS.includes(own) ? AGE_GROUPS : [own, ...AGE_GROUPS]);
// U12 used to be offered as "U12+": a team saved with that shows U12 chosen,
// and is saved as U12 only when its form is saved.
const ageForEdit = (age) => (age === "U12+" ? "U12" : age || "");
const slugify = (name) => String(name || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
// A new team's ID is made from its name (app/api/teams/route.js), so a name
// has to make one: two letters or numbers at least.
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
export const NAME_MAKES_NO_ID = "Give the team a name with at least two letters or numbers (A to Z, 0 to 9) in it.";
// What the server keeps (lib/teamSetup.js): seven weekly training sessions,
// each with a start time. A team has at most STAFF_MAX staff: the server
// refuses a save of more, rather than keep some of them.
const TRAINING_MAX = 7;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// The steps of the team form, in the order they are asked. `create` steps are
// only for a new team: an existing team's players and training are its
// coach's, in the team itself.
const STEPS = [
  { key: "club", title: "Club", optional: true, create: true },
  { key: "team", title: "Team" },
  { key: "coaches", title: "Coaches" },
  { key: "fixtures", title: "Fixtures", optional: true },
  { key: "players", title: "Players and families", optional: true, create: true },
  { key: "training", title: "Training", optional: true, create: true },
  { key: "extras", title: "Extras", optional: true },
  { key: "check", title: "Check and create", create: true }
];
// The features a team switches on and off itself. Suggest is apart: it is the
// super admin's, under Site admin.
// The form runs top down, a page for each level: the club, the team, where
// its fixtures come from, its players. A page shows its steps one under the
// other. A club already in place has no page: only what is under it is asked.
const PAGES = [
  { key: "club", title: "Club", steps: ["club"] },
  { key: "team", title: "Team", steps: ["team", "coaches", "extras"] },
  { key: "fixtures", title: "Fixtures", steps: ["fixtures"] },
  { key: "players", title: "Players", steps: ["players", "training"] },
  { key: "check", title: "Check and create", steps: ["check"] }
];
const pageOf = (key) => PAGES.find((pg) => pg.steps.includes(key)) || PAGES[1];
const TEAM_FEATURES = Object.keys(DEFAULT_FEATURES).filter((k) => k !== "suggest");
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const WEEKDAYS = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["0", "Sun"]];
// Season window (team.season): weekly training and the calendar only run
// inside it. A new team's is the whole of SEASON_YEAR (lib/teamSetup.js). An
// edited team's is sent back as it was loaded, null when it has none (it then
// follows the current calendar year): the setup never changes it.
const newSeason = () => ({ startISO: `${SEASON_YEAR}-01-01`, endISO: `${SEASON_YEAR}-12-31` });
const seasonForEdit = (season) => (season?.startISO && season?.endISO ? { startISO: season.startISO, endISO: season.endISO } : null);
// The season's Squadi rows: one feed, or two for one squad that plays as two
// teams each round (each row then needs a label, which names that side on
// every game). Each row can carry its draw's website link. `note` is what
// reading that link found: shown under the field and never sent.
// `key` is the row's own, for finding it again when a link's read comes back
// (a row before it may have been removed meanwhile) and for React: never sent.
let rowKeys = 0;
const rowKey = () => `row${++rowKeys}`;
const squadiRow = (s = {}) => ({ key: rowKey(), label: s.label || "", competitionId: s.competitionId || "", divisionId: s.divisionId || "", teamId: s.teamId || "", link: s.link || "", note: null });
const NO_IDS = { competitionId: "", divisionId: "", teamId: "" };
// A link to a team's fixtures page on Squadi: what the main league's IDs are read from.
const onSquadi = (link) => feedProvider(String(link || "").trim()) === "squadi";
const seasonFeedsForEdit = (squadi) => (Array.isArray(squadi) && squadi.length ? squadi.slice(0, 2).map(squadiRow) : [squadiRow(squadi || {})]);
const rowFilled = (r) => !!(String(r.competitionId).trim() || String(r.divisionId).trim() || String(r.teamId).trim() || String(r.link).trim());
const SIDE_LABEL_MAX = 12;
// The two teams' names when both rows have one and neither has a draw: [a, b], else [].
const namedSides = (form) => (form.squadi.length === 2 && !form.squadi.some(rowFilled) && form.squadi.every((r) => r.label.trim()) ? form.squadi.map((r) => r.label.trim()) : []);
const BLANK = {
  // The team's club, as the box holds it: the directory's name for a club
  // picked from the list (lib/clubDirectory.js), or whatever was typed.
  club: "",
  // `nameOwn`: the admin typed the name themselves. Until then a new team's
  // name is suggested from its club, age group and division (suggestName).
  name: "", nameOwn: false, ageGroup: "U8", coachEmails: "",
  strip: "Red", // the kit the team wears: a new team wears the home kit until changed
  // The colours of the two kits ({ home, away }, palette keys; a side left
  // out is the red or blue it always was), and where they came from in this
  // form: "register" (filled in from the club's entry in the directory),
  // "hand" (a colour was picked here) or "" (as the form opened).
  kit: {}, kitFrom: "",
  // How the main league's games are played, once the Fixtures page has changed
  // it from the team's own (the coach's in Team settings, else the age group's).
  leagueFormat: null,
  division: "", whatsapp: "", season: newSeason(),
  squadi: [squadiRow()], // the season: one row, or two for a two-team squad
  seasonName: "", // what the club calls the season ("FQ Season"); blank is "Season"
  competitions: [], // every other competition: { id?, name, squadi: { competitionId, divisionId, teamId }, dribl: { url, team }, majestri: { url, team, teamId }, scores, link, note, teams }
  importText: "",
  training: [], // { weekday, time, endTime, location }
  features: { ...DEFAULT_FEATURES },
  // The goalkeeper duty (lib/dutyRotation.js): filled by the coach in squad
  // order ("auto") or by volunteers, and one keeper a game ("game") or a
  // different one each half or third ("period").
  dutyModes: { gk: "auto", keeper: "game" },
  suggestCoaches: [], // emails of the coaches who may use Suggest
  parentsSee: { ...DEFAULT_PARENTS_SEE },
  // The team's logo (LogoPicker): `logo` is the one shown in the form, and
  // `logoState` says what it is: "none" (no logo of its own), "loading" (an
  // edited team's own, on its way), "ready" (that one, loaded), "unknown" (it
  // has one that couldn't be loaded) or "changed" (a new one, or removed).
  logo: "", logoFill: 1, logoSite: "", logoState: "none",
  staff: STAFF_ROLES.map((role) => ({ role, name: "", mobile: "", email: "", custom: false }))
};

// The club the form will save: the directory's key for one of its clubs,
// otherwise the name as typed.
const clubValue = (text) => clubEntry(text)?.key || String(text || "").replace(/\s+/g, " ").trim().slice(0, 80);
// A new team's name, suggested from its club, age group and division
// ("Brisbane City FC U10 FQA2"). Only with a club: the age group alone is no name.
const suggestName = (f) => (f.club.trim() ? [clubName(f.club), f.ageGroup, f.division.trim()].filter(Boolean).join(" ").slice(0, 80) : "");
// What follows from the team step's answers, after one of them changes
// (`was` is the form before it):
//   - a new team's name follows its club, age group and division until the
//     admin types a name of their own. An edited team's name never moves.
//   - a club changed to one in the directory fills in its kit colours from
//     the register, unless a colour was picked by hand in this form. Changed
//     away from such a club, colours that came from the register go back to
//     what the form opened with (`openedKit`).
function follow(f, was, { creating, openedKit }) {
  let next = f;
  if (creating && !f.nameOwn) next = { ...next, name: suggestName(f) };
  const club = clubEntry(f.club), before = clubEntry(was.club);
  if (club?.key !== before?.key && f.kitFrom !== "hand") {
    if (club?.kit) next = { ...next, kit: { ...club.kit }, kitFrom: "register" };
    else if (f.kitFrom === "register") next = { ...next, kit: { ...openedKit }, kitFrom: "" };
  }
  return next;
}

// The team's coaches with an email, who Suggest can be given to: staff rows
// first (with their names), then the extra coach emails.
function suggestCandidates(form) {
  const out = [];
  const add = (email, name = "") => {
    const e = String(email || "").trim().toLowerCase();
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !out.some((c) => c.email === e)) out.push({ email: e, name: String(name || "").trim() });
  };
  // The named staff are coaches (no more than STAFF_MAX: a save of more is refused).
  (form.staff || []).filter((s) => s.name.trim()).slice(0, STAFF_MAX).forEach((s) => add(s.email, s.name));
  String(form.coachEmails || "").split(",").forEach((e) => add(e));
  return out;
}

// The three Squadi ids of another competition as the form holds them (strings,
// blank when not set).
const squadiForEdit = (s) => ({ competitionId: s?.competitionId || "", divisionId: s?.divisionId || "", teamId: s?.teamId || "" });
const hasSquadiIds = (s) => !!(s.competitionId || s.divisionId || s.teamId);
// A competition whose draw is on Dribl instead: its fixtures request and our
// team's name there, which says which side of each game is ours.
const driblForEdit = (d) => ({ url: d?.url || "", team: d?.team || "" });
// Or on a club's Majestri site: the competition's page, our team's name there
// and Majestri's number for it. The page is the row's link, so there is no box
// for it of its own.
const majestriForEdit = (m) => ({ url: m?.url || "", team: m?.team || "", teamId: m?.teamId ? String(m.teamId) : "" });
// The row's Majestri draw, while its link is still that competition's page.
// A link changed to anything else takes the draw away with it.
const onMajestri = (c) => {
  if (!c.majestri.url) return false;
  const p = parseMajestriLink(c.link.trim());
  return !p.error && majestriCompUrl(p.host, p.compId) === c.majestri.url;
};

// Another competition's row as the form holds it. `note` is what reading its
// link found and `teams` the team names its draw listed, offered in the team
// box; neither is sent. A Majestri draw saved without a link shows its page
// as the link, since that is where it is read from. `scores` is the choice to
// take the competition's scores from its draw (Squadi, Dribl or Majestri): on
// for a competition being added, and as it was saved for one already there.
// `ground` is where it is played, for a draw that names only the field.
// `format` is how its games are played; a competition being added starts
// with none (it plans in the team's own) unless given one (`start`), and a
// format being set is saved only once it is confirmed (`formatOk`).
const competitionRow = (c = {}, start = null) => ({
  key: rowKey(), ...(c.id ? { id: c.id } : {}), name: c.name || "", squadi: squadiForEdit(c.squadi), dribl: driblForEdit(c.dribl), majestri: majestriForEdit(c.majestri),
  scores: c.id ? c.scores === true : true, link: c.link || c.majestri?.url || "", note: null, teams: [],
  ground: c.ground || "", format: c.format ? { ...c.format } : c.id ? null : start, formatOk: !!c.format
});
// The season's format, as a competition being added starts with it: the one
// the coach set in Team settings, else the age group's.
const seasonFormat = (form) => {
  const f = form.matchFormat || defaultFormatForAgeGroup(form.ageGroup);
  return { playersOnField: f.playersOnField, hasGK: !!f.hasGK, periods: f.periods, gameLength: f.gameLength };
};
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : "");
const SIDES = [4, 5, 6, 7, 8, 9, 11];
const SPLITS = [[1, "Straight through"], [2, "Halves"], [3, "Thirds"], [4, "Quarters"]];
const ONE_PERIOD = { 2: "half", 3: "third", 4: "quarter" };

// How a competition's games are played: players a side and keepers, the
// periods the game is split into and how long each is, read back in words and
// confirmed. The minutes are typed freely and taken once they make a game of
// 10 to 120 minutes.
function FormatPicker({ id, who, value, onChange, onConfirm, onClear }) {
  const f = value;
  const each = Math.round(f.gameLength / f.periods);
  const [minutes, setMinutes] = useState(String(each));
  useEffect(() => { setMinutes(String(Math.round(f.gameLength / f.periods))); }, [f.gameLength, f.periods]);
  const lengthFor = (mins, periods) => (Number.isInteger(mins) && mins * periods >= 10 && mins * periods <= 120 ? mins * periods : null);
  const typed = lengthFor(Number(minutes), f.periods);
  return (
    <div className="adm-fmt">
      <div className="adm-note">How {who} is played. It often differs from the season, so check with the organisers.</div>
      <div className="adm-chips" role="group" aria-label={`${who}: players a side`} style={{ marginTop: 8 }}>
        {SIDES.map((n) => (
          <button type="button" key={n} className={"adm-chip" + (f.playersOnField === n ? " on" : "")} aria-pressed={f.playersOnField === n}
            onClick={() => onChange({ ...f, playersOnField: n, hasGK: n >= 5 })}>{n}v{n}</button>
        ))}
      </div>
      <div className="adm-swrow">
        <span>Keepers</span>
        <AdminSwitch on={f.hasGK} label={`${who}: keepers`} onClick={() => onChange({ ...f, hasGK: !f.hasGK })} />
      </div>
      <div className="adm-seg" role="group" aria-label={`${who}: the game is played`} style={{ marginTop: 8 }}>
        {SPLITS.map(([n, label]) => (
          <button type="button" key={n} className={f.periods === n ? "on" : ""} aria-pressed={f.periods === n}
            onClick={() => onChange({ ...f, periods: n, gameLength: lengthFor(each, n) || Math.min(120, Math.max(10, each * n)) })}>{label}</button>
        ))}
      </div>
      <label className="adm-fl" htmlFor={`fmt-min-${id}`} style={{ marginTop: 10 }}>{f.periods === 1 ? "Minutes" : `Minutes each ${ONE_PERIOD[f.periods]}`}</label>
      <input id={`fmt-min-${id}`} className="adm-inp" type="number" inputMode="numeric" min="1" max="120" value={minutes}
        onChange={(e) => { setMinutes(e.target.value); const len = lengthFor(Number(e.target.value), f.periods); if (len) onChange({ ...f, gameLength: len }); }} />
      <div className="adm-note" role="status">
        {typed ? `${capital(formatWords(f))}: ${f.gameLength} minutes in all.` : "A game is 10 to 120 minutes in all."}
      </div>
      <div className="adm-form">
        <button type="button" className="adm-btn sm" disabled={!typed} aria-label={`Confirm how ${who} is played`} onClick={onConfirm}>Confirm the format</button>
        <button type="button" className="adm-btn soft sm" aria-label={`Plan ${who} in the team's own format`} onClick={onClear}>Use the team's format</button>
      </div>
    </div>
  );
}
// Where a row's scores can come from: the site its draw is on.
const scoresSite = (c) => (onMajestri(c) ? "Majestri" : hasSquadiIds(c.squadi) ? "Squadi" : c.dribl.url.trim() ? "Dribl" : "");
// Whether the sync can read a row's games. A main-league row: its three
// Squadi IDs. Another competition: those, its Dribl fixtures request, or its
// Majestri page with our team chosen. A row with only a link (one not read
// yet, one whose read failed, a page on any other site) or only a name is
// kept, but no games come in from it.
const idsReady = (s) => squadiReady({ competitionId: String(s.competitionId).trim(), divisionId: String(s.divisionId).trim(), teamId: String(s.teamId).trim() });
const leagueReady = (r) => idsReady(r);
const compReady = (c) => idsReady(c.squadi) || driblReady({ url: c.dribl.url.trim() }) ||
  (onMajestri(c) && majestriReady({ url: c.majestri.url, team: c.majestri.team.trim(), ...(c.majestri.teamId ? { teamId: c.majestri.teamId } : {}) }));
// A listed team's draws, as saved: whether any comes in, and whether any is
// kept as the link to a draw's page that nothing has been read from (a read
// that failed, or a Dribl link a club admin's browser couldn't turn into its
// fixtures request), for the site admin to finish.
function drawState(t) {
  const feeds = Array.isArray(t.squadi) ? t.squadi : t.squadi ? [t.squadi] : [];
  const comps = Array.isArray(t.competitions) ? t.competitions : [];
  const compOk = (c) => squadiReady(c?.squadi) || driblReady(c?.dribl) || majestriReady(c?.majestri);
  return {
    connected: feeds.some((f) => squadiReady(f)) || comps.some(compOk),
    unread: [...feeds.filter((f) => !squadiReady(f)), ...comps.filter((c) => !compOk(c))].some((r) => !!feedProvider(String(r?.link || "")))
  };
}

// ---- Setting a draw up from its link ----------------------------------------
// A draw's website link is the address of its page, and when that page is the
// team's fixtures on Squadi or on Dribl, or a competition's page on a club's
// Majestri site, the row can be filled in from it (lib/feedLinks.js). A Squadi
// link is looked up through /api/feed-link for the three ids the sync uses. A
// Majestri link is read there too, for the competition's teams to choose ours
// from (lib/majestriDraw.js). A Dribl link is turned into the competition's
// fixtures request by this browser (lib/driblLink.js), since Dribl turns
// servers away. Whichever it is, what was found is read back under the field
// before anything is saved, and the link itself is kept as the website link.
export const DRIBL_IN_SEASON = `The main league's games come from Squadi. A draw on Dribl or Majestri goes in a competition of its own, and all ${MAX_COMPETITIONS} are in use: remove one below, or paste the link into one of them.`;
// A Dribl or Majestri link pasted for the main league is moved to a
// competition of its own and read there, rather than turned away.
export const MOVED_TO_COMPETITION = (site) => `That's a draw on ${site}, so it has been added under Other competitions. The main league's draw is read from Squadi.`;
// A draw the club admin's link couldn't connect: said without the workings.
export const DRIBL_KEPT = "The link will be kept when you save, so families can open the draw, but its games can't be read from it yet. Try Read link again later, or ask whoever runs this site to connect it: the team list shows Draw not connected until then.";
// The same link read again without success: the draw saved stays.
export const DRIBL_NOT_REREAD = "The link couldn't be read again just now. The draw already connected stays as it was, and its games still come in.";
// A link to a draw's page that nothing has been read from yet.
export const LINK_UNREAD = "No games come in from this link until it is read. Press Read link.";
// The main league's scores are the coaches' to enter (app/api/sync/route.js).
export const LEAGUE_SCORES = "The main league's scores are entered by the team's coaches. Another competition can take its scores from its draw, under its More options.";
// A draw connected by its IDs (entered by hand) with no link to show.
export const HAND_CONNECTED = "Connected to its draw.";
// The same, when a team has no Squadi link to read: for the site's owner,
// who can also enter its IDs, and for a club admin, who can't.
export const TWO_TEAMS_NO_DRAW = "With two teams in the main league, each one needs its draw: its team's Squadi fixtures link, read, or its competition ID, division ID and team ID.";
export const TWO_TEAMS_NO_LINK = "With two teams in the main league, each one needs its team's Squadi fixtures link, read: paste it into each, or remove one.";
export const TWO_TEAMS_UNREAD = "With two teams in the main league, each one's link has to be read before saving: press Read link on each, or remove one.";
// What driblCheck finds, as a club admin can act on it.
export const SCORES_UNREAD = "Scores can't be read from this draw yet, so the coaches enter them by hand.";
export const LINK_BEING_READ = "A link is still being read. Give it a moment, then save.";
export const LOGO_BEING_READY = "The new logo isn't ready yet. Give it a moment, then save.";
export const STILL_SAVING = "Still waiting for the server. Keep this page open.";
// A request that never reached the server (no signal, say) is said in plain
// words, not in the browser's own ("Failed to fetch", "Load failed").
export const NO_CONNECTION = "Couldn't reach the server. Check the connection and try again.";
const teamsRequest = (opts) => fetch("/api/teams", opts).catch(() => { throw new Error(NO_CONNECTION); });

// A form as it stands, for telling whether anything has been changed since it
// opened. What arrives on its own is not a change: the team's own logo loading
// after the form opens, and what reading a link says about it (its note, the
// competition's list of teams, the same ids as text where the list gave
// numbers). A logo chosen in the form is a change, and so is anything a read
// fills in that differs.
const idsAsText = (s) => ({ ...s, competitionId: String(s.competitionId ?? ""), divisionId: String(s.divisionId ?? ""), teamId: String(s.teamId ?? "") });
const formShape = (f) => JSON.stringify({
  ...f,
  logo: f.logoState === "changed" ? f.logo : "", logoState: f.logoState === "changed" ? "changed" : "",
  squadi: f.squadi.map(({ note, ...r }) => idsAsText(r)),
  competitions: f.competitions.map(({ note, teams, ...c }) => ({ ...c, squadi: idsAsText(c.squadi) }))
});

// What a save of the form sends. `editSlug` is the team being edited (none
// for a new team); `imported` is the player list read for a new team; and
// `superAdmin` says whether the site's owner is saving: who may use Suggest
// is theirs to send.
function teamPayload(form, { editSlug = null, imported = null, superAdmin = false } = {}) {
  // One filled row is sent as the single feed it always was; two filled
  // rows as the labelled pair. A label on a lone row is not sent.
  const rows = form.squadi.filter(rowFilled);
  const linkOf = (r) => (r.link.trim() ? { link: r.link.trim() } : {});
  const idsOf = ({ competitionId, divisionId, teamId }) => ({ competitionId, divisionId, teamId });
  const squadi = rows.length === 2 ? rows.map((r) => ({ label: r.label.trim(), ...idsOf(r), ...linkOf(r) })) : rows.length === 1 ? { ...idsOf(rows[0]), ...linkOf(rows[0]) } : null;
  // Two rows with a name each and no draw yet: the squad plays as two teams
  // all the same, and games added by hand can be given one.
  const sides = namedSides(form);
  // A row nobody filled in is not sent. A named row with no ids is: the
  // competition is kept and synced once its ids are added.
  const competitions = form.competitions
    .filter((c) => c.name.trim() || hasSquadiIds(c.squadi) || c.dribl.url.trim() || c.link.trim())
    .map((c) => ({
      ...(c.id ? { id: c.id } : {}), name: c.name.trim(),
      ...(hasSquadiIds(c.squadi) ? { squadi: c.squadi } : {}),
      ...(c.dribl.url.trim() ? { dribl: { url: c.dribl.url.trim(), team: c.dribl.team.trim() } } : {}),
      // A Majestri row has its team chosen by the time it is saved (submit checks).
      ...(onMajestri(c) ? { majestri: { url: c.majestri.url, team: c.majestri.team.trim(), ...(c.majestri.teamId ? { teamId: c.majestri.teamId } : {}) } } : {}),
      ...(c.scores && scoresSite(c) ? { scores: true } : {}),
      ...linkOf(c),
      ...(c.ground.trim() ? { ground: c.ground.trim() } : {}),
      ...(c.format && c.formatOk ? { format: { playersOnField: c.format.playersOnField, hasGK: !!c.format.hasGK, periods: c.format.periods, gameLength: c.format.gameLength } } : {})
    }));
  // A new team's season is this year's; an edited team's goes back as it came.
  const season = form.season;
  // The training days the last step reads back: the first seven with a start time.
  const training = form.training.slice(0, TRAINING_MAX).filter((t) => TIME_RE.test(t.time));
  return {
    // The club: the directory's key for one of its clubs, else the name as
    // typed. Always sent, so emptying the box leaves the team without one.
    club: clubValue(form.club),
    name: form.name, ageGroup: form.ageGroup,
    // On an edit the main league is always sent, so emptying its rows removes it.
    coachEmails: form.coachEmails, ...(squadi ? { squadi } : editSlug ? { squadi: {} } : {}),
    // Always sent, so emptying the name makes the season "Season" again.
    seasonName: form.seasonName.trim(),
    // Always sent, so going back to one team (or to two draws, whose labels
    // are the names) takes these away.
    sides,
    // On an edit the list is always sent, so removing a row removes it.
    ...(editSlug || competitions.length ? { competitions } : {}),
    division: form.division, whatsapp: form.whatsapp, season, features: form.features, parentsSee: form.parentsSee,
    // How the goalkeeper duty runs (an edit sends only what was changed).
    dutyModes: { gk: form.dutyModes?.gk || "auto", keeper: form.dutyModes?.keeper || "game" },
    // Only coaches still on the team keep Suggest, and only the super admin says who has it.
    ...(superAdmin ? { suggestCoaches: form.suggestCoaches.filter((e) => suggestCandidates(form).some((c) => c.email === e)) } : {}),
    strip: form.strip, // always sent: "" leaves a team that has none without one
    kit: sanitizeKit(form.kit), // the two kits' colours; always sent: {} is none chosen
    ...(form.leagueFormat ? { matchFormat: { playersOnField: form.leagueFormat.playersOnField, hasGK: !!form.leagueFormat.hasGK, periods: form.leagueFormat.periods, gameLength: form.leagueFormat.gameLength } } : {}),
    staff: form.staff.filter((s) => s.name.trim()).map(({ role, name, mobile, email }) => ({ role, name, mobile, email })),
    // The logo only when a new one was chosen (or it was removed); its size
    // and website whenever the form knows the logo they go with.
    ...(form.logoState === "changed" ? { logo: form.logo, logoFill: form.logoFill, logoSite: form.logoSite }
      : form.logoState === "ready" ? { logoFill: form.logoFill, logoSite: form.logoSite } : {}),
    ...(!editSlug && imported?.players.length ? { players: imported.players } : {}),
    ...(!editSlug && training.length ? { training: training.map((t) => ({ ...t, weekday: Number(t.weekday) })) } : {}),
    ...(editSlug ? { slug: editSlug } : {})
  };
}

// What saving an edit sends: the slug, `changedOnly` (the server refuses an
// edit from a page that still sends the whole form), and only what the form
// has changed since it opened (`opened`), each part of what a save sends
// against the same part for the form as it opened. A setting changed elsewhere while the form
// was open, or since the team list loaded (a coach's Team settings, say), is
// then left as it is, not put back with the rest of the form as it was. A new
// logo goes with its size and website.
function editPayload(form, opened, editSlug, { superAdmin = false } = {}) {
  const now = teamPayload(form, { editSlug, superAdmin });
  // The team's own logo arrives after the form opens; its size and website
  // were in the form from the start.
  const was = teamPayload({ ...opened, logoState: opened.logoState === "loading" ? "ready" : opened.logoState }, { editSlug, superAdmin });
  // Who may use Suggest is set only here. It is compared with the list as it
  // was saved, so a coach no longer on the team is taken off it by any save.
  if ("suggestCoaches" in was) was.suggestCoaches = opened.suggestCoaches;
  const sent = { slug: editSlug, changedOnly: true };
  for (const [key, value] of Object.entries(now)) {
    if (JSON.stringify(value) !== JSON.stringify(was[key])) sent[key] = value;
  }
  if ("logo" in sent) { sent.logoFill = now.logoFill; sent.logoSite = now.logoSite; }
  // The kits' colours go kit by kit (kitChanges): only a kit whose colour was
  // changed here ("" where it was taken away), so a kit a coach has given a
  // colour since keeps it.
  if ("kit" in sent) {
    delete sent.kit;
    sent.kitChanges = Object.fromEntries(["home", "away"].filter((k) => (now.kit[k] || "") !== (was.kit?.[k] || "")).map((k) => [k, now.kit[k] || ""]));
  }
  // What parents see and the features go switch by switch: only those
  // switched here, so one a coach has switched since stays as they left it.
  for (const key of ["parentsSee", "features", "dutyModes"]) {
    if (key in sent) sent[key] = Object.fromEntries(Object.entries(now[key]).filter(([k, v]) => was[key]?.[k] !== v));
  }
  return sent;
}
const STILL_SAVING_MS = 20_000;
export const DRIBL_BY_HAND = "The link is kept. To sync this draw, its fixtures request can still be pasted by hand under Enter by hand.";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// ", 4 with their scores" after a count of games, when some have one.
const withScores = (n) => (n > 0 ? `, ${n} with ${n === 1 ? "its score" : "their scores"}` : "");
// What reading a Squadi link found, said back in a sentence or two. The main
// league's scores are entered by hand (`scores` false), so its count of games
// says nothing of theirs.
const squadiFound = (found, { scores = true } = {}) => {
  const f = found && typeof found === "object" ? found : {};
  const what = [f.team, f.division, f.competition].filter(Boolean).join(" · ");
  const games = f.games == null ? "The draw could not be read just now, but the link is good. Its games sync by themselves."
    : f.games === 0 ? "No games are published for this team yet. They sync by themselves once they are. If that is not right, check the link is your team's."
    : `${plural(f.games, "game")} found${scores ? withScores(f.results) : ""}. They sync by themselves${scores ? "" : ", and the coaches enter the scores"}.`;
  return `${what ? what + ". " : ""}${games}`;
};
// What reading a Dribl link found, as the note under the field. The request
// has been filled in whatever this says; the note is about its draw. `admin`
// (the super admin) also gets the workings: Dribl's own words for what went
// wrong, the shape of its answer, and what it holds of the opposition's logos
// for the club logo library. A club admin gets what they can act on.
export function driblFound({ draw, problem, clubs }, { admin = true } = {}) {
  if (!draw) return admin
    ? { kind: "err", text: `The fixtures request is filled in, but Dribl did not give its draw: ${problem}` }
    : { kind: "warn", text: "The link will be kept when you save. Dribl didn't give its draw just now: it is read again whenever a coach opens the team." };
  // A problem that is the draw's own (the team name given is not in it) is
  // the setup's to fix; any other is how Dribl's answer was made.
  if (problem) return admin || problem === draw.problem ? { kind: "err", text: problem } : { kind: "warn", text: DRIBL_KEPT };
  if (!draw.games) return { kind: "warn", text: `${admin ? "The fixtures request is filled in. " : ""}Dribl lists no games in this draw yet. Once it does, they sync whenever a coach opens the team.` };
  const what = [draw.competition, draw.league].filter(Boolean).join(" · ");
  if (!draw.ours) return { kind: "warn", text: `${what ? what + ". " : ""}${plural(draw.games, "game")} found, but the draw does not show which team is yours. Choose it in the team name box below.` };
  const check = driblCheck(draw);
  const logos = admin ? driblLogoNote(draw.logos, clubs, draw.shape) : "";
  return {
    kind: check ? "warn" : "ok",
    text: `${[draw.ours, what].filter(Boolean).join(" · ")}. ${plural(draw.ourGames, "game")} found${withScores(draw.ourResults)}. They sync whenever a coach opens the team.${check ? " " + (admin ? check : SCORES_UNREAD) : ""}${logos ? " " + logos : ""}`
  };
}
// What the draw and Dribl's club list hold of the opposition's logos, for the
// club logo library, in a sentence or two: how many come through, where they
// are when the app does not show logos from there yet, and, when there are
// none, the field names a game had, so a screenshot shows what Dribl sends.
// Never a team, place or person: counts, host names and field names only.
export function driblLogoNote(logos, clubs, shape) {
  const l = logos && typeof logos === "object" ? logos : null;
  const c = clubs && typeof clubs === "object" ? clubs : null;
  const said = [];
  if (l?.teams) {
    if (l.shown) said.push(`Logos for ${l.shown} of the ${plural(l.teams, "team")} it plays come through.`);
    if (l.elsewhere?.length) said.push(`Logos for ${plural(l.withLogo - l.shown, "team")} are on ${l.elsewhere.join(", ")}, which the app does not show logos from yet.`);
    if (!l.withLogo) said.push(`Dribl gives no logos with these games${shape?.fields?.length ? ` (a game there has: ${shape.fields.slice(0, 40).join(", ")})` : ""}.`);
  }
  if (c?.error) said.push(`Dribl's club list could not be read (${String(c.error).replace(/\.+$/, "")}).`);
  else if (c && Number.isInteger(c.count)) {
    said.push(c.count ? `Dribl's club list has ${plural(c.count, "club")}, ${c.shown} with a logo the app can show.` : "Dribl's club list is empty.");
    if (c.elsewhere?.length) said.push(`Its other logos are on ${c.elsewhere.join(", ")}, which the app does not show logos from yet.`);
  }
  return said.join(" ");
}
// Whether Dribl's answer is the shape this app reads its results from: said
// only when it is not, with the names of the fields a game carried, so a
// screenshot of the note shows what to change. Dribl's answer cannot be seen
// from anywhere but a person's own browser, so this is where it is checked.
export function driblCheck(draw) {
  const shape = draw?.shape || {};
  const fields = (shape.fields || []).slice(0, 40).join(", ");
  const words = Object.keys(shape.statuses || {});
  const unread = (draw?.ourFinished || 0) - (draw?.ourResults || 0);
  if (unread > 0) return `Dribl calls ${plural(unread, "game")} of ours finished but gives no score this app can read. A game there has: ${fields}.`;
  if ((draw?.ourPast || 0) > 0 && words.length && words.every((w) => w === "(none)")) return `Dribl gives these games no status this app reads, so no scores are taken from them. A game there has: ${fields}.`;
  const unknown = words.filter((w) => w !== "(none)" && !driblStatus({ status: w }));
  if (unknown.length) return `Dribl uses ${unknown.length === 1 ? "a status" : "statuses"} this app does not know (${unknown.map((w) => `"${w}"`).join(", ")}), and takes no score from ${unknown.length === 1 ? "a game with it" : "games with them"}.`;
  return "";
}
// What reading a Majestri link found, as the note under the field.
export function majestriFound(found) {
  const f = found && typeof found === "object" ? found : {};
  const what = [f.competition, f.division].filter(Boolean).join(" · ");
  const teams = Array.isArray(f.teams) ? f.teams.length : 0;
  if (!f.ours) {
    const games = f.games ? `${plural(f.games, "game")} found for ${plural(teams, "team")}` : `No games are published yet for its ${plural(teams, "team")}`;
    return { kind: "warn", text: `${what ? what + ". " : ""}${games}. Choose yours in the team box below.` };
  }
  return { kind: "ok", text: `${[f.ours, what].filter(Boolean).join(" · ")}. ${f.ourGames
    ? `${plural(f.ourGames, "game")} found${withScores(f.ourResults)}. They sync by themselves.`
    : "No games are published for this team yet. They sync by themselves once they are."}` };
}
// What the scores choice means, said under it.
export const scoresFrom = (site) => `A game's score comes in from ${site} once ${site === "Squadi" ? "the competition confirms the result" : "the result is shown there"}. A score already in the app is never changed.`;
export const SCORES_BY_HAND = "Its scores are entered by hand by the team's coaches.";

// How much text arrived in one change to a box: the length of what is new
// between the part both values start with and the part both end with. Typing
// adds a character or two; a paste, or a link the phone's keyboard offers from
// its clipboard, adds a link's worth. Not every phone tells the page about a
// paste, so a whole link arriving at once is treated as one however it came.
const WHOLE_LINK = 10;
export function arrived(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return after.length - start - end;
}

// A draw's website link: the page it is on, kept beside its ids. It takes a
// line of its own under the ids, and once what is typed is a web address a
// link at the end of that line opens it in a new tab. When it is a fixtures
// page on Squadi, Dribl or Majestri, Read link fills the row in from it, and what was
// found shows underneath. A link pasted in, or put in whole some other way,
// is read straight away; one typed out waits for Read link or Enter.
function LinkField({ who, value, note, onChange, onRead }) {
  const href = websiteLink(value);
  const busy = note?.kind === "busy";
  const readable = !!feedProvider(value);
  const changed = (e) => {
    const next = e.target.value;
    onChange(next);
    if (arrived(value, next) >= WHOLE_LINK && feedProvider(next.trim())) onRead(next.trim());
  };
  return (
    <div style={{ flex: "1 1 100%", minWidth: 0 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
        <input className="adm-inp" style={{ flex: 1, minWidth: 0 }} aria-label={`${who} website link`} inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false}
          placeholder="Paste the draw's page link (https://…)" value={value} onChange={changed}
          onPaste={(e) => { const pasted = (e.clipboardData?.getData("text") || "").trim(); if (feedProvider(pasted)) { e.preventDefault(); onChange(pasted); onRead(pasted); } }}
          onKeyDown={(e) => { if (e.key === "Enter" && readable) { e.preventDefault(); if (!busy) onRead(value); } }} />
        {href && (
          <a className="adm-link" style={{ flexShrink: 0 }} href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open the ${who} website link in a new tab`}>
            Open<ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
        {readable && (
          <button type="button" className="adm-btn soft sm" style={{ flexShrink: 0 }} disabled={busy} aria-label={`Read link for ${who}`} onClick={() => onRead(value)}>{busy ? "Reading…" : "Read link"}</button>
        )}
      </div>
      {note && note.kind !== "busy" && (
        <div className={"adm-msg " + (note.kind === "err" ? "err" : note.kind === "ok" ? "ok" : "warn")} role={note.kind === "err" ? "alert" : "status"} style={{ marginTop: 8 }}>{note.text}</div>
      )}
    </div>
  );
}

// Staff rows: an email on a row gives that person a coach-level login, with the
// row's title shown in the app. On edit we keep EVERY existing row (including
// titles the coach added in the dashboard) so an admin save never drops them or
// wipes their emails, then make sure the three standard slots always show.
// Rows outside STAFF_ROLES are "custom": free-text title, removable.
const staffRow = (s = {}) => ({ role: s.role || "", name: s.name || "", mobile: s.mobile || "", email: s.email || "" });
function staffForEdit(existing) {
  const rows = (Array.isArray(existing) ? existing : []).map((s) => ({ ...staffRow(s), custom: !STAFF_ROLES.includes(s.role) }));
  for (const role of STAFF_ROLES) if (!rows.some((r) => r.role === role)) rows.push({ ...staffRow({ role }), custom: false });
  return rows;
}

// A fold inside a step, for what most setups leave alone: a link-styled
// button that opens it, and what it holds, kept (hidden) while it is shut so
// nothing in it is lost. Starts open when `initiallyOpen` (an edited team
// that already uses what it holds).
// `forceOpen` opens it whenever it turns truthy or changes: what it holds
// needs an answer. A count, raised each time, opens it again after it was shut.
function Disclosure({ label, name, initiallyOpen = false, forceOpen = false, children }) {
  const [open, setOpen] = useState(!!initiallyOpen || !!forceOpen);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  const id = useId();
  return (
    <div className="adm-more">
      <button type="button" className="adm-link adm-more-t" aria-expanded={open} aria-controls={id} aria-label={name || undefined} onClick={() => setOpen((o) => !o)}>
        <ChevronRight className="chev" size={14} aria-hidden="true" />{label}
      </button>
      <div id={id} className="adm-more-body" hidden={!open}>{children}</div>
    </div>
  );
}

// The club question: a box to type in, with the clubs of the directory that
// match offered under it (a combobox and its listbox). Arrow keys move through
// the list, Enter takes the one marked and Escape closes it; a club that isn't
// listed is simply left as typed. `onChange` is given the box's text: a
// club's own name when one is picked.
function ClubField({ id, value, onChange, autoFocus }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const found = open ? searchClubs(value) : [];
  // Nothing to offer once the box holds exactly the one club found.
  const list = found.length === 1 && found[0].name === value ? [] : found;
  const pick = (c) => { onChange(c.name); setOpen(false); setAt(-1); };
  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!open) { setOpen(true); setAt(-1); return; }
      if (!list.length) return;
      e.preventDefault();
      setAt((i) => (e.key === "ArrowDown" ? (i + 1) % list.length : (i <= 0 ? list.length : i) - 1));
    } else if (e.key === "Enter" && list[at]) { e.preventDefault(); pick(list[at]); }
    else if (e.key === "Escape" && list.length) { e.preventDefault(); setOpen(false); setAt(-1); }
  };
  return (
    <div className="adm-combo">
      <input id={id} className="adm-inp" role="combobox" aria-expanded={list.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={list[at] ? `${id}-opt-${list[at].key}` : undefined}
        placeholder="Start typing, e.g. Brisbane City" autoComplete="off" maxLength={80} value={value} autoFocus={autoFocus}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(-1); }}
        onKeyDown={onKeyDown} onBlur={() => { setOpen(false); setAt(-1); }} />
      <ul id={`${id}-list`} className="adm-combo-list" role="listbox" aria-label="Clubs" hidden={!list.length}>
        {list.map((c, i) => (
          // Pressed with the mouse or a finger, the box keeps the focus (and the list stays) until the club is taken.
          <li key={c.key} id={`${id}-opt-${c.key}`} role="option" aria-selected={i === at} className={i === at ? "at" : ""}
            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
            {c.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

// A kit's colour: one round swatch for each colour of the palette
// (lib/clubDirectory.js), the one chosen pressed. `label` names the group
// ("Home kit colour"); each swatch is named by its colour.
export function KitSwatches({ label, hex, onPick }) {
  return (
    <div className="adm-swatches" role="group" aria-label={label}>
      {KIT_COLOURS.map((c) => (
        <button key={c.key} type="button" className={"adm-swatch" + (c.hex === hex ? " on" : "")} aria-label={c.name} title={c.name}
          aria-pressed={c.hex === hex} style={{ background: c.hex }} onClick={() => onPick(c.key)} />
      ))}
    </div>
  );
}

// One step of the form, shown while it is the step being answered. A
// module-level component (never defined inside the wizard's render) so typing
// in a field doesn't remount it.
function Step({ n, id, title, optional, lead, active, children }) {
  return (
    <section className="adm-step" hidden={!active} aria-labelledby={id}>
      <div className="adm-step-h">
        {n ? <span className="adm-step-n" aria-hidden="true">{n}</span> : null}
        <h4 className="adm-step-t" id={id} tabIndex={-1}>{title}</h4>
        {optional && <span className="adm-pill">Optional</span>}
      </div>
      {lead && <div className="adm-note lead">{lead}</div>}
      {children}
    </section>
  );
}

// A part of the Extras step.
function Sub({ title, children }) {
  return (
    <div className="adm-sub">
      <h5 className="adm-sub-t">{title}</h5>
      {children}
    </div>
  );
}

// How a team of this age group plays to begin with, in words.
const ageNote = (age) => `${age}: ${formatWords(defaultFormatForAgeGroup(age))}, to begin with.`;
// The weekly training rows, said back: "Tue 17:00–18:00 at Oxley Park".
const dayName = (weekday) => WEEKDAYS.find(([v]) => v === String(weekday))?.[1] || "";
const trainingWords = (t) => `${dayName(t.weekday)} ${t.time}${t.endTime ? `–${t.endTime}` : ""}${t.location.trim() ? ` at ${t.location.trim()}` : ""}`;
const andList = (names) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
// What the new team's panel says of its fixtures: whether games come in,
// and which of the draws saved don't come in yet ("the main league",
// "Winterfest").
function fixturesLine({ connected, waiting }) {
  const one = waiting.length === 1;
  const notYet = waiting.length ? `${capital(andList(waiting))} ${one ? "isn't" : "aren't"} connected to ${one ? "its draw" : "their draws"} yet, so no games come in from ${one ? "it" : "them"}.` : "";
  if (connected) return `Games come in from the draw once the team is opened.${notYet ? " " + notYet : ""}`;
  if (notYet) return `${notYet} Add or read the link again with Edit once the draw is published.`;
  return "No fixtures yet. Add the draw's link with Edit once it is published.";
}
// Who can coach a listed team: its staff with an email (by name), then the
// coach logins that aren't on the staff list.
function coachList(t) {
  const staff = (t.staff || []).filter((s) => s.name && s.email);
  const emails = new Set(staff.map((s) => s.email.toLowerCase()));
  return [...staff.map((s) => s.name), ...(t.coachEmails || []).filter((e) => !emails.has(String(e).toLowerCase()))];
}

// onTeamsChanged: told after a team is created, edited or removed, so the
// page around the wizard can refresh anything that lists teams. scope: "super"
// (the site's owner) or "club" (a club admin), see the top of this file.
// only / onlySteps / heading: one team's form on its own, as a team's Settings
// shows it (components/Dashboard.jsx, Fixtures): no list of teams and nothing
// to add, the form of the team `only` (a slug) open at the steps named, and
// opened again as saved after each save. scope "coach" there: a coach's own team.
export default function TeamWizard({ onTeamsChanged, scope = "club", only = "", onlySteps = null, heading = "", footer = null, canAdd = true }) {
  const superAdmin = scope === "super";
  const uid = useId();
  const [teams, setTeams] = useState(null);
  const [err, setErr] = useState("");
  // A save, removal or key rotation is out: every team's Open, Edit and
  // Remove wait, and so do the form's Save and Rotate calendar key.
  const [busy, setBusy] = useState(false);
  // The form's own save is out: the form is locked until it is answered. What
  // has been sent can't be taken back, and what is typed meanwhile would not
  // go with it, so nothing in the form, Cancel included, can be touched.
  const [saving, setSaving] = useState(false);
  const [slowSave, setSlowSave] = useState(false); // still out after STILL_SAVING_MS
  useEffect(() => {
    setSlowSave(false);
    if (!saving) return;
    const t = setTimeout(() => setSlowSave(true), STILL_SAVING_MS);
    return () => clearTimeout(t);
  }, [saving]);
  // The form's own failures (its checks and its save), said by its buttons,
  // with the step they are about when it is not the one showing. Failures of
  // anything else (removing a team, rotating a key, reading the list) are
  // said at the top of the card, by the team rows.
  const [formErr, setFormErr] = useState("");
  const [errStep, setErrStep] = useState(null);
  const [leagueFormatOpen, setLeagueFormatOpen] = useState(false);
  const fail = (text, at = null) => { setFormErr(text); setErrStep(at); };
  const [logoBusy, setLogoBusy] = useState(false); // a new logo is still being fitted or fetched
  const [form, setForm] = useState(null);      // BLANK-shaped draft (null = closed)
  const [editSlug, setEditSlug] = useState(null); // slug being edited, else creating
  const [created, setCreated] = useState(null);   // the new team's panel
  const [saved, setSaved] = useState("");         // the name of the team an edit just saved
  const [copied, setCopied] = useState("");
  // The step showing, and whether moving to it should take the focus there.
  const [stepKey, setStepKey] = useState("team");
  const moved = useRef(false);
  const wizardRef = useRef(null);
  const panelRef = useRef(null);
  const savedRef = useRef(null);
  // The competition whose More options a failed save needs open, and how many
  // times it has asked: { key, n }.
  const [attend, setAttend] = useState(null);

  // The club a club admin runs, when they were given one (/api/teams): the
  // list is that club's teams, and a new team is made in it.
  const [ownClub, setOwnClub] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await teamsRequest({ cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "load failed");
      const j = await r.json();
      setTeams(j.teams);
      setOwnClub(typeof j.club === "string" ? j.club : "");
      setLoadFailed(false);
    } catch (e) {
      // One team's form on its own says so quietly, in its place on the page.
      if (only) setLoadFailed(true); else setErr(String(e.message || e));
    }
  }, [only]);
  useEffect(() => { load(); }, [load]);

  const copy = (text, tag) => {
    try { navigator.clipboard?.writeText(text); setCopied(tag); setTimeout(() => setCopied(""), 1800); } catch {}
  };
  const feedUrl = (t) => `${window.location.origin}/api/calendar?key=${t.calendarKey}`;

  // The open form as it was when it opened (formShape), so leaving it with
  // changes in it can ask first; and the form itself, so saving an edit sends
  // only what has been changed in it (editPayload).
  const asOpened = useRef("");
  const opened = useRef(null);
  // What the open form found of the team's own logo: "none" (it has none, or
  // the form is for a new team), "loading", "ready" (shown) or "unknown" (it
  // couldn't be shown). See onLogo.
  const foundLogo = useRef("none");
  // Each opening draws the form afresh (it keys the form), even for the team
  // already open, so nothing on its way to the form as it was reaches it.
  const [opens, setOpens] = useState(0);
  // `stored`: the form as the team is stored, where the form shows something
  // another way (a team saved as U12+ shows U12): an edit sends what differs
  // from it, so saving the form saves it as shown.
  const showForm = (f, stored = f, first = "team") => {
    asOpened.current = formShape(f); opened.current = stored; setOpens((n) => n + 1); setForm(f);
    setStepKey(only && onlySteps?.length ? onlySteps[0] : first); setCreated(null); if (!only) setSaved(""); fail("");
  };
  const openCreate = () => {
    setEditSlug(null); foundLogo.current = "none";
    showForm({
      ...BLANK, club: ownClub ? clubName(ownClub) || ownClub : "", squadi: [squadiRow()], season: newSeason(), features: { ...DEFAULT_FEATURES }, dutyModes: { ...BLANK.dutyModes }, suggestCoaches: [], parentsSee: { ...DEFAULT_PARENTS_SEE },
      training: [], competitions: [], staff: BLANK.staff.map((s) => ({ ...s }))
    }, undefined, ownClub ? "team" : "club");
  };
  // A team whose settings couldn't be read when the list loaded (readFailed)
  // isn't opened: its form would show every one of them empty, and saving it
  // would put the empties in their place. Its row says so (Try again).
  const openEdit = (t) => {
    if (t.readFailed) return;
    setEditSlug(t.slug);
    foundLogo.current = t.hasLogo ? "loading" : "none";
    const f = {
      // A team with no age group (one set in the environment, whose document
      // has none either) shows none chosen, and is saved without one.
      // Its club in words; none for a team set up before clubs were asked
      // for, which stays that way unless one is given. Its name is its own.
      club: clubName(t.club || ""), name: t.name, nameOwn: true, ageGroup: ageForEdit(t.ageGroup), strip: t.strip || "",
      kit: sanitizeKit(t.kit), kitFrom: "",
      coachEmails: (t.coachEmails || []).join(", "),
      division: t.division || "", whatsapp: t.whatsapp || "", season: seasonForEdit(t.season),
      squadi: !t.squadi && Array.isArray(t.sides) && t.sides.length === 2 ? t.sides.map((label) => squadiRow({ label })) : seasonFeedsForEdit(t.squadi), seasonName: t.seasonName || "",
      competitions: (t.competitions || []).map((c) => competitionRow(c)),
      importText: "", training: [],
      features: { ...DEFAULT_FEATURES, ...(t.features || {}) },
      dutyModes: { gk: dutyMode(t, "gk"), keeper: keeperPer(t) },
      suggestCoaches: Array.isArray(t.suggestCoaches) ? t.suggestCoaches : [],
      parentsSee: { ...DEFAULT_PARENTS_SEE, ...(t.parentsSee || {}) },
      logo: "", logoFill: t.logoFill || 1, logoSite: t.logoSite || "", logoState: t.hasLogo ? "loading" : "none",
      staff: staffForEdit(t.staff),
      matchFormat: t.matchFormat || null
    };
    showForm(f, { ...f, ageGroup: t.ageGroup || "" });
  };

  // Opening another team's form, starting this one again, closing it or
  // leaving the page with Open would throw away what has been typed: if
  // anything has been changed, or a new logo is on its way, ask first. `then`
  // is what OK goes on to do ("edit Riverside U9 Otters").
  const mayLeaveForm = (then) => {
    if (!form || (!logoBusy && formShape(form) === asOpened.current)) return true;
    const savedName = editSlug ? (teams || []).find((t) => t.slug === editSlug)?.name || editSlug : "";
    const ask = editSlug ? `Discard your changes to ${savedName}?` : `Discard the new team you started${form.name.trim() ? ` (${form.name.trim()})` : ""}?`;
    return window.confirm(`${ask}\n\nOK: ${editSlug ? "discard them" : "discard it"} and ${then}.\nCancel: keep editing.`);
  };
  const closeForm = () => { setForm(null); setEditSlug(null); fail(""); };

  // Open a team from club admin. This is how the people who run the club
  // reach a team they hold no role on: the team_slug cookie names it, and
  // dropping act_as lets the server pick the strongest role they hold there
  // (rather than a role last worn on some other team).
  const openDashboard = (t) => {
    document.cookie = `team_slug=${encodeURIComponent(t.slug)}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`;
    document.cookie = "act_as=; path=/; max-age=0; samesite=lax";
    window.location.href = "/";
  };
  const rotateKey = async (slug) => {
    if (!window.confirm("Rotate the calendar key? Every existing calendar subscription stops updating until people re-subscribe with the new link.")) return;
    setBusy(true); setErr("");
    try {
      const r = await teamsRequest({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, rotateCalendarKey: true }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "rotate failed");
      await load();
    } catch (e) { setErr(String(e.message || e)); }
    setBusy(false);
  };

  // Live parse of the Majestri paste / CSV upload (create flow only).
  const imported = useMemo(
    () => (form && !editSlug && form.importText.trim() ? parsePlayerImport(form.importText) : { isMajestri: false, players: [], staff: [] }),
    [form, editSlug]
  );
  // The file's coach and manager rows against the Coaches step: who would be
  // added or filled in if they were used. Nothing moves until "Add them to
  // the coaches" is pressed, and the rows stay editable afterwards.
  const staffFromFile = useMemo(
    () => mergeImportedStaff(form ? form.staff : [], imported.staff),
    [form, imported]
  );
  const staffToUse = staffFromFile.added.length + staffFromFile.updated.length;
  const useFileStaff = () => setForm((f) => ({
    ...f,
    staff: mergeImportedStaff(f.staff, imported.staff).staff.map((s) => ({ ...staffRow(s), custom: s.custom ?? !STAFF_ROLES.includes(s.role) }))
  }));
  // An edited team's own logo is fetched on its own: the list says only
  // whether there is one (the picture is too heavy to send for every team).
  useEffect(() => {
    if (!editSlug || form?.logoState !== "loading") return;
    let live = true;
    (async () => {
      let logo = "";
      try {
        const r = await fetch(`/api/teams?logo=${encodeURIComponent(editSlug)}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (r.ok && typeof j.logo === "string") logo = j.logo;
      } catch {}
      if (live) {
        foundLogo.current = logo ? "ready" : "unknown";
        setForm((f) => (f && f.logoState === "loading" ? { ...f, logo, logoState: foundLogo.current } : f));
      }
    })();
    return () => { live = false; };
  }, [editSlug, form?.logoState]);
  // A logo chosen in the picker is a change, and so is taking away the team's
  // own logo the form showed. Back to no logo when the form showed none (the
  // team has none, or its own couldn't be shown), the logo is as the form
  // found it: nothing about it is saved, and the logo the team has, or one
  // set since in Team settings, stays.
  const onLogo = (v) => setForm((f) => {
    if (!f) return f;
    if (!v.logo && foundLogo.current !== "ready") {
      const o = opened.current || {};
      return { ...f, logo: "", logoFill: o.logoFill ?? 1, logoSite: o.logoSite ?? "", logoState: foundLogo.current };
    }
    return {
      ...f, logo: v.logo, logoFill: v.fill, logoSite: v.site,
      logoState: v.logo !== f.logo || f.logoState === "changed" ? "changed" : f.logoState
    };
  });

  const onCsvFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm((f) => ({ ...f, importText: String(reader.result || "") }));
    reader.readAsText(file);
    e.target.value = ""; // allow re-selecting the same file
  };

  // Read the website link of a main-league row or a competition row and fill
  // the row in from it. `list` is the form key the row lives in ("squadi" for
  // the main league, "competitions"), and `key` the row's own. The row is
  // found again by its key and its link when the answer comes back, so a row
  // removed or changed in the meantime is left as it is. A link that is not a
  // fixtures page on Squadi, Dribl or Majestri has nothing to read and is
  // simply the website link it was. `team` is the Majestri team just chosen,
  // when this read is to check it.
  const readLink = async (list, key, text, { team: chosen } = {}) => {
    const patch = (fn, only) => setForm((f) => (!f ? f : { ...f, [list]: f[list].map((r) => (r.key === key && (!only || r.link === only) ? fn(r) : r)) }));
    // The row as this read found it: on a paste, as it was before the paste.
    const before = form?.[list]?.find((r) => r.key === key);
    if (!feedProvider(text)) return;
    const parsed = parseFeedLink(text);
    // A page on one of them that does not name a team's draw: said, and kept.
    if (parsed.error) { patch((r) => ({ ...r, note: { kind: "warn", text: parsed.error } })); return; }
    // The main league's draw is read from Squadi. A draw on Dribl or Majestri
    // pasted there becomes a competition of its own, read there, while there
    // is room for one.
    if (parsed.provider !== "squadi" && list === "squadi") {
      // The main league is left as it was before the link went in, its own
      // link and draw included, unless what it had was this draw's link.
      const kept = before && !["dribl", "majestri"].includes(feedProvider(before.link.trim()));
      const asBefore = (r, note) => (kept
        ? { ...r, link: before.link, competitionId: before.competitionId, divisionId: before.divisionId, teamId: before.teamId, note }
        : { ...r, link: "", note });
      const at = form?.competitions?.length ?? MAX_COMPETITIONS;
      if (at >= MAX_COMPETITIONS) {
        const note = { kind: "warn", text: DRIBL_IN_SEASON };
        setForm((f) => (!f ? f : { ...f, squadi: f.squadi.map((r) => (r.key !== key ? r : asBefore(r, note))) }));
        return;
      }
      const site = parsed.provider === "dribl" ? "Dribl" : "Majestri";
      const moved = { ...competitionRow(), link: parsed.link };
      const note = { kind: "ok", text: MOVED_TO_COMPETITION(site) };
      setForm((f) => (!f ? f : {
        ...f,
        squadi: f.squadi.map((r) => (r.key !== key ? r : asBefore(r, note))),
        competitions: [...f.competitions, moved]
      }));
      readLink("competitions", moved.key, parsed.link);
      return;
    }
    // A Majestri page is read for the team the row already has, so the answer
    // can say whether it is in this competition. An answer for a team since
    // changed in the box is left to the read for the new one.
    const team = parsed.provider === "majestri" ? String(chosen ?? before?.majestri?.team ?? "").trim() : "";
    const current = (r) => parsed.provider !== "majestri" || r.majestri.team.trim() === team;
    patch((r) => ({ ...r, link: parsed.link, note: { kind: "busy" } }));
    try {
      if (parsed.provider === "dribl") {
        // Dribl's club list is read too only for the super admin: it is for the club logo library.
        const got = await readDriblLink(parsed.link, { team: before?.dribl?.team || "", withClubs: superAdmin });
        // One source to a row: the Dribl request takes the place of any Squadi
        // ids. A club admin's draw that can't be read is kept as its link only,
        // so the team list flags it for the site's owner, as the note says.
        const note = driblFound(got, { admin: superAdmin });
        const url = note.text === DRIBL_KEPT ? "" : got.url;
        patch((r) => ({
          ...r, squadi: squadiForEdit(), dribl: { url, team: r.dribl.team }, majestri: majestriForEdit(), teams: got.draw?.teams || [], note,
          name: r.name.trim() ? r.name : String(got.draw?.competition || "").slice(0, 40)
        }), parsed.link);
        return;
      }
      const res = await fetch("/api/feed-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link: parsed.link, ...(team ? { team } : {}) }) });
      const j = await res.json().catch(() => ({}));
      if (parsed.provider === "majestri") {
        if (!res.ok || !j.majestri) throw new Error(j.error || "Couldn't read that link. Try again.");
        // The competition's page takes the place of any other source on the
        // row. Our team is the one Majestri found, or none: a name that is not
        // one of its teams is cleared, so it is chosen again from them.
        patch((r) => (!current(r) ? r : {
          ...r, squadi: squadiForEdit(), dribl: driblForEdit(), majestri: majestriForEdit(j.majestri),
          teams: Array.isArray(j.found?.teams) ? j.found.teams : [], note: majestriFound(j.found),
          name: r.name.trim() ? r.name : String(j.found?.competition || "").slice(0, 40)
        }), parsed.link);
        return;
      }
      if (!res.ok || !j.squadi) throw new Error(j.error || "Couldn't read that link. Try again.");
      const ids = { competitionId: String(j.squadi.competitionId), divisionId: String(j.squadi.divisionId), teamId: String(j.squadi.teamId) };
      const note = { kind: "ok", text: squadiFound(j.found, { scores: list !== "squadi" }) };
      patch((r) => (list === "squadi"
        ? { ...r, ...ids, note }
        // The Squadi ids take the place of any other source, and a competition
        // with no name yet takes Squadi's name for it, which can be changed.
        : { ...r, squadi: ids, dribl: driblForEdit(), majestri: majestriForEdit(), teams: [], note, name: r.name.trim() ? r.name : String(j.found?.competition || "").slice(0, 40) }), parsed.link);
    } catch (e) {
      const said = String(e?.message || e);
      // A Dribl link that couldn't be turned into its fixtures request: the
      // super admin can still paste the request by hand; a club admin is told
      // the link is kept and someone will finish it, or, when the row still
      // has the request it was saved with (the same link read again), that
      // its draw stays as it was.
      const text = (r) => (parsed.provider !== "dribl" ? said : superAdmin ? `${said} ${DRIBL_BY_HAND}` : r.dribl.url.trim() ? DRIBL_NOT_REREAD : DRIBL_KEPT);
      patch((r) => (!current(r) ? r : { ...r, note: { kind: parsed.provider === "dribl" && !superAdmin ? "warn" : "err", text: text(r) } }), parsed.link);
    }
  };

  // The steps this form has: an edit has no players, training or check.
  // A club admin's own club is in place already, so theirs has no Club page.
  const steps = STEPS.filter((s) => !(editSlug && s.create)).filter((s) => !only || !onlySteps || onlySteps.includes(s.key)).filter((s) => s.key !== "club" || !ownClub);
  const pages = PAGES.map((pg) => ({ ...pg, steps: pg.steps.filter((k) => steps.some((st) => st.key === k)) })).filter((pg) => pg.steps.length);
  const pageKey = pageOf(stepKey).key;
  const stepAt = Math.max(0, pages.findIndex((pg) => pg.key === pageKey));
  const go = (key) => { moved.current = true; setStepKey(key); };
  // Moving to a step takes the focus to its title, and the form's top into view.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    document.getElementById(`${uid}-${stepKey}`)?.focus?.();
    wizardRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [stepKey, uid]);
  // /admin?edit=<slug>&step=<key>: a team's own Settings (Club set-up) sends an
  // admin straight to that team's form at that step. Asked once, as the teams
  // arrive, and taken out of the address so a reload doesn't open it again.
  const askedFor = useRef(false);
  useEffect(() => {
    if (askedFor.current || !teams) return;
    askedFor.current = true;
    let q;
    try { q = new URLSearchParams(window.location.search); } catch { return; }
    const slug = q.get("edit"), step = q.get("step");
    if (!slug) return;
    q.delete("edit"); q.delete("step");
    try { window.history.replaceState(null, "", window.location.pathname + (q.toString() ? `?${q}` : "")); } catch {}
    const t = teams.find((x) => x.slug === slug);
    if (!t || t.readFailed) return;
    openEdit(t);
    if (STEPS.some((st) => st.key === step && !st.create)) setStepKey(step);
    setTimeout(() => wizardRef.current?.scrollIntoView?.({ block: "start" }), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams]);
  // One team's form on its own: open whenever it isn't (as the teams arrive,
  // and again after a save or Undo changes, from what is now saved).
  const onlyTeam = only && teams ? teams.find((t) => t.slug === only) || null : null;
  useEffect(() => {
    if (!only || form || !onlyTeam || onlyTeam.readFailed) return;
    openEdit(onlyTeam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only, form, onlyTeam]);
  // The new team's panel takes the focus, and comes into view, as it appears.
  useEffect(() => {
    if (!created) return;
    panelRef.current?.focus?.();
    panelRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [created]);
  // So does the word that an edit was saved, as the form closes.
  useEffect(() => {
    if (!saved) return;
    savedRef.current?.focus?.();
    savedRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [saved]);

  // A new team's name has to make an ID; an edited team keeps the one it has.
  const nameOk = !!form && (!!editSlug || SLUG_RE.test(slugify(form.name)));

  const submit = async () => {
    // What the server would refuse, said here first with the step it is on.
    if (!form.name.trim()) { fail("Give the team a name.", "team"); return; }
    if (!editSlug && !nameOk) { fail(NAME_MAKES_NO_ID, "team"); return; }
    if (form.staff.filter((s) => s.name.trim()).length > STAFF_MAX) { fail(`A team can have at most ${STAFF_MAX} staff members.`, "coaches"); return; }
    // A link still being read has filled nothing in yet: saving now would keep
    // the link and none of what it is about to find.
    if ([...form.squadi, ...form.competitions].some((r) => r.note?.kind === "busy")) { fail(LINK_BEING_READ, "fixtures"); return; }
    // Likewise a new logo still on its way: saving now would leave it out.
    if (logoBusy) { fail(LOGO_BEING_READY, "extras"); return; }
    // Two filled rows are sent as the labelled pair (teamPayload): each needs
    // a label, and a different one.
    const rows = form.squadi.filter(rowFilled);
    if (rows.length === 2) {
      const labels = rows.map((r) => r.label.trim());
      const bad = labels.some((l) => !l) ? "Give each Squadi team a label, like McKay and McKain."
        : labels[0].toLowerCase() === labels[1].toLowerCase() ? "The two Squadi team labels must be different."
        // A pair is two draws: each needs its IDs, which reading its link fills in.
        : !rows.every(leagueReady) ? (rows.filter((r) => !leagueReady(r)).every((r) => onSquadi(r.link)) ? TWO_TEAMS_UNREAD : superAdmin ? TWO_TEAMS_NO_DRAW : TWO_TEAMS_NO_LINK)
        : "";
      if (bad) { fail(bad, "fixtures"); return; }
    }
    // Two rows and no draw in either: two teams by name alone, each needing one.
    if (rows.length === 0 && form.squadi.length === 2) {
      const labels = form.squadi.map((r) => r.label.trim());
      const bad = labels.some((l) => !l) ? "Give each team a label, like McKay and McKain, or remove the second team."
        : labels[0].toLowerCase() === labels[1].toLowerCase() ? "The two team labels must be different." : "";
      if (bad) { fail(bad, "fixtures"); return; }
    }
    const kept = (c) => c.name.trim() || hasSquadiIds(c.squadi) || c.dribl.url.trim() || c.link.trim();
    const compName = (c) => c.name.trim() || `Competition ${form.competitions.indexOf(c) + 1}`;
    // A link that isn't a web page's address can't be shown as a link.
    for (const r of rows) {
      const problem = r.link.trim() && websiteLinkProblem(r.link.trim());
      if (problem) { fail(`${rows.length === 2 ? r.label.trim() : "Main league"}: ${problem}`, "fixtures"); return; }
    }
    for (const c of form.competitions.filter(kept)) {
      const problem = c.link.trim() && websiteLinkProblem(c.link.trim());
      if (problem) { fail(`${compName(c)}: ${problem}`, "fixtures"); return; }
    }
    // A competition's format, once it is being set, is confirmed before it is kept.
    const unconfirmed = form.competitions.find((c) => kept(c) && c.format && !c.formatOk);
    if (unconfirmed) {
      setAttend((a) => ({ key: unconfirmed.key, n: (a?.n || 0) + 1 }));
      fail(`Confirm how ${unconfirmed.name.trim() || "the new competition"} is played (its match format) before saving.`, "fixtures"); return;
    }
    // A Majestri draw is read for our team in it, so one has to be chosen.
    const noTeam = form.competitions.find((c) => onMajestri(c) && !c.majestri.team.trim() && !c.majestri.teamId);
    if (noTeam) { fail(`Choose your team for ${compName(noTeam)} in its team box.`, "fixtures"); return; }
    setBusy(true); setSaving(true); fail(""); setErr("");
    const payload = editSlug ? editPayload(form, opened.current, editSlug, { superAdmin }) : teamPayload(form, { imported, superAdmin });
    try {
      const r = await teamsRequest({
        method: editSlug ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const j = await r.json().catch(() => ({}));
      // The server says which step a refusal is about, when it is one.
      if (!r.ok) throw Object.assign(new Error(j.error || "save failed"), { at: STEPS.some((st) => st.key === j.at) ? j.at : null });
      await load();
      onTeamsChanged?.();
      if (!editSlug) {
        // What the panel says about who can sign in now, from what was sent.
        // A team brought back keeps the staff list it had, so of what was
        // sent only the extra coach emails are logins.
        const coaches = suggestCandidates(j.restored ? { ...form, staff: [] } : form).map((c) => c.name || c.email);
        const players = j.restored ? [] : imported.players;
        // Which draws come in, and which saved don't yet.
        const sentComps = form.competitions.filter(kept);
        const waiting = [
          ...(rows.length && !rows.some(leagueReady) ? ["the main league"] : []),
          ...sentComps.filter((c) => !compReady(c)).map(compName)
        ];
        setCreated({
          ...j.team, restored: !!j.restored, coaches,
          players: players.length, families: players.filter((p) => (p.parentEmails || []).length).length,
          trainingSeeded: j.trainingSeeded || 0,
          fixtures: { connected: rows.some(leagueReady) || sentComps.some(compReady), waiting }
        });
      } else setSaved(form.name.trim());
      setForm(null); setEditSlug(null);
    } catch (e) { fail(String(e.message || e), e?.at || null); }
    setBusy(false); setSaving(false);
  };

  const remove = async (t) => {
    if (!window.confirm(`Remove ${t.name}?\n\nIts coaches and families lose it straight away.`)) return;
    const purgeData = window.confirm(`Also wipe ${t.name}'s players, games, replies and duties?\n\nOK: wipe them for good.\nCancel: keep them, so adding ${t.name} again brings them back.`);
    setBusy(true); setErr("");
    try {
      const r = await teamsRequest({ method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: t.slug, purgeData }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "delete failed");
      // The team open in the form is gone: so is its form, and any word of it.
      if (t.slug === editSlug) closeForm();
      setSaved("");
      if (created?.slug === t.slug) setCreated(null);
      await load();
      onTeamsChanged?.();
    } catch (e) { setErr(String(e.message || e)); }
    setBusy(false);
  };

  // Where a team came from: made here (editable, removable) or defined in the
  // TEAMS environment variable. The super admin's to know.
  const srcPill = (t) => t.source === "stored"
    ? <span className="adm-pill ok">Created here</span>
    : <span className="adm-pill">Set in the environment</span>;

  const editing = editSlug ? (teams || []).find((t) => t.slug === editSlug) : null;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const stepId = (key) => `${uid}-${key}`;
  const stepProps = (key) => {
    const at = steps.findIndex((s) => s.key === key);
    // A step this form leaves out (one team's form on its own) is never shown.
    const s = steps[at] || STEPS.find((x) => x.key === key);
    // Numbered by its page, on the page's first step; shown with the rest of its page.
    const pg = pages.findIndex((x) => x.steps.includes(key));
    return { n: pg >= 0 && pages[pg].steps[0] === key ? pg + 1 : 0, id: stepId(key), title: s.title, optional: s.optional, active: at >= 0 && pageOf(key).key === pageKey };
  };
  const has = (key) => steps.some((s) => s.key === key);
  // The two kits in the colours the form has for them, and the team step's
  // answers changed with what follows from them (follow, above).
  const kits = teamKits({ kit: form?.kit });
  const kitWords = (strip) => { const k = kits.find((x) => x.strip === strip); return k ? `${k.side} kit (${k.colour})` : "No kit set"; };
  const openedKit = sanitizeKit(editing?.kit);
  const answer = (patch) => setForm((f) => follow({ ...f, ...patch }, f, { creating: !editSlug, openedKit }));
  // The club as it will be saved, and the crest that is built in for it.
  const club = form ? clubValue(form.club) : "";
  const crest = clubCrest(club);
  // A logo of the team's own: one it was saved with, or one chosen (or taken
  // away) in this form. The club's crest stands in only when there is none,
  // so the logo part of Extras is left out then. It stays while a picture
  // is on its way, so that it can arrive.
  const ownLogo = !!form && (form.logoState !== "none" || logoBusy);
  const logoFromClub = !!crest && !ownLogo;
  // The main-league rows that will be kept (leagueReady says which come in).
  const leagueRows = form ? form.squadi.filter(rowFilled) : [];
  // The competitions that will be kept, each named as its row is in the Fixtures step, and those of them no games come in from yet.
  const namedComps = form ? form.competitions.map((c, i) => ({ c, i })).filter(({ c }) => c.name.trim() || c.link.trim() || hasSquadiIds(c.squadi) || c.dribl.url.trim()) : [];
  const compsWaiting = namedComps.filter(({ c }) => !compReady(c));
  const coachesWithEmail = form ? suggestCandidates(form) : [];
  // The training days the server keeps.
  const trainingKept = form ? form.training.slice(0, TRAINING_MAX).filter((t) => TIME_RE.test(t.time)) : [];

  // The club's own part of the form: which club, and its logo and kit colours.
  // On the Club page of a new team; in an edit (which has no Club page) the
  // club is asked with the team and the rest sits with its other options.
  const clubAsk = !form ? null : (<>
            <label className="adm-fl" htmlFor={`${uid}-clubname`}>Club</label>
            {ownClub
              ? <input id={`${uid}-clubname`} className="adm-inp" value={form.club} readOnly aria-describedby={`${uid}-clubown`} />
              : <ClubField id={`${uid}-clubname`} value={form.club} onChange={(text) => answer({ club: text })} autoFocus={!editSlug} />}
            {ownClub && <div className="adm-note" id={`${uid}-clubown`}>The club you run. Every team you set up is in it.</div>}
            {ownClub ? null : !club ? <div className="adm-note">{editSlug ? "Optional. " : ""}Pick the club from the list as you type. A club that isn't listed can be typed in full.</div>
              : crest ? (
                <div className="adm-clubline">
                  <img className="adm-clubcrest" src={crest} alt="" />
                  <span className="adm-note" style={{ marginTop: 0 }}><b>{clubName(club)}</b>. {ownLogo && form.logoState !== "changed"
                    ? "This team has a logo of its own, which it keeps. Without one it would show the club's logo."
                    : ownLogo ? "The team shows the club's logo unless it has one of its own (Extras)."
                    : "The team shows the club's logo."}</span>
                </div>
              ) : <div className="adm-note">{ownLogo
                ? `There is no logo for ${clubName(club)} built in. The team shows its own.`
                : `There is no logo for ${clubName(club)} built in, so the team shows its initials until a logo is added under Extras.`}</div>}
  </>);
  const kitColours = !form ? null : (<>
              {kits.map((k) => {
                const side = k.side.toLowerCase();
                return (
                  <div key={k.strip} className="adm-kitrow">
                    <div className="adm-fl">{k.side} kit: {k.colour}</div>
                    <KitSwatches label={`${k.side} kit colour`} hex={k.hex}
                      onPick={(key) => setForm((f) => ({ ...f, kit: { ...f.kit, [side]: key }, kitFrom: "hand" }))} />
                  </div>
                );
              })}
              {form.kitFrom === "register" && <div className="adm-note">From Football Queensland's kit register. Change either if it's wrong.</div>}
              {kits[0].hex === kits[1].hex && <div className="adm-note warn-text">The home and away kits are the same colour. A different away colour helps when the other team wears this one.</div>}
  </>);
  const logoPick = !form ? null : (!logoFromClub && (
              <Sub title="Team logo">
                {form.logoState === "loading"
                  ? <div className="adm-note" role="status">Loading the team's logo…</div>
                  : <>
                    {form.logoState === "unknown" && <div className="adm-note">This team has a logo of its own that couldn't be shown here. Upload or pick one to replace it.</div>}
                    <LogoPicker ui="admin" name={form.name} value={{ logo: form.logo, fill: form.logoFill, site: form.logoSite }} onChange={onLogo} onBusy={setLogoBusy} disabled={busy} fallback={clubCrestOrOurs({ club })} />
                    <div className="adm-note">Shown in the team's header and beside its name on every game. With none of its own, the team shows {club && !crest ? "its initials" : "the club's crest"}. The coach can change it in Team settings, under Club logo.</div>
                  </>}
              </Sub>
            ));

  return (
    <section className="adm-card" aria-labelledby="adm-teams">
      <h2 className="adm-label" id="adm-teams">{only ? heading || "Team set-up" : "Teams"}</h2>
      {err && <div className="adm-msg err" role="alert" style={{ marginTop: 10 }}>{err}</div>}

      {created && (
        <div className="adm-msg ok adm-done" role="status" tabIndex={-1} ref={panelRef} style={{ marginTop: 10 }}>
          <div className="adm-done-t"><Check size={16} aria-hidden="true" />{created.name} is set up</div>
          {created.restored && (
            <div className="plain" style={{ marginTop: 8 }}>
              This team was set up before and its data was kept, so its staff, players, games and settings from then are back.
              It has the name and age group, and the season, given here, but the staff, players, training and extras entered here weren't used: change them in the team itself, or with Edit.
            </div>
          )}
          <ul className="adm-ready plain">
            {created.restored
              ? created.coaches.length > 0 && <li>{`Coach ${created.coaches.length === 1 ? "login" : "logins"} added: ${andList(created.coaches)}.`}</li>
              : <li>{created.coaches.length
                ? `${created.coaches.length === 1 ? "1 coach" : `${created.coaches.length} coaches`} can sign in now: ${andList(created.coaches)}.`
                : "No coach has an email yet, so nobody can sign in to run the team. Add one with Edit."}</li>}
            {!created.restored && <li>{created.families
              ? `${plural(created.players, "player")} added, ${created.families} with a parent's email: those families can sign in with it.`
              : created.players
                ? `${plural(created.players, "player")} added, but none with a parent's email yet, so families can't sign in. The coach can add the emails on the Squad tab.`
                : "No players yet. The coach can import the list on the Squad tab, and families then sign in with the email on their child's record."}</li>}
            {created.trainingSeeded > 0 && <li>{plural(created.trainingSeeded, "weekly training session")} on the calendar.</li>}
            <li>{fixturesLine(created.fixtures)}</li>
          </ul>
          <div className="plain" style={{ marginTop: 8 }}>Everyone signs in at {origin} with their email.</div>
          <div className="adm-form">
            <button className="adm-btn sm" onClick={() => openDashboard(created)}>Open {created.name}</button>
            <button className="adm-btn soft sm" onClick={openCreate}><Plus size={14} aria-hidden="true" />Add another team</button>
            <button className="adm-btn soft sm" onClick={() => setCreated(null)}>Done</button>
          </div>
        </div>
      )}
      {saved && (
        <div className="adm-msg ok adm-done" role="status" tabIndex={-1} ref={savedRef} style={{ marginTop: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}><Check size={16} aria-hidden="true" />Saved the changes to {saved}.</div>
        </div>
      )}

      {only && (loadFailed || (teams && (!onlyTeam || onlyTeam.readFailed))) ? (
        <div className="adm-empty">This couldn't be loaded just now. <button type="button" className="adm-link" onClick={() => { setLoadFailed(false); load(); }}>Try again</button></div>
      ) : !teams ? (
        <div className="adm-empty">Loading…</div>
      ) : only ? null : (
        <>
          {teams.map((t) => {
            const coaches = coachList(t);
            const draws = drawState(t);
            return (
              <div key={t.slug} className="adm-team">
                <div className="adm-team-top">
                  <span className="adm-team-name">{t.name}</span>
                  {t.ageGroup && <span className="adm-pill">{t.ageGroup}</span>}
                  {t.season && <span className="adm-pill">{seasonLabel(t.season)}</span>}
                  {draws.unread ? <span className="adm-pill warn">Draw not connected</span> : !draws.connected && <span className="adm-pill warn">No fixtures yet</span>}
                  {superAdmin && srcPill(t)}
                </div>
                <div className="adm-team-meta">
                  {superAdmin && <span>Slug <b>{t.slug}</b></span>}
                  <span>{coaches.length ? `Coaches: ${coaches.join(", ")}` : "No coach logins yet"}</span>
                </div>
                <div className="adm-team-acts">
                  <button disabled={busy} className="adm-btn sm" aria-label={`Open ${t.name}`}
                    onClick={() => { if (mayLeaveForm(`open ${t.name}`)) openDashboard(t); }}>Open</button>
                  <button disabled={busy || !!t.readFailed} className="adm-btn soft sm" aria-label={`Edit ${t.name}`}
                    onClick={() => { if (mayLeaveForm(t.slug === editSlug ? "start again from what is saved" : `edit ${t.name}`)) openEdit(t); }}>Edit</button>
                  {superAdmin && t.calendarKey && (
                    <button className="adm-btn soft sm" aria-label={`Copy the calendar link for ${t.name}`}
                      onClick={() => copy(feedUrl(t), "cal" + t.slug)}>{copied === "cal" + t.slug ? "Calendar link copied" : "Copy calendar link"}</button>
                  )}
                  {superAdmin && t.source === "stored" && (
                    <button disabled={busy} className="adm-btn danger sm" aria-label={`Remove ${t.name}`} onClick={() => remove(t)}>Remove</button>
                  )}
                </div>
                {t.readFailed && (
                  <div className="adm-msg warn" role="status" style={{ marginTop: 8 }}>
                    Couldn't load this team's settings, so it can't be edited just now.{" "}
                    <button className="adm-link" aria-label={`Load the settings of ${t.name} again`} onClick={() => { setErr(""); load(); }}>Try again</button>
                  </div>
                )}
              </div>
            );
          })}
          {teams.length === 0 && !form && (
            <div className="adm-empty adm-first">
              <b>No teams yet.</b> Setting one up takes a few minutes. It helps to have these to hand:
              <ul className="adm-list">
                <li>the team's name and age group</li>
                <li>the coaches' names and emails</li>
                <li>the link to the team's fixtures on Squadi, Dribl or Majestri, if the draw is out</li>
                <li>the player list exported from Majestri, if you have it</li>
              </ul>
              <div style={{ marginTop: 8 }}>Only the name is needed to start. Everything else can be added later.</div>
            </div>
          )}
        </>
      )}

      {!form ? (
        !only && canAdd && <button className="adm-btn" style={{ marginTop: 14 }} onClick={openCreate}><Plus size={16} aria-hidden="true" />{teams && teams.length === 0 ? "Set up the first team" : "Add a team"}</button>
      ) : (
        // Keyed by each opening, so a form opened afresh (another team's, or the
        // same team's started again) starts with fresh pickers, and nothing on
        // its way to the form as it was reaches it.
        <div className="adm-wizard" key={opens} ref={wizardRef}>
          {!only && <h3 className="adm-wizard-title">{editSlug ? `Edit ${editing?.name || editSlug}` : "New team"}</h3>}
          <fieldset className="adm-fieldset" disabled={saving} aria-busy={saving}>

          <nav className="adm-stepnav" hidden={pages.length < 2} aria-label={editSlug ? "Parts of the team's setup" : "Steps of the team's setup"}>
            <div className="adm-progress" aria-hidden="true">{editSlug ? "Go to" : `Step ${stepAt + 1} of ${pages.length}`}</div>
            <ol className="adm-steps">
              {pages.map((s, i) => (
                <li key={s.key}>
                  <button type="button" aria-label={`${i + 1}. ${s.title}`} aria-current={s.key === pageKey ? "step" : undefined} onClick={() => go(s.steps[0])}>
                    <span className="n" aria-hidden="true">{i + 1}</span><span className="t">{s.title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          {has("club") && (
            <Step {...stepProps("club")} lead="Start with the club. Its logo and kit colours are found for you, so there is nothing else to fill in here.">
              {clubAsk}
              {/* What choosing the club found, said back; changing any of it is folded away. */}
              <div className="adm-found" role="status">
                {kits.map((k) => <span key={k.strip} className="adm-found-kit"><span className="adm-dot" style={{ background: k.hex }} aria-hidden="true" />{k.side} kit: {k.colour}</span>)}
                <span className="adm-note" style={{ marginTop: 0 }}>{form.kitFrom === "register" ? "Found in Football Queensland's kit register." : club ? "No colours are on record for this club, so these are the usual ones." : "The usual colours, until a club is chosen."}</span>
              </div>
              <Disclosure label="Change the kit colours or logo">
                <Sub title="Kit colours">{kitColours}</Sub>
                {logoPick}
              </Disclosure>
            </Step>
          )}

          <Step {...stepProps("team")} lead={editSlug ? null : "Only the name is needed to start. Everything else can be added now or later."}>
            {!has("club") && clubAsk}
            <div className={"adm-fl" + (has("club") ? "" : " adm-gap")}>Age group</div>
            <div className="adm-chips" role="group" aria-label="Age group">
              {ageChips(editSlug ? ageForEdit(teams?.find((t) => t.slug === editSlug)?.ageGroup) : "").map((a) => (
                <button key={a} type="button" aria-pressed={form.ageGroup === a} className={"adm-chip" + (form.ageGroup === a ? " on" : "")}
                  onClick={() => answer({ ageGroup: a })}>
                  {a}
                </button>
              ))}
            </div>
            <div className="adm-note">{form.ageGroup ? `${capital(ageNote(form.ageGroup))} The coach can change how the team plays in Team settings.` : "No age group set."}</div>

            <label className="adm-fl adm-gap" htmlFor={`${uid}-division`}>Division</label>
            <input id={`${uid}-division`} className="adm-inp" placeholder="e.g. Kangaroos K1 Central, FQA2" value={form.division}
              onChange={(e) => answer({ division: e.target.value })} />
            <div className="adm-note">Shown on the team's home screen, and used to find the team's draw.</div>

            {/* A name typed here is the admin's own from then on; emptied, a new team's follows its club again. */}
            <label className="adm-fl adm-gap" htmlFor={`${uid}-name`}>Team name</label>
            <input id={`${uid}-name`} className="adm-inp" placeholder="e.g. Olympic FC U9 Wallabies Blue" value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value, nameOwn: !!editSlug || e.target.value !== "" }))} autoFocus={!!editSlug} />
            {!editSlug && !form.nameOwn && form.name && <div className="adm-note">Suggested from the club, age group and division. Type over it to give the team its own name.</div>}
            {!editSlug && form.name.trim() && !nameOk && <div className="adm-note warn-text">{NAME_MAKES_NO_ID}</div>}
            {superAdmin && !editSlug && nameOk && <div className="adm-note">Its permanent ID: <b className="adm-mono">{slugify(form.name)}</b>, or the same with a number on the end if a team with another name has it.</div>}

            {/* The season is not asked: a new team's is this year's, and an edited team's stays as it is. */}
            <div className="adm-note adm-gap">
              {!editSlug ? `Season: ${SEASON_YEAR} (1 January to 31 December).`
                : form.season ? `Season: ${seasonLabel(form.season)}` : "Season: follows the calendar year"}
            </div>
          </Step>

          <Step {...stepProps("coaches")}
            lead="Who runs the team. Everyone given an email here can sign in and coach it. Families see each person's name and title, and can call, WhatsApp or email them on the mobile and email given here. Mobile is optional.">
            {form.staff.map((s, i) => {
              const set = (patch) => setForm((f) => ({ ...f, staff: f.staff.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
              const who = s.role || `Staff member ${i + 1}`;
              return (
                <div key={i} className="adm-staff">
                  <div className="top">
                    {s.custom
                      ? <input className="adm-inp" style={{ flex: "1 1 0", minWidth: 0 }} aria-label={`Title for staff member ${i + 1}`} placeholder="Title (e.g. Goalkeeper coach)" value={s.role}
                          onChange={(e) => set({ role: e.target.value })} />
                      : <span className="w110">{s.role}</span>}
                    <input className="adm-inp" style={{ flex: "1.4 1 0", minWidth: 0 }} aria-label={`${who} name`} placeholder="Name" value={s.name}
                      onChange={(e) => set({ name: e.target.value })} />
                    {s.custom && (
                      <button type="button" className="adm-iconbtn" aria-label="Remove staff member"
                        onClick={() => setForm((f) => ({ ...f, staff: f.staff.filter((_, k) => k !== i) }))}><X size={16} aria-hidden="true" /></button>
                    )}
                  </div>
                  <div className="more">
                    <input type="email" className="adm-inp" aria-label={`${who} email`} placeholder="Email (their login)" inputMode="email" autoComplete="off" value={s.email}
                      onChange={(e) => set({ email: e.target.value })} />
                    <input className="adm-inp adm-mono" aria-label={`${who} mobile`} placeholder="Mobile" inputMode="tel" value={s.mobile}
                      onChange={(e) => set({ mobile: e.target.value })} />
                  </div>
                  {s.name.trim() && s.email.trim() && !EMAIL_RE.test(s.email.trim()) && <div className="adm-note warn-text">That email doesn't look right, so it won't be a login.</div>}
                  {!s.name.trim() && (s.email.trim() || s.mobile.trim()) && <div className="adm-note warn-text">Add their name too: a row with no name isn't kept.</div>}
                </div>
              );
            })}
            {form.staff.filter((s) => s.name.trim()).length > STAFF_MAX && (
              <div className="adm-note warn-text">{`A team can have at most ${STAFF_MAX} staff members. Take some off to save the team.`}</div>
            )}
            {form.staff.filter((s) => s.name.trim() || s.custom).length < STAFF_MAX ? (
              <button type="button" className="adm-btn soft sm" style={{ marginTop: 8 }}
                onClick={() => setForm((f) => ({ ...f, staff: [...f.staff, { role: "", name: "", mobile: "", email: "", custom: true }] }))}>
                <Plus size={14} aria-hidden="true" />Add someone else
              </button>
            ) : <div className="adm-note">{`Up to ${STAFF_MAX} people. More coaches can sign in with the logins below.`}</div>}
            <Disclosure label="Coach logins not on the staff list" initiallyOpen={!!form.coachEmails.trim()}>
              <input className="adm-inp" aria-label="Extra coach emails" placeholder="coach@example.com, another@example.com" value={form.coachEmails}
                onChange={(e) => setForm((f) => ({ ...f, coachEmails: e.target.value }))} />
              <div className="adm-note">Each email here can sign in and coach the team too, without being shown to families.</div>
            </Disclosure>
          </Step>

          <Step {...stepProps("fixtures")}
            lead={<>Paste the link to this team's fixtures page on Squadi, Dribl or Majestri, and what it finds shows underneath. Draw not out yet? Skip this{editSlug ? "" : " and add it later with Edit"}.</>}>
            <Disclosure label="Find your team on Squadi" initiallyOpen={!form.squadi.some(rowFilled)}>
              <div className="adm-note" style={{ marginTop: 0 }}>Open Squadi with the competition already chosen, pick your age group and team, then copy the page's address and paste it under Main league.</div>
              {squadiFinders(form.division).map((f) => (
                <a key={f.id} className="adm-link adm-find" href={f.link} target="_blank" rel="noopener noreferrer">
                  {f.name}, {f.year}<ExternalLink size={13} aria-hidden="true" />
                </a>
              ))}
              <a className="adm-link adm-find" href={SQUADI_FIXTURES_PAGE} target="_blank" rel="noopener noreferrer">
                Kangaroos or another competition<ExternalLink size={13} aria-hidden="true" />
              </a>
              <div className="adm-note">For another competition, choose the year, the organisation and the competition on Squadi first. Kangaroos is under Metro Region, and its 2027 competition is not on Squadi yet.</div>
            </Disclosure>
            <div className="adm-fl">Main league</div>
            {form.squadi.map((row, i) => {
              const two = form.squadi.length === 2;
              const who = i === 0 ? "Squadi" : "Second Squadi";
              // Typing in a row puts away what its link was last read as. A
              // club admin doesn't see the IDs, so for them the IDs go with a
              // Squadi link: one changed or emptied takes its draw's IDs away,
              // and one put in is read for its own. A draw the site's owner
              // entered by hand stays when a link to another site is added.
              const patchRow = (patch) => setForm((f) => ({ ...f, squadi: f.squadi.map((r, k) => (k !== i ? r
                : { ...r, ...patch, ...(!superAdmin && "link" in patch && patch.link !== r.link && (onSquadi(r.link) || onSquadi(patch.link)) ? NO_IDS : {}), note: null })) }));
              const filled = rowFilled(row);
              return (
                <div key={row.key} className="adm-line">
                  {two && (
                    <input className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`${who} team label`} placeholder={i === 0 ? "Label (e.g. McKay)" : "Label (e.g. McKain)"}
                      maxLength={SIDE_LABEL_MAX} required aria-required value={row.label} onChange={(e) => patchRow({ label: e.target.value })} />
                  )}
                  <LinkField who={who} value={row.link} note={row.note} onChange={(link) => patchRow({ link })} onRead={(text) => readLink("squadi", row.key, text)} />
                  {!row.link.trim() && !row.note && hasSquadiIds(row) && <div className="adm-note" style={{ flex: "1 1 100%" }}>{HAND_CONNECTED}</div>}
                  {!row.note && row.link.trim() && !leagueReady(row) && feedProvider(row.link.trim()) && (
                    <div className="adm-note warn-text" style={{ flex: "1 1 100%" }}>{LINK_UNREAD}</div>
                  )}
                  {two ? (
                    <button type="button" className="adm-link" onClick={() => setForm((f) => ({ ...f, squadi: f.squadi.filter((_, k) => k !== i) }))}>{i === 0 ? "Remove the first team" : "Remove the second team"}</button>
                  ) : filled && (
                    <button type="button" className="adm-link" onClick={() => setForm((f) => ({ ...f, squadi: [squadiRow()] }))}>Remove the main league's draw</button>
                  )}
                </div>
              );
            })}
            <div className="adm-note">{LEAGUE_SCORES}</div>
            {/* The rules these games are played to, confirmed here with the draw they belong to. */}
            <div className="adm-fl adm-gap">How these games are played</div>
            {leagueFormatOpen && form.leagueFormat ? (
              <FormatPicker id="league" who="the main league" value={form.leagueFormat} onChange={(leagueFormat) => setForm((f) => ({ ...f, leagueFormat }))}
                onConfirm={() => setLeagueFormatOpen(false)} onClear={() => { setForm((f) => ({ ...f, leagueFormat: null })); setLeagueFormatOpen(false); }} />
            ) : (
              <div className="adm-swrow">
                <span>{capital(formatWords(form.leagueFormat || seasonFormat(form)))}</span>
                <button type="button" className="adm-btn soft sm" aria-label="Change how the main league is played"
                  onClick={() => { setForm((f) => ({ ...f, leagueFormat: f.leagueFormat || seasonFormat(f) })); setLeagueFormatOpen(true); }}>Change</button>
              </div>
            )}
            <div className="adm-note">{form.leagueFormat ? "Confirmed here for this draw." : `From the ${form.matchFormat ? "team's settings" : "age group"}. Check it against the competition's rules.`} The coach can change it later in Team settings.</div>
            <Disclosure label="More options" name="More options for the main league" initiallyOpen={!!form.seasonName.trim() || form.squadi.length === 2}>
              <label className="adm-fl" htmlFor={`${uid}-season-name`}>Its name on games</label>
              <input id={`${uid}-season-name`} className="adm-inp" placeholder="e.g. FQ Season" maxLength={SEASON_NAME_MAX}
                value={form.seasonName} onChange={(e) => setForm((f) => ({ ...f, seasonName: e.target.value }))} />
              <div className="adm-note">What the club calls it. Left blank, its games are labelled Season.</div>
              {form.squadi.length === 1
                ? <>
                    <button type="button" className="adm-link" style={{ marginTop: 10 }} onClick={() => setForm((f) => ({ ...f, squadi: [...f.squadi, squadiRow()] }))}>Add a second team</button>
                    <div className="adm-note">For one squad that plays as two teams each round, like McKay and McKain.</div>
                  </>
                : <div className="adm-note" style={{ marginTop: 10 }}>Two links make one squad that plays as two teams each round, like McKay and McKain.</div>}
              {form.squadi.length === 2 && <div className="adm-note">No draw yet? Give each team its label and leave the links empty: games added by hand can then be given a team, and the coaches pick who plays in each.</div>}
            </Disclosure>
            {superAdmin && (
              <Disclosure label="Enter by hand" name="Enter by hand: the main league's draw"
                initiallyOpen={form.squadi.some((r) => hasSquadiIds(r) && !r.link.trim())}>
                {form.squadi.map((row, i) => {
                  const who = i === 0 ? "Squadi" : "Second Squadi";
                  const set = (key) => (e) => setForm((f) => ({ ...f, squadi: f.squadi.map((r, k) => (k === i ? { ...r, [key]: e.target.value, note: null } : r)) }));
                  return (
                    <div key={row.key} className="adm-line" style={i === 0 ? { marginTop: 0 } : undefined}>
                      <input className="adm-inp" style={{ flex: "1 1 120px" }} aria-label={`${who} competition ID`} placeholder="competitionId" value={row.competitionId} onChange={set("competitionId")} />
                      <input className="adm-inp" style={{ flex: "1 1 120px" }} aria-label={`${who} division ID`} placeholder="divisionId" value={row.divisionId} onChange={set("divisionId")} />
                      <input className="adm-inp" style={{ flex: "1 1 120px" }} aria-label={`${who} team ID`} placeholder="teamId" value={row.teamId} onChange={set("teamId")} />
                    </div>
                  );
                })}
                <div className="adm-note">
                  Everything a link fills in can also be typed by hand. Squadi IDs come from the FQ widget via DevTools (see the
                  README). A Dribl fixtures request is the address of the request that starts with
                  https://mc-api.dribl.com/api/fixtures, in DevTools under Network on the competition's Dribl fixtures page; add your
                  team's name as Dribl shows it when the draw has more than one of your club's teams.
                </div>
              </Disclosure>
            )}

            <div className="adm-fl adm-gap">Other competitions</div>
            <div className="adm-note">
              Anything played alongside the main league, like a winter tournament. Its games are labelled with its name and kept out of the season record.
            </div>
            {form.competitions.map((c, i) => {
              const set = (patch) => setForm((f) => ({ ...f, competitions: f.competitions.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
              // Typing a source in by hand puts away what the link was last read as.
              const setId = (key, value) => set({ squadi: { ...c.squadi, [key]: value }, note: null });
              const teamList = `${uid}-teams-${c.key}`;
              // The page link and the request are easy to mix up: a whole
              // fixtures page link put in the request box is moved to the
              // link box and read there, which fills the request in.
              const isPageLink = (text) => parseFeedLink(text).provider === "dribl";
              const moveToLink = (text) => { set({ link: text, note: null }); readLink("competitions", c.key, text); };
              // A Majestri team chosen from the page's names is checked against
              // the page straight away, which also finds Majestri's number for it.
              const pickMajestriTeam = (name) => {
                set({ majestri: { ...c.majestri, team: name, teamId: "" }, note: null });
                if (name) readLink("competitions", c.key, c.link, { team: name });
              };
              // Until the page has been read there are no names to choose from, and the team saved is typed.
              const site = scoresSite(c);
              const majestriTeams = !c.teams.length ? [] : c.majestri.team && !c.teams.includes(c.majestri.team) ? [c.majestri.team, ...c.teams] : c.teams;
              const who = c.name.trim() || `Competition ${i + 1}`;
              return (
                <div key={c.key} className="adm-comp">
                  <div className="top">
                    <div className="adm-fl" style={{ flex: 1, margin: 0 }}>Competition</div>
                    <button type="button" className="adm-iconbtn" aria-label={`Remove ${who}`}
                      onClick={() => setForm((f) => ({ ...f, competitions: f.competitions.filter((_, k) => k !== i) }))}><X size={16} aria-hidden="true" /></button>
                  </div>
                  <div className="adm-line">
                    <LinkField who={who} value={c.link} note={c.note} onRead={(text) => readLink("competitions", c.key, text)}
                      // As for the main league: a club admin can't see a draw's request or IDs, so
                      // they go with the link they came from (Majestri's always do: onMajestri).
                      onChange={(link) => set({ link, note: null, ...(!superAdmin && link !== c.link && (feedProvider(c.link.trim()) || feedProvider(link.trim()))
                        ? { squadi: squadiForEdit(), dribl: { url: "", team: c.dribl.team } } : {}) })} />
                  </div>
                  {!c.link.trim() && !c.note && (hasSquadiIds(c.squadi) || c.dribl.url.trim()) && <div className="adm-note">{HAND_CONNECTED}</div>}
                  {!c.note && c.link.trim() && !compReady(c) && !onMajestri(c) && feedProvider(c.link.trim()) && <div className="adm-note warn-text">{LINK_UNREAD}</div>}
                  <div className="adm-line">
                    <input className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`Competition ${i + 1} name`} placeholder="Its name, as the club knows it (e.g. Winterfest)" value={c.name}
                      onChange={(e) => set({ name: e.target.value })} />
                  </div>
                  {c.dribl.url.trim() && (
                    <div className="adm-line">
                      {/* The teams the draw listed when its link was read are offered as they are spelt there. */}
                      <input className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`${who} team name on Dribl`} placeholder="Your team's name as Dribl shows it"
                        list={c.teams.length ? teamList : undefined} autoComplete="off"
                        value={c.dribl.team} onChange={(e) => set({ dribl: { ...c.dribl, team: e.target.value }, note: null })} />
                      {c.teams.length > 0 && <datalist id={teamList}>{c.teams.map((name) => <option key={name} value={name} />)}</datalist>}
                    </div>
                  )}
                  {onMajestri(c) && (
                    <div className="adm-line">
                      {/* Majestri lists every team in the competition, so ours is chosen from them once the link is read. */}
                      {majestriTeams.length ? (
                        <select className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`${who} team on Majestri`} value={c.majestri.team} onChange={(e) => pickMajestriTeam(e.target.value)}>
                          <option value="">Choose your team</option>
                          {majestriTeams.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                      ) : (
                        <input className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`${who} team on Majestri`} placeholder="Your team's name as Majestri shows it" autoComplete="off"
                          value={c.majestri.team} onChange={(e) => set({ majestri: { ...c.majestri, team: e.target.value, teamId: "" }, note: null })} />
                      )}
                    </div>
                  )}
                  <Disclosure label="More options" name={`More options for ${who}`} initiallyOpen={!!(c.ground || c.format)} forceOpen={attend?.key === c.key ? attend.n : 0}>
                    {site && (
                      <div>
                        <div className="adm-swrow">
                          <span>Scores from {site}</span>
                          <AdminSwitch on={c.scores} label={`Scores for ${who} from ${site}`} onClick={() => set({ scores: !c.scores })} />
                        </div>
                        <div className="adm-note">{c.scores ? scoresFrom(site) : SCORES_BY_HAND}</div>
                      </div>
                    )}
                    <div className="adm-line">
                      <input className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`${who} ground`} maxLength={GROUND_MAX} autoComplete="off"
                        placeholder="Ground, when its draw names only the field" value={c.ground} onChange={(e) => set({ ground: e.target.value })} />
                    </div>
                    {c.ground.trim() && (
                      <div className="adm-note">A game its draw places only on a field, like Field 1, is shown at {c.ground.trim()} – Field 1, and Directions opens {c.ground.trim()}. Games update at the next sync.</div>
                    )}
                    <div className="adm-fl" style={{ marginTop: 12 }}>Match format</div>
                    {!c.format ? (
                      <div className="adm-swrow">
                        <span>Not set: its games are planned in the team's own format.</span>
                        <button type="button" className="adm-btn soft sm" aria-label={`Set the format of ${who}`} onClick={() => set({ format: seasonFormat(form), formatOk: false })}>Set its format</button>
                      </div>
                    ) : c.formatOk ? (
                      <div className="adm-swrow">
                        <span>{capital(formatWords(c.format))}</span>
                        <button type="button" className="adm-btn soft sm" aria-label={`Change how ${who} is played`} onClick={() => set({ formatOk: false })}>Change</button>
                        <button type="button" className="adm-btn soft sm" aria-label={`Plan ${who} in the team's own format`} onClick={() => set({ format: null, formatOk: false })}>Use the team's</button>
                      </div>
                    ) : (
                      <FormatPicker id={c.key} who={who} value={c.format} onChange={(format) => set({ format })} onConfirm={() => set({ formatOk: true })}
                        onClear={() => set({ format: null, formatOk: false })} />
                    )}
                  </Disclosure>
                  {superAdmin && (
                    <Disclosure label="Enter by hand" name={`Enter by hand: the draw of ${who}`}
                      initiallyOpen={(!c.link.trim() && (hasSquadiIds(c.squadi) || !!c.dribl.url.trim())) || (!compReady(c) && feedProvider(c.link.trim()) === "dribl")}>
                      <div className="adm-line" style={{ marginTop: 0 }}>
                        <input className="adm-inp" style={{ flex: "1 1 120px" }} aria-label={`${who} competition ID`} placeholder="competitionId" value={c.squadi.competitionId}
                          onChange={(e) => setId("competitionId", e.target.value)} />
                        <input className="adm-inp" style={{ flex: "1 1 120px" }} aria-label={`${who} division ID`} placeholder="divisionId" value={c.squadi.divisionId}
                          onChange={(e) => setId("divisionId", e.target.value)} />
                        <input className="adm-inp" style={{ flex: "1 1 120px" }} aria-label={`${who} team ID`} placeholder="teamId" value={c.squadi.teamId}
                          onChange={(e) => setId("teamId", e.target.value)} />
                      </div>
                      <div className="adm-line">
                        <input className="adm-inp" style={{ flex: "1 1 100%" }} aria-label={`${who} Dribl fixtures request`} inputMode="url" autoComplete="off" spellCheck={false}
                          placeholder="Or, for a draw on Dribl, its fixtures request (https://mc-api.dribl.com/api/fixtures?…)" value={c.dribl.url}
                          onPaste={(e) => { const pasted = (e.clipboardData?.getData("text") || "").trim(); if (isPageLink(pasted)) { e.preventDefault(); moveToLink(pasted); } }}
                          onChange={(e) => {
                            const next = e.target.value;
                            if (arrived(c.dribl.url, next) >= WHOLE_LINK && isPageLink(next.trim())) { moveToLink(next.trim()); return; }
                            set({ dribl: { ...c.dribl, url: next }, note: null, teams: [] });
                          }} />
                      </div>
                    </Disclosure>
                  )}
                </div>
              );
            })}
            {form.competitions.length < MAX_COMPETITIONS && (
              <button type="button" className="adm-btn soft sm" style={{ marginTop: 10 }}
                onClick={() => setForm((f) => ({ ...f, competitions: [...f.competitions, competitionRow()] }))}>
                <Plus size={14} aria-hidden="true" />Add a competition
              </button>
            )}
            <div className="adm-note" style={{ marginTop: 10 }}>
              A link is kept with its draw and shown on the team's league page, so families can open it. A link to any other site can go here too: it is kept and nothing is read from it.
            </div>
          </Step>

          {has("players") && (
            <Step {...stepProps("players")}
              lead={<>Upload the player list exported from Majestri, or paste it (from the file or straight out of Excel). Parents' emails come
                with it, so families can sign in and reply. A simple list works too: <i>Name, number, position, parent, mobile, dd/mm/yyyy</i>.
                No list yet? Skip this: the coach can import it on the Squad tab later.</>}>
              <label className="adm-btn soft sm">
                Upload CSV
                <input type="file" accept={PLAYER_FILE_ACCEPT} className="adm-file" onChange={onCsvFile} />
              </label>
              <textarea
                className="adm-inp" style={{ marginTop: 8 }} aria-label="Player import"
                placeholder={"Or paste the export here\nSpencer, 6, MID, Damien, 0400 000 000, 12/03/2018"}
                value={form.importText}
                onChange={(e) => setForm((f) => ({ ...f, importText: e.target.value }))}
              />
              {form.importText.trim() && (
                <div className="adm-note" role="status">
                  {imported.isMajestri && <b style={{ color: "var(--green-strong)" }}>Majestri export detected. </b>}
                  {imported.players.length > 0 ? (
                    <>
                      <b style={{ color: "var(--green-strong)" }}>{imported.players.length} player{imported.players.length > 1 ? "s" : ""} ready:</b>{" "}
                      {imported.players.slice(0, 8).map((p) => p.name).join(", ")}{imported.players.length > 8 ? "…" : ""}
                      {" · "}{imported.players.filter((p) => (p.parentEmails || []).length).length} with parent emails
                    </>
                  ) : imported.staff.length === 0 ? (
                    <b style={{ color: "var(--red-strong)" }}>Nothing readable yet. Check the format.</b>
                  ) : null}
                </div>
              )}
              {imported.staff.length > 0 && (
                <div className="adm-note" role="group" aria-label="Staff in this file">
                  <b>{imported.staff.length} {imported.staff.length === 1 ? "staff member" : "staff"} in this file:</b>{" "}
                  {imported.staff.map((s) => `${s.name} (${s.role})`).join(", ")}.{" "}
                  {staffToUse > 0
                    ? <>They aren't in the Coaches step yet.</>
                    : <>Already in the Coaches step.</>}
                  {staffToUse > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <button type="button" className="adm-btn soft sm" onClick={useFileStaff}>Add them to the coaches</button>
                    </div>
                  )}
                </div>
              )}
            </Step>
          )}

          {has("training") && (
            <Step {...stepProps("training")}
              lead="Weekly sessions go on the team calendar, and into every family's subscribed calendar. The coach can add or change training later too.">
              {form.training.map((row, i) => {
                const setRow = (patch) => setForm((f) => ({ ...f, training: f.training.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
                return (
                  <div key={i} className="adm-train">
                    <select className="adm-inp" aria-label={`Training day ${i + 1}`} value={row.weekday} onChange={(e) => setRow({ weekday: e.target.value })}>
                      {WEEKDAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    <input className="adm-inp" aria-label={`Training ${i + 1} location`} placeholder="Location" value={row.location}
                      onChange={(e) => setRow({ location: e.target.value })} />
                    <button type="button" className="adm-iconbtn" aria-label={`Remove training day ${i + 1}`}
                      onClick={() => setForm((f) => ({ ...f, training: f.training.filter((_, k) => k !== i) }))}><X size={16} aria-hidden="true" /></button>
                    <div className="times">
                      <input type="time" className="adm-inp adm-mono" aria-label={`Training ${i + 1} starts`} value={row.time} onChange={(e) => setRow({ time: e.target.value })} />
                      <span className="adm-note">to</span>
                      <input type="time" className="adm-inp adm-mono" aria-label={`Training ${i + 1} finishes`} value={row.endTime} onChange={(e) => setRow({ endTime: e.target.value })} />
                    </div>
                  </div>
                );
              })}
              {form.training.some((t) => !TIME_RE.test(t.time)) && <div className="adm-note warn-text">A training day with no start time isn't kept.</div>}
              {form.training.length < TRAINING_MAX ? (
                <button type="button" className="adm-btn soft sm" style={{ marginTop: 8 }}
                  onClick={() => setForm((f) => ({ ...f, training: [...f.training, { weekday: "2", time: "17:00", endTime: "18:00", location: "" }] }))}>
                  <Plus size={14} aria-hidden="true" />Add training day
                </button>
              ) : <div className="adm-note">{`Up to ${TRAINING_MAX} training days.`}</div>}
            </Step>
          )}

          <Step {...stepProps("extras")} lead="Each of these starts with a sensible default. Change anything now, or leave it for later.">
            <Sub title="Playing kit">
              {!has("club") && kitColours}
              <div className="adm-fl adm-gap">The team usually wears</div>
              <div className="adm-chips" role="group" aria-label="Playing kit">
                {kits.map((k) => (
                  <button key={k.strip} type="button" aria-pressed={form.strip === k.strip} className={"adm-chip" + (form.strip === k.strip ? " on" : "")}
                    onClick={() => setForm((f) => ({ ...f, strip: k.strip }))}>
                    {k.side} kit ({k.colour})
                  </button>
                ))}
              </div>
              <div className="adm-note">The kit this team wears. The coach can change it, and the colours, in Team settings, or switch any one game for a colour clash.</div>
            </Sub>
            <Sub title="Duties and features">
              {TEAM_FEATURES.map((k) => {
                const on = !!form.features[k];
                return (
                  <div key={k}>
                    <div className="adm-swrow">
                      <span>{FEATURE_LABELS[k]}</span>
                      <AdminSwitch on={on} label={FEATURE_LABELS[k]} onClick={() => setForm((f) => ({ ...f, features: { ...f.features, [k]: !on } }))} />
                    </div>
                    {k === "gkDuty" && on && (() => {
                      const unit = periodUnit((form.matchFormat || defaultFormatForAgeGroup(form.ageGroup)).periods);
                      const modes = form.dutyModes || BLANK.dutyModes;
                      const set = (patch) => setForm((f) => ({ ...f, dutyModes: { ...(f.dutyModes || BLANK.dutyModes), ...patch } }));
                      return (
                        <div style={{ margin: "2px 0 10px" }}>
                          <div className="adm-seg" role="group" aria-label="Who picks the goalkeeper">
                            {[["auto", "Auto-assigned"], ["volunteer", "Volunteers"]].map(([m, label]) => (
                              <button type="button" key={m} className={modes.gk === m ? "on" : ""} aria-pressed={modes.gk === m} onClick={() => set({ gk: m })}>{label}</button>
                            ))}
                          </div>
                          <div className="adm-seg" role="group" aria-label="How long a keeper plays" style={{ marginTop: 8 }}>
                            {[["game", "Same keeper all game"], ["period", `New keeper each ${unit}`]].map(([m, label]) => (
                              <button type="button" key={m} className={modes.keeper === m ? "on" : ""} aria-pressed={modes.keeper === m} onClick={() => set({ keeper: m })}>{label}</button>
                            ))}
                          </div>
                          <div className="adm-note">
                            {modes.gk === "auto" ? "The coach fills the turns in goal down the squad in shirt-number order." : "Families put their player forward when they reply In for a game."}
                            {modes.keeper === "period" ? ` Each ${unit} has its own keeper, and nobody gets two turns in one game.` : " One keeper plays the whole game."}
                            {" "}The coach can change both on the Duties screen.
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
              <div className="adm-note">What this team uses: anything off is hidden for everyone on the team. Only club admins can change these later.</div>
            </Sub>
            <Sub title="What parents see">
              {parentsSeeGroups(form.features).flatMap((g) => g.keys).map((k) => {
                const on = !!form.parentsSee[k];
                return (
                  <div key={k} className="adm-swrow">
                    <span>{PARENTS_SEE_LABELS[k]}</span>
                    <AdminSwitch on={on} label={PARENTS_SEE_LABELS[k]} onClick={() => setForm((f) => ({ ...f, parentsSee: { ...f.parentsSee, [k]: !on } }))} />
                  </div>
                );
              })}
              <div className="adm-note">What families see of match day{form.features.unityTrophy ? " and the Unity Cup" : ""}. The coach can change these any time in Team settings.</div>
            </Sub>
            {!has("club") && logoPick}
            <Sub title="On the team's home screen">
              <div className="adm-line" style={{ marginTop: 0 }}>
                <input className="adm-inp" style={{ flex: "1 1 180px" }} aria-label="WhatsApp group link" placeholder="WhatsApp group link" value={form.whatsapp}
                  onChange={(e) => setForm((f) => ({ ...f, whatsapp: e.target.value }))} />
              </div>
              <div className="adm-note">The WhatsApp link shows as a button. The coach can change it in Team settings.</div>
            </Sub>
            {superAdmin && (
              <Sub title="Site admin">
                <div className="adm-note" style={{ marginBottom: 4 }}>Only the super admin sees this part.</div>
                <div className="adm-swrow">
                  <span>{FEATURE_LABELS.suggest}</span>
                  <AdminSwitch on={!!form.features.suggest} label={FEATURE_LABELS.suggest}
                    onClick={() => setForm((f) => ({ ...f, features: { ...f.features, suggest: !f.features.suggest } }))} />
                </div>
                {form.features.suggest && (
                  <div role="group" aria-label="Coaches who can use Suggest" style={{ marginTop: 6, paddingLeft: 12, borderLeft: "2px solid var(--line, #e5e5e5)" }}>
                    <div className="adm-note">Suggest asks the AI to fill the lineup, so it costs money each time. Tick the coaches who can use it.</div>
                    {coachesWithEmail.length === 0 && <div className="adm-note">Add a coach with an email (Coaches step) to choose who gets it.</div>}
                    {coachesWithEmail.map((c) => {
                      const ticked = form.suggestCoaches.includes(c.email);
                      const toggle = () => setForm((f) => ({ ...f, suggestCoaches: f.suggestCoaches.includes(c.email) ? f.suggestCoaches.filter((e) => e !== c.email) : [...f.suggestCoaches, c.email] }));
                      return (
                        <div key={c.email} className="adm-swrow">
                          <span>{c.name ? c.name + " · " : ""}{c.email}</span>
                          <AdminSwitch on={ticked} label={"Suggest for " + (c.name || c.email)} onClick={toggle} />
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="adm-note">The calendar key is made automatically.</div>
                {editSlug && (<>
                  <button type="button" disabled={busy} className="adm-btn soft sm" style={{ marginTop: 8 }} onClick={() => rotateKey(editSlug)}>
                    <RefreshCw size={13} aria-hidden="true" />Rotate calendar key
                  </button>
                  <div className="adm-note">Use this if the subscribe link has leaked. Everyone re-subscribes with the new link.</div>
                </>)}
              </Sub>
            )}
          </Step>

          {has("check") && (
            <Step {...stepProps("check")} lead="What this team will be set up with. Change anything first, or create it now and add the rest later.">
              <dl className="adm-check">
                {[
                  ["team", "Team", <>
                    {form.name.trim() || <span className="warn-text">No name yet</span>} · {form.ageGroup}{form.division.trim() ? ` · ${form.division.trim()}` : ""}
                    {club && <span className="sub">{`Club: ${clubName(club)}${crest && !ownLogo ? ", with its logo" : ""}`}</span>}
                    <span className="sub">{`Season ${seasonLabel(form.season)}`}</span>
                  </>],
                  ["coaches", "Coaches", coachesWithEmail.length
                    ? <>{andList(coachesWithEmail.map((c) => c.name || c.email))}<span className="sub">{coachesWithEmail.length === 1 ? "Can sign in with their email." : "Can sign in with their emails."}</span></>
                    : <span className="warn-text"><AlertTriangle size={13} aria-hidden="true" /> No coach with an email yet, so nobody can sign in to run the team.</span>],
                  ["fixtures", "Fixtures", <>
                    {!leagueRows.length ? "Main league not added yet"
                      : leagueRows.every(leagueReady) ? "Main league linked"
                      : <span className="warn-text">{leagueRows.length === 2
                        ? (leagueRows.filter((r) => !leagueReady(r)).every((r) => onSquadi(r.link))
                          ? "Main league: a team's link isn't read yet, so no games can be read from it"
                          : "Main league: a team's draw isn't connected, so no games can be read from it")
                        : leagueRows[0].link.trim() ? "Main league link kept, but no games can be read from it yet"
                        : "Main league's draw IDs aren't all there, so no games can be read from it yet"}</span>}
                    {namedComps.length > 0 && <span className="sub">Also {andList(namedComps.map(({ c, i }) => c.name.trim() || `competition ${i + 1}`))}</span>}
                    {compsWaiting.length > 0 && <span className="sub"><span className="warn-text">
                      {`No games come in from ${andList(compsWaiting.map(({ c, i }) => c.name.trim() || `competition ${i + 1}`))} until ${compsWaiting.length === 1 ? "its draw is" : "their draws are"} connected.`}
                    </span></span>}
                  </>],
                  ["players", "Players", imported.players.length
                    ? <>{plural(imported.players.length, "player")}<span className="sub">{imported.players.filter((p) => (p.parentEmails || []).length).length} with a parent's email</span></>
                    : <>None yet<span className="sub">The coach can import them on the Squad tab.</span></>],
                  ["training", "Training", trainingKept.length
                    ? trainingKept.map((t, i) => <span key={i} className="line">{trainingWords(t)}</span>)
                    : <>None yet<span className="sub">The coach can add it on the Calendar tab.</span></>],
                  ["extras", "Extras", <>
                    {kitWords(form.strip)}
                    {Object.keys(sanitizeKit(form.kit)).length > 0 && <span className="sub">{`Home kit ${kits[0].colour}, away kit ${kits[1].colour}`}</span>}
                    <span className="sub">{TEAM_FEATURES.filter((k) => form.features[k]).map((k) => FEATURE_LABELS[k]).join(", ") || "No duties or features"}</span>
                  </>]
                ].map(([key, label, value]) => (
                  <div key={key} className="adm-check-row">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                    <dd className="adm-check-act"><button type="button" className="adm-link" aria-label={`Change ${label.toLowerCase()}`} onClick={() => go(key)}>Change</button></dd>
                  </div>
                ))}
              </dl>
            </Step>
          )}

          {formErr && <div className="adm-msg err" role="alert" style={{ marginTop: 20 }}>{formErr}</div>}
          {formErr && errStep && pageOf(errStep).key !== pageKey && has(errStep) && (
            <button type="button" className="adm-link" style={{ marginTop: 6 }} onClick={() => go(errStep)}>Go to {STEPS.find((s) => s.key === errStep).title}</button>
          )}
          {saving && slowSave && <div className="adm-note" role="status" style={{ marginTop: 20 }}>{STILL_SAVING}</div>}
          {!editSlug && pageKey === "team" && !form.name.trim() && <div className="adm-note" style={{ marginTop: 16 }}>Give the team a name to go on.</div>}
          <div className="adm-actions">
            {editSlug ? (<>
              <button disabled={busy} className="adm-btn" onClick={submit}>{saving ? "Saving…" : "Save changes"}</button>
              <button type="button" disabled={saving} className="adm-btn soft" onClick={() => { if (mayLeaveForm(only ? "start again from what is saved" : "close the form")) closeForm(); }}>{only ? "Undo changes" : "Cancel"}</button>
            </>) : (<>
              {stepAt > 0
                ? <button type="button" className="adm-btn soft" onClick={() => go(pages[stepAt - 1].steps[0])}><ChevronLeft size={16} aria-hidden="true" />Back</button>
                : <button type="button" disabled={saving} className="adm-btn soft" onClick={() => { if (mayLeaveForm("close the form")) closeForm(); }}>Cancel</button>}
              {pageKey !== "check"
                ? <button type="button" className="adm-btn" disabled={pageKey === "team" && (!form.name.trim() || !nameOk)} onClick={() => go(pages[stepAt + 1].steps[0])}>Next<ChevronRight size={16} aria-hidden="true" /></button>
                : <button disabled={busy} className="adm-btn" onClick={submit}>{saving ? "Saving…" : "Create team"}</button>}
            </>)}
          </div>
          {!editSlug && stepAt > 0 && (
            <div className="adm-foot" style={{ marginTop: 10 }}>
              <button type="button" disabled={saving} className="adm-link" onClick={() => { if (mayLeaveForm("close the form")) closeForm(); }}>Cancel</button>
            </div>
          )}
          </fieldset>
        </div>
      )}
      {only && footer}
    </section>
  );
}
