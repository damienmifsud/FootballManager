import { NextResponse } from "next/server";
import { planManager } from "@/lib/sessionPlanGuard";
import { PLAN_MAX } from "@/lib/sessionPlan";
import { copyPlan, PDF_MAX_BYTES } from "@/lib/planCopy";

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
// For whoever may add a club plan: a super admin or a club admin. The call
// itself is lib/planCopy.js (a plan that arrives by email is copied the same
// way): at most 10 a day for the whole site.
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
  const got = await copyPlan({ bytes, file: typeof pdf.name === "string" ? pdf.name : "", pagesText });
  return got.error ? json({ error: got.error }, got.status) : json(got);
}
