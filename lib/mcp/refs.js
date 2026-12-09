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
import { occurrences, carnivalOf, carnivalFixtures, twinOf, teamSides, roundLabel, competitionOf, activeOn, inSquad, playerFullName } from "@/lib/dashboardData";
import { teamSeason } from "@/lib/teamSetup";
import { findDay, findOneDay, findRange, awayFrom, isBareWeekday, fmtDay, speakTime, isISODate, weekdayOf, addDaysISO, daysBetween, DAY_NAMES } from "@/lib/mcp/when";

// Apostrophes, and the letters that stand for one in names ("ʻOfa",
// "Taniaʼ"): left out, as a person typing the name may leave them.
const APOSTROPHES = /[‘’'ʻʼʽ]/g;
// Marks that sit on a letter and are often left out when typing: accents
// (é, ё, ά), Arabic hamza, madda and harakat (أحمد is احمد), Hebrew
// points, the Indic nukta. Not the vowel signs some alphabets write words
// with (मीना isn't मनु), nor kana's voicing marks (が isn't か).
const ACCENTS = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u093c\u09bc\u0a3c\u0abc\u0b3c\u0cbc]/g;
// Letters with no accent to take off ("Đức", "Łukasz", "Søren") are their
// plain letter, as a person types them, never dropped.
const PLAIN_LETTERS = { "đ": "d", "ð": "d", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "ı": "i", "þ": "th" };
export const fold = (s) => String(s || "").toLowerCase().replace(/[đðłøæœßıþ]/g, (c) => PLAIN_LETTERS[c]).normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(APOSTROPHES, "").replace(/[^a-z0-9#]+/g, " ").trim();
// Words as written, only their case and spacing evened out: "José" isn't
// "Jose", nor "Sam 王" "Sam".
export const asTyped = (s) => String(s || "").normalize("NFC").toLowerCase().replace(APOSTROPHES, "").replace(/[^\p{L}\p{M}\p{N}#]+/gu, " ").trim();
// fold() for every script: accents and punctuation off, letters of any
// alphabet kept ("Алёна К." is "алена к", "Ελένη" "ελενη", "Sam 王" "sam 王").
export const deepFold = (s) => String(s || "").toLowerCase().replace(/[đðłøæœßıþ]/g, (c) => PLAIN_LETTERS[c]).normalize("NFKD").replace(ACCENTS, "").normalize("NFC").replace(APOSTROPHES, "").replace(/[^\p{L}\p{M}\p{N}#]+/gu, " ").trim();
// A name with its accents off, as someone may type it back ("Zoë K." is
// "Zoe K."); case and punctuation kept.
export const unmarked = (s) => String(s || "").normalize("NFKD").replace(ACCENTS, "").replace(/[đðłøæœßıþ]/gi, (c) => (c === c.toLowerCase() ? PLAIN_LETTERS[c] : PLAIN_LETTERS[c.toLowerCase()].toUpperCase())).normalize("NFC");
// Whether a name was typed with accents its fold takes off ("José", "Zoë"):
// written so, it is the player written so. Typed plain ("Jose"), it may be
// either.
export const typedMarked = (text) => asTyped(text) !== deepFold(text);
// Whether words have anything in them the finder can read: a letter or a
// digit once folded ("sábado" has; "星期六", "⚽" and "-" haven't).
export const readable = (s) => /[a-z0-9]/.test(fold(s));

// Whether folded words (`hay`, with a space at each end) have the word `w`.
// A word may be the start of one ("rov" for Rovers), but a number is a whole
// number ("1" isn't the start of "10", though it is of "1A"), and so is one
// that ends a name ("wolves 2" isn't "Wolves 21"). A possessive is its name
// ("mckays" for McKay).
function hasWord(hay, w) {
  if (/\d$/.test(w)) return new RegExp(` ${w}(?!\\d)`).test(hay);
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
// Whether a group of games is from a later round than another's of the same
// draw. Round numbers order only one draw's games (every competition has
// its own Round 1), and a game with no round is never known to be later.
const roundNo = (g) => (g.kind === "game" && Number(g.games[0]?.round) > 0 ? Number(g.games[0].round) : 0);
const laterRound = (a, b) => roundNo(a) > 0 && roundNo(b) > 0 && (a.games[0].comp || "") === (b.games[0].comp || "") && roundNo(a) > roundNo(b);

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
export function undatedGroups(doc, clock = null) {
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
// One game of a pair or a carnival, named with its round or its carnival:
// "Round 9, McKain vs Lions, Sat 12 Dec 9:30am".
export const gameName = (doc, g, f, todayISO) => [
  g.kind === "session" ? String(g.s.title || "").trim() || "Carnival" : roundLabel(f),
  `${f.side ? f.side + " " : ""}vs ${f.opponent || "TBC"}`,
  `${fmtDay(g.dateISO, todayISO)}${f.time ? " " + speakTime(f.time) : ""}`
].filter(Boolean).join(", ");
// A round's two games on one day have a ref of their own ("round:f4"): it
// was once the first game's, so the round's ref, sent to set_duty from a
// schedule, took McKay's duty without asking which side.
export const groupRef = (g) => (g.kind === "session" ? `session:${g.s.id}@${g.occ}` : g.games.length > 1 ? `round:${g.games[0].id}` : `game:${g.games[0].id}`);
export const gameRef = (f) => `game:${f.id}`;

const KIND_WORDS = [
  [/\b(games?|match(es)?|fixtures?)\b/, "game"],
  [/\b(trainings?|practices?|sessions?)\b/, "training"],
  [/\bcarnivals?\b/, "carnival"],
  [/\bevents?\b/, "event"]
];
const isKindWord = (w) => KIND_WORDS.some(([re]) => re.test(w));
// Parts of the day, by the start time they cover: before noon the
// morning, noon to 6pm the afternoon (or arvo), from 5pm the evening (or
// night). The two overlap: in Brisbane a 5:30pm after-school training is
// "this arvo" as much as "this evening", and ending the arvo at 5pm once
// turned "this afternoon" into a question. "Tonight" is a day
// (lib/mcp/when.js), not a part of one.
const PARTS = { morning: "morning", afternoon: "afternoon", arvo: "afternoon", evening: "evening", night: "evening" };
const IN_PART = { morning: (t) => t < "12:00", afternoon: (t) => t >= "12:00" && t < "18:00", evening: (t) => t >= "17:00" };
// "Kick-off", "kick off" or "kickoff" said with a time (folded words): it
// says the time is when a game starts, and names nothing.
const KICK_OFF = /\bkick ?offs?\b/g;
const withoutKickOff = (folded, times) => (times.length ? fold(folded.replace(KICK_OFF, " ")) : folded);
// Words that name nothing on the schedule: "his game", "footy training"
// once answered that no game matched "his" or "footy".
const STOP = new Set(["his", "her", "their", "your", "footy", "soccer", "football", "the", "a", "an", "and", "vs", "v", "versus", "against", "playing", "on", "at", "this", "that", "for", "our", "my", "us", "we", "is", "in", "of", "one", "s", "game", "games", "match", "training", "event", "please", "it", "up", "coming", "upcoming", "next", "last", "previous", "latest", "most", "recent", "just", "played", "today", "s"]);

// Who a game is against: the words straight after "vs", "v", "versus",
// "against" or "playing", up to a comma, a bracket, the next "vs" or a word
// that starts something else ("vs Oxley at Perry Park", "vs Oxley on
// Saturday"). They name the other club, never a ground or a training's
// place (byWords). Each as said, for a question to quote. The name also
// ends, after its first word, where a ground or pitch on the schedule starts
// (`place(prev, w)`: a word of one that no name there holds, not said as
// part of the same ground's name as the word before it): "vs Rovers Perry
// Park" and "vs Rovers Field 9" are against Rovers, and once asked about
// "Rovers Perry Park". Its first word always stays ("vs Oxley" is a club's
// name), and so does a name said as a ground's ("vs Sun Valley" beside Sun
// Valley Oval is against Sun Valley, not "Sun").
const VS = /\b(?:vs|v|versus|against|playing)\b\.?([^,;()[\]]*?)(?=[,;()[\]]|\b(?:vs|v|versus|against|playing)\b|$)/gi;
const NOT_WHO = /\b(?:at|on|in|from|for|with|and|this|next|last)\b/i;
const whoSaid = (raw, place = () => false) => [...String(raw).matchAll(VS)].map((m) => {
  const said = m[1].split(NOT_WHO)[0].trim().split(/\s+/);
  const end = said.findIndex((w, i) => i > 0 && place(fold(said[i - 1]).split(" ").pop(), fold(w).split(" ")[0]));
  return (end > 0 ? said.slice(0, end) : said).join(" ");
}).filter((s) => fold(s));
// The words just before a title's vs-word, back to a comma, a colon, a
// bracket, a spaced dash or a word that starts something else, and at most
// the last two of them: "Parents" of "Parents vs Kids", "kids" of
// "Christmas break-up: kids v parents at Lions Park". Never the whole
// title: "Grading day v Hawks and Bulls" isn't against Bulls, and the
// "Lions Club Christmas BBQ – kids v parents" isn't against Lions (it once
// took the reply for "vs Lions" with no Lions game on the schedule).
// A bare "&" isn't a word of the name: "Mums & Dads v Kids" is "Mums Dads",
// not "& Dads" (it once asked about "kids vs mums").
const whoBefore = (raw) => [...String(raw).matchAll(/([^,;:()[\]]*?)\s*\b(?:vs|v|versus|against|playing)\b/gi)]
  .map((m) => m[1].split(NOT_WHO).pop().split(/\s[–—-]\s/).pop().trim().split(/\s+/).filter((w) => fold(w)).slice(-2).join(" ")).filter((s) => fold(s));
// Parts of the day, which say when, not whose name.
const DAY_PARTS = /^(?:morning|afternoon|evening|arvo|night|tonight)$/;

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
    let depth = 0, end = -1;
    for (let i = at; i < s.length; i++) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")" && --depth === 0) { end = i + 1; break; }
    }
    // With none, the note goes up to a ref after it (cut to the end, the ref
    // went too, and the words left were read as some other event); with no
    // ref after it, to the end: its other game's day is no part of the event.
    if (end < 0) {
      const r = s.slice(at).search(/\(\s*ref\b|(?:^|[^A-Za-z0-9_:@-])(?:game|session|round):/i);
      end = r > 0 ? at + r : s.length;
    }
    s = `${s.slice(0, at)} ${s.slice(end)}`;
  }
  const tbc = /\bdate to be confirmed\b/gi;
  return { text: s.replace(tbc, " ").trim(), undated: tbc.test(s) };
}

// The words that name a day, each as said: "Sun Valley Sunday" has two.
function dayWordsIn(text, todayISO) {
  const out = [];
  for (let d = findDay(text, todayISO); d && !d.error && out.length < 6; d = findDay(d.rest, todayISO)) out.push(d.matched.trim());
  return out;
}

// A ref as the tools print them, anywhere in the words: "game:f2",
// "session:t@2026-12-24", "(ref game:f2)". Also in quote marks or
// backticks, as a read-back prints it (call again with event "game:f2"), with
// a capital ("Game:f2"), or with a space after the colon when what follows
// has a digit, as an id does ("game: f2", never "game: Saturday"): copied
// that way, it once answered "There's no game matching f1". Not a time
// after the space: "Saturday game: 9am" is the 9am game, and read as a ref
// it once answered that game "9am" had gone. An id keeps its letter case:
// a team's document holds ids as they were made, so two may differ only by
// case, and a near miss is asked about (findEvent), never taken.
// Refs joined by a comma, semicolon, slash, plus or ampersand with no space
// ("game:f1,game:k1") are each a ref too: read as one, the first once saved
// and the second was dropped without a word.
const NOT_TIME = /(?:\s+(?=[A-Za-z_-]*\d)(?!\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]\.?m\b\.?|o'?clock\b|(?=[\s).,;"'”’`\]|/+&]|$))))?/.source;
const HANDLE_SRC = `(?:^|[\\s("'“‘\`,;|/+&\\[])(game|session|round):${NOT_TIME}([A-Za-z0-9_-]+)(?:@(\\d{4}-\\d{2}-\\d{2}))?(?=[\\s).,;"'”’\`\\]|/+&]|$)`;
const HANDLE = new RegExp(HANDLE_SRC, "i");
// For counting refs, any that starts a word: "game:f1/game:k1" or
// "game:f1>game:k1" names two events, whatever joins them.
const LOOSE_SRC = `(?:^|[^A-Za-z0-9_:@-])(game|session|round):${NOT_TIME}([A-Za-z0-9_-]+)(?:@(\\d{4}-\\d{2}-\\d{2}))?`;
// The ref in the words, or null: { kind, id, occ, rest } (`rest`: the
// words beside it).
export function refIn(text) {
  const raw = String(text || "");
  const m = HANDLE.exec(raw);
  return m ? { kind: m[1].toLowerCase(), id: m[2], occ: m[3] || null, rest: `${raw.slice(0, m.index)} ${raw.slice(m.index + m[0].length)}`.trim() } : null;
}
// Every ref in the words, each once, as the tools print them ("game:f1").
// More than one names more than one event: "game:f1 and game:f2" once saved
// the first and dropped the second without a word.
export const refsIn = (text) => [...new Set([...String(text || "").matchAll(new RegExp(LOOSE_SRC, "gi"))]
  .map((m) => `${m[1].toLowerCase()}:${m[2]}${m[3] ? `@${m[3]}` : ""}`))];

// A weekday's short form that doesn't start a written date ("Sun" of "Sun
// Valley", not "Sat" of "Sat 23 Jan").
const SHORT_WEEKDAY = /\b(?:sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)\b(?!\.?,?\s*(?:the\s+)?\d)/gi;
const WEEKDAY_WORDS = "sunday|sun|monday|mon|tuesday|tues|tue|wednesday|weds|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat";

// The date with day of the month `dom` nearest today, a month either way
// (the later one when two are as near), or null. For a change (`ahead`),
// the next one from today: a change is almost always for one still to come,
// and "the 9th" said on the 10th once named the 9th just gone, never the
// game on the 9th of next month.
function nearestDom(dom, todayISO, ahead = false) {
  const y = Number(todayISO.slice(0, 4)), m = Number(todayISO.slice(5, 7));
  const near = (ahead ? [0, 1, 2] : [-1, 0, 1]).map((k) => { const mm = ((m - 1 + k + 12) % 12) + 1, yy = y + (m + k > 12 ? 1 : m + k < 1 ? -1 : 0); return `${yy}-${String(mm).padStart(2, "0")}-${String(dom).padStart(2, "0")}`; })
    .filter((iso) => isISODate(iso) && (!ahead || iso >= todayISO))
    .sort((a, b) => (ahead ? a.localeCompare(b) : Math.abs(daysBetween(todayISO, a)) - Math.abs(daysBetween(todayISO, b)) || b.localeCompare(a)));
  return near[0] || null;
}

// Days said the way people say them that findDay leaves alone, as the
// dates they are, so the finder reads them rather than answering that
// nothing matches "19th" or "week": "the 19th" (the nearest 19th),
// "Friday week" (the Friday after the coming one), "Saturday next week"
// (that week's Saturday), and "this week", "next week", "this weekend" or
// "next weekend" alone (its days, `week`, for byWords to pick among), and
// a time away ("in 3 days", "in two weeks": lib/mcp/when.js awayFrom). A
// change named so, as by any words, is read back with its ref. Also a
// possessive part of the day ("Sunday arvo's match") as the part. Returns
// { text, week? }, or { error } for a date said with a week it isn't in.
function spokenDays(said, todayISO, ahead = false) {
  let text = String(said || "").replace(/\b(morning|afternoon|arvo|evening|night)['’‘]s\b/gi, "$1");
  text = text.replace(new RegExp(`\\b(${WEEKDAY_WORDS})\\s+week(?:['’]s)?(?![\\w'’])`, "gi"), (all, wd) => {
    const d = findDay(wd, todayISO);
    return d?.iso ? ` ${addDaysISO(d.iso, 7)} ` : all;
  });
  if (!findDay(text, todayISO)) {
    // Only with "the": "vs 5th Brigade" is a club's name.
    text = text.replace(/\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b/i, (all, dom) => { const iso = nearestDom(Number(dom), todayISO, ahead); return iso ? ` ${iso} ` : all; });
  }
  // "In 3 days" is that date; "in two weeks" or "a week away", that week
  // (lib/mcp/when.js awayFrom): one event then, never a span from today.
  const away = awayFrom(text, todayISO);
  const cutAway = away ? `${text.slice(0, away.index)} ${text.slice(away.index + away.matched.length)}` : text;
  if (away?.iso) return { text: `${cutAway} ${away.iso}` };
  const wk = away ? { 0: away.matched, index: away.index } : /\b(this|next)\s+(week|weekend)(?:['’]s)?(?![\w'’])/i.exec(text);
  if (!wk) return { text };
  const week = away ? away.week : findRange(`${wk[1]} ${wk[2]}`, todayISO);
  const rest = `${text.slice(0, wk.index)} ${text.slice(wk.index + wk[0].length)}`;
  const day = findOneDay(rest, todayISO);
  if (!day || day.error) return { text: rest, week };
  // A weekday's name alone is that week's ("Saturday next week"); a short
  // form may be a name's word ("vs Sun Valley next week"), so it stays as
  // said. A date has to be in the week.
  if (day.weekday != null && SHORT_DAY.test(fold(day.matched).replace(/^on /, ""))) return { text: rest };
  if (day.weekday != null) return { text: `${day.rest} ${addDaysISO(week.from, (day.weekday - weekdayOf(week.from) + 7) % 7)}` };
  if (day.iso >= week.from && day.iso <= week.to) return { text: rest };
  return { error: `"${wk[0]}" is ${fmtDay(week.from, todayISO)} to ${fmtDay(week.to, todayISO)}, and ${fmtDay(day.iso, todayISO)} isn't in it. Which day is it?` };
}

const NEXT_DAY = /\bnext\s+(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/i;
// The day said beside a ref, which has to agree with it (findEvent). In the
// event's own words only a weekday's full name or a written date is a day:
// a short form there is a word of the name printed with the ref, as "Sun"
// of "Round 13 vs Sun Valley (game:f6)", which once asked whether that
// Saturday game was on a Sunday. One that starts a written date ("Sat 23
// Jan") is still part of that date. The `date` given apart only says a day,
// so any day there counts: "Fri" there was once read as no day at all, and
// a session's ref took Thursday's training.
function besideRef(text, date, todayISO) {
  const cut = (s) => { const h = HANDLE.exec(s); return h ? `${s.slice(0, h.index)} ${s.slice(h.index + h[0].length)}` : s; };
  const ev = cut(plainName(text).text).replace(SHORT_WEEKDAY, " ");
  const dt = HANDLE.test(date) ? cut(plainName(date).text).replace(SHORT_WEEKDAY, " ") : plainName(date).text;
  const beside = findOneDay(`${ev} ${dt}`, todayISO);
  // A printed name beside it may hold a weekday word ("vs Sunday Rovers,
  // Sat 2 Jan"): its date is the day that has to agree with the ref.
  return beside?.retry && beside.retry.weekday == null ? beside.retry : beside;
}

// Reads an event reference: `text` is the event's words, `date` its day
// when given apart (findEvent's `event` and `date`). Returns { kind, rel,
// dayISO, weekday, words, whole, round, times, ask, undated, today,
// numbers, alts? }, or for a ref { handle, dayISO, weekday }, or { error }
// when it names a day that doesn't add up ("Fri 19 Dec" when the 19th is a
// Saturday, or "Saturday's game" with a date that's a Thursday). `whole`:
// weekday words that may be part of a name ("Sun" in "vs Sun Valley" beside
// Sat 19 Dec), to match as whole words; `ask`: the question to put when,
// with them read as words, nothing matches. `alts`: the other readings of
// weekday words that may be a name's, for findEvent to try too: with "vs Sun
// Valley" and `date` "Saturday" either word may be the day, and "the Sun
// Valley game" may name no day at all (`nameWeekday`: the weekday that word
// would have named). `today`: the day was named only by "today" or
// "tonight" (not "today's"), which, like a weekday alone, may mean the next
// one once today's has begun (startedToday). `numbers`: each number said on
// its own, with the words either side, for findEvent to tell a side's or a
// name's number ("White 2", "Wolves 2") from one that could be a round, a
// ground or a kick-off ("game 9"). findEvent passes what the schedule
// says: `place(prev, w)`, whether a word starts a ground's or pitch's name
// after the word before it (whoSaid), and `tied(iso, w, pairs)`, whether
// an event that day holds a weekday word with a word said beside it
// ("Saturday Carnival").
export function readEventRef(text, todayISO, date = "", { place = () => false, tied = () => false, ahead = false } = {}) {
  // Days said as people say them ("the 19th", "Friday week", "training
  // next week") are read as the dates they are first (spokenDays).
  const spoken = [spokenDays(text, todayISO, ahead), spokenDays(date, todayISO, ahead)];
  const wrong = spoken.find((x) => x.error);
  if (wrong) return { error: wrong.error };
  const week = spoken[0].week || spoken[1].week || null;
  [text, date] = spoken.map((x) => x.text.trim());
  const { text: raw, undated } = plainName([text, date].filter(Boolean).join(" "));
  // A ref from another answer names exactly one thing, even with "game" in
  // front of it, a date beside it (the tools add both) or in brackets as a
  // question prints it ("(ref game:f2)"). A date there may only agree with
  // it: findEvent checks, rather than pick one of the two.
  // Two refs name two events: neither is taken.
  const many = refsIn(raw);
  if (many.length > 1) return { error: `That names more than one event (${many.join(", ")}). Name one at a time: each ref in a reply or change of its own.` };
  const handle = HANDLE.exec(raw);
  if (handle) {
    const beside = besideRef(text, date, todayISO);
    if (beside?.error) return { error: beside.error };
    // "Next Saturday" kept beside the ref the read-back offered for the
    // Saturday after (its other reading) agrees with either: it once asked
    // "Which day is it?" of a person who had just said.
    const next = NEXT_DAY.exec(`${text} ${date}`);
    const alsoISO = next && beside?.iso && !beside.weekday && weekdayOf(todayISO) !== weekdayOf(beside.iso) ? addDaysISO(beside.iso, 7) : null;
    const rest = `${raw.slice(0, handle.index)} ${raw.slice(handle.index + handle[0].length)}`;
    return { handle: { kind: handle[1].toLowerCase(), id: handle[2], occ: handle[3] || null }, dayISO: beside?.iso || null, weekday: beside?.weekday ?? null, rest, ...(week ? { week } : {}), ...(alsoISO ? { alsoISO } : {}) };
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
  let days = day?.retry ? day.retries || [day.retry] : [day];
  const dayWords = day && !day.error ? dayWordsIn(raw, todayISO) : [];
  // One weekday word alone may be a name's ("the Sun Valley game"): also
  // read with no day and that word as a word. Only when it's the one word
  // that named a day, in `event`: a weekday given as `date`, or a day said
  // twice ("vs Sun Valley" with `date` "Sunday"), is the day, and reading it
  // away once took the Sun Valley game on another day.
  const dateDay = findDay(date, todayISO);
  if (day && !day.retry && !day.error && isBareWeekday(day.matched) && dayWords.length === 1 && !dateDay) {
    days.push({ iso: null, weekday: null, asWords: [day.matched.trim()], nameWeekday: weekdayOf(day.iso) });
  }
  // A weekday word in `event` on the weekday of `date` ("Sunday League game"
  // on "Sunday", "vs Sun Valley" on "Sunday 10 Jan"), or of another day word
  // in `event` ("vs Sun Valley Sunday"), agrees with that day, but may be a
  // name's word too: read that way only to ask about what it finds ("Do you
  // mean Sunday League, Sun 20 Dec?"), never to take it. Read only as the
  // day, "Sun Valley Sunday" once took Fortitude Valley's game that Sunday,
  // and so did "vs Sun Valley" on "Sunday 10 Jan".
  const firm = day && !day.retry && !day.error;
  const eventDay = dateDay && !dateDay.error && firm ? findDay(String(text || ""), todayISO) : null;
  const twice = !dateDay && firm && dayWords.length > 1 ? dayWords.filter((w, i) => isBareWeekday(w) && dayWords.indexOf(w) === i) : [];
  const beside = eventDay && !eventDay.error && isBareWeekday(eventDay.matched) && weekdayOf(eventDay.iso) === weekdayOf(dateDay.iso);
  const asName = beside ? [eventDay.matched.trim()] : twice;
  // With a date written too ("Thursday training 24/12"), or a `date` that
  // isn't the weekday's own next one, a weekday word is tied to a name only
  // by a word of the name beside it, not by "training": that reading once
  // offered the weekly Thursday Training, on another date. (A `date` that is
  // the weekday's next one may be the assistant's reading of the weekday.)
  const dated = beside ? eventDay.iso !== dateDay.iso : dayWords.some((w) => !isBareWeekday(w));
  for (const w of asName) days.push({ iso: null, weekday: null, asWords: [w], nameWeekday: weekdayOf(day.iso), askOnly: true, ...(dated ? { dated: true } : {}) });
  const today = dayWords.length === 1 && /^(today|tonight)$/i.test(dayWords[0]) && !/\b(?:today|tonight)['’]s\b/i.test(raw);
  // "This Saturday" said on a Saturday is today, as "Saturday" is, and once
  // today's has begun may as well mean next week's (startedToday): it took
  // that morning's game, played hours before, with no question.
  const thisToday = dayWords.length === 1 && /^this\s+/i.test(dayWords[0]) && isBareWeekday(dayWords[0].replace(/^this\s+/i, "")) && days[0]?.iso === todayISO;
  day = days[0];
  if (day?.error) return { error: day.error };
  // A kick-off or start time ("the 8:30 game", "9am training") picks by
  // time, rather than being left as words nothing matches.
  const clock = readTimes(day ? day.rest : raw);
  // A gala day is a carnival. "Kick-off" beside a time only says the time is
  // a game's start ("the 8:30 kick-off Saturday"): matched as a name, it once
  // answered that no game matched "kick off" at 8:30am.
  let t = withoutKickOff(fold(clock.rest), clock.times).replace(/\bgala days?\b/g, "carnival");
  // What sort of event: the first kind said. Words of a game and of
  // training together ("the practice match", "a training game") say
  // neither: they are a name's ("Oxley v U8 White practice match"), so they
  // stay words to match. Read as "match", "the practice match" once took
  // Saturday's league game.
  const kindsSaid = KIND_WORDS.filter(([re]) => re.test(t)).map(([, k]) => k);
  const mixed = kindsSaid.includes("game") && kindsSaid.includes("training");
  const kind = mixed ? null : kindsSaid[0] || null;
  // The kind words said, for findEvent to try as a title's words when
  // nothing of that kind fits ("the charity match", a session).
  const kindWords = kind ? t.split(" ").filter(isKindWord) : [];
  // A part of the day ("Sunday arvo", "this morning") says when, not whose
  // name: it narrows by start time (inPart). Its word counts only for a
  // title that holds it ("Movie night"). Two parts said stay words.
  // "Tonight" is today's evening, as "this evening" is: read as all of
  // today, it put "out tonight" on that morning's game, even while it was
  // being played.
  const partsSaid = [...new Set([...fold(raw).split(" ").filter((w) => PARTS[w]).map((w) => PARTS[w]), ...(/\btonight/i.test(raw) ? ["evening"] : [])])];
  const part = partsSaid.length === 1 ? partsSaid[0] : null;
  const partWords = part ? [...new Set(fold(raw).split(" ").filter((w) => PARTS[w] === part))] : [];
  let rel = null;
  if (/\b(last|previous|latest|most recent|just played)\b/.test(t)) rel = "last";
  else if (/\b(next|upcoming|coming)\b/.test(t)) rel = "next";
  let round = null;
  const r = /\b(?:round|rd|r)\s*(\d{1,2})\b/.exec(t);
  if (r) { round = Number(r[1]); t = fold(t.replace(r[0], " ")); }
  // A number straight before "games" or "matches" counts them ("the 2 games
  // on Sat 9 Jan"): with a day named, the day says which, so it's neither a
  // word a name must hold nor a number to ask about. With no day ("the 2
  // games") it's still asked about: as a word it would take any game with a
  // 2 in its name.
  if (day?.iso) t = fold(t.replace(/\b\d{1,2}\s+(?=(?:games|matches)\b)/g, " "));
  const words = t.split(" ").filter((w) => w && (mixed ? !STOP.has(w) || isKindWord(w) : !STOP.has(w) && !isKindWord(w)) && !(part && PARTS[w]));
  // A number on its own, unless "field", "pitch", "ground" or "round" says
  // what it is. `prev` only when it's a word to match ("wolves", not "the").
  const tokens = t.split(" ").filter(Boolean);
  const numbers = tokens.flatMap((w, i) => (/^\d{1,2}$/.test(w) && Number(w) >= 1 && !/^(?:fields?|pitch(?:es)?|grounds?|round|rd|r)$/.test(tokens[i - 1] || "")
    ? [{ n: w, prev: words.includes(tokens[i - 1]) ? tokens[i - 1] : "", next: tokens[i + 1] || "" }] : []));
  // For a weekday word that may be a name's, the word with each word said
  // beside it, either way round ("sun valley", "saturday training"): a name
  // that holds one of these is the name said. `nameWith` only with a word to
  // match ("valley"); `tiedTo` with a kind word too ("training"). Beside
  // each time the word is said ("Sun 13 Dec, Sun Valley" says "sun" twice),
  // and a possessive or plural also as its name ("Sun Valley's" holds "sun
  // valley", as the name is written). The weekday word itself is kept as
  // said: "Saturday's training" is that day's.
  const said = fold(raw).split(" ");
  const asWritten = (x) => (x.length > 3 && x.endsWith("s") ? [x, x.slice(0, -1)] : [x]);
  const pairs = (w, ok) => {
    const near = said.flatMap((x, i) => (w && x === w ? [said[i - 1], said[i + 1]] : [])).filter((x) => x && ok(x));
    return [...new Set(near.flatMap(asWritten).flatMap((x) => [`${w} ${x}`, `${x} ${w}`]))];
  };
  const isKind = isKindWord;
  // Whether a word of a name (not a kind of event or a part of the day) is
  // said beside a weekday word, tying the two together ("Sun Valley").
  const besideName = (w) => said.some((x, i) => x === w && [said[i - 1], said[i + 1]].some((y) => y && words.includes(y) && !DAY_PARTS.test(y)));
  // A weekday word that disagrees with the day is read as a name's word only
  // when a name's word is said beside it: "Sat 19 Dec vs Sun Valley". With
  // nothing of a name beside it ("Sun game Sat 19 Dec") it names a second
  // day, and that's the question: read as a word, it once took any game on
  // the 19th with "Sun" in its name, when the Sunday game may be the one meant.
  // Unless an event on the day said holds it with the word beside it, kind
  // and part of the day included: "Saturday Carnival" on Sun 13 Dec, and
  // "Friday Night Futsal" on a Thursday, as the tools print them, once asked
  // which day. (Not "the" or "on": they tie nothing.)
  if (ask) {
    const near = (x) => !STOP.has(x) || isKind(x);
    days = days.filter((d) => (d.asWords || []).some((w) => fold(w).split(" ").some((x) => besideName(x) || tied(d.iso, x, pairs(x, near)))));
    if (!days.length) return { error: ask };
  }
  // The day as said, when it's sure: not a reading of a weekday word that may
  // be a name's, and not a short weekday form said beside a name's word
  // ("Sun Valley"), which may be the name rather than the day (groundOrName).
  // Nor is it when that short form is the event's only day word and `date`
  // is just its weekday or the weekday's next one ("Sun Valley" with "Sunday"
  // or this Sunday's date): that may be the assistant's reading of "Sun".
  const shortOf = (ws) => ws.length === 1 && isBareWeekday(ws[0]) && SHORT_DAY.test(fold(ws[0])) && besideName(fold(ws[0]));
  const shortName = shortOf(dayWords) || (beside && !dated && shortOf(dayWordsIn(String(text || ""), todayISO)));
  const sure = !!firm && !shortName;
  // Who a game is against, in each reading: the words after "vs" that are
  // words to match there (a weekday word read as the day isn't one).
  const who = whoSaid(raw, place);
  const whoWords = [...new Set(who.flatMap((s) => fold(s).split(" ")))];
  const reading = (d) => {
    const whole = fold((d?.asWords || []).join(" ")).split(" ").filter(Boolean);
    const named = (x) => words.includes(x);
    const asName = d?.nameWeekday != null ? { nameWeekday: d.nameWeekday, nameWith: pairs(whole[0], named), tiedTo: pairs(whole[0], d.dated ? named : (x) => named(x) || isKind(x)) } : {};
    const against = whoWords.filter((w) => named(w) || whole.includes(w));
    return { dayISO: d?.iso || null, weekday: d?.weekday ?? (thisToday && d === days[0] ? weekdayOf(todayISO) : null), whole, ...asName, ...(d?.askOnly ? { askOnly: true } : {}), daySure: sure && d === days[0] && !!d?.iso, against };
  };
  // The club's name as said, for a question: its words in any reading. Of the
  // day's words only a short weekday form can be a name's ("Sun Valley"):
  // "vs Hawks Saturday" is against the Hawks, on a Saturday.
  const kept = new Set([...words, ...days.flatMap((d) => fold((d?.asWords || []).join(" ")).split(" ")).filter((w) => SHORT_DAY.test(w))]);
  const againstName = who.map((s) => s.split(/\s+/).filter((x) => kept.has(fold(x))).join(" ")).filter(Boolean).join(" or ");
  const ref = { kind, rel, ...reading(days[0]), words, round, times: clock.times, ask, undated, today, numbers, againstName, part, partWords, kindWords, ...(week && !days[0]?.iso ? { week } : {}) };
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
// Whether an event of another kind than `kinds` may be counted as one by the
// person: a carnival whose games aren't entered yet, for a game (with games,
// it's one already), or a session whose title holds a word of the kind
// ("Charity match vs Wolves" for a game). "This weekend's games" once read
// back one game as the whole weekend, saying nothing of Sunday's carnival.
const TITLE_WORDS = { game: /\b(?:games?|match(?:es)?|fixtures?)\b/, training: /\b(?:trainings?|practices?)\b/, carnival: /\b(?:carnivals?|gala days?)\b/, event: /\bevents?\b/ };
export function nearKind(g, kinds) {
  if (!kinds?.length || g.kind !== "session" || kinds.includes(groupKind(g))) return false;
  if (kinds.includes("game") && g.what === "carnival") return !g.games.length;
  return kinds.some((k) => TITLE_WORDS[k]?.test(fold(g.s.title)));
}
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
// The same words without where it's played (a game's ground and pitch, a
// session's location): what the event itself is called.
const ownGameText = (f) => fold(`${f.opponent || "TBC"} ${f.side || ""} ${f.compName || ""} ${competitionOf(f)?.name || ""} ${f.roundName || ""} ${homeAway(f)}`);
const ownText = (g) => [g.kind === "session" ? fold(`${g.s.title || ""} ${g.what}`) : "", ...g.games.map(ownGameText)].join(" ");
// Upcoming: every later day, and today's while something in it is still to
// start (a paired round's second game; a carnival's later games) or has no time.
const lastStart = (g) => [g.time || "", ...g.games.map((f) => f.time || "")].filter(Boolean).sort().pop() || "";
const isUpcoming = (g, todayISO, nowHHMM) => g.dateISO > todayISO || (g.dateISO === todayISO && (!lastStart(g) || lastStart(g) >= nowHHMM));
const hasStarted = (g, todayISO, nowHHMM) => g.dateISO < todayISO || (g.dateISO === todayISO && !!g.time && g.time <= nowHHMM);
// When each part of a group starts: its games' kick-offs, or for a group
// with no games its own start. A carnival's start time is when families
// arrive; nothing has begun until its first game kicks off. A cancelled game
// never starts, so it's left out. A game with no kick-off time yet starts
// with the group's first known start: it may be played any time that day,
// and left at no time at all it never began, so a carnival whose games have
// no times stayed "to come" all day.
const liveGames = (g) => (g.games || []).filter((f) => f.status !== "cancelled");
const knownStart = (g) => liveGames(g).map((f) => f.time).filter(Boolean).sort()[0] || g.time || "";
const kickOff = (g, f) => f.time || knownStart(g);
const startsOf = (g) => (liveGames(g).length ? liveGames(g).map((f) => kickOff(g, f)) : [g.time || ""]);
const firstStart = (g) => startsOf(g).filter(Boolean).sort()[0] || g.time || "";
// Whether an event of today's has begun by now: "finished" once its end time
// has gone (whatever its games say), "started" once its last game has kicked
// off (or, with no games, its start has gone), "partly" while some of its
// games have kicked off and others are still to come, else null (also for
// any other day).
export function begunToday(g, todayISO, nowHHMM) {
  if (g.dateISO !== todayISO) return null;
  if (g.endTime && g.endTime <= nowHHMM) return "finished";
  const starts = startsOf(g);
  const begun = starts.filter((t) => t && t <= nowHHMM).length;
  if (!begun) return null;
  return begun < starts.length ? "partly" : "started";
}
// How a read-back says that an event of today's has begun, so the person
// is never asked to confirm one as if it were still to come: "finished
// earlier today" once it's over (overToday), else "under way now"; "" for
// one that hasn't begun, or any other day's.
export function begunWords(g, todayISO, nowHHMM) {
  const begun = begunToday(g, todayISO, nowHHMM);
  if (!begun) return "";
  return begun !== "partly" && overToday(g, todayISO, nowHHMM) ? "finished earlier today" : "under way now";
}
// What in a group of games has kicked off by now and what is still to come,
// as a family is told before a reply changes: "McKay vs Bulls at 8:30am has
// kicked off, and McKain vs Hawks at 9:30am is still to come". `label` adds
// to a game's words (its ref, in a question). A game with no kick-off time
// yet is named as such, never "at " and no time.
const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const gameWords = (f) => `${f.side ? f.side + " " : ""}vs ${f.opponent || "TBC"}${f.time ? ` at ${speakTime(f.time)}` : ""}`;
export function kickOffWords(g, nowHHMM, label = () => "") {
  const game = (f) => `${gameWords(f)}${label(f)}`;
  const live = liveGames(g);
  const kicked = live.filter((f) => f.time && f.time <= nowHHMM), toCome = live.filter((f) => f.time > nowHHMM), untimed = live.filter((f) => !f.time);
  const say = (fs, one, many) => `${andList(fs.map(game))} ${fs.length > 1 ? many : one}`;
  const unknown = untimed.length ? `, ${say(untimed, "has no kick-off time yet", "have no kick-off times yet")}` : "";
  return `${say(kicked, "has kicked off", "have kicked off")}${unknown}, and ${say(toCome, "is still to come", "are still to come")}`;
}
// Whether an event of today's is over by now: finished, or with no end time
// two hours after its last start (a junior game takes about one), and with
// nothing in it still to come.
const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
function overToday(g, todayISO, nowHHMM) {
  const starts = startsOf(g).filter(Boolean).sort();
  if (starts.some((t) => t > nowHHMM)) return false;
  if (begunToday(g, todayISO, nowHHMM) === "finished") return true;
  return !g.endTime && starts.length > 0 && minutesOf(nowHHMM) - minutesOf(starts[starts.length - 1]) >= 120;
}

// The events findEvent looks among: a season either way of today.
const eventsAround = (doc, todayISO) => eventsBetween(doc, `${Number(todayISO.slice(0, 4)) - 1}${todayISO.slice(4)}`, `${Number(todayISO.slice(0, 4)) + 1}${todayISO.slice(4)}`, todayISO);

// Which event a reference names. `event` is the words or a handle; `date` an
// optional separate day. `kinds` limits it ("game" for a result or a duty).
// `playerIds`, the players the person is asking for: "next game" and "last
// game" are then the next or last one at least one of them is asked about,
// as the site's Home card picks a family's next game (nextFixtureFor).
// `ahead`, for a change: a day of the month alone ("the 12th") is the next
// one on or after today, not the nearest, which may have gone.
// Looks a season either way of today. Returns { group, game? } or { error,
// choices }; a question that lists events names each with its ref, so the
// assistant can send back the one meant.
// Words beside a game's ref that name another game: a side, a kick-off, who
// it's against, a round, an @date or a week that aren't this game's. Only a
// day was checked, so "game:f4 McKain" once put the duty on McKay's game,
// and "game:f1 vs Tigers" saved the Rovers game. The tools' own printed
// names agree with their refs (the "one reply covers" note is taken out,
// as are an arrive-by time and the team's name). Words that fit the round's
// other game, or the two together, are the same reply, so only a duty
// (`gamesOnly`) asks then. Returns a question naming, by ref, the game and
// what the words alone find, or null when the words fit.
function besideGame(doc, hit, ref, { todayISO, nowHHMM, kinds, gamesOnly }) {
  const f = hit.game, h = ref.handle;
  const twin = twinOf(doc, f);
  const words = String(ref.rest || "").replace(/\barrives? by\s+\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]\.?m\.?)?/gi, " ").replace(/\b(?:an )?opponent to be confirmed\b/gi, " TBC ");
  const said = ` ${fold(words).replace(fold(doc?.team?.name || "") || "\u0000", " ")} `;
  const sides = [...new Set([...teamSides(doc), f.side, twin?.side].filter((x) => fold(x).length >= 3))].filter((x) => said.includes(` ${fold(x)} `));
  const times = readTimes(words).times;
  const who = whoSaid(words).flatMap((x) => fold(x).split(" ")).filter((w) => !STOP.has(w));
  const round = /\b(?:round|rd|r)\s*(\d{1,2})\b/i.exec(words);
  if (!sides.length && !times.length && !who.length && !round && !h.occ && !ref.week) return null;
  // Whether what was said fits these games, each said thing by one of them.
  const fits = (fs) => sides.every((x) => fs.some((g) => g.side === x))
    && (!times.length || fs.some((g) => times.includes(g.time)))
    && who.every((w) => fs.some((g) => ` ${fold(g.opponent || "TBC")} `.includes(` ${w} `)))
    && (!round || fs.some((g) => Number(g.round) === Number(round[1])))
    && (!h.occ || fs.some((g) => g.dateISO === h.occ))
    && (!ref.week || fs.some((g) => isISODate(g.dateISO) && g.dateISO >= ref.week.from && g.dateISO <= ref.week.to));
  if (fits([f])) return null;
  const pair = twin ? [f, twin] : [f];
  if (!gamesOnly && twin && (fits([twin]) || fits(pair))) return null;
  const its = (g) => [...groupEvents(doc, eventsAround(doc, todayISO), { todayISO, nowHHMM }), ...undatedGroups(doc)].find((x) => x.kind === "game" && x.games.includes(g)) || hit.group;
  const one = (g) => ({ name: gameName(doc, its(g), g, todayISO), ref: gameRef(g) });
  // What the words alone name, as a question names it.
  const alone = fold(words.replace(/\(\s*ref\b/gi, " ")).trim() ? findEvent(doc, { event: words.replace(/\(\s*ref\b/gi, " ") }, { todayISO, nowHHMM, kinds }) : {};
  const theirs = alone.group ? (alone.game ? [one(alone.game)] : gamesOnly && alone.group.kind === "game" ? alone.group.games.map(one) : [{ name: groupName(doc, alone.group, todayISO), ref: groupRef(alone.group) }]) : alone.choices || [];
  const cs = [...new Map([one(f), ...(twin && (fits([twin]) || fits(pair)) ? [one(twin)] : []), ...theirs].map((c) => [c.ref, c])).values()];
  const shown = [h.occ ? `@${h.occ}` : "", words.trim()].filter(Boolean).join(" ");
  return { error: `The words with that ref (${JSON.stringify(shown.slice(0, 60))}) don't fit its game, ${cs[0].name} (ref ${cs[0].ref}).${cs.length > 1 ? ` They may mean ${cs.slice(1).map((c) => `${c.name} (ref ${c.ref})`).join("; ")}.` : ""} Which one is it?`, choices: cs };
}

// A round's ref ("round:f4"): its two games on one day, with no game picked,
// so a duty asks which side (pickGame) and a reply covers both. When the
// round's games are no longer on one day, or the ref names no pair, it asks,
// naming each game the id still finds, never taking one.
function roundOf(doc, h, { all, undated, todayISO, differs, clash }) {
  const g = [...all, ...undated].find((x) => x.kind === "game" && x.games.length > 1 && x.games[0].id === h.id);
  if (g) return g.dateISO && differs(g.dateISO) ? clash(g.dateISO) : { group: g };
  const f = (doc?.fixtures || []).find((x) => x && x.id === h.id);
  const twin = f ? twinOf(doc, f) : null;
  const gs = [f, twin].filter(Boolean).map((x) => [...all, ...undated].find((y) => y.kind === "game" && y.games.includes(x))).filter(Boolean);
  const cs = [...new Map(gs.flatMap((x) => x.games).map((x) => [x.id, x])).values()]
    .map((x) => ({ name: gameName(doc, gs.find((y) => y.games.includes(x)), x, todayISO), ref: gameRef(x) }));
  if (!cs.length) return { error: "There's no round with that ref on the team's schedule.", choices: [] };
  return { error: `That round's games aren't on one day any more: ${cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}. Which one?`, choices: cs };
}

export function findEvent(doc, { event, date } = {}, { todayISO, nowHHMM = "00:00", kinds = null, playerIds = null, ahead = false } = {}) {
  // Words with nothing in them to read ("星期六", "суббота", an emoji, "-")
  // are said back, not read as no words at all: that took the next event,
  // whatever day the person named in their own language.
  const given = [event, date].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
  if (given && !readable(given)) return { error: `I couldn't read "${given.slice(0, 40)}" as a day or an event. Say it in English words or as a date ("Saturday", "12 Dec", "next game"), or send a ref from another answer.`, choices: [] };
  const clock = { todayISO, nowHHMM };
  const all = groupEvents(doc, eventsAround(doc, todayISO), clock);
  const undated = undatedGroups(doc, clock);
  // What the words are read against (readEventRef): the words of grounds
  // and pitches that no game's or session's own name holds, and the events
  // of a day, for a weekday word said beside a word of their name.
  const placeText = ` ${[...(doc?.fixtures || []).map((f) => fold(`${f?.venue || ""} ${f?.pitch || ""}`)), ...(doc?.sessions || []).map((s) => fold(s?.location))].join(" ")} `;
  const nameText = ` ${[...all, ...undated].map(ownText).join(" ")} `;
  const place = (prev, w) => !!w && hasWord(placeText, w) && !hasWord(nameText, w) && !placeText.includes(` ${prev} ${w}`);
  const tied = (iso, w, pairs) => all.some((g) => g.dateISO === iso && pairs.some((pair) => ties(doc, g, pair, w)));
  const ref = readEventRef(event, todayISO, date, { place, tied, ahead });
  if (ref.error) return { error: ref.error, choices: [] };
  // For a duty or a result, which are one game's, a pair is its two games,
  // each with its own ref and side: the pair's own ref is its first game's,
  // so sent back from a question it took McKay's game without a word.
  const gamesOnly = !!kinds?.length && kinds.every((k) => k === "game");
  // So is a game whose round's other game is on another day: a duty is that
  // game's, so not "(one reply covers this and ...)", which once read as if
  // one duty covered both.
  const choicesOf = (gs) => gs.flatMap((g) => (gamesOnly && g.kind === "game" && (g.games.length > 1 || g.alsoCovers)
    ? g.games.map((f) => ({ name: gameName(doc, g, f, todayISO), ref: gameRef(f) }))
    : [{ name: groupName(doc, g, todayISO), ref: groupRef(g) }]));
  const named = (gs) => choicesOf(gs).map((c) => `${c.name} (ref ${c.ref})`).join("; ");

  if (ref.handle) {
    const h = ref.handle;
    // A weekday beside a ref ("Sunday", "on Sunday") agrees with any date on
    // that weekday: the ref has the date, and the weekday only has to fit.
    const differs = (iso) => ref.dayISO && iso && iso !== ref.dayISO && iso !== ref.alsoISO && !(ref.weekday != null && weekdayOf(iso) === ref.weekday);
    const clash = (iso) => ({ error: `That ref is for ${fmtDay(iso, todayISO)}, not ${ref.weekday != null ? `a ${DAY_NAMES[ref.weekday]}` : fmtDay(ref.dayISO, todayISO)}. Which day is it?`, choices: [] });
    if (h.kind === "game") {
      // The game's round, or for a carnival's game its carnival day: a family
      // replies to the carnival, not to each game, and the site shows who's in
      // from the carnival's replies. `game` is still the one game, for a duty.
      const gameOf = (id) => {
        const g = [...all, ...undated].find((x) => x.games.some((f) => f.id === id));
        // A game outside the season either way of today, on its own.
        const f = g ? g.games.find((x) => x.id === id) : (doc?.fixtures || []).find((x) => x && x.id === id);
        return f ? { group: g || { key: `game:${f.id}`, kind: "game", dateISO: f.dateISO || "", time: f.time || "", games: [f], ...alsoCovers(doc, f, clock) }, game: f } : null;
      };
      const hit = gameOf(h.id);
      if (!hit) {
        // A ref with another letter case ("GAME:F1") may be a slip for one
        // that's there: asked, with that one named, never taken, as ids may
        // differ only by case. Never said to have gone: it may never have been.
        const near = (doc?.fixtures || []).find((x) => x && String(x.id).toLowerCase() === h.id.toLowerCase());
        const its = near ? gameOf(near.id) : null;
        if (!its) return { error: "There's no game with that ref on the team's schedule.", choices: [] };
        const c = { name: gameName(doc, its.group, its.game, todayISO), ref: gameRef(its.game) };
        return { error: `There's no game with that ref on the team's schedule. Did you mean ${c.name} (ref ${c.ref})?`, choices: [c] };
      }
      if (differs(hit.game.dateISO)) return clash(hit.game.dateISO);
      return besideGame(doc, hit, ref, { todayISO, nowHHMM, kinds, gamesOnly }) || hit;
    }
    if (h.kind === "round") return roundOf(doc, h, { all, undated, todayISO, differs, clash });
    if (h.occ && differs(h.occ)) return clash(h.occ);
    // A session's ref without its date: the date beside it, else the next one.
    const occ = h.occ || ref.dayISO;
    const sessionOf = (same) => {
      const its = all.filter((x) => x.kind === "session" && same(x.s.id));
      return occ ? its.find((x) => x.occ === occ) : its.find((x) => isUpcoming(x, todayISO, nowHHMM)) || its[its.length - 1];
    };
    const g = sessionOf((id) => id === h.id);
    if (g) return { group: g };
    // Another letter case, as for a game: asked about, never taken.
    const near = sessionOf((id) => String(id).toLowerCase() === h.id.toLowerCase());
    if (!near) return { error: "That session isn't on the schedule for that date.", choices: [] };
    const c = { name: groupName(doc, near, todayISO), ref: groupRef(near) };
    return { error: `There's no session with that ref on the schedule. Did you mean ${c.name} (ref ${c.ref})?`, choices: [c] };
  }

  // Each reading of the words (more than one only when a weekday word may
  // be a name's: readEventRef `alts`). One that fits something is the
  // answer; when none does, the first reading's answer, or the question
  // about the days; when several do, which of the events they found.
  const run = (r) => byWords(doc, r, { todayISO, nowHHMM, kinds, playerIds, all, undated, named, choicesOf, hitChoices });
  const nums = sideOrName(doc, ref, [...all, ...undated]);
  const readings = [ref, ...(ref.alts || [])].map((r) => ({ ...r, words: nums.words }));
  // A hit's choices: the one game it named, when it named one of several.
  // A question's own choices, which may name one game of a pair.
  const hitChoices = (x) => (x.group && x.game && x.group.games.length > 1 ? [{ name: gameName(doc, x.group, x.game, todayISO), ref: gameRef(x.game) }]
    : x.group ? choicesOf([x.group]) : x.choices?.length ? x.choices : x.groups ? choicesOf(x.groups) : []);
  if (nums.loose) {
    const q = numberQuestion(nums.loose, readings, run, hitChoices);
    if (q) return q;
  }
  const results = readings.map(run);
  // `offered`: what a question names without being one event for a reply
  // to go to ("There's no game against Oxley... Do you mean...?").
  const groupsOf = (x) => (x.group ? [x.group] : x.groups || x.offered || []);
  // A weekday word read as a name's ("Saturday" of "Saturday Training",
  // "Sun" of "Sun Valley") that finds something on that same weekday, or
  // one said again as the day (`askOnly`), may have been the day after all.
  // When the day reading found nothing, that's a question ("Do you mean
  // Saturday Training, Sat 19 Dec?"), unless a short form was said beside a
  // word of a name that holds the two together ("the Sun Valley game"):
  // that is the name. So it is for a short form that finds something on
  // another weekday: the person named a day, so only the name said whole
  // with it takes that event. "Sun away game", "the Sun game" and "Sun
  // Perry Park" once took Sun Valley's or Sun Coast's Saturday game, weeks
  // away. That question only offers what is like the words (`elsewhere`):
  // the other team's game that Sunday is the one meant. When the day
  // reading found something, it's the answer when it holds the weekday word
  // itself (the same name), or when nothing said beside the word ties it to
  // the name found ("Saturday", "Sun game" beside Sun Valley); otherwise
  // both are offered, as "the Sun Valley game" once took Fortitude Valley's
  // game that Sunday.
  const holds = (g, ws) => ws.every((w) => ` ${groupText(doc, g)} `.includes(` ${w} `));
  const heldBy = (gs, said, w) => gs.some((g) => said.some((pair) => ties(doc, g, pair, w)));
  // On another weekday, the pair said must be in the name as whole words:
  // "Sun Co" isn't surely Sun Coast's Saturday game.
  const partOfName = (r, gs, whole = false) => SHORT_DAY.test(r.whole[0] || "") && gs.every((g) => (whole
    ? (r.nameWith || []).some((pair) => ` ${groupText(doc, g)} `.includes(` ${pair} `))
    : heldBy([g], r.nameWith || [], r.whole[0])));
  const foundNothing = results.map((x) => !!x.nothing);
  for (const [i, r] of readings.entries()) {
    const gs = groupsOf(results[i]);
    if (r.nameWeekday == null || results[i].nothing) continue;
    const sameDay = r.askOnly || gs.some((g) => isISODate(g.dateISO) && weekdayOf(g.dateISO) === r.nameWeekday);
    const otherDay = !sameDay && results[0].nothing && SHORT_DAY.test(r.whole[0] || "");
    if (!sameDay && !otherDay) continue;
    if (results[0].nothing) {
      if (!r.askOnly && partOfName(r, gs, otherDay)) continue;
      // As the reading named it: one game of a pair, when it named one.
      const cs = hitChoices(results[i]);
      results[i] = { error: `${results[0].error} Do you mean ${cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}?`, choices: cs, ...(otherDay ? { elsewhere: true } : {}) };
    } else if (groupsOf(results[0]).some((g) => holds(g, r.whole)) || !heldBy(gs, r.tiedTo || [], r.whole[0])) results[i] = { nothing: true };
  }
  // A short weekday form said as the start of a name ("vs Sun Valley", "the
  // Sun Valley game") that finds nothing read as that name: when it's said
  // as who a game is against, or what the day reading found holds the rest
  // only inside another name (Fortitude Valley's game that Sunday), or at
  // the start of one not said whole (Valley Rangers, Valley Park), it's
  // offered, never taken, as it once was. When the rest is one of its names
  // said whole ("Sat Rovers game", "Sun Summer Cup", "Sat Perry Park") or a
  // word of its competition ("the Wed cup game"), the short form is the day:
  // asking there once offered the one event meant, saying no game matched
  // "sat rovers". That pick is still only like the words (`shortDay`, with
  // the question it would have been), and so is the question asked instead:
  // a family on two teams may mean the other team's game against Sun
  // Valley, not this team's Sunday game against Valley, but only when that
  // team has the name (lib/mcp/tools/read.js findOnTeams, family.js). Said
  // after a name ("vs Rovers Sat", "vs Valley Sun") or apart from it ("Sun
  // vs Valley", "vs Valley Sunday"), it says the day.
  const said = ` ${fold(`${event || ""} ${date || ""}`)} `;
  const startsName = (r) => (r.nameWith || []).filter((p) => p.startsWith(`${r.whole[0]} `) && said.includes(` ${p} `));
  const asName = readings.find((r, i) => i > 0 && foundNothing[i] && r.nameWeekday != null && SHORT_DAY.test(r.whole[0] || "") && startsName(r).length);
  const elsewhere = (r, g) => r.against?.includes(r.whole[0]) || startsName(r).some((p) => insideOtherName(g, ...p.split(" "), said));
  if (asName && results[0].group && !heldBy([results[0].group], startsName(asName), asName.whole[0])) {
    const cs = hitChoices(results[0]);
    const pair = startsName(asName)[0];
    const none = ref.against?.length && ref.againstName ? `game against ${ref.againstName}` : `${ref.kind || (gamesOnly ? "game" : "event")} matching "${pair}"`;
    const ask = { error: `There's no ${none} on the team's schedule. Do you mean ${cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}?`, choices: cs };
    results[0] = elsewhere(asName, results[0].group) ? { ...ask, offered: [results[0].group], elsewhere: true, shortDay: { pair, ask } } : { ...results[0], shortDay: { pair, ask } };
  }
  // A kind word that finds nothing of its kind, said with other words, may
  // be a session title's ("the charity match", or "Charity match vs Wolves,
  // Sun 20 Dec 2pm" as the tools print it): tried once more as a word, to
  // take or ask. It once only said there was no game matching "charity".
  if (results.every((r) => r.nothing) && !ref.ask && ref.kindWords?.length && ref.words.length) {
    const again = readings.map((r) => run({ ...r, kind: null, words: [...r.words, ...ref.kindWords] })).find((x) => !x.nothing);
    if (again) return again;
  }
  const hits = results.filter((r) => !r.nothing);
  const plain = ({ nothing, ...r }) => r;
  // A question naming what is only like the words (another day's game
  // against them, a ground of their name) says so (`elsewhere`), so a person
  // on two teams isn't asked which team when the other team's fits.
  if (!hits.length) return ref.ask ? { error: ref.ask, choices: [] } : results[0].orAsk ? { ...results[0].orAsk, elsewhere: true } : plain(results[0]);
  const found = [...new Map(hits.flatMap(groupsOf).map((g) => [groupRef(g), g])).values()];
  if (hits.length === 1 || found.length < 2 || hits.some((r) => !r.group && !r.groups && !r.offered)) return hits[0];
  // Each as its hit named it: "the Sun Valley game" in a pair is that game.
  const choices = [...new Map(hits.flatMap(hitChoices).map((c) => [c.ref, c])).values()];
  // A question that may not be taken as a reply's event stays one, even when
  // all it names is one reply (the two days of a split round).
  const where = hits.some((r) => r.offered) ? { offered: found } : { groups: found };
  return { error: `That could be ${choices.length} things: ${choices.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}. Which one?`, choices, ...where, ...(hits.every((r) => r.elsewhere) ? { elsewhere: true } : {}) };
}

// Whether an event on a team's schedule (findEvent's, games with no date
// yet too) holds a pair of words said together as a name, as findEvent's
// `shortDay` names it ("sun valley"): for a family on two teams, "the Sun
// Valley game" may be the other team's game against Sun Valley, not this
// team's Sunday game against Valley.
export function holdsPair(doc, pair, todayISO) {
  const w = String(pair || "").split(" ")[0];
  return !!w && [...groupEvents(doc, eventsAround(doc, todayISO)), ...undatedGroups(doc)].some((g) => ties(doc, g, pair, w));
}

// A pair said ("sun valley") ties a weekday word to a name that holds it,
// its other word as said or as the start of the name's word ("Sun Rover"
// for Sun Rovers), as words fit a name elsewhere (hasWord). The weekday
// word itself only whole ("valley sun" isn't "Valley Sunnybank").
function ties(doc, g, pair, w) {
  const hay = ` ${groupText(doc, g)} `;
  return pair.endsWith(` ${w}`) ? hay.includes(` ${pair} `) : hasWord(hay, pair);
}
// A weekday's short form, which a name may hold ("Sun Valley").
const SHORT_DAY = /^(?:sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)$/;
// Whether the word said after a weekday's short form `w` ("valley" of "Sun
// Valley") is inside one of an event's names after another word
// ("Fortitude Valley"), so that the two said together may be another
// club's, ground's or event's name. So is one that starts a name said
// without the rest of it (Valley Rangers, Valley Park, the Valley Gala Day
// for "Sun Valley"): "the Sun Valley game" once took those that Sunday. Not
// when the whole name is said after the short form ("Sat Rovers", "Sun
// Summer Cup", "Sat Perry Park"; a ground's name is the part before its
// pitch, in `said`, the words as said), nor when the word before it is the
// weekday's own ("Thu Squad" of "Thursday Squad Training"). A club's name
// said without its last, generic word is still not said whole: "the Sun
// Coast game" may be a club called Sun Coast, not Coast United that Sunday,
// so "Sat Lions game" for Lions FC asks too, offering that game. The last
// word of a competition's, title's or round's name only says what it is
// ("the Wed cup game" for the Junior Cup), so it doesn't count; a club's or
// ground's does (Fortitude Valley).
function insideOtherName(g, w, x, said = "") {
  if (!x) return false;
  const names = [...g.games.flatMap((f) => [f.opponent, f.venue, f.pitch]), g.kind === "session" ? g.s.location : ""];
  const kinds = [...g.games.flatMap((f) => [f.side, f.compName, competitionOf(f)?.name, f.roundName]), g.kind === "session" ? g.s.title : ""];
  const split = (ns) => ns.map(fold).filter(Boolean).map((n) => n.split(" "));
  const where = split(names), what = split(kinds);
  const holds = (y) => hasWord(` ${y} `, x);
  if ([...where, ...what].some((ws) => holds(ws[0]))) {
    const whole = [...names, ...kinds].map((n) => fold(String(n || "").split(/\s+[–—-]\s+/)[0])).filter(Boolean);
    return !whole.some((n) => said.includes(` ${w} ${n} `) || said.includes(` ${w} ${n}s `));
  }
  const after = (ws, end) => ws.slice(1, end).some((y, i) => holds(y) && !ws[i].startsWith(w));
  return where.some((ws) => after(ws, ws.length)) || what.some((ws) => after(ws, -1));
}

// A number said on its own ("game 9", "the 9 game") could be a round, a
// ground's number or a kick-off hour, so findEvent asks (numberQuestion).
// It is part of a name only beside a word that a side or a name on the
// schedule holds with it ("Wolves 2", "White 2", "2 Rivers"): then the two
// are matched as one word. Returns the words, with any such pair as one,
// and the first number left on its own (`loose`), if any.
function sideOrName(doc, ref, groups) {
  if (!ref.numbers?.length) return { words: ref.words, loose: null };
  const sides = teamSides(doc).map(fold);
  const names = [...sides, ...groups.map((g) => groupText(doc, g))].map((s) => ` ${s} `);
  let words = ref.words;
  for (const { n, prev, next } of ref.numbers || []) {
    const pair = [prev && `${prev} ${n}`, words.includes(next) && `${n} ${next}`].find((p) => p && names.some((s) => s.includes(` ${p} `)));
    // A side called "2", said before "vs": that side's game.
    if (!pair && sides.includes(n) && /^(?:vs|v|versus|against)$/.test(next)) continue;
    if (!pair) return { words, loose: n };
    const parts = pair.split(" ");
    words = [...words.filter((w) => !parts.includes(w)), pair];
  }
  return { words, loose: null };
}

// The question for a number on its own: each thing it could be is looked
// up, and the question names what each finds, with refs to send back. It
// asks even when only one finds anything, as the person said none of them.
// When the round and the hour are already said, it can only be a ground or
// a name's number: what that finds is still asked about ("game 2" isn't
// surely Field 2), and when it finds nothing, null, for findEvent's own
// answer about the words.
function numberQuestion(n, readings, run, hitChoices) {
  const num = Number(n);
  const without = (r) => r.words.filter((w) => w !== n);
  const ways = [
    ...(readings[0].round ? [] : [[`Round ${n}`, `Round ${n}`, (r) => ({ ...r, round: num, words: without(r) })]]),
    [`Field ${n}`, `A ground or name with ${n} in it`, (r) => r],
    ...(num <= 12 && !readings[0].times.length ? [[`${n} o'clock`, `${n} o'clock`, (r) => ({ ...r, times: readTimes(`${n} o'clock`).times, words: without(r) })]] : [])
  ];
  const said = `"${n}" could be ${ways.slice(0, -1).map((w) => w[0]).join(", ")} or ${ways[ways.length - 1][0]}`;
  const found = ways.map(([, label, as]) => {
    const hits = readings.map((r) => run(as(r))).filter((x) => !x.nothing);
    const list = hits.flatMap(hitChoices);
    return { label, list: [...new Map(list.map((c) => [c.ref, c])).values()] };
  });
  const choices = [...new Map(found.flatMap((w) => w.list).map((c) => [c.ref, c])).values()];
  const listed = (cs) => cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ");
  if (ways.length === 1) {
    if (!choices.length) return null;
    return { error: `"${n}" could only be ${ways[0][0]} here: ${listed(choices)}. ${choices.length > 1 ? "Which one?" : "Is that the one you mean?"}`, choices };
  }
  if (!choices.length) return { error: `${said}, and none of them fits anything on the team's schedule. Which did you mean?`, choices };
  const each = found.map((w) => `${w.label}: ${w.list.length ? listed(w.list) : "nothing on the schedule"}.`);
  return { error: `${said}. ${each.join(" ")} Which one?`, choices };
}

// findEvent for one reading of the words (not a ref). A result that found
// nothing at all carries `nothing`, so another reading can be tried.
// What a round said with words that find nothing in it may mean ("Round 10
// Sunday", "Round 9 training"): the round's games still on (those still to
// come, else its latest), and for a kind other than games, that kind's
// events in each of those games' weeks (Monday to Sunday). Once it only said
// there was no training on the schedule.
function roundOffer(doc, ref, { all, undated, todayISO, nowHHMM, ofKind, wantKinds }) {
  if (!ref.round) return [];
  const games = [...all, ...undated].filter((g) => g.kind === "game" && g.games.some((f) => f.round === ref.round) && liveGames(g).length);
  const soon = games.filter((g) => !isISODate(g.dateISO) || isUpcoming(g, todayISO, nowHHMM));
  const rg = soon.length ? soon : games.slice(-1);
  const monday = (iso) => addDaysISO(iso, -((weekdayOf(iso) + 6) % 7));
  const weeks = [...new Set(rg.filter((g) => isISODate(g.dateISO)).map((g) => monday(g.dateISO)))];
  const others = wantKinds && !wantKinds.includes("game")
    ? all.filter((g) => g.kind === "session" && ofKind(g) && weeks.includes(monday(g.dateISO)) && isUpcoming(g, todayISO, nowHHMM)) : [];
  return [...rg, ...others].slice(0, 6);
}

function byWords(doc, ref, { todayISO, nowHHMM, kinds, playerIds, all, undated, named, choicesOf, hitChoices }) {
  const wantKinds = ref.kind ? [ref.kind] : kinds;
  const ofKind = (g) => !wantKinds || wantKinds.includes(groupKind(g)) || (wantKinds.includes("game") && g.kind === "session" && g.what === "carnival" && g.games.length);
  // A round is a game's: "There's no event in Round 10 on Sun 13 Dec" was
  // said of a day with the Summer Cup on it.
  const what = ref.kind === "training" ? "training" : ref.kind === "carnival" ? "carnival" : ref.kind === "event" ? "event" : (wantKinds?.length === 1 && wantKinds[0] === "game") || ref.round ? "game" : "event";
  const wordsSaid = `${ref.round ? ` in Round ${ref.round}` : ""}${ref.words.length ? ` matching "${ref.words.join(" ")}"` : ""}`;
  // A word fits a name's words (hasWord); a weekday word kept as a word
  // (`whole`) only as the whole word ("Sun" of "Sun Valley", never "Sunnybank").
  const fitsWords = (hay) => ref.words.every((w) => hasWord(hay, w)) && ref.whole.every((w) => hay.includes(` ${w} `));
  // What the round, the words and a time say: each must fit. A time named
  // keeps only what starts then (a game's kick-off, a session's start).
  const fitsSaid = (g) => {
    if (ref.round && !(g.kind === "game" && g.games.some((f) => f.round === ref.round))) return false;
    return fitsWords(` ${groupText(doc, g)} `) && (!ref.times.length || timesOf(g).some((x) => ref.times.includes(x)));
  };
  // A part of the day said keeps only what starts in it (inPart).
  const fits = (g) => fitsSaid(g) && inPart(doc, g, ref);
  // Whether one of an event's own names (a session's title; a game's
  // opponent, competition or round name) holds every word said.
  const inOneName = (g) => [...(g.kind === "session" ? [g.s.title] : []), ...g.games.flatMap((f) => [f.opponent, f.compName, competitionOf(f)?.name, f.roundName])]
    .some((n) => fold(n) && fitsWords(` ${fold(n)} `));
  // One group found. A paired round or a carnival names one of its games
  // when the time or the words fit only that one ("the Hawks game", "Logan
  // at 10:30"). A time and words must fit the same game: in "the Hawks game
  // at 8:30", when the Hawks play at 9:30, they name different games, so no
  // game is named and the caller asks which (pickGame) rather than take the
  // 8:30 one. A word that fits none of the games says nothing about which,
  // and nor does one of the carnival's own name or place: "the Ipswich Cup"
  // names the carnival, not its game against Ipswich.
  const one = (g) => {
    if (g.games.length < 2) return { group: g };
    const own = g.kind === "session" ? ` ${fold(`${g.s.title || ""} ${g.s.location || ""} ${g.what}`)} ` : " ";
    const has = (f, w) => hasWord(` ${gameText(f)} `, w);
    const whole = (f, w) => ` ${gameText(f)} `.includes(` ${w} `);
    const fitsGame = (f) => ref.words.every((w) => hasWord(own, w) || has(f, w) || !g.games.some((x) => has(x, w)))
      && ref.whole.every((w) => own.includes(` ${w} `) || whole(f, w) || !g.games.some((x) => whole(x, w)));
    const hits = (ref.times.length ? g.games.filter((f) => ref.times.includes(f.time)) : g.games).filter(fitsGame);
    return hits.length === 1 ? { group: g, game: hits[0] } : { group: g };
  };

  // "Date to be confirmed", as the tools print a game with no date yet: only
  // those games, never a dated one whose words happen to fit.
  if (ref.undated) {
    if (ref.dayISO) return { error: `That names a game whose date is to be confirmed, and ${fmtDay(ref.dayISO, todayISO)} too. Which is it?`, choices: [], nothing: true };
    const u = undated.filter((g) => ofKind(g) && fits(g));
    if (u.length === 1) return one(u[0]);
    if (u.length > 1) return { error: `That could be ${choicesOf(u).length} things: ${named(u)}. Which one?`, choices: choicesOf(u), groups: u };
    return { error: `There's no ${what}${wordsSaid} with its date to be confirmed on the team's schedule.`, choices: [], nothing: true };
  }

  // The ones the named players are asked about (a guest within their dates,
  // a player in that competition's squad); if none is, all of them.
  const players = (doc?.players || []).filter((p) => p && (playerIds || []).includes(p.id));
  const asked = (g) => players.some((p) => activeOn(p, g.dateISO || todayISO) && (g.kind !== "game" || g.games.some((f) => inSquad(doc, f, p.id))));
  const forPlayers = (list) => (players.length && list.some(asked) ? list.filter(asked) : list);

  // What the words pick, `ok` saying what fits: { pool, picked }, with `hit`
  // the answer when only games with no date yet fit.
  const choose = (ok) => {
    const pool = all.filter((g) => ofKind(g) && ok(g));
    // Nothing dated fits: a game with no date yet, by its round or words.
    if (!ref.dayISO && !pool.length && (ref.words.length || ref.whole.length || ref.round)) {
      const u = undated.filter((g) => ofKind(g) && ok(g));
      if (u.length === 1) return { pool, picked: [], hit: one(u[0]) };
      if (u.length > 1) return { pool, picked: [], hit: { error: `That could be ${choicesOf(u).length} things: ${named(u)}. Which one?`, choices: choicesOf(u), groups: u } };
    }
    let picked;
    if (ref.dayISO) picked = pool.filter((g) => g.dateISO === ref.dayISO);
    else if (ref.week) {
      // "Training this week": that week's still to come, else all of them.
      const inWeek = forPlayers(pool.filter((g) => g.dateISO >= ref.week.from && g.dateISO <= ref.week.to));
      const soon = inWeek.filter((g) => isUpcoming(g, todayISO, nowHHMM));
      picked = soon.length ? soon : inWeek;
    } else if (ref.rel === "last") {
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
      // An event that holds every word in one of its own names comes before
      // one that holds them only across its names: "the Ipswich Cup" is the
      // carnival of that name in January, not the Summer Cup with its game
      // against Ipswich, which it once was. What fits only by where it's
      // played stays, for groundOrName to offer beside it.
      // So does one of another kind than asked for (the Ipswich Cup with no
      // games yet, for a duty): the words are its name, not the Summer Cup's.
      const spread = (g) => !inOneName(g) && fitsWords(` ${ownText(g)} `);
      const byName = ref.words.length && all.some((g) => ok(g) && inOneName(g));
      const from = byName ? pool.filter((g) => !spread(g)) : pool;
      const next = from.filter((g) => isUpcoming(g, todayISO, nowHHMM));
      const past = from.filter((g) => !isUpcoming(g, todayISO, nowHHMM));
      const first = next.length ? next[0] : past.length ? past[past.length - 1] : null;
      // A game played, picked by its name, beside an event still to come
      // titled with the name and the kind ("the Wolves game": Round 8 vs
      // Wolves, played, and the "Charity match vs Wolves" ahead): both are
      // asked about. The game alone only answered that it had happened.
      const titledAhead = !next.length && first && ref.kind ? all.filter((g) => !ofKind(g) && nearKind(g, [ref.kind]) && isUpcoming(g, todayISO, nowHHMM) && fitsSaid(g) && inPart(doc, g, ref)).slice(0, 1) : [];
      picked = first ? [first, ...pool.filter((g) => splitRound(doc, first, g)), ...titledAhead] : [];
      // A round's number in two draws (a midweek cup's Round 2 before the
      // season's on Saturday) is a question naming each draw's: the earliest
      // once took the reply, and its name didn't say which draw it was.
      const draws = ref.round ? firstOfEachDraw(next.length ? next : [...past].reverse()) : [];
      if (draws.length > 1) return { pool, picked: draws.flatMap((g) => [g, ...pool.filter((x) => splitRound(doc, g, x))]), draws: true };
    }
    return { pool, picked };
  };
  const groupsOf = (x) => (x.group ? [x.group] : x.groups || []);
  // A question naming each event as the words name it (`xs`, as one() or
  // theirGame() found each): in a pair, the game they fit.
  const listed = (xs) => [...new Map(xs.flatMap(hitChoices).map((c) => [c.ref, c])).values()];
  const among = (xs) => {
    const choices = listed(xs);
    return { error: `That could be ${choices.length} things: ${choices.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}. Which one?`, choices, groups: [...new Set(xs.map((x) => x.group))] };
  };
  // `also`: more to offer in that question, each as one() or theirGame() found it.
  const begunQ = (sel, also = []) => {
    const started = startedToday(ref, sel.pool, sel.picked, { todayISO, nowHHMM, forPlayers });
    return started ? startedQuestion(doc, ref, started, { todayISO, nowHHMM, choicesOf, named, one, hitChoices, also }) : null;
  };

  // Words after "vs" name who a game is against (readEventRef `against`):
  // only who an event is against may hold them, never where it's played or
  // what else it's called: a game's opponent, or a session's title when the
  // title itself has a "vs" ("Parents vs Kids", which once asked "There's
  // no game against Kids"): who it names after the "vs" (whoSaid) and just
  // before it (whoBefore), so "kids vs parents" and "Dads v Mums" are those
  // events, said the other way round. Never the whole title: "vs Bulls" once
  // took the "Grading day v Hawks and Bulls". And a title counts only when
  // none of the team's games that the words fit is against them; otherwise
  // the session is offered beside that game, never taken: "vs Rovers" and
  // "vs Lions" once took the "Rovers v Lions viewing night", with Round 9
  // against Rovers the next day. Only a game still to come, or with no date
  // yet, counts as theirs (for "last", one already begun): a game against
  // them played last week once kept "vs Wolves" from the "Charity match vs
  // Wolves" on its own date, and offered only the game played, which a
  // reply can't change. Words that game doesn't fit ("the friendly
  // vs Lions") still name the session. Never a training at Oxley Common for
  // "vs Oxley", and never a title with no "vs" that only holds a club's
  // name: "Joint training with Rovers", the "Lions Club Christmas BBQ" or a
  // carnival called the "Wynnum Cup" (whose game is against Bayside) once
  // took the reply for "vs Rovers", "vs Lions" or "vs Wynnum" with no
  // question. A carnival is against them when one of its games is. Their
  // game is looked for among all of the team's games, past the day, round or
  // time said and with no date yet, and taken only when it fits all that was
  // said and nothing at a ground of that name would be picked instead.
  // Otherwise it's a question naming both; with no game against them, never
  // what's at the ground. Returns an answer, or the pick to go on with.
  const holdsWord = (hay, w) => (ref.whole.includes(w) ? hay.includes(` ${w} `) : hasWord(hay, w));
  const gameAgainst = (f) => ref.against.every((w) => holdsWord(` ${ownGameText(f)} `, w));
  // Today's game counts all day, kicked off or not: it still takes replies,
  // and "vs Rovers" at noon once took a later session titled with Rovers.
  const stillOn = (g) => !isISODate(g.dateISO) || (ref.rel === "last" ? hasStarted(g, todayISO, nowHHMM) : g.dateISO >= todayISO);
  const realGame = !!ref.against?.length && [...all, ...undated].some((g) => ofKind(g) && stillOn(g) && fitsWords(` ${groupText(doc, g)} `) && g.games.some(gameAgainst));
  const titleSays = (t) => fold([...whoSaid(t), ...whoBefore(t)].join(" "));
  // Once every game against them is past, a title whose who-words also name
  // another club the team plays ("Rovers v Lions viewing night", "Bulls v
  // Wolves trial") is neither side's game: it's offered beside their latest
  // game, never taken. The day after Round 9, "vs Rovers" once took the
  // viewing night without a word.
  const played = !realGame && !!ref.against?.length && all.some((g) => ofKind(g) && g.games.some(gameAgainst));
  const others = played ? [...new Set((doc?.fixtures || []).map((f) => fold(f?.opponent)).filter(Boolean))].filter((o) => !ref.against.every((w) => holdsWord(` ${o} `, w))) : [];
  const neither = (t) => others.some((o) => ` ${titleSays(t)} `.includes(` ${o} `));
  const whoOf = (g, titled) => [g.kind === "session" && !realGame && titled(g.s.title || "") ? titleSays(g.s.title || "") : "", ...g.games.map(ownGameText)].join(" ");
  const against = (g) => ref.against.every((w) => holdsWord(` ${whoOf(g, (t) => !neither(t))} `, w));
  // With those titles too, for what is only offered.
  const againstAny = (g) => ref.against.every((w) => holdsWord(` ${whoOf(g, () => true)} `, w));
  // The sessions whose own title is against them ("Oxley v U8 White practice
  // match") when their game keeps titles from counting: each one's next
  // occurrence that the words fit (with a day said, that day's; for "last",
  // its latest begun). They're offered in any question here, beside their
  // game, never taken: "vs Oxley" once asked between the training at Oxley
  // Common and Round 12 vs Oxley, and never named the practice match.
  const titled = () => {
    if (!realGame) return [];
    const when = (g) => (ref.dayISO ? g.dateISO === ref.dayISO : ref.rel === "last" ? hasStarted(g, todayISO, nowHHMM) : isUpcoming(g, todayISO, nowHHMM));
    const gs = all.filter((g) => g.kind === "session" && ofKind(g) && fits(g) && when(g) && ref.against.every((w) => holdsWord(` ${titleSays(g.s.title || "")} `, w)));
    const each = new Map();
    for (const g of ref.rel === "last" ? [...gs].reverse() : gs) if (!each.has(g.s.id)) each.set(g.s.id, g);
    return [...each.values()].map(one);
  };
  // One of their events, as the words name it: in a pair, the game against
  // them, whatever time was said ("the 8:30 game vs Oxley" once offered
  // McKain vs Eagles too, as a pair with no date has no time to pick by).
  const theirGame = (g) => {
    const fs = g.games.length > 1 ? g.games.filter(gameAgainst) : [];
    return fs.length === 1 ? { group: g, game: fs[0] } : one(g);
  };
  // Their games to offer when what was said fits none of them: those still
  // to come (with no date yet too), else the latest with its round's other
  // day's game; for "last", the latest begun, else those to come. Every game
  // against them in two years once made a list of five, three of them
  // played months ago.
  const likely = (gs) => {
    const later = gs.filter((g) => !isISODate(g.dateISO) || isUpcoming(g, todayISO, nowHHMM));
    const gone = gs.filter((g) => isISODate(g.dateISO) && (ref.rel === "last" ? hasStarted(g, todayISO, nowHHMM) : !isUpcoming(g, todayISO, nowHHMM)));
    const q = gone[gone.length - 1];
    const latest = q ? [q, ...gs.filter((g) => splitRound(doc, q, g))] : [];
    if (ref.rel === "last") return latest.length ? latest : later;
    if (!later.length) return latest;
    // Only sessions still to come, and their latest game past with no
    // result yet: that game too ("vs Rovers Saturday" the day after Round 9
    // once offered only the Friday viewing night). Not one played or called
    // off: nothing about it can change.
    const game = gone.filter((g) => g.kind === "game").pop();
    const open = game && game.games.some((f) => f.status !== "played" && f.status !== "cancelled");
    return later.every((g) => g.kind === "session") && open ? [...later, game, ...gs.filter((g) => splitRound(doc, game, g))] : later;
  };
  const byWho = (plain) => {
    const theirs = choose((g) => fits(g) && against(g));
    const ground = plain.hit ? groupsOf(plain.hit) : plain.picked;
    const clubs = theirs.hit ? groupsOf(theirs.hit) : theirs.picked;
    const atGround = ground.length > 0 && !ground.some(against);
    if (clubs.length) {
      // Their games with no date yet fit too, when no day or time was said:
      // a round put off and waiting for a new date may be their next game,
      // ahead of a dated one months away. Only one from a later round of the
      // same draw than their dated game still to come is left out: "vs
      // Rovers" is Saturday's Round 9, as "the Rovers game" is, not a
      // question about Round 14 with no date yet. So is one called off
      // altogether, which isn't waiting for a date.
      const soon = theirs.picked.filter((g) => isUpcoming(g, todayISO, nowHHMM));
      const tbc = theirs.picked.length && !ref.dayISO && !ref.times.length && ref.rel !== "last"
        ? undated.filter((g) => ofKind(g) && fits(g) && against(g) && liveGames(g).length && !(soon.length && soon.every((d) => laterRound(g, d)))) : [];
      const mine = [...titled(), ...[...clubs, ...tbc].map(theirGame)];
      if (atGround) return begunQ(plain, mine) || among([...ground.map(one), ...mine]);
      if (tbc.length) return among(mine);
      return theirs.hit || theirs;
    }
    // Their games, whatever the day, round or time said.
    const anyDay = likely([...all, ...undated].filter((g) => ofKind(g) && fitsWords(` ${groupText(doc, g)} `) && againstAny(g)));
    // Nothing fits at all: said as such, naming their games on other days.
    if (!ground.length) return { ...plain, theirs: anyDay };
    const offer = [...titled(), ...anyDay.map(theirGame)];
    if (anyDay.length) return begunQ(plain, offer) || among([...ground.map(one), ...offer]);
    // No game against them at all: what's at the ground is only offered,
    // never one for a reply to go to (`offered`, not `groups`), and only
    // like the words (`elsewhere`).
    const none = `There's no game against ${ref.againstName || "them"} on the team's schedule.`;
    const q = begunQ(plain);
    if (q?.error) return { error: `${none} ${q.error}`, choices: q.choices, offered: ground, elsewhere: true };
    const cs = listed(ground.map(one));
    return { error: `${none} Do you mean ${cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}?`, choices: cs, offered: ground, elsewhere: true };
  };

  const plain = choose(fits);
  let sel = plain;
  if (ref.against?.length) {
    sel = byWho(plain);
    if (!sel.picked) return sel;
  } else if (plain.hit) return plain.hit;
  const { pool, picked } = sel;

  // Today's that has begun is asked about first; a club of the same name as
  // a ground the words fit (groundOrName) is one more choice in that question.
  const clubs = ref.against?.length ? null : groundOrName(doc, ref, pool, picked, { todayISO, nowHHMM, fitsWords, tbc: undated.filter((g) => ofKind(g) && fits(g)) });
  const begun = begunQ(sel, (clubs || []).map(one));
  if (begun) return begun;
  if (sel.draws) {
    const each = [...new Set(picked.map(drawOf))].map((d) => picked.filter((g) => drawOf(g) === d));
    return { error: `Round ${ref.round} is in ${each.length} draws: ${each.map((gs) => `${drawName(gs[0])}: ${named(gs)}`).join("; ")}. Which one?`, choices: choicesOf(picked), groups: picked };
  }
  if (clubs) return among([...picked, ...clubs].map(one));
  // A part of the day said with a day ("Sunday arvo") that leaves none of
  // that day's events, or several, is asked about, naming that day's.
  const byPart = ref.part && ref.dayISO && picked.length !== 1 && !ref.against?.length ? partQuestion(ref, picked, all.filter((g) => g.dateISO === ref.dayISO), { todayISO, ofKind, fitsSaid, choicesOf, named }) : null;
  if (byPart) return byPart;

  if (!picked.length) {
    const when = ref.dayISO ? ` on ${fmtDay(ref.dayISO, todayISO)}` : ref.week ? ` ${ref.week.label} (${fmtDay(ref.week.from, todayISO)} to ${fmtDay(ref.week.to, todayISO)})` : ref.rel === "last" ? " in the 12 months before now" : ref.rel === "next" ? " coming up" : "";
    const at = ref.times.length ? ` at ${speakTime(ref.times[0])}` : ref.part ? ` in the ${ref.part}` : "";
    // "Last" looks back a year, as every word for a day does: said, so an
    // older game isn't taken to be missing.
    const none = { error: `There's no ${what}${wordsSaid}${at}${when} on the team's schedule.${ref.rel === "last" ? " Games more than a year old aren't looked through." : ""}`, choices: [], nothing: true };
    // A weekday said with words that fit no game that day, but fit one on a
    // later such weekday ("the Tigers game on Sunday", the Tigers being next
    // Sunday): that game is asked about, as for "Sunday vs Tigers", never
    // taken. It once only said there was no game matching "tigers". A word
    // that is a club's and a ground's ("Oxley") names the next one of each,
    // as groundOrName does. Not with a time said: "the 8:30 game Saturday"
    // is more likely this Saturday's game at another time. Nor one called
    // off: its ref would only dead-end ("That game is cancelled").
    // A day said with a kind, with nothing of that kind but an event the
    // person may count as one (a carnival whose games aren't entered yet, an
    // event titled as a match): offered by its ref, never taken. "Sunday's
    // game" once only said there was no game that Sunday.
    const nearThen = ref.dayISO && wantKinds && !ref.against?.length ? all.filter((g) => g.dateISO === ref.dayISO && nearKind(g, wantKinds) && fitsSaid(g) && inPart(doc, g, ref)) : [];
    if (nearThen.length) return { ...none, orAsk: { error: `${none.error} Do you mean ${named(nearThen)}?`, choices: choicesOf(nearThen) } };
    // A round said with a weekday ("Round 10 Sunday") is looked for on later
    // such weekdays too, as words are.
    const laterOn = !ref.against?.length && ref.weekday != null && (ref.words.length || ref.round) && !ref.times.length
      ? all.filter((g) => g.kind === "game" && ofKind(g) && g.dateISO > ref.dayISO && weekdayOf(g.dateISO) === ref.weekday && fits(g) && liveGames(g).length) : [];
    const firstOf = (gs) => gs.filter((g) => g.dateISO === gs[0].dateISO);
    const byName = firstOf(laterOn.filter((g) => fitsWords(` ${g.games.map(ownGameText).join(" ")} `)));
    const later = listed([...new Set([...firstOf(laterOn), ...byName])].map(one));
    if (later.length) return { ...none, orAsk: { error: `${none.error} Do you mean ${later.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}?`, choices: later } };
    const inRound = sel.theirs?.length ? [] : roundOffer(doc, ref, { all, undated, todayISO, nowHHMM, ofKind, wantKinds });
    if (inRound.length) {
      const cs = listed(inRound.map(one));
      return { ...none, orAsk: { error: `${none.error} Do you mean ${cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}?`, choices: cs } };
    }
    if (!sel.theirs?.length) return none;
    // Their games on other days or in other rounds, should no other reading
    // of the words find anything (findEvent `orAsk`).
    const cs = listed(sel.theirs.map(theirGame));
    const round = ref.round ? ` in Round ${ref.round}` : "";
    return { ...none, orAsk: { error: `There's no game against ${ref.againstName || "them"}${round}${at}${when} on the team's schedule. Do you mean ${cs.map((c) => `${c.name} (ref ${c.ref})`).join("; ")}?`, choices: cs } };
  }
  if (picked.length === 1) return one(picked[0]);
  const oneDay = picked.every((g) => g.dateISO === picked[0].dateISO);
  return {
    error: `${oneDay ? `${ref.dayISO ? fmtDay(ref.dayISO, todayISO) : "That"} has ${choicesOf(picked).length} things on` : `That could be ${choicesOf(picked).length} things`}: ${named(picked)}. Which one?`,
    choices: choicesOf(picked),
    groups: picked,
    // The two games of one round on two days: the only question a side
    // may settle (lib/mcp/tools/read.js roundBySide).
    ...(picked.length === 2 && splitRound(doc, picked[0], picked[1]) ? { splitRound: true } : {})
  };
}

// Which draw a group of games is from: a competition's, or the season's
// (""), and its name for a question.
const drawOf = (g) => (g.kind === "game" ? g.games[0].comp || fold(g.games[0].compName) : "");
const drawName = (g) => competitionOf(g.games[0])?.name || String(g.games[0].compName || "").trim() || "the season";
// The first group of each draw, in the order given.
function firstOfEachDraw(gs) {
  const seen = new Map();
  for (const g of gs) if (g.kind === "game" && !seen.has(drawOf(g))) seen.set(drawOf(g), g);
  return [...seen.values()];
}

// The question for a part of the day said with a day, when it leaves none
// of that day's events (`picked`) or several: that day's events are named,
// those the other words fit, else all of them. Several in that part are
// still the question's events (`groups`: "everything" replies to each of
// them); with none, the day's are only offered. Null when the day has
// nothing on at all.
function partQuestion(ref, picked, dayAll, { todayISO, ofKind, fitsSaid, choicesOf, named }) {
  const day = [dayAll.filter((g) => ofKind(g) && fitsSaid(g)), dayAll.filter(ofKind), dayAll].find((gs) => gs.length) || [];
  if (!day.length) return null;
  const on = fmtDay(ref.dayISO, todayISO);
  const choices = choicesOf(day);
  if (!picked.length) {
    // "No training": with a kind said, a game that evening still starts
    // then, and "Nothing starts in the evening" beside it read as false.
    const none = ref.kind && ref.kind !== "event" ? `No ${ref.kind}` : "Nothing";
    return { error: `${none} on ${on} starts in the ${ref.part}. ${on} has ${choices.length === 1 ? "" : `${choices.length} things on: `}${named(day)}. ${choices.length === 1 ? "Is that the one you mean?" : "Which one?"}`, choices, offered: day };
  }
  const rest = day.filter((g) => !picked.includes(g));
  return { error: `${on} has ${choicesOf(picked).length} things on in the ${ref.part}: ${named(picked)}.${rest.length ? ` It also has ${named(rest)}.` : ""} Which one?`, choices: choicesOf([...picked, ...rest]), groups: picked };
}

// Whether an event is in the part of the day said: one of its starts (a
// session's, a game's kick-off) is, or its own name holds the word said
// ("Movie night"). One with no time isn't known to be in any part.
function inPart(doc, g, ref) {
  if (!ref.part) return true;
  if (ref.partWords.some((w) => hasWord(` ${groupText(doc, g)} `, w))) return true;
  return timesOf(g).some(IN_PART[ref.part]);
}

// A word that fits what was picked only through where it's played ("Oxley"
// for a game at Oxley – Field 1) may be meant as who a game is against, a
// club called Oxley. When another event fits all the words by its own name,
// both are offered: taking the next one put the reply on the game at that
// ground, and the game against that club was never offered. So it is beside
// a day on that weekday ("Sun 13 Dec, Sun Valley" with a game at Sun Valley
// Oval that day): the club's game on another Sunday may be the one meant,
// its day misremembered. A day said firmly picks the event at the ground
// when the club's game is on another weekday ("Thursday at Oxley", the
// Thursday training at Oxley Common, not Saturday's game against Oxley),
// unless the day was a short weekday form beside a name ("Sun Valley"),
// which may be the name. With no day said, the club's games with no date
// yet (`tbc`, those the words fit) are offered too. So is a club's next
// game beside a session the words fit only by its title (the Wynnum Cup,
// whose game is against Bayside, for "the Wynnum game"), as for "vs
// Wynnum": the next one once took the reply and the fruit, with Round 14
// against Wynnum on the schedule. The whole title said ("the Wynnum Cup")
// fits no game, and is the carnival. Returns the club's games to offer, or
// null.
function groundOrName(doc, ref, pool, picked, { todayISO, nowHHMM, fitsWords, tbc }) {
  if (!picked.length || (!ref.words.length && !ref.whole.length)) return null;
  const byOwnName = (g) => fitsWords(` ${ownText(g)} `);
  const byWho = (g) => g.games.length > 0 && fitsWords(` ${g.games.map(ownGameText).join(" ")} `);
  if (!ref.dayISO && ref.rel !== "last" && picked.every((g) => g.kind === "session" && byOwnName(g) && !byWho(g))) {
    const theirs = pool.filter((g) => g.kind === "game" && byWho(g));
    const q = theirs.find((g) => isUpcoming(g, todayISO, nowHHMM));
    const clubs = [...(q ? [q, ...theirs.filter((g) => splitRound(doc, q, g))] : []), ...tbc.filter((g) => g.kind === "game" && byWho(g))];
    if (clubs.length) return clubs;
  }
  if (picked.some(byOwnName)) return null;
  // The one the words would take by its name: the next, or the latest
  // (for "last", the latest begun), with the round's other day's game.
  const others = pool.filter((g) => !picked.includes(g) && byOwnName(g));
  const later = others.filter((g) => isUpcoming(g, todayISO, nowHHMM));
  const gone = others.filter((g) => (ref.rel === "last" ? hasStarted(g, todayISO, nowHHMM) : !isUpcoming(g, todayISO, nowHHMM)));
  const q = ref.rel === "last" ? gone[gone.length - 1] : later[0] || gone[gone.length - 1];
  const otherDay = q && ref.daySure && isISODate(q.dateISO) && weekdayOf(q.dateISO) !== weekdayOf(ref.dayISO);
  const dated = q && !otherDay ? [q, ...others.filter((g) => splitRound(doc, q, g))] : [];
  const noDate = ref.dayISO || ref.rel === "last" ? [] : tbc.filter(byOwnName);
  const clubs = [...dated, ...noDate];
  return clubs.length ? clubs : null;
}

// Said with only a time ("the 8:30 game") or a weekday alone ("training
// Thursday"), something today that has already started, or ended, may be
// what was meant, or the next one: people say it about next week's once
// today's is under way. "Today" or "tonight" alone can only mean today's
// while it's on, but once it's over "out today" late at night may mean
// tomorrow's. Rather than take either, findEvent asks. So it does when the
// words alone ("the carnival", "the cup") fit today's that is under way and
// not over, but would take another: today's carnival with no kick-off times,
// or whose last game has kicked off before it ends, once dropped out of the
// pick, and the next carnival took the reply. Returns { today, next }
// (today's that have started, or for "today" are over; the next ones after
// them), or null when there's nothing to ask. A carnival has begun at its
// first game's kick-off, not when families arrive; named by its own start
// ("the 8am carnival") it has begun then too, and a game with no kick-off
// time starts with the first that has one. A cancelled game never begins,
// but once its time has gone it is what "the 8:30 game" may have meant, so
// today's is asked about as cancelled (startedQuestion): counting only live
// games once took the next 8:30 game, or today's other game, with no word.
function startedToday(ref, pool, picked, { todayISO, nowHHMM, forPlayers }) {
  if (ref.rel || ref.week) return null;
  const byDay = ref.dayISO === todayISO && (ref.weekday != null || !!ref.today);
  const byTime = !ref.dayISO && ref.times.length > 0;
  const byName = !ref.dayISO && !ref.times.length && (ref.words.length > 0 || ref.whole.length > 0 || !!ref.round || !!ref.kind);
  if (!byDay && !byTime && !byName) return null;
  const gone = (t) => !!t && ref.times.includes(t) && t <= nowHHMM;
  const atTime = (g) => (g.games.length ? liveGames(g).map((f) => kickOff(g, f)) : [g.time]).some(gone)
    || (g.kind === "session" && g.games.length > 0 && ref.times.includes(g.time) && firstStart(g) <= nowHHMM)
    || g.games.some((f) => f.status === "cancelled" && gone(f.time));
  const onNow = (g) => !picked.includes(g) && ["partly", "started"].includes(begunToday(g, todayISO, nowHHMM)) && !overToday(g, todayISO, nowHHMM);
  const begun = (g) => g.dateISO === todayISO && (byTime ? atTime(g)
    : byName ? onNow(g)
      : ref.today ? overToday(g, todayISO, nowHHMM)
        : !!firstStart(g) && firstStart(g) <= nowHHMM);
  // By day, today's one event (several today are a question already).
  const today = (byDay ? (picked.length === 1 ? picked : []) : forPlayers(pool)).filter(begun);
  if (!today.length) return null;
  // The next one: on that weekday, or after "today" the next day with one;
  // by name, what the words would take.
  if (byName) return { today, next: picked };
  const later = forPlayers(pool.filter((g) => !today.includes(g) && (byDay
    ? g.dateISO > todayISO && (ref.weekday == null || weekdayOf(g.dateISO) === ref.weekday)
    : isUpcoming(g, todayISO, nowHHMM))));
  return { today, next: later.filter((g) => g.dateISO === later[0]?.dateISO) };
}

// The question when today's has begun (startedToday). Each of today's is
// named as a whole, a round as its two games, and when some of its games
// have kicked off and others are still to come it says which: "have already
// started today" was once said of a pair whose second game was still to
// come. Its choices are the games the words fit: with a time said, only the
// games at that time ("the 8:30 game" once offered McKain's 9:30 game too).
// A cancelled game is never said to have started: it's named as cancelled.
// `also`: more events to offer (a club's game beside a ground of its name).
// For a duty or a result, words that name one game of today's pair still to
// come, with nothing later they could mean, name that game: null, so the
// caller takes it. A reply covers the whole pair, so for a reply it's asked.
// So does one that names a game called off, for a duty (its answer is that
// it's cancelled). Today's game named by a time that is cancelled is said
// to be cancelled, never to have started, and today's round is offered only
// as what is still on: "McKay vs Bulls at 8:30am today is cancelled. Do you
// mean today's round (McKain vs Hawks at 9:30am, ref game:f4), or the next
// one: ...?". Today's called off altogether isn't offered (no reply to it
// is kept): "Today's game, Round 9 vs Rovers at 8:30am, is cancelled. Do you
// mean the next one: ...?", or with nothing else to offer, it is the answer,
// for the tools to say it's cancelled.
function startedQuestion(doc, ref, { today, next }, { todayISO, nowHHMM, choicesOf, named, one, hitChoices, also = [] }) {
  const off = (f) => f.status === "cancelled";
  if (today.length === 1 && !next.length && !also.length) {
    const g = today[0], its = one(g).game;
    if (its && choicesOf([g]).length > 1 && off(its)) return one(g);
    if (its && !off(its) && choicesOf([g]).length > 1 && !(kickOff(g, its) <= nowHHMM)) return null;
  }
  // Today's games named by a time said that are cancelled, when nothing
  // still on in it kicked off then.
  const offAt = (g) => (ref.times.length && !liveGames(g).some((f) => ref.times.includes(kickOff(g, f)))
    ? g.games.filter((f) => off(f) && ref.times.includes(f.time) && f.time <= nowHHMM) : []);
  const each = today.map((g) => {
    const all = choicesOf([g]);
    const still = liveGames(g);
    if (g.kind === "game" && !still.length) {
      const label = roundLabel(g.games[0]);
      const games = g.games.length > 1 ? `${label ? label + ": " : ""}${andList(g.games.map(gameWords))}` : `${label ? label + " " : ""}${gameWords(g.games[0])}`;
      return { choices: [], dead: true, text: `Today's ${g.games.length > 1 ? "games" : "game"}, ${games}, ${g.games.length > 1 ? "are" : "is"} cancelled` };
    }
    const said = offAt(g);
    if (said.length) {
      const perGame = all.length > 1;
      const choices = perGame ? all.filter((c) => still.some((f) => gameRef(f) === c.ref)) : all;
      const what = g.kind === "game" ? "round" : g.what === "carnival" ? "carnival" : "event";
      const offer = perGame ? `today's ${andList(still.map((f) => `${gameWords(f)} (ref ${gameRef(f)})`))}` : `today's ${what} (${andList(still.map(gameWords))}, ref ${groupRef(g)})`;
      return { choices, offer, text: `${andList(said.map(gameWords))} today ${said.length > 1 ? "are" : "is"} cancelled` };
    }
    // A pair as its two games (for a duty): each game named with its own ref,
    // and only the one the time or the words name, when they name one; else
    // not a cancelled one.
    const perGame = all.length > 1;
    const its = one(g).game;
    const choices = perGame ? all.filter((c) => (its ? c.ref === gameRef(its) : !g.games.some((f) => off(f) && gameRef(f) === c.ref))) : all;
    const refOf = (f) => (perGame && choices.some((c) => c.ref === gameRef(f)) ? ` (ref ${gameRef(f)})` : "");
    const head = `${groupName(doc, g, todayISO)}${perGame ? "" : ` (ref ${choices[0].ref})`}`;
    const gone = g.games.filter(off);
    const cancelled = gone.length ? `; ${andList(gone.map((f) => `${gameWords(f)}${refOf(f)}`))} ${gone.length > 1 ? "are" : "is"} cancelled` : "";
    const begun = begunToday(g, todayISO, nowHHMM);
    if (begun === "partly") return { choices, text: `${head} is under way: ${kickOffWords(g, nowHHMM, refOf)}${cancelled}` };
    const done = g.endTime && g.endTime <= nowHHMM ? "finished" : "started";
    const live = g.games.filter((f) => refOf(f) && !off(f));
    const games = perGame && live.length ? `: ${andList(live.map((f) => `${gameWords(f)}${refOf(f)}`))}` : "";
    return { choices, text: `${head} has already ${done} today${games}${cancelled}` };
  });
  const mine = each.flatMap((x) => x.choices), theirs = choicesOf(next);
  const seen = new Set([...mine, ...theirs].map((c) => c.ref));
  const more = [...new Map(also.filter((x) => !today.includes(x.group) && !next.includes(x.group)).flatMap(hitChoices).filter((c) => !seen.has(c.ref)).map((c) => [c.ref, c])).values()];
  const others = more.map((c) => `${c.name} (ref ${c.ref})`).join("; ");
  const or = more.length ? `, or ${others}` : "";
  const which = mine.length + theirs.length + more.length > 2 ? " Which one?" : "";
  const text = each.map((x) => x.text).join("; ");
  // Today's named only as cancelled, or as what's still on in it.
  if (each.every((x) => x.dead || x.offer)) {
    const opts = [...each.flatMap((x) => (x.offer ? [x.offer] : [])), ...(next.length ? [`the next one: ${named(next)}`] : []), ...(more.length ? [others] : [])];
    if (!opts.length) return today.length === 1 ? one(today[0]) : { error: `${text}.`, choices: [] };
    const listing = opts.length > 1 ? `${opts.slice(0, -1).join(", ")}, or ${opts[opts.length - 1]}` : opts[0];
    return { error: `${text}. Do you mean ${listing}?${which}`, choices: [...mine, ...theirs, ...more] };
  }
  const ask = next.length ? `Do you mean today's, ${or ? "" : "or "}the next one: ${named(next)}${or}?${which}`
    : or ? `Do you mean that${or}?${which}`
      : mine.length > 1 ? "Which one?" : "Is that the one you mean?";
  return { error: `${text}. ${ask}`, choices: [...mine, ...theirs, ...more] };
}

// One game out of a group, for what is per game (a duty, a result, a
// lineup): a paired round needs its side ("McKay", or the kick-off "8:30"),
// a carnival its time. Returns { game } or { error, choices }. The question
// names each game's ref, and asks for what tells the games apart surely: a
// kick-off time, a side's label, or the ref.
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
  const by = [games.every((f) => f.side) ? "the side" : "", games.every((f) => f.time) ? "the kick-off time" : ""].filter(Boolean).join(" or ");
  return {
    // A round with no date yet is named by its round, not "date to be confirmed".
    error: `${isISODate(group.dateISO) ? fmtDay(group.dateISO, todayISO) : `${roundLabel(games[0]) || "That round"} (date to be confirmed)`} has ${games.length} games: ${games.map((f) => `${name(f)} (ref ${gameRef(f)})`).join(" and ")}. Which one? Say ${by ? `${by}, or send its ref` : "its ref"}.`,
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
// A side's words beside its time, if any: "the 9:30 kick-off" is the time.
function sideWords(side) {
  const clock = readTimes(side);
  return { clock, words: withoutKickOff(fold(clock.rest), clock.times).split(" ").filter((w) => w && !STOP.has(w) && w !== "side") };
}
export function sideFits(f, side) {
  const { clock, words } = sideWords(side);
  if (clock.times.length && !clock.times.includes(f.time)) return false;
  if (loneNumber(side)) return false;
  const hay = ` ${fold(`${f.side || ""} ${f.opponent || ""} ${f.pitch || ""} ${f.venue || ""}`)} `;
  return (clock.times.length > 0 || words.length > 0) && words.every((w) => hasWord(hay, w));
}

// The number from 1 to 12 a side is, when it is only that ("9", "the 9"),
// which could be a ground's or a kick-off hour; else null.
export function loneNumber(side) {
  const { clock, words } = sideWords(side);
  const n = Number(words[0]);
  return !clock.times.length && words.length === 1 && /^\d+$/.test(words[0]) && n >= 1 && n <= 12 ? n : null;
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
  const parts = raw.split(NAME_JOINS).map((s) => s.trim()).filter(Boolean);
  const found = [];
  for (const part of parts) {
    const hit = matchOne(pool, part, own);
    // A parent's own child found only by surname ("Jackson" for Ava J.
    // Jackson), where another family's child has that name closer (Jackson
    // P.): theirs to say which, never their own child picked unsaid.
    if (onlyOwn && hit.level === 3) {
      const any = matchOne(list, part, own);
      if (any.error ? (any.choices || []).length > 1 : !own.includes(any.player.id)) {
        return { error: `You can only answer for your own ${own.length > 1 ? "children" : "child"} on that team: ${namesOf(list.filter((p) => own.includes(p.id))).replace(/\.$/, "")}. "${part}" is closer to another player's name; say your child's first name.`, choices: [] };
      }
    }
    if (hit.error) {
      const any = onlyOwn ? matchOne(list, part, own) : null;
      if (onlyOwn && !((hit.choices || []).length > 1) && (!any.error || (any.choices || []).length > 1)) {
        return { error: `You can only answer for your own ${own.length > 1 ? "children" : "child"} on that team: ${namesOf(list.filter((p) => own.includes(p.id))).replace(/\.$/, "")}.`, choices: [] };
      }
      return hit;
    }
    if (!found.includes(hit.player)) found.push(hit.player);
  }
  return { players: found };
}

const namesOf = (ps) => ps.map((p) => p.name).join(", ") || "nobody";
// What joins names ("Sam and Ava", "Sam, Ava", "Sam & Ava"): "and" only as
// a word of its own, in any alphabet ("Anděla" and "Andō" are names).
export const NAME_JOINS = /\s*(?:,|&|(?<![\p{L}\p{N}])(?:and|plus)(?![\p{L}\p{N}]))\s*/iu;

// The names to choose between in a question, each one that reads back as
// that player: the full name, and for two with the same name the shirt
// number ("Thomas #7"), else a ref ("Thomas (player:k1)").
function choiceNames(ps) {
  const full = (p) => playerFullName(p) || String(p.name || p.id);
  return ps.map((p) => {
    // Names alike once their accents and stops are off ("José S." and
    // "Jose S.", "Sam S." and "Sam S") are told apart as well.
    const same = ps.filter((q) => deepFold(full(q)) === deepFold(full(p)));
    if (same.length === 1) return full(p);
    const n = Number(p.number);
    return n > 0 && same.filter((q) => Number(q.number) === n).length === 1 ? `${full(p)} #${n}` : `${full(p)} (player:${p.id})`;
  });
}
const askWhich = (text, ps) => {
  const names = choiceNames(ps);
  return { error: `"${text}" could be ${names.join(" or ").replace(/\.$/, "")}. Which one?`, choices: names };
};

// Whether players a name fits at one level (lib/mcp/refs.js matchOne's
// tests: 0 the whole name, 1 its start, 2 the first name, 3 the surname)
// are written alike there: Zoë S. and Zoë K. are, for "Zoe"; Sam 王 and
// Sam 李 aren't, for "Sam".
export function alikeAsWritten(ps, text, level) {
  const numbered = /^(.*?[^\s(#])\s*\(?#\s*(\d{1,3})\)?$/.exec(String(text).trim());
  const said = numbered ? numbered[1] : text, f = deepFold, n = f(said).split(" ").length;
  const key = (p) => {
    const name = asTyped(p.name), full = asTyped(playerFullName(p) || p.name);
    if (level === 0) return f(p.name) === f(said) ? name : full;
    if (level === 1) return full.split(" ").slice(0, n).join(" ");
    if (level === 2) return name.split(" ")[0];
    return asTyped(p.surname);
  };
  return new Set(ps.map(key)).size <= 1;
}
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
  // Names are matched with their accents and stops off, letters of every
  // alphabet kept: "Алена" is Алёна, and "Sam" only the start of "Sam 王"
  // (fold() once dropped the 王 and read "Sam" as his whole name). Text
  // with no letters or numbers at all ("⚽", "?") names nobody: folded to
  // "", the tests below once fit every player with no surname.
  const f = deepFold, said = f(text);
  if (!said) return { error: `There's no player called "${text}" on the team.`, choices: [] };
  const testsBy = (f, t) => [
    (p) => f(p.name) === t || f(playerFullName(p)) === t,
    (p) => f(`${p.name} ${p.surname || ""}`).startsWith(t + " ") || f(playerFullName(p)).startsWith(t + " "),
    (p) => f(p.name).split(" ")[0] === t.split(" ")[0] && (t.split(" ").length === 1 || f(p.surname || p.name.split(" ").slice(1).join(" ")).startsWith(t.split(" ").slice(1).join(" "))),
    (p) => f(p.surname) === t
  ];
  const tests = testsBy(f, said), typed = testsBy(asTyped, asTyped(text)), marked = typedMarked(text);
  for (const [i, test] of tests.entries()) {
    let hits = list.filter(test);
    // Players alike only once folded: the ones written as typed, when the
    // person's own child is among them ("Zoe", their Zoe B. beside a Zoë),
    // or when typed with its accents ("José", sent back from a question;
    // past their own child only as a whole name: "Zoë" may still be their
    // Zoe). Typed plain, an own Zoë beside a Zoe is asked about.
    const written = hits.length > 1 ? hits.filter(typed[i]) : [];
    const mineWritten = written.some((p) => own.includes(p.id));
    if (mineWritten) hits = hits.filter((p) => written.includes(p) || own.includes(p.id));
    else if (written.length && marked && (i === 0 || !hits.some((p) => own.includes(p.id)))) hits = written;
    // Two of the same name: the person's own child is the one they mean.
    // Only the same as written, though: "Zoe" may be their Zoë or the other
    // family's Zoe, and "Sam" Sam 王 or Sam 李.
    if (hits.length > 1 && own.length && alikeAsWritten(hits, text, i)) {
      const mine = hits.filter((p) => own.includes(p.id));
      if (mine.length === 1) hits = mine;
    }
    // Typed with its marks ("José", "أحمد"), a name that fits these only
    // once the marks are off, while a looser fit is written just so (José
    // K. beside a bare Jose): which one, never the first unsaid.
    if (marked && hits.length && !hits.some(typed[i])) {
      const asWritten = list.filter((p) => !hits.includes(p) && typed.slice(i + 1).some((t) => t(p)));
      if (asWritten.length) return askWhich(text, [...hits, ...asWritten]);
    }
    // The person's own children that fit less closely: they may mean their
    // own ("Thomas" for Thomas K., when their own is Sam Thomas).
    const alsoMine = list.filter((p) => own.includes(p.id) && !hits.includes(p) && tests.slice(i + 1).some((later) => later(p)));
    if (hits.length === 1) {
      // Their exact name ("Tom Ng", "Jack Smith") is that child, even when
      // their own child's surname starts the same (Tom Nguyen, Jack
      // Smithers). A looser fit on another child asks rather than picks.
      if (i === 0 || own.includes(hits[0].id) || !alsoMine.length) return { player: hits[0], level: i };
      return askWhich(text, [hits[0], ...alsoMine]);
    }
    // Several fit as closely: a question, with their own child among the
    // choices when it fits too.
    if (hits.length > 1) return askWhich(text, [...hits, ...alsoMine]);
  }
  return { error: `There's no player called "${text}" on the team.`, choices: [] };
}
