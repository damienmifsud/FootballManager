import { NextResponse } from "next/server";
import { planCoach } from "@/lib/sessionPlanGuard";
import { claudeMessages, replyText } from "@/lib/claude";
import { sanitizeAnswers, buildDraftPrompt, planFromDraft, DRAFT_SCHEMA } from "@/lib/sessionPlan";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST { answers: { focus, players, mins, space, kit, level, notes } }
// A coach's own session drafted from their answers: { plan }, in the
// library's format with no pages. Nothing is saved: the coach reads it,
// changes it and adds it (/api/session-plan/add, owner "coach").
//
// What is sent to the model is the answers and the team's age group: numbers
// and words about the session, never a player's name or anything about a
// child. The club's own plans are not sent, and are never rewritten.
const MODEL = () => process.env.ANTHROPIC_PLAN_MODEL || "claude-opus-5-5";

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const g = await planCoach(req, { write: true });
  if (g.refused) return g.refused;
  const answers = sanitizeAnswers(body?.answers, { ageGroup: g.data?.team?.ageGroup });
  if (!answers) return NextResponse.json({ error: "Choose a focus, how many players and how long." }, { status: 400 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "The assistant isn't configured yet (no API key set)." }, { status: 503 });

  try {
    const res = await claudeMessages({
      model: MODEL(),
      max_tokens: 8000,
      output_config: { effort: "medium", format: { type: "json_schema", schema: DRAFT_SCHEMA } },
      messages: [{ role: "user", content: buildDraftPrompt(answers) }]
    });
    let draft = null;
    try { draft = JSON.parse(replyText(res)); } catch {}
    const plan = res.stop_reason === "refusal" ? null : planFromDraft(draft, answers);
    if (!plan) return NextResponse.json({ error: "Couldn't draft a session from that. Change an answer and try again." }, { status: 502 });
    return NextResponse.json({ plan });
  } catch (e) {
    const busy = e?.status === 429 || e?.status === 529;
    return NextResponse.json({ error: busy ? "The assistant is busy. Try again in a minute." : "Couldn't reach the assistant. Try again." }, { status: 502 });
  }
}
