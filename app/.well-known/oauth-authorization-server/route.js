import { authorizationServerMetadata, mcpEnabled } from "@/lib/mcp/oauth";
import { json, notFound, preflight } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";

// RFC 8414: how an AI assistant signs someone in (lib/mcp/oauth.js).
export async function GET(req) {
  if (!mcpEnabled()) return notFound();
  return json(authorizationServerMetadata(req), 200, { "cache-control": "public, max-age=300" });
}
export const OPTIONS = preflight;
