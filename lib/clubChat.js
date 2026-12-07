// The club's own chat assistant (README, "Copilot Studio for parents"): a
// Copilot Studio agent whose web chat /assistant shows. COPILOT_STUDIO_CHAT_URL
// is the address in the agent's embed code (Channels, then Web app or Custom
// website: the iframe's src). Only an https address at Microsoft is taken, so
// a mistyped setting can't put another site's page inside this one.
export function clubChatUrl(env = process.env) {
  const raw = String(env.COPILOT_STUDIO_CHAT_URL || "").trim();
  if (!raw) return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  return host === "microsoft.com" || host.endsWith(".microsoft.com") ? u.toString() : null;
}
