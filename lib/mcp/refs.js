// What an assistant means by "Saturday", "the next game", "training
// Thursday", "vs Rovers", "Sam" or "my kids", worked out on a team's document
// the way the site lays it out. Pure: a document and Brisbane's clock in
// (lib/mcp/when.js), an answer or a question back. A write never guesses: when
// words fit more than one thing the answer is a question listing the choices.
//
// The site's shapes this has to respect:
//  - A squad playing as two sides has two games a round, one per side (a
//    paired round). One reply covers both (the rsvp route copies it across),
//    so for a reply the pair is one event; a duty, result or lineup is the
//    game of one side, so there the side must be named. When the two games
//    are on different days, each is its own event on its own day, but a
//    reply to either still covers both: the group carries the other day's
//    game (`alsoCovers`) and its name says so.
//  - A carnival is a one-off session; its games are fixtures that name it
//    (carnivalId). A family replies to the carnival day, not to each game.
//  - Weekly training is one record with a weekday; each week is an
//    occurrence of it, named by its date. A reply is for one occurrence.
//  - A guest plays only between their dates, and a game in another
//    competition is only for that competition's squad.
import { occurrences, isCarnivalGame, carnivalOf, carnivalFixtures, twinOf, teamSides, roundLabel, competitionOf, activeOn, inSquad, playerFullName } from "@/lib/dashboardData";
import { teamSeason } from "@/lib/teamSetup";
import { findOneDay, isBareWeekday, fmtDay, speakTime, isISODate, weekdayOf, DAY_NAMES } from "@/lib/mcp/when";

export const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[‘’']/g, "").replace(/[^a-z0-9#]+/g, " ").trim();

// Whether folded words (`hay`, with a space at each end) have the word `w`.
// A word may be the start of one ("rov" for Rovers), but a number is a whole
// number ("1" isn't the start of "10", though it is of "1A"), and a
// possessive is its name ("mckays" for McKay).
function hasWord(hay, w) {
  if (/^\d+$/.test(w)) return new RegExp(` ${w}(?!\\d)`).test(hay);
  return hay.includes(` ${w}`) || (w.length > 2 && w.endsWith("s") && hay.includes(` ${w.slice(0, -1)} `));
}

// Every event on a team between two dates (inclusive), in the order they
// happen. Games: fixtures with a date (byes left out). Sessions: each
// occurrence of training, events and carnivals, in the team's season window.
//   { kind: "game", f, id, dateISO, time }
//   { kind: "session", s, id, occ, dateISO, time, endTime, what }
export function eventsBetween(doc, fromISO, toISO, todayISO) {
  const out = [];
  for (const f of doc?.fixtures || []) {
    if (!f || f.bye || !isISODate(f.dateISO) || f.dateISO < fromISO || f.dateISO > toISO) continue;
    out.push({ kind: "game", f, id: f.id, dateISO: f.dateISO, time: f.time || "" });
  }
  const season = teamSeason(doc?.team, todayISO);
  const years = [];
  for (let y = Number(fromISO.slice(0, 4)); y <= Number(toISO.slice(0, 4)); y++) years.push(y);
  for (const s of doc?.sessions || []) {
    if (!s) continue;
    const seen = new Set();
    for (const y of years) {
      for (const iso of occurrences(s, y, season)) {
        if (iso < fromISO || iso > toISO || seen.has(iso)) continue;
        seen.add(iso);
        out.push({ kind: "session", s, id: s.id, occ: iso, dateISO: iso, time: s.time || "", endTime: s.endTime || "", what: s.kind || "training" });
      }
    }
  }
  const order = teamSides(doc);
  const sideAt = (e) => (e.kind === "game" && e.f.side ? order.indexOf(e.f.side) : -1);
  return out.sort((a, b) => a.dateISO.localeCompare(b.dateISO) || (a.time || "").localeCompare(b.time || "") || sideAt(a) - sideAt(b));
}

// A game's day, or "" for one with no date yet (missing, empty or not a
// date): two undated games are on the same unknown day, not different ones.
const dayOf = (f) => (isISODate(f?.dateISO) ? f.dateISO : "");
// The other side's game of a paired round when it's on another day. The
// rsvp route copies a reply to it all the same, so a reply to this game
// changes that one too, and the person has to be told.
const otherDayTwin = (doc, f) => { const t = twinOf(doc, f); return t && dayOf(t) !== dayOf(f) ? t : null; };
// The two games of a round in the squad's side order (McKay before McKain).
const bySide = (doc) => (a, b) => teamSides(doc).indexOf(a.side) - teamSides(doc).indexOf(b.side);
// With Brisbane's clock, also whether it has kicked off, so the name can say
// that a reply now changes the reply on a game already under way or played.
const alsoCovers = (doc, f, clock = null) => {
  const t = otherDayTwin(doc, f);
  if (!t) return {};
  return { alsoCovers: t, ...(clock?.todayISO && isISODate(t.dateISO) && hasStarted(t, clock.todayISO, clock.nowHHMM || "00:00") ? { alsoCoversStarted: true } : {}) };
};
// Two groups that are the two sides' games of one round, on different days.
const splitRound = (doc, a, b) => a !== b && a.kind === "game" && b.kind === "game" && a.games.some((f) => b.games.some((x) => twinOf(doc, f)?.id === x.id));

// Events grouped the way a person thinks of them: the two games of a paired
// round together; a carnival with its games. Each group:
//   { key, kind: "game", dateISO, time, games: [f, twin?], alsoCovers?, alsoCoversStarted? }
//   { key, kind: "session", dateISO, time, s, occ, what, games: [carnival games] }
// `clock` ({ todayISO, nowHHMM }), when known, says whether `alsoCovers` has
// kicked off yet.
export function groupEvents(doc, events, clock = null) {
  const groups = [];
  const taken = new Set();
  for (const e of events) {
    if (e.kind === "session") {
      const games = e.what === "carnival" ? carnivalFixtures(doc, e.s).filter((f) => !f.dateISO || f.dateISO === e.occ) : [];
      groups.push({ key: `session:${e.id}@${e.occ}`, kind: "session", dateISO: e.dateISO, time: e.time, endTime: e.endTime, s: e.s, occ: e.occ, what: e.what, games });
      continue;
    }
    if (taken.has(e.id)) continue;
    // A carnival's game is part of its carnival, when the carnival is that day.
    const c = carnivalOf(doc, e.f);
    if (c && events.some((x) => x.kind === "session" && x.id === c.id && x.occ === e.dateISO)) continue;
    // The other side's game joins only when it's on the same day. A round whose
    // two games were put on different days (one moved after a washout) is two
    // events, each listed, found and timed on its own day, as the site shows
    // them. A reply to either still covers both (the rsvp route copies it), so
    // each keeps the other day's game as `alsoCovers`, for its name to say.
    const twin = twinOf(doc, e.f);
    const games = twin && dayOf(twin) === e.f.dateISO ? [e.f, twin].sort(bySide(doc)) : [e.f];
    games.forEach((g) => taken.add(g.id));
    groups.push({ key: `game:${games[0].id}`, kind: "game", dateISO: e.dateISO, time: games.map((g) => g.time || "").sort()[0] || e.time, games, ...alsoCovers(doc, e.f, clock) });
  }
  return groups;
}

// Games with no date yet, each an event of its own (dateISO ""). A round
// whose two games both have no date is one event, as two games on one day
// are: one reply covers both (the rsvp route copies it), and the name says
// so. Kept apart, two different answers for its two games could both be
// sent, and the last would win on both.
function undatedGroups(doc, clock = null) {
  const groups = [];
  const taken = new Set();
  for (const f of doc?.fixtures || []) {
    if (!f || f.bye || dayOf(f) || taken.has(f.id)) continue;
    const twin = twinOf(doc, f);
    const games = twin && !twin.bye && !dayOf(twin) ? [f, twin].sort(bySide(doc)) : [f];
    games.forEach((g) => taken.add(g.id));
    groups.push({ key: `game:${games[0].id}`, kind: "game", dateISO: "", time: games.map((g) => g.time || "").filter(Boolean).sort()[0] || "", games, ...alsoCovers(doc, f, clock) });
  }
  return groups;
}

// How a group is named back to the person, in one short line. `ref` is the
// handle the assistant can pass back to name exactly this one. A game whose
// round's other game is on another day names its side and that other game,
// because one reply covers both: "Sam: out for Round 10, McKay vs Lions, Sat
// 19 Dec 8:30am (one reply covers this and McKain vs Tigers, Sun 20 Dec
// 9:30am)". When that other game has kicked off or been played, it says so,
// as the reply on it changes too.
export function groupName(doc, g, todayISO) {
  const day = fmtDay(g.dateISO, todayISO);
  if (g.kind === "session") {
    const title = String(g.s.title || "").trim() || (g.what === "training" ? "Training" : g.what === "carnival" ? "Carnival" : "Event");
    return `${title}, ${day}${g.time ? " " + speakTime(g.time) : ""}`;
  }
  const f = g.games[0];
  const label = roundLabel(f);
  if (g.games.length > 1) return `${label ? label + ", " : ""}${day}: ${g.games.map((x) => `${x.side} vs ${x.opponent || "TBC"}${x.time ? " " + speakTime(x.time) : ""}`).join(" and ")}`;
  const t = g.alsoCovers;
  if (!t) return `${label ? label + " " : ""}vs ${f.opponent || "TBC"}, ${day}${f.time ? " " + speakTime(f.time) : ""}`;
  const other = `${t.side} vs ${t.opponent || "TBC"}`, its = fmtDay(t.dateISO, todayISO);
  const when = `${its}${t.time ? " " + speakTime(t.time) : ""}`;
  const also = t.status === "cancelled" ? `${other}, ${its}, cancelled`
    : t.status === "played" || g.alsoCoversStarted || (isISODate(t.dateISO) && t.dateISO < todayISO) ? `${other}, ${when}, which has already kicked off, so the reply on that game changes too`
      : `${other}, ${when}`;
  return `${label ? label + ", " : ""}${f.side} vs ${f.opponent || "TBC"}, ${day}${f.time ? " " + speakTime(f.time) : ""} (one reply covers this and ${also})`;
}
export const groupRef = (g) => (g.kind === "session" ? `session:${g.s.id}@${g.occ}` : `game:${g.games[0].id}`);
export const gameRef = (f) => `game:${f.id}`;

const KIND_WORDS = [
  [/\b(games?|match(es)?|fixtures?)\b/, "game"],
  [/\b(trainings?|practices?|sessions?)\b/, "training"],
  [/\bcarnivals?\b/, "carnival"],
  [/\bevents?\b/, "event"]
];
const STOP = new Set(["the", "a", "an", "and", "vs", "v", "versus", "against", "on", "at", "this", "that", "for", "our", "my", "us", "we", "is", "in", "of", "one", "s", "game", "games", "match", "training", "event", "please", "it", "up", "coming", "upcoming", "next", "last", "previous", "latest", "most", "recent", "just", "played", "today", "s"]);

// A name the tools print, without the parts that aren't the event's own
// words, so it reads back as that event: the note that one reply covers the
// other day's game too ("(one reply covers this and McKain vs Tigers, Sun 20
// Dec 9:30am)", whose other date would otherwise be a second day), and an
// undated game's "date to be confirmed", which says to look only among
// games with no date yet (`undated`): "vs Rovers, date to be confirmed" is
// the friendly with no date, not Saturday's game against Rovers.
function plainName(raw) {
  let s = raw;
  const at = s.search(/\(\s*one reply covers this and\b/i);
  if (at >= 0) {
    // To its closing bracket: an opponent's name may hold brackets too.
    let depth = 0, end = s.length;
    for (let i = at; i < s.length; i++) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")" && --depth === 0) { end = i + 1; break; }
    }
    s = `${s.slice(0, at)} ${s.slice(end)}`;
  }
  const tbc = /\bdate to be confirmed\b/gi;
  return { text: s.replace(tbc, " ").trim(), undated: tbc.test(s) };
}

// Reads an event reference. Returns { kind, rel, dayISO, weekday, words,
// whole, round, times, ask, undated, alts? }, or for a ref { handle, dayISO,
// weekday }, or { error } when it names a day that doesn't add up ("Fri 19
// Dec" when the 19th is a Saturday, or "Saturday's game" with a date that's
// a Thursday). `whole`: weekday words that may be part of a name ("Sun" in
// "vs Sun Valley" beside Sat 19 Dec), to match as whole words; `ask`: the
// question to put when, with them read as words, nothing matches. `alts`:
// the other readings of weekday words that may be a name's, for findEvent
// to try too: with "vs Sun Valley" and `date` "Saturday" either word may be
// the day, and "the Sun Valley game" may name no day at all.
export function readEventRef(text, todayISO) {
  const { text: raw, undated } = plainName(String(text || "").trim());
  // A ref from another answer names exactly one thing, even with "game" in
  // front of it, a date beside it (the tools add both) or in brackets as a
  // question prints it ("(ref game:f2)"). A date there may only agree with
  // it: findEvent checks, rather than pick one of the two.
  const handle = /(?:^|[\s(])(game|session):([A-Za-z0-9_-]+)(?:@(\d{4}-\d{2}-\d{2}))?(?=[\s).,;]|$)/.exec(raw);
  if (handle) {
    let beside = findOneDay(raw.slice(0, handle.index) + " " + raw.slice(handle.index + handle[0].length), todayISO);
    // A printed name beside it may hold a weekday word ("vs Sun Valley, Sat
    // 2 Jan"): its date is the day that has to agree with the ref.
    if (beside?.retry && beside.retry.weekday == null) beside = beside.retry;
    if (beside?.error) return { error: beside.error };
    return { handle: { kind: handle[1], id: handle[2], occ: handle[3] || null }, dayISO: beside?.iso || null, weekday: beside?.weekday ?? null };
  }
  // The day is read first, from the words as given: folding would turn
  // 2026-12-12 and 12/12 into plain numbers and "Saturday's" into one word.
  // The rest is read without it, so "last saturday" names a day, not "the
  // last game", and "Saturday's game" leaves just "game". Every day named
  // is taken out and must be the same day: `event` and `date` often both
  // name it ("Saturday's game" and 2026-12-12). Only a weekday word that may
  // be a name's is kept back, as a word (findOneDay's `retry`).
  let day = findOneDay(raw, todayISO);
  const ask = day?.retry ? day.error : null;
  const days = day?.retry ? day.retries || [day.retry] : [day];
  // One weekday word alone may be a name's ("the Sun Valley game"): also
  // read with no day and that word as a word.
  if (day && !day.retry && !day.error && isBareWeekday(day.matched)) days.push({ iso: null, weekday: null, asWords: [day.matched.trim()] });
  day = days[0];
  if (day?.error) return { error: day.error };
  // A kick-off or start time ("the 8:30 game", "9am training") picks by
  // time, rather than being left as words nothing matches.
  const clock = readTimes(day ? day.rest : raw);
  let t = fold(clock.rest);
  let kind = null;
  for (const [re, k] of KIND_WORDS) if (!kind && re.test(t)) kind = k;
  let rel = null;
  if (/\b(last|previous|latest|most recent|just played)\b/.test(t)) rel = "last";
  else if (/\b(next|upcoming|coming)\b/.test(t)) rel = "next";
  let round = null;
  const r = /\b(?:round|rd|r)\s*(\d{1,2})\b/.exec(t);
  if (r) { round = Number(r[1]); t = fold(t.replace(r[0], " ")); }
  const words = t.split(" ").filter((w) => w && !STOP.has(w) && !KIND_WORDS.some(([re]) => re.test(w)));
  const reading = (d) => ({ dayISO: d?.iso || null, weekday: d?.weekday ?? null, whole: fold((d?.asWords || []).join(" ")).split(" ").filter(Boolean) });
  const ref = { kind, rel, ...reading(day), words, round, times: clock.times, ask, undated };
  return days.length > 1 ? { ...ref, alts: days.slice(1).map((d) => ({ ...ref, ...reading(d) })) } : ref;
}

// Clock times in the words, as "HH:MM" on the 24-hour clock, and the words
// without them. Only a time that looks like one: with minutes ("8:30",
// "8.30") or with am, pm or o'clock ("9am", "6 pm", "9 o'clock"); a bare
// number is a round or a shirt. Without am or pm, both readings count
// ("5:30" is a 5:30am game or 5:30pm training), since only one will be on.
const TIME_RE = /(^|[^\d:.])(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|o'?\s?clock)?(?=$|[^\w])/gi;
export function readTimes(text) {
  const times = [];
  const rest = String(text || "").replace(TIME_RE, (all, lead, hh, mm, suffix) => {
    const h = Number(hh), m = mm === undefined ? 0 : Number(mm);
    if ((mm === undefined && !suffix) || h > 23 || m > 59) return all;
    const s = (suffix || "").toLowerCase().replace(/[^apm]/g, "");
    const at = (x) => `${String(x).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    if (s === "pm" && h >= 1 && h <= 12) times.push(at(h === 12 ? 12 : h + 12));
    else if (s === "am" && h >= 1 && h <= 12) times.push(at(h === 12 ? 0 : h));
    else if (s === "am" || s === "pm") return all;
    else { times.push(at(h)); if (h >= 1 && h < 12) times.push(at(h + 12)); }
    return `${lead} `;
  });
  return { times: [...new Set(times)], rest };
}
const timesOf = (g) => [g.time, ...(g.games || []).map((f) => f.time)].filter(Boolean);

const groupKind = (g) => (g.kind === "game" ? "game" : g.what === "carnival" ? "carnival" : g.what === "event" ? "event" : "training");
// The words a game or a group can be named by, including all its names
// print ("vs TBC", "Winterfest · Round 2", "vs Rovers (home)"). Not its
// round's number: readEventRef reads "Round 9" on its own, and as a word
// "9" would fit Round 9 rather than the game at Field 9.
const homeAway = (f) => (f.homeAway === "H" ? "home" : f.homeAway === "A" ? "away" : "");
const gameText = (f) => fold(`${f.opponent || "TBC"} ${f.venue || ""} ${f.side || ""} ${f.compName || ""} ${competitionOf(f)?.name || ""} ${f.roundName || ""} ${f.pitch || ""} ${homeAway(f)}`);
const groupText = (doc, g) => [
  g.kind === "session" ? fold(`${g.s.title || ""} ${g.s.location || ""} ${g.what}`) : "",
  ...g.games.map(gameText)
].join(" ");
// Upcoming: every later day, and today's while something in it is still to
// start (a paired round's second game; a carnival's later games) or has no time.
const lastStart = (g) => [g.time || "", ...g.games.map((f) => f.time || "")].filter(Boolean).sort().pop() || "";
const isUpcoming = (g, todayISO, nowHHMM) => g.dateISO > todayISO || (g.dateISO === todayISO && (!lastStart(g) || lastStart(g) >= nowHHMM));
const hasStarted = (g, todayISO, nowHHMM) => g.dateISO < todayISO || (g.dateISO === todayISO && !!g.time && g.time <= nowHHMM);
// Whether an event of today's has begun by now: "finished" once its end time
// has gone, "started" once its start has, else null (also for any other day).
export const begunToday = (g, todayISO, nowHHMM) => (g.dateISO !== todayISO || !hasStarted(g, todayISO, nowHHMM) ? null
  : g.endTime && g.endTime <= nowHHMM ? "finished" : "started");

// Which event a reference names. `event` is the words or a handle; `date` an
// optional separate day. `kinds` limits it ("game" for a result or a duty).
// `playerIds`, the players the person is asking for: "next game" and "last
// game" are then the next or last one at least one of them is asked about,
// as the site's Home card picks a family's next game (nextFixtureFor).
// Looks a season either way of today. Returns { group, game? } or { error,
// choices }; a question that lists events names each with its ref, so the
// assistant can send back the one meant.
export function findEvent(doc, { event, date } = {}, { todayISO, nowHHMM = "00:00", kinds = null, playerIds = null } = {}) {
  const ref = readEventRef([event, date].filter(Boolean).join(" "), todayISO);
  if (ref.error) return { error: ref.error, choices: [] };
  const lo = `${Number(todayISO.slice(0, 4)) - 1}${todayISO.slice(4)}`;
  const hi = `${Number(todayISO.slice(0, 4)) + 1}${todayISO.slice(4)}`;
  const clock = { todayISO, nowHHMM };
  const all = groupEvents(doc, eventsBetween(doc, lo, hi, todayISO), clock);
  const undated = undatedGroups(doc, clock);
  const named = (gs) => gs.map((g) => `${groupName(doc, g, todayISO)} (ref ${groupRef(g)})`).join("; ");
  const choicesOf = (gs) => gs.map((g) => ({ name: groupName(doc, g, todayISO), ref: groupRef(g) }));

  if (ref.handle) {
    const h = ref.handle;
    // A weekday beside a ref ("Sunday", "on Sunday") agrees with any date on
    // that weekday: the ref has the date, and the weekday only has to fit.
    const differs = (iso) => ref.dayISO && iso && iso !== ref.dayISO && !(ref.weekday != null && weekdayOf(iso) === ref.weekday);
    const clash = (iso) => ({ error: `That ref is for ${fmtDay(iso, todayISO)}, not ${ref.weekday != null ? `a ${DAY_NAMES[ref.weekday]}` : fmtDay(ref.dayISO, todayISO)}. Which day is it?`, choices: [] });
    if (h.kind === "game") {
      // The game's round, or for a carnival's game its carnival day: a family
      // replies to the carnival, not to each game, and the site shows who's in
      // from the carnival's replies. `game` is still the one game, for a duty.
      const g = [...all, ...undated].find((x) => x.games.some((f) => f.id === h.id));
      // A game outside the season either way of today, on its own.
      const f = g ? g.games.find((x) => x.id === h.id) : (doc?.fixtures || []).find((x) => x && x.id === h.id);
      if (!f) return { error: "That game isn't on the team's schedule any more.", choices: [] };
      if (differs(f.dateISO)) return clash(f.dateISO);
      return { group: g || { key: `game:${f.id}`, kind: "game", dateISO: f.dateISO || "", time: f.time || "", games: [f], ...alsoCovers(doc, f, clock) }, game: f };
    }
    if (h.occ && differs(h.occ)) return clash(h.occ);
    // A session's ref without its date: the date beside it, else the next one.
    const occ = h.occ || ref.dayISO;
    const its = all.filter((x) => x.kind === "session" && x.s.id === h.id);
    const g = occ ? its.find((x) => x.occ === occ) : its.find((x) => isUpcoming(x, todayISO, nowHHMM)) || its[its.length - 1];
    return g ? { group: g } : { error: "That session isn't on the schedule for that date.", choices: [] };
  }

  // Each reading of the words (more than one only when a weekday word may
  // be a name's: readEventRef `alts`). One that fits something is the
  // answer; when none does, the first reading's answer, or the question
  // about the days; when several do, which of the events they found.
  const results = [ref, ...(ref.alts || [])].map((r) => byWords(doc, r, { todayISO, nowHHMM, kinds, playerIds, all, undated, named, choicesOf }));
  const hits = results.filter((r) => !r.nothing);
  const plain = ({ nothing, ...r }) => r;
  if (!hits.length) return ref.ask ? { error: ref.ask, choices: [] } : plain(results[0]);
  const found = [...new Map(hits.flatMap((r) => (r.group ? [r.group] : r.groups || [])).map((g) => [groupRef(g), g])).values()];
  if (hits.length === 1 || found.length < 2 || hits.some((r) => !r.group && !r.groups)) return hits[0];
  return { error: `That could be ${found.length} things: ${named(found)}. Which one?`, choices: choicesOf(found), groups: found };
}

// findEvent for one reading of the words (not a ref). A result that found
// nothing at all carries `nothing`, so another reading can be tried.
function byWords(doc, ref, { todayISO, nowHHMM, kinds, playerIds, all, undated, named, choicesOf }) {
  const wantKinds = ref.kind ? [ref.kind] : kinds;
  const ofKind = (g) => !wantKinds || wantKinds.includes(groupKind(g)) || (wantKinds.includes("game") && g.kind === "session" && g.what === "carnival" && g.games.length);
  const what = ref.kind === "training" ? "training" : ref.kind === "carnival" ? "carnival" : ref.kind === "event" ? "event" : wantKinds?.length === 1 && wantKinds[0] === "game" ? "game" : "event";
  const wordsSaid = ref.words.length ? ` matching "${ref.words.join(" ")}"` : "";
  // A word fits a name's words (hasWord); a weekday word kept as a word
  // (`whole`) only as the whole word ("Sun" of "Sun Valley", never "Sunnybank").
  const fitsWords = (hay) => ref.words.every((w) => hasWord(hay, w)) && ref.whole.every((w) => hay.includes(` ${w} `));
  // What the round, the words and a time say: each must fit. A time named
  // keeps only what starts then (a game's kick-off, a session's start).
  const fits = (g) => {
    if (ref.round && !(g.kind === "game" && g.games.some((f) => f.round === ref.round))) return false;
    return fitsWords(` ${groupText(doc, g)} `) && (!ref.times.length || timesOf(g).some((x) => ref.times.includes(x)));
  };
  // One group found. A paired round or a carnival names one of its games
  // when the time or the words fit only that one ("the Hawks game", "Logan
  // at 10:30"). A time and words must fit the same game: in "the Hawks game
  // at 8:30", when the Hawks play at 9:30, they name different games, so no
  // game is named and the caller asks which (pickGame) rather than take the
  // 8:30 one. A word that fits none of the games (the carnival's title) says
  // nothing about which.
  const one = (g) => {
    if (g.games.length < 2) return { group: g };
    const has = (f, w) => hasWord(` ${gameText(f)} `, w);
    const fitsGame = (f) => ref.words.every((w) => has(f, w) || !g.games.some((x) => has(x, w)))
      && ref.whole.every((w) => ` ${gameText(f)} `.includes(` ${w} `) || !g.games.some((x) => ` ${gameText(x)} `.includes(` ${w} `)));
    const hits = (ref.times.length ? g.games.filter((f) => ref.times.includes(f.time)) : g.games).filter(fitsGame);
    return hits.length === 1 ? { group: g, game: hits[0] } : { group: g };
  };

  // "Date to be confirmed", as the tools print a game with no date yet: only
  // those games, never a dated one whose words happen to fit.
  if (ref.undated) {
    if (ref.dayISO) return { error: `That names a game whose date is to be confirmed, and ${fmtDay(ref.dayISO, todayISO)} too. Which is it?`, choices: [], nothing: true };
    const u = undated.filter((g) => ofKind(g) && fits(g));
    if (u.length === 1) return one(u[0]);
    if (u.length > 1) return { error: `That could be ${u.length} things: ${named(u)}. Which one?`, choices: choicesOf(u), groups: u };
    return { error: `There's no ${what}${wordsSaid} with its date to be confirmed on the team's schedule.`, choices: [], nothing: true };
  }

  const pool = all.filter((g) => ofKind(g) && fits(g));
  // Nothing dated fits: a game with no date yet, by its round or words.
  if (!ref.dayISO && !pool.length && (ref.words.length || ref.whole.length || ref.round)) {
    const u = undated.filter((g) => ofKind(g) && fits(g));
    if (u.length === 1) return one(u[0]);
    if (u.length > 1) return { error: `That could be ${u.length} things: ${named(u)}. Which one?`, choices: choicesOf(u), groups: u };
  }

  // The ones the named players are asked about (a guest within their dates,
  // a player in that competition's squad); if none is, all of them.
  const players = (doc?.players || []).filter((p) => p && (playerIds || []).includes(p.id));
  const theirs = (g) => players.some((p) => activeOn(p, g.dateISO || todayISO) && (g.kind !== "game" || g.games.some((f) => inSquad(doc, f, p.id))));
  const forPlayers = (list) => (players.length && list.some(theirs) ? list.filter(theirs) : list);

  let picked;
  if (ref.dayISO) picked = pool.filter((g) => g.dateISO === ref.dayISO);
  else if (ref.rel === "last") {
    const past = forPlayers(pool.filter((g) => hasStarted(g, todayISO, nowHHMM)));
    const day = past.length ? past[past.length - 1].dateISO : null;
    picked = past.filter((g) => g.dateISO === day);
  } else if (ref.rel === "next" || !ref.words.length && !ref.whole.length && !ref.round) {
    const next = forPlayers(pool.filter((g) => isUpcoming(g, todayISO, nowHHMM)));
    const day = next.length ? next[0].dateISO : null;
    picked = next.filter((g) => g.dateISO === day);
  } else {
    // Named by opponent, title or round alone: the next one, else the latest.
    // A round whose two sides play on different days fits twice, so it asks.
    const next = pool.filter((g) => isUpcoming(g, todayISO, nowHHMM));
    const past = pool.filter((g) => !isUpcoming(g, todayISO, nowHHMM));
    const first = next.length ? next[0] : past.length ? past[past.length - 1] : null;
    picked = first ? [first, ...pool.filter((g) => splitRound(doc, first, g))] : [];
  }

  const started = startedToday(ref, pool, picked, { todayISO, nowHHMM, forPlayers });
  if (started) {
    const { today, next } = started;
    const done = today.every((g) => g.endTime && g.endTime <= nowHHMM) ? "finished" : "started";
    return {
      error: `${named(today)} ${today.length > 1 ? "have" : "has"} already ${done} today. ${next.length ? `Do you mean today's, or the next one: ${named(next)}?` : "Is that the one you mean?"}`,
      choices: choicesOf([...today, ...next])
    };
  }

  if (!picked.length) {
    const when = ref.dayISO ? ` on ${fmtDay(ref.dayISO, todayISO)}` : ref.rel === "last" ? " before now" : ref.rel === "next" ? " coming up" : "";
    const at = ref.times.length ? ` at ${speakTime(ref.times[0])}` : "";
    return { error: `There's no ${what}${wordsSaid}${at}${when} on the team's schedule.`, choices: [], nothing: true };
  }
  if (picked.length === 1) return one(picked[0]);
  const oneDay = picked.every((g) => g.dateISO === picked[0].dateISO);
  return {
    error: `${oneDay ? `${ref.dayISO ? fmtDay(ref.dayISO, todayISO) : "That"} has ${picked.length} things on` : `That could be ${picked.length} things`}: ${named(picked)}. Which one?`,
    choices: choicesOf(picked),
    groups: picked
  };
}

// Said with only a time ("the 8:30 game") or a weekday alone ("training
// Thursday"), something today that has already started, or ended, may be
// what was meant, or the next one: people say it about next week's once
// today's is under way. Rather than take either, findEvent asks. Returns
// { today, next } (today's that have started; the next ones after them),
// or null when there's nothing to ask.
function startedToday(ref, pool, picked, { todayISO, nowHHMM, forPlayers }) {
  if (ref.rel) return null;
  const byWeekday = ref.weekday != null && ref.dayISO === todayISO;
  const byTime = !ref.dayISO && ref.times.length > 0;
  if (!byWeekday && !byTime) return null;
  const begun = (g) => g.dateISO === todayISO && (byTime
    ? timesOf(g).some((x) => ref.times.includes(x) && x <= nowHHMM)
    : hasStarted(g, todayISO, nowHHMM));
  // By weekday, today's one event (several today are a question already).
  const today = (byWeekday ? (picked.length === 1 ? picked : []) : forPlayers(pool)).filter(begun);
  if (!today.length) return null;
  const later = forPlayers(pool.filter((g) => !today.includes(g) && (byWeekday
    ? g.dateISO > todayISO && weekdayOf(g.dateISO) === ref.weekday
    : isUpcoming(g, todayISO, nowHHMM))));
  return { today, next: later.filter((g) => g.dateISO === later[0]?.dateISO) };
}

// One game out of a group, for what is per game (a duty, a result, a
// lineup): a paired round needs its side ("McKay", or the kick-off "8:30"),
// a carnival its opponent or time. Returns { game } or { error, choices }.
export function pickGame(doc, group, side, todayISO) {
  if (!group) return { error: "No game named.", choices: [] };
  const games = group.games || [];
  if (!games.length) return { error: `${groupName(doc, group, todayISO)} has no games on the schedule yet.`, choices: [] };
  if (games.length === 1) return { game: games[0] };
  if (fold(side)) {
    const hits = sideHits(games, side);
    if (hits.length === 1) return { game: hits[0] };
  }
  const name = (f) => `${f.side ? f.side + " " : ""}vs ${f.opponent || "TBC"}${f.time ? " at " + speakTime(f.time) : ""}`;
  return {
    // A round with no date yet is named by its round, not "date to be confirmed".
    error: `${isISODate(group.dateISO) ? fmtDay(group.dateISO, todayISO) : `${roundLabel(games[0]) || "That round"} (date to be confirmed)`} has ${games.length} games: ${games.map(name).join(" and ")}. Which one? Say the ${games[0].side ? "side" : "opponent"} or the kick-off time.`,
    choices: games.map((f) => ({ name: name(f), ref: gameRef(f) }))
  };
}

// Whether `side` names this game of a pair or a carnival: its side, opponent,
// pitch or ground ("McKain", "the Hawks", "Field 2"), or its kick-off ("9:30",
// "9am", read as the finder reads a time). A time and words together must
// both fit: "McKain 8:30" fits no game when McKain kick off at 9:30. A
// possessive is its name ("McKay's", folded to "mckays"). A number alone
// from 1 to 12 ("9") fits no game: it may be the 9 o'clock kick-off as much
// as Field 9, so the caller asks.
export function sideFits(f, side) {
  const clock = readTimes(side);
  if (clock.times.length && !clock.times.includes(f.time)) return false;
  const words = fold(clock.rest).split(" ").filter((w) => w && !STOP.has(w) && w !== "side");
  if (!clock.times.length && words.length === 1 && /^\d+$/.test(words[0]) && Number(words[0]) >= 1 && Number(words[0]) <= 12) return false;
  const hay = ` ${fold(`${f.side || ""} ${f.opponent || ""} ${f.pitch || ""} ${f.venue || ""}`)} `;
  return (clock.times.length > 0 || words.length > 0) && words.every((w) => hasWord(hay, w));
}

// The games `side` names, out of a pair or a carnival's. A side's own label,
// said whole ("A", "the A side", "McKay's"), names its game before any other
// reading: "A" is a stop word, and "B" is the start of "Bulls".
export function sideHits(games, side) {
  const said = fold(side).replace(/^the /, "").replace(/ side$/, "");
  const own = games.filter((f) => f.side && (said === fold(f.side) || said === `${fold(f.side)}s`));
  return own.length ? own : games.filter((f) => sideFits(f, side));
}

// The game a group means for a reply: the first game of a pair (the route
// copies a reply to its twin, also when the twin is on another day: see
// `alsoCovers`), or the session's day.
export const replyTarget = (group) => (group.kind === "game"
  ? { kind: "game", id: group.games[0].id }
  : { kind: "session", id: group.s.id, occ: group.occ });

// Is a player asked about this event? Not a guest outside their dates, not a
// player left out of a competition's squad, nobody for a cancelled game.
// Returns null when they are, else why not (a sentence).
export function notAskedWhy(doc, group, p, todayISO) {
  const name = String(p?.name || "They").trim();
  if (!activeOn(p, group.dateISO || todayISO)) {
    const until = p.untilISO && group.dateISO > p.untilISO ? `their guest dates end ${fmtDay(p.untilISO, todayISO)}` : p.fromISO ? `their guest dates start ${fmtDay(p.fromISO, todayISO)}` : "they're a guest outside their dates";
    return `${name} isn't playing then: ${until}.`;
  }
  if (group.kind === "game") {
    if (group.games.every((f) => f.status === "cancelled")) return "That game is cancelled.";
    if (group.games.every((f) => f.status === "played")) return "That game has been played.";
    if (!group.games.some((f) => inSquad(doc, f, p.id))) return `${name} isn't in the squad for ${group.games[0].compName || "that competition"}, so there's no reply to give.`;
  }
  return null;
}

// ---- Players ----------------------------------------------------------------

// The person's children, never the person themselves, though a parent who
// plays is on their own family record (selfIds), as the site tells them
// apart (lib/hats.js kidNames). "Us" and "my family" include them.
const KID_WORDS = /^(my kids?|my children|my child|the kids|kids|both( kids)?|all of them|all my kids|both of them)$/;
const FAMILY_WORDS = /^(all|everyone in my family|my family|the family|us|we|all of us)$/;
const SELF_WORDS = /^(me|myself|i)$/;

// Finds players on a team by what the person said. `players` is the team's
// list; `own` the ids this login answers for (empty for a coach on someone
// else's child). One string may name several: "Sam and Ava", "Sam, Mia".
// Returns { players: [...] } or { error, choices }.
export function findPlayers(players, text, { own = [], selfIds = [], onlyOwn = false } = {}) {
  const list = (players || []).filter((p) => p && p.id);
  const pool = onlyOwn ? list.filter((p) => own.includes(p.id)) : list;
  const raw = String(text || "").trim();
  if (!raw) {
    if (own.length === 1) return { players: list.filter((p) => p.id === own[0]) };
    return { error: own.length ? `Which player? ${namesOf(list.filter((p) => own.includes(p.id)))}.` : "Which player?", choices: list.filter((p) => own.includes(p.id)).map((p) => p.name) };
  }
  const whole = fold(raw);
  if (SELF_WORDS.test(whole)) {
    const me = list.filter((p) => selfIds.includes(p.id));
    return me.length ? { players: me } : { error: "This login isn't a player on that team, so \"me\" doesn't name anyone. Say the player's name.", choices: [] };
  }
  if (KID_WORDS.test(whole) || FAMILY_WORDS.test(whole)) {
    const fam = list.filter((p) => own.includes(p.id) && (FAMILY_WORDS.test(whole) || !selfIds.includes(p.id)));
    return fam.length ? { players: fam } : { error: "This login has no children on that team. Say the player's name.", choices: [] };
  }
  const parts = raw.split(/\s*(?:,|&|\band\b|\bplus\b)\s*/i).map((s) => s.trim()).filter(Boolean);
  const found = [];
  for (const part of parts) {
    const hit = matchOne(pool, part, own);
    if (hit.error) {
      if (onlyOwn && !matchOne(list, part, own).error) {
        return { error: `You can only answer for your own ${own.length > 1 ? "children" : "child"} on that team: ${namesOf(list.filter((p) => own.includes(p.id)))}.`, choices: [] };
      }
      return hit;
    }
    if (!found.includes(hit.player)) found.push(hit.player);
  }
  return { players: found };
}

const namesOf = (ps) => ps.map((p) => p.name).join(", ") || "nobody";

// The names to choose between in a question, each one that reads back as
// that player: the full name, and for two with the same name the shirt
// number ("Thomas #7"), else a ref ("Thomas (player:k1)").
function choiceNames(ps) {
  const full = (p) => playerFullName(p) || String(p.name || p.id);
  return ps.map((p) => {
    const same = ps.filter((q) => full(q) === full(p));
    if (same.length === 1) return full(p);
    const n = Number(p.number);
    return n > 0 && same.filter((q) => Number(q.number) === n).length === 1 ? `${full(p)} #${n}` : `${full(p)} (player:${p.id})`;
  });
}
const askWhich = (text, ps) => {
  const names = choiceNames(ps);
  return { error: `"${text}" could be ${names.join(" or ")}. Which one?`, choices: names };
};

function matchOne(list, text, own) {
  const t = fold(text);
  const exactId = list.find((p) => p.id === text);
  if (exactId) return { player: exactId };
  // A choice from an earlier question, told apart from a player of the same
  // name by its ref ("Thomas (player:k1)") or shirt number ("Thomas #7").
  const ref = /\bplayer:([A-Za-z0-9_-]+)/.exec(String(text));
  if (ref) {
    const p = list.find((x) => x.id === ref[1]);
    return p ? { player: p } : { error: `There's no player "${text}" on the team.`, choices: [] };
  }
  const numbered = /^(.*?[^\s(#])\s*\(?#\s*(\d{1,3})\)?$/.exec(String(text).trim());
  if (numbered) {
    const r = matchOne(list.filter((p) => Number(p.number) === Number(numbered[2])), numbered[1], own);
    return r.error ? { error: `Nobody called "${numbered[1]}" wears ${numbered[2]}.`, choices: [] } : r;
  }
  const num = /^(?:#|no |number |num )\s*(\d{1,3})$/.exec(t) || /^#(\d{1,3})$/.exec(String(text).trim());
  if (num) {
    const n = Number(num[1]);
    const hits = list.filter((p) => Number(p.number) === n);
    if (hits.length === 1) return { player: hits[0] };
    return { error: hits.length ? `More than one player wears ${n}: ${namesOf(hits)}.` : `Nobody on the team wears number ${n}.`, choices: choiceNames(hits) };
  }
  const tests = [
    (p) => fold(p.name) === t || fold(playerFullName(p)) === t,
    (p) => fold(`${p.name} ${p.surname || ""}`).startsWith(t + " ") || fold(playerFullName(p)).startsWith(t + " "),
    (p) => fold(p.name).split(" ")[0] === t.split(" ")[0] && (t.split(" ").length === 1 || fold(p.surname || p.name.split(" ").slice(1).join(" ")).startsWith(t.split(" ").slice(1).join(" "))),
    (p) => fold(p.surname) === t
  ];
  for (const [i, test] of tests.entries()) {
    let hits = list.filter(test);
    // Two of the same name: the person's own child is the one they mean.
    if (hits.length > 1 && own.length) { const mine = hits.filter((p) => own.includes(p.id)); if (mine.length === 1) hits = mine; }
    // The person's own children that fit less closely: they may mean their
    // own ("Thomas" for Thomas K., when their own is Sam Thomas).
    const alsoMine = list.filter((p) => own.includes(p.id) && !hits.includes(p) && tests.slice(i + 1).some((later) => later(p)));
    if (hits.length === 1) {
      // Their exact name ("Tom Ng", "Jack Smith") is that child, even when
      // their own child's surname starts the same (Tom Nguyen, Jack
      // Smithers). A looser fit on another child asks rather than picks.
      if (i === 0 || own.includes(hits[0].id) || !alsoMine.length) return { player: hits[0] };
      return askWhich(text, [hits[0], ...alsoMine]);
    }
    // Several fit as closely: a question, with their own child among the
    // choices when it fits too.
    if (hits.length > 1) return askWhich(text, [...hits, ...alsoMine]);
  }
  return { error: `There's no player called "${text}" on the team.`, choices: [] };
}
