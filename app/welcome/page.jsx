import { headers } from "next/headers";
import SitePage from "@/components/site/SitePage";
import { hostFrom } from "@/lib/siteIdentity";
import { OVERVIEW, metadataForPage } from "@/lib/publicSite";

// The public site's overview, on any address and open to anyone
// (lib/access.js). At www.footballmgr.au it is also "/" (app/page.jsx), which
// is the address it is indexed at; this is where a development site shows it.
export async function generateMetadata() {
  return metadataForPage(OVERVIEW, { host: hostFrom(await headers()) });
}

export default async function WelcomePage() {
  return <SitePage page={OVERVIEW} host={hostFrom(await headers())} />;
}
