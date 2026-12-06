// Dates and times for AI assistants: always Brisbane's (UTC+10, no daylight
// saving), never the server's clock, which runs on UTC. Before 10am in
// Brisbane the server's "today" is still yesterday, so nothing here calls
// new Date() without a time, and nothing calls the site helpers that do
// (nextFixture, isPastGame, activeOn or occurrences without a date).
//
// Dates are "yyyy-mm-dd" strings throughout, worked on as UTC midnights, so
// adding a day or naming a weekday never depends on the server's time zone.
// What people say ("Saturday", "next week", "13 Dec") is read here; the
// assistant can always send an ISO date instead.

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

// A date from a day+month with no year: this year's, unless that is more
// than two months gone, then next year's (in December, "12 Jan" is January).
function nearYear(month, day, todayISO) {
  const y = Number(todayISO.slice(0, 4));
  const mk = (yy) => `${yy}-${pad(month + 1)}-${pad(day)}`;
  const iso = mk(y);
  if (!isISODate(iso)) return null;
  return daysBetween(iso, todayISO) > 61 ? (isISODate(mk(y + 1)) ? mk(y + 1) : null) : iso;
}

// The next date on or after `from` that falls on a weekday.
const nextWeekday = (from, wd) => addDaysISO(from, (wd - weekdayOf(from) + 7) % 7);

// One day out of words, or null. Returns { iso, matched } where `matched` is
// the text that named it, so a caller can take it out and read the rest.
//   2026-12-13 · today · tonight · tomorrow · yesterday
//   saturday / sat / this saturday: the next Saturday on or after today
//   next saturday: the next one after today (never today)
//   last saturday: the most recent one before today
//   13 dec · 13th december · dec 13 · 13/12 · 13/12/2026
export function findDay(text, todayISO) {
  const t = fold(text);
  if (!t) return null;
  let m = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
  if (m && isISODate(m[1])) return { iso: m[1], matched: m[0] };
  m = /\b(today|tonight|this (?:morning|afternoon|evening))\b/.exec(t);
  if (m) return { iso: todayISO, matched: m[0] };
  m = /\b(tomorrow|tmrw|tmr)\b/.exec(t);
  if (m) return { iso: addDaysISO(todayISO, 1), matched: m[0] };
  m = /\byesterday\b/.exec(t);
  if (m) return { iso: addDaysISO(todayISO, -1), matched: m[0] };
  m = /\b(?:(this|next|last|coming|on)\s+)?(sun|sunday|mon|monday|tues?|tuesday|wed|weds|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday)\b/.exec(t);
  if (m) {
    const wd = WEEKDAYS[m[2]];
    if (m[1] === "last") return { iso: addDaysISO(todayISO, -(((weekdayOf(todayISO) - wd + 7) % 7) || 7)), matched: m[0] };
    if (m[1] === "next") return { iso: nextWeekday(addDaysISO(todayISO, 1), wd), matched: m[0] };
    return { iso: nextWeekday(todayISO, wd), matched: m[0] };
  }
  m = /\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s+(\d{4}))?/.exec(t);
  if (m) {
    const iso = m[3] ? `${m[3]}-${pad(MONTHS[m[2]] + 1)}-${pad(Number(m[1]))}` : nearYear(MONTHS[m[2]], Number(m[1]), todayISO);
    if (iso && isISODate(iso)) return { iso, matched: m[0] };
  }
  m = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/.exec(t);
  if (m) {
    const iso = m[3] ? `${m[3]}-${pad(MONTHS[m[1]] + 1)}-${pad(Number(m[2]))}` : nearYear(MONTHS[m[1]], Number(m[2]), todayISO);
    if (iso && isISODate(iso)) return { iso, matched: m[0] };
  }
  // Day first, as Australians write it.
  m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/.exec(t);
  if (m) {
    const day = Number(m[1]), month = Number(m[2]) - 1;
    let iso;
    if (m[3]) {
      const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      iso = `${y}-${pad(month + 1)}-${pad(day)}`;
    } else iso = month >= 0 && month < 12 ? nearYear(month, day, todayISO) : null;
    if (iso && isISODate(iso)) return { iso, matched: m[0] };
  }
  return null;
}

// A span of days out of words: { from, to, label }. Unknown or empty words
// give the default, today and the 13 days after (the site's "coming up").
//   today · tomorrow · a day (findDay) · this week · next week · this weekend
//   · next weekend · this month · next month · a month name · next 10 days
//   · the past week / last week · this season (the whole window given)
export function findRange(text, todayISO, { season = null, defaultDays = 14 } = {}) {
  const t = fold(text);
  const span = (from, to, label) => ({ from, to, label });
  const fallback = span(todayISO, addDaysISO(todayISO, defaultDays - 1), `the next ${defaultDays} days`);
  if (!t) return fallback;
  let m;
  if ((m = /\b(?:next|coming)\s+(\d{1,3})\s+days?\b/.exec(t)) || (m = /^(\d{1,3})\s+days?$/.exec(t))) {
    const n = Math.max(1, Math.min(120, Number(m[1])));
    return span(todayISO, addDaysISO(todayISO, n - 1), `the next ${n} days`);
  }
  if (/\b(?:past|last)\s+(\d{1,3})\s+days?\b/.test(t)) {
    const n = Math.max(1, Math.min(120, Number(/(\d{1,3})/.exec(t)[1])));
    return span(addDaysISO(todayISO, -n), addDaysISO(todayISO, -1), `the past ${n} days`);
  }
  if (/\bnext week\b/.test(t)) { const mon = addDaysISO(mondayOf(todayISO), 7); return span(mon, addDaysISO(mon, 6), "next week"); }
  if (/\b(last|past) week\b/.test(t)) { const mon = addDaysISO(mondayOf(todayISO), -7); return span(mon, addDaysISO(mon, 6), "last week"); }
  if (/\b(this week|week)\b/.test(t)) { const mon = mondayOf(todayISO); return span(mon, addDaysISO(mon, 6), "this week"); }
  if (/\bnext weekend\b/.test(t)) { const sat = addDaysISO(nextWeekday(todayISO, 6), weekdayOf(todayISO) === 0 ? 0 : 7); return span(sat, addDaysISO(sat, 1), "next weekend"); }
  if (/\bweekend\b/.test(t)) {
    if (weekdayOf(todayISO) === 0) return span(todayISO, todayISO, "this weekend");
    const sat = nextWeekday(todayISO, 6);
    return span(sat, addDaysISO(sat, 1), "this weekend");
  }
  if (/\b(this )?season\b/.test(t) && season?.startISO && season?.endISO) return span(season.startISO, season.endISO, "this season");
  const monthSpan = (y, mo) => {
    const from = `${y}-${pad(mo + 1)}-01`;
    const to = addDaysISO(mo === 11 ? `${y + 1}-01-01` : `${y}-${pad(mo + 2)}-01`, -1);
    return span(from, to, `${MONTH_NAMES[mo]}${String(y) !== todayISO.slice(0, 4) ? " " + y : ""}`);
  };
  const y = Number(todayISO.slice(0, 4)), mo = Number(todayISO.slice(5, 7)) - 1;
  if (/\bnext month\b/.test(t)) return mo === 11 ? monthSpan(y + 1, 0) : monthSpan(y, mo + 1);
  if (/\b(last|past) month\b/.test(t)) return mo === 0 ? monthSpan(y - 1, 11) : monthSpan(y, mo - 1);
  if (/\bthis month\b/.test(t)) return monthSpan(y, mo);
  const day = findDay(t, todayISO);
  if (day) return span(day.iso, day.iso, fmtDay(day.iso, todayISO));
  m = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s+(\d{4}))?/.exec(t);
  if (m) {
    const month = MONTHS[m[1]];
    // A month already gone this year means next year's, unless a year is named.
    const year = m[2] ? Number(m[2]) : month < mo ? y + 1 : y;
    return monthSpan(year, month);
  }
  return fallback;
}

// Dates the assistant passed as from/to, checked; either may be missing.
export function explicitRange(from, to, todayISO, defaultDays = 14) {
  const f = from ? (isISODate(from) ? from : findDay(from, todayISO)?.iso) : null;
  const t = to ? (isISODate(to) ? to : findDay(to, todayISO)?.iso) : null;
  if (!f && !t) return null;
  const a = f || todayISO;
  const b = t || addDaysISO(a, defaultDays - 1);
  if (b < a) return null;
  // Never more than about 13 months at once.
  return { from: a, to: daysBetween(a, b) > 400 ? addDaysISO(a, 400) : b, label: `${fmtDay(a, todayISO)} to ${fmtDay(b, todayISO)}` };
}
