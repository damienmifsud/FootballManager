import { headers } from "next/headers";
import { notFound } from "next/navigation";
import SitePage from "@/components/site/SitePage";
import { hostFrom } from "@/lib/siteIdentity";
import { pageFor, metadataForPage } from "@/lib/publicSite";

// The public site's page for one side of a team: /for/clubs, /for/teams,
// /for/coaches, /for/managers, /for/parents and /for/players (lib/publicSite.js).
// Open to anyone (lib/access.js). Any other /for/... is not found.
// (Not /teams: that is the app's My teams page.)
export async function generateMetadata({ params }) {
  const page = pageFor((await params).who);
  return page ? metadataForPage(page, { host: hostFrom(await headers()) }) : {};
}

export default async function ForPage({ params }) {
  const page = pageFor((await params).who);
  if (!page) notFound();
  return <SitePage page={page} host={hostFrom(await headers())} />;
}
