// Register interest, on FootballMGR's public site (components/site): the form
// on each page sends its entry to /api/register-interest, which keeps it
// (lib/store.js, addInterest) and emails a copy to the people in
// REGISTER_INTEREST_EMAILS. The super admin can download every entry kept.
//
// Until the entries have a home of their own (a Dataverse table is planned),
// they are kept in the app's own database, so none is lost on the way there.
import { SITE_PAGES } from "@/components/site/content";
import { isDevSite } from "@/lib/siteEnv";

// How many entries are kept, newest first.
export const INTEREST_MAX = 5000;
// From one address: this many entries in this many seconds, then "wait a bit".
export const PER_ADDRESS = 5;
export const PER_ADDRESS_SECONDS = 10 * 60;
// Emails a day, so a flood of entries can't flood an inbox. Entries past it
// are still kept, to be read in the download.
export const EMAILS_PER_DAY = 100;

// The choices the form offers, from the canvas's pages (components/site/content.js).
const ROLES = new Set(SITE_PAGES.flatMap((p) => p.form.roles));
const TEAM_SIZES = new Set(SITE_PAGES.flatMap((p) => p.form.teamSizes));
const PAGES = new Map(SITE_PAGES.map((p) => [p.key, p]));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One line of plain text: no control characters or line breaks (an entry's
// words go into an email's subject), runs of spaces as one, at most `max` long.
const line = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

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
  return { entry: { at: now.toISOString(), name: line(body.name, 120), email, club: line(body.club, 160), role, teams, page } };
}

const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

// Whether copies are emailed, and to whom: { on: true, to } or { on: false, why }.
export function emailSetting(env = process.env) {
  const to = list(env.REGISTER_INTEREST_EMAILS);
  if (!to.length) return { on: false, why: "REGISTER_INTEREST_EMAILS is not set" };
  if (!env.RESEND_API_KEY) return { on: false, why: "RESEND_API_KEY is not set" };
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
      `Page:  ${pageWords(entry.page)}`,
      `When:  ${whenRegistered(entry.at)} (Brisbane)`,
      "",
      "Reply to this email to write back to them."
    ].join("\n")
  };
}

// Emails the copy: "emailed", or why not. Never throws for a refusal; a
// network failure throws, and the route says so in the same words.
export async function emailInterest(entry, env = process.env, fetchImpl = fetch) {
  const setting = emailSetting(env);
  if (!setting.on) return "email not configured";
  const { subject, text } = interestEmail(entry, env);
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.NOTIFY_FROM || "FootballMGR <onboarding@resend.dev>",
      to: setting.to,
      reply_to: entry.email,
      subject,
      text
    })
  });
  return res.ok ? "emailed" : `email failed (${res.status})`;
}

// Every entry as a spreadsheet (CSV), newest first. A cell that starts like
// a formula (= + - @) is written with a ' in front, so a spreadsheet shows
// what was typed rather than working it out.
const CSV_HEAD = ["When (Brisbane)", "Name", "Email", "Club", "Role", "Teams", "Page"];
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
  const rows = entries.map((e) => [csvWhen(e.at), e.name, e.email, e.club, e.role, e.teams, PAGES.get(e.page)?.route || "/"]);
  return [CSV_HEAD, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
