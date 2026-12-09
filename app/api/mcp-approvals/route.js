import { NextResponse } from "next/server";
import { mcpEnabled, publicOrigin } from "@/lib/mcp/oauth";
import { pageVisitor, fromOurPage } from "@/lib/mcp/people";
import { decideApproval, listApprovals } from "@/lib/mcp/approvals";
import { runApproved } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

// How many changes are waiting for this person: the dashboard's notice and
// its menu row. 404 while AI connections are off on this site, so the
// dashboard then shows neither.
export async function GET(req) {
  if (!mcpEnabled()) return new NextResponse("Not found", { status: 404 });
  const v = await pageVisitor(req.headers.get("cookie"));
  if (v.error) return json({ error: v.error }, v.status);
  return json({ waiting: (await listApprovals(v.identity)).length });
}

// The person's answer to a change their assistant asked for (lib/mcp/approvals.js):
// { id, approve }. Only from this site's own /connect page, signed in as the
// person the assistant acts for (never while viewing as someone else).
// Approved, the change runs through the tool that asked, as that person.
export async function POST(req) {
  if (!mcpEnabled()) return new NextResponse("Not found", { status: 404 });
  const v = await pageVisitor(req.headers.get("cookie"));
  if (v.error) return json({ error: v.error }, v.status);
  if (!fromOurPage(req)) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  if (typeof body?.approve !== "boolean") return json({ error: "bad request" }, 400);
  const origin = publicOrigin(req);
  const out = await decideApproval(v.identity, body?.id, body.approve, (rec, grant) => runApproved(rec, grant, { origin }));
  return out.error ? json({ error: out.error }, out.status) : json({ ok: true, text: out.text });
}
