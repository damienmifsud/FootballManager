// Who may use the session plan routes (app/api/session-plan/*).
//
// planCoach: a coach of a team that has Session plans switched on. In account
// mode that is the coach hat (a super admin counts as one); a parent, a player
// and a view-only login are refused. Team-code mode has no roles and trusts
// anyone with the code, as /api/plan does. Resolves to { v, data, manage } or
// { refused: Response }; `manage` is whether this login looks after the club's
// plans too.
//
// planManager: someone who looks after the club's plans: a super admin or a
// club admin, by their own email, on no team in particular (the Session plans
// part of /admin). Team-code mode has no such person, so there it is planCoach.
//
// The club's plans are added, hidden and deleted only by a manager. A coach
// adds their own, and deletes only what they added.
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { isAdminEmail, isClubAdminEmail, viewingAs } from "@/lib/directory";
import { teamFeatures } from "@/lib/teamSetup";

const AUTH_ON = !!process.env.AUTH_SECRET;
export const PLANS_OFF_MESSAGE = "Session plans aren't switched on for this team.";
export const CLUB_ONLY_MESSAGE = "Only a club admin can change the club's plans.";
const refuse = (error, status) => ({ refused: NextResponse.json({ error }, { status }) });

const managesClub = async (email) => !!email && (isAdminEmail(email) || await isClubAdminEmail(email));

export async function planCoach(req, { write = false } = {}) {
  const v = await resolveViewer(req, { write });
  if (v.error) return { refused: viewerError(v) };
  if (v.mode === "account" && v.hat?.role !== "coach") return refuse("forbidden", 403);
  const data = await getData(v.team.slug);
  if (!teamFeatures(data?.team).sessionPlans) return refuse(PLANS_OFF_MESSAGE, 403);
  return { v, data, email: v.email || "", manage: v.mode === "code" ? true : await managesClub(v.email) };
}

export async function planManager(req, { write = false } = {}) {
  if (!AUTH_ON) {
    const g = await planCoach(req, { write });
    return g.refused ? g : { email: "", manage: true };
  }
  const email = (await auth())?.user?.email;
  if (!email) return refuse("unauthorized", 401);
  if (!(await managesClub(email))) return refuse(CLUB_ONLY_MESSAGE, 403);
  if (write && viewingAs(req, email)) return refuse("You're viewing as someone else, so nothing can be changed.", 403);
  return { email, manage: true };
}

// Whoever may write a plan of this owner: a manager for the club's, a coach
// for a coach's own.
export const planWriter = (req, owner) => (owner === "coach" ? planCoach(req, { write: true }) : planManager(req, { write: true }));

// The library's rows as they are sent: only plans whose every page has
// arrived, without the bookkeeping of which pages have. Plans the club has
// hidden are left out unless `hidden` is asked for.
export const listed = (index, { hidden = false } = {}) =>
  index.filter((p) => (p.have || []).length >= p.pages && (hidden || !p.hidden)).map(({ have, ...row }) => row);
export const PLAN_ID = /^p[0-9a-f]{12}$/;
