import { redirect } from "next/navigation";

// Club access control and the team wizard. Its dead end uses the sign-in
// shell (crest, one card), like the other splashes in app/page.jsx.
export default async function AdminPage() {
  const { auth } = await import("@/auth");
  const { isAdminEmail, isClubAdminEmail, coachClubTeams } = await import("@/lib/directory");
  const session = await auth();
  const email = session?.user?.email;
  if (!email) redirect("/login");
  // Super admins get the whole page (access control + team wizard); club
  // admins get the team wizard and the role table only.
  const superAdmin = isAdminEmail(email);
  const clubAdmin = !superAdmin && (await isClubAdminEmail(email));
  // A coach whose club has no club admin stands in for one, for their own team.
  const fallback = !superAdmin && !clubAdmin && (await coachClubTeams(email)).length > 0;
  if (!superAdmin && !clubAdmin && !fallback) {
    const { AuthPage, AuthHeader, AuthFooter, SignOutButton } = await import("@/components/AuthShell");
    return (
      <AuthPage>
        <AuthHeader />
        <div className="auth-card">
          <div className="auth-card-title">Club admins and super admins only</div>
          <div className="auth-body">{email} isn't a super admin (ADMIN_EMAILS) or a club admin.</div>
          <div className="auth-links">
            <a href="/" className="auth-btn">Back to the team hub</a>
            <SignOutButton className="auth-btn soft" />
          </div>
        </div>
        <AuthFooter />
      </AuthPage>
    );
  }

  // In the colours of the admin's own club (lib/clubTheme.js adminClubKey),
  // over the club_theme cookie's: the club of the teams they have a role of
  // their own on, else the club most of the site's teams belong to.
  const { adminClubFor } = await import("@/lib/adminClub");
  const { adminThemeCss } = await import("@/lib/clubTheme");
  const css = adminThemeCss(await adminClubFor(email));
  const AccessManager = (await import("@/components/AccessManager")).default;
  return (<>
    {css && <style>{css}</style>}
    <AccessManager adminEmail={email} scope={superAdmin ? "super" : "club"} standIn={fallback} />
  </>);
}
