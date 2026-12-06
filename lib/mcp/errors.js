// A refusal or a question for the person (which team? which game?), said to
// the assistant as is, as an error result it can act on. Kept apart from
// lib/mcp/server.js so the tool modules it loads can use it too.
export class ToolError extends Error {
  constructor(message) { super(message); this.name = "ToolError"; }
}

// What a route's refusal means, in words. `what` names the action.
export function routeProblem(res, what = "do that") {
  const msg = String(res?.data?.error || "").trim();
  if (res.status === 401) return "This connection isn't signed in on the site any more. Reconnect it on the Connect page.";
  if (res.status === 409 && /team/i.test(msg)) return "Which team? Name the team.";
  if (res.status === 404 && /no data/i.test(msg)) return "This team isn't set up yet. A coach needs to open it on the site first.";
  if (res.status === 403) return msg && !/^forbidden$/i.test(msg) ? `Not allowed: ${msg}` : `This login isn't allowed to ${what} on the site.`;
  if (res.status === 429) return "The site is asking for a break. Try again in a minute.";
  if (res.status >= 500) throw Object.assign(new Error(`route ${res.status}: ${msg}`), { route: true });
  return msg ? `The site said: ${msg}` : `Couldn't ${what}.`;
}
