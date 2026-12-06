import { registerClient, mcpEnabled, senderOf } from "@/lib/mcp/oauth";
import { json, notFound, preflight, oauthError } from "@/lib/mcp/http";
import { countHit } from "@/lib/store";

export const dynamic = "force-dynamic";

// Assistants register from their makers' servers, so one address may carry a
// whole club's families connecting the same evening: a generous limit per
// address, and one for the day overall.
const PER_HOUR = 200;
const PER_DAY = 2000;

// RFC 7591: an AI app registers itself before it asks anyone to sign in
// (Claude, Perplexity, MCP Inspector). Registering grants nothing: a person
// still has to approve the app on the consent page. A registration nobody
// signs in with lapses after a day.
export async function POST(req) {
  if (!mcpEnabled()) return notFound();
  const n = await countHit(`mcp:register:${senderOf(req)}`, 3600).catch(() => 0);
  const all = await countHit("mcp:register:all", 24 * 3600).catch(() => 0);
  if (n > PER_HOUR || all > PER_DAY) return oauthError("too_many_requests", "Too many registrations right now. Try again later.", 429, { "retry-after": "3600" });
  let meta;
  try { meta = JSON.parse((await req.text()).slice(0, 16 * 1024)); } catch { return oauthError("invalid_client_metadata", "The body must be JSON."); }
  const { status, body } = await registerClient(meta);
  return json(body, status);
}
export const OPTIONS = preflight;
