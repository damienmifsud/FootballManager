// Pure data/display helpers extracted from components/Dashboard.jsx so they can
// be unit tested without rendering the (large) client component. These are all
// side-effect-free: given the team `data` object (or simple values) they return
// derived values. The Dashboard imports them back; the ICS-export code and the
// React components there reference these same functions.

// Local yyyy-mm-dd (avoids UTC off-by-one from toISOString).
import { teamSeason } from "@/lib/teamSetup";
import { roundNameText, roundTag } from "@/lib/rounds";

export const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
// The season is no longer a constant: teamSeason(data.team) (lib/teamSetup)
// gives each team its own window, defaulting to the current calendar year.
const thisYear = () => new Date().getFullYear();
export const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d; };

// League table-ish stats: record, goals, points, last-5 form, scorer board, per-round series.
// Carnival games (fixtures linked to a carnival session) are friendlies for
// the day and never count: not in the record, form, goals, rounds or scorers.
// Nor do games in another competition (countsForSeason below), nor games
// dated outside the team's season (inSeason below): a game from another
// year, entered for the record, isn't this season's.
export function computeStats(data) {
  const played = data.fixtures.filter(f => f.status === "played" && f.us != null && f.them != null && countsForSeason(data, f) && inSeason(data, f));
  let w = 0, dr = 0, l = 0, gf = 0, ga = 0;
  played.forEach(f => {
    gf += f.us; ga += f.them;
    if (f.us > f.them) w++; else if (f.us === f.them) dr++; else l++;
  });
  const pts = w * 3 + dr;
  const sorted = [...played].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const form = sorted.slice(-5).map(f => f.us > f.them ? "W" : f.us === f.them ? "D" : "L");

  const goalMap = {}, assistMap = {};
  played.forEach(f => {
    (f.goals || []).forEach(x => { goalMap[x.pid] = (goalMap[x.pid] || 0) + x.n; });
    (f.assists || []).forEach(x => { assistMap[x.pid] = (assistMap[x.pid] || 0) + x.n; });
  });
  const scorers = data.players
    .map(p => ({ ...p, goals: goalMap[p.id] || 0, assists: assistMap[p.id] || 0 }))
    .filter(p => p.goals > 0 || p.assists > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists);

  const perRound = sorted.map(f => ({ round: "R" + f.round, GF: f.us, GA: f.them }));
  return { played: played.length, w, dr, l, gf, ga, pts, form, scorers, perRound };
}

// Upcoming games, soonest first (ignores past/played and carnival games — the
// Home Carnival card covers those; TBC dates sort last).
function upcomingGames(data) {
  const today = isoLocal(new Date());
  return data.fixtures
    .filter(f => f.status === "upcoming" && (!f.dateISO || f.dateISO >= today) && !isCarnivalGame(data, f))
    .sort((a, b) => ((a.dateISO || "9999") + (a.time || "")).localeCompare((b.dateISO || "9999") + (b.time || "")));
}
// The soonest upcoming league fixture.
export function nextFixture(data) {
  return upcomingGames(data)[0] || null;
}
// The next game for one family: the soonest that any of these players is in
// the squad for (a competition's squad can leave a child out: see
// competitionSquad below), so their Home card is about a game they are part
// of. With no players (a coach, a club admin, someone not signed in as a
// parent), or no game left that is for any of them, it is the soonest game of
// all.
export function nextFixtureFor(data, playerIds) {
  const up = upcomingGames(data);
  const ids = Array.isArray(playerIds) ? playerIds : [];
  return (ids.length ? up.find((f) => ids.some((id) => inSquad(data, f, id))) : null) || up[0] || null;
}

// A game whose date has passed but has no recorded score yet.
export const isPastGame = (f) => !!(f?.dateISO && f.dateISO < isoLocal(new Date()));

export function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
}

export function countdown(iso, time) {
  if (!iso) return null;
  const t = new Date(iso + "T" + (time || "09:00") + ":00").getTime();
  const diff = t - Date.now();
  if (diff <= 0) return "Kicking off";
  const days = Math.floor(diff / 86400000);
  const hrs = Math.floor((diff % 86400000) / 3600000);
  if (days >= 1) return `${days}d ${hrs}h`;
  const mins = Math.floor((diff % 3600000) / 60000);
  return `${hrs}h ${mins}m`;
}

// Pull a YouTube video id out of any common URL shape (watch, youtu.be, embed, shorts).
export function ytId(url) {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  if (m) return m[1];
  const bare = url.trim().match(/^[\w-]{11}$/);
  return bare ? url.trim() : null;
}

// What kind of video link is this?
export function videoKind(url) {
  if (!url || !url.trim()) return null;
  if (ytId(url)) return "youtube";
  if (/veo\.(co|com)/i.test(url)) return "veo";
  if (/^https?:\/\//i.test(url.trim())) return "other";
  return null;
}

export const mapsUrl = (venue) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(venue);

// A Google Maps link a coach pasted for a place ("Share" in Google Maps gives
// https://maps.app.goo.gl/..., the address bar https://www.google.com/maps/...).
// Only Google Maps addresses over https are kept, so a pasted link can never
// send a parent anywhere else; anything else is "".
export function mapLink(url) {
  const t = String(url || "").trim();
  if (!t || t.length > 600) return "";
  let u;
  try { u = new URL(t); } catch { return ""; }
  if (u.protocol !== "https:") return "";
  const h = u.hostname.toLowerCase();
  const ok = h === "maps.app.goo.gl" || h === "maps.google.com" || h === "goo.gl" && u.pathname.startsWith("/maps")
    || /^(www\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(h) && u.pathname.startsWith("/maps");
  return ok ? u.href : "";
}

// Where tapping a place goes: the coach's own Google Maps link when there is
// one, else a Google Maps search for the place's name.
export const placeUrl = (place, link) => mapLink(link) || (String(place || "").trim() ? mapsUrl(String(place).trim()) : "");

// Guest players are only "active" within their from/until window; regular players always.
export function activeOn(p, iso) {
  if (!p.guest) return true;
  const d = iso || isoLocal(new Date());
  if (p.fromISO && d < p.fromISO) return false;
  if (p.untilISO && d > p.untilISO) return false;
  return true;
}

// AU mobile to international format for wa.me links (0400… -> 61400…).
export function intlPhone(ph) {
  let d = (ph || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = "61" + d.slice(1);
  return d;
}

// Schedule changes detected by the Squadi sync, shown for 14 days.
export const recentChanges = (f) => (f?.schedChanges || []).filter(c => Date.now() - (c.at || 0) < 14 * 86400000);

export const initials = (name) => (name || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();

// A player's full name: the display name with its trailing initial swapped for
// the stored last name ("Levi H." + surname "Harris" -> "Levi Harris"). With
// no surname it is just the display name. Shown to the whole team in the
// squad list and on the player's screen; tight spots keep the display name.
export function playerFullName(p) {
  const name = String(p?.name || "").trim();
  const surname = String(p?.surname || "").trim();
  if (!surname) return name;
  const parts = name.split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] || "";
  // "H." or "H": an initial standing in for this surname.
  const isInitial = parts.length > 1 && /^[^\s.]\.?$/.test(last) && last[0].toLowerCase() === surname[0].toLowerCase();
  const base = isInitial ? parts.slice(0, -1).join(" ") : name;
  if (!base) return surname;
  // Already spelled out in the name ("Levi Harris"): don't say it twice.
  const lower = base.toLowerCase(), sl = surname.toLowerCase();
  return lower === sl || lower.endsWith(" " + sl) ? base : `${base} ${surname}`;
}

export const secToClock = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
};

export const clockToSec = (str) => {
  const parts = String(str).split(":").map(n => parseInt(n, 10) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
};

// ---- Competitions ----------------------------------------------------------
// A team's season is its untagged games. A game synced from one of its other
// competitions (lib/competitions.js: a winter tournament, an invitational
// league) carries that competition's id and name. It is labelled wherever its
// round is, and like a carnival game it never counts in the season record.
export const competitionOf = (f) => (f?.comp ? { id: f.comp, name: String(f.compName || "").trim() || "Competition" } : null);
export const countsForSeason = (data, f) => !f?.comp && !isCarnivalGame(data, f);
// Whether a game's date is inside the team's season (teamSeason: the dates
// set in Team settings, else this calendar year). A game with no date yet
// can't be placed, so it is taken as the season's.
export function inSeason(data, f, todayISO) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f?.dateISO || ""))) return true;
  const { startISO, endISO } = teamSeason(data?.team, todayISO);
  return f.dateISO >= startISO && f.dateISO <= endISO;
}
// Round numbers only order the games of one draw: every competition has its
// own Round 1. So when a team's games come from more than one draw (its season
// and another competition, or two competitions), lists run by date and
// kick-off, undated games last; a round-based order is kept for a single draw.
export const hasSeveralDraws = (fixtures) => new Set((fixtures || []).map((f) => f?.comp || "")).size > 1;
export const byKickOff = (a, b) => String(a?.dateISO || "9999").localeCompare(String(b?.dateISO || "9999"))
  || String(a?.time || "").localeCompare(String(b?.time || ""))
  || (a?.round || 0) - (b?.round || 0);
// "Round 5" for a season game, "Winterfest · Round 2" (or just "Winterfest")
// for another competition's, "" when there is neither.
// A game with no round number is named by its round's name when its draw
// gave one ("Semi Finals", lib/rounds.js), else by its competition alone.
export function roundLabel(f) {
  const comp = competitionOf(f);
  const round = f?.round ? `Round ${f.round}` : roundNameText(f?.roundName);
  return comp ? (round ? `${comp.name} · ${round}` : comp.name) : round;
}
// The round where a narrow column shows it: "R7", or a named round's letters
// ("SF"), or "" for neither.
export const roundShort = (f) => (f?.round ? `R${f.round}` : roundTag(f?.roundName));

// ---- Competition squads ----------------------------------------------------
// A competition can have a squad: the players going to it, picked by the
// coach (Team settings) and kept on the team document as
// data.competitionSquads[competitionId] = [playerId, …]. No entry means
// everyone, which is always the case for the season. A game is "for" its
// competition's squad: only those players are asked to reply, counted,
// offered for duties and put in the planner's roster. Everyone still sees the
// game itself.
//
// A squad is the picked players who are still on the team, in the team's own
// order. One with nobody left on the team (every pick deleted, or the players
// cleared and added again under new ids) is no squad at all: the competition
// goes back to everyone rather than to nobody, so its games never quietly stop
// asking for replies.
//
//
// A pick that names players, none of them on the team as it is stored, comes
// from a page that is out of date (the players were cleared and added again
// since it was opened: importing a list again keeps everyone's id, so that
// alone does not do it). The save route refuses it with this sentence and
// leaves what is stored alone, and the card shows it. Reload opens the hub
// afresh, on Home, so the sentence says where to come back to.
export const SQUAD_OUT_OF_DATE = "The team's players have changed since this page was opened, so the squad wasn't saved. Reload, then pick it again in Team settings.";
export const SQUAD_NEEDS_SOMEONE = "A squad needs at least one player, so everyone is in again.";
// A squad this page showed, put back to everyone on another page since.
export const SQUAD_EVERYONE_NOW = "Everyone is in this squad: it was changed since this page was opened.";
// A squad with players in it this page has never heard of: they joined the
// team after it was opened, so it can't show them.
export const SQUAD_NEW_PLAYERS = "This squad has players in it who joined the team after this page was opened. Reload to see it as it is now.";
// A save with no answer yet in the time a save is given: it is waited for,
// not given up on. The words the Team setup stepper says of a slow save
// (STILL_SAVING in components/TeamWizard.jsx).
export const SQUAD_STILL_SAVING = "Still waiting for the server. Keep this page open.";

// What the squads card says under a competition once a save has been
// answered: null when the card, showing what is stored, needs no word, else
// { text, error, reload }.
//   asked:   the squad this page showed after the coach's last switch (ids,
//            or null for everyone);
//   stored:  what the server stored (ids, or null for everyone);
//   players: this page's players, for their names;
//   onTeam:  the ids of the players on the team as the server has it, which
//            an answer to switches carries; emptied, that the squad is
//            everyone because a switch took the last player out.
// The card sends only the switches flipped, so what is stored can differ from
// what it showed because another coach has changed the squad since: that is
// shown without a word, as the other settings cards do. What is said:
//   - players this page had in the squad who are no longer on the team:
//     named, up to three and then how many more; one it has no name for is
//     counted, never passed over. This page is out of date, so Reload is
//     offered;
//   - players in the squad as stored who joined the team after this page was
//     opened: it can't show them (it would show the squad without them, or
//     as everyone), so Reload is offered;
//   - nobody left in the squad: stored as everyone, said calmly;
//   - a squad this page showed, put back to everyone elsewhere since: said
//     calmly, so the card never goes back to everyone without a word.
// An answer with no onTeam is one to a whole squad sent: anyone in it the
// server left out has left the team, and a squad with players in it stored
// as everyone means the page is out of date (with Reload).
export function squadSaveNote(asked, stored, players, { onTeam, emptied = false } = {}) {
  const list = Array.isArray(players) ? players : [];
  const team = Array.isArray(onTeam) ? new Set(onTeam) : null;
  const was = Array.isArray(asked) ? [...new Set(asked)] : [];
  const gone = team ? was.filter((id) => !team.has(id)) : Array.isArray(stored) ? was.filter((id) => !stored.includes(id)) : [];
  if (!gone.length) {
    if (team && Array.isArray(stored) && stored.some((id) => team.has(id) && !list.some((p) => p && p.id === id))) {
      return { text: SQUAD_NEW_PLAYERS, error: false, reload: true };
    }
    if (Array.isArray(stored) || !Array.isArray(asked)) return null;
    if (emptied || !asked.length) return { text: SQUAD_NEEDS_SOMEONE, error: false, reload: false };
    return team ? { text: SQUAD_EVERYONE_NOW, error: false, reload: false } : { text: SQUAD_OUT_OF_DATE, error: true, reload: true };
  }
  const names = gone.map((id) => list.find((p) => p && p.id === id)).map((p) => (p ? playerFullName(p) : "")).filter(Boolean);
  const more = gone.length - Math.min(names.length, 3);
  const rest = more ? [`${more} ${names.length ? "other" : "player"}${more === 1 ? "" : "s"}`] : [];
  const parts = [...names.slice(0, 3), ...rest];
  const who = parts.length <= 1 ? parts.join("") : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
  const one = gone.length === 1;
  return { text: `${who} ${one ? "is" : "are"} no longer on the team and ${one ? "was" : "were"} left out. Reload to see the team as it is now.`, error: true, reload: true };
}

// The ids of a competition's squad, or null when it is for everyone.
export function competitionSquad(data, compId) {
  const picked = typeof compId === "string" && compId ? data?.competitionSquads?.[compId] : null;
  if (!Array.isArray(picked)) return null;
  const ids = (Array.isArray(data?.players) ? data.players : []).filter((p) => p && picked.includes(p.id)).map((p) => p.id);
  return ids.length ? ids : null;
}
// The same for a game: its competition's squad, null in the season.
export const squadOf = (data, f) => competitionSquad(data, f?.comp);
export const inSquad = (data, f, playerId) => { const ids = squadOf(data, f); return !ids || ids.includes(playerId); };
// The team's players a game is for, in the team's own order.
export function playersFor(data, f) {
  const all = Array.isArray(data?.players) ? data.players : [];
  const ids = squadOf(data, f);
  return ids ? all.filter((p) => p && ids.includes(p.id)) : all;
}

// ---- Carnivals -------------------------------------------------------------
// A carnival is a session of kind "carnival": a one-off (recur "once") on one
// date with a start/end window and a venue. Its games are ordinary fixtures
// that carry `carnivalId` (the carnival's id): they show in Results tagged with
// the carnival, never on the calendar grid (the carnival badge covers the day)
// and never in the season record. Everything else about a carnival
// (occurrences, the per-occurrence RSVP store, the ICS one-off) is the
// ordinary one-off session machinery. A fixture whose carnivalId names no
// existing carnival is a normal fixture.
export const isCarnival = (s) => s?.kind === "carnival";
// The carnival a fixture belongs to, or null.
export const carnivalOf = (data, f) => (f?.carnivalId && (data?.sessions || []).find(s => isCarnival(s) && s.id === f.carnivalId)) || null;
export const isCarnivalGame = (data, f) => !!carnivalOf(data, f);
// Two-team squads (one squad, two Squadi feeds): each round arrives as two
// games, one per `side` (the feed's label). A fixture's twin is the game of
// the same round on the other side; a round with a twin is a paired round. A
// bye or a missing twin leaves an ordinary single game, and carnival games
// never pair. Round numbers only mean something inside one draw (every
// competition has its own Round 1), so a round's twin is always in the same
// draw. Failing that, the other side's game on the same day is the twin.
export function twinOf(data, f) {
  if (!f || !f.side || isCarnivalGame(data, f)) return null;
  return roundTwin(data, f) || dayTwin(data, f);
}
const otherSide = (data, f, x) => x.id !== f.id && x.side && x.side !== f.side && !isCarnivalGame(data, x);
// The game of the same round on the other side, in the same draw. When a
// round has more than one such game (a game entered twice, or one left on
// another day), each takes the one on its own day first, and two games are a
// pair only when each is the other's choice: so the pair is the same from
// either game's screen, and the odd one out stands alone.
function roundPick(data, f) {
  if (!f.round) return null;
  const draw = (x) => x?.comp || "";
  const all = (data?.fixtures || []).filter(x => otherSide(data, f, x) && x.round === f.round && draw(x) === draw(f));
  return all.find(x => f.dateISO && x.dateISO === f.dateISO) || all[0] || null;
}
function roundTwin(data, f) {
  const x = roundPick(data, f);
  return x && roundPick(data, x)?.id === f.id ? x : null;
}
// Else the other side's game on the same day: a friendly entered by hand for
// each side has no round to go by, and two draws need not number their rounds
// alike. It is still one draw's two games: a tournament game never pairs with
// a season game. A game already paired by its round is nobody's day twin, and the
// first such game in the list is the one, both ways round.
function dayTwin(data, f) {
  if (!f.dateISO) return null;
  const free = (x) => x.side && x.dateISO === f.dateISO && (x.comp || "") === (f.comp || "") && !isCarnivalGame(data, x) && !roundTwin(data, x);
  const firstOf = (side) => (data?.fixtures || []).find(x => x.side === side && free(x)) || null;
  if (firstOf(f.side)?.id !== f.id) return null;
  return (data?.fixtures || []).find(x => otherSide(data, f, x) && free(x) && firstOf(x.side)?.id === x.id) || null;
}
// The side tag to show for a fixture: its side when the round is paired, else "".
export const sideOf = (data, f) => (twinOf(data, f) ? f.side : "");
// The squad's two side labels in wizard order (team.sides), else in the order
// the fixtures first name them.
export function teamSides(data) {
  const set = Array.isArray(data?.team?.sides) ? data.team.sides.filter(Boolean) : [];
  if (set.length) return set;
  return [...new Set((data?.fixtures || []).map(f => f.side).filter(Boolean))];
}
// A list order with the squad's sides as the tie-break. The two games of a
// round usually tie on round, date and kick-off; they then go in wizard order
// (team.sides: McKay before McKain) rather than whichever was synced first.
export function inSideOrder(data, cmp) {
  const order = teamSides(data);
  const at = (f) => { const i = order.indexOf(f?.side); return i === -1 ? order.length : i; };
  return (a, b) => cmp(a, b) || at(a) - at(b);
}
// ---- Picking the two teams for a paired round --------------------------------
// One squad replies once for both games; the coaches then say who plays in
// which. A game's own players are fixture.sidePlayers (ids, written only
// through /api/side-team), and fixture.sidePublished says families may see
// it. A player can be in both games. Until a game has a list it is for the
// whole squad, as it always was.
//
// A player can have a usual team (player.side) and a coach a team of their own
// (their staff row's side): a coach with one picks and plans only that team's
// games and sees the other's; a coach with none (and Club admin) does both.
export const isSide = (data, side) => typeof side === "string" && !!side && teamSides(data).includes(side);
// The ids picked for a paired game, or null when nobody has picked yet.
export function sidePlayers(data, f) {
  if (!f || !Array.isArray(f.sidePlayers) || !twinOf(data, f)) return null;
  const ids = (Array.isArray(data?.players) ? data.players : []).filter((p) => p && f.sidePlayers.includes(p.id)).map((p) => p.id);
  return ids.length ? ids : null;
}
// What a pick starts from: the players whose usual team this is, who are on
// the team that day and have not replied Out.
export function usualSidePlayers(data, f) {
  return playersFor(data, f)
    .filter((p) => p && p.side === f?.side && activeOn(p, f?.dateISO) && f?.availability?.[p.id]?.status !== "out")
    .map((p) => p.id);
}
// The side a coach's login has, from their staff row ("" for none).
export function coachSide(data, email) {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return "";
  const row = (Array.isArray(data?.team?.staff) ? data.team.staff : []).find((s) => s && String(s.email || "").trim().toLowerCase() === e);
  return row && isSide(data, row.side) ? row.side : "";
}
// Whether a coach with that login may pick and plan this game: always, unless
// it is one of a paired round's and their own team is the other one.
export function canCoachGame(data, f, email) {
  const mine = coachSide(data, email);
  return !mine || !twinOf(data, f) || f.side === mine;
}
// For a family: the paired games a child plays in once the teams are out.
// [] while nothing is published for the round; else the games (in side order)
// whose published list names the child.
export function publishedGamesFor(data, f, playerId) {
  const twin = twinOf(data, f);
  if (!twin) return [];
  return [f, twin].sort(inSideOrder(data, () => 0)).filter((g) => g.sidePublished && (sidePlayers(data, g) || []).includes(playerId));
}
export const sidesPublished = (data, f) => { const t = twinOf(data, f); return !!t && (!!f.sidePublished || !!t.sidePublished); };

// A venue written "Perry Park – Field 4C" is a ground and a field on it. When
// the two games of a paired round share the ground it is named once (with the
// way there) and each side's line carries only its field. sharedGround is that
// ground, or "" when the two differ or either venue has no field to tell apart.
export const groundOf = (venue) => String(venue || "").split(" – ")[0];
export const fieldOf = (venue) => String(venue || "").split(" – ").slice(1).join(" – ");
export const sharedGround = (a, b) => (groundOf(a) && groundOf(a) === groundOf(b) && fieldOf(a) && fieldOf(b) ? groundOf(a) : "");
// Our name on a paired game: "U9 Academy McKay".
export const sideName = (data, f, name = data?.team?.name || "") => { const s = sideOf(data, f); return s ? `${name} ${s}` : name; };
// The fixtures linked to a carnival, by time then opponent.
export const carnivalFixtures = (data, c) => !c ? [] : (data?.fixtures || [])
  .filter(f => f.carnivalId === c.id)
  .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99") || String(a.opponent || "").localeCompare(String(b.opponent || "")));
// The retired hand-typed list ({ id, time, opponent, pitch }), in time order;
// only a fallback for carnivals saved before games became fixtures.
export const carnivalGames = (s) => (Array.isArray(s?.games) ? s.games : [])
  .filter(g => g && String(g.opponent || "").trim())
  .slice()
  .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
// The rows the Games card, row meta and calendar description show: the linked
// fixtures (each row carries `fixture`), else the old list read-only.
export function carnivalGameRows(s, data) {
  const linked = carnivalFixtures(data, s);
  if (linked.length) return linked.map(f => ({ id: f.id, time: f.time || "", opponent: String(f.opponent || "").trim(), pitch: String(f.pitch || "").trim(), fixture: f }));
  return carnivalGames(s);
}
// "Pitch 4" for a bare "4"; anything the coach typed in full is shown as is.
export const pitchLabel = (pitch) => {
  const t = String(pitch || "").trim();
  return !t ? "" : /^\d+[a-z]?$/i.test(t) ? `Pitch ${t}` : t;
};
// "08:00–14:00" (en dash, no spaces) for row meta and the Home card.
export const timeWindow = (s) => s?.time ? (s.endTime ? `${s.time}–${s.endTime}` : s.time) : "";
// Row meta: "3 games · Perry Park · 08:00–14:00" / "Games to be announced · …".
export function carnivalMeta(s, data) {
  const n = carnivalGameRows(s, data).length;
  return [n ? `${n} ${n === 1 ? "game" : "games"}` : "Games to be announced", s.location, timeWindow(s)].filter(Boolean).join(" · ");
}
// Calendar description: one line per game ("08:30 vs Oxley United (Pitch 4)",
// "· 3–1" appended once played), then the notes.
export function carnivalDescription(s, data) {
  const lines = carnivalGameRows(s, data).map(g => {
    const f = g.fixture;
    const score = f && f.status === "played" && f.us != null && f.them != null ? ` · ${f.us}–${f.them}` : "";
    return `${g.time || "Time TBC"} vs ${g.opponent}${pitchLabel(g.pitch) ? ` (${pitchLabel(g.pitch)})` : ""}${score}`;
  });
  const notes = String(s.notes || "").trim();
  if (notes) { if (lines.length) lines.push(""); lines.push(notes); }
  return lines.join("\n");
}

// Expand a training/activity session into its dates within `year`. A weekly
// session is clamped to `window` ({ startISO, endISO } — the team's season) as
// well as to the year; its own startISO/untilISO can narrow that further. A
// one-off is an explicit date and is only matched on year.
export function occurrences(s, year = thisYear(), window = null) {
  if (!s) return [];
  if (s.recur !== "weekly") {
    if (!s.dateISO) return [];
    return new Date(s.dateISO + "T00:00:00").getFullYear() === year ? [s.dateISO] : [];
  }
  let lo = `${year}-01-01`, hi = `${year}-12-31`;
  if (window?.startISO && window.startISO > lo) lo = window.startISO;
  if (window?.endISO && window.endISO < hi) hi = window.endISO;
  if (s.startISO && s.startISO > lo) lo = s.startISO;
  if (s.untilISO && s.untilISO < hi) hi = s.untilISO;
  if (lo > hi) return [];
  const to = new Date(hi + "T00:00:00");
  const out = [];
  const d = new Date(lo + "T00:00:00");
  while (d.getDay() !== (s.weekday ?? 2)) d.setDate(d.getDate() + 1);
  let guard = 0; // an 18-month season is under 80 weeks
  while (d <= to && guard++ < 120) { out.push(isoLocal(d)); d.setDate(d.getDate() + 7); }
  return out;
}

// All games + training occurrences + birthdays for a given month (0-11) of `year`.
export function monthItems(data, year, month) {
  const season = teamSeason(data.team);
  const items = [];
  // A carnival game is part of the carnival row, never its own row or crest.
  data.fixtures.forEach(f => {
    if (!f.dateISO || isCarnivalGame(data, f)) return;
    const dt = new Date(f.dateISO + "T00:00:00");
    if (dt.getFullYear() === year && dt.getMonth() === month)
      items.push({ key: f.id, dateISO: f.dateISO, time: f.time, kind: "game", title: "vs " + f.opponent, ref: f });
  });
  (data.sessions || []).forEach(s => {
    occurrences(s, year, season).forEach(iso => {
      const dt = new Date(iso + "T00:00:00");
      if (dt.getMonth() === month)
        items.push({ key: s.id + iso, dateISO: iso, time: s.time, kind: s.kind || "training", title: s.title, ref: s, occ: iso });
    });
  });
  (data.players || []).forEach(p => {
    if (!p.dob || p.dob.length < 10) return;
    const iso = `${year}-${p.dob.slice(5, 10)}`;
    const dt = new Date(iso + "T00:00:00");
    if (isNaN(dt) || dt.getMonth() !== month) return;
    if (!activeOn(p, iso)) return; // expired guests don't get calendar birthdays
    const by = parseInt(p.dob.slice(0, 4), 10);
    const age = by > 1990 ? year - by : null;
    items.push({ key: "bday" + p.id, dateISO: iso, time: "", kind: "birthday", title: age ? `${p.name} turns ${age}` : `${p.name}'s birthday`, ref: p });
  });
  return items.sort((a, b) => (a.dateISO + (a.time || "")).localeCompare(b.dateISO + (b.time || "")));
}

// Games + training/activity occurrences + birthdays within the next `days` days.
export function upcomingItems(data, fromISO, days = 7) {
  const season = teamSeason(data.team);
  const lastISO = isoLocal(addDays(fromISO, days - 1));
  const inRange = (iso) => iso >= fromISO && iso <= lastISO;
  const items = [];
  (data.fixtures || []).forEach(f => {
    if (f.dateISO && inRange(f.dateISO) && !isCarnivalGame(data, f))
      items.push({ key: f.id, dateISO: f.dateISO, time: f.time, kind: "game", title: "vs " + f.opponent, ref: f });
  });
  const years = new Set([+fromISO.slice(0, 4), +lastISO.slice(0, 4)]);
  (data.sessions || []).forEach(s => {
    const seen = new Set();
    years.forEach(y => occurrences(s, y, season).forEach(iso => {
      if (inRange(iso) && !seen.has(iso)) { seen.add(iso); items.push({ key: s.id + iso, dateISO: iso, time: s.time, kind: s.kind || "training", title: s.title, ref: s, occ: iso }); }
    }));
  });
  (data.players || []).forEach(p => {
    if (!p.dob || p.dob.length < 10) return;
    years.forEach(y => {
      const iso = `${y}-${p.dob.slice(5, 10)}`;
      if (isNaN(new Date(iso + "T00:00:00").getTime())) return;
      if (!inRange(iso) || !activeOn(p, iso)) return;
      const by = parseInt(p.dob.slice(0, 4), 10);
      const age = by > 1990 ? y - by : null;
      items.push({ key: "bday" + p.id + y, dateISO: iso, time: "", kind: "birthday", title: age ? `${p.name} turns ${age}` : `${p.name}'s birthday`, ref: p });
    });
  });
  return items.sort((a, b) => (a.dateISO + (a.time || "")).localeCompare(b.dateISO + (b.time || "")));
}

// The next `n` upcoming player birthdays from `fromISO` (rolls to next year once this year's has passed).
export function nextBirthdays(data, fromISO, n = 2) {
  const out = [];
  (data.players || []).forEach(p => {
    if (!p.dob || p.dob.length < 10) return;
    const md = p.dob.slice(5, 10);
    let year = +fromISO.slice(0, 4);
    let iso = `${year}-${md}`;
    if (iso < fromISO) { year += 1; iso = `${year}-${md}`; }
    if (isNaN(new Date(iso + "T00:00:00"))) return;
    if (!activeOn(p, iso)) return; // expired guests don't get birthdays
    const by = parseInt(p.dob.slice(0, 4), 10);
    out.push({ p, iso, age: by > 1990 ? year - by : null });
  });
  return out.sort((a, b) => a.iso.localeCompare(b.iso)).slice(0, n);
}
