// The MCP endpoint: where Claude, ChatGPT, Grok or any other MCP client sends
// its requests, with a token from the site's sign-in (app/oauth) or a
// personal token made on /connect.
//
// Stateless: every request carries its token and is answered on its own; no
// session is kept between requests, so any server instance can answer any
// request, and a token revoked a moment ago stops working on the next one.
// Answers are plain JSON (never a stream).
//
// Two generations of MCP clients are served side by side: today's (the
// 2025 protocol: initialize, then requests) through the SDK's streamable
// HTTP transport, and the 2026 protocol through its own handler. The 2025
// transport insists the client accept a stream as well as JSON; some clients
// only say JSON, so the Accept header is widened for it (the answer is JSON
// either way).
//
// Only the token's grant says who is asking (lib/mcp/grants.js). Cookies on
// the request are never read: every tool runs as the grant's person
// (lib/mcp/caller.js), and the site's routes it calls see only what
// lib/mcp/invoke.js builds for them.
import { NextResponse } from "next/server";
import { createMcpHandler, isLegacyRequest, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { mcpEnabled, bearerChallenge, resourceAllowed, issuerFor, CORS, NO_STORE } from "@/lib/mcp/oauth";
import { verifyToken } from "@/lib/mcp/grants";
import { buildServer, REQUESTS_PER_MINUTE } from "@/lib/mcp/server";
import { countHit } from "@/lib/store";
import { runAsCaller } from "@/lib/mcp/caller";
import { notFound, preflight, tokenOf } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY = 256 * 1024;
const HEADERS = { ...CORS, ...NO_STORE, "access-control-allow-methods": "POST, GET, DELETE, OPTIONS" };

const warn = (reason, req, extra = {}) => console.warn(JSON.stringify({
  mcp: "rejected", endpoint: "/api/mcp", reason,
  ua: String(req.headers.get("user-agent") || "").slice(0, 120), ...extra
}));
const onerror = (e) => console.error(JSON.stringify({ mcp: "protocol error", error: String(e?.message || e).slice(0, 500) }));

const withHeaders = async (res) => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};
const rpcError = (status, code, message, extra = {}) =>
  NextResponse.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers: { ...HEADERS, ...extra } });

// Who is asking: { session } or { response } (a 401 with the challenge that
// points the client at the site's sign-in).
async function authenticate(req) {
  const token = tokenOf(req.headers);
  const challenge = (error, description) => ({
    response: NextResponse.json(
      { error: error || "invalid_token", error_description: description },
      { status: 401, headers: { ...HEADERS, "www-authenticate": bearerChallenge(req, error ? { error } : {}) } })
  });
  if (!token) return challenge(null, "Sign in to Football MGR to connect.");
  const v = await verifyToken(token);
  if (!v) { warn("token not valid", req); return challenge("invalid_token", "The token has ended or isn't known. Connect again."); }
  if (!resourceAllowed(v.resource)) { warn("token for another server", req, { resource: String(v.resource).slice(0, 200) }); return challenge("invalid_token", "That token is for another server."); }
  return {
    session: {
      grant: v.grant,
      scopes: v.scopes,
      identity: v.grant.identity,
      origin: issuerFor(req)
    }
  };
}

const modern = createMcpHandler((ctx) => buildServer(ctx.authInfo.extra.session), { legacy: "reject", responseMode: "json", onerror });

export async function POST(req) {
  if (!mcpEnabled()) return notFound();
  const auth = await authenticate(req);
  if (auth.response) return auth.response;
  const { session } = auth;

  const type = String(req.headers.get("content-type") || "").toLowerCase();
  if (!type.includes("application/json")) return rpcError(415, -32000, "Send JSON (Content-Type: application/json).");
  const raw = await req.text();
  if (raw.length > MAX_BODY) return rpcError(413, -32000, "That request is too large.");
  let body;
  try { body = JSON.parse(raw); } catch { return rpcError(400, -32700, "That request isn't valid JSON."); }

  // A ceiling on requests per connection, whatever they ask, before the
  // person's teams are looked up (lib/mcp/server.js REQUESTS_PER_MINUTE). If
  // the counter can't be reached the request goes ahead: the store being down
  // stops the token check anyway.
  if ((await countHit(`mcp:req:${session.grant.id}`, 60).catch(() => 0)) > REQUESTS_PER_MINUTE) {
    warn("too many requests", req, { grant: session.grant.id });
    return NextResponse.json(
      { jsonrpc: "2.0", id: body && !Array.isArray(body) && body.id !== undefined ? body.id : null, error: { code: -32000, message: "Too many requests in a minute. Wait a moment and try again." } },
      { status: 429, headers: { ...HEADERS, "retry-after": "60" } });
  }

  const authInfo = { token: "fmgr", clientId: session.grant.clientId || "personal-token", scopes: session.scopes, extra: { session } };

  return runAsCaller({ email: session.identity.email }, async () => {
    if (await isLegacyRequest(req, body)) {
      const headers = new Headers(req.headers);
      headers.set("accept", "application/json, text/event-stream");
      headers.delete("cookie");
      const server = await buildServer(session);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      transport.onerror = onerror;
      await server.connect(transport);
      try {
        const res = await transport.handleRequest(new Request(req.url, { method: "POST", headers }), { parsedBody: body, authInfo });
        return withHeaders(res);
      } finally {
        server.close().catch(() => {});
      }
    }
    const headers = new Headers(req.headers);
    headers.delete("cookie");
    return withHeaders(await modern.fetch(new Request(req.url, { method: "POST", headers }), { authInfo, parsedBody: body }));
  });
}

// No streams and no sessions here: a client opening one is told so. Without
// a token, the sign-in challenge comes first, so a client probing with GET
// still finds out where to sign in.
async function noStream(req) {
  if (!mcpEnabled()) return notFound();
  const auth = await authenticate(req);
  if (auth.response) return auth.response;
  return new NextResponse(null, { status: 405, headers: { ...HEADERS, allow: "POST, OPTIONS" } });
}
export const GET = noStream;
export const DELETE = noStream;
export const OPTIONS = () => preflight();
