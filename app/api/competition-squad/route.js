import { NextResponse } from "next/server";
import { getData, updateData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { knownCompetitions, sanitizeSquad, applySquadChanges, SQUAD_CHANGES_MAX } from "@/lib/competitions";
import { SQUAD_OUT_OF_DATE } from "@/lib/dashboardData";

export const dynamic = "force-dynamic";

// Narrow endpoint for competition squads: reads and writes ONLY
// data.competitionSquads, the coach's pick of who is in each competition's
// squad (lib/competitions.js).
//
// A team's season is for everyone. Another competition (a winter tournament,
// an invitational league) often takes part of the squad, and only those
// players should be asked to reply and counted for its games. The pick lives
// on the team document as data.competitionSquads[competitionId] =
// [playerId, …]; no entry means everyone. lib/protect.js keeps the
// whole-document save from writing it.
//
// Not the weekly split of one squad between two teams in a round: that is a
// per-game list and has its own route.
//
// GET: any member of the team. Response: { competitions: [{ id, name,
// playerIds }] } — every competition the team has (its registry entry's list,
// plus any that only survive on its games), each with its squad (the picked
// players still on the team) or null for everyone. This is what the picker in
// Team settings lists.
//
// POST: coach hat only in account mode; legacy team-code mode trusts any code
// holder, as the other narrow routes do. A super admin "viewing as" someone is
// refused before anything else.
// Body: { comp, changes } or { comp, playerIds }. comp must be one of the
// team's competitions, so a squad can never be written for a competition the
// team does not have.
//   changes: the switches the coach flipped, in order ({ everyone } or
//     { player, in }: applySquadChanges in lib/competitions.js), applied over
//     the squad as stored. This is what the squads card sends: a page opened
//     before another coach changed the squad puts in or takes out only the
//     players it switched, and leaves the rest as the other coach left them.
//     Switches for players not on the team are passed over, but switches
//     that put players in, naming none who is on the team, are refused as a
//     whole squad naming none would be (below). Response:
//     { ok: true, comp, playerIds, onTeam, emptied? }: onTeam, the ids of the
//     players on the team, so the card can tell a player who has left the
//     team from one another coach has taken out of the squad; emptied, that
//     the squad is everyone because a switch took the last player out.
//   playerIds: the whole squad, an array of player ids, or null for everyone
//     (a page from before switches were sent, and the assistants' route). Ids
//     of players who are not on the team are dropped. A list that names
//     players, none of them on the team, is refused (409, with a sentence the
//     card shows) and nothing is written: it comes from a page opened before
//     the team's players were cleared and added again, and stored as everyone
//     it would quietly undo a squad already picked. Response:
//     { ok: true, comp, playerIds }.
// Either way an empty squad is stored as everyone (a competition is never for
// no one), and playerIds in the answer is exactly what was stored (null for
// everyone).

export const COACH_ONLY = "Only coaches can pick a squad.";
export const NO_SUCH_COMPETITION = "That competition is not one of this team's.";

const isDoc = (d) => !!d && typeof d === "object" && !Array.isArray(d);
const squadsOf = (data) => (isDoc(data?.competitionSquads) ? data.competitionSquads : {});

export async function GET(req) {
  const v = await resolveViewer(req);
  if (v.error) return viewerError(v);
  const data = await getData(v.team.slug);
  const stored = squadsOf(data);
  const competitions = knownCompetitions(v.team, data).map((c) => ({
    ...c,
    playerIds: Array.isArray(stored[c.id]) ? sanitizeSquad(stored[c.id], data?.players) : null
  }));
  return NextResponse.json({ competitions });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const sent = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  // Switches, or the whole squad: one or the other. playerIds must be sent, as a
  // list or as null: leaving it out is not a way to say everyone.
  const switches = "changes" in sent;
  const ok = switches
    ? !("playerIds" in sent) && Array.isArray(sent.changes) && sent.changes.length > 0 && sent.changes.length <= SQUAD_CHANGES_MAX
    : "playerIds" in sent && (sent.playerIds === null || Array.isArray(sent.playerIds));
  if (typeof sent.comp !== "string" || !sent.comp || !ok) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  if (v.mode === "account" && v.hat.role !== "coach") {
    return NextResponse.json({ error: COACH_ONLY }, { status: 403 });
  }
  const team = v.team;

  // Made over the document as stored, and again over a write that lands
  // meanwhile (lib/store.js updateData), so neither undoes the other.
  const { reply } = await updateData(team.slug, (data) => {
    if (!isDoc(data)) return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };
    if (!knownCompetitions(team, data).some((c) => c.id === sent.comp)) {
      return { reply: NextResponse.json({ error: NO_SUCH_COMPETITION }, { status: 400 }) };
    }
    const squads = squadsOf(data);
    let playerIds, emptied = false;
    if (switches) {
      let stale;
      ({ playerIds, emptied, stale } = applySquadChanges(Object.hasOwn(squads, sent.comp) ? squads[sent.comp] : undefined, sent.changes, data.players));
      if (stale) return { reply: NextResponse.json({ error: SQUAD_OUT_OF_DATE }, { status: 409 }) };
    } else {
      playerIds = sanitizeSquad(sent.playerIds, data.players);
      if (playerIds === null && Array.isArray(sent.playerIds) && sent.playerIds.length > 0) {
        return { reply: NextResponse.json({ error: SQUAD_OUT_OF_DATE }, { status: 409 }) };
      }
    }

    // Replace just this one competition's entry; every other squad and the rest
    // of the document are the freshly read copies. Everyone = no entry at all.
    const competitionSquads = { ...squads };
    if (playerIds === null) delete competitionSquads[sent.comp]; else competitionSquads[sent.comp] = playerIds;
    const write = { ...data, competitionSquads };
    if (!switches) return { write, reply: NextResponse.json({ ok: true, comp: sent.comp, playerIds }) };
    const onTeam = (Array.isArray(data.players) ? data.players : []).filter((p) => p && typeof p.id === "string").map((p) => p.id);
    return { write, reply: NextResponse.json({ ok: true, comp: sent.comp, playerIds, onTeam, ...(emptied ? { emptied: true } : {}) }) };
  });
  return reply;
}
