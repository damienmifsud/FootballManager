import { NextResponse } from "next/server";
import { mcpEnabled, publicOrigin } from "@/lib/mcp/oauth";
import { pageVisitor, fromOurPage } from "@/lib/mcp/people";
import { listClubApps, createClubApp, updateClubApp, newClubAppSecret, removeClubApp } from "@/lib/mcp/clubApps";

export const dynamic = "force-dynamic";

// The club's own sign-in apps (lib/mcp/clubApps.js), for /connect's
// "Apps for the club" card: the super admin only.
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

async function superAdmin(req, { change = true } = {}) {
  if (!mcpEnabled()) return { res: new NextResponse("Not found", { status: 404 }) };
  const v = await pageVisitor(req.headers.get("cookie"));
  if (v.error) return { res: json({ error: v.error }, v.status) };
  if (!v.superAdmin) return { res: json({ error: "Only a super admin can set up the club's apps." }, 403) };
  if (change && !fromOurPage(req)) return { res: json({ error: "forbidden" }, 403) };
  return { v };
}
const bodyOf = async (req) => { try { return await req.json(); } catch { return null; } };
const answer = (r, ok = 200) => (r.error ? json({ error: r.error }, 400) : json(r, ok));

// The apps, and the addresses a Microsoft setup asks for.
export async function GET(req) {
  const { res } = await superAdmin(req, { change: false });
  if (res) return res;
  const origin = publicOrigin(req);
  return json({
    apps: await listClubApps(),
    endpoints: { authorize: `${origin}/oauth/authorize`, token: `${origin}/oauth/token`, refresh: `${origin}/oauth/token`, scopes: "read write" }
  });
}

// Make one: { name, redirectUris, pkceOptional }. Answers the secret once.
export async function POST(req) {
  const { v, res } = await superAdmin(req);
  if (res) return res;
  const body = await bodyOf(req);
  if (!body) return json({ error: "bad request" }, 400);
  if (body.newSecret) return answer(await newClubAppSecret(body.clientId));
  return answer(await createClubApp(body, v.identity.email), 201);
}

// Change one: { clientId, name, redirectUris, pkceOptional }.
export async function PATCH(req) {
  const { res } = await superAdmin(req);
  if (res) return res;
  const body = await bodyOf(req);
  if (!body) return json({ error: "bad request" }, 400);
  return answer(await updateClubApp(body.clientId, body));
}

// Take one away: { clientId }.
export async function DELETE(req) {
  const { res } = await superAdmin(req);
  if (res) return res;
  const body = await bodyOf(req);
  if (!body) return json({ error: "bad request" }, 400);
  return answer(await removeClubApp(body.clientId));
}
