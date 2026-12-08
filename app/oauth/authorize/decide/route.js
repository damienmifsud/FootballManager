import { mcpEnabled, publicOrigin } from "@/lib/mcp/oauth";
import { decideConsent } from "@/lib/mcp/authorize";
import { identityFrom } from "@/lib/mcp/grants";
import { loadPerson } from "@/lib/mcp/session";
import { notFound, readForm } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const problem = (text, status = 400) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Can't connect</title>` +
  `<body style="font-family:system-ui,sans-serif;max-width:420px;margin:64px auto;padding:0 16px;color:#1A1012"><h1 style="font-size:22px">Can't connect</h1><p>${esc(text)}</p><p><a href="/" style="color:#C8102E;font-weight:700">Go to my team</a></p></body>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'" } }
);

// The consent page's answer (components/ConnectConsent.jsx): Allow sends the
// app a one-time code, Cancel tells it no. Only from this site's own page,
// by the person who saw it (lib/mcp/authorize.js decideConsent).
export async function POST(req) {
  if (!mcpEnabled()) return notFound();
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return problem("That answer didn't come from this site's page.", 403);
  const origin = req.headers.get("origin");
  if (origin && origin !== publicOrigin(req)) return problem("That answer didn't come from this site's page.", 403);

  const form = await readForm(req);
  if (!form) return problem("The answer couldn't be read.");
  const identity = await identityFrom({ auth: async () => (await import("@/auth")).auth() });
  if (!identity) return problem("You're not signed in any more. Go back to the app and connect again.", 401);
  const person = await loadPerson(identity);
  const r = await decideConsent({
    id: form.get("id"),
    allow: form.get("decision") === "allow",
    write: form.get("write") === "1",
    admin: form.get("admin") === "1",
    identity,
    canAdmin: !!(person?.admin || person?.clubAdmin)
  });
  if (r.fatal) return problem(r.fatal);
  return new Response(null, { status: 303, headers: { location: r.redirect, "cache-control": "no-store" } });
}
