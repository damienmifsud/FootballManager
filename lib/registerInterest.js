// Register interest, on FootballMGR's public site (components/site): the form
// on each page sends its entry to /api/register-interest, which keeps it
// (lib/store.js, addInterest), emails a copy to the people in
// REGISTER_INTEREST_EMAILS, and emails the person who registered to say it
// went through. The super admin can download every entry kept.
//
// Until the entries have a home of their own (a Dataverse table is planned),
// they are kept in the app's own database, so none is lost on the way there.
import { SITE_PAGES } from "@/components/site/content";
import { isDevSite } from "@/lib/siteEnv";
import { SITE_ORIGIN } from "@/lib/publicSite";
import { mailVia, microsoftSetting, sendEmail } from "@/lib/mail";

// How many entries are kept, newest first.
export const INTEREST_MAX = 5000;
// From one address: this many entries in this many seconds, then "wait a bit".
export const PER_ADDRESS = 5;
export const PER_ADDRESS_SECONDS = 10 * 60;
// Emails a day, so a flood of entries can't flood an inbox. Entries past it
// are still kept, to be read in the download. Copies and confirmations are
// counted apart, each up to this many.
export const EMAILS_PER_DAY = 100;
// One confirmation to an address in this long, however often it registers.
export const CONFIRM_EVERY_SECONDS = 24 * 3600;

// The choices the form offers, from the canvas's pages (components/site/content.js).
const ROLES = new Set(SITE_PAGES.flatMap((p) => p.form.roles));
const TEAM_SIZES = new Set(SITE_PAGES.flatMap((p) => p.form.teamSizes));
const PAGES = new Map(SITE_PAGES.map((p) => [p.key, p]));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One line of plain text: no control characters or line breaks (an entry's
// words go into an email's subject), runs of spaces as one, at most `max` long.
const line = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// The team, as the form's "Find your team" sent it: one found in the synced
// draws ({ found: true, name, club, age, gender }), or one described because
// it wasn't ({ found: false, club, clubListed, age, gender, division }: the
// club found by the search, or as typed). Any of it may be missing; none of it
// is required. Anything else is dropped, never refused.
const AGES = new Set(["U6", "U7", "U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16", "U17", "U18"]);
const GENDERS = new Set(["Boys", "Girls"]);
export function teamOfEntry(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return null;
  const pick = (v, ok) => (ok.has(line(v, 10)) ? line(v, 10) : "");
  const team = t.found === true
    ? { found: true, name: line(t.name, 120), club: line(t.club, 160), age: pick(t.age, AGES), gender: pick(t.gender, GENDERS) }
    : { found: false, club: line(t.club, 160), clubListed: t.clubListed === true && !!line(t.club, 160), age: pick(t.age, AGES), gender: pick(t.gender, GENDERS), division: line(t.division, 40) };
  if (team.found && !team.name) return null;
  if (!team.found && !team.club && !team.age && !team.gender && !team.division) return null;
  return team;
}

// The team in words, for the email and the spreadsheet.
export function teamWords(team) {
  if (!team) return "";
  const bits = (xs) => xs.filter(Boolean).join(", ");
  if (team.found) return `${team.name} (found on Squadi${team.age || team.gender ? ": " + bits([team.age, team.gender]) : ""})`;
  const club = team.club ? `${team.club} (${team.clubListed ? "club found on Squadi" : "club as typed, not found on Squadi"})` : "";
  return `Not found on Squadi: ${bits([club, team.age, team.gender, team.division && `division ${team.division}`]) || "no details"}`;
}

// What the form sent, as an entry to keep: { entry } or { error }, the error
// naming what was wrong ("email", "role", "teams", "page", "bad").
export function interestEntry(body, now = new Date()) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "bad" };
  const email = line(body.email, 254);
  if (!EMAIL.test(email)) return { error: "email" };
  const role = line(body.role, 40);
  if (!ROLES.has(role)) return { error: "role" };
  const teams = line(body.teams, 20);
  if (!TEAM_SIZES.has(teams)) return { error: "teams" };
  const page = line(body.page, 20);
  if (!PAGES.has(page)) return { error: "page" };
  const team = teamOfEntry(body.team);
  return { entry: { at: now.toISOString(), name: line(body.name, 120), email, club: line(body.club, 160), role, teams, page, ...(team ? { team } : {}) } };
}

const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

// The site can't email without Microsoft 365's settings or Resend's key (lib/mail.js).
const NO_WAY = "no email settings: Microsoft 365's M365_ settings, or RESEND_API_KEY";

// Whether copies are emailed, and to whom: { on: true, to } or { on: false, why }.
export function emailSetting(env = process.env) {
  const to = list(env.REGISTER_INTEREST_EMAILS);
  if (!to.length) return { on: false, why: "REGISTER_INTEREST_EMAILS is not set" };
  if (!mailVia(env)) return { on: false, why: NO_WAY };
  return { on: true, to };
}

// "Sat 6 Dec 2026, 3:05 pm", in Brisbane, where the club is.
export function whenRegistered(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod || "").toLowerCase()}`;
}

const teamsWords = (teams) => (teams === "1" ? "1 team" : `${teams} teams`);
const pageWords = (key) => {
  const p = PAGES.get(key);
  return p ? `${p.route || "/"} (${p.title})` : key;
};

// The copy emailed for an entry.
export function interestEmail(entry, env = process.env) {
  const dev = isDevSite(env);
  const who = entry.name || entry.email;
  return {
    subject: `${dev ? "[Development site] " : ""}Register interest: ${who} · ${entry.role} · ${teamsWords(entry.teams)}`,
    text: [
      dev ? "Someone registered their interest on the DEVELOPMENT site (a test, most likely)." : "Someone registered their interest on FootballMGR's site.",
      "",
      `Name:  ${entry.name || "(not given)"}`,
      `Email: ${entry.email}`,
      `Club:  ${entry.club || "(not given)"}`,
      `Role:  ${entry.role}`,
      `Teams: ${entry.teams}`,
      `Team:  ${teamWords(entry.team) || "(not given)"}`,
      `Page:  ${pageWords(entry.page)}`,
      `When:  ${whenRegistered(entry.at)} (Brisbane)`,
      "",
      "Reply to this email to write back to them."
    ].join("\n")
  };
}

// Emails the copy: "emailed", or why not. Never throws for a refusal; a
// network failure throws, and the route says so in the same words. Through
// Resend, it comes from NOTIFY_FROM; through Microsoft 365, from its mailbox.
export async function emailInterest(entry, env = process.env, fetchImpl = fetch) {
  const setting = emailSetting(env);
  if (!setting.on) return "email not configured";
  const { subject, text } = interestEmail(entry, env);
  const sent = await sendEmail({
    from: env.NOTIFY_FROM || "FootballMGR <onboarding@resend.dev>",
    to: setting.to,
    replyTo: entry.email,
    subject,
    text
  }, env, fetchImpl);
  return sent.ok ? "emailed" : `email failed (${sent.status})`;
}

// The confirmation, to the person who registered: it went through, and there's
// no need to send it again. Anyone can type any address into the form, so
// nothing typed goes into it (not the name, not the club): only the choices
// picked from the form's own lists, and our own words. With that, one to an
// address a day and a daily cap (the route), the form can't be used to send
// other people anything but this note.
//
// Through Microsoft 365, it comes from FootballMGR's mailbox (M365_MAILBOX).
// Through Resend, it needs a sender on a domain verified there
// (REGISTER_INTEREST_FROM, else NOTIFY_FROM): Resend's test sender can only
// write to its own account. Replies go to REGISTER_INTEREST_REPLY_TO when it's
// set, else the sender. { on: true, from, replyTo } or { on: false, why }.
export function confirmSetting(env = process.env) {
  const via = mailVia(env);
  if (!via) return { on: false, why: NO_WAY };
  const replyTo = String(env.REGISTER_INTEREST_REPLY_TO || "").trim();
  if (via === "microsoft365") return { on: true, from: microsoftSetting(env).mailbox, replyTo };
  const from = String(env.REGISTER_INTEREST_FROM || env.NOTIFY_FROM || "").trim();
  if (!from) return { on: false, why: "REGISTER_INTEREST_FROM is not set" };
  return { on: true, from, replyTo };
}

export function confirmationEmail(entry, env = process.env) {
  const dev = isDevSite(env);
  const opensTo = entry.page === "clubs" ? "new clubs" : "new teams";
  return {
    subject: `${dev ? "[Development site] " : ""}You're on the list for FootballMGR`,
    text: [
      "Thanks for registering your interest in FootballMGR. You're on the list, so there's no need to register again.",
      "",
      `We'll be in touch when FootballMGR opens to ${opensTo}, and we'll only use your email for that.`,
      "",
      `You registered as: ${entry.role}, ${teamsWords(entry.teams)}.`,
      "",
      "Didn't register? Someone may have typed your address by mistake. Reply to this email and we'll take it off the list.",
      "",
      "FootballMGR",
      SITE_ORIGIN
    ].join("\n")
  };
}

// Emails the confirmation: "confirmed", or why not. A network failure throws.
export async function confirmInterest(entry, env = process.env, fetchImpl = fetch) {
  const setting = confirmSetting(env);
  if (!setting.on) return "confirmation not configured";
  const { subject, text } = confirmationEmail(entry, env);
  const sent = await sendEmail({ from: setting.from, to: [entry.email], replyTo: setting.replyTo, subject, text }, env, fetchImpl);
  return sent.ok ? "confirmed" : `confirmation failed (${sent.status})`;
}

// Every entry as a spreadsheet (CSV), newest first. A cell that starts like
// a formula (= + - @) is written with a ' in front, so a spreadsheet shows
// what was typed rather than working it out.
const CSV_HEAD = ["When (Brisbane)", "Name", "Email", "Club", "Role", "Teams", "Page", "Team"];
const cell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvWhen = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const b = new Date(d.getTime() + 10 * 3600 * 1000).toISOString();
  return `${b.slice(0, 10)} ${b.slice(11, 16)}`;
};
export function interestCsv(entries) {
  const rows = entries.map((e) => [csvWhen(e.at), e.name, e.email, e.club, e.role, e.teams, PAGES.get(e.page)?.route || "/", teamWords(e.team)]);
  return [CSV_HEAD, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
