"use client";
import { useCallback, useEffect, useState } from "react";
import { AuthPage, AuthHeader, AuthFooter } from "@/components/AuthShell";
import ClubApps from "@/components/ClubApps";

// Connect an AI assistant (/connect): the one address to give an assistant,
// how to add it to each, personal tokens for the ones that take a header
// instead of a sign-in (voice agents, bots, scripts), and the person's
// connections with a Disconnect each. Everything comes from, and goes to,
// /api/mcp-tokens.

const when = (iso) => {
  if (!iso) return "never";
  const d = new Date(iso);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane" });
};
const can = (scopes = []) => [
  "see your teams",
  scopes.includes("write") ? "make changes" : null,
  scopes.includes("admin") ? "use your club admin role" : null
].filter(Boolean).join(", ");

function Copy({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="auth-btn soft" style={{ marginTop: 8 }}
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {}); }}>
      {done ? "Copied" : label}
    </button>
  );
}

const send = (url, method, body) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }));

export default function ConnectAI({ mcpUrl, who, clubChat = false }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [made, setMade] = useState(null);
  const [form, setForm] = useState({ name: "", write: false, admin: false, days: 90 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    fetch("/api/mcp-tokens").then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (r.ok) setInfo(d); else setError(d.error || "Couldn't load your connections.");
    }).catch(() => setError("Couldn't load your connections."));
  }, []);
  useEffect(load, [load]);

  const makeToken = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setNote("");
    const r = await send("/api/mcp-tokens", "POST", form);
    setBusy(false);
    if (r.ok) { setMade(r.data); setForm({ name: "", write: false, admin: false, days: 90 }); load(); }
    else setNote(r.data.error || "That didn't work.");
  };
  const disconnect = async (c) => {
    if (!window.confirm(`Disconnect ${c.name}? It will stop working straight away.`)) return;
    const r = await send("/api/mcp-tokens", "DELETE", { id: c.id });
    if (!r.ok) setNote(r.data.error || "That didn't work.");
    load();
  };
  const endAll = async () => {
    if (!window.confirm("End every AI connection on the whole site, for everyone? Each person will need to connect again.")) return;
    const r = await send("/api/mcp-tokens", "DELETE", { all: true });
    setNote(r.ok ? "Every AI connection on the site has been ended." : r.data.error || "That didn't work.");
    load();
  };
  // A change an assistant asked for (lib/mcp/approvals.js): approved, it is
  // made now, as this person; declined, it is dropped.
  const decide = async (a, approve) => {
    if (busy) return;
    setBusy(true); setNote("");
    const r = await send("/api/mcp-approvals", "POST", { id: a.id, approve });
    setBusy(false);
    setNote(r.data.text || r.data.error || (r.ok ? "Done." : "That didn't work."));
    load();
  };
  const connections = info?.connections || [];
  const approvals = info?.approvals || [];

  return (
    <AuthPage>
      <AuthHeader title="Connect an AI assistant" sub={who} />

      {note && <div className="auth-card"><p className="auth-body" role="status">{note}</p></div>}
      {error && <div className="auth-card"><p className="auth-err" role="alert">{error}</p></div>}

      {approvals.length > 0 && (
        <div className="auth-card" id="approve">
          <div className="auth-card-title">Waiting for you</div>
          <p className="auth-help" style={{ marginTop: 0 }}>Your assistant asked to make {approvals.length === 1 ? "this change" : "these changes"}. Nothing happens unless you approve. Read each one: if you didn&apos;t ask for it, decline it.</p>
          {approvals.map((a) => (
            <div key={a.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 12, marginTop: 12 }}>
              <div className="auth-body"><b>{a.summary}</b></div>
              <div className="auth-help" style={{ marginTop: 4 }}>Asked by {a.app} at {new Date(a.createdAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" })}</div>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" className="auth-btn" disabled={busy} onClick={() => decide(a, true)}>Approve</button>
                <button type="button" className="auth-btn soft" disabled={busy} onClick={() => decide(a, false)}>Decline</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="auth-card">
        <div className="auth-card-title">Your address for assistants</div>
        <input className="auth-input code" readOnly value={mcpUrl} aria-label="Address for AI assistants" onFocus={(e) => e.target.select()} />
        <Copy text={mcpUrl} label="Copy the address" />
        <p className="auth-help">An assistant works as you: it sees only what you see here and can change only what you can. Deleting a game, training or player, or changing an email someone signs in with, waits for you to approve it on this page.</p>
      </div>

      <div className="auth-card">
        <div className="auth-card-title">Add it to your assistant</div>
        <div className="auth-body">
          <p><b>Claude</b> (web, desktop or phone): Settings, then Connectors, then Add custom connector. Paste the address, choose Connect, then sign in here and choose Allow. Claude&apos;s voice mode can use it too.</p>
          <p><b>ChatGPT</b>: on chatgpt.com, Settings, then Apps &amp; Connectors (turn on Developer mode under Advanced), then Create. Paste the address and choose OAuth, then sign in here and Allow.</p>
          <p><b>Grok</b> (on grok.com, or grok.com in your phone&apos;s browser): Connectors, then New Connector, then Custom. Paste the address and leave Client ID and Client Secret empty, then sign in here and Allow.</p>
          <p><b>Grok Bot</b> (the Grok Bot app, separate from Grok): ask your Bot &quot;Add the MCP server&quot; and paste the address, then choose Connect on the card it shows (Authorize on a phone). On a computer you can instead open Connect apps, choose Add a custom connector, type a name (Football MGR), choose Remote HTTPS, paste the address as the Server URL and choose Add plugin, then open it and choose Authenticate. Then sign in here and Allow: the page may name Cursor, which runs Grok Bot&apos;s sign-in.</p>
          <p><b>Microsoft Copilot</b> (Teams and Copilot Chat, with a club Microsoft account): open Copilot, then Agents, then FootballMGR, once the club has added it. Choose Sign in when it asks, then Allow here.</p>
          <p><b>VS Code</b> (GitHub Copilot): the Command Palette, then MCP: Add Server, then HTTP. Paste the address, then sign in here and Allow.</p>
          <p style={{ marginBottom: 0 }}><b>Others</b> that add a server by its address (Gemini, Perplexity, Le Chat, Claude Code, Grok Build): paste the address, then sign in here and Allow.</p>
        </div>
      </div>

      {clubChat && (
        <div className="auth-card">
          <div className="auth-card-title">No assistant of your own?</div>
          <p className="auth-body">Ask the club&apos;s: it knows your teams once you sign in to it.</p>
          <a className="auth-btn soft" href="/assistant">Ask the club&apos;s assistant</a>
        </div>
      )}

      <div className="auth-card">
        <div className="auth-card-title">Voice agents, bots and scripts</div>
        <p className="auth-body">Some take a key instead of a sign-in (the xAI and OpenAI APIs, ElevenLabs, Vapi, n8n). Make a personal token for each, and send it as the header <code>Authorization: Bearer &lt;token&gt;</code>.</p>
        {made ? (
          <div style={{ marginTop: 12 }}>
            <span className="auth-label">Your new token for {made.connection.name}</span>
            <input className="auth-input code" readOnly value={made.token} aria-label="Personal token" onFocus={(e) => e.target.select()} />
            <Copy text={made.token} label="Copy the token" />
            <p className="auth-help">Copy it now: it won&apos;t be shown again. Anyone with it can act as you until {when(made.connection.expiresAt)}, so keep it private.</p>
            <button type="button" className="auth-btn soft" onClick={() => setMade(null)}>Done</button>
          </div>
        ) : (
          <form onSubmit={makeToken} style={{ marginTop: 12 }}>
            <label className="auth-label" htmlFor="tok-name">What it's for</label>
            <input id="tok-name" className="auth-input" maxLength={60} placeholder="My voice assistant" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {info?.canWrite && (
              <label className="auth-body" style={{ display: "flex", gap: 10, marginTop: 12 }}>
                <input type="checkbox" checked={form.write} onChange={(e) => setForm({ ...form, write: e.target.checked })} />
                <span>Can make changes you&apos;re allowed to make</span>
              </label>
            )}
            {info?.canAdmin && (
              <label className="auth-body" style={{ display: "flex", gap: 10, marginTop: 8 }}>
                <input type="checkbox" checked={form.admin} onChange={(e) => setForm({ ...form, admin: e.target.checked })} />
                <span>Can use your club admin role</span>
              </label>
            )}
            <label className="auth-label" htmlFor="tok-days" style={{ marginTop: 12 }}>Works for</label>
            <select id="tok-days" className="auth-input" value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })}>
              {(info?.tokenDays || [30, 90, 365]).map((d) => <option key={d} value={d}>{d === 365 ? "A year" : `${d} days`}</option>)}
            </select>
            <button type="submit" className="auth-btn" disabled={busy}>{busy ? "Making…" : "Make a token"}</button>
          </form>
        )}
      </div>

      <div className="auth-card">
        <div className="auth-card-title">Connected</div>
        {!info && !error && <div className="auth-loading">Loading…</div>}
        {info && connections.length === 0 && <p className="auth-body">Nothing yet.</p>}
        {connections.map((c) => (
          <div key={c.id} className="auth-row" style={{ cursor: "default" }}>
            <span className="txt">
              <span className="name">{c.name}</span>
              <span>{c.kind === "personal" ? "Personal token" : "App"} · can {can(c.scopes)}</span>
              <span>Last used {when(c.lastUsedAt)} · ends {when(c.expiresAt)}</span>
            </span>
            <button type="button" className="auth-ghost" style={{ padding: 0 }} onClick={() => disconnect(c)}>Disconnect</button>
          </div>
        ))}
      </div>

      {info?.superAdmin && <ClubApps />}

      {info?.superAdmin && (
        <div className="auth-card">
          <div className="auth-card-title">Every connection on the site</div>
          <p className="auth-body">If a token may have got out, end every AI connection, for everyone, at once.</p>
          <button type="button" className="auth-btn soft" onClick={endAll}>End every AI connection</button>
        </div>
      )}

      <div className="auth-links"><a className="auth-btn soft" href="/">Back to my team</a></div>
      <AuthFooter />
    </AuthPage>
  );
}
