import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { mcpEnabled, issuerFor, MCP_PATH } from "@/lib/mcp/oauth";
import { pageVisitor } from "@/lib/mcp/people";
import ConnectAI from "@/components/ConnectAI";
import { clubChatUrl } from "@/lib/clubChat";
import { AuthPage, AuthHeader } from "@/components/AuthShell";

// Connect an AI assistant (components/ConnectAI.jsx): the address to give an
// assistant, personal tokens and the person's connections. Behind sign-in
// (the middleware), like every team page.
export const dynamic = "force-dynamic";
export const metadata = { title: "Connect an AI assistant", robots: { index: false, follow: false } };

const first = (v) => String(v || "").split(",")[0].trim();

export default async function ConnectPage() {
  if (!mcpEnabled()) notFound();
  const h = await headers();
  const req = { url: `${first(h.get("x-forwarded-proto")) || "http"}://${first(h.get("x-forwarded-host")) || h.get("host") || "localhost"}/connect`, headers: h };
  const v = await pageVisitor(h.get("cookie"));
  if (v.status === 401) redirect("/login?callbackUrl=%2Fconnect");
  if (v.error) {
    return (
      <AuthPage>
        <AuthHeader title="Connect an AI assistant" />
        <div className="auth-card"><p className="auth-body">{v.error}</p></div>
      </AuthPage>
    );
  }
  // One address for everyone: the one sign-in happens at (AUTH_URL's).
  const mcpUrl = issuerFor(req) + MCP_PATH;
  return <ConnectAI mcpUrl={mcpUrl} who={`Signed in as ${v.identity.email}`} clubChat={!!clubChatUrl()} />;
}
