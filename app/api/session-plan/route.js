import { NextResponse } from "next/server";
import { getData, setData, getPlanIndex, setPlanIndex, getPlanDoc, deletePlanDoc } from "@/lib/store";
import { planCoach, listed, PLAN_ID } from "@/lib/sessionPlanGuard";
import { isISODate } from "@/lib/sessionPlan";

export const dynamic = "force-dynamic";

// Session plans on a training (lib/sessionPlan.js). Coaches only, on a team
// with Session plans switched on (lib/sessionPlanGuard.js).
//
// GET                 { plans: [...] }  the site's library, one row a plan
// GET ?id=            { plan }          one plan in full
// POST { action: "attach", sessionId, occ, plan, session }
//      { action: "detach", sessionId, occ }
//                     puts a plan's session on ONE training of this team, or
//                     takes it off: session.plans[occ], and nothing else in
//                     the team's document
// DELETE ?id=         the plan, its pages and its row in the library. A
//                     training still pointing at it shows "No plan yet".
export async function GET(req) {
  const g = await planCoach(req);
  if (g.refused) return g.refused;
  const id = new URL(req.url).searchParams.get("id");
  const index = listed(await getPlanIndex());
  if (id == null) return NextResponse.json({ plans: index });
  const plan = PLAN_ID.test(id) && index.some((p) => p.id === id) ? await getPlanDoc(id) : null;
  if (!plan) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  return NextResponse.json({ plan: { ...plan, id } });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const { action, sessionId, occ } = body || {};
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

  // Read again just before the write, so a reply that landed meanwhile stays.
  const data = await getData(g.v.team.slug);
  const s = (data?.sessions || []).find((x) => x && x.id === sessionId);
  if (!s) return NextResponse.json({ error: "No such training." }, { status: 404 });
  // The date has to be one of the training's own: its day for a one-off, its
  // weekday for a weekly one.
  const [y, m, d] = occ.split("-").map(Number);
  const onDay = s.recur === "weekly" ? new Date(y, m - 1, d).getDay() === (s.weekday ?? 2) : s.dateISO === occ;
  if (!onDay) return NextResponse.json({ error: "No such training." }, { status: 404 });

  const plans = { ...(s.plans && typeof s.plans === "object" ? s.plans : {}) };
  if (entry) plans[occ] = { ...(plans[occ] || {}), ...entry };
  else delete plans[occ];
  await setData(g.v.team.slug, { ...data, sessions: data.sessions.map((x) => (x && x.id === sessionId ? { ...x, plans } : x)) });
  return NextResponse.json({ ok: true, plans });
}

export async function DELETE(req) {
  const g = await planCoach(req, { write: true });
  if (g.refused) return g.refused;
  const id = new URL(req.url).searchParams.get("id");
  const index = await getPlanIndex();
  const row = typeof id === "string" && PLAN_ID.test(id) ? index.find((p) => p.id === id) : null;
  if (!row) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  await setPlanIndex(index.filter((p) => p.id !== id));
  await deletePlanDoc(id, row.pages);
  return NextResponse.json({ ok: true });
}
