// One resolver for every API route: who is asking, on which team, wearing
// which hat. Replaces the copy-pasted "session → memberships → team_slug →
// memberships[0]" block that used to live in each route, and fixes what that
// block got wrong: an unknown team cookie now asks the caller to pick a team
// (409) instead of quietly serving their first team, and the chosen hat (the
// act_as cookie, set by the My teams page or the Viewing-as sheet) decides the
// role — so a coach who is also a parent can act as the parent for a session,
// and gets exactly the parent's reads and writes.
//
// Result shape:
//   { mode: "account", email, realEmail, impersonating, team, memberships, hat }
//   { mode: "code",    team, hat: { role: "coach", playerIds: [], playerNames: [] } }   // legacy team-code mode: no roles
//   { error: 401 | 403 | 409, message }
// hat is from lib/hats.js: { role, playerIds, playerNames, staffRole?, admin?, clubAdmin? }.
// Pass { write: true } for mutating routes: a super admin "viewing as" someone
// is refused (403) before anything else, keeping impersonation read-only.
//
// Two more options are for a request that says for itself which team it is
// about, instead of leaving that to the team_slug cookie: the combined family
// view on My teams, where one page replies for children in several teams.
//   team: a team slug named by the request. It must be a team this login can
//         open, or the request is refused (403). It is never quietly swapped
//         for another team the way an out-of-date cookie is.
//   as:   the role to act in ("parent" for the family view), whatever the
//         act_as cookie says. The login must hold that hat on that team, or
//         the request is refused (403).
// Neither can widen anything: the team is checked against the same
// memberships, and the hat is one the login already holds there.
//
// A page names its own team and role the same way, on every request it makes
// (lib/pageView.js), because the cookies are the browser's, not the page's:
// another tab can change them (My teams, the Viewing-as sheet) while this
// page still shows, and saves, the team it was opened with. The headers:
//   X-Page-Team        the team the page was opened for (URI-encoded slug)
//   X-Page-Role        the hat it was opened in
//   X-Page-Viewing-As  "1" when it was opened by a super admin viewing as
//                      someone: read only, even once that has ended
// They count as the route's own team and as when the route names none, so a
// save goes to the page's team in the page's hat, or is refused: never to
// the team or hat another tab has chosen since. A request without them (a
// page opened before they were sent, or one that isn't a team's page) is
// resolved from the cookies as before.
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { teamBySlug, teamFromCookieHeader } from "@/lib/teams";
import { membershipsForEmail, viewingAs } from "@/lib/directory";
import { pickHat, resolveTeamSlug, hatsFor, teamsFor } from "@/lib/hats";
import { currentCaller } from "@/lib/mcp/caller";

const AUTH_ON = !!process.env.AUTH_SECRET;

export const READ_ONLY_MESSAGE = "You're viewing as another user — read only. Exit view-as to make changes.";
export const PICK_TEAM_MESSAGE = "Pick a team first.";
// A page's own team or hat that the login can't use now: taken off the team,
// the hat gone, or (team-code mode) another team's code entered since.
export const PAGE_GONE_MESSAGE = "This page is for a team or role you can't use now. Reload the page.";

// The team, hat and view-as a page named for itself (see above). team is
// undefined when the page named none, and null when what it named can't be
// read: a name no team has.
export function pageOf(req) {
  const viewingAs = req.headers.get("x-page-viewing-as") === "1";
  const raw = req.headers.get("x-page-team");
  if (!raw) return { team: undefined, role: undefined, viewingAs };
  let team = null;
  try { team = decodeURIComponent(raw); } catch {}
  return { team, role: req.headers.get("x-page-role") || undefined, viewingAs };
}

export async function resolveViewer(req, { write = false, team: named, as } = {}) {
  // An AI assistant's tool call (lib/mcp/caller.js) names its team and hat
  // itself, already checked: held to them strictly, as a request that names
  // them is, instead of the cookies' quiet fallbacks.
  const caller = currentCaller();
  if (caller?.team && named === undefined) named = caller.team;
  if (caller?.as && as === undefined) as = caller.as;
  // The page's own team when the route names none, and the page's hat on
  // that team when the route pins none. An assistant's call is no page's
  // (lib/mcp/invoke.js sends none of a page's headers), so none is read.
  const page = caller ? { team: undefined, role: undefined, viewingAs: false } : pageOf(req);
  const teamFromPage = named === undefined && page.team !== undefined;
  if (teamFromPage) named = page.team;
  const roleFromPage = as === undefined && page.team !== undefined && named === page.team && page.role !== undefined;
  if (roleFromPage) as = page.role;
  // A page opened viewing as someone writes nothing, whatever the cookies say now.
  if (write && page.viewingAs) return { error: 403, message: READ_ONLY_MESSAGE };

  if (!AUTH_ON) {
    const team = await teamFromCookieHeader(req.headers.get("cookie"));
    if (!team) return { error: 401, message: "unauthorized" };
    // Team-code mode has one team per code: a request naming any other is refused.
    if (named !== undefined && named !== team.slug) return { error: 403, message: teamFromPage ? PAGE_GONE_MESSAGE : "forbidden" };
    return { mode: "code", team, hat: { role: "coach", playerIds: [], playerNames: [] }, memberships: [], email: null, realEmail: null, impersonating: null };
  }

  const session = await auth();
  const realEmail = session?.user?.email;
  if (!realEmail) return { error: 401, message: "unauthorized" };
  const impersonating = viewingAs(req, realEmail);
  if (write && impersonating) return { error: 403, message: READ_ONLY_MESSAGE };
  const email = impersonating || realEmail;

  const { memberships } = await membershipsForEmail(email);
  if (!memberships.length) return { error: 401, message: "unauthorized" };

  // A team the request names itself must be one this login can open. Without
  // one, the same rule the home page uses (lib/hats.js): the cookie's team if
  // this login can open it, else the one team there is no choice about.
  let slug;
  if (named !== undefined) {
    if (!teamsFor(memberships).some((t) => t.teamSlug === named)) return { error: 403, message: teamFromPage ? PAGE_GONE_MESSAGE : "forbidden" };
    slug = named;
  } else {
    slug = resolveTeamSlug(memberships, req.cookies.get("team_slug")?.value);
    if (!slug) return { error: 409, message: PICK_TEAM_MESSAGE };
  }

  const team = await teamBySlug(slug);
  if (!team) return { error: 401, message: "unauthorized" };

  // A role the request pins must be one held on that team: there is no falling
  // back to a stronger one. Otherwise the act_as cookie chooses among the hats
  // held, and an unknown value falls back to the strongest.
  if (as !== undefined) {
    const pinned = hatsFor(memberships, slug).find((h) => h.role === as);
    if (!pinned) return { error: 403, message: roleFromPage ? PAGE_GONE_MESSAGE : "forbidden" };
    return { mode: "account", email, realEmail, impersonating, team, memberships, hat: pinned };
  }
  const hat = pickHat(memberships, slug, req.cookies.get("act_as")?.value);
  // The directory always emits a recognised role, so this is belt-and-braces:
  // a membership list that gives no hat on the chosen team is no access.
  if (!hat) return { error: 401, message: "unauthorized" };
  return { mode: "account", email, realEmail, impersonating, team, memberships, hat };
}

// The JSON error response for a failed resolve.
export function viewerError(v) {
  return NextResponse.json({ error: v.message }, { status: v.error });
}

// Convenience: is this viewer allowed to make coach-level changes?
export const isCoachHat = (v) => !!v && !v.error && v.hat?.role === "coach";
