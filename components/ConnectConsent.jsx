import { hatLabel } from "@/lib/hats";
import { AuthPage, AuthHeader, AuthFooter } from "@/components/AuthShell";

// The consent page (app/oauth/authorize): an AI app asks to act for the
// person signed in. A plain form, no script: it posts the person's answer to
// /oauth/authorize/decide with the id of the request it answers
// (lib/mcp/authorize.js). Everything shown is the person's own: who they are
// signed in as (never a super admin's "view as"), the teams and roles the app
// will act with, and what it may change.
//
// `app`: { name, verifiedHost, note, club } — verifiedHost is set when the app is
// known by an address it publishes (a metadata document), so its name came
// from there; `club` when the club's super admin set it up on /connect
// (lib/mcp/clubApps.js); a self-registered app's name is only what it said,
// and the page says so. `note`: a line for a well-known app whose name
// alone would puzzle (Grok Bot most likely signs in as Cursor;
// lib/mcp/knownClients.js).
// `write`: whether "Make changes" starts ticked (the app asked for it).
// `canAdmin`: the person runs a club. "Use your club admin role" starts
// unticked, unless the club role is all they have (no team of their own):
// without it the app would have nothing to see, so it starts ticked and the
// page says why.
export function ConsentPage({ id, app, place, who, teams = [], write = true, canAdmin = false }) {
  const clubOnly = canAdmin && teams.length === 0;
  const name = app.name || "An AI app";
  return (
    <AuthPage>
      <AuthHeader title={<>Connect {name}?</>} sub={who} />
      <form method="post" action="/oauth/authorize/decide" className="auth-card">
        <input type="hidden" name="id" value={id} />
        <div className="auth-card-title">{name} wants to use Football MGR for you</div>
        <p className="auth-body">
          It will see what you see here, and act with the roles below. Your answers go back to <b>{place}</b>.
        </p>
        {app.club
          ? <p className="auth-help">Your club set this app up for everyone to use.</p>
          : app.verifiedHost
          ? <p className="auth-help">This app is published at {app.verifiedHost}.{app.note ? <> {app.note}</> : null}</p>
          : <p className="auth-help">Football MGR can&apos;t check this app&apos;s name. Only allow it if you&apos;ve just asked {name} to connect to Football MGR.</p>}
        {teams.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <span className="auth-label">Teams</span>
            <ul className="auth-body" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {teams.map((t) => <li key={t.teamSlug}>{t.teamName}: {(t.hats || []).map(hatLabel).join(", ")}</li>)}
            </ul>
          </div>
        )}
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <label className="auth-body" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <input type="checkbox" defaultChecked disabled style={{ marginTop: 3 }} />
            <span>See your teams: games, training, the squad and replies, as you can on the site</span>
          </label>
          <label className="auth-body" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <input type="checkbox" name="write" value="1" defaultChecked={write} style={{ marginTop: 3 }} />
            <span>Make changes you&apos;re allowed to make: replies and duties, and for coaches the games, training and squad</span>
          </label>
          {canAdmin && (
            <label className="auth-body" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <input type="checkbox" name="admin" value="1" defaultChecked={clubOnly} style={{ marginTop: 3 }} />
              <span>Use your club admin role: every team in the club, not only your own</span>
            </label>
          )}
          {clubOnly && <p className="auth-help" style={{ margin: 0 }}>You have no team of your own, so without your club admin role it would have nothing to see.</p>}
        </div>
        <p className="auth-help">Removing someone, deleting anything, or changing who can sign in always waits for you to approve it here on the site.</p>
        <button className="auth-btn" type="submit" name="decision" value="allow">Allow</button>
        <button className="auth-btn soft" type="submit" name="decision" value="deny">Cancel</button>
        <p className="auth-help">You can disconnect it any time on <a href="/connect">Connect an AI assistant</a>. It never sees anything you couldn&apos;t see on the site yourself.</p>
      </form>
      <AuthFooter />
    </AuthPage>
  );
}

// When the request can't go on: the app is unknown, or the page ran out.
export function ConsentProblem({ text }) {
  return (
    <AuthPage>
      <AuthHeader title="Can't connect" />
      <div className="auth-card">
        <p className="auth-body">{text}</p>
        <div className="auth-links"><a className="auth-btn soft" href="/">Go to my team</a></div>
      </div>
      <AuthFooter />
    </AuthPage>
  );
}
