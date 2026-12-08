import { NextResponse } from "next/server";
import { updateData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { twinOf } from "@/lib/dashboardData";
import { handOnForOut } from "@/lib/dutyRotation";
import { brisbaneClock } from "@/lib/mcp/when";
import { notifyHandedOn } from "@/lib/dutyNotify";

export const dynamic = "force-dynamic";

// Narrow RSVP endpoint. In account mode the WORN hat (lib/viewer.js) decides:
// a coach hat can set anyone (stamped "Coach"), a parent hat only the players
// listed on that hat (their children, and themselves when they signed in as a
// player; stamped with the player's name), a viewer hat nothing.
// A coach who is also a parent and has chosen to act as the parent gets
// exactly the parent's powers — the hat, not the email, is the permission.
// In legacy team-code mode everyone with the code is trusted (the original
// access model: one shared code, no roles), and the per-device whoami cookie
// attributes the response.
// Writes just one player's availability entry for one game or session — no
// whole-object overwrite, so concurrent parents can't clobber each other and
// nobody can smuggle in config/score changes.
//
// Body: { kind: "game" | "session", id, occ?, playerId, status, reason?, teamSlug? }
//  - kind "game":    id = fixture id
//  - kind "session": id = session id, occ = occurrence ISO date (yyyy-mm-dd)
//  - status: "in" | "out" | null  (null clears the response)
//  - teamSlug: the team this reply is for, from the combined family view on
//    My teams, where one page answers for children in several teams. A reply
//    that names its team is always made as the family (the parent hat on that
//    team), whatever role the session is otherwise acting in, so naming a team
//    can never do more than that login's own family reply could.
//
// A two-team squad plays two games a round (lib/dashboardData twinOf) and
// collects availability once: a game reply is written to the fixture and to
// its twin in the same merge, and clearing clears both.
//
// An Out reply for a game still to come also hands on any duty that player
// holds there (fruit, jerseys, in goal) to a stand-in from the end of the rotation (nobody else's turn moves), and
// flags the game so the Duties screen says so (lib/dutyRotation.js). The reply
// then carries `handedOn: [{ fixtureId, duty, from, to }]` ("" for nobody).

// Legacy mode: the per-device whoami_<slug> cookie says who is responding.
function whoamiFromCookies(req, slug) {
  const raw = req.cookies.get(`whoami_${slug}`)?.value;
  if (!raw) return null;
  try { return JSON.parse(decodeURIComponent(raw)); } catch { return null; }
}

const data0Name = (d) => d?.team?.name || "Your team";

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const { kind, id, occ, playerId, status, reason, teamSlug } = body || {};

  if (!["game", "session"].includes(kind) || !id || !playerId) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (status !== "in" && status !== "out" && status !== null) {
    return NextResponse.json({ error: "bad status" }, { status: 400 });
  }
  if (kind === "session" && !occ) {
    return NextResponse.json({ error: "missing occurrence" }, { status: 400 });
  }
  if (teamSlug !== undefined && (typeof teamSlug !== "string" || !teamSlug)) {
    return NextResponse.json({ error: "bad team" }, { status: 400 });
  }

  // Who is acting, on which team, wearing which hat. A write: a super admin
  // "viewing as" someone is refused before anything else. A reply that names
  // its team acts as the family there and nothing more.
  const v = await resolveViewer(req, { write: true, ...(teamSlug !== undefined ? { team: teamSlug, as: "parent" } : {}) });
  if (v.error) return viewerError(v);
  const team = v.team;

  // Made over the document as stored, and again over a write that lands
  // meanwhile (lib/store.js updateData), so neither undoes the other.
  const out = await updateData(team.slug, (data) => {
    if (!data) return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };

    const player = (data.players || []).find((p) => p.id === playerId);
    if (!player) return { reply: NextResponse.json({ error: "no such player" }, { status: 404 }) };

    // Permission + attribution: the worn hat decides.
    let label;
    if (v.mode === "account") {
      const hat = v.hat || {};
      if (hat.role === "coach") {
        label = "Coach";
      } else if (hat.role === "parent" && (hat.playerIds || []).includes(playerId)) {
        label = player.name || "Parent";
      } else {
        return { reply: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
      }
    } else {
      // Anyone with the code may write; attribute from the device identity:
      // this child's parent, or otherwise the coach.
      const who = whoamiFromCookies(req, team.slug);
      label = who?.kind === "parent" && who.pid === playerId ? (player.name || "Parent") : "Coach";
    }

    // Build the single entry. Stamp who/when for coach tools + display.
    const entry = status == null
      ? null
      : { status, ...(status === "out" ? { reason: reason || "Away" } : {}), by: label, at: Date.now() };

    // Merge just this one player's entry into the right availability map.
    let next;
    let handedOn = [];
    if (kind === "game") {
      const twinId = twinOf(data, (data.fixtures || []).find((f) => f.id === id))?.id;
      next = {
        ...data,
        fixtures: (data.fixtures || []).map((f) => {
          if (f.id !== id && f.id !== twinId) return f;
          const avail = { ...(f.availability || {}) };
          if (entry == null) delete avail[playerId]; else avail[playerId] = entry;
          return { ...f, availability: avail };
        })
      };
      if (status === "out") {
        const moved = handOnForOut(next, [id, twinId].filter(Boolean), playerId, { todayISO: brisbaneClock().todayISO });
        next = moved.data;
        handedOn = moved.moves;
      }
    } else {
      next = {
        ...data,
        sessions: (data.sessions || []).map((s) => {
          if (s.id !== id) return s;
          const dayMap = { ...(s.availability || {}) };
          const day = { ...(dayMap[occ] || {}) };
          if (entry == null) delete day[playerId]; else day[playerId] = entry;
          dayMap[occ] = day;
          return { ...s, availability: dayMap };
        })
      };
    }

    return { write: next, handedOn, written: next, reply: NextResponse.json({ ok: true, entry, ...(handedOn.length ? { handedOn } : {}) }) };
  });
  // The coach and both families hear about a duty that moved. The reply is
  // saved whatever the email does.
  if (out.handedOn?.length) {
    try {
      const status = await notifyHandedOn({ teamName: team.name || data0Name(out.written), teamConfig: team, data: out.written, moves: out.handedOn, link: new URL(req.url).origin });
      console.log(`[rsvp] ${team.slug}: duty handed on, ${status}`);
    } catch (e) {
      console.error("[rsvp] duty email failed:", e?.message || e);
    }
  }
  return out.reply;
}
