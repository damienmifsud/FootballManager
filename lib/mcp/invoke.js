// How an AI assistant's tool does anything: by calling the site's own route
// handler, in-process, exactly as the browser would call it, so the route
// makes every permission decision and does every write the way it always
// does. Nothing here decides what anyone may do.
//
// The request each route sees is built from scratch, never copied from the
// assistant's request:
//  - only routes in ROUTES can be reached, each with the methods listed; a
//    path is never taken from what an assistant sent;
//  - headers: the JSON content type and the site's public address (some
//    routes build links from it: /api/feedinfo). The assistant's
//    Authorization header is never passed on (it would reach the scheduled
//    sync's key check, lib/cronAuth.js), nor any of its cookies;
//  - cookies, from this list only: team_slug and act_as (which team, which
//    hat: lib/viewer.js). Each value is checked, so no value can add a
//    cookie of its own. view_as is never set: an assistant can't "view as"
//    anyone. (Who is asking comes from the tool call itself: lib/mcp/caller.js
//    and the auth() wrapper, never from a cookie.)
//  - no ?key=: a query only ever carries the names a tool gives it.
// It refuses to run outside a tool call (lib/mcp/caller.js): there, auth()
// would read the cookies of whatever request is being served.
import { NextRequest } from "next/server";
import { currentCaller } from "@/lib/mcp/caller";

export const ROUTES = {
  data: { path: "/api/data", methods: ["GET", "POST"], load: () => import("@/app/api/data/route") },
  rsvp: { path: "/api/rsvp", methods: ["POST"], load: () => import("@/app/api/rsvp/route") },
  duty: { path: "/api/duty", methods: ["POST"], load: () => import("@/app/api/duty/route") },
  family: { path: "/api/family", methods: ["GET"], load: () => import("@/app/api/family/route") },
  me: { path: "/api/me", methods: ["GET"], load: () => import("@/app/api/me/route") },
  feedinfo: { path: "/api/feedinfo", methods: ["GET"], load: () => import("@/app/api/feedinfo/route") },
  plan: { path: "/api/plan", methods: ["POST"], load: () => import("@/app/api/plan/route") },
  playerCoach: { path: "/api/player-coach", methods: ["POST"], load: () => import("@/app/api/player-coach/route") },
  competitionSquad: { path: "/api/competition-squad", methods: ["GET", "POST"], load: () => import("@/app/api/competition-squad/route") },
  teamSettings: { path: "/api/team-settings", methods: ["POST"], load: () => import("@/app/api/team-settings/route") },
  league: { path: "/api/league", methods: ["GET", "POST"], load: () => import("@/app/api/league/route") },
  sync: { path: "/api/sync", methods: ["GET"], load: () => import("@/app/api/sync/route") },
  suggest: { path: "/api/suggest", methods: ["POST"], load: () => import("@/app/api/suggest/route") },
  fetchdoc: { path: "/api/fetchdoc", methods: ["POST"], load: () => import("@/app/api/fetchdoc/route") },
  teams: { path: "/api/teams", methods: ["GET", "POST", "PATCH", "DELETE"], load: () => import("@/app/api/teams/route") },
  access: { path: "/api/access", methods: ["GET", "POST"], load: () => import("@/app/api/access/route") },
  people: { path: "/api/people", methods: ["GET"], load: () => import("@/app/api/people/route") },
  askLog: { path: "/api/ask-log", methods: ["GET"], load: () => import("@/app/api/ask-log/route") },
  interest: { path: "/api/register-interest", methods: ["GET"], load: () => import("@/app/api/register-interest/route") }
};

const enc = (v) => encodeURIComponent(String(v));
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/i;
const HATS = ["coach", "parent", "viewer"];

// The cookie header a route sees: team and hat. Anything else is dropped.
export function routeCookies({ team, as } = {}) {
  const out = [];
  if (team && SLUG.test(team)) out.push(`team_slug=${enc(team)}`);
  if (as && HATS.includes(as)) out.push(`act_as=${enc(as)}`);
  return out.join("; ");
}

// The site's public address for the request a route sees: https and a host
// only (no path, port games or credentials), else the request is refused.
function baseUrl(origin) {
  let u;
  try { u = new URL(origin); } catch { throw new Error("callRoute: bad origin"); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error("callRoute: bad origin");
  return u;
}

// Calls one route as the current caller. Returns { status, ok, data } with
// `data` the parsed JSON (or null), or `text` for a route that answers in
// CSV or calendar text. A route that throws is reported as a 500 with its
// message, so a tool can say what went wrong instead of failing silently.
export async function callRoute(key, { method = "GET", query, body, origin, team, as } = {}) {
  const route = ROUTES[key];
  if (!route) throw new Error(`callRoute: no route "${key}"`);
  if (!route.methods.includes(method)) throw new Error(`callRoute: ${key} has no ${method}`);
  if (!currentCaller()) throw new Error("callRoute: only inside a tool call");

  const base = baseUrl(origin);
  const url = new URL(route.path, base);
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null || k === "key") continue;
    url.searchParams.set(k, String(v));
  }
  const headers = new Headers({
    accept: "application/json",
    host: base.host,
    "x-forwarded-host": base.host,
    "x-forwarded-proto": base.protocol.replace(":", "")
  });
  const cookie = routeCookies({ team, as });
  if (cookie) headers.set("cookie", cookie);
  const init = { method, headers };
  if (method !== "GET" && body !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    const mod = await route.load();
    const handler = mod[method];
    if (typeof handler !== "function") throw new Error(`${route.path} has no ${method}`);
    res = await handler(new NextRequest(url, init));
  } catch (e) {
    return { status: 500, ok: false, data: { error: String(e?.message || e) } };
  }
  const type = res.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { status: res.status, ok: res.ok, data };
  }
  return { status: res.status, ok: res.ok, data: null, text: await res.text() };
}
