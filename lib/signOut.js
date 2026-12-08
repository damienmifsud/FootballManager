// Signing out of an account: drop the team and role cookies the browser set
// (team_slug, act_as, club_theme), so the next sign-in starts clean, then end the Auth.js
// session and come back to the sign-in page. Sign out on My teams, in club
// admin and on the sign-in card's "No team for this email" all do this.
import { signOut } from "next-auth/react";

const clearCookie = (name) => {
  document.cookie = `${name}=; path=/; max-age=0; samesite=lax`;
};

export function signOutClean() {
  clearCookie("team_slug");
  clearCookie("act_as");
  clearCookie("club_theme"); // lib/clubTheme.js: the next person starts in the app's own colours
  signOut({ callbackUrl: "/login" });
}
