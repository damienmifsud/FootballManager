import { NextResponse } from "next/server";
import { updateData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { twinOf, canCoachGame } from "@/lib/dashboardData";

export const dynamic = "force-dynamic";

// Narrow endpoint for a paired round's teams: reads nothing, and writes ONLY
// fixture.sidePlayers and fixture.sidePublished on one game.
//
// One squad that plays as two teams replies once for both games of a round
// (lib/dashboardData twinOf). The coaches then pick who plays in which: a
// game's list is fixture.sidePlayers (player ids), and fixture.sidePublished
// says families may see it. A player may be on both games' lists. Until a game
// has a list it is for the whole squad. lib/protect.js keeps the
// whole-document save from writing either field.
//
// POST: coach hat only; a super admin "viewing as" someone is refused first.
// A coach whose staff row names a team of their own picks only that team's
// games (canCoachGame); a coach with none, and Club admin, picks either.
// Body: { fixtureId, playerIds?, published? }.
//   playerIds: the whole list. Ids of players not on the team are dropped. An
//     empty list takes the pick away, and what was published with it.
//   published: true or false. A game with no list cannot be published.
// Response: { ok: true, fixtureId, playerIds, published }: exactly what is
// stored (playerIds null when the game has no list).

export const COACH_ONLY = "Only coaches can pick the teams.";
export const NOT_PAIRED = "That game is not one of two on the day, so there are no teams to pick.";
export const OTHER_TEAM = "That is the other team's game. Its own coach picks it.";
export const NOTHING_TO_PUBLISH = "Pick the team before showing it to families.";

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const sent = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const hasList = "playerIds" in sent, hasPub = "published" in sent;
  if (typeof sent.fixtureId !== "string" || !sent.fixtureId || (!hasList && !hasPub)
    || (hasList && (!Array.isArray(sent.playerIds) || sent.playerIds.length > 200 || sent.playerIds.some((id) => typeof id !== "string")))
    || (hasPub && typeof sent.published !== "boolean")) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  if (v.hat.role !== "coach") return NextResponse.json({ error: COACH_ONLY }, { status: 403 });

  // Made over the document as stored, and again over a write that lands
  // meanwhile (lib/store.js updateData), so neither undoes the other.
  const { reply } = await updateData(v.team.slug, (data) => {
    if (!data || typeof data !== "object") return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };
    const f = (data.fixtures || []).find((x) => x && x.id === sent.fixtureId);
    if (!f) return { reply: NextResponse.json({ error: "no such fixture" }, { status: 404 }) };
    if (!twinOf(data, f)) return { reply: NextResponse.json({ error: NOT_PAIRED }, { status: 409 }) };
    if (!canCoachGame(data, f, v.email)) return { reply: NextResponse.json({ error: OTHER_TEAM }, { status: 403 }) };

    const onTeam = (Array.isArray(data.players) ? data.players : []).filter((p) => p && typeof p.id === "string").map((p) => p.id);
    let playerIds = Array.isArray(f.sidePlayers) ? f.sidePlayers.filter((id) => onTeam.includes(id)) : [];
    if (hasList) playerIds = onTeam.filter((id) => sent.playerIds.includes(id));
    let published = hasPub ? sent.published : !!f.sidePublished;
    if (!playerIds.length) {
      if (hasPub && sent.published && !hasList) return { reply: NextResponse.json({ error: NOTHING_TO_PUBLISH }, { status: 409 }) };
      published = false;
    }

    const next = { ...f };
    if (playerIds.length) next.sidePlayers = playerIds; else delete next.sidePlayers;
    if (published) next.sidePublished = true; else delete next.sidePublished;
    const write = { ...data, fixtures: data.fixtures.map((x) => (x && x.id === f.id ? next : x)) };
    return { write, reply: NextResponse.json({ ok: true, fixtureId: f.id, playerIds: playerIds.length ? playerIds : null, published }) };
  });
  return reply;
}
