import { headers } from "next/headers";
import SignInPage from "@/components/site/SignInPage";
import { hostFrom } from "@/lib/siteIdentity";
import { signInSite, signInError, returnTo } from "@/lib/signInSite";
import { normaliseMobile, showMobile } from "@/lib/mobile";

// Sign in, in the public site's look (components/site/SignInPage.jsx): the
// canvas's "Sign in" at www.footballmgr.au and any address that isn't a
// club's, and its club version at a club's own address (lib/signInSite.js).
// Open to anyone (PUBLIC_PATHS, lib/access.js). Auth.js sends a sign-in that
// went wrong back here with ?error= (auth.config.js pages). After sign-in,
// ?callbackUrl= (a path on this site, returnTo) when it names one, else
// app/page.jsx routes to My teams when the account has a choice to make, else
// straight into the team.
export async function generateMetadata() {
  return { title: signInSite({ host: hostFrom(await headers()) }).title };
}

export default async function LoginPage({ searchParams }) {
  const host = hostFrom(await headers());
  const { error, callbackUrl, mobile } = (await searchParams) || {};
  // ?mobile= is a number typed at another of the site's addresses, brought
  // here, where sign-in finishes, to be sent its code (SignInCard.jsx).
  return <SignInPage host={host} error={signInError(error)} callbackUrl={returnTo(callbackUrl)} mobile={showMobile(normaliseMobile(Array.isArray(mobile) ? mobile[0] : mobile) || "")} />;
}
