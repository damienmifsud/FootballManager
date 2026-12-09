import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Clears the cookie a team code once left on a phone (site_auth, from when
// teams had a shared code; httpOnly, so client JS can't remove it) and the
// team chosen, so the next sign-in starts clean. The session itself is ended
// by Auth.js signOut(): the dashboard's Sign out button does both.
export async function POST() {
  const res = NextResponse.json({ ok: true });
  const opts = { path: "/", maxAge: 0, sameSite: "lax" };
  res.cookies.set("site_auth", "", { ...opts, httpOnly: true });
  res.cookies.set("team_slug", "", opts);
  return res;
}
