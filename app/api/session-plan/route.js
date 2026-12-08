import { NextResponse } from "next/server";
import { updateData, getPlanIndex, setPlanIndex, getPlanDoc, deletePlanDoc } from "@/lib/store";
import { planCoach, planManager, listed, PLAN_ID, CLUB_ONLY_MESSAGE } from "@/lib/sessionPlanGuard";
import { isISODate, isClubPlan, weekStartISO, focusList } from "@/lib/sessionPlan";

export const dynamic = "force-dynamic";

// Session plans on a training (lib/sessionPlan.js). Coaches only, on a team
// with Session plans switched on (lib/sessionPlanGuard.js).
//
// GET                 { plans: [...], manage }  the site's library, one row a
//                     plan (the club's hidden ones left out); `manage` says
//                     this login may change the club's plans
// GET ?manage=1       the same with the hidden ones, for whoever looks after
//                     the club's plans (/admin); no team needed
// GET ?id=            { plan }          one plan in full
// POST { action: "attach", sessionId, occ, plan, session }
//      { action: "detach", sessionId, occ }
//                     puts a plan's session on ONE training of this team, or
//                     takes it off: session.plans[occ], and nothing else in
//                     the team's document
// POST { action: "focus", occ, focus }
//                     the focus the coach chose for the week `occ` is in, one
//                     of the club's (or "" for the club's own): planFocus[monday]
// POST { action: "hide" | "show", id }
//                     a club plan made unavailable to coaches, or available
//                     again, by whoever looks after the club's plans
// DELETE ?id=         the plan, its pages and its row in the library: a club
//                     plan by whoever looks after them, a coach's own by the
//                     coach who added it (or a manager). A training still
//                     pointing at it shows "No plan yet".
export async function GET(req) {
  const q = new URL(req.url).searchParams;
  if (q.get("manage") === "1") {
    const m = await planManager(req);
    if (m.refused) return m.refused;
    return NextResponse.json({ plans: listed(await getPlanIndex(), { hidden: true }), manage: true });
  }
  const g = await planCoach(req);
  if (g.refused) return g.refused;
  const id = q.get("id");
  const index = listed(await getPlanIndex());
  // `mine` marks what this coach added, which they may delete.
  if (id == null) return NextResponse.json({ plans: index.map((p) => (g.email && !isClubPlan(p) && p.addedBy === g.email ? { ...p, mine: true } : p)), manage: g.manage });
  const plan = PLAN_ID.test(id) && index.some((p) => p.id === id) ? await getPlanDoc(id) : null;
  if (!plan) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const row = index.find((p) => p.id === id);
  // A drafted session can be changed by the coach who added it.
  const canEdit = !isClubPlan(row) && !row.reference && row.pages === 0 && (g.manage || (!!g.email && row.addedBy === g.email));
  return NextResponse.json({ plan: { ...plan, id, owner: isClubPlan(row) ? "club" : "coach", ...(row.made ? { made: row.made } : {}), ...(canEdit ? { canEdit: true } : {}) } });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const { action, sessionId, occ } = body || {};
  if (action === "hide" || action === "show") {
    if (typeof body.id !== "string" || !PLAN_ID.test(body.id)) return NextResponse.json({ error: "bad request" }, { status: 400 });
    const m = await planManager(req, { write: true });
    if (m.refused) return m.refused;
    const index = await getPlanIndex();
    const row = index.find((p) => p.id === body.id);
    if (!row) return NextResponse.json({ error: "No such plan." }, { status: 404 });
    await setPlanIndex(index.map((p) => { if (p.id !== body.id) return p; const { hidden, ...rest } = p; return action === "hide" ? { ...rest, hidden: true } : rest; }));
    return NextResponse.json({ ok: true });
  }
  if (action === "focus") {
    if (!isISODate(occ) || typeof body.focus !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });
    const g = await planCoach(req, { write: true });
    if (g.refused) return g.refused;
    if (body.focus && !focusList(listed(await getPlanIndex())).includes(body.focus)) return NextResponse.json({ error: "That isn't one of the club's focuses." }, { status: 404 });
    // Made over the document as stored (lib/store.js updateData).
    const week = weekStartISO(occ);
    const { planFocus } = await updateData(g.v.team.slug, (data) => {
      const all = { ...(data?.planFocus && typeof data.planFocus === "object" ? data.planFocus : {}) };
      if (body.focus) all[week] = body.focus; else delete all[week];
      // The last 60 weeks chosen are plenty.
      const planFocus = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)).slice(-60));
      return { write: { ...data, planFocus }, planFocus };
    });
    return NextResponse.json({ ok: true, planFocus });
  }
  if ((action !== "attach" && action !== "detach") || typeof sessionId !== "string" || !sessionId || !isISODate(occ)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const g = await planCoach(req, { write: true });
  if (g.refused) return g.refused;

  let entry = null;
  if (action === "attach") {
    if (typeof body.plan !== "string" || !Number.isInteger(body.session)) return NextResponse.json({ error: "bad request" }, { status: 400 });
    const row = listed(await getPlanIndex()).find((p) => p.id === body.plan);
    if (!row) return NextResponse.json({ error: "No such plan." }, { status: 404 });
    if (!row.sessions.some((s) => s.n === body.session)) return NextResponse.json({ error: "No such session in that plan." }, { status: 404 });
    entry = { plan: row.id, session: body.session };
  }

  // Made over the document as stored when written (lib/store.js
  // updateData), so a reply that landed meanwhile stays.
  const { reply } = await updateData(g.v.team.slug, (data) => {
    const s = (data?.sessions || []).find((x) => x && x.id === sessionId);
    if (!s) return { reply: NextResponse.json({ error: "No such training." }, { status: 404 }) };
    // The date has to be one of the training's own: its day for a one-off, its
    // weekday for a weekly one.
    const [y, m, d] = occ.split("-").map(Number);
    const onDay = s.recur === "weekly" ? new Date(y, m - 1, d).getDay() === (s.weekday ?? 2) : s.dateISO === occ;
    if (!onDay) return { reply: NextResponse.json({ error: "No such training." }, { status: 404 }) };

    const plans = { ...(s.plans && typeof s.plans === "object" ? s.plans : {}) };
    if (entry) plans[occ] = { ...(plans[occ] || {}), ...entry };
    else delete plans[occ];
    return {
      write: { ...data, sessions: data.sessions.map((x) => (x && x.id === sessionId ? { ...x, plans } : x)) },
      reply: NextResponse.json({ ok: true, plans })
    };
  });
  return reply;
}

export async function DELETE(req) {
  // A manager needs no team (/admin); anyone else must be a coach.
  let g = await planManager(req, { write: true });
  if (g.refused) {
    const c = await planCoach(req, { write: true });
    if (c.refused) return g.refused.status === 401 ? g.refused : c.refused;
    g = c;
  }
  const id = new URL(req.url).searchParams.get("id");
  const index = await getPlanIndex();
  const row = typeof id === "string" && PLAN_ID.test(id) ? index.find((p) => p.id === id) : null;
  if (!row) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  if (!g.manage) {
    if (isClubPlan(row)) return NextResponse.json({ error: CLUB_ONLY_MESSAGE }, { status: 403 });
    if (!g.email || row.addedBy !== g.email) return NextResponse.json({ error: "Only the coach who added this plan can delete it." }, { status: 403 });
  }
  await setPlanIndex(index.filter((p) => p.id !== id));
  await deletePlanDoc(id, row.pages);
  return NextResponse.json({ ok: true });
}
