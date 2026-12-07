import { mcpEnabled, clientCredentials } from "@/lib/mcp/oauth";
import { revokeToken } from "@/lib/mcp/grants";
import { json, notFound, preflight, readForm, oauthError } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";

// RFC 7009: an app (or anyone holding the token) ends it. A refresh or
// personal token ends its whole connection; an access token only itself.
// Always 200, whether or not the token was known, as the RFC asks.
export async function POST(req) {
  if (!mcpEnabled()) return notFound();
  const form = await readForm(req);
  if (!form) return oauthError("invalid_request", "The request couldn't be read.");
  const token = form.get("token");
  if (!token) return oauthError("invalid_request", "token is required.");
  const { clientId } = clientCredentials(req, form);
  await revokeToken(token, { clientId: clientId || null }).catch(() => {});
  return json({}, 200);
}
export const OPTIONS = preflight;
