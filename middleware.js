import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { decideAccess, legacyPasswords, hasBearer } from "@/lib/access";
import { storedPasswords } from "@/lib/edgeTeams";
import { isMainSite, hostFrom } from "@/lib/siteIdentity";

const { auth } = NextAuth(authConfig);
const AUTH_ON = !!process.env.AUTH_SECRET;
const BACK_AFTER_SIGN_IN = ["/connect", "/assistant"];

export default auth(async (req) => {
  const { pathname } = req.nextUrl;

  let cookie = req.cookies.get("site_auth")?.value || "";
  try { cookie = decodeURIComponent(cookie); } catch {}

  // Valid team codes come from the env AND from wizard-created teams; only
  // reach for the stored list (a cached Upstash read) when the env list
  // doesn't already settle it.
  let passwords = legacyPasswords();
  if (!AUTH_ON && cookie && !passwords.includes(cookie)) {
    passwords = [...passwords, ...(await storedPasswords())];
  }

  const action = decideAccess({
    pathname,
    authOn: AUTH_ON,
    authed: !!req.auth, // signed in via Google / Microsoft / magic-link
    cookie,
    passwords,
    // A scheduled job's key goes to the route to be checked (lib/access.js KEYED_PATHS).
    bearer: hasBearer(req.headers.get("authorization")),
    // From the request's own headers: Auth.js has already swapped the address
    // in req.nextUrl for AUTH_URL's, so it can't say which site was asked for.
    mainSite: isMainSite(hostFrom(req.headers))
  });

  if (action === "allow") return NextResponse.next();
  if (action === "unauthorized") {
    return new NextResponse(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "content-type": "application/json" } });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  // A page that wants the person back once they have signed in says where
  // (/login honours only the ones lib/signInSite.js returnTo lists): /connect
  // and /assistant, which people open from a link while signed out.
  if (BACK_AFTER_SIGN_IN.includes(pathname)) url.search = "?callbackUrl=" + encodeURIComponent(pathname + req.nextUrl.search);
  return NextResponse.redirect(url);
});

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
