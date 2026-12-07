import { NextResponse } from "next/server";
import crypto from "crypto";
import { getStoredTeams, setStoredTeams, getData, setData, deleteData } from "@/lib/store";
import { getTeams, mergeTeams, clearTeamsCache } from "@/lib/teams";
import { auth } from "@/auth";
import { isAdminEmail, isClubAdminEmail } from "@/lib/directory";
import { defaultFormatForAgeGroup } from "@/lib/planner";
import { sanitizePlayers } from "@/lib/majestri";
import { sanitizeFeatures, sanitizeTrainingSessions, sanitizeStaff, sanitizeLogo, DEFAULT_FEATURES, sanitizeParentsSee, DEFAULT_PARENTS_SEE, sanitizeSeason, sanitizeStrip, sanitizeSuggestCoaches, teamFeatures, teamParentsSee, getStaff, staffError } from "@/lib/teamSetup";
import { sanitizeCompetitions, competitionsError, squadiFeeds, websiteLinksError, sanitizeSeasonName } from "@/lib/competitions";
import { cleanFill, ourLogoFill } from "@/lib/clubs";
import { siteUrl } from "@/lib/clubSite";

export const dynamic = "force-dynamic";

const AUTH_ON = !!process.env.AUTH_SECRET;
const norm = (e) => (e || "").trim().toLowerCase();
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

// Team management for the /admin wizard. Super admins and club admins can
// list, create and edit teams; only super admins can delete one. Wizard-created
// teams live in the store (club:teams) and are live immediately — no env
// edits, no restarts. Env-defined teams are listed read-only here (except
// that an edit "takes them over" into the store, which wins on slug).
async function requireAdmin() {
  if (!AUTH_ON) return { error: "Team management needs account login (set AUTH_SECRET).", status: 400 };
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "unauthorized", status: 401 };
  if (!isAdminEmail(email)) return { error: "forbidden", status: 403 };
  return { email };
}
async function requireTeamManager() {
  if (!AUTH_ON) return { error: "Team management needs account login (set AUTH_SECRET).", status: 400 };
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "unauthorized", status: 401 };
  if (isAdminEmail(email)) return { email };
  if (await isClubAdminEmail(email)) return { email, clubAdmin: true };
  return { error: "forbidden", status: 403 };
}

const slugify = (name) => String(name || "")
  .toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 40);

function sanitizeTeam(input, existing = {}) {
  const t = { ...existing };
  if (input.name != null) t.name = String(input.name).trim().slice(0, 80);
  if (input.password != null) t.password = String(input.password).trim();
  if (input.calendarKey != null) t.calendarKey = String(input.calendarKey).trim();
  if (input.ageGroup != null) t.ageGroup = String(input.ageGroup).trim().slice(0, 12);
  if (input.coachEmails != null) {
    t.coachEmails = (Array.isArray(input.coachEmails) ? input.coachEmails : String(input.coachEmails).split(","))
      .map(norm).filter((e) => e.includes("@"));
  }
  // The season's Squadi ids, each row with its website link when it has one.
  // One feed keeps the stored object shape; two feeds are stored as an array
  // of labelled feeds (squadiError has already checked the labels). A season
  // sent with nothing in it is removed.
  if (input.squadi != null) {
    const feeds = squadiFeeds({ squadi: input.squadi });
    if (feeds.length === 2) t.squadi = feeds;
    else if (feeds.length === 1) t.squadi = feeds[0];
    else delete t.squadi;
  }
  // The season's own name ("FQ Season"); sent empty, the season is just "Season" again.
  if (input.seasonName != null) {
    const name = sanitizeSeasonName(input.seasonName);
    if (name) t.seasonName = name; else delete t.seasonName;
  }
  // Every other competition the team plays in (lib/competitions.js). The list
  // is replaced whole: a row left out has been removed. A row keeps the id it
  // came with, so the games already tagged with it stay its games.
  if (input.competitions != null) {
    const list = sanitizeCompetitions(input.competitions, newCompetitionId);
    if (list.length) t.competitions = list; else delete t.competitions;
  }
  return t;
}
const newCompetitionId = () => "c" + crypto.randomBytes(4).toString("hex");

// Two feeds make one squad that plays as two teams each round. Each needs its
// three Squadi ids and a label (trimmed, at most 12 characters, different from
// the other): the label names the side on every game of that feed.
const SIDE_LABEL_MAX = 12;
function squadiError(input) {
  if (Array.isArray(input) && input.filter((f) => f && typeof f === "object" && (f.competitionId || f.divisionId || f.teamId)).length > 2) {
    return "a squad can have at most two Squadi teams";
  }
  const feeds = squadiFeeds({ squadi: input });
  if (feeds.length < 2) return null;
  if (feeds.some((f) => !f.competitionId || !f.divisionId || !f.teamId)) return "each Squadi team needs its competition ID, division ID and team ID";
  if (feeds.some((f) => !f.label)) return "each Squadi team needs a label, like McKay and McKain";
  if (feeds.some((f) => f.label.length > SIDE_LABEL_MAX)) return `a Squadi team label can be at most ${SIDE_LABEL_MAX} characters`;
  if (feeds[0].label.toLowerCase() === feeds[1].label.toLowerCase()) return "the two Squadi team labels must be different";
  return null;
}
// Switches sent (an object of them) over a team's as they are; anything else
// sent is left for the sanitiser to make the defaults of, as it always was.
const overSwitches = (current, sent) => (sent && typeof sent === "object" && !Array.isArray(sent) ? { ...current, ...sent } : sent);
// The document's team.sides: the two labels in wizard order, or none.
const sidesOf = (team) => { const f = squadiFeeds(team); return f.length === 2 ? f.map((x) => x.label) : null; };

// Uniqueness across BOTH sources (`teams`, the registry as just read) — the
// password is the team selector and the calendar key is the feed credential,
// so collisions would cross team lines.
function clash(teams, field, value, exceptSlug) {
  if (!value) return false;
  return teams.some((t) => t.slug !== exceptSlug && t[field] === value);
}

// The stored teams (club:teams), read for a change to them, or null when the
// read failed. A failed read is not taken as no stored teams: a create would
// find a stored team's slug and code free, and an edit would start from an
// env copy and write it over the stored entry.
async function storedTeamsForChange() {
  try { return (await getStoredTeams()) || []; } catch { return null; }
}
const UNREAD = "Couldn't read the club's teams just now, so nothing was saved. Try again.";

// GET: every team, flagged by source, including codes/keys (admin-only view)
// plus the doc-held fields the wizard can edit (division, WhatsApp, features,
// what parents can see, the season window, the kit the team wears). A team
// whose document couldn't be read is flagged readFailed, with those fields
// empty: the wizard won't open its form, which would show them empty and
// save the empties over the real ones. When the stored teams can't be read,
// no list at all (503): one without them would leave them out, and show a
// team Club admin has edited as its env copy.
export async function GET(req) {
  const gate = await requireTeamManager();
  if (gate.error) return NextResponse.json({ error: gate.error }, { status: gate.status });
  // ?logo=<slug>: that team's own logo, which the list leaves out (it is the
  // one heavy field), for the team form to show and resize.
  const logoOf = req?.url ? new URL(req.url).searchParams.get("logo") : null;
  if (logoOf != null) {
    const team = (await getTeams()).find((t) => t.slug === logoOf);
    if (!team) return NextResponse.json({ error: "No such team." }, { status: 404 });
    const doc = await getData(team.slug).catch(() => null);
    return NextResponse.json({ logo: sanitizeLogo(doc?.team?.logo) });
  }
  clearTeamsCache(); // admin view should never be stale
  let teams;
  try { teams = await getTeams({ strict: true }); }
  catch { return NextResponse.json({ error: "Couldn't load the teams. Try again." }, { status: 503 }); }
  const enriched = await Promise.all(teams.map(async (t) => {
    let doc = null, readFailed = false;
    try { doc = await getData(t.slug); } catch { readFailed = true; }
    const feeds = squadiFeeds(t);
    return {
      slug: t.slug, name: t.name, password: t.password, calendarKey: t.calendarKey || "",
      ageGroup: t.ageGroup || "", coachEmails: t.coachEmails || [],
      squadi: feeds.length === 2 ? feeds : (feeds[0] || null),
      seasonName: sanitizeSeasonName(t.seasonName),
      competitions: Array.isArray(t.competitions) ? t.competitions : [],
      source: t.stored ? "stored" : (t.legacy ? "legacy" : "env"),
      division: doc?.team?.division || "",
      whatsapp: doc?.team?.whatsapp || "",
      season: sanitizeSeason(doc?.team?.season),
      features: { ...DEFAULT_FEATURES, ...(doc?.team?.features || {}) },
      suggestCoaches: sanitizeSuggestCoaches(doc?.team?.suggestCoaches),
      parentsSee: { ...DEFAULT_PARENTS_SEE, ...(doc?.team?.parentsSee || {}) },
      strip: sanitizeStrip(doc?.team?.strip),
      // As the team page shows them: a team from before the staff list has its
      // head coach, assistant coach and manager in fields of their own.
      staff: getStaff(doc?.team).map(({ role, name, mobile, email }) => ({ role, name, mobile, email: email || "" })),
      coachPin: doc?.team?.coachPin || "",
      hasLogo: !!doc?.team?.logo, // the data URL itself is too heavy for the list (?logo=<slug> has it)
      logoFill: ourLogoFill(doc?.team), logoSite: doc?.team?.logoSite || "",
      matchFormat: doc?.team?.matchFormat || null, // a competition being added starts from it
      hasData: !!doc,
      ...(readFailed ? { readFailed: true } : {})
    };
  }));
  return NextResponse.json({ teams: enriched });
}

// POST: create a team. Auto-derives slug from the name and generates the
// calendar key when omitted; seeds a clean starter document (name, age group,
// match-format default) so the team opens ready to use rather than as sample
// data.
export async function POST(req) {
  const gate = await requireTeamManager();
  if (gate.error) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }

  const name = String(body?.name || "").trim();
  if (!name) return NextResponse.json({ error: "team name is required" }, { status: 400 });
  const slug = body?.slug ? String(body.slug).trim() : slugify(name);
  if (!SLUG_RE.test(slug)) return NextResponse.json({ error: "bad slug (lowercase letters, numbers, dashes)" }, { status: 400 });
  const password = String(body?.password || "").trim();
  if (password.length < 4) return NextResponse.json({ error: "team code must be at least 4 characters" }, { status: 400 });

  const squadiBad = body?.squadi != null ? squadiError(body.squadi) : null;
  if (squadiBad) return NextResponse.json({ error: squadiBad }, { status: 400 });
  // A competition's Dribl link must be a Dribl fixtures request, and a
  // competition has one source: said plainly rather than dropped.
  const compsBad = competitionsError(body?.competitions);
  if (compsBad) return NextResponse.json({ error: compsBad }, { status: 400 });
  // A draw's website link is shown as a link: one that is not a plain https
  // address is refused, naming its row, rather than dropped.
  const linksBad = websiteLinksError(body || {});
  if (linksBad) return NextResponse.json({ error: linksBad }, { status: 400 });
  const staffBad = staffError(body?.staff);
  if (staffBad) return NextResponse.json({ error: staffBad }, { status: 400 });

  clearTeamsCache();
  const stored = await storedTeamsForChange();
  if (!stored) return NextResponse.json({ error: UNREAD }, { status: 503 });
  const teams = mergeTeams(stored);
  if (teams.some((t) => t.slug === slug)) return NextResponse.json({ error: `a team with slug "${slug}" already exists` }, { status: 409 });
  if (clash(teams, "password", password)) return NextResponse.json({ error: "that team code is already used by another team — codes must be unique" }, { status: 409 });

  const team = sanitizeTeam({ ...body, name, password }, { slug });
  if (!team.calendarKey) team.calendarKey = crypto.randomBytes(16).toString("hex");
  else if (clash(teams, "calendarKey", team.calendarKey)) return NextResponse.json({ error: "calendar key already in use" }, { status: 409 });

  await setStoredTeams([...stored, team]);
  clearTeamsCache();

  // Starter document (only if this slug has never held data): the imported
  // Majestri roster (players + parents' names/emails/mobiles, so parent login
  // and RSVPs work from day one), the weekly training schedule (flows into
  // the calendar tab and every subscribed calendar via the ICS feed, just
  // like Squadi-synced games), the season window the training runs inside
  // (the sessions themselves stay unbounded, so moving the season later moves
  // the training with it), the team's feature flags and what parents can see
  // of match day (defaults when omitted), and the kit the team wears.
  const players = sanitizePlayers(body.players);
  const sessions = sanitizeTrainingSessions(body.training);
  let seeded = 0;
  if (!(await getData(slug))) {
    await setData(slug, {
      team: {
        name: team.name, ageGroup: team.ageGroup || "",
        division: String(body.division || "").trim().slice(0, 80),
        whatsapp: String(body.whatsapp || "").trim().slice(0, 200),
        season: sanitizeSeason(body.season),
        coachPin: String(body.coachPin || "").trim().slice(0, 12),
        logo: sanitizeLogo(body.logo),
        ...(sanitizeLogo(body.logo) ? { logoFill: cleanFill(body.logoFill), logoSite: siteUrl(body.logoSite)?.href || "" } : {}),
        staff: sanitizeStaff(body.staff),
        matchFormat: defaultFormatForAgeGroup(team.ageGroup),
        features: sanitizeFeatures(body.features),
        suggestCoaches: sanitizeSuggestCoaches(body.suggestCoaches),
        parentsSee: sanitizeParentsSee(body.parentsSee),
        ...(sanitizeStrip(body.strip) ? { strip: sanitizeStrip(body.strip) } : {}),
        ...(sidesOf(team) ? { sides: sidesOf(team) } : {})
      },
      players, fixtures: [], sessions
    });
    seeded = players.length;
  }

  return NextResponse.json({ ok: true, team, playersImported: seeded, trainingSeeded: sessions.length });
}

// PATCH: edit a team. Stored teams edit in place; editing an env-defined team
// "takes it over" into the store (stored wins on slug), so coach emails or a
// rotated code no longer need an env change + restart. Slug is immutable.
export async function PATCH(req) {
  const gate = await requireTeamManager();
  if (gate.error) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  // The form sends only what has been changed in it, and says so. A page
  // opened before it did sends the whole form, its settings as the list had
  // them when it loaded, and would put them back: it is asked to reload.
  // Rotating the calendar key sends nothing else and is never refused.
  if (body.changedOnly !== true && Object.keys(body).some((k) => k !== "slug" && k !== "rotateCalendarKey")) {
    return NextResponse.json({ error: "Club admin has been updated. Reload the page, then make your change again." }, { status: 409 });
  }
  const slug = String(body?.slug || "").trim();
  clearTeamsCache();
  // One read of the stored teams: the team as it is, the checks against the
  // others, and the list written back all come from it.
  const stored = await storedTeamsForChange();
  if (!stored) return NextResponse.json({ error: UNREAD }, { status: 503 });
  const teams = mergeTeams(stored);
  const current = teams.find((t) => t.slug === slug);
  if (!current) return NextResponse.json({ error: "no such team" }, { status: 404 });

  if (body.password != null && String(body.password).trim().length < 4) {
    return NextResponse.json({ error: "team code must be at least 4 characters" }, { status: 400 });
  }
  if (body.password != null && clash(teams, "password", String(body.password).trim(), slug)) {
    return NextResponse.json({ error: "that team code is already used by another team" }, { status: 409 });
  }
  if (body.calendarKey != null && clash(teams, "calendarKey", String(body.calendarKey).trim(), slug)) {
    return NextResponse.json({ error: "calendar key already in use" }, { status: 409 });
  }
  const squadiBad = body.squadi != null ? squadiError(body.squadi) : null;
  if (squadiBad) return NextResponse.json({ error: squadiBad }, { status: 400 });
  const compsBad = competitionsError(body.competitions);
  if (compsBad) return NextResponse.json({ error: compsBad }, { status: 400 });
  const linksBad = websiteLinksError(body);
  if (linksBad) return NextResponse.json({ error: linksBad }, { status: 400 });
  const staffBad = body.staff != null ? staffError(body.staff) : null;
  if (staffBad) return NextResponse.json({ error: staffBad }, { status: 400 });

  const { stored: _s, legacy: _l, ...base } = current;
  const next = sanitizeTeam(body, { ...base, slug });
  if (!next.name || !next.password) return NextResponse.json({ error: "name and team code can't be empty" }, { status: 400 });
  // Rotate the calendar feed credential (e.g. after a leaked subscribe URL):
  // every existing subscription goes dead until re-subscribed with the new link.
  if (body.rotateCalendarKey === true) next.calendarKey = crypto.randomBytes(16).toString("hex");

  const i = stored.findIndex((t) => t && t.slug === slug);
  const list = i === -1 ? [...stored, next] : stored.map((t, k) => (k === i ? next : t));
  await setStoredTeams(list);
  clearTeamsCache();

  // Doc-held fields (shown throughout the dashboard) update in place too.
  let docUpdated = false;
  if (body.division != null || body.whatsapp != null || body.features != null || body.suggestCoaches != null || body.parentsSee != null || body.strip != null ||
      body.name != null || body.logo != null || body.logoFill != null || body.logoSite != null || body.staff != null || body.coachPin != null || body.season !== undefined ||
      body.squadi != null) {
    const doc = await getData(slug);
    if (doc) {
      const teamDoc = { ...(doc.team || {}) };
      if (body.name != null) teamDoc.name = next.name;
      if (body.division != null) teamDoc.division = String(body.division).trim().slice(0, 80);
      if (body.whatsapp != null) teamDoc.whatsapp = String(body.whatsapp).trim().slice(0, 200);
      if (body.season !== undefined) teamDoc.season = sanitizeSeason(body.season); // null clears
      // The features and what parents see go switch by switch: those sent,
      // over the team's as they are now (the form sends only those switched).
      if (body.features != null) teamDoc.features = sanitizeFeatures(overSwitches(teamFeatures(teamDoc), body.features));
      // Which of the team's coaches may use Suggest (only matters while it's on).
      if (body.suggestCoaches != null) teamDoc.suggestCoaches = sanitizeSuggestCoaches(body.suggestCoaches);
      if (body.parentsSee != null) teamDoc.parentsSee = sanitizeParentsSee(overSwitches(teamParentsSee(teamDoc), body.parentsSee));
      // The kit the team wears: "Red" or "Blue"; sent empty, the team has none set.
      if (body.strip != null) { const strip = sanitizeStrip(body.strip); if (strip) teamDoc.strip = strip; else delete teamDoc.strip; }
      // A new logo when one is sent; "" (removed in the form) goes back to the
      // club's crest. Anything else that isn't a logo leaves the logo alone.
      if (body.logo != null) { const l = sanitizeLogo(body.logo); if (l) teamDoc.logo = l; else if (body.logo === "") { delete teamDoc.logo; teamDoc.logoFill = 1; } }
      if (body.logoFill != null && teamDoc.logo) teamDoc.logoFill = cleanFill(body.logoFill);
      if (body.logoSite != null) teamDoc.logoSite = siteUrl(body.logoSite)?.href || "";
      if (body.staff != null) {
        // Staff is replaced wholesale, but for rows kept by name we preserve
        // (a) photos added in the dashboard and (b) the stored email when the
        // incoming row carries no email key at all — an older client that never
        // collected emails must not wipe someone's coach-level login. A row
        // that explicitly sends email: "" does clear it. Names are matched as
        // sanitizeStaff keeps them, trimmed, so a name stored as typed in Team
        // settings ("Byron " from a phone's keyboard) still finds its row.
        const prev = getStaff(teamDoc);
        const nameKey = (name) => String(name || "").trim().slice(0, 80);
        const prevByName = (name) => prev.find((p) => p && nameKey(p.name) === nameKey(name));
        const incoming = (Array.isArray(body.staff) ? body.staff : []).map((s) => {
          if (!s || typeof s !== "object" || s.email !== undefined) return s;
          const kept = prevByName(s.name)?.email;
          return kept ? { ...s, email: kept } : s;
        });
        teamDoc.staff = sanitizeStaff(incoming).map((s) => ({
          ...s, photo: prevByName(s.name)?.photo || ""
        }));
      }
      if (body.coachPin != null) teamDoc.coachPin = String(body.coachPin).trim().slice(0, 12);
      // Two feeds: the labels in wizard order, which the dashboard orders the
      // two games by. Back to one feed (or none): removed.
      if (body.squadi != null) { const sides = sidesOf(next); if (sides) teamDoc.sides = sides; else delete teamDoc.sides; }
      await setData(slug, { ...doc, team: teamDoc });
      docUpdated = true;
    }
  }

  return NextResponse.json({ ok: true, team: next, tookOver: i === -1 && !current.stored, docUpdated });
}

// DELETE: remove a wizard-created team's registration. The team's data
// document is left in the store, so re-adding the same slug restores it.
// Env-defined teams can't be deleted here (remove them from the env).
export async function DELETE(req) {
  const gate = await requireAdmin();
  if (gate.error) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const slug = String(body?.slug || "").trim();
  const stored = (await getStoredTeams()) || [];
  if (!stored.some((t) => t && t.slug === slug)) {
    return NextResponse.json({ error: "not a wizard-created team (env teams are removed via the TEAMS env var)" }, { status: 400 });
  }
  await setStoredTeams(stored.filter((t) => t && t.slug !== slug));
  clearTeamsCache();
  // purgeData: also wipe the team's document, so re-creating the slug seeds
  // a fresh starter document instead of restoring whatever was stored.
  if (body?.purgeData === true) await deleteData(slug);
  return NextResponse.json({ ok: true, purged: body?.purgeData === true });
}
