// Who an AI assistant is acting for, while one of its tool calls runs.
//
// The MCP server (app/api/mcp) carries out each tool by calling the site's own
// route handlers in-process (lib/mcp/invoke.js), so an assistant can do
// exactly what its person can do on the website and nothing more: the routes
// make every permission decision, as they do for a browser. Those routes learn
// who is asking from `auth()` (auth.js), which normally reads the sign-in
// cookie of the request being served. An assistant's request carries a token,
// not that cookie, so while a tool runs the verified person is held here and
// auth.js answers `auth()` from it instead.
//
// Only `runAsCaller` puts anyone here, and only around the work it is given
// (AsyncLocalStorage's run(), never enterWith()), so nothing outside that work
// ever sees it: not another request served at the same moment, and not this
// one once the tool has finished. Nothing an HTTP request sends can set it.
// It lives on globalThis so that two copies of this module (one per bundle)
// still share the one store.
//
// A caller is { email }: the person's REAL sign-in (never a "viewing as"
// one). Assistants connect only on a site with accounts (AUTH_SECRET set);
// a caller without an email is still held here, and auth() then answers
// "nobody signed in", so it fails closed.
//
// While a tool works on one team it also carries { team, as }: the team and
// hat lib/mcp/session.js already checked. lib/viewer.js then holds the route
// to exactly those (refusing, never falling back to another team or a
// stronger hat), so a roster changed in the middle of a call can't send a
// write to a different team.
import { AsyncLocalStorage } from "node:async_hooks";

const KEY = Symbol.for("footballmgr.mcp.caller");
const store = globalThis[KEY] || (globalThis[KEY] = new AsyncLocalStorage());
const HATS = ["coach", "parent", "viewer"];

// A team is held as the slug it was given, whatever its shape: lib/viewer.js
// checks it against the person's own teams, so no slug can reach a team they
// aren't on. (Slugs from the TEAMS setting were never limited to letters,
// numbers and dashes; one with "_" in it must still be held, not dropped.)
// Only text that couldn't be a slug at all is refused.
const usableTeam = (t) => typeof t === "string" && t.length > 0 && t.length <= 200 && !/[\u0000-\u001f\u007f]/.test(t);

// A team or hat that was given but can't be held is refused outright: holding
// nothing instead would let the route fall back to the cookie's rules and
// pick another team.
export function runAsCaller(caller, fn) {
  const email = caller && typeof caller.email === "string" && caller.email ? caller.email : null;
  const given = (v) => v !== undefined && v !== null;
  if (given(caller?.team) && !usableTeam(caller.team)) throw new Error("runAsCaller: that team can't be held");
  if (given(caller?.as) && !HATS.includes(caller.as)) throw new Error("runAsCaller: that hat can't be held");
  const team = given(caller?.team) ? caller.team : null;
  const as = given(caller?.as) ? caller.as : null;
  return store.run(Object.freeze({ email, team, as }), fn);
}

// The same caller, held to one team and hat for the work in `fn`. A team is
// required: "held to one team" with none named would be held to nothing.
export function onTeam(team, as, fn) {
  const caller = store.getStore();
  if (!caller) throw new Error("onTeam: only inside a tool call");
  if (team === undefined || team === null || team === "") throw new Error("onTeam: name the team");
  return runAsCaller({ email: caller.email, team, as }, fn);
}

// The caller of the tool running now, or undefined outside one. A caller with
// no email is still a caller: auth() then answers "nobody signed in" instead
// of reading the outer request's cookies.
export function currentCaller() {
  return store.getStore();
}
