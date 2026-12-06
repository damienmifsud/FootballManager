import { NextResponse } from "next/server";
import { mcpEnabled, publicOrigin, MCP_PATH } from "@/lib/mcp/oauth";
import { listGrants, createPersonalToken, revokeGrant, revokeAll, TOKEN_DAYS } from "@/lib/mcp/grants";
import { pageVisitor, grantView } from "@/lib/mcp/people";

export const dynamic = "force-dynamic";

const MAX_TOKENS = 10;
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

// Only this site's own /connect page may change anything here: a fetch from
// it says so (Sec-Fetch-Site, Origin), and the body is JSON, which a form on
// another site can't send.
function fromOurPage(req) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  if (origin && origin !== publicOrigin(req)) return false;
  return (req.headers.get("content-type") || "").toLowerCase().includes("application/json");
}

async function visitor(req) {
  if (!mcpEnabled()) return { res: new NextResponse("Not found", { status: 404 }) };
  const v = await pageVisitor(req.headers.get("cookie"));
  if (v.error) return { res: json({ error: v.error }, v.status) };
  return { v };
}

// /connect's list: this person's AI connections (apps and personal tokens).
export async function GET(req) {
  const { v, res } = await visitor(req);
  if (res) return res;
  const grants = await listGrants(v.identity);
  return json({
    mcpUrl: publicOrigin(req) + MCP_PATH,
    connections: grants.map(grantView),
    canWrite: v.canWrite,
    canAdmin: v.canAdmin,
    superAdmin: v.superAdmin,
    tokenDays: TOKEN_DAYS
  });
}

// Make a personal token: { name, write, admin, days }. Shown once.
export async function POST(req) {
  const { v, res } = await visitor(req);
  if (res) return res;
  if (!fromOurPage(req)) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  const mine = (await listGrants(v.identity)).filter((g) => g.kind === "personal");
  if (mine.length >= MAX_TOKENS) return json({ error: `You have ${MAX_TOKENS} personal tokens already. Remove one first.` }, 409);
  const scopes = ["read", body?.write && v.canWrite ? "write" : null, body?.admin && v.canAdmin ? "admin" : null].filter(Boolean);
  const { token, grant } = await createPersonalToken({ identity: v.identity, name: String(body?.name || ""), scopes, days: body?.days });
  return json({ token, connection: grantView(grant) }, 201);
}

// Disconnect one: { id }. Or, for the super admin only, every AI connection
// on the site: { all: true }.
export async function DELETE(req) {
  const { v, res } = await visitor(req);
  if (res) return res;
  if (!fromOurPage(req)) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  if (body?.all === true) {
    if (!v.superAdmin) return json({ error: "forbidden" }, 403);
    await revokeAll(v.identity);
    return json({ ok: true });
  }
  const mine = await listGrants(v.identity);
  if (!mine.some((g) => g.id === body?.id)) return json({ error: "not found" }, 404);
  await revokeGrant(body.id, { why: "disconnected on /connect" });
  return json({ ok: true });
}
