import { NextResponse } from "next/server";
import { updateData, getData } from "@/lib/store";
import { clubHasAdmin } from "@/lib/directory";
import { CLUB_SETS_LOOK } from "@/lib/clubLook";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { sanitizeParentsSee, teamParentsSee, sanitizeMatchFormat, formationFits, sanitizeRules, teamRules, applyRuleChanges, sanitizeSeason, sanitizeStrip, kitOver, sanitizeLogo } from "@/lib/teamSetup";
import { cleanFill } from "@/lib/clubs";
import { siteUrl } from "@/lib/clubSite";
import { sanitizeDutyModes } from "@/lib/dutyRotation";

export const dynamic = "force-dynamic";

// Narrow team-settings endpoint: writes ONLY the named team.* fields (what
// parents see, the match format, the match-day rules, the season window, the
// kit the team wears, the team's logo) and nothing else. The
// coach's settings screen may sit open for a long time; a parent's RSVP (or a
// live plan autosave) that lands between the coach's read and their save must
// survive, so this route re-reads the document, merges just the provided keys
// into data.team and never touches players/fixtures/sessions. A whole-document
// persist() from the settings screen would silently clobber that RSVP.
// Only the coach hat may write.
//
// Body: { dutyModes?, parentsSee?, matchFormat?, rules?, season?, strip?, kitChanges?, logo?,
// logoFill?, logoSite? } — at least one key required. season: { startISO,
// endISO } sets the window, null clears it. strip: "Red" (home kit) or "Blue"
// (away kit); anything else clears it. kitChanges: the colour of either kit or
// both, { home?, away? }, each a palette key (lib/clubDirectory.js
// KIT_COLOURS) or "" to take it away; a kit not sent, or sent a colour that
// isn't one, keeps its colour. (kit, both together, is refused: see below.) logo: the team's logo as the coach's browser made
// it (a data: URL of a picture, lib/teamSetup.js sanitizeLogo), "" to go back
// to the club's crest; a logo that isn't one is refused rather than taken as
// "". logoFill: how far it is enlarged in its circle (1 to FILL_MAX, and 1
// with no logo). logoSite: the club website it was picked from, for finding
// it again.
// parentsSee: the switches sent, each true or false; those not sent stay as
// they are. matchFormat: the fields sent; those not sent stay as they are.
// ruleChanges: the changes the Lineup rules card made (lib/teamSetup.js
// applyRuleChanges), applied in order to the rules as stored. rules, the whole
// list, is what a page loaded before that sends, and is taken whole.
// Response: { ok: true, team: { <only the provided keys, sanitised> } } so the
// client can patch its local state with exactly what was stored (what parents
// see whole, every switch; the rules whole). rulesFull: true when a rule
// added was left out, there being no room for it.
const KIT_RELOAD = "Team settings has been updated. Reload the page, then change the colour again.";
const CLUB_KEYS = ["kitChanges", "logo", "logoFill", "logoSite"];
const SETTING_KEYS = ["dutyModes", "parentsSee", "matchFormat", "rules", "ruleChanges", "season", "strip", "kit", "kitChanges", "logo", "logoFill", "logoSite"];

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const provided = SETTING_KEYS.filter((k) => k in body);
  if (!provided.length) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  if (v.hat.role !== "coach") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const team = v.team;

  // A club that has signed up sets the logo and the kits' colours for all its
  // teams (app/api/club-look); the team still says which kit it wears.
  if (CLUB_KEYS.some((k) => k in body)) {
    const doc = await getData(team.slug).catch(() => null);
    if (await clubHasAdmin(doc?.team?.club ?? team.club)) return NextResponse.json({ error: CLUB_SETS_LOOK }, { status: 403 });
  }

  // Made over the document as stored, and again over a write that lands
  // meanwhile (lib/store.js updateData), so neither undoes the other.
  const { reply } = await updateData(team.slug, (data) => {
    if (!data) return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };

    // Sanitise only what was sent; anything else on data.team is left as-is.
    const patch = {};
    // What parents see goes switch by switch: those sent, over the team's as
    // they are now, so a switch another coach has flipped since this page
    // loaded stays as they left it. (A page sends only the switch flipped;
    // one loaded before that sends them all.)
    if ("parentsSee" in body) {
      const sent = body.parentsSee;
      patch.parentsSee = sanitizeParentsSee(sent && typeof sent === "object" && !Array.isArray(sent) ? { ...teamParentsSee(data.team), ...sent } : sent);
    }
    // The match format goes field by field the same way: those sent, over the
    // team's format as stored, so a field another coach has changed since this
    // page loaded stays as they left it. (A page sends only the fields changed;
    // one loaded before that sends them all.) sanitizeMatchFormat fills any
    // field still missing from the age group's and fits the shape to the size.
    // A shape sent for a size the team no longer plays (another coach has
    // changed it) leaves the stored shape, where that still fits.
    if ("matchFormat" in body) {
      const sent = body.matchFormat;
      const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
      const stored = isRecord(data.team?.matchFormat) ? data.team.matchFormat : {};
      const fmt = sanitizeMatchFormat(isRecord(sent) ? { ...stored, ...sent } : sent, data.team?.ageGroup);
      const outfield = fmt.playersOnField - (fmt.hasGK ? 1 : 0);
      if (isRecord(sent) && "formation" in sent && fmt.formation !== String(sent.formation ?? "").trim().slice(0, 20) &&
          typeof stored.formation === "string" && formationFits(stored.formation, outfield)) fmt.formation = stored.formation;
      patch.matchFormat = fmt;
    }
    // Lineup rules go one change at a time, over the rules as they are now, so
    // a rule another coach has added, removed, switched or moved since this
    // page loaded stays as they left it.
    let rulesFull = false;
    if ("ruleChanges" in body) {
      if (!Array.isArray(body.ruleChanges) || body.ruleChanges.length > 100) return { reply: NextResponse.json({ error: "bad request" }, { status: 400 }) };
      const applied = applyRuleChanges(teamRules(data.team), body.ruleChanges);
      patch.rules = sanitizeRules(applied.rules);
      rulesFull = applied.full;
    } else if ("rules" in body) patch.rules = sanitizeRules(body.rules);
    if ("season" in body) patch.season = sanitizeSeason(body.season);
    // How each duty is filled ({ fruit: "auto" | "volunteer", ... }): the
    // duties sent, over the team's as stored.
    if ("dutyModes" in body) patch.dutyModes = sanitizeDutyModes(body.dutyModes, data.team?.dutyModes);
    if ("strip" in body) patch.strip = sanitizeStrip(body.strip);
    // The colours of the two kits ({ home, away }, palette keys): each kit sent,
    // over the team's as stored, so a kit another coach has changed meanwhile
    // keeps its colour. "" takes a kit's colour away.
    // Both kits' colours together come only from a page opened before colours
    // went kit by kit, and would put back the other kit's as it had it: it is
    // asked to reload (a 403, whose words such a page shows).
    if ("kit" in body) return { reply: NextResponse.json({ error: KIT_RELOAD }, { status: 403 }) };
    if ("kitChanges" in body) patch.kit = kitOver(data.team?.kit, body.kitChanges);
    if ("logo" in body) {
      patch.logo = sanitizeLogo(body.logo);
      if (body.logo && !patch.logo) return { reply: NextResponse.json({ error: "That picture can't be used as the logo. Try a smaller one." }, { status: 400 }) };
    }
    if ("logoFill" in body) patch.logoFill = cleanFill(body.logoFill);
    if ("logo" in body && !patch.logo) patch.logoFill = 1;
    if ("logoSite" in body) patch.logoSite = siteUrl(body.logoSite)?.href || "";

    // Merge just these team fields; players, fixtures and sessions are the
    // document as stored when written, so any RSVP that landed meanwhile rides
    // along intact.
    const next = { ...data, team: { ...(data.team || {}), ...patch } };
    return { write: next, reply: NextResponse.json({ ok: true, team: patch, ...(rulesFull ? { rulesFull: true } : {}) }) };
  });
  return reply;
}
