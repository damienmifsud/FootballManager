import { notFound } from "next/navigation";
import { clubChatUrl } from "@/lib/clubChat";
import { mcpEnabled } from "@/lib/mcp/oauth";
import { AuthPage, AuthHeader, AuthFooter } from "@/components/AuthShell";

// The club's chat assistant (lib/clubChat.js), for families who'd rather ask
// here than in an assistant of their own. Behind sign-in, like every team
// page. The chat asks them to sign in to Football MGR itself the first time
// it needs to (Copilot Studio's own sign-in), so it acts as them: with
// assistants switched off (MCP_ENABLED) that sign-in isn't there, so neither
// is this page.
export const dynamic = "force-dynamic";
export const metadata = { title: "Ask the club's assistant", robots: { index: false, follow: false } };

export default function AssistantPage() {
  const src = clubChatUrl();
  if (!src || !mcpEnabled()) notFound();
  return (
    <AuthPage>
      <AuthHeader title="Ask the club's assistant" sub="Games, training, duties and who's in" />
      <div className="auth-card" style={{ padding: 0, overflow: "hidden" }}>
        <iframe src={src} title="The club's assistant" style={{ width: "100%", height: "70vh", minHeight: 480, border: 0, display: "block" }} referrerPolicy="no-referrer" />
      </div>
      <p className="auth-help">The first time it needs your teams, it asks you to sign in to Football MGR and choose Allow. It sees only what you see here.</p>
      <div className="auth-links"><a className="auth-btn soft" href="/">Back to my team</a></div>
      <AuthFooter />
    </AuthPage>
  );
}
