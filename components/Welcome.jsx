import { CalendarDays, CircleCheck, ClipboardList, CalendarPlus, MessageCircleQuestion, Smartphone, ChevronRight } from "lucide-react";
import { AuthPage } from "@/components/AuthShell";
import { CLUBS } from "@/lib/clubs";
import { SITE_DOMAIN } from "@/lib/siteIdentity";
import { FM_MARK } from "@/lib/fmMark";

// FootballMGR's page about the service: "/" at www.footballmgr.au (app/page.jsx,
// isMainSite in lib/siteIdentity.js) and /welcome on any address, which is where
// to try it on a development site. Open to anyone (lib/access.js): it shows no
// team's data. **Sign in** goes to this address's own /login. Wherever sign-in
// starts, it finishes at the club's address (AUTH_URL), and the person lands in
// their team there. A club's row goes straight to its hub, for anyone already
// signed in there.
//
// The sign-in pages' shell and classes (components/AuthShell.jsx), with a few of
// its own below, in the same tokens.

const WELCOME_CSS = `
.wel-mark{width:84px;height:84px;border-radius:20px;background:#15171A;display:flex;align-items:center;justify-content:center;}
.wel-mark svg{display:block;}
.auth-head h1.auth-title{margin:8px 0 0;}
.wel-intro{font-size:15px;line-height:1.5;}
.wel-section{margin:8px 4px -4px;}
.wel-list{padding:4px 16px;}
.wel-feat{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-bottom:1px solid var(--line);}
.wel-feat:last-child{border-bottom:none;}
.wel-ic{width:32px;height:32px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;
  background:var(--red-tint);color:var(--pitch);}
.wel-ic.green{background:var(--green-tint);color:var(--green-strong);}
.wel-ic.amber{background:#FFF1DA;color:#B3760A;}
.wel-ic.blue{background:var(--blue-tint);color:var(--blue-strong);}
.wel-ic.soft{background:var(--soft);color:var(--muted);}
.wel-text b{display:block;font-size:14px;font-weight:800;}
.wel-text span{display:block;font-size:13px;color:var(--muted);margin-top:2px;line-height:1.45;}
.wel-club .txt b{font-size:15px;color:var(--ink);}
.wel-club{text-decoration:none;}
.wel-crest{width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0;}
`;

const FEATURES = [
  { icon: CalendarDays, tint: "", title: "Fixtures and results", text: "Every game and score, kept up to date from the competition's draw, with the ground and directions." },
  { icon: CircleCheck, tint: "green", title: "In or out", text: "Families reply for each game with a tap, so the coach knows who's coming." },
  { icon: ClipboardList, tint: "amber", title: "Duties", text: "Who's on which job each week, from the coach." },
  { icon: CalendarPlus, tint: "blue", title: "Your own calendar", text: "Subscribe once from Google, Outlook or Apple Calendar, and changes follow." },
  { icon: MessageCircleQuestion, tint: "", title: "Ask", text: "Questions about the season, answered from the club's documents and the latest fixtures." },
  { icon: Smartphone, tint: "soft", title: "On your phone", text: "Add it to your home screen and it opens like an app. Nothing to download." }
];

// Each club with a site of its own: <site>.footballmgr.au, named as that site
// names itself (lib/siteIdentity.js).
export const CLUB_SITES = CLUBS.filter((c) => c.site).map((c) => ({
  key: c.key, name: c.name + " Team Hub", crest: c.crest, address: c.site + "." + SITE_DOMAIN
}));

function Mark() {
  const tall = 30;
  return (
    <div className="wel-mark" aria-hidden="true">
      <svg width={Math.round(tall * FM_MARK.width / FM_MARK.height)} height={tall} viewBox={`0 0 ${FM_MARK.width} ${FM_MARK.height}`}>
        <path d={FM_MARK.d} fill="#FFFFFF" />
      </svg>
    </div>
  );
}

export default function Welcome() {
  return (
    <AuthPage>
      <style>{WELCOME_CSS}</style>
      <div className="auth-head">
        <Mark />
        <h1 className="auth-title">FootballMGR</h1>
        <div className="auth-sub">The team hub for community football clubs</div>
      </div>

      <div className="auth-card">
        <div className="wel-intro">Fixtures, results, training and duties for every team in the club, in one place. Families reply in or out for each game, and coaches see who&apos;s coming.</div>
        <div className="auth-links"><a className="auth-btn" href="/login">Sign in</a></div>
        <div className="auth-help">No password: sign in with Google, Microsoft or a link sent to your email.</div>
      </div>

      <h2 className="auth-label wel-section">What&apos;s in it</h2>
      <div className="auth-card wel-list">
        {FEATURES.map(({ icon: Icon, tint, title, text }) => (
          <div className="wel-feat" key={title}>
            <span className={"wel-ic " + tint} aria-hidden="true"><Icon size={18} strokeWidth={2.2} /></span>
            <div className="wel-text"><b>{title}</b><span>{text}</span></div>
          </div>
        ))}
      </div>

      {CLUB_SITES.length > 0 && (<>
        <h2 className="auth-label wel-section">Clubs</h2>
        <div className="auth-card wel-list">
          {CLUB_SITES.map((club) => (
            <a className="auth-row wel-club" key={club.key} href={"https://" + club.address + "/"}>
              <img className="wel-crest" src={club.crest} alt="" />
              <span className="txt"><b>{club.name}</b><span>{club.address}</span></span>
              <ChevronRight className="chev" size={18} aria-hidden="true" />
            </a>
          ))}
        </div>
      </>)}

      <div className="auth-foot">FootballMGR · {SITE_DOMAIN}</div>
    </AuthPage>
  );
}
