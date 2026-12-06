import { registerClient, mcpEnabled, senderOf } from "@/lib/mcp/oauth";
import { json, notFound, preflight, oauthError } from "@/lib/mcp/http";
import { countHit, peekCount } from "@/lib/store";

export const dynamic = "force-dynamic";

// Assistants register from their makers' servers, so one address may carry a
// whole club's families connecting the same evening: a generous limit per
// address (an hour, and a day), and a much higher one for the whole site in
// a day, so the database can't be filled. One address over its own limit
// adds nothing to the site's count, and only registrations that worked are
// counted there, so it takes many addresses, not one, to use the site's day
// up and stop everyone connecting Claude. A registration nobody signs in with
// lapses after a day (lib/mcp/oauth.js), so the site's count is about what
// is kept at once.
const PER_HOUR = 200;
const PER_SENDER_DAY = 1000;
const PER_DAY = 20000;
const tooMany = () => oauthError("too_many_requests", "Too many registrations right now. Try again later.", 429, { "retry-after": "3600" });

// RFC 7591: an AI app registers itself before it asks anyone to sign in
// (Claude, Perplexity, MCP Inspector). Registering grants nothing: a person
// still has to approve the app on the consent page. A registration nobody
// signs in with lapses after a day.
export async function POST(req) {
  if (!mcpEnabled()) return notFound();
  const sender = senderOf(req);
  if ((await countHit(`mcp:register:${sender}`, 3600).catch(() => 0)) > PER_HOUR) return tooMany();
  if ((await countHit(`mcp:register:day:${sender}`, 24 * 3600).catch(() => 0)) > PER_SENDER_DAY) return tooMany();
  if ((await peekCount("mcp:register:all").catch(() => 0)) >= PER_DAY) return tooMany();
  let meta;
  try { meta = JSON.parse((await req.text()).slice(0, 16 * 1024)); } catch { return oauthError("invalid_client_metadata", "The body must be JSON."); }
  const { status, body } = await registerClient(meta);
  if (status === 201) await countHit("mcp:register:all", 24 * 3600).catch(() => 0);
  return json(body, status);
}
export const OPTIONS = preflight;
