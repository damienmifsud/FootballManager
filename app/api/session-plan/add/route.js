import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getPlanIndex, setPlanIndex, setPlanDoc, deletePlanDoc } from "@/lib/store";
import { planWriter } from "@/lib/sessionPlanGuard";
import { sanitizePlan, indexEntryOf } from "@/lib/sessionPlan";

export const dynamic = "force-dynamic";

const LIBRARY_MAX = 200;

// POST { plan, owner?: "club" | "coach", made?: "ai" }
// a plan's data into the site's library, through sanitizePlan; answers
// { id, pages }. A club plan (the default) is added only by whoever looks
// after the club's plans; a coach adds their own (owner "coach"): a session
// drafted from their answers, or a PDF kept for reference.
// POST { plan, owner: "coach", id }  replaces a drafted session the coach
// added earlier. Its pages follow one at a time
// (/api/session-plan/page), and the plan is listed once the last has arrived.
//
// A plan already listed under the same title and week is not added twice
// (409). One that was started and never finished is replaced.
export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const plan = sanitizePlan(body?.plan);
  if (!plan) return NextResponse.json({ error: "That isn't a session plan data file." }, { status: 400 });

  const owner = body?.owner === "coach" ? "coach" : "club";
  const g = await planWriter(req, owner);
  if (g.refused) return g.refused;

  // A coach's drafted session changed after it was kept: the same id, so the
  // trainings it is on show the new lines. Only by the coach who added it (or
  // whoever looks after the club's plans), and never a plan with pages.
  if (body?.id !== undefined) {
    if (owner !== "coach" || typeof body.id !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });
    const all = await getPlanIndex();
    const row = all.find((p) => p.id === body.id);
    if (!row || row.owner !== "coach") return NextResponse.json({ error: "No such plan." }, { status: 404 });
    if (row.reference || row.pages > 0 || plan.reference) return NextResponse.json({ error: "Only a drafted session can be edited." }, { status: 400 });
    if (!g.manage && (!g.email || row.addedBy !== g.email)) return NextResponse.json({ error: "Only the coach who added this session can change it." }, { status: 403 });
    const next = sanitizePlan({ ...plan, source: { ...plan.source, pages: 0 } });
    await setPlanDoc(row.id, next);
    await setPlanIndex(all.map((p) => (p.id === row.id
      ? { ...indexEntryOf(row.id, next, { addedBy: row.addedBy, addedAt: row.addedAt, owner: "coach", made: row.made || "" }), ...(row.hidden ? { hidden: true } : {}), editedAt: new Date().toISOString(), have: [] }
      : p)));
    return NextResponse.json({ id: row.id, pages: 0 });
  }

  let index = await getPlanIndex();
  const same = index.filter((p) => (p.owner === "coach" ? "coach" : "club") === owner && p.title === plan.title && (p.weekOf || "") === (plan.weekOf || "") && (owner === "club" || p.addedBy === (g.email || "")));
  if (same.some((p) => (p.have || []).length >= p.pages)) {
    return NextResponse.json({ error: `${plan.title} is already in the library.` }, { status: 409 });
  }
  for (const p of same) await deletePlanDoc(p.id, p.pages);
  index = index.filter((p) => !same.includes(p));
  if (index.length >= LIBRARY_MAX) return NextResponse.json({ error: "The library is full. Delete a plan first." }, { status: 400 });

  const id = "p" + randomBytes(6).toString("hex");
  await setPlanDoc(id, plan);
  await setPlanIndex([...index, { ...indexEntryOf(id, plan, { addedBy: g.email || "", addedAt: new Date().toISOString(), owner, made: owner === "coach" && body?.made === "ai" ? "ai" : "" }), have: [] }]);
  return NextResponse.json({ id, pages: plan.source.pages });
}
