import { NextResponse } from "next/server";
import { lookOf } from "@/lib/clubLook";
import crypto from "crypto";
import { updateStoredTeams, getData, updateData, deleteData, StoreBusyError } from "@/lib/store";
import { getTeams, mergeTeams, clearTeamsCache } from "@/lib/teams";
import { auth } from "@/auth";
import { isAdminEmail, clubAdminClub, sameClub, inAdminClub, membershipsForEmail, viewingAs, coachClubTeams } from "@/lib/directory";
import { defaultFormatForAgeGroup } from "@/lib/planner";
import { sanitizePlayers } from "@/lib/majestri";
import { sanitizeFeatures, sanitizeTrainingSessions, sanitizeStaff, sanitizeLogo, DEFAULT_FEATURES, sanitizeParentsSee, DEFAULT_PARENTS_SEE, sanitizeSeason, sanitizeStrip, sanitizeKit, kitOver, sanitizeClub, sanitizeSuggestCoaches, teamFeatures, teamParentsSee, getStaff, staffError } from "@/lib/teamSetup";
import { sanitizeCompetitions, competitionsError, squadiFeeds, websiteLinksError, sanitizeSeasonName } from "@/lib/competitions";
import { cleanFill, ourLogoFill } from "@/lib/clubs";
import { sanitizeDutyModes } from "@/lib/dutyRotation";
import { siteUrl } from "@/lib/clubSite";

export const dynamic = "force-dynamic";

const norm = (e) => (e || "").trim().toLowerCase();
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

// Team management for the /admin wizard. Super admins and club admins can
// list, create and edit teams; only super admins can delete one, switch on
// Suggest (the AI lineup, which the site's owner pays for) or see the teams'
// calendar keys. Wizard-created
// teams live in the store (club:teams) and are live immediately — no env
// edits, no restarts. Env-defined teams are listed read-only here (except
// that an edit "takes them over" into the store, which wins on slug).
async function requireAdmin() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "unauthorized", status: 401 };
  if (!isAdminEmail(email)) return { error: "forbidden", status: 403 };
  return { email };
}
async function requireTeamManager() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "unauthorized", status: 401 };
  if (isAdminEmail(email)) return { email };
  // A club admin runs one club's teams (`club`; "" for one given every club).
  const club = await clubAdminClub(email);
  if (club !== null) return { email, clubAdmin: true, club };
  // A coach, from their team's Settings: the teams they coach and no others,
  // and of those only where the fixtures come from (COACH_KEYS). Like a club
  // admin they are never shown a calendar key and can't touch Suggest.
  const coached = [...new Set((await membershipsForEmail(email)).memberships.filter((m) => m.role === "coach").map((m) => m.teamSlug))];
  // `full`: those whose club has no club admin, where the coach stands in for one.
  if (coached.length) return { email, clubAdmin: true, coach: true, slugs: coached, full: await coachClubTeams(email) };
  return { error: "forbidden", status: 403 };
}
// The look of a club's teams, from the first other team in it: null with none.
async function clubLookOf(club, exceptSlug) {
  try {
    for (const t of await getTeams()) {
      if (t.slug === exceptSlug) continue;
      const doc = await getData(t.slug).catch(() => null);
      if (doc?.team && sameClub(club, doc.team.club ?? t.club)) return lookOf(doc.team);
    }
  } catch {}
  return null;
}
// What a coach's save may hold: the team it is for, and its fixtures step.
const COACH_KEYS = ["slug", "changedOnly", "squadi", "sides", "seasonName", "competitions"];
const COACH_ONLY_FIXTURES = "Only the club's admins can change that. A coach can change where the team's fixtures come from.";
const VIEW_AS_READ_ONLY = "Read only while viewing as someone else.";
// Is this team one the person may list and change? Everyone's for the super
// admin; for a club admin, a team of the club they run.
const runs = async (gate, team) => {
  if (gate.coach) return gate.slugs.includes(team.slug);
  if (!gate.clubAdmin || !gate.club) return true;
  const doc = await Promise.resolve(getData(team.slug)).catch(() => null);
  return inAdminClub(gate.club, team, doc);
};

// A name as an ID: every name with the same letters and numbers in the same
// order comes to the same one, cut to 40 characters.
const wholeSlug = (name) => String(name || "")
  .toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "");
const slugify = (name) => wholeSlug(name).slice(0, 40);
// An error answer, with the step of the team setup it is about (`at`), so the
// setup can point there: "team", "fixtures" or "extras".
const refuse = (error, status, at) => NextResponse.json({ error, ...(at ? { at } : {}) }, { status });

function sanitizeTeam(input, existing = {}) {
  const t = { ...existing };
  if (input.name != null) t.name = String(input.name).trim().slice(0, 80);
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
  // The two teams' names for a squad that plays as two before either has a
  // draw to link (sidesError has checked them). With two feeds the feeds'
  // labels are the names, and these are not read. Sent empty: removed.
  if (input.sides != null) {
    const names = sideNames(input.sides);
    if (names) t.sides = names; else delete t.sides;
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
// A team as a save answers it: the calendar key is a credential the super
// admin alone is shown (GET keeps the same line).
const answered = (team, gate) => {
  if (!gate.clubAdmin) return team;
  const { calendarKey, ...rest } = team;
  return rest;
};
// Two match formats the same in every part the age group sets.
const FORMAT_KEYS = ["gameLength", "periods", "playersOnField", "hasGK", "formation", "subInterval"];
const sameFormat = (a, b) => FORMAT_KEYS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));
// A team document's age group, changed. Its match format follows, unless the
// coach has made one of their own: a format that is the default of the age
// group the document had, or of one the setup knew it by (`alsoWas`), is
// still a default, and is moved to the new age group's.
function moveAgeGroup(teamDoc, to, alsoWas = []) {
  const was = [teamDoc.ageGroup, ...alsoWas];
  if (!teamDoc.matchFormat || was.some((a) => sameFormat(teamDoc.matchFormat, defaultFormatForAgeGroup(a)))) {
    teamDoc.matchFormat = defaultFormatForAgeGroup(to);
  }
  teamDoc.ageGroup = to;
}

// Where a new team goes: its ID, and whether that ID holds the kept document
// of a team removed earlier, which then comes back. A team already set up
// under this name is refused. The ID is the name's, cut to 40 characters, so
// two names can come to the same one: when the team already set up there,
// or the kept document, is another name's (one that differs only after the
// cut, or a team renamed since), the new team takes the next free ID with a
// number on the end ("-2"), and its document records the name's ID it was
// placed for (`numberedFor`). A name short enough not to be cut brings back
// whatever was kept under its ID, as it always has (its coach may have
// renamed it), unless that document was placed there for another name:
// "U9 Blue 2" never brings back the "U9 Blue" kept at u9-blue-2, while "U9
// Blue" does, whatever its coach has called it since. An ID the super admin
// chose (`explicit`) is taken as it is, or refused.
const numberedBase = (slug) => (slug.length > 37 ? slug.slice(0, 37).replace(/-+$/, "") : slug);
async function placeTeam(teams, name, slug, explicit) {
  const whole = wholeSlug(name);
  const sameName = (other) => wholeSlug(other) === whole;
  const at = async (id, first) => {
    const taken = teams.find((t) => t.slug === id);
    if (taken) return explicit || sameName(taken.name) ? { taken } : null;
    const doc = await getData(id).catch(() => null);
    const placedFor = doc?.team?.numberedFor;
    const ours = placedFor ? placedFor === whole : first && whole === id;
    if (!doc || explicit || ours || sameName(doc?.team?.name)) return { slug: id };
    return null;
  };
  const first = await at(slug, true);
  if (first) return first;
  const base = numberedBase(slug);
  for (let n = 2; n <= 50; n++) {
    const next = await at(`${base}-${n}`, false);
    if (next) return next;
  }
  return { full: true };
}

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
// Two names given without feeds: [a, b] trimmed, or null when there are not two.
const sideNames = (input) => {
  const names = (Array.isArray(input) ? input : []).map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean);
  return names.length === 2 ? names : null;
};
function sidesError(input) {
  if (input == null || (Array.isArray(input) && input.length === 0)) return null;
  const names = sideNames(input);
  if (!names || !Array.isArray(input) || input.length !== 2) return "a squad that plays as two teams needs a name for each, like McKay and McKain";
  if (names.some((n) => n.length > SIDE_LABEL_MAX)) return `a team's name can be at most ${SIDE_LABEL_MAX} characters`;
  if (names[0].toLowerCase() === names[1].toLowerCase()) return "the two teams' names must be different";
  return null;
}
// The document's team.sides: the two feeds' labels in wizard order, else the
// two names given without feeds, or none.
const sidesOf = (team) => { const f = squadiFeeds(team); return f.length === 2 ? f.map((x) => x.label) : sideNames(team?.sides); };
// A side renamed (same place in the pair, new name): everything that carries
// the old name takes the new one, so hand-entered games, coaches' own teams
// and players' usual teams stay with their side.
function renameSides(doc, teamDoc, was, now) {
  const map = new Map();
  if (Array.isArray(was) && Array.isArray(now)) was.forEach((name, i) => { if (name && now[i] && name !== now[i] && !now.includes(name)) map.set(name, now[i]); });
  if (!map.size) return doc;
  const re = (list) => (Array.isArray(list) ? list.map((x) => (x && map.has(x.side) ? { ...x, side: map.get(x.side) } : x)) : list);
  if (Array.isArray(teamDoc.staff)) teamDoc.staff = re(teamDoc.staff);
  return { ...doc, ...(Array.isArray(doc.fixtures) ? { fixtures: re(doc.fixtures) } : {}), ...(Array.isArray(doc.players) ? { players: re(doc.players) } : {}) };
}

// Uniqueness across BOTH sources (`teams`, the registry as just read): the
// calendar key is the feed credential, so a collision would cross team lines.
function clash(teams, field, value, exceptSlug) {
  if (!value) return false;
  return teams.some((t) => t.slug !== exceptSlug && t[field] === value);
}

// The stored teams (club:teams), read for a change to them, or null when the
// read failed. A failed read is not taken as no stored teams: a create would
// find a stored team's slug free, and an edit would start from an
// env copy and write it over the stored entry.
//
// A change to them is made over the list as stored when it is written
// (lib/store.js updateStoredTeams): two teams set up at the same moment are
// both kept, and an edit never puts back a team another save has just
// changed. change(stored) gives { write, reply } or { reply } to refuse.
// Only the store's own failures are said this way; a fault in the change
// itself goes on as any other.
async function changeStoredTeams(change) {
  const inChange = new WeakSet();
  try {
    return await updateStoredTeams(async (stored) => {
      try { return await change(stored); } catch (e) { if (e && typeof e === "object") inChange.add(e); throw e; }
    });
  } catch (e) {
    if (e && typeof e === "object" && inChange.has(e)) throw e;
    console.error("Could not change the stored teams:", e);
    return { reply: NextResponse.json({ error: e instanceof StoreBusyError ? BUSY : UNREAD }, { status: 503 }) };
  }
}
const UNREAD = "Couldn't read the club's teams just now, so nothing was saved. Try again.";
const BUSY = "The club's teams were being changed by someone else just then, so nothing was saved. Try again.";

// GET: every team, flagged by source, including codes/keys (admin-only view)
// plus the doc-held fields the wizard can edit (division, WhatsApp, features,
// what parents can see, the season window, the club, the kit the team wears
// and the colours of its two kits). A team whose document couldn't be read is
// flagged readFailed, with those fields empty: the wizard won't open its form,
// which would show them empty and save the empties over the real ones. When
// the stored teams can't be read, no list at all (503): one without them
// would leave them out, and show a team Club admin has edited as its env copy.
export async function GET(req) {
  const gate = await requireTeamManager();
  if (gate.error) return NextResponse.json({ error: gate.error }, { status: gate.status });
  // ?logo=<slug>: that team's own logo, which the list leaves out (it is the
  // one heavy field), for the team form to show and resize.
  const logoOf = req?.url ? new URL(req.url).searchParams.get("logo") : null;
  if (logoOf != null) {
    const team = (await getTeams()).find((t) => t.slug === logoOf);
    if (!team || !(await runs(gate, team))) return NextResponse.json({ error: "No such team." }, { status: 404 });
    const doc = await getData(team.slug).catch(() => null);
    return NextResponse.json({ logo: sanitizeLogo(doc?.team?.logo) });
  }
  clearTeamsCache(); // admin view should never be stale
  let teams;
  try { teams = await getTeams({ strict: true }); }
  catch { return NextResponse.json({ error: "Couldn't load the teams. Try again." }, { status: 503 }); }
  if (gate.coach) teams = teams.filter((t) => gate.slugs.includes(t.slug));
  const enriched = await Promise.all(teams.map(async (t) => {
    let doc = null, readFailed = false;
    try { doc = await getData(t.slug); } catch { readFailed = true; }
    const feeds = squadiFeeds(t);
    return {
      slug: t.slug, name: t.name,
      // The calendar key is a credential, and the setup shows it only to
      // the super admin: a club admin's list goes without.
      ...(gate.clubAdmin ? {} : { calendarKey: t.calendarKey || "" }),
      // A team defined in the environment may have no age group of its own:
      // then the one its document has (its coach's) is the one shown.
      ageGroup: t.ageGroup || doc?.team?.ageGroup || "", coachEmails: t.coachEmails || [],
      squadi: feeds.length === 2 ? feeds : (feeds[0] || null),
      sides: feeds.length === 2 ? [] : (sideNames(t.sides) || []),
      seasonName: sanitizeSeasonName(t.seasonName),
      competitions: Array.isArray(t.competitions) ? t.competitions : [],
      source: t.stored ? "stored" : (t.legacy ? "legacy" : "env"),
      division: doc?.team?.division || "",
      whatsapp: doc?.team?.whatsapp || "",
      season: sanitizeSeason(doc?.team?.season),
      features: { ...DEFAULT_FEATURES, ...(doc?.team?.features || {}) },
      // How each duty is filled, and whether a keeper plays the whole game (lib/dutyRotation.js).
      dutyModes: sanitizeDutyModes(null, doc?.team?.dutyModes),
      suggestCoaches: sanitizeSuggestCoaches(doc?.team?.suggestCoaches),
      parentsSee: { ...DEFAULT_PARENTS_SEE, ...(doc?.team?.parentsSee || {}) },
      strip: sanitizeStrip(doc?.team?.strip),
      // The team's club (a key of lib/clubDirectory.js, or its name as typed)
      // and the colours of its two kits.
      club: sanitizeClub(doc?.team?.club),
      kit: sanitizeKit(doc?.team?.kit),
      // As the team page shows them: a team from before the staff list has its
      // head coach, assistant coach and manager in fields of their own.
      staff: getStaff(doc?.team).map(({ role, name, mobile, email }) => ({ role, name, mobile, email: email || "" })),
      hasLogo: !!doc?.team?.logo, // the data URL itself is too heavy for the list (?logo=<slug> has it)
      logoFill: ourLogoFill(doc?.team), logoSite: doc?.team?.logoSite || "",
      matchFormat: doc?.team?.matchFormat || null, // a competition being added starts from it
      hasData: !!doc,
      ...(readFailed ? { readFailed: true } : {})
    };
  }));
  // A club admin's list is their own club's teams. One whose club couldn't be
  // read is left out: it can't be shown to be theirs.
  const mine = gate.clubAdmin && gate.club ? enriched.filter((t) => !t.readFailed && sameClub(gate.club, t.club)) : enriched;
  return NextResponse.json({ teams: mine, ...(gate.clubAdmin && gate.club ? { club: gate.club } : {}) });
}

// POST: create a team. Auto-derives slug from the name and generates the
// calendar key when omitted; seeds a clean starter
// document (name, age group, match-format default) so the team opens ready to
// use rather than as sample data. A slug whose document was kept when its team
// was removed brings that document back instead: `restored` says so, and
// of what the setup sent for the document only the team step's answers are
// used: the name, the age group (and the match format with it, unless the
// coach made one of their own) and the season, when one was chosen.
export async function POST(req) {
  const gate = await requireTeamManager();
  if (gate.error) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }

  if (gate.coach) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (viewingAs(req, gate.email)) return NextResponse.json({ error: VIEW_AS_READ_ONLY }, { status: 403 });
  // A club admin's new team is in the club they run, whatever was sent.
  if (gate.clubAdmin && gate.club && body && typeof body === "object") body.club = gate.club;
  const name = String(body?.name || "").trim();
  if (!name) return refuse("team name is required", 400, "team");
  const explicit = !!body?.slug;
  const asked = explicit ? String(body.slug).trim() : slugify(name);
  // The ID comes from the name unless the super admin chose one, so a name
  // that makes none is said as a name.
  if (!SLUG_RE.test(asked)) return refuse(explicit ? "bad slug (lowercase letters, numbers, dashes)" : "Give the team a name with at least two letters or numbers (A to Z, 0 to 9) in it.", 400, "team");
  const squadiBad = (body?.squadi != null ? squadiError(body.squadi) : null) || sidesError(body?.sides);
  if (squadiBad) return refuse(squadiBad, 400, "fixtures");
  // A competition's Dribl link must be a Dribl fixtures request, and a
  // competition has one source: said plainly rather than dropped.
  const compsBad = competitionsError(body?.competitions);
  if (compsBad) return refuse(compsBad, 400, "fixtures");
  // A draw's website link is shown as a link: one that is not a plain https
  // address is refused, naming its row, rather than dropped.
  const linksBad = websiteLinksError(body || {});
  if (linksBad) return refuse(linksBad, 400, "fixtures");
  const staffBad = staffError(body?.staff);
  if (staffBad) return refuse(staffBad, 400, "coaches");

  clearTeamsCache();
  // One read of the stored teams: the ID check, and the list
  // written back, all come from it (made again over a list changed meanwhile).
  const placed = await changeStoredTeams(async (stored) => {
    const teams = mergeTeams(stored);
    const place = await placeTeam(teams, name, asked, explicit);
    if (place.taken) return { reply: refuse(`A team called "${place.taken.name || name}" is already set up (its ID is ${place.taken.slug}). Give this one a different name.`, 409, "team") };
    if (place.full) return { reply: refuse("Too many teams already have IDs made from this name. Give this one a different name.", 409, "team") };
    const slug = place.slug;
    // The calendar key is the super admin's too: a club admin's team always gets one made up.
    const team = sanitizeTeam({ ...body, name, calendarKey: gate.clubAdmin ? null : body?.calendarKey }, { slug });
    if (!team.calendarKey) team.calendarKey = crypto.randomBytes(16).toString("hex");
    else if (clash(teams, "calendarKey", team.calendarKey)) return { reply: refuse("calendar key already in use", 409, "extras") };
    return { write: [...stored, team], team, slug };
  });
  clearTeamsCache();
  if (!placed.write) return placed.reply;
  const { team, slug } = placed;

  // Starter document (only if this slug has never held data): the imported
  // Majestri roster (players + parents' names/emails/mobiles, so parent login
  // and RSVPs work from day one), the weekly training schedule (flows into
  // the calendar tab and every subscribed calendar via the ICS feed, just
  // like Squadi-synced games), the season window the training runs inside
  // (the sessions themselves stay unbounded, so moving the season later moves
  // the training with it), the team's feature flags and what parents can see
  // of match day (defaults when omitted), its club, the kit the team wears
  // and the colours of its two kits.
  const players = sanitizePlayers(body.players);
  const sessions = sanitizeTrainingSessions(body.training);
  // Suggest is the super admin's to switch on: a club admin's new team starts without it.
  const features = gate.clubAdmin ? { ...sanitizeFeatures(body.features), suggest: false } : sanitizeFeatures(body.features);
  // The logo and kit colours are the club's (lib/clubLook.js): a new team in a
  // club that already has teams takes theirs, whatever was sent.
  const clubs = sanitizeClub(body.club) ? await clubLookOf(sanitizeClub(body.club), slug) : null;
  // Made over the team's document as stored when written (lib/store.js
  // updateData): one brought back keeps a reply that lands meanwhile.
  const { fresh } = await updateData(slug, (kept) => {
    if (kept) {
      // A team brought back takes the team step's answers. Suggest is the super
      // admin's: brought back by a club admin, the team has it off until the
      // super admin turns it on again.
      const teamDoc = { ...(kept.team || {}), name: team.name };
      if (team.ageGroup && team.ageGroup !== teamDoc.ageGroup) moveAgeGroup(teamDoc, team.ageGroup);
      const season = sanitizeSeason(body.season);
      if (season) teamDoc.season = season;
      // The club is the team step's first answer: a team brought back takes it
      // when one was given. Its kit colours are an extra, and stay as kept.
      if (sanitizeClub(body.club)) teamDoc.club = sanitizeClub(body.club);
      const sides = sidesOf(team);
      if (sides) teamDoc.sides = sides; else delete teamDoc.sides;
      if (gate.clubAdmin) { teamDoc.features = { ...(teamDoc.features || {}), suggest: false }; teamDoc.suggestCoaches = []; }
      return { write: { ...kept, team: teamDoc }, fresh: false };
    }
    return {
      fresh: true,
      write: {
        team: {
          name: team.name, ageGroup: team.ageGroup || "",
          // Its ID is another name's with a number on the end: placed for this one (placeTeam).
          ...(!explicit && slug !== asked ? { numberedFor: wholeSlug(name) } : {}),
          // The club it belongs to, which decides the crest it shows (lib/clubs.js ourCrest).
          ...(sanitizeClub(body.club) ? { club: sanitizeClub(body.club) } : {}),
          division: String(body.division || "").trim().slice(0, 80),
          whatsapp: String(body.whatsapp || "").trim().slice(0, 200),
          season: sanitizeSeason(body.season),
          logo: clubs ? clubs.logo : sanitizeLogo(body.logo),
          ...(clubs ? (clubs.logo ? { logoFill: clubs.logoFill, logoSite: clubs.logoSite } : {})
            : sanitizeLogo(body.logo) ? { logoFill: cleanFill(body.logoFill), logoSite: siteUrl(body.logoSite)?.href || "" } : {}),
          staff: sanitizeStaff(body.staff),
          matchFormat: defaultFormatForAgeGroup(team.ageGroup),
          features,
          ...(Object.keys(sanitizeDutyModes(body.dutyModes)).length ? { dutyModes: sanitizeDutyModes(body.dutyModes) } : {}),
          suggestCoaches: gate.clubAdmin ? [] : sanitizeSuggestCoaches(body.suggestCoaches),
          parentsSee: sanitizeParentsSee(body.parentsSee),
          ...(sanitizeStrip(body.strip) ? { strip: sanitizeStrip(body.strip) } : {}),
          // The colours of its two kits, when any were chosen.
          ...(Object.keys(sanitizeKit(clubs ? clubs.kit : body.kit)).length ? { kit: sanitizeKit(clubs ? clubs.kit : body.kit) } : {}),
          ...(sidesOf(team) ? { sides: sidesOf(team) } : {})
        },
        players, fixtures: [], sessions
      }
    };
  });
  const seeded = fresh ? players.length : 0;

  return NextResponse.json({ ok: true, team: answered(team, gate), playersImported: seeded, trainingSeeded: fresh ? sessions.length : 0, ...(fresh ? {} : { restored: true }) });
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
  // Both kits' colours together come only from a form opened before colours
  // went kit by kit: it would put back the other kit's as it had it.
  if (body.kit != null) {
    return NextResponse.json({ error: "Club admin has been updated. Reload the page, then make your change again." }, { status: 409 });
  }
  const slug = String(body?.slug || "").trim();
  if (viewingAs(req, gate.email)) return NextResponse.json({ error: VIEW_AS_READ_ONLY }, { status: 403 });
  if (gate.coach) {
    if (!gate.slugs.includes(slug)) return NextResponse.json({ error: "no such team" }, { status: 404 });
    if (!gate.full.includes(slug) && Object.keys(body).some((k) => !COACH_KEYS.includes(k))) return NextResponse.json({ error: COACH_ONLY_FIXTURES }, { status: 403 });
  }
  clearTeamsCache();
  // A club admin changes only their own club's teams, and can't move one to
  // another club. Another club's team is answered as one that isn't there.
  if (gate.clubAdmin && gate.club) {
    const team = (await getTeams()).find((t) => t.slug === slug);
    if (!team || !(await runs(gate, team))) return NextResponse.json({ error: "no such team" }, { status: 404 });
    delete body.club;
  }
  // The calendar key is the super admin's: a club admin's save leaves it as it is.
  if (gate.clubAdmin) { delete body.calendarKey; delete body.rotateCalendarKey; }
  // One read of the stored teams: the team as it is, the checks against the
  // others, and the list written back all come from it (made again over a
  // list changed meanwhile).
  const edited = await changeStoredTeams((stored) => {
    const teams = mergeTeams(stored);
    const current = teams.find((t) => t.slug === slug);
    if (!current) return { reply: NextResponse.json({ error: "no such team" }, { status: 404 }) };
    if (body.calendarKey != null && clash(teams, "calendarKey", String(body.calendarKey).trim(), slug)) {
      return { reply: refuse("calendar key already in use", 409, "extras") };
    }
    const squadiBad = (body.squadi != null ? squadiError(body.squadi) : null) || sidesError(body.sides);
    if (squadiBad) return { reply: refuse(squadiBad, 400, "fixtures") };
    const compsBad = competitionsError(body.competitions);
    if (compsBad) return { reply: refuse(compsBad, 400, "fixtures") };
    const linksBad = websiteLinksError(body);
    if (linksBad) return { reply: refuse(linksBad, 400, "fixtures") };
    const staffBad = body.staff != null ? staffError(body.staff) : null;
    if (staffBad) return { reply: refuse(staffBad, 400, "coaches") };

    const { stored: _s, legacy: _l, ...base } = current;
    const next = sanitizeTeam(body, { ...base, slug });
    if (!next.name) return { reply: refuse("name can't be empty", 400, "team") };
    // Rotate the calendar feed credential (e.g. after a leaked subscribe URL):
    // every existing subscription goes dead until re-subscribed with the new link.
    if (body.rotateCalendarKey === true) next.calendarKey = crypto.randomBytes(16).toString("hex");

    const i = stored.findIndex((t) => t && t.slug === slug);
    const list = i === -1 ? [...stored, next] : stored.map((t, k) => (k === i ? next : t));
    return { write: list, current, next, tookOver: i === -1 && !current.stored };
  });
  clearTeamsCache();
  if (!edited.write) return edited.reply;
  const { current, next, tookOver } = edited;

  // Doc-held fields (shown throughout the dashboard) update in place too.
  let docUpdated = false;
  if (body.division != null || body.whatsapp != null || body.features != null || body.dutyModes != null || body.suggestCoaches != null || body.parentsSee != null || body.strip != null || body.club != null || body.kitChanges != null ||
      body.name != null || body.ageGroup != null || body.logo != null || body.logoFill != null || body.logoSite != null || body.staff != null || body.season !== undefined ||
      body.squadi != null || body.sides != null) {
    // Made over the document as stored when written (lib/store.js updateData).
    ({ docUpdated } = await updateData(slug, (doc) => {
      if (!doc) return { docUpdated: false };
      const teamDoc = { ...(doc.team || {}) };
      // The name and age group the team shows are the document's, which its
      // coach can also change (Team settings). The setup always sends both,
      // so they are written only when they differ from what the setup was
      // showing (for an age group, the registry's, or the document's when the
      // registry has none, as GET shows it): saving something else never
      // undoes a coach's change. An age group left unset is not written.
      if (body.name != null && next.name !== current.name) {
        teamDoc.name = next.name;
        // Renamed to the name its own ID makes, it is that name's from now on (placeTeam).
        if (wholeSlug(next.name) === slug) delete teamDoc.numberedFor;
      }
      const shownAge = current.ageGroup || teamDoc.ageGroup || "";
      if (body.ageGroup != null && next.ageGroup && next.ageGroup !== shownAge) moveAgeGroup(teamDoc, next.ageGroup, [current.ageGroup]);
      if (body.division != null) teamDoc.division = String(body.division).trim().slice(0, 80);
      if (body.whatsapp != null) teamDoc.whatsapp = String(body.whatsapp).trim().slice(0, 200);
      if (body.season !== undefined) teamDoc.season = sanitizeSeason(body.season); // null clears
      // The features and what parents see go switch by switch: those sent,
      // over the team's as they are now (the form sends only those switched).
      // Suggest, and who may use it, stay as they were on a club admin's save.
      if (body.features != null) {
        const features = sanitizeFeatures(overSwitches(teamFeatures(teamDoc), body.features));
        teamDoc.features = gate.clubAdmin ? { ...features, suggest: teamFeatures(teamDoc).suggest } : features;
      }
      // How the goalkeeper duty runs: what was sent, over the team's as stored.
      if (body.dutyModes != null) teamDoc.dutyModes = sanitizeDutyModes(body.dutyModes, teamDoc.dutyModes);
      // Which of the team's coaches may use Suggest (only matters while it's on).
      if (body.suggestCoaches != null && !gate.clubAdmin) teamDoc.suggestCoaches = sanitizeSuggestCoaches(body.suggestCoaches);
      if (body.parentsSee != null) teamDoc.parentsSee = sanitizeParentsSee(overSwitches(teamParentsSee(teamDoc), body.parentsSee));
      // The kit the team wears: "Red" or "Blue"; sent empty, the team has none set.
      if (body.strip != null) { const strip = sanitizeStrip(body.strip); if (strip) teamDoc.strip = strip; else delete teamDoc.strip; }
      // The team's club; sent empty, the team has none again. The colours of
      // its two kits go kit by kit: each sent over the team's as stored ("" takes
      // one away), so a kit's colour a coach has changed since stays.
      if (body.club != null) { const club = sanitizeClub(body.club); if (club) teamDoc.club = club; else delete teamDoc.club; }
      if (body.kitChanges != null) { const kit = kitOver(teamDoc.kit, body.kitChanges); if (Object.keys(kit).length) teamDoc.kit = kit; else delete teamDoc.kit; }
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
        // Each stored row goes with one incoming row at most: the first with
        // its name and role, else the first with its name, in list order. Two
        // rows with one name (one person in two roles, or two people) each
        // keep their own photo, and neither is given the other's.
        const prev = getStaff(teamDoc);
        const nameKey = (s) => String(s?.name || "").trim().slice(0, 80);
        const roleKey = (s) => String(s?.role || "").trim().slice(0, 40) || "Coach";
        // The rows sanitizeStaff keeps, in order, so the k-th is its k-th.
        const rows = (Array.isArray(body.staff) ? body.staff : []).filter((s) => s && typeof s === "object" && nameKey(s));
        const used = new Set();
        const claim = (s, sameRole) => {
          const j = prev.findIndex((p, i) => !used.has(i) && p && nameKey(p) === nameKey(s) && (!sameRole || roleKey(p) === roleKey(s)));
          if (j >= 0) used.add(j);
          return j;
        };
        const match = rows.map((s) => claim(s, true));
        rows.forEach((s, k) => { if (match[k] < 0) match[k] = claim(s, false); });
        const was = (k) => (match[k] >= 0 ? prev[match[k]] : null);
        const incoming = rows.map((s, k) => {
          if (s.email !== undefined) return s;
          const kept = was(k)?.email;
          return kept ? { ...s, email: kept } : s;
        });
        teamDoc.staff = sanitizeStaff(incoming).map((s, k) => ({
          ...s, photo: was(k)?.photo || "",
          // A coach's own team (Team settings' Team staff) stays with their row.
          ...(was(k)?.side ? { side: was(k).side } : {})
        }));
      }
      // Two feeds: the labels in wizard order, which the dashboard orders the
      // two games by. Back to one feed (or none): removed.
      let out = doc;
      if (body.squadi != null || body.sides != null) {
        const sides = sidesOf(next);
        if (sides) { out = renameSides(doc, teamDoc, doc.team?.sides, sides); teamDoc.sides = sides; } else delete teamDoc.sides;
      }
      return { write: { ...out, team: teamDoc }, docUpdated: true };
    }));
  }

  return NextResponse.json({ ok: true, team: answered(next, gate), tookOver, docUpdated });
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
  const removed = await changeStoredTeams((stored) => {
    if (!stored.some((t) => t && t.slug === slug)) {
      return { reply: NextResponse.json({ error: "not a wizard-created team (env teams are removed via the TEAMS env var)" }, { status: 400 }) };
    }
    return { write: stored.filter((t) => t && t.slug !== slug) };
  });
  clearTeamsCache();
  if (!removed.write) return removed.reply;
  // purgeData: also wipe the team's document, so re-creating the slug seeds
  // a fresh starter document instead of restoring whatever was stored.
  if (body?.purgeData === true) await deleteData(slug);
  return NextResponse.json({ ok: true, purged: body?.purgeData === true });
}
