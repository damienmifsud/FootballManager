import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getPlanIndex, setPlanIndex, setPlanDoc, deletePlanDoc } from "@/lib/store";
import { planCoach } from "@/lib/sessionPlanGuard";
import { sanitizePlan, indexEntryOf } from "@/lib/sessionPlan";

export const dynamic = "force-dynamic";

const LIBRARY_MAX = 200;

// POST { plan }  a plan's data into the site's library, through sanitizePlan;
// answers { id, pages }. Its pages follow one at a time
// (/api/session-plan/page), and the plan is listed once the last has arrived.
//
// A plan already listed under the same title and week is not added twice
// (409). One that was started and never finished is replaced.
export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const plan = sanitizePlan(body?.plan);
  if (!plan) return NextResponse.json({ error: "That isn't a session plan data file." }, { status: 400 });

  const g = await planCoach(req, { write: true });
  if (g.refused) return g.refused;

  let index = await getPlanIndex();
  const same = index.filter((p) => p.title === plan.title && (p.weekOf || "") === (plan.weekOf || ""));
  if (same.some((p) => (p.have || []).length >= p.pages)) {
    return NextResponse.json({ error: `${plan.title} is already in the library.` }, { status: 409 });
  }
  for (const p of same) await deletePlanDoc(p.id, p.pages);
  index = index.filter((p) => !same.includes(p));
  if (index.length >= LIBRARY_MAX) return NextResponse.json({ error: "The library is full. Delete a plan first." }, { status: 400 });

  const id = "p" + randomBytes(6).toString("hex");
  await setPlanDoc(id, plan);
  await setPlanIndex([...index, { ...indexEntryOf(id, plan, { addedBy: g.v.email || "", addedAt: new Date().toISOString() }), have: [] }]);
  return NextResponse.json({ id, pages: plan.source.pages });
}
