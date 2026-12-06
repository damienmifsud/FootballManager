import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import DashboardHost from "@/components/DashboardHost";
import SitePage from "@/components/site/SitePage";
import SignInPage from "@/components/site/SignInPage";
import { resolveTeamSlug, hasChoice } from "@/lib/hats";
import { viewOn } from "@/lib/openedView";
import { isMainSite, hostFrom } from "@/lib/siteIdentity";
import { OVERVIEW, metadataForPage } from "@/lib/publicSite";

const AUTH_ON = !!process.env.AUTH_SECRET;

// On FootballMGR's own address "/" is the public site's overview, with its own
// title, description and share card. A team's "/" keeps the site's (app/layout.jsx).
export async function generateMetadata() {
  const host = hostFrom(await headers());
  return isMainSite(host) ? metadataForPage(OVERVIEW, { host }) : {};
}

export default async function Page() {
  // FootballMGR's own address (www.footballmgr.au) is the public site's
  // overview (components/site), which the gate lets through to anyone
  // (lib/access.js). A team lives at its club's address.
  const host = hostFrom(await headers());
  if (isMainSite(host)) return <SitePage page={OVERVIEW} host={host} />;

  // Legacy team-code mode: middleware already gated entry; just show the
  // dashboard, for the team whose code was entered (its view, below).
  if (!AUTH_ON) {
    const { teamFromCookieHeader } = await import("@/lib/teams");
    const team = await teamFromCookieHeader((await headers()).get("cookie"));
    return <DashboardHost {...(team ? { view: { team: team.slug } } : {})} />;
  }

  // Auth mode: resolve the signed-in email to their team(s).
  const { auth } = await import("@/auth");
  const { membershipsForEmail, isAdminEmail, isClubAdminEmail } = await import("@/lib/directory");

  const session = await auth();
  const realEmail = session?.user?.email;
  if (!realEmail) {
    // Safety net: if middleware didn't redirect (e.g. bare "/"), do it here
    // rather than rendering a blank page.
    return redirect("/login");
  }

  // A super admin "viewing as" someone resolves as that person (read-only —
  // the API routes refuse writes while the view_as cookie is set).
  const cookieStore = await cookies();
  const va = cookieStore.get("view_as")?.value;
  const impersonating = va && isAdminEmail(realEmail) ? decodeURIComponent(va) : null;
  const email = impersonating || realEmail;

  const { memberships } = await membershipsForEmail(email);
  if (memberships.length === 0) {
    // On no team: the sign-in page's card says so, in this address's version
    // (components/site/SignInPage.jsx), with Sign out. A brand-new club: the
    // super admin and club admins have no memberships because there are no
    // teams yet, and they can create the first one, so the card points them
    // at club admin instead of a dead end.
    const superAdmin = isAdminEmail(realEmail);
    if (!impersonating && (superAdmin || (await isClubAdminEmail(realEmail)))) {
      return <SignInPage host={host} screen="noteams" admin={superAdmin ? "super" : "club"} />;
    }
    return <SignInPage host={host} screen="noteam" email={email} viewAs={!!impersonating} />;
  }

  // Which team: the team_slug cookie if it names a team this login can open
  // (set by My teams, the Viewing-as sheet, or club admin's Open); without
  // one, the only team there is no choice about. Anything else is a choice
  // to make, on the My teams page. lib/viewer.js applies the same rule to
  // every API route, so the dashboard and its data always agree.
  //
  // Which role: the act_as cookie carries the one the session wears, and a
  // value the login doesn't hold on that team falls back to the strongest, so
  // nobody is asked up front. The header chip shows the role and the
  // Viewing-as sheet switches it.
  const slug = resolveTeamSlug(memberships, cookieStore.get("team_slug")?.value);
  if (!slug) return redirect("/teams");

  // The page keeps the team, hat and view-as it's opened with: it names them
  // on every request it makes (lib/pageView.js, lib/viewer.js), so another
  // tab choosing another team or hat since can't move what this page saves.
  const view = viewOn(memberships, slug, cookieStore.get("act_as")?.value, impersonating);
  return <DashboardHost canSwitch={hasChoice(memberships)} view={view} />;
}
