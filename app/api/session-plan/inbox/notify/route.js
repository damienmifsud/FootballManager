import { NextResponse, after } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { cronAuthorized } from "@/lib/cronAuth";
import { notifySecret, sweep, ensureSubscription } from "@/lib/planInbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a plan read from its PDF can take a couple of minutes

const digest = (v) => createHash("sha256").update(String(v)).digest();

// POST  Microsoft saying mail has arrived in the site's mailbox
//       (lib/planInbox.js ensureSubscription). When the subscription is made
//       Microsoft first sends ?validationToken=, to be sent straight back.
//       A notification carries the secret the subscription was made with;
//       anything without it is ignored. It says only that something arrived:
//       what did is read from the mailbox itself, so a forged call could at
//       most cause a look. Answered at once, and the mailbox read after.
export async function POST(req) {
  const token = new URL(req.url).searchParams.get("validationToken");
  if (token != null) return new Response(token.slice(0, 2000), { status: 200, headers: { "Content-Type": "text/plain" } });
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const want = digest(notifySecret());
  const ours = Array.isArray(body?.value) && body.value.some((n) => typeof n?.clientState === "string" && timingSafeEqual(digest(n.clientState), want));
  if (!ours) return new Response(null, { status: 202 });
  after(async () => { try { await sweep(); } catch (e) { console.warn(`[plan-inbox] ${e?.message || e}`); } });
  return new Response(null, { status: 202 });
}

// GET  with the scheduled job's key (CRON_SECRET): keep Microsoft's
//      subscription alive and read anything a notification missed, by itself.
//      The scheduled sync (/api/sync) does the same each time it runs.
export async function GET(req) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sub = await ensureSubscription().catch((e) => String(e?.message || e));
  const got = await sweep().catch((e) => ({ ok: false, why: String(e?.message || e) }));
  return NextResponse.json({ sub, ...got });
}
