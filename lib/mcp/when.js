// Dates and times for AI assistants: always Brisbane's (UTC+10, no daylight
// saving), never the server's clock, which runs on UTC. Before 10am in
// Brisbane the server's "today" is still yesterday, so nothing here calls
// new Date() without a time, and nothing calls the site helpers that do
// (nextFixture, isPastGame, activeOn or occurrences without a date).
//
// Dates are "yyyy-mm-dd" strings throughout, worked on as UTC midnights, so
// adding a day or naming a weekday never depends on the server's time zone.
// What people say ("Saturday", "next week", "13 Dec") is read here; the
// assistant can always send an ISO date instead. Words that name a day that
// doesn't add up are never guessed at: they come back as a question.
import { ToolError } from "@/lib/mcp/errors";

const DAY_MS = 86400000;
const pad = (n) => String(n).padStart(2, "0");
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = MONTH_NAMES.map((m) => m.slice(0, 3));

const WEEKDAYS = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6
};
const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5,
  jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

// { todayISO, nowHHMM, weekday } in Brisbane for a moment (default: now).
export function brisbaneClock(now = Date.now()) {
  const d = new Date(Number(now) + 10 * 3600 * 1000);
  return {
    todayISO: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    nowHHMM: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    weekday: d.getUTCDay()
  };
}

const ms = (iso) => Date.parse(iso + "T00:00:00Z");
export const isISODate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
export const addDaysISO = (iso, n) => new Date(ms(iso) + n * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = (iso) => new Date(ms(iso)).getUTCDay();
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY_MS);

// The Monday of the week a date is in (weeks run Monday to Sunday here).
export const mondayOf = (iso) => addDaysISO(iso, -((weekdayOf(iso) + 6) % 7));

// "Sat 13 Dec", with the year when it isn't this year's.
export function fmtDay(iso, todayISO = null) {
  if (!isISODate(iso)) return "date to be confirmed";
  const d = new Date(ms(iso));
  const base = `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  return todayISO && iso.slice(0, 4) !== todayISO.slice(0, 4) ? `${base} ${iso.slice(0, 4)}` : base;
}

// "today", "tomorrow", "yesterday", else "Sat 13 Dec".
export function dayWords(iso, todayISO) {
  if (!isISODate(iso)) return "date to be confirmed";
  if (todayISO) {
    const n = daysBetween(todayISO, iso);
    if (n === 0) return `today (${fmtDay(iso, todayISO)})`;
    if (n === 1) return `tomorrow (${fmtDay(iso, todayISO)})`;
    if (n === -1) return `yesterday (${fmtDay(iso, todayISO)})`;
  }
  return fmtDay(iso, todayISO);
}

// "08:30" -> "8:30am", "18:00" -> "6pm". Anything else is passed through.
export function speakTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "").trim());
  if (!m) return String(t || "").trim();
  const h = Number(m[1]), min = m[2];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${min === "00" ? "" : ":" + min}${h < 12 ? "am" : "pm"}`;
}

// "17:30" and "18:30" -> "5:30–6:30pm"; one time alone as speakTime.
export function speakWindow(start, end) {
  if (!start) return "";
  if (!end) return speakTime(start);
  const a = speakTime(start), b = speakTime(end);
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${sameHalf ? a.slice(0, -2) : a}–${b}`;
}

// "HH:MM" plus minutes, within the day.
export function shiftHHMM(t, mins) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ""));
  if (!m) return "";
  let total = (Number(m[1]) * 60 + Number(m[2]) + mins) % 1440;
  if (total < 0) total += 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const fold = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

// The words for days and months, longest first within each name.
const WD_WORDS = "sunday|sun|monday|mon|tuesday|tues|tue|wednesday|weds|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat";
const MONTH_WORDS = "january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec";

// A date from a day+month with no year: the first one that is at most two
// months gone. In December "12 Jan" is next January; in January "20 Dec" is
// last month, not next December.
function nearYear(month, day, todayISO) {
  const y = Number(todayISO.slice(0, 4));
  for (const yy of [y - 1, y, y + 1]) {
    const iso = `${yy}-${pad(month + 1)}-${pad(day)}`;
    if (isISODate(iso) && daysBetween(iso, todayISO) <= 61) return iso;
  }
  return null;
}

// The next date on or after `from` that falls on a weekday.
const nextWeekday = (from, wd) => addDaysISO(from, (wd - weekdayOf(from) + 7) % 7);

// The day a weekday names near today: "last Saturday" the latest before
// today, "next Saturday" the first after today, and "Saturday", "this
// Saturday" or "coming Saturday" the first on or after today.
function weekdayNear(rel, wd, todayISO) {
  if (rel === "last") return addDaysISO(todayISO, -(((weekdayOf(todayISO) - wd + 7) % 7) || 7));
  if (rel === "next") return nextWeekday(addDaysISO(todayISO, 1), wd);
  return nextWeekday(todayISO, wd);
}

// "This", "next", "last" and "coming Saturday" each name one day, so a date
// written with one has to be that day: "next Saturday 19 Dec" said on
// Thursday the 10th is a question, as "next Saturday" is the 12th. ("On
// Saturday 19 Dec" only has to be a Saturday.) Null when they agree.
function relWeekdayClash(rel, wdWord, iso, todayISO) {
  if (!rel || rel === "on") return null;
  const its = weekdayNear(rel, WEEKDAYS[wdWord], todayISO);
  // "Coming Thursday" said on a Thursday may be today or a week today.
  if (comingToday(rel, wdWord, todayISO) && iso === addDaysISO(todayISO, 7)) return null;
  return its === iso ? null : `"${rel} ${wdWord}" is ${fmtDay(its, todayISO)}, not ${fmtDay(iso, todayISO)}. Which day is it?`;
}

// "today", "tomorrow" and "yesterday" as dates.
const relDay = (w, todayISO) => (w === "yesterday" ? addDaysISO(todayISO, -1) : /^(tomorrow|tmrw|tmr)$/.test(w) ? addDaysISO(todayISO, 1) : todayISO);

// A written date may come with a weekday or a "today" in front, as the tools
// print them ("Sat 19 Dec", "today (Thu 10 Dec)", "Saturday, 19 December"),
// or after it ("19 Dec (Sat)"). Those words are part of the date, so they are
// checked against it, never read on their own: "Sat 19 Dec" is the 19th, not
// the coming Saturday.
const REL_WORDS = "today|tonight|tomorrow|tmrw|tmr|yesterday";
const LEAD = `(?:\\b(?<rel>${REL_WORDS})\\b\\s*[(,]?\\s*)?(?:\\b(?:(?<rw>this|next|last|coming|on)\\s+)?(?<wd>${WD_WORDS})\\b\\s*[(,]?\\s*)?`;
// (A weekday that starts another date, as in "Sat 12 Dec, Sun 13 Dec", is
// that date's. One with a word straight after it is left to be read on its
// own, as it may be a name's: "Sun 13 Dec, Sun Valley" once took the second
// "Sun" as the 13th's weekday, leaving "Valley" to match Fortitude Valley.
// Not when that word is a kind of event or a part of the day: "Sat 19 Dec
// Sun game" names two days, and is asked about, as no name holds "Sun game".)
const DAY_PART = "games?|match(?:es)?|fixtures?|trainings?|practices?|sessions?|carnivals?|events?|morning|afternoon|evening|arvo|night";
const TRAIL = `(?:\\s*[(,]?\\s*(?:(?<wd2>${WD_WORDS})|(?<rel2>${REL_WORDS}))\\b(?!\\s+(?!(?:${DAY_PART})\\b)[a-z])(?![,(]?\\s*(?:the\\s+)?(?:\\d|(?:${MONTH_WORDS})\\b))\\)?)?`;
const WRITTEN = [
  // 2026-12-13
  [new RegExp(`${LEAD}\\b(?<y>\\d{4})-(?<m>\\d{2})-(?<d>\\d{2})\\b${TRAIL}`), (g) => ({ y: g.y, month: Number(g.m) - 1, day: Number(g.d) })],
  // 13 Dec · 13th of December 2026 · the 13th of Dec
  [new RegExp(`${LEAD}(?:the\\s+)?\\b(?<d>\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(?<mon>${MONTH_WORDS})\\b(?:,?\\s+(?<y>\\d{4})\\b)?${TRAIL}`), (g) => ({ y: g.y, month: MONTHS[g.mon], day: Number(g.d) })],
  // Dec 13 · December 13th, 2026
  [new RegExp(`${LEAD}\\b(?<mon>${MONTH_WORDS})\\s+(?:the\\s+)?(?<d>\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(?<y>\\d{4})\\b)?${TRAIL}`), (g) => ({ y: g.y, month: MONTHS[g.mon], day: Number(g.d) })],
  // 13/12 · 13/12/26 · 13/12/2026: day first, as Australians write it.
  [new RegExp(`${LEAD}\\b(?<d>\\d{1,2})\\/(?<m>\\d{1,2})(?:\\/(?<y>\\d{4}|\\d{2}))?\\b${TRAIL}`), (g) => ({ y: g.y && (g.y.length === 2 ? String(2000 + Number(g.y)) : g.y), month: Number(g.m) - 1, day: Number(g.d) })]
];

// What follows a number when it's a time of day: "8:30", "9 a.m.", "9pm",
// "9 o'clock", "9 hrs", "12 noon", "9 in the morning".
const TIME_AFTER = `[:.]\\d|\\s*(?:[ap]\\.?\\s?m\\b|o'?clock\\b|hrs?\\b|noon\\b|in the (?:morning|afternoon|evening|arvo)\\b)`;

// The words with the part that named a day taken out, for a caller to read
// the rest ("Saturday's game" leaves "'s game").
const cut = (t, m) => (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim();
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
const longDate = (iso) => `${Number(iso.slice(8))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

// "Saturday next" is "next Saturday", not the coming Saturday: read as the
// weekday alone, said on a Saturday it took that morning's game, already
// played. Not before a word that "next" says something of ("Saturday next
// week" is that week's Saturday; "Saturday, next game" its game).
const WEEKDAY_NEXT = new RegExp(`\\b(${WD_WORDS})\\s+next\\b(?!\\s+(?:week|weekend|fortnight|month|year|season|games?|match(?:es)?|fixtures?|trainings?|sessions?|events?|carnivals?|one|time|round))`, "g");

// One day out of words, or null. Returns { iso, matched, rest }: `matched` is
// the text that named it and `rest` the words without it. Words that name a
// day that doesn't exist or doesn't add up ("31 Feb", "Fri 19 Dec" when the
// 19th is a Saturday, "tomorrow (Fri 11 Dec)" said on a Friday) give
// { error } instead, a question to put to the person: a reply must never go
// to a guessed day.
//   2026-12-13 · 13 dec · 13th december · dec 13 · 13/12 · 13/12/2026, each
//     with or without a weekday or "today" in front (sat 13 dec)
//   today · tonight · tomorrow · yesterday
//   saturday the 13th · sat 13th · sat 13: the Saturday near today that is
//     the 13th (sat 9 is a question: the 9th, or 9 o'clock?)
//   saturday / sat / this saturday: the next Saturday on or after today
//     (also with a time after it: saturday 9 a.m.)
//   next saturday · saturday next: the next one after today (never today)
//   last saturday: the most recent one before today
// "This", "next", "last" or "coming" with a date must name that date.
export function findDay(text, todayISO) {
  // "This coming Saturday" is "coming Saturday": the "this" adds nothing.
  const thisComing = /\bthis coming\b/.test(fold(text));
  const t = fold(text).replace(/\bthis coming\b/g, "coming").replace(WEEKDAY_NEXT, "next $1");
  if (!t) return null;
  for (const [re, parts] of WRITTEN) {
    const m = re.exec(t);
    if (!m) continue;
    const g = m.groups;
    const { y, month, day } = parts(g);
    const on = (yy) => `${yy}-${pad(month + 1)}-${pad(day)}`;
    let iso = y ? on(y) : nearYear(month, day, todayISO);
    const said = m[0].trim();
    const wds = [g.wd, g.wd2].filter(Boolean).map((w) => WEEKDAYS[w]);
    // A weekday settles which year a date with no year is in. The tools leave
    // the year off this year's dates, so "Sat 16 May" said in December is the
    // one just gone when that was a Saturday, not next May (a Sunday).
    if (!y && wds.length && !(iso && wds[0] === weekdayOf(iso))) {
      const thisYear = on(todayISO.slice(0, 4));
      if (isISODate(thisYear) && wds[0] === weekdayOf(thisYear)) iso = thisYear;
    }
    if (!iso || !isISODate(iso)) return { error: `"${said}" isn't a date on the calendar. Which day is it?`, matched: m[0] };
    const wrongDay = wds.find((w) => w !== weekdayOf(iso));
    if (wrongDay != null) {
      return { error: `${longDate(iso)} is a ${DAY_NAMES[weekdayOf(iso)]}, not a ${DAY_NAMES[wrongDay]}. Which day is it?`, matched: m[0] };
    }
    const rel = [g.rel, g.rel2].find((r) => r && relDay(r, todayISO) !== iso);
    if (rel) {
      const word = rel === "yesterday" ? "Yesterday was" : /^(today|tonight)$/.test(rel) ? "Today is" : "Tomorrow is";
      return { error: `${word} ${fmtDay(relDay(rel, todayISO), todayISO)}, not ${fmtDay(iso, todayISO)}. Which day is it?`, matched: m[0] };
    }
    const clash = relWeekdayClash(g.rw, g.wd, iso, todayISO);
    if (clash) return { error: clash, matched: m[0] };
    return { iso, matched: m[0], rest: cut(t, m) };
  }
  let m = /\b(today|tonight|this (?:morning|afternoon|evening|arvo))\b/.exec(t);
  if (m) return { iso: todayISO, matched: m[0], rest: cut(t, m) };
  m = /\b(tomorrow|tmrw|tmr)\b/.exec(t);
  if (m) return { iso: addDaysISO(todayISO, 1), matched: m[0], rest: cut(t, m) };
  m = /\byesterday\b/.exec(t);
  if (m) return { iso: addDaysISO(todayISO, -1), matched: m[0], rest: cut(t, m) };
  // A weekday with a day of the month but no month ("Sat 19th", "Saturday
  // the 19th", "Sat 19"): the one within a month back or two ahead. A number
  // with a time's marks is a time, not a day: "Saturday 9 a.m.", "Sat 9
  // o'clock" and "Sat 8:30" are the coming Saturday at that time, not
  // Saturday the 9th in January. A plain number counts as a day from 13 up,
  // or with "the" or "th" ("Saturday the 9th", "Sat 9th"). From 1 to 12 with
  // neither ("Sat 9") it could be the 9th or 9 o'clock, so it's asked about:
  // read either way, a span "from Sat 2 to Sat 9" became one wrong day.
  m = new RegExp(`\\b(?:(this|next|last|coming|on)\\s+)?(${WD_WORDS})\\b,?\\s+(the\\s+)?(\\d{1,2})(st|nd|rd|th)?\\b(?!${TIME_AFTER})`).exec(t);
  if (m) {
    const wd = WEEKDAYS[m[2]], dom = Number(m[4]);
    const hits = [];
    for (let k = -31; k <= 62; k++) {
      const iso = addDaysISO(todayISO, k);
      if (weekdayOf(iso) === wd && Number(iso.slice(8)) === dom) hits.push(iso);
    }
    if (!m[3] && !m[5] && dom <= 12) {
      const date = hits.length === 1 ? `"${fmtDay(hits[0], todayISO)}"` : "the date with its month";
      return {
        error: `"${m[0].trim()}" could be ${DAY_NAMES[wd]} the ${ordinal(dom)} or ${dom} o'clock on ${DAY_NAMES[wd]}. Which is it? Say ${date} or "${fmtDay(weekdayNear(m[1], wd, todayISO), todayISO)} ${dom} o'clock".`,
        matched: m[0]
      };
    }
    if (hits.length === 1) {
      const clash = relWeekdayClash(m[1], m[2], hits[0], todayISO);
      return clash ? { error: clash, matched: m[0] } : { iso: hits[0], matched: m[0], rest: cut(t, m) };
    }
    return {
      error: hits.length
        ? `"${m[0].trim()}" could be ${hits.map((d) => fmtDay(d, todayISO)).join(" or ")}. Say the month too.`
        : `No ${DAY_NAMES[wd]} near today is the ${ordinal(dom)}. Say the month too.`,
      matched: m[0]
    };
  }
  m = new RegExp(`\\b(?:(this|next|last|coming|on)\\s+)?(${WD_WORDS})\\b`).exec(t);
  if (m && comingToday(m[1], m[2], todayISO)) return { error: comingToday(m[1], m[2], todayISO, thisComing ? "this " : ""), matched: m[0] };
  if (m) return { iso: weekdayNear(m[1], WEEKDAYS[m[2]], todayISO), matched: m[0], rest: cut(t, m) };
  return null;
}

// "Coming Thursday" (or "this coming Thursday") said on a Thursday may be
// today or a week today: a question, not today taken for granted. A date
// said with it settles which (relWeekdayClash). Null on any other day.
function comingToday(rel, wdWord, todayISO, lead = "") {
  if (rel !== "coming" || WEEKDAYS[wdWord] !== weekdayOf(todayISO)) return null;
  return `"${lead}coming ${wdWord}" could be today (${fmtDay(todayISO, todayISO)}) or ${fmtDay(addDaysISO(todayISO, 7), todayISO)}. Which is it?`;
}

// One day out of words that may name it more than once, as assistants often
// do when they fill in both an event and its date: "Saturday's game" with
// 2026-12-12, "tomorrow's training" with 2026-12-11. Every day named must be
// the same day, and the words of each are taken out, so no "Saturday" or
// "tomorrow's" is left behind for the caller to read as something else.
// "Saturday" or "on Saturday" only has to fall on the date ("Saturday's game"
// with 2027-01-09 is that Saturday); "today", "tomorrow", "this", "next",
// "last" or "coming Saturday", or another date, each name one day, and it
// has to be the same one. When they don't agree, the answer is a question
// ({ error }), never one of the two picked. Same shape as findDay: { iso,
// matched, rest }, { error } or null, plus `weekday` when only "Saturday" or
// "on Saturday" named the day, so a caller that has a date of its own (a
// ref) can take "Sunday" as "a Sunday".
//
// A weekday word on its own may be part of a name instead ("vs Sun Valley"
// beside Sat 19 Dec). When only such a word disagrees, the error comes with
// `retry`: the reading with that word left as a word to match (`asWords`).
// A caller that can match words (findEvent) tries that, and puts the
// question only if nothing matches. When every day named is such a word
// ("vs Sun Valley" with `date` "Saturday"), any one of them may be the day,
// so `retries` holds each reading (the first is `retry`).
const LOOSE_WEEKDAY = new RegExp(`^(?:on\\s+)?(?:${WD_WORDS})$`);
const BARE_WEEKDAY = new RegExp(`^(?:${WD_WORDS})$`);
// A weekday word alone ("sun", "Saturday"), which may be a name's word.
export const isBareWeekday = (s) => BARE_WEEKDAY.test(fold(s));
export function findOneDay(text, todayISO) {
  const first = findDay(text, todayISO);
  if (!first || first.error) return first;
  const named = [first];
  let rest = first.rest;
  for (let i = 0; i < 5; i++) {
    const more = findDay(rest, todayISO);
    if (!more) break;
    if (more.error) return more;
    named.push(more);
    rest = more.rest;
  }
  const said = (d) => d.matched.trim();
  const loose = (d) => LOOSE_WEEKDAY.test(said(d));
  const bare = (d) => BARE_WEEKDAY.test(said(d));
  // The day is the one named most firmly: a date or "next Saturday" before
  // "on Saturday", and that before a weekday word that may be a name's.
  const day = named.find((d) => !loose(d)) || named.find((d) => !bare(d)) || named[0];
  let clash = null;
  const asWords = [];
  for (const d of named) {
    if (d === day || d.iso === day.iso || (loose(d) && weekdayOf(d.iso) === weekdayOf(day.iso))) continue;
    const error = loose(d) && !loose(day)
      ? `${longDate(day.iso)} is a ${DAY_NAMES[weekdayOf(day.iso)]}, not a ${DAY_NAMES[weekdayOf(d.iso)]}. Which day is it?`
      : `"${said(d)}" is ${fmtDay(d.iso, todayISO)}, but "${said(day)}" is ${fmtDay(day.iso, todayISO)}. Which day is it?`;
    if (!bare(d)) return { error, matched: d.matched };
    clash = clash || { error, matched: d.matched };
    asWords.push(said(d));
  }
  const found = { iso: day.iso, matched: day.matched, rest, ...(loose(day) ? { weekday: weekdayOf(day.iso) } : {}) };
  if (!clash) return found;
  const retry = { ...found, asWords };
  // All of them weekday words alone: each in turn as the day, the others as words.
  const others = bare(day) ? named.filter((d, i) => d !== day && named.findIndex((x) => x.iso === d.iso) === i && d.iso !== day.iso) : [];
  if (!others.length) return { ...clash, retry };
  const reading = (d) => ({ iso: d.iso, matched: d.matched, rest, weekday: weekdayOf(d.iso), asWords: named.filter((x) => x.iso !== d.iso).map(said) });
  return { ...clash, retry, retries: [retry, ...others.map(reading)] };
}

// A clock time in words ("8:30", "9am", "9 o'clock"), which a day may carry.
const A_TIME = new RegExp(`\\b\\d{1,2}(?:[:.]\\d{2}(?:\\s*[ap]\\.?\\s?m\\b\\.?)?|\\s*(?:[ap]\\.?\\s?m\\b\\.?|o'?clock\\b|hrs?\\b|noon\\b|in the (?:morning|afternoon|evening|arvo)\\b))`, "g");

// Words that may sit beside a day without changing which day it is: "from
// Saturday", "on the 19th", "Saturday's games", "Sunday morning", "what's
// happening Saturday", "Sunday 20 Dec inclusive". ("Onwards" says a span
// starts there: explicitRange and findRange read it so.)
const BESIDE_A_DAY = new Set([
  "from", "until", "till", "til", "to", "the", "on", "at", "s", "for", "of", "is", "are", "what", "whats", "any", "anything", "all", "day",
  "morning", "afternoon", "evening", "arvo", "night", "game", "games", "match", "matches", "fixture", "fixtures", "training", "trainings",
  "session", "sessions", "event", "events", "carnival", "carnivals", "everything", "duty", "duties", "up", "coming",
  "happening", "there", "inclusive", "onwards", "onward"
]);
const ONWARDS = /\bonwards?\b/;

// A day out of words for a span, where words that don't add up are put back
// to the person as a question (lib/mcp/errors.js ToolError). So is any other
// word left over beside the day, a number ("2 Sat", "Sat 12 Dec 2nd") or not
// ("Sunday week", "the Saturday after next", "first Saturday in January"):
// a span must never quietly drop part of what was said and run on the days
// that were left. Only a clock time and the words above may stay.
function dayOrAsk(text, todayISO) {
  const d = findOneDay(text, todayISO);
  if (d?.error) throw new ToolError(d.error);
  const left = d && d.rest.replace(A_TIME, " ").split(/[^a-z0-9]+/).find((w) => w && !BESIDE_A_DAY.has(w));
  // A number is named as itself ("2" of "2nd").
  if (left) throw new ToolError(`What is the "${/^\d+/.exec(left)?.[0] || left}" in "${fold(text)}"? Give the day as a date, like 19 Dec or 2026-12-19.`);
  return d;
}

// The question for a span that ends before it starts, with the years: an
// assistant that wrote a January date with this year's number has to see
// which year it sent ("3 January 2026"), and the dates read back as written.
const backwards = (from, to) => `That span ends (${longDate(to)}) before it starts (${longDate(from)}). Which days?`;

// The days from a to b, never more than about 13 months at once.
function between(a, b, todayISO) {
  const to = daysBetween(a, b) > 400 ? addDaysISO(a, 400) : b;
  return { from: a, to, label: `${fmtDay(a, todayISO)} to ${fmtDay(to, todayISO)}` };
}

// Words that may sit beside "weekend" without changing which one it is
// ("what's on this weekend", "games over the weekend"). Any other word may
// ("this weekend and next", "the weekend after", "until the weekend"), so
// it's a question, as it is for "week".
const BESIDE_A_WEEKEND = new Set([
  "the", "this", "s", "what", "whats", "is", "are", "on", "at", "over", "for", "any", "anything", "happening", "there",
  "game", "games", "match", "matches", "fixture", "fixtures", "training", "trainings", "event", "events", "duty", "duties", "everything", "all",
  "coming", "upcoming", "up"
]);
// "The coming weekend": this one, though said on a Saturday or Sunday it may
// as well be the next. Only "coming" said of the weekend itself: in "what's
// coming up this weekend" it's what is coming, and the weekend is this one.
const COMING = /\b(?:coming|upcoming)\s+weekend\b|\bweekend\s+coming\b/;
const askWeekend = (t) => new ToolError(`Which weekend is "${t}"? Say "this weekend", "next weekend" or "the weekend after next", or give its dates.`);

// The Saturday of a weekend a day is in, or a question for a weekday:
// "the weekend of Wed 16 Dec" could be the one before or after.
function weekendSaturday(iso, todayISO) {
  const wd = weekdayOf(iso);
  if (wd === 6) return iso;
  if (wd === 0) return addDaysISO(iso, -1);
  const before = addDaysISO(iso, -(wd + 1)), after = addDaysISO(iso, 6 - wd);
  const both = [before, after].map((s) => `${fmtDay(s, todayISO)} to ${fmtDay(addDaysISO(s, 1), todayISO)}`);
  throw new ToolError(`${fmtDay(iso, todayISO)} is a ${DAY_NAMES[wd]}. Which weekend: ${both.join(", or ")}?`);
}

// "The weekend of X": X as a day, or "the 19th" alone as the 19th nearest
// today (a weekday is still a question, as above).
function weekendOf(t, todayISO) {
  const of = t.replace(/^.*\bweekend of\b/, "").trim();
  const day = dayOrAsk(of, todayISO);
  if (day) return weekendSaturday(day.iso, todayISO);
  const dom = /^(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?$/.exec(of);
  const near = [];
  for (let k = 0; dom && k <= 31 && near.length < 1; k++) {
    near.push(...[addDaysISO(todayISO, k), addDaysISO(todayISO, -k)].filter((iso, i) => (i === 0 || k > 0) && Number(iso.slice(8)) === Number(dom[1])));
  }
  if (near.length === 1) return weekendSaturday(near[0], todayISO);
  throw new ToolError(`Which weekend is "${t}"? Give its date with the month, like 19 Dec.`);
}

// A weekend in words: this one, next weekend (the one after), the weekend
// after next, or the weekend of a date (that date's Saturday and Sunday).
// "Last weekend" is read before this. Anything else is a question: "the
// weekend after next" and "this weekend and next" were once both this one.
function weekendSpan(t, todayISO) {
  const fillersOnly = (s) => s.split(/[^a-z0-9]+/).every((w) => !w || BESIDE_A_WEEKEND.has(w));
  const sunday = weekdayOf(todayISO) === 0;
  // This weekend: on a Sunday, today alone (yesterday has gone).
  const thisSat = nextWeekday(todayISO, 6);
  const nextSat = sunday ? thisSat : addDaysISO(thisSat, 7);
  const two = (sat, label) => ({ from: sat, to: addDaysISO(sat, 1), label });
  if (/\bweekend of\b/.test(t)) {
    if (!fillersOnly(t.replace(/\bweekend of\b.*$/, ""))) throw askWeekend(t);
    const sat = weekendOf(t, todayISO);
    return two(sat, `${fmtDay(sat, todayISO)} to ${fmtDay(addDaysISO(sat, 1), todayISO)}`);
  }
  const which = [[/\bweekend after next\b/, 2], [/\bnext weekend\b/, 1], [/\bweekend\b/, 0]].find(([re]) => re.test(t));
  if (!fillersOnly(t.replace(which[0], " "))) throw askWeekend(t);
  if (which[1] === 0 && COMING.test(t) && (sunday || weekdayOf(todayISO) === 6)) {
    const now = sunday ? `today, ${fmtDay(todayISO, todayISO)}` : `${fmtDay(thisSat, todayISO)} to ${fmtDay(addDaysISO(thisSat, 1), todayISO)}`;
    throw new ToolError(`Which weekend is "${t}": this weekend (${now}) or next weekend (${fmtDay(nextSat, todayISO)} to ${fmtDay(addDaysISO(nextSat, 1), todayISO)})?`);
  }
  if (which[1] === 2) {
    const sat = addDaysISO(nextSat, 7);
    return two(sat, `the weekend after next (${fmtDay(sat, todayISO)} to ${fmtDay(addDaysISO(sat, 1), todayISO)})`);
  }
  if (which[1] === 1) return two(nextSat, "next weekend");
  return sunday ? { from: todayISO, to: todayISO, label: "this weekend" } : two(thisSat, "this weekend");
}

// Numbers in words, for "the next two weeks" or "the next three days".
const NUMBER_WORDS = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = "\\d{1,3}|a|one|two|three|four|five|six|seven|eight|nine|ten";
const countOf = (w) => NUMBER_WORDS[w] || Number(w);

// One day or week that far from today, said as a time away: "in two weeks",
// "in a week's time", "in a fortnight", "in 3 days", "two weeks from now",
// "a week away". Not a span starting today: "Mia's out in two weeks" is the
// game then, and read as "the next two weeks" it once took every game
// between. Days name that date; weeks name the Monday-to-Sunday week the
// day that far on falls in, for the finder to pick its event from.
// Returns { matched, index, iso } or { matched, index, week: { from, to,
// label } }, or null.
const AWAY = new RegExp(`\\b(?:in\\s+(?:(${COUNT})\\s+(days?|weeks?)|a\\s+(fortnight))(?:['’]?s?['’]?\\s+time)?|(?:(${COUNT})\\s+(days?|weeks?)|a\\s+(fortnight))\\s+(?:from\\s+(?:now|today)|away|later))\\b`, "i");
export function awayFrom(text, todayISO) {
  const m = AWAY.exec(String(text || ""));
  if (!m) return null;
  const n = m[1] || m[4], unit = (m[2] || m[5] || "").toLowerCase();
  const days = m[3] || m[6] ? 14 : countOf(String(n).toLowerCase()) * (unit.startsWith("week") ? 7 : 1);
  if (!(days >= 1) || days > 400) return null;
  const at = { matched: m[0], index: m.index };
  const day = addDaysISO(todayISO, days);
  if (unit.startsWith("day")) return { ...at, iso: day };
  const from = mondayOf(day);
  return { ...at, week: { from, to: addDaysISO(from, 6), label: m[0].toLowerCase().replace(/\s+/g, " ") } };
}

// A span of days out of words: { from, to, label }. Unknown or empty words
// give the default, today and the 13 days after (the site's "coming up").
//   today · tomorrow · a day (findDay) · Sat 19 Dec onwards · this week ·
//   next week · the week after next · the coming week · this weekend · next
//   weekend · the weekend after next · the weekend of 19 Dec · last weekend
//   · this month · next month · a month name · next 10 days · the next 3 (or
//   three) weeks · the next fortnight · the past week / last week · this
//   season (the whole window given) · Sat 19 Dec to Sun 20 Dec (as the tools
//   print a span)
// A day that doesn't add up, a day with words beside it that may change it
// ("Saturday week"), a span that ends before it starts, or another season by
// name is a question back (ToolError), not a guess.
export function findRange(text, todayISO, { season = null, defaultDays = 14 } = {}) {
  const t = fold(text);
  const span = (from, to, label) => ({ from, to, label });
  const fallback = span(todayISO, addDaysISO(todayISO, defaultDays - 1), `the next ${defaultDays} days`);
  if (!t) return fallback;
  let m;
  // "Saturday 19 Dec onwards", "from today onwards": the span starts that
  // day. With no day to start from ("next week onwards") it's a question.
  if (ONWARDS.test(t)) {
    const from = dayOrAsk(t, todayISO);
    if (!from) throw new ToolError(`Which day does "${t}" start from? Give it as a date, like 19 Dec or 2026-12-19.`);
    return between(from.iso, addDaysISO(from.iso, defaultDays - 1), todayISO);
  }
  // "The next 3 days", "the next three days", "for 3 days": today first.
  if ((m = new RegExp(`\\b(?:next|coming)\\s+(${COUNT})\\s+days?\\b`).exec(t)) || (m = new RegExp(`^(?:for\\s+)?(?:the\\s+)?(${COUNT})\\s+days?$`).exec(t))) {
    const n = Math.max(1, Math.min(120, countOf(m[1])));
    return span(todayISO, addDaysISO(todayISO, n - 1), `the next ${n} days`);
  }
  if (/\b(?:past|last)\s+(\d{1,3})\s+days?\b/.test(t)) {
    const n = Math.max(1, Math.min(120, Number(/(\d{1,3})/.exec(t)[1])));
    return span(addDaysISO(todayISO, -n), addDaysISO(todayISO, -1), `the past ${n} days`);
  }
  // Two days: "Sat 19 Dec to Sun 20 Dec", "from today until Sunday".
  if ((m = /^(?:from\s+)?(.+?)\s+(?:to|until|till|through|thru|-|–|—)\s+(.+)$/.exec(t))) {
    const a = dayOrAsk(m[1], todayISO), b = dayOrAsk(m[2], todayISO);
    if (a && b) {
      if (b.iso < a.iso) throw new ToolError(backwards(a.iso, b.iso));
      return between(a.iso, b.iso, todayISO);
    }
  }
  // "The next two weeks", and said on its own ("two weeks", "for 2 weeks",
  // "a week"): today and the days after, as a span of replies says it. Not
  // "in two weeks", which is a day, not a span.
  if ((m = new RegExp(`\\b(?:next|coming)\\s+(${COUNT})\\s+weeks?\\b`).exec(t)) || (m = new RegExp(`^(?:(?:for|over|during)\\s+)?(?:the\\s+)?(${COUNT})\\s+weeks?$`).exec(t))) {
    const n = Math.max(1, Math.min(17, countOf(m[1])));
    return span(todayISO, addDaysISO(todayISO, n * 7 - 1), `the next ${n} weeks`);
  }
  // "The next fortnight", "over the next fortnight", "this fortnight", "for
  // a fortnight": today and the 13 days after. "The coming week": today and
  // the 6 days after.
  const lead = "^(?:(?:over|in|for|during)\\s+)?(?:the\\s+)?";
  if (new RegExp(`${lead}(?:next|coming)\\s+fortnight$|^this\\s+fortnight$|^(?:(?:for|over|during)\\s+)?(?:a|the)\\s+fortnight$`).test(t)) return span(todayISO, addDaysISO(todayISO, 13), "the next 14 days");
  if (new RegExp(`${lead}coming\\s+week$`).test(t)) return span(todayISO, addDaysISO(todayISO, 6), "the next 7 days");
  // The week after next week, as "next week" is read below: Monday to Sunday.
  if (/\bweek after next\b/.test(t)) { const mon = addDaysISO(mondayOf(todayISO), 14); return span(mon, addDaysISO(mon, 6), `the week after next (${fmtDay(mon, todayISO)} to ${fmtDay(addDaysISO(mon, 6), todayISO)})`); }
  if (/\bnext week\b/.test(t)) { const mon = addDaysISO(mondayOf(todayISO), 7); return span(mon, addDaysISO(mon, 6), "next week"); }
  if (/\b(last|past|previous) week\b/.test(t)) { const mon = addDaysISO(mondayOf(todayISO), -7); return span(mon, addDaysISO(mon, 6), "last week"); }
  // Only "this week" or "the week" on its own: "Saturday week" is a day
  // (asked about below), not this week.
  if (/\bthis week\b|^(?:the\s+)?week$/.test(t)) { const mon = mondayOf(todayISO); return span(mon, addDaysISO(mon, 6), "this week"); }
  if (/\b(last|past|previous) weekend\b/.test(t)) {
    // The Saturday and Sunday before this one; on a Sunday, the weekend before.
    const wd = weekdayOf(todayISO);
    const sat = addDaysISO(todayISO, wd === 0 ? -8 : -(((wd - 6 + 7) % 7) || 7));
    return span(sat, addDaysISO(sat, 1), "last weekend");
  }
  if (/\bweekend\b/.test(t)) return weekendSpan(t, todayISO);
  // Only this season's window is known; another season needs its dates.
  if (/\b(last|past|previous|next) season\b/.test(t)) throw new ToolError("Only this season can be named in words. For another season, give its first and last dates.");
  if (/\b(this )?season\b/.test(t) && season?.startISO && season?.endISO) return span(season.startISO, season.endISO, "this season");
  const monthSpan = (y, mo) => {
    const from = `${y}-${pad(mo + 1)}-01`;
    const to = addDaysISO(mo === 11 ? `${y + 1}-01-01` : `${y}-${pad(mo + 2)}-01`, -1);
    return span(from, to, `${MONTH_NAMES[mo]}${String(y) !== todayISO.slice(0, 4) ? " " + y : ""}`);
  };
  const y = Number(todayISO.slice(0, 4)), mo = Number(todayISO.slice(5, 7)) - 1;
  if (/\bnext month\b/.test(t)) return mo === 11 ? monthSpan(y + 1, 0) : monthSpan(y, mo + 1);
  if (/\b(last|past|previous) month\b/.test(t)) return mo === 0 ? monthSpan(y - 1, 11) : monthSpan(y, mo - 1);
  if (/\bthis month\b/.test(t)) return monthSpan(y, mo);
  const day = dayOrAsk(t, todayISO);
  if (day) return span(day.iso, day.iso, fmtDay(day.iso, todayISO));
  m = new RegExp(`\\b(${MONTH_WORDS})\\b(?:\\s+(\\d{4}))?`).exec(t);
  if (m) {
    const month = MONTHS[m[1]];
    if (m[2]) return monthSpan(Number(m[2]), month);
    // A month with no year, as a day with no year (nearYear): the first one
    // that ended at most two months ago. In December, "November" is the one
    // just gone and "January" is next month.
    const lastDay = (yy) => addDaysISO(month === 11 ? `${yy + 1}-01-01` : `${yy}-${pad(month + 2)}-01`, -1);
    return monthSpan([y - 1, y, y + 1].find((yy) => daysBetween(lastDay(yy), todayISO) <= 61), month);
  }
  // Weeks said some other way ("the week after", "in a fortnight") aren't
  // guessed at: the default would answer for days that weren't asked about.
  if (/\b(weeks?|fortnight)\b/.test(t)) throw new ToolError(`Which days are "${t}"? Say "this week", "next week" or "the week after next", or give the first and last dates.`);
  // Words that only mean "what's on" take the default quietly; anything
  // else that can't be read says so in the answer's heading, so the default
  // is never taken for the days that were asked about.
  if (/^(?:(?:what'?s|whats)\s+on|upcoming|coming up|soon|the schedule|schedule|anything|everything|all|any|whatever)$/.test(t)) return fallback;
  return { ...fallback, label: `${fallback.label} (I couldn't read "${String(text).trim().slice(0, 40)}" as days, so this is the next ${defaultDays} days)`, unread: true };
}

// Dates the assistant passed as from/to, checked; either may be missing.
// One that's given but can't be read, or doesn't add up, is a question back
// (ToolError): a span of replies must never start or end on a guessed day.
// So is a span given backwards, as an assistant writing a January date with
// this year's number can do (from 2026-12-28 to 2026-01-03): it used to count
// as no span at all, and a reply then went to the next event instead.
export function explicitRange(from, to, todayISO, defaultDays = 14) {
  const read = (s, end = false) => {
    if (!s) return null;
    if (isISODate(s)) return s;
    // "Onwards" says where a span starts ("from: Sat 19 Dec onwards"), so
    // as its end it's a question.
    if (end && ONWARDS.test(fold(s))) throw new ToolError(`"${String(s).slice(0, 40)}" says where the span starts, not where it ends. Which is the last day?`);
    const d = dayOrAsk(s, todayISO);
    if (!d) throw new ToolError(`"${String(s).slice(0, 40)}" isn't a day I can read. Give a date like 19 Dec or 2026-12-19.`);
    return d.iso;
  };
  const f = read(from), t = read(to, true);
  if (!f && !t) return null;
  const a = f || todayISO;
  const b = t || addDaysISO(a, defaultDays - 1);
  if (b < a) throw new ToolError(backwards(a, b));
  return between(a, b, todayISO);
}
