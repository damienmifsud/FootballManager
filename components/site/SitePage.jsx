import { SiteState } from "@/components/site/useSiteState";
import { SITE_CSS } from "@/components/site/content";
import { FONT_VARIABLES } from "@/components/site/fonts";
import { showPricing, overviewPath } from "@/lib/publicSite";
import Overview from "@/components/site/pages/Overview";
import Clubs from "@/components/site/pages/Clubs";
import Teams from "@/components/site/pages/Teams";
import Coaches from "@/components/site/pages/Coaches";
import Managers from "@/components/site/pages/Managers";
import Parents from "@/components/site/pages/Parents";
import Players from "@/components/site/pages/Players";

const BODIES = { overview: Overview, clubs: Clubs, teams: Teams, coaches: Coaches, managers: Managers, parents: Parents, players: Players };

// The canvas's highlight, gold (its "highlight" setting, left at its default).
const HIGHLIGHT = { "--fm-hi": "#F2C43D", "--fm-hi-ink": "#10201A" };

// A page of FootballMGR's public site (lib/publicSite.js): the canvas's
// .fm-root around the page's own markup (components/site/pages), with its
// stylesheet and fonts, and the page's state (SiteState: its form, its Ask
// questions, its kit picker), which its phones share. Open to anyone (PUBLIC_PATHS, lib/access.js): no
// team's data, only the demo data the canvas's phones carry.
//
// `host` is the address asked for: it says where the overview is, for the
// links back to it. Prices show only with SHOW_PRICING=1 in `env`.
export default function SitePage({ page, host, env = process.env }) {
  const Body = BODIES[page.key];
  const priced = showPricing(env);
  return (
    <>
      <link rel="stylesheet" href={SITE_CSS} precedence="fm-site" />
      <div id="top" className={`fm-root ${priced ? "pricing-on" : "pricing-off"} ${FONT_VARIABLES}`} style={HIGHLIGHT}>
        <SiteState form={page.form} page={page.key}>
          <Body priced={priced} home={overviewPath(host)} />
        </SiteState>
      </div>
    </>
  );
}
