// The view a team's page is opened with (lib/pageView.js): the team, the hat
// worn there, and whether a super admin is viewing as someone. It is worked
// out once, as the page renders, from the browser's cookies and by the rules
// every API route uses (lib/viewer.js). The page then names it on every
// request it makes, so what it saves goes to that team in that hat, whatever
// another tab chooses since.
import { cookies, headers } from "next/headers";
import { resolveTeamSlug, pickHat } from "@/lib/hats";

const AUTH_ON = !!process.env.AUTH_SECRET;

// The view on team `slug`: the hat the act_as cookie asks for if the login
// holds it there, else the strongest one it holds (lib/hats.js pickHat).
export function viewOn(memberships, slug, actAs, impersonating) {
  const hat = pickHat(memberships, slug, actAs);
  return { team: slug, ...(hat ? { role: hat.role } : {}), ...(impersonating ? { viewingAs: true } : {}) };
}

// The view for the page now rendering, or null when it has none to name:
// signed out, on no team, or with a choice of teams still to make. A page
// with none makes its requests as it always has, and the routes answer them
// from the cookies (a 401 or a 409 the page already handles).
export async function openedView() {
  if (!AUTH_ON) {
    const { teamFromCookieHeader } = await import("@/lib/teams");
    const team = await teamFromCookieHeader((await headers()).get("cookie"));
    return team ? { team: team.slug } : null;
  }
  const { auth } = await import("@/auth");
  const { membershipsForEmail, viewingAs } = await import("@/lib/directory");
  const realEmail = (await auth())?.user?.email;
  if (!realEmail) return null;
  const cookieStore = await cookies();
  // A super admin viewing as someone gets that person's view, read only, by
  // the API routes' own reading of the view_as cookie.
  const impersonating = viewingAs({ cookies: cookieStore }, realEmail);
  const { memberships } = await membershipsForEmail(impersonating || realEmail);
  const slug = resolveTeamSlug(memberships, cookieStore.get("team_slug")?.value);
  return slug ? viewOn(memberships, slug, cookieStore.get("act_as")?.value, impersonating) : null;
}
