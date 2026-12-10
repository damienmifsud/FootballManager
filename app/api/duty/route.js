import { NextResponse } from "next/server";
import { updateData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { teamFeatures } from "@/lib/teamSetup";
import { autoAssign, withDuty, dutyMode, dutySlots, isDutySlot, slotDuty, keeperPer } from "@/lib/dutyRotation";

export const dynamic = "force-dynamic";

// Narrow duty endpoint (S7, D6): writes ONE fixture's fruit / gk / jersey
// duty and nothing else, so a parent's claim can never clobber a score or an
// RSVP, and the whole-document save (lib/protect.js) can never clobber a claim.
//
// Who may write what — the worn hat decides (lib/viewer.js), mirrored in the
// Duties screen:
//   coach hat            any duty, any player, or clear ("")
//   parent hat           fruit and jersey only (the goalkeeper too when the
//                        coach asks for volunteers for it, team.dutyModes), only
//                        for a player on that hat (their child, or themselves
//                        when they signed in as a player), and only when the
//                        slot is empty (a claim) or already holds one of
//                        theirs (a release, or switching between their own)
//   viewer / club admin  nothing
//
// D4: the in-goal duty and the planner's block-1 keeper are one field. Setting
// gk here also sets plan.assignments[0].GK when the plan already has that
// slot; clearing gk leaves the plan alone (the planner's own write-back
// through /api/plan covers the other direction).
//
// A keeper each half or third (team.dutyModes.keeper): the in-goal duty then
// has a slot per period, "gk" for the first and "gk2" / "gk3" / "gk4" for the
// later ones, each written like a duty of its own, and each moving the plan's
// keeper for its period. A slot the game has no period for is refused.
//
// Body: { fixtureId, duty: "fruit" | "gk" | "jersey" | "gk2".."gk4", playerId }  — "" clears
// Response: { ok: true, fixture: { id, fruit, gk, jersey, gk2?, gk3?, gk4? } }
//
// Auto-assign (coach hat only): { duty, auto: true, fixtureIds: [...] } fills
// the empty slots of those games by squad-order rotation (lib/dutyRotation.js),
// keeping every slot that already holds someone. Games already played or
// scored are left alone.
// Response: { ok: true, assigned: [{ fixtureId, playerId, slot? }] }  (slot: a
// later period's in-goal slot)

const DUTY_FEATURE = { fruit: "fruitDuty", gk: "gkDuty", jersey: "jerseyDuty" };

export const GK_COACH_ONLY = "Only coaches can assign the goalkeeper.";
export const OWN_CHILD_ONLY = "You can only claim a duty for your own family.";
export const ALREADY_TAKEN = "That duty is already taken.";

const refuse = (message) => NextResponse.json({ error: message }, { status: 403 });
export const COACH_ONLY_AUTO = "Only coaches can auto-assign duties.";

// Drops the "handed on after an Out reply" flag for one duty.
function settle(f, duty) {
  if (!f.dutyMoved?.[duty]) return f;
  const { [duty]: _done, ...rest } = f.dutyMoved;
  const out = { ...f, dutyMoved: rest };
  if (!Object.keys(rest).length) delete out.dutyMoved;
  return out;
}

async function auto(req, body) {
  const { duty, fixtureIds } = body;
  if (!Array.isArray(fixtureIds) || fixtureIds.length > 500 || !fixtureIds.every((id) => typeof id === "string" && id)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  if (v.hat?.role !== "coach") return refuse(COACH_ONLY_AUTO);
  const { reply } = await updateData(v.team.slug, (data) => {
    if (!data) return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };
    if (!teamFeatures(data.team)[DUTY_FEATURE[duty]]) {
      return { reply: NextResponse.json({ error: "duty turned off" }, { status: 400 }) };
    }
    const open = new Set((data.fixtures || [])
      .filter((f) => fixtureIds.includes(f.id) && f.status !== "played" && !(f.us != null && f.them != null))
      .map((f) => f.id));
    const assigned = autoAssign(data, duty, [...open]);
    if (!assigned.length) return { reply: NextResponse.json({ ok: true, assigned }) };
    const perPeriod = keeperPer(data.team) === "period";
    const next = { ...data, fixtures: data.fixtures.map((f) => assigned.filter((a) => a.fixtureId === f.id)
      .reduce((g, a) => settle(withDuty(g, a.slot || duty, a.playerId, perPeriod), a.slot || duty), f)) };
    return { write: next, reply: NextResponse.json({ ok: true, assigned }) };
  });
  return reply;
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const { fixtureId, duty, playerId } = body || {};
  if (body?.auto === true) {
    if (!Object.prototype.hasOwnProperty.call(DUTY_FEATURE, duty)) return NextResponse.json({ error: "bad duty" }, { status: 400 });
    return auto(req, body);
  }
  if (!fixtureId || typeof fixtureId !== "string" || typeof playerId !== "string") {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (typeof duty !== "string" || !isDutySlot(duty)) {
    return NextResponse.json({ error: "bad duty" }, { status: 400 });
  }

  // Who is acting, on which team, wearing which hat. A write: a super admin
  // "viewing as" someone is refused before anything else.
  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  const team = v.team;

  // Made over the document as stored, and again over a write that lands
  // meanwhile (lib/store.js updateData), so neither undoes the other.
  const { reply } = await updateData(team.slug, (data) => {
    if (!data) return { reply: NextResponse.json({ error: "no data" }, { status: 404 }) };
    const fixture = (data.fixtures || []).find((f) => f.id === fixtureId);
    if (!fixture) return { reply: NextResponse.json({ error: "no such fixture" }, { status: 404 }) };
    if (!teamFeatures(data.team)[DUTY_FEATURE[slotDuty(duty)]]) {
      return { reply: NextResponse.json({ error: "duty turned off" }, { status: 400 }) };
    }
    // A later period's keeper only where the game has that period's slot.
    if (!dutySlots(data, fixture, slotDuty(duty)).includes(duty)) {
      return { reply: NextResponse.json({ error: "bad duty" }, { status: 400 }) };
    }
    if (playerId && !(data.players || []).some((p) => p.id === playerId)) {
      return { reply: NextResponse.json({ error: "no such player" }, { status: 400 }) };
    }

    // Permission: the worn hat decides.
    const hat = v.hat || {};
    if (hat.role === "parent") {
      // In goal is the coach's to pick, unless they've asked for volunteers.
      if (slotDuty(duty) === "gk" && dutyMode(data.team, "gk") !== "volunteer") return { reply: refuse(GK_COACH_ONLY) };
      const own = hat.playerIds || [];
      const current = fixture[duty] || "";
      if (playerId && !own.includes(playerId)) return { reply: refuse(OWN_CHILD_ONLY) };
      if (current && !own.includes(current)) return { reply: refuse(playerId ? ALREADY_TAKEN : OWN_CHILD_ONLY) };
    } else if (hat.role !== "coach") {
      return { reply: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
    }

    // Merge just this one fixture's duty (and, for a newly set keeper, the
    // plan's block-1 GK slot when the plan already has one); every other field
    // on the fixture and every other record in the document is preserved.
    let saved;
    const next = {
      ...data,
      fixtures: data.fixtures.map((f) => {
        if (f.id !== fixtureId) return f;
        // Any new choice settles a duty that was handed on after an Out reply.
        const merged = settle(withDuty(f, duty, playerId, keeperPer(data.team) === "period"), duty);
        saved = merged;
        return merged;
      })
    };
    return {
      write: next,
      reply: NextResponse.json({
        ok: true,
        fixture: {
          id: saved.id, fruit: saved.fruit || "", gk: saved.gk || "", jersey: saved.jersey || "",
          ...Object.fromEntries(dutySlots(data, saved, "gk").filter((k) => k !== "gk").map((k) => [k, saved[k] || ""]))
        }
      })
    };
  });
  return reply;
}
