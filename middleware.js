import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { decideAccess, hasBearer } from "@/lib/access";
import { isMainSite, hostFrom } from "@/lib/siteIdentity";

const { auth } = NextAuth(authConfig);
const BACK_AFTER_SIGN_IN = ["/connect", "/assistant"];

export default auth((req) => {
  const { pathname } = req.nextUrl;

  const action = decideAccess({
    pathname,
    authed: !!req.auth, // signed in via Google / Microsoft / Apple / magic-link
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
