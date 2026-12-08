// Who may use the session plan routes (app/api/session-plan/*): a coach of a
// team that has Session plans switched on. In account mode that is the coach
// hat (a super admin counts as one); a parent, a player and a view-only login
// are refused. Team-code mode has no roles and trusts anyone with the code,
// as /api/plan does. Resolves to { v, data } or { refused: Response }.
import { NextResponse } from "next/server";
import { getData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { teamFeatures } from "@/lib/teamSetup";

export const PLANS_OFF_MESSAGE = "Session plans aren't switched on for this team.";

export async function planCoach(req, { write = false } = {}) {
  const v = await resolveViewer(req, { write });
  if (v.error) return { refused: viewerError(v) };
  if (v.mode === "account" && v.hat?.role !== "coach") return { refused: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  const data = await getData(v.team.slug);
  if (!teamFeatures(data?.team).sessionPlans) return { refused: NextResponse.json({ error: PLANS_OFF_MESSAGE }, { status: 403 }) };
  return { v, data };
}

// The library's rows as they are sent: only plans whose every page has
// arrived, without the bookkeeping of which pages have.
export const listed = (index) => index.filter((p) => (p.have || []).length >= p.pages).map(({ have, ...row }) => row);
export const PLAN_ID = /^p[0-9a-f]{12}$/;
