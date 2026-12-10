"use client";

// Club admin: the club's logo and the colours of its two kits, set once and
// used by every team in the club (app/api/club-look, lib/clubLook.js). A
// draft until Save, which writes the look to each of the club's teams. Each
// team still says which kit it wears, in its own Team settings.

import { useCallback, useEffect, useState } from "react";
import LogoPicker from "@/components/LogoPicker";
import { KitSwatches } from "@/components/TeamWizard";
import { teamKits } from "@/lib/teamSetup";
import { clubCrestOrOurs, cleanFill } from "@/lib/clubs";

const draftOf = (c) => ({ logo: c.logo || "", fill: cleanFill(c.logoFill), site: c.logoSite || "", kit: { ...(c.kit || {}) } });
const teamsWord = (n) => (n === 1 ? "its 1 team" : `all ${n} teams`);

export default function ClubLook() {
  const [clubs, setClubs] = useState(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState("");
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [err, setErr] = useState("");
  const [said, setSaid] = useState("");

  const load = useCallback(async (keep) => {
    setFailed(false);
    try {
      const res = await fetch("/api/club-look", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !Array.isArray(j.clubs)) throw new Error("load");
      setClubs(j.clubs);
      const club = j.clubs.find((c) => c.club === keep) || j.clubs[0];
      setAt(club?.club || ""); setDraft(club ? draftOf(club) : null);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(""); }, [load]);

  const club = clubs?.find((c) => c.club === at) || null;
  const choose = (key) => { const c = clubs.find((x) => x.club === key); if (c) { setAt(key); setDraft(draftOf(c)); setErr(""); setSaid(""); } };
  const save = async () => {
    setErr(""); setSaid(""); setBusy(true);
    try {
      const res = await fetch("/api/club-look", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ club: at, logo: draft.logo, logoFill: cleanFill(draft.fill), logoSite: draft.site || "", kit: draft.kit }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Couldn't save. Try again.");
      setSaid(`Saved for ${teamsWord(j.teams)}.`);
      await load(at);
    } catch (e) { setErr(String(e.message || e)); } finally { setBusy(false); }
  };

  const kits = teamKits({ kit: draft?.kit });
  return (
    <section className="adm-card" aria-labelledby="adm-look" id="club-look">
      <h2 className="adm-label" id="adm-look">Club logo and kit</h2>
      {failed ? (
        <div className="adm-empty">This couldn't be loaded just now. <button type="button" className="adm-link" onClick={() => load(at)}>Try again</button></div>
      ) : !clubs ? (
        <div className="adm-empty">Loading…</div>
      ) : !club || !draft ? (
        <div className="adm-empty">No team has a club yet. Give a team its club, and its logo and kit are set here.</div>
      ) : (<>
        <div className="adm-note">Set once here and used by every team in the club. Each team picks which of the two kits it wears, in its own Team settings.</div>
        {clubs.length > 1 && (
          <select className="adm-inp" style={{ marginTop: 12 }} aria-label="Club" value={at} disabled={busy} onChange={(e) => choose(e.target.value)}>
            {clubs.map((c) => <option key={c.club} value={c.club}>{c.name}</option>)}
          </select>
        )}
        <div className="adm-fl adm-gap">Logo</div>
        <LogoPicker ui="admin" name={club.name} value={{ logo: draft.logo, fill: draft.fill, site: draft.site }} disabled={busy} onBusy={setLogoBusy}
          onChange={(v) => { setSaid(""); setDraft((d) => ({ ...d, logo: v.logo || "", fill: v.fill, site: v.site || "" })); }} fallback={clubCrestOrOurs({ club: club.club })} />
        <div className="adm-gap" />
        {kits.map((k) => {
          const side = k.side.toLowerCase();
          return (
            <div key={k.strip} className="adm-kitrow">
              <div className="adm-fl">{k.side} kit: {k.colour}</div>
              <KitSwatches label={`${k.side} kit colour`} hex={k.hex} onPick={(key) => { setSaid(""); setDraft((d) => ({ ...d, kit: { ...d.kit, [side]: key } })); }} />
            </div>
          );
        })}
        {kits[0].hex === kits[1].hex && <div className="adm-note warn-text">The home and away kits are the same colour. A different away colour helps when the other team wears this one.</div>}
        {club.mixed && <div className="adm-note">This club's teams don't all have the same logo and colours yet. Saving here makes them the same.</div>}
        {err && <div className="adm-msg err" role="alert" style={{ marginTop: 10 }}>{err}</div>}
        {said && <div className="adm-msg ok" role="status" style={{ marginTop: 10 }}>{said}</div>}
        <div className="adm-actions">
          <button type="button" className="adm-btn" disabled={busy || logoBusy} onClick={save}>{busy ? "Saving…" : `Save for ${teamsWord(club.teams)}`}</button>
        </div>
      </>)}
    </section>
  );
}
