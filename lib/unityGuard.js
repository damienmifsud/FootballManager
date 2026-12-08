// Who may use the Unity Trophy route (app/api/unity): a coach of a team that
// has Unity Trophy switched on. In account mode that is the coach hat (a super
// admin counts as one); a parent, a player and a view-only login are refused.
// Team-code mode has no roles and trusts anyone with the code, as /api/plan
// does. Resolves to { v, data } or { refused: Response }.
import { NextResponse } from "next/server";
import { getData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { teamFeatures } from "@/lib/teamSetup";

export const UNITY_OFF_MESSAGE = "The Unity Trophy isn't switched on for this team.";
const refuse = (error, status) => ({ refused: NextResponse.json({ error }, { status }) });

export async function unityCoach(req, { write = false } = {}) {
  const v = await resolveViewer(req, { write });
  if (v.error) return { refused: viewerError(v) };
  if (v.mode === "account" && v.hat?.role !== "coach") return refuse("forbidden", 403);
  const data = await getData(v.team.slug);
  if (!teamFeatures(data?.team).unityTrophy) return refuse(UNITY_OFF_MESSAGE, 403);
  return { v, data };
}
