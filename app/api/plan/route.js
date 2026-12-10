import { NextResponse } from "next/server";
import { updateData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { OPPOSITION } from "@/lib/lineup";
import { sanitizePlanShapes } from "@/lib/planner";
import { THEIR_TRAITS } from "@/lib/shapes";
import { sanitizeMatchLog, scoreOf } from "@/lib/liveGame";
import { canCoachGame } from "@/lib/dashboardData";
import { keeperPatch, keeperPer } from "@/lib/dutyRotation";

export const dynamic = "force-dynamic";

// Narrow game-plan endpoint: writes ONE fixture's plan (lineup blocks, format
// override, timer) and nothing else, so a mid-game autosave can never clobber
// an RSVP or coach edit that landed moments earlier. Only the coach hat may
// write.
//
// The plan's first-block keeper also writes back to the fixture's in-goal duty
// (fixture.gk) in the same merge, so the duty card and the plan always agree.
// gk is optional: absent or unchanged leaves the duty alone; "" clears it.
//
// Body: { fixtureId, plan, gk? }  — plan: { format?, subTimes, assignments,
//        overrides?, timer?, hintSeen?, opposition?, updatedAt }
//        opposition: weaker | even | stronger | hardest (anything else is dropped)
//        shapes?: { [period]: "2-3-1" }  our shape per period (else the home shape)
//        theirShapes?: { [period]: "2-3-1" | "t:<trait>" }  what they play
//        matchLog?: [{ id, t, kind: "goal" | "note", side, text }]  the live
//          game's goals and coach's notes (lib/liveGame.js); guarded here
//        score?: { us, them }  never taken from the client: it is always the
//          goals in matchLog, and a score sent without a log is dropped
//        gk: "" | a player id from this team's roster | with a keeper each
//          half or third, the periods' keepers joined by commas ("a,b")
export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const { fixtureId, gk } = body || {};
  let plan = body?.plan;
  if (!fixtureId || typeof plan !== "object" || plan === null || Array.isArray(plan)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (plan.assignments != null && !Array.isArray(plan.assignments)) {
    return NextResponse.json({ error: "bad plan" }, { status: 400 });
  }
  if (gk !== undefined && typeof gk !== "string") {
    return NextResponse.json({ error: "bad gk" }, { status: 400 });
  }
  // Opposition strength for this game: one of the four, else not stored.
  if ("opposition" in plan && !OPPOSITION.includes(plan.opposition)) {
    const { opposition, ...rest } = plan;
    plan = rest;
  }
  // Shapes per period: period keys 0-3, formation strings (theirs may be a trait).
  if ("shapes" in plan) plan = { ...plan, shapes: sanitizePlanShapes(plan.shapes) };
  if ("theirShapes" in plan) plan = { ...plan, theirShapes: sanitizePlanShapes(plan.theirShapes, THEIR_TRAITS.map((t) => t.id)) };
  // The live game: the match log is guarded, and the score is the goals in it.
  if ("matchLog" in plan) {
    const matchLog = sanitizeMatchLog(plan.matchLog, plan.format?.gameLength);
    plan = { ...plan, matchLog, score: scoreOf(matchLog) };
  } else if ("score" in plan) {
    const { score, ...rest } = plan;
    plan = rest;
  }

  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  if (v.hat.role !== "coach") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const team = v.team;

  // Made over the document as stored, and again over a write that lands
  // meanwhile (lib/store.js updateData), so neither undoes the other.
  const { reply } = await updateData(team.slug, (data) => {
    if (!data) return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };
    if (!(data.fixtures || []).some((f) => f.id === fixtureId)) {
      return { reply: NextResponse.json({ error: "no such fixture" }, { status: 404 }) };
    }
    // A paired round's game is planned by its own team's coach (lib/dashboardData).
    if (!canCoachGame(data, data.fixtures.find((f) => f.id === fixtureId), v.email)) {
      return { reply: NextResponse.json({ error: "That is the other team's game. Its own coach plans it." }, { status: 403 }) };
    }
    // The keeper sent: one id, or with a keeper each half or third the
    // periods' ids joined by commas (lib/dutyRotation.js keeperPatch), each
    // written to its own slot (gk, gk2, ...). A team with one keeper a game
    // takes only the first.
    const keepers = gk === undefined ? {} : keeperPatch(gk);
    if (keeperPer(data.team) !== "period") for (const k of Object.keys(keepers)) if (k !== "gk") delete keepers[k];
    if (Object.values(keepers).some((id) => id && !(data.players || []).some((p) => p.id === id))) {
      return { reply: NextResponse.json({ error: "no such player" }, { status: 400 }) };
    }

    // Merge just this one fixture's plan (and, when it actually changed, its
    // in-goal duty); every other field is preserved. An unset duty and "" both
    // mean "nobody yet", so sending "" to a fixture with no gk is not a change.
    const next = {
      ...data,
      fixtures: data.fixtures.map((f) => {
        if (f.id !== fixtureId) return f;
        const merged = { ...f, plan };
        for (const [k, id] of Object.entries(keepers)) if ((f[k] ?? "") !== id) merged[k] = id;
        return merged;
      })
    };
    return { write: next, reply: NextResponse.json({ ok: true }) };
  });
  return reply;
}
