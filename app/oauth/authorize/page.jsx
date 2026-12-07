import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { mcpEnabled, publicOrigin, issuerFor, senderOf } from "@/lib/mcp/oauth";
import { checkAuthorizeRequest, startConsent, returnPlace } from "@/lib/mcp/authorize";
import { identityFrom } from "@/lib/mcp/grants";
import { loadPerson } from "@/lib/mcp/session";
import { ConsentPage, ConsentProblem } from "@/components/ConnectConsent";
import { KNOWN_CLIENT_NOTES } from "@/lib/mcp/knownClients";

// Where an AI assistant sends someone to let it act for them (OAuth 2.1
// authorization endpoint, lib/mcp/authorize.js). Open to anyone in the
// middleware (PUBLIC_PATHS): it checks sign-in itself, so it can send a
// signed-out person to sign in and bring them back here after.
export const dynamic = "force-dynamic";
export const metadata = { title: "Connect an AI assistant", robots: { index: false, follow: false } };

const first = (v) => String(v || "").split(",")[0].trim();

export default async function AuthorizePage({ searchParams }) {
  if (!mcpEnabled()) notFound();
  const sp = (await searchParams) || {};
  const h = await headers();
  const req = { url: `${first(h.get("x-forwarded-proto")) || "http"}://${first(h.get("x-forwarded-host")) || h.get("host") || "localhost"}/oauth/authorize`, headers: h };

  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of [].concat(v)) if (typeof x === "string") query.append(k, x);
  const here = "/oauth/authorize" + (query.size ? "?" + query.toString() : "");

  // Signing in happens at AUTH_URL's address, where the session lives.
  const issuer = issuerFor(req);
  if (process.env.AUTH_SECRET && issuer !== publicOrigin(req)) redirect(issuer + here);

  // Who is asking comes first, before anything about the request is read or
  // answered (RFC 9700 §4.11.2: sign the person in before sending them on):
  // a link to this page, whoever made it, takes someone signed out only to
  // this site's own sign-in, and no app's details are fetched from the
  // internet for a visitor nobody knows. Signed in, they come back here.
  const identity = await identityFrom({ auth: async () => (await import("@/auth")).auth() });
  if (!identity) redirect("/login?callbackUrl=" + encodeURIComponent(here));

  const checked = await checkAuthorizeRequest(sp, req, { sender: senderOf(req) });
  if (checked.fatal) return <ConsentProblem text={checked.fatal} />;
  if (checked.redirectError) redirect(checked.redirectError);
  const { ok } = checked;

  const person = await loadPerson(identity);
  const canAdmin = !!(person?.admin || person?.clubAdmin);
  const id = await startConsent(identity, ok);
  const asked = ok.scopesAsked;
  return (
    <ConsentPage id={id}
      app={{ name: ok.client.clientName, verifiedHost: ok.client.cimd ? new URL(ok.client.clientId).host : null, ...(ok.client.cimd && KNOWN_CLIENT_NOTES[ok.client.clientId] ? { note: KNOWN_CLIENT_NOTES[ok.client.clientId] } : {}), ...(ok.client.club ? { club: true } : {}) }}
      place={returnPlace(ok.redirectUri)}
      who={`Signed in as ${identity.email}`}
      teams={(person?.teams || []).filter((t) => t.mine)}
      write={!asked || asked.includes("write")}
      canAdmin={canAdmin} />
  );
}
