import { NextResponse } from "next/server";
import { getPlanInbox, getInboxPdf } from "@/lib/store";
import { planManager } from "@/lib/sessionPlanGuard";

export const dynamic = "force-dynamic";

// GET ?id=  the PDF of a plan that arrived by email, for whoever looks after
// the club's plans: their browser makes the page pictures from it when the
// plan is added. Kept while the item is open, 30 days at most.
export async function GET(req) {
  const g = await planManager(req);
  if (g.refused) return g.refused;
  const id = new URL(req.url).searchParams.get("id") || "";
  const row = /^i[0-9a-f]{12}$/.test(id) ? (await getPlanInbox()).find((r) => r.id === id) : null;
  const pdf = row && !row.pdfGone ? await getInboxPdf(id) : null;
  if (!pdf?.data) return NextResponse.json({ error: "The PDF is no longer kept." }, { status: 404 });
  return new Response(Buffer.from(pdf.data, "base64"), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "attachment; filename=\"plan.pdf\"" }
  });
}
