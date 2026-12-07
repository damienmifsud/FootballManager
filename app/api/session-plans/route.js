import { NextResponse } from "next/server";
import { getData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { planClubOf, planSummaries, planByKey } from "@/lib/sessionPlans";

export const dynamic = "force-dynamic";

// The club's session plans, for the team the page is open on
// (lib/sessionPlans.js).
//
// GET             { plans: [...] }  the club's plans, oldest week first, each
//                                   with its week, focus and sessions
// GET ?key=<key>  { plan }          one plan in full
//
// They are the coaches' own: a coach of the team (a super admin counts as
// one) and a club admin read them; a parent, a player and a view-only login
// are refused. In team-code mode there are no roles, so everyone with the
// code reads them, as with everything else there. Nothing is written here.
export async function GET(req) {
  const v = await resolveViewer(req);
  if (v.error) return viewerError(v);
  if (!(v.hat?.role === "coach" || v.hat?.clubAdmin)) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  let doc = null;
  try { doc = await getData(v.team.slug); } catch { return NextResponse.json({ error: "not read" }, { status: 503 }); }
  const club = planClubOf(doc?.team);

  const key = req?.url ? new URL(req.url).searchParams.get("key") : null;
  if (key) {
    const plan = planByKey(club, key);
    if (!plan) return NextResponse.json({ error: "No such plan." }, { status: 404 });
    return NextResponse.json({ plan });
  }
  return NextResponse.json({ plans: planSummaries(club) });
}
