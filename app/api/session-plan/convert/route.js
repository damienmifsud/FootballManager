import { NextResponse } from "next/server";
import { planManager } from "@/lib/sessionPlanGuard";
import { claudeMessages, replyText } from "@/lib/claude";
import { countHit } from "@/lib/store";
import { brisbaneTodayISO } from "@/lib/visibility";
import { PLAN_MAX } from "@/lib/sessionPlan";
import { COPY_SCHEMA, buildCopyPrompt, planFromCopy } from "@/lib/sessionPlanCheck";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST multipart form data: `pdf` (the plan as the club sent it) and `pages`
// (a JSON list of each page's words, as the browser read them).
// A club plan copied from its PDF into the library's format: { plan,
// weekLabel }. Nothing is saved: whoever looks after the club's plans checks
// it in a form (components/SessionPlanRead.jsx), where every line that is not
// on its page as written is marked, and then adds it
// (/api/session-plan/add).
//
// For whoever may add a club plan: a super admin or a club admin. What is
// sent to the model is the club's plan and nothing else: no team, no player,
// nothing about a child. At most 10 a day for the whole site.
//
// The reply is held to the format with structured outputs (a JSON schema),
// not a forced tool: the default model refuses a forced tool choice.
const MODEL = () => process.env.ANTHROPIC_PLAN_MODEL || process.env.ANTHROPIC_SUGGEST_MODEL || "claude-opus-5-5";
const PDF_MAX_BYTES = 3.5 * 1024 * 1024; // under the host's 4.5 MB for a request
const PER_DAY = 10;
const PAGE_TEXT_MAX = 20000;

const json = (body, status = 200) => NextResponse.json(body, { status });

export async function POST(req) {
  const g = await planManager(req, { write: true });
  if (g.refused) return g.refused;
  let form;
  try { form = await req.formData(); } catch { return json({ error: "bad request" }, 400); }
  const pdf = form.get("pdf");
  if (!pdf || typeof pdf === "string" || typeof pdf.arrayBuffer !== "function") return json({ error: "Choose the plan's PDF first." }, 400);
  if (pdf.size > PDF_MAX_BYTES) return json({ error: "That PDF is over 3.5 MB, which is more than can be read here. Save it at a smaller size, or add it with its data file." }, 413);
  const bytes = Buffer.from(await pdf.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return json({ error: "That isn't a PDF." }, 400);
  let pagesText = null;
  try { pagesText = JSON.parse(String(form.get("pages") || "")); } catch {}
  if (!Array.isArray(pagesText) || !pagesText.length || pagesText.length > PLAN_MAX.pages || !pagesText.every((t) => typeof t === "string")) {
    return json({ error: `A plan can have up to ${PLAN_MAX.pages} pages, and its words must be readable (not a scan).` }, 400);
  }
  pagesText = pagesText.map((t) => t.slice(0, PAGE_TEXT_MAX));
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: "The assistant isn't configured yet (no API key set)." }, 503);
  const today = await countHit(`plan:convert:${brisbaneTodayISO()}`, 2 * 24 * 3600).catch(() => 0);
  if (today > PER_DAY) return json({ error: `The site has read ${PER_DAY} plans today, which is its limit. Try again tomorrow, or add the plan with its data file.` }, 429);

  const body = {
    model: MODEL(),
    max_tokens: 16000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: COPY_SCHEMA } },
    messages: [{ role: "user", content: [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } },
      { type: "text", text: buildCopyPrompt(pagesText) }
    ] }]
  };
  const file = typeof pdf.name === "string" ? pdf.name : "";
  try {
    // One more try when the reply isn't a plan.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await claudeMessages(body);
      if (res.stop_reason === "refusal") break;
      let copy = null;
      try { copy = JSON.parse(replyText(res)); } catch {}
      const plan = planFromCopy(copy, { file, pages: pagesText.length });
      if (plan) return json({ plan, weekLabel: typeof copy.weekLabel === "string" ? copy.weekLabel.slice(0, 40) : "" });
    }
    return json({ error: "The assistant's reply couldn't be used. Try again, or add the plan with its data file." }, 502);
  } catch (e) {
    const busy = e?.status === 429 || e?.status === 529;
    return json({ error: busy ? "The assistant is busy. Try again in a minute." : "Couldn't reach the assistant. Try again." }, 502);
  }
}
