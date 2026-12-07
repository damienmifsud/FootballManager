// What the words that name an event for a change say, beside the event the
// finder (lib/mcp/refs.js) reads them as. A change (lib/mcp/tools/family.js:
// a reply, a duty) is saved only when its event is a ref as the tools print
// them (game:<id>, round:<id>, session:<id>@<date>): plainEvent finds that
// ref. Words, however plain, are read back with the event's ref for the
// person to confirm: twelve rounds of deciding when words were plain
// enough to save at once never settled, as each rule let some new phrasing
// write the wrong event. What else is read here only shapes what is said back:
//  - why plain-sounding words may mean another day: "tomorrow" or "tonight"
//    just after midnight (lateNight), "next Saturday" said on another
//    weekday (nextWeekWhy), each a line in the read-back;
//  - a kind word said plainly beside a day ("the match on Sunday") that
//    another event's title that day holds too (kindTwins): asked about;
//  - spans of days: words beside from and to (plainSpan), a span said only
//    in words (spanInWords, with "the rest of the season" and "until
//    Christmas"), two days joined (joinedDays), and a time on a span's
//    first or last day (edgeTime).
//
// Plain words, after filler (the, a, on, for, at, of, this, coming, 's,
// his, her, footy, please, and the like): a day said in full or written, or
// the `date` given apart; "next" with no day beside it; kind words of one
// kind; a clock time, or a part of the day with a day or "next"; a round.
// Not plain: "next Saturday" said on another weekday, "tomorrow" or
// "tonight" just after midnight, letters of another script, two refs, and
// anything to be matched against a name.
import { findDay, findOneDay, findRange, awayFrom, fmtDay, addDaysISO, weekdayOf, isBareWeekday, daysBetween, DAY_NAMES } from "@/lib/mcp/when";
import { readTimes, refIn, refsIn, fold, readable, eventsBetween, groupEvents, groupRef } from "@/lib/mcp/refs";

// Pronouns and the game's own names say nothing about which event: "his
// game on Saturday" and "footy training Thursday" are plain.
const FILLER = new Set(["the", "a", "an", "on", "for", "at", "of", "this", "coming", "upcoming", "up", "s", "please", "one", "our", "my", "is", "in", "it", "his", "her", "their", "your", "footy", "soccer", "football"]);
const KIND = {
  game: "game", games: "game", match: "game", matches: "game", fixture: "game", fixtures: "game",
  training: "training", trainings: "training", practice: "training", practices: "training", session: "training", sessions: "training",
  carnival: "carnival", carnivals: "carnival", event: "event", events: "event"
};
const PARTS = new Set(["morning", "afternoon", "arvo", "evening", "night"]);
// A day as findDay matched it, said plainly: not a weekday's short form on
// its own ("sun" may be Sun Valley's), and never "last" or "yesterday".
const PLAIN_DAY = /^(?:today|tonight|tomorrow|tmrw|tmr|this (?:morning|afternoon|evening|arvo)|(?:(?:this|next|coming|on) )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))$/;

// Words as the finder reads them (lib/mcp/refs.js fold): fullwidth letters
// and accents folded to plain ones, so a word the finder can match is a
// word here too ("Ｒｏｖｅｒｓ" was once dropped here and matched there).
const latin = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const wordsOf = (text) => latin(text).toLowerCase().replace(/[‘’]/g, "'").replace(/'s\b/g, " ").split(/[^a-z0-9]+/).filter(Boolean);
// Letters of another script ("星期六 game", "next 土曜日"): neither the gate
// nor the finder reads them, so the words beside them were read alone, and
// "星期六 game" (Saturday's game) saved Wednesday's.
const foreign = (s) => /\p{L}/u.test(latin(s).replace(/[a-z]/gi, ""));

// The words left once every day in them is taken out (`rest`), and each
// day as said (`said`), or null when a day there isn't said plainly. A
// written date always is (findDay checks its weekday). In the `date` given
// apart (`apart`) any one day is: it names only the day. So, in `event`, is
// a weekday alone ("Sat", "Sat game") that a written `date` falls on
// (`dateWeekday`): it only agrees with that date.
function withoutDays(text, todayISO, apart = false, dateWeekday = null) {
  let rest = String(text || "");
  const days = [];
  for (let d = findDay(rest, todayISO), n = 0; d && n < 6; d = findDay(rest, todayISO), n++) {
    if (d.error) return null;
    const said = d.matched.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
    if (/\b(?:last|yesterday)\b/.test(said)) return null;
    const agrees = dateWeekday != null && isBareWeekday(said.replace(/^on\s+/, "")) && weekdayOf(d.iso) === dateWeekday;
    if (!apart && !agrees && !/\d/.test(said) && !PLAIN_DAY.test(said)) return null;
    days.push({ said, iso: d.iso });
    rest = d.rest;
  }
  return { rest, days };
}

// "Next Saturday" said on a Thursday may be the 12th or the 19th: people say
// it both ways. The finder takes the first after today, and a parent who
// meant the 19th once had Mia marked out of the 12th's game. Only said on
// that weekday is it surely the one after today's ("this Saturday" being
// today). Returns { why, otherDay } for one that may mean either, else null.
const NEXT_WEEKDAY = /^next (sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/;
// The same for a day said on its own (a span's from or to).
export const nextWeekIn = (text, todayISO) => nextWeekWhy(withoutDays(text, todayISO, true)?.days || [], todayISO);
export function nextWeekWhy(days, todayISO) {
  for (const d of days) {
    const m = NEXT_WEEKDAY.exec(d.said);
    if (!m || DAY_NAMES[weekdayOf(todayISO)].toLowerCase() === m[1]) continue;
    const other = addDaysISO(d.iso, 7);
    return { why: `"Next ${m[1][0].toUpperCase()}${m[1].slice(1)}" may mean ${fmtDay(d.iso, todayISO)} or ${fmtDay(other, todayISO)}.`, otherDay: other, said: m[0] };
  }
  return null;
}

// Before 4am, "tomorrow" may well mean the day that has just begun: said at
// 12:20am on Saturday about the Saturday game, it once saved the reply or
// the fruit on Sunday's. So may "tonight" mean the night still going, not
// the coming one: it once put the fruit on that morning's game. Not plain
// then, so it's read back with its date, saying why.
const LATE = "04:00";
export function lateNight(words, todayISO, nowHHMM) {
  if (nowHHMM >= LATE) return "";
  const said = String(words || "").toLowerCase();
  if (/\b(?:tomorrow|tmrw|tmr)\b/.test(said)) return `Just after midnight, "tomorrow" may mean today, ${fmtDay(todayISO)}, not ${fmtDay(addDaysISO(todayISO, 1))}.`;
  if (/\btonight\b/.test(said)) return `Just after midnight, "tonight" may mean the night just gone, not ${fmtDay(todayISO)}.`;
  return "";
}
// The other day lateNight's words may mean, for a read-back to name what's
// on it with refs: today for "tomorrow", yesterday for "tonight". Said only
// as a day, it left the person to work out which event that was.
export function lateOther(words, todayISO, nowHHMM) {
  if (nowHHMM >= LATE) return null;
  const said = String(words || "").toLowerCase();
  if (/\b(?:tomorrow|tmrw|tmr)\b/.test(said)) return todayISO;
  if (/\btonight\b/.test(said)) return addDaysISO(todayISO, -1);
  return null;
}

// What an event's words say: { plain: true, ref } for a ref that names one
// event (a game's, or a session's with its date), the only words a change
// is saved by; { plain: true, dayISO, kind, kindWords } for plain words;
// else { plain: false, why?, otherDay? } (`why`: a line for the read-back,
// when the words are plain words that may mean another day than the one
// read; `otherDay`: that day, for "next Saturday", so the read-back can name
// what's on it too). `what` is set_availability's kind of event, which
// counts as a kind word; `kindWords` are those said in the words themselves.
// `nowHHMM`: Brisbane's clock.
const ONLY_REF = /^(?:game|session|round):\s*[A-Za-z0-9_-]+(?:@\d{4}-\d{2}-\d{2})?$/i;
export function plainEvent({ event = "", date = "", what = "" } = {}, todayISO, nowHHMM = "12:00") {
  const read = readPlain({ event, date, what }, todayISO, nowHHMM);
  // Not the ref's own words: "session" in "session:ev" says nothing of its kind.
  const words = refIn(event) ? `${refIn(event).rest} ${date}` : `${event} ${date}`;
  return read.plain ? read : { ...read, saidKind: kindSaid(words, what) };
}
// The one kind of event the words say (`what` counts), or null for none or
// two: what a read-back's other reading of a day ("next Sunday") lists.
// Taken from the event found instead, a carnival once said the Sunday after
// "has no carnival", passing over its league game and the Charity match.
function kindSaid(text, what) {
  const kinds = new Set(KIND[what] ? [KIND[what]] : []);
  for (const w of wordsOf(String(text || "").replace(/\bgala days?\b/gi, " carnival "))) if (KIND[w]) kinds.add(KIND[w]);
  return kinds.size === 1 ? [...kinds][0] : null;
}
function readPlain({ event, date, what }, todayISO, nowHHMM) {
  // Two refs name two events: a change names one.
  if (refsIn(`${event} ${date}`).length > 1) return { plain: false };
  const ref = refIn(event);
  if (ref) {
    // Only a ref sent as the tools print it saves: the event is that one ref
    // and nothing else, and a session's carries its date. Words beside it
    // are read back with the ref the finder takes from them, never saved by:
    // "session:s1 next Thursday" once let words pick the week, and a printed
    // name cut short once lost its ref and saved what the words left named.
    const alone = ONLY_REF.test(String(event).trim().replace(/^["'“‘`(\[]+|["'”’`)\].,;]+$/g, "").trim());
    if (alone && (ref.kind !== "session" || ref.occ)) return { plain: true, ref };
    if (ref.kind !== "session" || ref.occ) return { plain: false };
    // A session's ref without its date names a week only by the words
    // beside it, and words never save: "session:s1" with "17 Dec", or with
    // "tomorrow" just after midnight, once saved a week the person may not
    // have meant. It's read back with its dated ref, saying why the words
    // may mean another day (`undated`: the ref, for refElsewhere).
    const next = nextWeekIn(`${ref.rest} ${date}`, todayISO);
    const why = [lateNight(`${event} ${date}`, todayISO, nowHHMM), next?.why].filter(Boolean).join(" ");
    const otherDay = next?.otherDay || lateOther(`${event} ${date}`, todayISO, nowHHMM);
    return { plain: false, undated: ref, ...(why ? { why } : {}), ...(otherDay ? { otherDay } : {}) };
  }
  // Words with nothing the finder can read ("星期六", "⚽", "-") say nothing
  // plainly: read as no words, they took the next event. Nor do words beside
  // letters of another script.
  if ([event, date].some((x) => String(x || "").trim() && (!readable(x) || foreign(x)))) return { plain: false };
  const apart = findDay(date, todayISO);
  const dateWeekday = apart?.iso && /\d/.test(apart.matched) ? weekdayOf(apart.iso) : null;
  const inEvent = withoutDays(event, todayISO, false, dateWeekday);
  const inDate = withoutDays(date, todayISO, true);
  if (inEvent == null || inDate == null) return { plain: false };
  // The day as the finder reads it: every day said must be the same one,
  // and a weekday word that disagrees with a date may be a name's.
  const day = findOneDay([event, date].filter(Boolean).join(" "), todayISO);
  if (day?.error || day?.retry) return { plain: false };
  const next = nextWeekWhy([...inEvent.days, ...inDate.days], todayISO);
  const why = [lateNight(`${event} ${date}`, todayISO, nowHHMM), next?.why].filter(Boolean).join(" ");
  const otherDay = next?.otherDay || lateOther(`${event} ${date}`, todayISO, nowHHMM);
  const not = { plain: false, ...(why ? { why } : {}), ...(otherDay ? { otherDay } : {}) };
  if (why) return not;
  const rest = readTimes(`${inEvent.rest} ${inDate.rest}`).rest.toLowerCase().replace(/\bgala days?\b/g, " carnival ").replace(/\b(?:round|rd|r)\s*\d{1,2}\b/g, " ");
  const kinds = new Set(KIND[what] ? [KIND[what]] : []);
  const kindWords = [];
  const words = wordsOf(rest);
  for (const w of words) {
    if (KIND[w]) { kinds.add(KIND[w]); kindWords.push(w); }
    else if (!FILLER.has(w) && !PARTS.has(w) && w !== "next") return not;
  }
  if (kinds.size > 1) return not;
  // "Next" beside a day says two things: "next game today" once kept the
  // finder from asking about today's game already played, and "Saturday
  // next game" may be the Saturday after. A part of the day with no day
  // ("in the morning", said in the evening) took the next morning's event,
  // however many days away.
  if (words.includes("next") && day?.iso) return not;
  if (words.some((w) => PARTS.has(w)) && !day?.iso && !words.includes("next")) return not;
  return { plain: true, dayISO: day?.iso || null, kind: [...kinds][0] || null, kindWords };
}

// Words that say nothing about which event: filler and pronouns alone ("it",
// "this one", "the one", "her one", "that"). A change named so is asked
// "Which game or session?", as one with no words is: read as words, they
// found the next event of any kind, and once read that back for the person
// to confirm. Not "coming" or "upcoming": "the upcoming one" is the next.
const NOTHING = new Set([...FILLER, "that", "these", "those", "him", "them", "its", "same", "ones"].filter((w) => !["coming", "upcoming", "up"].includes(w)));
export const saysNothing = (text) => {
  const words = wordsOf(text);
  return words.length > 0 && !foreign(text) && words.every((w) => NOTHING.has(w));
};

const kindOf = (g) => (g.kind === "game" ? "game" : g.what === "carnival" ? "carnival" : g.what === "event" ? "event" : "training");

// Other events on the day of the one found (`g`) whose own title holds a
// kind word of the kind said: "the match on Sunday" took Sunday's league
// game in one step, never asking about the "Charity match vs Wolves" that
// afternoon, though "Sunday" alone asks between the two. The kind word
// tells them apart no better than the day does. Only for plain words (a ref
// names one), and only titles (a session's) of another kind: the same kind
// is the finder's to ask about already. Returns those events' groups.
// A title is tested for the word said, or a word that means the same
// ("match" for "game"), never the whole kind: "session" is in "Team photo
// session" and "Parents' information session", and "training Thursday"
// once asked about those.
const SAME_WORD = [/\b(?:games?|match(?:es)?|fixtures?)\b/, /\b(?:trainings?|practices?)\b/, /\bsessions?\b/, /\b(?:carnivals?|gala days?)\b/, /\bevents?\b/];
export function kindTwins(doc, read, g, todayISO) {
  if (!read?.plain || read.ref || !read.kindWords?.length || !g?.dateISO) return [];
  const said = SAME_WORD.filter((re) => read.kindWords.some((w) => re.test(w)));
  const day = groupEvents(doc, eventsBetween(doc, g.dateISO, g.dateISO, todayISO));
  return day.filter((x) => x.kind === "session" && groupRef(x) !== groupRef(g) && kindOf(x) !== kindOf(g) && said.some((re) => re.test(fold(x.s.title))));
}

// Spans of days said in words: "this weekend", "next week", "the next two
// weeks", "for a fortnight", "3 days". Not "every week" or "each week",
// which say every event, as "all" does (it was once read as this week),
// nor "last week".
const COUNT = "\\d{1,3}|a|one|two|three|four|five|six|seven|eight|nine|ten";
const NUMBERS = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const SPAN_WORDS = new RegExp(`(?<!\\b(?:every|each|last|past|previous)\\s)\\b(?:(?:this|next|the|coming|upcoming|for|over|a)\\s+)*(?:weekend(?:\\s+after\\s+next)?|week(?:\\s+after\\s+next)?|fortnight|(?:${COUNT})\\s+(?:weeks?|days?))\\b`, "g");
const EVERY = /\b(?:every|each)\s+(?:week|day)\b/g;
const SPAN_FILLER = new Set(["all", "every", "any", "each", "over", "during", "across", "whole"]);
const ALL = new Set(["all", "every", "any", "each"]);
const PLURAL = /^(?:games|matches|fixtures|trainings|practices|sessions|events|carnivals)$/;
// Said with no "the", training is all of it: "out of training next week".
const MASS = new Set(["training", "practice"]);
const lower = (s) => latin(s).toLowerCase().replace(/[‘’]/g, "'");

// The days a span in words names, as findRange reads it: { from, to }, or
// { days } for one it can't place but whose length is said ("two weeks"),
// or null. findRange's own fallback, the next 14 days, is what it gives
// words it can't read at all: those once stated false dates ("the next two
// days is Thu 10 Dec to Wed 23 Dec").
const UNREAD = 9999;
function spanOf(words, todayISO) {
  let r = null;
  try { r = findRange(words, todayISO, { defaultDays: UNREAD }); } catch { r = null; }
  if (r && daysBetween(r.from, r.to) + 1 !== UNREAD) return r;
  const m = new RegExp(`\\b(${COUNT})\\s+(weeks?|days?)\\b`).exec(words);
  if (m) return { days: (NUMBERS[m[1]] || Number(m[1])) * (/^week/.test(m[2]) ? 7 : 1) };
  return /\bfortnight\b/.test(words) ? { days: 14 } : null;
}

// "Next weekend" said on a weekday may be the coming one or the one after,
// as "next Saturday" may (nextWeekWhy). Said on a Saturday or Sunday, this
// weekend is under way and the next is the one after.
function weekendWhy(phrase, todayISO) {
  const wd = weekdayOf(todayISO);
  if (!/\bnext\s+weekend\b/.test(phrase) || wd === 0 || wd === 6) return null;
  const sat = addDaysISO(todayISO, 6 - wd), later = addDaysISO(sat, 7);
  const both = (d) => `${fmtDay(d, todayISO)} to ${fmtDay(addDaysISO(d, 1), todayISO)}`;
  return `"next weekend" may mean ${both(sat)} or ${both(later)}.`;
}

// What a span of days (set_availability's from and to) may have beside it:
// words that only say it again, never words that pick some of its events.
// A day, a weekday ("Thursday training" with a team that also trains on
// Tuesdays), a time, a part of the day, a round, "next", a ref or a `date`
// once narrowed nothing, and the reply went to every event in the span of
// the kind said. What may stand: filler; "all", "every", "any", "each"; the
// span's own kind (`what`; for "everything", "everything" and "events"),
// in the plural, or with "all" or the like ("training" alone is all of it);
// and a span in words that covers the same events ("this weekend" beside
// from Saturday to Sunday; "the next two weeks"). `covers(from, to)`: the
// events between two days, as keys, so days already gone or with nothing
// on make no difference. Returns null, or { ask } (a question with the
// days), { narrow } (words that pick some of the span's events, which the
// tool names), or { one } (a kind word for one event, "the game", "an
// event": asked when the span holds more than one).
export function plainSpan({ event = "", date = "", what = "" } = {}, span, todayISO, { covers = null } = {}) {
  const said = [event, date].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
  if (!said) return null;
  // A time away ("in two weeks") names one event then, not the span's days.
  if (String(date || "").trim() || refIn(event) || !readable(event) || foreign(event) || awayFrom(event, todayISO)) return { narrow: true };
  const text = lower(event);
  const from = (r) => (r.from < todayISO ? todayISO : r.from);
  const same = (a, b) => (a.from === b.from && a.to === b.to) || (!!covers && covers(from(a), a.to).join("|") === covers(from(b), b.to).join("|"));
  for (const m of text.matchAll(SPAN_WORDS)) {
    const phrase = m[0].trim();
    const its = spanOf(phrase, todayISO);
    if (!its) return { narrow: true };
    const long = daysBetween(span.from, span.to) + 1;
    if (its.days && Math.abs(long - its.days) > 1) return { ask: `"${phrase}" is ${its.days} days, but from and to say ${long}: ${fmtDay(span.from, todayISO)} to ${fmtDay(span.to, todayISO)}. Which days?` };
    if (its.days) continue;
    if (!same(its, span)) return { ask: `"${phrase}" is ${fmtDay(its.from, todayISO)} to ${fmtDay(its.to, todayISO)}, but from and to say ${fmtDay(span.from, todayISO)} to ${fmtDay(span.to, todayISO)}. Which days?` };
    const why = weekendWhy(phrase, todayISO);
    if (why) return { ask: `${why} Ask the person which, then send from and to as dates.` };
  }
  const own = (w) => (what === "everything" ? w === "everything" || KIND[w] === "event" : KIND[w] === what);
  const rest = wordsOf(text.replace(EVERY, " all ").replace(SPAN_WORDS, " "));
  if (!rest.every((w) => FILLER.has(w) || SPAN_FILLER.has(w) || own(w))) return { narrow: true };
  const counted = rest.some((w) => ALL.has(w));
  const one = rest.some((w, i) => own(w) && w !== "everything"
    && (["a", "an", "one"].includes(rest[i - 1]) || (!counted && !PLURAL.test(w) && !(MASS.has(w) && rest[i - 1] !== "the"))));
  return one ? { one: true } : null;
}

// A span said only in `event`, with no from and to ("Mia's out for the next
// two weeks", sent as event "the next two weeks"): its days, and the kind
// said with it when `what` isn't given. It was once matched as an event's
// name, and answered that nothing matched "two weeks", as if nothing needed
// doing. Null for anything else: other words beside it are the finder's. So
// is a time away ("in two weeks", "in a fortnight", "in 3 days", "a week
// away": lib/mcp/when.js awayFrom), which is one event that far off: read
// as a span from today, it once took every game until then.
export function spanInWords({ event = "", date = "", what = "" } = {}, todayISO, { seasonEnd = null } = {}) {
  if (String(date || "").trim() || refIn(event) || foreign(event) || awayFrom(event, todayISO)) return null;
  const text = lower(event);
  const open = openSpan(text, todayISO, seasonEnd);
  if (open) return open;
  const phrases = [...text.matchAll(SPAN_WORDS)].map((m) => m[0].trim());
  if (phrases.length !== 1) return null;
  const its = spanOf(phrases[0], todayISO);
  if (!its?.from || its.to < todayISO) return null;
  const rest = wordsOf(text.replace(EVERY, " all ").replace(SPAN_WORDS, " "));
  if (!rest.every((w) => FILLER.has(w) || SPAN_FILLER.has(w) || KIND[w] || w === "everything")) return null;
  const kinds = [...new Set(rest.filter((w) => KIND[w]).map((w) => KIND[w]))];
  if (kinds.length > 1) return null;
  return { from: its.from < todayISO ? todayISO : its.from, to: its.to, what: what || kinds[0] || (rest.includes("everything") ? "everything" : "") };
}

// A span with no last day said as a date: "the rest of the season", "till
// the end of the season" (today to the season's last day, `seasonEnd`),
// "the rest of the year", "until Christmas" or "until Sat 19 Dec" (today to
// that day). Matched as an event's name, they once answered that nothing
// matched "rest season", words the person never said. { from, to, what,
// left, why? } (`left`: the words beside the span; `why`: that "until" may
// or may not take in the day it names, and that "next Saturday" may mean
// the one after), { unread } for "until" and words with no day in them
// ("until she's better"), or null.
// "End of season" alone may be an event's name ("End of Season BBQ"), so
// it's a span only after "till", "until" or "to".
const TO_END = /\b(?:(?:the\s+)?(?:rest|remainder)\s+of|(?:till|until|til|up\s+to|to)\s+(?:the\s+)?end\s+of)\s+(?:the\s+|this\s+)?(season|year)\b/;
const UNTIL = /\b(?:till|until|til|up\s+(?:to|until))\s+(.+)$/;
const OPEN_FILLER = new Set(["from", "now", "today", "out", "off", "away"]);
function openSpan(text, todayISO, seasonEnd) {
  const end = TO_END.exec(text);
  const until = end ? null : UNTIL.exec(text);
  const m = end || until;
  if (!m) return null;
  const rest = wordsOf(text.slice(0, m.index) + " " + text.slice(m.index + m[0].length));
  const kinds = [...new Set(rest.filter((w) => KIND[w]).map((w) => KIND[w]))];
  if (kinds.length > 1 || !rest.every((w) => FILLER.has(w) || SPAN_FILLER.has(w) || OPEN_FILLER.has(w) || KIND[w] || w === "everything")) return null;
  const what = kinds[0] || (rest.includes("everything") ? "everything" : "");
  const left = rest.filter((w) => !OPEN_FILLER.has(w)).join(" ");
  const span = (to, extra = {}) => (to && to >= todayISO ? { from: todayISO, to, what, left, ...extra } : null);
  const year = todayISO.slice(0, 4);
  if (end) return span(end[1] === "season" ? seasonEnd || `${year}-12-31` : `${year}-12-31`);
  const day = until[1].trim();
  if (/^(?:christmas|xmas)(?:\s+day)?$/.test(day)) return span(`${year}-12-25`);
  if (/^christmas\s+eve$/.test(day)) return span(`${year}-12-24`);
  if (/^(?:the\s+)?new\s+year(?:'?s)?(?:\s+day)?$/.test(day)) return span(`${year}-12-31`);
  const d = findDay(day, todayISO);
  if (d?.iso && wordsOf(d.rest || "").every((w) => FILLER.has(w))) {
    const why = [`"Until" may or may not take in ${fmtDay(d.iso, todayISO)} itself.`, nextWeekIn(day, todayISO)?.why].filter(Boolean).join(" ");
    return span(d.iso, { why });
  }
  return d ? null : { unread: m[0].trim() };
}

// Two or more days joined in one event ("Saturday and Sunday", "Sat 12 Dec,
// Sun 13 Dec"): each part names a day. Their dates, or null. One reply is
// for one event, and "Which day is it?" read as if the person had said two
// different things.
// Each part must be a day said plainly and nothing else but kind words and
// filler ("Saturday's game and Sunday's"): "Round 13 vs Sun Valley, Sat 23
// Jan" is one event's name and date, not two days.
export function joinedDays(text, todayISO) {
  const ds = joinedParts(text, todayISO);
  const isos = ds ? [...new Set(ds.map((d) => d.iso))].sort() : [];
  return isos.length > 1 ? isos : null;
}
// Each day joined, as said: [{ said, iso }], or null.
function joinedParts(text, todayISO) {
  if (refIn(text)) return null;
  const parts = String(text || "").split(/\s*(?:\band\b|&|\+|,)\s*/i).filter((x) => x.trim());
  if (parts.length < 2) return null;
  const days = parts.map((x) => withoutDays(x, todayISO));
  const alone = (d) => d?.days.length === 1 && wordsOf(d.rest).every((w) => FILLER.has(w) || KIND[w] || PARTS.has(w));
  return days.every(alone) ? days.map((d) => d.days[0]) : null;
}
// Days joined in one reply's event, read as joinedDays reads them, with why
// any of them may mean another day and that other reading's days, as one
// day said alone gets (plainEvent): "next Saturday and Sunday" said on a
// Thursday may be the weekend after (each weekday said, "this" aside, moves
// a week), and "tomorrow and Monday" just after midnight may start today.
// Read back without those, the first weekend's refs could be sent for the
// second. Returns { plain: false, days, saidKind, why?, otherDays? }, or null.
export function joinedRead(text, todayISO, nowHHMM = "12:00", what = "") {
  const days = joinedDays(text, todayISO);
  if (!days) return null;
  const ds = joinedParts(text, todayISO);
  const next = nextWeekWhy(ds, todayISO);
  const late = lateNight(text, todayISO, nowHHMM);
  const moves = (d) => (next && /^(?:on |next |coming )?(?:sun|mon|tues|wednes|thurs|fri|satur)day$/i.test(d.said) ? 7
    : late && /\b(?:tomorrow|tmrw|tmr|tonight)\b/i.test(d.said) ? -1 : 0);
  const other = [...new Set(ds.map((d) => addDaysISO(d.iso, moves(d))))].sort();
  const why = [late, next?.why].filter(Boolean).join(" ");
  return { plain: false, days, saidKind: kindSaid(text, what), ...(why ? { why } : {}), ...(other.join() !== days.join() ? { otherDays: other } : {}) };
}

// What a span's first or last day says beside it that isn't a whole day: a
// clock time or a part of the day ("from Saturday arvo", "until Thursday
// 5pm", "from tonight"). from and to take whole days, so "from Saturday
// arvo" once wrote Saturday's 8:30am game. Returns { from: "HH:MM" } or
// { to: "HH:MM" } as the edge of the time said, or null.
const PART_SPAN = { morning: ["00:00", "12:00"], afternoon: ["12:00", "18:00"], arvo: ["12:00", "18:00"], evening: ["17:00", "24:00"], night: ["17:00", "24:00"], tonight: ["17:00", "24:00"] };
export function edgeTime(words, end = false) {
  const t = readTimes(words).times;
  if (t.length) return end ? t.sort().pop() : t.sort()[0];
  const part = wordsOf(words).find((w) => PART_SPAN[w]);
  return part ? PART_SPAN[part][end ? 1 : 0] : null;
}
