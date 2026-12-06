"use client";
import { useCallback, useEffect, useState } from "react";

// /connect's "Apps for the club" card, for the super admin only: sign-in apps
// for a service the whole club uses (lib/mcp/clubApps.js), which never run
// out. Each gives the id and secret a Microsoft setup asks for. Everything
// comes from, and goes to, /api/mcp-apps.

// Where each Microsoft setup sends its sign-ins back to (README, "Microsoft
// Copilot and Copilot Studio"). Copilot Studio shows its tool's own address
// only after the tool is saved, so that one starts empty.
const STARTS = [
  { label: "Microsoft Copilot (Teams, Copilot Chat)", name: "Microsoft Copilot", redirectUris: "https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect", pkceOptional: false },
  { label: "Copilot Studio tool", name: "Copilot Studio", redirectUris: "", pkceOptional: true },
  { label: "Copilot Studio chat sign-in", name: "Copilot Studio chat", redirectUris: "https://token.botframework.com/.auth/web/redirect", pkceOptional: true }
];
const EMPTY = { name: "", redirectUris: "", pkceOptional: false };

const send = (method, body) => fetch("/api/mcp-apps", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }));
const lines = (uris) => (uris || []).join("\n");

function Field({ label, value }) {
  return (
    <div style={{ marginTop: 8 }}>
      <span className="auth-label">{label}</span>
      <input className="auth-input code" readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} />
    </div>
  );
}

function AppForm({ id, start, onSave, onCancel, busy, saveLabel }) {
  const [f, setF] = useState(start);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }} style={{ marginTop: 8 }}>
      <label className="auth-label" htmlFor={`${id}-name`}>Name, as people see it when they connect</label>
      <input id={`${id}-name`} className="auth-input" maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <label className="auth-label" htmlFor={`${id}-uris`} style={{ marginTop: 8 }}>Return addresses, one a line (up to 5)</label>
      <textarea id={`${id}-uris`} className="auth-input code" rows={3} value={f.redirectUris} onChange={(e) => setF({ ...f, redirectUris: e.target.value })} placeholder="https://…" />
      <label className="auth-body" style={{ display: "flex", gap: 10, marginTop: 8 }}>
        <input type="checkbox" checked={f.pkceOptional} onChange={(e) => setF({ ...f, pkceOptional: e.target.checked })} />
        <span>May sign in without PKCE (Copilot Studio). Its secret is still needed.</span>
      </label>
      <button type="submit" className="auth-btn" disabled={busy}>{busy ? "Saving…" : saveLabel}</button>
      <button type="button" className="auth-btn soft" onClick={onCancel}>Cancel</button>
    </form>
  );
}

export default function ClubApps() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(null);
  const [editing, setEditing] = useState(null);
  const [secret, setSecret] = useState(null);

  const load = useCallback(() => {
    fetch("/api/mcp-apps").then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (r.ok) setInfo(d); else setError(d.error || "Couldn't load the club's apps.");
    }).catch(() => setError("Couldn't load the club's apps."));
  }, []);
  useEffect(load, [load]);

  const run = async (method, body, after) => {
    if (busy) return;
    setBusy(true); setNote("");
    const r = await send(method, body);
    setBusy(false);
    if (!r.ok) { setNote(r.data.error || "That didn't work."); return; }
    after?.(r.data);
    load();
  };
  const create = (f) => run("POST", f, (d) => { setSecret({ app: d.app, secret: d.secret }); setAdding(null); });
  const save = (app, f) => run("PATCH", { clientId: app.clientId, ...f }, () => { setEditing(null); setNote(`Saved ${f.name}.`); });
  const newSecret = (app) => {
    if (!window.confirm(`Make a new secret for ${app.name}? The old one stops working straight away, so the Microsoft setup needs the new one.`)) return;
    run("POST", { clientId: app.clientId, newSecret: true }, (d) => setSecret({ app: d.app, secret: d.secret }));
  };
  const remove = (app) => {
    if (!window.confirm(`Remove ${app.name}? Nobody can sign in through it again, and its connections stop within a day.`)) return;
    run("DELETE", { clientId: app.clientId }, () => setNote(`Removed ${app.name}.`));
  };
  const e = info?.endpoints;

  return (
    <div className="auth-card">
      <div className="auth-card-title">Apps for the club</div>
      <p className="auth-body">For Microsoft Copilot or a Copilot Studio agent everyone at the club uses. An app here never runs out. Each person still signs in as themselves and sees only what they see on the site.</p>
      {note && <p className="auth-body" role="status">{note}</p>}
      {error && <p className="auth-err" role="alert">{error}</p>}

      {secret && (
        <div style={{ marginTop: 12 }}>
          <span className="auth-label">{secret.app.name}</span>
          <Field label="Client ID" value={secret.app.clientId} />
          <Field label="Client secret" value={secret.secret} />
          <p className="auth-help">Copy the secret into the Microsoft setup now: it won&apos;t be shown again.</p>
          <button type="button" className="auth-btn soft" onClick={() => setSecret(null)}>Done</button>
        </div>
      )}

      {e && (
        <details style={{ marginTop: 12 }}>
          <summary className="auth-body">The addresses a Microsoft setup asks for</summary>
          <Field label="Authorization URL" value={e.authorize} />
          <Field label="Token URL" value={e.token} />
          <Field label="Refresh URL" value={e.refresh} />
          <Field label="Scope" value={e.scopes} />
        </details>
      )}

      {(info?.apps || []).map((app) => (
        <div key={app.clientId} className="auth-row" style={{ cursor: "default", display: "block" }}>
          <span className="txt">
            <span className="name">{app.name}</span>
            <span className="code">{app.clientId}</span>
            <span>{app.redirectUris.length ? app.redirectUris.join(", ") : "No return address yet: add the one the Microsoft setup shows."}</span>
            {app.pkceOptional && <span>May sign in without PKCE</span>}
          </span>
          {editing === app.clientId ? (
            <AppForm id={`app-${app.clientId}`} start={{ name: app.name, redirectUris: lines(app.redirectUris), pkceOptional: app.pkceOptional }} busy={busy} saveLabel="Save" onSave={(f) => save(app, f)} onCancel={() => setEditing(null)} />
          ) : (
            <div style={{ display: "flex", gap: 14, marginTop: 6 }}>
              <button type="button" className="auth-ghost" style={{ padding: 0 }} onClick={() => setEditing(app.clientId)}>Change</button>
              <button type="button" className="auth-ghost" style={{ padding: 0 }} onClick={() => newSecret(app)}>New secret</button>
              <button type="button" className="auth-ghost" style={{ padding: 0 }} onClick={() => remove(app)}>Remove</button>
            </div>
          )}
        </div>
      ))}

      {adding ? (
        <AppForm id="app-new" start={adding} busy={busy} saveLabel="Make the app" onSave={create} onCancel={() => setAdding(null)} />
      ) : (
        <div style={{ marginTop: 12 }}>
          <span className="auth-label">Add an app for</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
            {STARTS.map((s) => (
              <button key={s.label} type="button" className="auth-btn soft" style={{ marginTop: 0 }} onClick={() => setAdding({ name: s.name, redirectUris: s.redirectUris, pkceOptional: s.pkceOptional })}>{s.label}</button>
            ))}
            <button type="button" className="auth-btn soft" style={{ marginTop: 0 }} onClick={() => setAdding(EMPTY)}>Something else</button>
          </div>
        </div>
      )}
    </div>
  );
}
