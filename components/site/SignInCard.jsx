"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import Icon from "@/components/site/Icon";
import { signOutClean } from "@/lib/signOut";

// The sign-in card and the head over it (SignInPage.jsx), as the design canvas
// draws them in Login.dc.html and LoginClub.dc.html: the same markup, classes
// and words. Both addresses share it, so the sign-in logic is here only:
//  - account mode: whatever /api/auth/providers reports. Google and Microsoft
//    when they're set up, and the email link, then "Check your email";
//  - team-code mode, when no sign-in providers are set: the shared team code,
//    posted to /api/login (the words are the app's, not the canvas's);
//  - ?error=: "That link has expired" for a sign-in link used or out of date
//    (`error` "expired"), whose "Send a new link" returns to the form; for any
//    other ("failed"), the form with one line over its button;
//  - signed in but on no team (`screen` "noteam"): "No team for this email",
//    with Sign out, or a super admin's view-as words. "noteams": a club or super
//    admin of a club with no teams yet, sent to club admin.
// `club` is the club whose card it is, fixed on its own address. On www, one
// can be picked from `clubs` ("Your club"), which brands the card the same way
// until "Change club". Picking changes only the look: sign-in still finishes
// at AUTH_URL's address (lib/authCookies.js).
// Each word the canvas fills in (the club's name and address, the help line's
// club, the email) sits in a <span> of its own, as the canvas draws it. The
// canvas's stylesheet styles some of those spans: `.fm-si-club-t span` sets
// the club's name and address on the card at 15px, as the canvas shows them.

const looksLikeEmail = (s) => /\S+@\S+/.test(String(s || "").trim());

export const FAILED = "That sign-in didn't work. Try again.";

// The address without Auth.js's ?error=, once the card has dealt with it, so
// that coming back to the page shows the form.
function dropError() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("error")) return;
  url.searchParams.delete("error");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

// The canvas's person, on "No team for this email".
function Person() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

// `callbackUrl` is where a sign-in finishes: "/" unless /login was asked to
// come back somewhere (an AI assistant's consent page, app/oauth/authorize).
export default function SignInCard({ club: own = null, clubs = [], change = "/login", screen = "signin", error = null, email: who = "", viewAs = false, admin = null, callbackUrl = "/" }) {
  const signingIn = screen === "signin";
  const [providers, setProviders] = useState(null);
  const [email, setEmail] = useState("");
  const [view, setView] = useState(error === "expired" ? "expired" : "form");
  const [failed, setFailed] = useState(error === "failed");
  const [picked, setPicked] = useState("");
  const [open, setOpen] = useState(false);
  // team-code mode
  const [pw, setPw] = useState(""); const [err, setErr] = useState(false); const [busy, setBusy] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!signingIn) return;
    fetch("/api/auth/providers").then((r) => (r.ok ? r.json() : null)).then((p) => setProviders(p || {})).catch(() => setProviders({}));
  }, [signingIn]);

  const club = own || clubs.find((c) => c.key === picked) || null;
  const pick = (key) => { setPicked(key); setOpen(false); };

  const legacyLogin = async () => {
    if (!pw || busy) return; setBusy(true); setErr(false);
    try {
      const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
      if (res.ok) { router.push(callbackUrl); router.refresh(); } else { setErr(true); setBusy(false); }
    } catch { setErr(true); setBusy(false); }
  };

  const sendLink = () => {
    if (!looksLikeEmail(email)) return;
    signIn("resend", { email: email.trim(), callbackUrl, redirect: false });
    if (failed) { setFailed(false); dropError(); }
    setView("sent");
  };
  const newLink = () => { dropError(); setView("form"); };

  const has = (id) => !!(providers && providers[id]);
  const loading = providers === null;
  const accounts = !loading && Object.keys(providers).length > 0;
  const codeOnly = !loading && !accounts;
  const sso = has("google") || has("microsoft-entra-id");
  const magic = has("resend");
  const ready = looksLikeEmail(email);
  const failedLine = failed && <p className="fm-err" role="alert">{FAILED}</p>;

  return (
    <>
      <div className="fm-si-head">
        <div className="fm-eyebrow"><i />Already on a team?</div>
        <h1 className="fm-h1 l">{club ? <>Sign in to <em><span>{club.name}</span>.</em></> : <>Sign in to <em>your team.</em></>}</h1>
        <p className="fm-sub">Everyone on the team signs in here: families, players and coaches. There&apos;s no password to remember.</p>
      </div>
      <div className={`fm-form fm-si-card ${club ? "club-on" : "club-off"}`} style={{ "--club": club ? club.colour || "var(--fm-deep)" : "transparent" }}>
        {club && (
          <div className="fm-si-club">
            <img src={club.crest} alt="" />
            <div className="fm-si-club-t"><b><span>{club.name}</span></b><span>Team hub</span><small><span>{club.address}</span></small></div>
            {own
              ? <a className="fm-si-change" href={change}>Not {club.name}?</a>
              : <button type="button" className="fm-si-change" onClick={() => pick("")}>Change club</button>}
          </div>
        )}

        {signingIn && view === "form" && (<>
          {!club && clubs.length > 0 && !codeOnly && (<>
            <div className="fm-si-label">Your club</div>
            <button type="button" className="fm-si-pick" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span>Choose your club (optional)</span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {open && (
              <div className="fm-si-list">
                {clubs.map((c) => (
                  <button key={c.key} type="button" className="fm-si-opt" onClick={() => pick(c.key)}>
                    <img src={c.crest} alt="" />
                    <span><b>{c.name}</b><small>{c.address}</small></span>
                  </button>
                ))}
                <p className="fm-si-none">Club not here? It may not be on FootballMGR yet. Sign in below with your email.</p>
              </div>
            )}
            <div className="fm-si-gap" />
          </>)}

          {loading && <p className="fm-form-fine">Loading…</p>}

          {accounts && (<>
            {sso && (
              <div className="fm-si-sso">
                {has("google") && <button type="button" className="fm-btn fm-btn-out fm-btn-block" onClick={() => signIn("google", { callbackUrl })}>Continue with Google</button>}
                {has("microsoft-entra-id") && <button type="button" className="fm-btn fm-btn-out fm-btn-block" onClick={() => signIn("microsoft-entra-id", { callbackUrl })}>Continue with Microsoft</button>}
              </div>
            )}
            {sso && magic && <div className="fm-si-or" aria-hidden="true">or</div>}
            {magic ? (<>
              <label className="fm-field"><span>Your email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendLink()} placeholder="you@example.com" autoComplete="email" inputMode="email" /></label>
              {failedLine}
              <button type="button" className={`fm-btn fm-btn-hi fm-btn-block fm-si-send ${ready ? "ready" : "wait"}`} onClick={sendLink} disabled={!ready}>Email me a sign-in link</button>
              <p className="fm-form-fine">No password. Use the email <span>{club ? club.name : "the club or coach"}</span> has for you, and we&apos;ll send a link that signs you in on this phone.</p>
            </>) : failedLine}
          </>)}

          {codeOnly && (<>
            <label className="fm-field"><span>Team code</span><input type="password" autoFocus autoComplete="current-password" placeholder="The code from your coach"
              value={pw} onChange={(e) => { setPw(e.target.value); setErr(false); }} onKeyDown={(e) => e.key === "Enter" && legacyLogin()} /></label>
            {err ? <p className="fm-err" role="alert">Wrong code — check with your coach.</p> : failedLine}
            <button type="button" className={`fm-btn fm-btn-hi fm-btn-block fm-si-send ${busy ? "wait" : "ready"}`} onClick={legacyLogin} disabled={busy}>{busy ? "Signing in…" : "Let me in"}</button>
            <p className="fm-form-fine">Everyone on the team uses the same code. Ask in the WhatsApp group if you don&apos;t have it.</p>
          </>)}
        </>)}

        {signingIn && view === "sent" && (
          <div className="fm-done" role="status">
            <span className="fm-num gk" aria-hidden="true"><Icon name="check" size={28} /></span>
            <b>Check your email</b>
            <p>We sent a sign-in link to <span className="fm-si-mail"><span>{email.trim()}</span></span>. It signs you in on this phone.</p>
            <button type="button" className="fm-btn fm-btn-out" onClick={() => setView("form")}>Use a different email</button>
          </div>
        )}

        {signingIn && view === "expired" && (
          <div className="fm-done" role="alert">
            <span className="fm-num" aria-hidden="true"><Icon name="clock" size={28} /></span>
            <b>That link has expired</b>
            <p>Each sign-in link works once, and only for a limited time. Send yourself a new one.</p>
            <button type="button" className="fm-btn fm-btn-hi fm-btn-block fm-si-send ready" onClick={newLink}>Send a new link</button>
          </div>
        )}

        {screen === "noteam" && (
          <div className="fm-done" role="status">
            <span className="fm-num" aria-hidden="true"><Person /></span>
            <b>No team for this email</b>
            {viewAs
              ? <p>You&apos;re viewing as <span className="fm-si-mail">{who}</span>, who has no team access. Head back to <a href="/admin" style={{ color: "var(--fm-ink)", fontWeight: 800 }}>/admin</a> to exit view-as.</p>
              : <p><span className="fm-si-mail"><span>{who}</span></span> isn&apos;t on a team{club && <span>{" at " + club.name}</span>} yet. Ask your coach to add it to your child&apos;s record, or to your own if you play, then sign in again.</p>}
            {viewAs
              ? <a className="fm-btn fm-btn-out" href="/admin">Back to club admin</a>
              : <button type="button" className="fm-btn fm-btn-out" onClick={() => signOutClean()}>Sign out</button>}
          </div>
        )}

        {screen === "noteams" && (
          <div className="fm-done" role="status">
            <span className="fm-num" aria-hidden="true"><Person /></span>
            <b>No teams yet</b>
            <p>{admin === "super" ? "You're the club's super admin." : "You're a club admin."} Create the first team to get started.</p>
            <a className="fm-btn fm-btn-hi fm-btn-block fm-si-send ready" href="/admin">Open club admin</a>
          </div>
        )}
      </div>
    </>
  );
}
