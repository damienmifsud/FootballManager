// The club a signed-in club admin runs (lib/clubTheme.js adminClubKey), read
// from the site's teams. Server only.
import { getTeams } from "@/lib/teams";
import { getData } from "@/lib/store";
import { membershipsForEmail } from "@/lib/directory";
import { adminClubKey } from "@/lib/clubTheme";

export async function adminClubFor(email) {
  try {
    const [{ memberships }, registry] = await Promise.all([membershipsForEmail(email), getTeams()]);
    const teams = await Promise.all(registry.map(async (t) => {
      const doc = await Promise.resolve(getData(t.slug)).catch(() => null);
      return { slug: t.slug, team: { name: doc?.team?.name || t.name, club: doc?.team?.club ?? t.club } };
    }));
    return adminClubKey(memberships, teams);
  } catch { return null; }
}
