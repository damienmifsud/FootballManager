"use client";
// Session plans, for whoever looks after the club's: a super admin or a club
// admin, at /admin. The club's plans are added here (the PDF the club sent;
// the site has its data, reads it from the PDF to be checked, or takes a data
// file), hidden from coaches without being deleted, and deleted.
// Coaches' own plans are listed too, so one that shouldn't be there can go.
// Coaches use the plans on a training (components/SessionPlan.jsx); they
// cannot change the club's.
import React, { useCallback, useEffect, useState } from "react";
import { sanitizePlan, isClubPlan, focusOf } from "@/lib/sessionPlan";
import { ensurePdfjs } from "@/lib/pdfjs";
import { pagesOf, sendPlan, knownPlan } from "@/components/SessionPlan";
import PlanInbox from "@/components/PlanInbox";
import { readPlanFromPdf, PlanCheck, checkedPlan } from "@/components/SessionPlanRead";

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
  const [found, setFound] = useState(false); // the site had the data for this PDF itself
  const [byHand, setByHand] = useState(false); // a data file was chosen
  const [need, setNeed] = useState("");      // what Add is still missing, said beside the button
  const [read, setRead] = useState(null);    // the plan was read from the PDF: { pagesText, pages }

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
    setErr(""); setNeed(""); setPlan(null); setFound(false); setRead(null); setByHand(!!f);
    if (!f) return;
    let raw = null;
    try { raw = JSON.parse(await f.text()); } catch {}
    const clean = sanitizePlan(raw);
    if (!clean || clean.reference) return setNeed("That isn't a session plan data file.");
    setPlan(clean);
  };
  // A plan the site knows needs no data file: it is found by the PDF's name.
  const onPdf = async (e) => {
    const f = e.target.files?.[0] || null;
    setPdf(f); setNeed(""); setSaid("");
    if (!f || byHand) return;
    const known = await knownPlan(f.name);
    setPlan(known); setFound(!!known); setRead(null);
  };
  // The site's copy of the plan in the PDF, to check before it is added.
  const readIt = async () => {
    setBusy("Reading the plan… this can take a minute or two"); setErr(""); setSaid(""); setNeed("");
    try {
      const got = await readPlanFromPdf(pdf, ensurePdfjs, {});
      const pages = await pagesOf(pdf, ensurePdfjs).catch(() => null);
      setPlan(got.plan); setRead({ pagesText: got.pagesText, pages });
    } catch (e) { setNeed(String(e.message || e)); }
    setBusy("");
  };
  // Say what is missing, so the button never does nothing.
  const tapAdd = () => {
    if (!pdf) return setNeed("Choose the plan's PDF first.");
    if (!plan) return setNeed("The site doesn't have the data for this PDF yet. Choose “Read the plan from this PDF”, or its data file.");
    const checked = read ? checkedPlan(plan, read.pagesText, read.sure) : { plan };
    if (checked.amber) setRead({ ...read, sure: checked.amber });
    if (checked.error) return setNeed(checked.error);
    setNeed("");
    add(checked.plan);
  };
  const add = (plan) => act("Reading the PDF…", async () => {
    const pages = read?.pages || await pagesOf(pdf, ensurePdfjs);
    const lost = plan.sessions.flatMap((s) => s.blocks).find((b) => b.page && b.page > pages.length);
    if (lost) throw new Error(`The data file puts "${lost.name}" on page ${lost.page}, and this PDF has ${pages.length}. Check they are the same plan.`);
    await sendPlan({ plan, pages, owner: "club", named: {}, onPage: (n) => setBusy(`Adding… page ${n} of ${pages.length}`) });
    setPlan(null); setPdf(null); setFound(false); setByHand(false); setRead(null); setFormKey((k) => k + 1);
  }, `${plan.title} is added. Coaches on teams with Session plans on can use it.`);
  const adding = /^(Reading the PDF|Adding)/.test(busy);
  const copying = /^Reading the plan/.test(busy);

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
      <PlanInbox onAdded={load} />
      <section className="adm-card" aria-labelledby="adm-plans">
        <h2 className="adm-label" id="adm-plans">The club's session plans</h2>
        <div className="adm-note">Coaches on a team with Session plans switched on can use these on a training. They cannot change or delete them. Hide a plan to take it away from coaches without deleting it.</div>
        {club.length ? club.map(row) : <div className="adm-body">No plans yet.</div>}
      </section>
      <section className="adm-card" aria-labelledby="adm-plans-add">
        <h2 className="adm-label" id="adm-plans-add">Add a club plan</h2>
        <div className="adm-note">Choose the plan as the club sent it (a PDF). For a plan the site already knows, that is all it needs. For any other, the site reads the plan from the PDF and you check every line before it is added.</div>
        <div className="adm-form" key={formKey}>
          <label className="adm-note">Plan PDF <input type="file" accept="application/pdf,.pdf" aria-label="Plan PDF" onChange={onPdf} /></label>
          {found && plan && <div className="adm-msg ok" role="status">The site has the data for {plan.title}, so no data file is needed.</div>}
          {pdf && !plan && !byHand && <button type="button" className="adm-btn soft" disabled={!!busy} onClick={readIt}>{copying ? busy : "Read the plan from this PDF"}</button>}
          <details open={byHand}>
            <summary className="adm-note" style={{ cursor: "pointer" }}>Have a plan data file?</summary>
            <label className="adm-note">Plan data file{found ? " (not needed)" : ""} <input type="file" accept="application/json,.json" aria-label="Plan data file" onChange={onData} /></label>
          </details>
          {read && plan && <PlanCheck plan={plan} onChange={setPlan} pages={read.pages} pagesText={read.pagesText} />}
          <button type="button" className="adm-btn" disabled={!!busy} onClick={tapAdd}>{adding ? busy : plan ? `Add ${plan.title}` : "Add plan"}</button>
          {need && <div className="adm-msg err" role="alert">{need}</div>}
          {/* Said here too: the messages at the top of the page may be out of sight. */}
          {!need && err && <div className="adm-msg err">{err}</div>}
          {!need && !err && said.includes(" is added.") && <div className="adm-msg ok">{said}</div>}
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
