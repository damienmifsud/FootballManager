// The record of what AI assistants did (lib/store.js addMcpLog): connections
// made and ended, every change a tool made, and anything refused for safety,
// such as a stolen refresh token being tried. Kept for the site as a whole,
// so it outlives a team being removed. Never stops the work it records.
import { addMcpLog } from "@/lib/store";

const clip = (s, n = 200) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n);

// Who a grant acts for, as the record names them.
export const whoOf = (identity) => (identity?.mode === "account" && identity.email ? identity.email : "unknown");

export async function logEvent({ event, grant = null, identity = null, team = null, tool = null, detail = null }) {
  const who = identity || grant?.identity || null;
  const entry = {
    at: new Date().toISOString(),
    event: clip(event, 60),
    who: whoOf(who),
    grant: grant?.id || null,
    app: grant ? clip(grant.clientName, 80) : null,
    team: team ? clip(team, 64) : null,
    tool: tool ? clip(tool, 64) : null,
    detail: detail ? clip(detail) : null
  };
  try { await addMcpLog(entry); } catch {}
  return entry;
}
