import { SITE_CSS } from "@/components/site/content";
import { FONT_VARIABLES } from "@/components/site/fonts";
import { HIGHLIGHT } from "@/components/site/highlight";
import SignInCard from "@/components/site/SignInCard";
import { showPricing } from "@/lib/publicSite";
import { signInSite, finishAt } from "@/lib/signInSite";

// FootballMGR's sign-in page, in the public site's look: the design canvas's
// two sign-in artboards (design/public-site-2026-12), their markup and classes
// inside .fm-root, with the site's stylesheet and fonts as SitePage.jsx sets
// them. Which artboard an address gets, and where their links go, is
// lib/signInSite.js:
//   www.footballmgr.au, and any address that isn't a club's: Login.dc.html,
//     with the site's header and footer;
//   a club's own address: LoginClub.dc.html, with a slim top bar and footer.
// The card, with the head over it, is the same on both (SignInCard.jsx).
//
// /login shows it (app/login/page.jsx), and so does the home page of someone
// signed in who is on no team (app/page.jsx):
//   screen - "signin": /login. "noteam": signed in, on no team (`email`, and
//            `viewAs` when a super admin is viewing as them). "noteams": a club
//            or super admin (`admin`: "club" or "super") of a club with no teams
//   error  - from /login's ?error= (signInError, lib/signInSite.js)
//   callbackUrl - where to go once signed in (returnTo, lib/signInSite.js)
export default function SignInPage({ host, env = process.env, screen = "signin", error = null, email = "", viewAs = false, admin = null, callbackUrl = "/", mobile = "" }) {
  const site = signInSite({ host, env });
  const club = site.kind === "club" ? site.club : null;
  const priced = showPricing(env);
  return (
    <>
      <link rel="stylesheet" href={SITE_CSS} precedence="fm-site" />
      <div id="top" className={`fm-root ${priced ? "pricing-on" : "pricing-off"} ${FONT_VARIABLES}`} style={HIGHLIGHT}>
        {club ? <SlimHeader to={site.about} /> : <Header home={site.home} />}
        <section className="fm-hero fm-dark fm-stripes fm-si">
          <span className="fm-corner bl" aria-hidden="true" />
          <span className="fm-corner tr" aria-hidden="true" />
          <div className="fm-wrap fm-si-in">
            <SignInCard club={club} clubs={club ? [] : site.clubs} change={site.change} screen={screen} error={error}
              email={email} viewAs={viewAs} admin={admin} callbackUrl={callbackUrl} mobile={mobile} finishAt={finishAt({ host, env })} />
            {club
              ? <p className="fm-si-more">Not on a team yet? Your coach or team manager adds your email to the team.</p>
              : <p className="fm-si-more">Not on FootballMGR yet? Your coach or team manager adds your email to the team. Running a team? <a href={site.home + "#register"}>Register interest</a></p>}
          </div>
        </section>
        {club ? <SlimFooter club={club} /> : <Footer home={site.home} />}
      </div>
    </>
  );
}

// The site's pages for each side of a team, as convert.mjs maps the canvas's
// Club.dc.html … Player.dc.html. The overview is `home`.
const FOR = [["/for/clubs", "Clubs"], ["/for/teams", "Teams"], ["/for/coaches", "Coaches"], ["/for/managers", "Managers"], ["/for/parents", "Parents"], ["/for/players", "Players"]];

// FootballMGR's logo: the mark and the word, as the canvas draws them.
function Logo() {
  return (
    <>
      <svg className="fm-mark" viewBox="0 0 100 100" aria-hidden="true">
        <rect width="100" height="100" fill="#2E7D48" />
        <rect x="20" width="20" height="100" fill="#358952" />
        <rect x="60" width="20" height="100" fill="#358952" />
        <circle cx="50" cy="20" r="9" fill="#FFFFFF" />
        <circle cx="23" cy="42" r="9" fill="#FFFFFF" />
        <circle cx="50" cy="42" r="9" fill="#FFFFFF" />
        <circle cx="77" cy="42" r="9" fill="#FFFFFF" />
        <circle cx="36" cy="64" r="9" fill="#FFFFFF" />
        <circle cx="64" cy="64" r="9" fill="#FFFFFF" />
        <circle cx="50" cy="84" r="9" fill="var(--fm-hi,#F2C43D)" />
      </svg>
      <span className="fm-word">Football<b>MGR</b></span>
    </>
  );
}

// Login.dc.html's header: the site's menu, with Sign in as this page.
function Header({ home }) {
  return (
    <>
      <header className="fm-top">
        <div className="fm-wrap fm-top-in">
          <a className="fm-logo" href={home} aria-label="FootballMGR home"><Logo /></a>
          <nav className="fm-nav" aria-label="Who it's for">
            {FOR.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
            <a href={home + "#plans"}>Pricing</a>
          </nav>
          <div className="fm-top-cta">
            <a className="fm-signin" href="#top" aria-current="page">Sign in</a>
            <a className="fm-btn fm-btn-hi fm-btn-sm" href={home + "#register"}><span className="fm-long">Register interest</span><span className="fm-short">Register</span></a>
          </div>
        </div>
      </header>
      <nav className="fm-subnav" aria-label="Who it's for, by page">
        <a href={home}>Overview</a>
        {FOR.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
      </nav>
    </>
  );
}

function Footer({ home }) {
  return (
    <footer className="fm-foot">
      <div className="fm-wrap fm-foot-in">
        <div className="fm-foot-top">
          <div>
            <div className="fm-logo"><Logo /></div>
            <p>The team app for junior football: the draw, replies, fair minutes and duties in one link.</p>
          </div>
          <nav className="fm-foot-nav" aria-label="Footer">
            <a href={home}>Overview</a>
            {FOR.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
            <a href={home + "#plans"}>Pricing</a>
            <a href="#top">Sign in</a>
          </nav>
        </div>
        <div className="fm-foot-fine">
          <span>Built by a junior coach at Olympic FC, Brisbane.</span>
          <span>© 2026 FootballMGR · footballmgr.au</span>
        </div>
      </div>
      <span className="fm-foot-word" aria-hidden="true">FootballMGR</span>
    </footer>
  );
}

// LoginClub.dc.html's: the logo and "About FootballMGR", no site menu.
function SlimHeader({ to }) {
  return (
    <header className="fm-top fm-top-slim">
      <div className="fm-wrap fm-top-in">
        <a className="fm-logo" href={to} aria-label="FootballMGR"><Logo /></a>
        <div className="fm-top-cta"><a className="fm-signin" href={to}>About FootballMGR</a></div>
      </div>
    </header>
  );
}

function SlimFooter({ club }) {
  return (
    <footer className="fm-foot fm-foot-slim">
      <div className="fm-wrap fm-foot-in">
        <div className="fm-foot-fine">
          <span>{club.name} team hub, on FootballMGR.</span>
          <span>© 2026 FootballMGR · footballmgr.au</span>
        </div>
      </div>
    </footer>
  );
}
