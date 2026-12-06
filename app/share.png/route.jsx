import { ImageResponse } from "next/og";

// The picture an app shows when a link to the public site is shared
// (lib/publicSite.js, openGraph): the logo tile, FootballMGR's mark (the
// canvas's Brand artboard, "App icon and header"), on the night green the
// site's dark bands sit on. 1200 x 630, the size those apps ask for. Drawn
// from shapes alone, so nothing is fetched to draw it. Open to anyone
// (lib/access.js).
const NIGHT = "#0A2A1B";
const TILE = 300;

// The mark: a pitch of mown stripes and a lineup of seven, the keeper in gold.
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${TILE}" height="${TILE}">` +
  `<rect width="100" height="100" fill="#2E7D48"/><rect x="20" width="20" height="100" fill="#358952"/><rect x="60" width="20" height="100" fill="#358952"/>` +
  [[50, 20], [23, 42], [50, 42], [77, 42], [36, 64], [64, 64]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#FFFFFF"/>`).join("") +
  `<circle cx="50" cy="84" r="9" fill="#F2C43D"/></svg>`;

export async function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: NIGHT }}>
        <img src={"data:image/svg+xml;base64," + Buffer.from(MARK).toString("base64")} width={TILE} height={TILE}
          style={{ borderRadius: 66, boxShadow: "0 24px 50px -18px rgba(6,20,13,.5)" }} alt="" />
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=86400" } }
  );
}
