import { headers, cookies } from "next/headers";
import DevBanner from "@/components/DevBanner";
import { ClubProvider } from "@/components/ClubContext";
import { siteIdentity, hostFrom, metadataFor, PAPER } from "@/lib/siteIdentity";
import { THEME_COOKIE, themeKey, pageThemeCss } from "@/lib/clubTheme";
import { clubByKey } from "@/lib/clubs";
import { clubEntry } from "@/lib/clubDirectory";

// The title, and the name and icon a phone gives the site on its home screen,
// follow the site: a club's own address carries the club's (lib/siteIdentity.js).
// So they are worked out for each request, from the address it was made to.
export async function generateMetadata() {
  return metadataFor(siteIdentity({ host: hostFrom(await headers()) }));
}

// The same viewport the page always had (viewport-fit=cover: it runs to the
// edges of an iPhone's screen), and the page ground as the theme colour.
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: PAPER };

// The club whose colours the pages wear (lib/clubTheme.js): a club's own
// address decides; elsewhere, the club of the team this browser last opened.
// The dashboard draws its own team's colours over these.
async function pageClub() {
  const id = siteIdentity({ host: hostFrom(await headers()) });
  const key = themeKey(id.kind === "club" ? id.key : (await cookies()).get(THEME_COOKIE)?.value);
  if (!key) return null;
  const c = clubByKey(key) || clubEntry(key);
  return { key, name: c?.name || "", crest: c?.crest || "" };
}

export default async function RootLayout({ children }) {
  const club = await pageClub();
  const css = club ? pageThemeCss(club.key) : "";
  return (
    <html lang="en">
      <body style={{ margin: 0, background: PAPER }}>
        {css && <style>{css}</style>}
        <DevBanner /><ClubProvider club={club}>{children}</ClubProvider>
      </body>
    </html>
  );
}
