// A club plan copied from its PDF by the model, for the two ways a PDF comes
// in: an upload (app/api/session-plan/convert) and an email
// (lib/planInbox.js). Both count against the same daily limit. Server only.
//
// What is sent is the club's plan and nothing else: no team, no player,
// nothing about a child. The reply is held to the format with structured
// outputs (a JSON schema), not a forced tool: the default model refuses a
// forced tool choice.
import { claudeMessages, replyText } from "@/lib/claude";
import { countHit } from "@/lib/store";
import { brisbaneTodayISO } from "@/lib/visibility";
import { COPY_SCHEMA, buildCopyPrompt, planFromCopy } from "@/lib/sessionPlanCheck";

const MODEL = () => process.env.ANTHROPIC_PLAN_MODEL || process.env.ANTHROPIC_SUGGEST_MODEL || "claude-opus-5-5";
export const PDF_MAX_BYTES = 3.5 * 1024 * 1024; // under the host's 4.5 MB for a request
export const COPIES_PER_DAY = 10;
const PAGE_TEXT_MAX = 20000;

// { plan, weekLabel }, or { error, status } in words worth showing:
// 503 no key, 429 the day's limit, 502 the model's reply or reach.
export async function copyPlan({ bytes, file = "", pagesText }) {
  if (!process.env.ANTHROPIC_API_KEY) return { error: "The assistant isn't configured yet (no API key set).", status: 503 };
  const today = await countHit(`plan:convert:${brisbaneTodayISO()}`, 2 * 24 * 3600).catch(() => 0);
  if (today > COPIES_PER_DAY) return { error: `The site has read ${COPIES_PER_DAY} plans today, which is its limit. Try again tomorrow, or add the plan with its data file.`, status: 429 };
  const words = pagesText.map((t) => String(t).slice(0, PAGE_TEXT_MAX));
  const body = {
    model: MODEL(),
    max_tokens: 16000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: COPY_SCHEMA } },
    messages: [{ role: "user", content: [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
      { type: "text", text: buildCopyPrompt(words) }
    ] }]
  };
  try {
    // One more try when the reply isn't a plan.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await claudeMessages(body);
      if (res.stop_reason === "refusal") break;
      let copy = null;
      try { copy = JSON.parse(replyText(res)); } catch {}
      const plan = planFromCopy(copy, { file, pages: words.length });
      if (plan) return { plan, weekLabel: typeof copy.weekLabel === "string" ? copy.weekLabel.slice(0, 40) : "" };
    }
    return { error: "The assistant's reply couldn't be used. Try again, or add the plan with its data file.", status: 502 };
  } catch (e) {
    const busy = e?.status === 429 || e?.status === 529;
    return { error: busy ? "The assistant is busy. Try again in a minute." : "Couldn't reach the assistant. Try again.", status: 502 };
  }
}
