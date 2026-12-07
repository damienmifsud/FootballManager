import { protectedResourceMetadata, mcpEnabled } from "@/lib/mcp/oauth";
import { json, notFound, preflight } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";

// RFC 9728: an AI assistant that finds /api/mcp asks here who signs people in
// for it (lib/mcp/oauth.js). Open to anyone (PUBLIC_PATHS, lib/access.js).
export async function GET(req) {
  if (!mcpEnabled()) return notFound();
  return json(protectedResourceMetadata(req), 200, { "cache-control": "public, max-age=300" });
}
export const OPTIONS = preflight;
