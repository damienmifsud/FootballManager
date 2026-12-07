// Small answers the MCP and OAuth routes share.
import { NextResponse } from "next/server";
import { CORS, NO_STORE, mcpEnabled } from "@/lib/mcp/oauth";

export const json = (body, status = 200, headers = {}) => NextResponse.json(body, { status, headers: { ...CORS, ...NO_STORE, ...headers } });
export const notFound = () => new NextResponse("Not found", { status: 404 });
export const preflight = () => (mcpEnabled() ? new NextResponse(null, { status: 204, headers: CORS }) : notFound());
// An OAuth error (RFC 6749 §5.2).
export const oauthError = (error, description, status = 400, headers = {}) => json(description ? { error, error_description: description } : { error }, status, headers);

// A form body (application/x-www-form-urlencoded), as the OAuth endpoints
// take; a JSON one is read too, for clients that send that.
export async function readForm(req) {
  const type = (req.headers.get("content-type") || "").toLowerCase();
  const text = await req.text().catch(() => "");
  if (text.length > 16 * 1024) return null;
  if (type.includes("application/json")) {
    try {
      const o = JSON.parse(text);
      const p = new URLSearchParams();
      if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (typeof v === "string") p.set(k, v);
      return p;
    } catch { return null; }
  }
  return new URLSearchParams(text);
}

// The token on a request. The standard place is "Authorization: Bearer …";
// a personal token is also taken bare, or from X-API-Key or X-Auth-Token,
// for apps that only offer a box for an "API key". "Bearer" said twice is
// taken as once: the xAI API puts "Bearer" before whatever is in its
// authorization field, and its own voice example puts "Bearer" there too.
export function tokenOf(headers) {
  const h = String(headers.get("authorization") || "").trim();
  const m = /^(?:bearer\s+)+(\S+)$/i.exec(h);
  if (m) return m[1];
  if (/^fmgr_pat_\S+$/.test(h)) return h;
  for (const name of ["x-api-key", "x-auth-token"]) {
    const v = String(headers.get(name) || "").trim().replace(/^bearer\s+/i, "");
    if (/^fmgr_pat_\S+$/.test(v)) return v;
  }
  return null;
}
