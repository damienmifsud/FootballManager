import { headers } from "next/headers";
import DevBanner from "@/components/DevBanner";
import { siteIdentity, hostFrom, metadataFor, PAPER } from "@/lib/siteIdentity";

// The title, and the name and icon a phone gives the site on its home screen,
// follow the site: a club's own address carries the club's (lib/siteIdentity.js).
// So they are worked out for each request, from the address it was made to.
export async function generateMetadata() {
  return metadataFor(siteIdentity({ host: hostFrom(await headers()) }));
}

// The same viewport the page always had (viewport-fit=cover: it runs to the
// edges of an iPhone's screen), and the page ground as the theme colour.
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: PAPER };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: PAPER }}><DevBanner />{children}</body>
    </html>
  );
}
