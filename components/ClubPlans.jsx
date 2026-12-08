"use client";
// Session plans, for whoever looks after the club's: a super admin or a club
// admin, at /admin. The club's plans are added here (the PDF the club sent and
// its data file), hidden from coaches without being deleted, and deleted.
// Coaches' own plans are listed too, so one that shouldn't be there can go.
// Coaches use the plans on a training (components/SessionPlan.jsx); they
// cannot change the club's.
import React, { useCallback, useEffect, useState } from "react";
import { sanitizePlan, isClubPlan, focusOf } from "@/lib/sessionPlan";
import { ensurePdfjs } from "@/lib/pdfjs";
import { pagesOf, sendPlan } from "@/components/SessionPlan";

const weekOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }); };

export default function ClubPlans() {
  const [plans, setPlans] = useState(null);
  const [err, setErr] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState("");
  const [sure, setSure] = useState("");
  const [plan, setPlan] = useState(null);
  const [pdf, setPdf] = useState(null);
  const [formKey, setFormKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/session-plan?manage=1", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load the plans.");
      setPlans(j.plans || []);
    } catch (e) { setErr(String(e.message || e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (label, run, done) => {
    setBusy(label); setErr(""); setSaid("");
    try { await run(); setSaid(done); await load(); } catch (e) { setErr(String(e.message || e)); }
    setBusy(""); setSure("");
  };
  const call = async (url, init) => {
    const r = await fetch(url, init);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "That didn't save. Try again.");
  };
  const show = (p, on) => act(on ? "Showing…" : "Hiding…",
    () => call("/api/session-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: on ? "show" : "hide", id: p.id }) }),
    on ? `${p.title} is available to coaches again.` : `${p.title} is hidden from coaches. Trainings it was on show "No plan yet".`);
  const del = (p) => act("Deleting…", () => call("/api/session-plan?id=" + encodeURIComponent(p.id), { method: "DELETE" }), `${p.title} is deleted.`);

  const onData = async (e) => {
    const f = e.target.files?.[0];
    setErr(""); setPlan(null);
    if (!f) return;
    let raw = null;
    try { raw = JSON.parse(await f.text()); } catch {}
    const clean = sanitizePlan(raw);
    if (!clean || clean.reference) return setErr("That isn't a session plan data file.");
    setPlan(clean);
  };
  const add = () => act("Reading the PDF…", async () => {
    const pages = await pagesOf(pdf, ensurePdfjs);
    const lost = plan.sessions.flatMap((s) => s.blocks).find((b) => b.page && b.page > pages.length);
    if (lost) throw new Error(`The data file puts "${lost.name}" on page ${lost.page}, and this PDF has ${pages.length}. Check they are the same plan.`);
    await sendPlan({ plan, pages, owner: "club", named: {}, onPage: (n) => setBusy(`Adding… page ${n} of ${pages.length}`) });
    setPlan(null); setPdf(null); setFormKey((k) => k + 1);
  }, `${plan.title} is added. Coaches on teams with Session plans on can use it.`);

  if (!plans && !err) return <div className="adm-card quiet">Loading the session plans…</div>;
  const club = (plans || []).filter(isClubPlan).sort((a, b) => (a.weekOf || "9999").localeCompare(b.weekOf || "9999"));
  const own = (plans || []).filter((p) => !isClubPlan(p));
  const row = (p) => (
    <div className="adm-row" key={p.id}>
      <div className="adm-row-main">
        {p.title}{p.hidden ? " (hidden)" : ""}
        <div className="adm-row-sub">
          {[p.weekOf ? `Week of ${weekOf(p.weekOf)}` : "", focusOf(p), p.reference ? "PDF for reference" : `${p.sessions.length} ${p.sessions.length === 1 ? "session" : "sessions"}`, p.pages ? `${p.pages} pages` : "", !isClubPlan(p) && p.addedBy ? `added by ${p.addedBy}` : ""].filter(Boolean).join(" · ")}
        </div>
      </div>
      {sure === p.id ? (<>
        <button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={() => setSure("")}>Keep it</button>
        <button type="button" className="adm-btn sm" disabled={!!busy} onClick={() => del(p)}>Delete for every team</button>
      </>) : (<>
        <button type="button" className="adm-btn soft sm" disabled={!!busy} aria-label={`${p.hidden ? "Show" : "Hide"} ${p.title}`} onClick={() => show(p, !!p.hidden)}>{p.hidden ? "Show" : "Hide"}</button>
        <button type="button" className="adm-btn soft sm" disabled={!!busy} aria-label={`Delete ${p.title}`} onClick={() => setSure(p.id)}>Delete</button>
      </>)}
    </div>
  );
  return (
    <>
      {err && <div className="adm-msg err" role="alert">{err}</div>}
      {said && <div className="adm-msg ok" role="status">{said}</div>}
      <section className="adm-card" aria-labelledby="adm-plans">
        <h2 className="adm-label" id="adm-plans">The club's session plans</h2>
        <div className="adm-note">Coaches on a team with Session plans switched on can use these on a training. They cannot change or delete them. Hide a plan to take it away from coaches without deleting it.</div>
        {club.length ? club.map(row) : <div className="adm-body">No plans yet.</div>}
      </section>
      <section className="adm-card" aria-labelledby="adm-plans-add">
        <h2 className="adm-label" id="adm-plans-add">Add a club plan</h2>
        <div className="adm-note">The plan as the club sent it (a PDF) and the data file that goes with it.</div>
        <div className="adm-form" key={formKey}>
          <label className="adm-note">Plan PDF <input type="file" accept="application/pdf,.pdf" aria-label="Plan PDF" onChange={(e) => setPdf(e.target.files?.[0] || null)} /></label>
          <label className="adm-note">Plan data file <input type="file" accept="application/json,.json" aria-label="Plan data file" onChange={onData} /></label>
          <button type="button" className="adm-btn" disabled={!plan || !pdf || !!busy} onClick={add}>{busy || (plan ? `Add ${plan.title}` : "Add plan")}</button>
        </div>
      </section>
      {own.length > 0 && (
        <section className="adm-card" aria-labelledby="adm-plans-own">
          <h2 className="adm-label" id="adm-plans-own">Coaches' own</h2>
          <div className="adm-note">Sessions coaches drafted with the assistant, and PDFs they keep for reference. Every team's coaches can use them.</div>
          {own.map(row)}
        </section>
      )}
    </>
  );
}
