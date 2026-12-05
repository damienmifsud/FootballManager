import { headers } from "next/headers";
import { siteIdentity, hostFrom, manifestFor } from "@/lib/siteIdentity";

// The web app manifest, served at /manifest.webmanifest: what a phone reads to
// put the site on its home screen. The name follows the site, so it is built
// for each request from the address it was asked at (lib/siteIdentity.js).
// The sign-in gate lets it through signed out (PUBLIC_PATHS, lib/access.js).
export default async function manifest() {
  return manifestFor(siteIdentity({ host: hostFrom(await headers()) }));
}
