"use client";
// Session plans that arrived by email (lib/planInbox.js), in the Session
// plans part of /admin. Each waits here until whoever looks after the club's
// plans has answered what the site couldn't settle by itself, looked it over
// and added it. Nothing that arrives is in the library until then.
import React, { useCallback, useEffect, useState } from "react";
import { ensurePdfjs } from "@/lib/pdfjs";
import { asWritten } from "@/lib/sessionPlanCheck";
import { pagesOf } from "@/components/SessionPlan";
import { PlanCheck } from "@/components/SessionPlanRead";

const when = (iso) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
const weekOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" }); };
const json = { "Content-Type": "application/json" };

async function post(body) {
  const r = await fetch("/api/session-plan/inbox", { method: "POST", headers: json, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't save. Try again.");
  return j;
}

// An item's pill: [class, words].
export function pillOf(item) {
  const open = (item.questions || []).filter((q) => !q.done).length;
  if (item.state === "added") return ["ok", "Added"];
  if (item.state === "failed") return ["bad", "Couldn't read it"];
  if (item.state === "reading") return ["info", "Reading…"];
  return open ? ["warn", `${open} ${open === 1 ? "question" : "questions"}`] : ["info", "Ready to review"];
}

// One item, opened.
function Item({ id, onChange, close }) {
  const [got, setGot] = useState(null);     // { item, plan, pagesText, known, questions, pdf, listed }
  const [plan, setPlan] = useState(null);
  const [pages, setPages] = useState(null); // the PDF's pages, drawn
  const [answers, setAnswers] = useState({});
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);

  const load = useCallback(async () => {
    setErr("");
    try {
      const r = await fetch("/api/session-plan/inbox?id=" + encodeURIComponent(id), { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't open that email.");
      setGot(j); setPlan(j.plan);
      return j;
    } catch (e) { setErr(String(e.message || e)); return null; }
  }, [id]);
  // The PDF's pages are drawn here, in this browser, for the diagrams and for
  // the pictures coaches see once the plan is added.
  const draw = useCallback(async () => {
    const r = await fetch("/api/session-plan/inbox/pdf?id=" + encodeURIComponent(id), { cache: "no-store" });
    if (!r.ok) throw new Error("The PDF is no longer kept. Ask for the plan to be sent again.");
    const drawn = await pagesOf(await r.blob(), ensurePdfjs);
    setPages(drawn);
    return drawn;
  }, [id]);
  useEffect(() => {
    let live = true;
    load().then((j) => { if (live && j?.pdf && j.item.state === "review") draw().catch(() => {}); });
    return () => { live = false; };
  }, [load, draw]);

  const run = async (label, fn) => {
    setBusy(label); setErr("");
    try { await fn(); } catch (e) { setErr(String(e.message || e)); }
    setBusy("");
  };
  const sendPages = async (planId, drawn) => {
    for (const p of drawn) {
      setBusy(`Adding… page ${p.n} of ${drawn.length}`);
      const r = await fetch("/api/session-plan/page", { method: "POST", headers: json, body: JSON.stringify({ id: planId, n: p.n, type: p.type, w: p.w, h: p.h, data: p.data }) });
      if (!r.ok) throw new Error(`Couldn't send page ${p.n}. Tap “Send its pages again”.`);
    }
  };
  const add = () => run("Adding…", async () => {
    const drawn = pages || await draw();
    if (drawn.length !== plan.source.pages) throw new Error(`The plan was read as ${plan.source.pages} pages and this PDF has ${drawn.length}. Dismiss it and ask for the plan to be sent again.`);
    const saved = await post({ action: "answer", id, plan, answers });
    const lost = plan.sessions.length !== saved.plan.sessions.length || plan.sessions.some((s, i) => s.blocks.length !== saved.plan.sessions[i].blocks.length);
    if (lost) throw new Error("Every session and block needs a name and its minutes.");
    setGot((g) => ({ ...g, item: saved.item, questions: saved.questions }));
    const open = saved.questions.filter((q) => !q.done).length;
    if (open) throw new Error(`${open} ${open === 1 ? "thing still needs" : "things still need"} an answer above.`);
    const done = await post({ action: "add", id });
    await sendPages(done.planId, drawn);
    await load(); onChange(`${plan.title} is added. Coaches on teams with Session plans on can use it.`);
  });
  const again = () => run("Adding…", async () => { await sendPages(got.item.planId, pages || await draw()); await load(); onChange(`${got.item.title} is added.`); });
  const dismiss = () => run("Dismissing…", async () => { await post({ action: "dismiss", id }); onChange("Dismissed. Nothing from that email was kept."); close(); });
  const retry = () => run("Reading the plan… this can take a minute or two", async () => { await post({ action: "retry", id }); const j = await load(); onChange(""); if (j?.pdf && j.item.state === "review") draw().catch(() => {}); });

  if (!got) return <div className="adm-body">{err || "Opening…"}</div>;
  const { item } = got;
  const asked = (k) => got.questions.find((q) => q.k === k);
  const amber = plan && got.pagesText ? asWritten(plan, got.pagesText).length : 0;
  const monday = !!plan?.weekOf && new Date(plan.weekOf + "T00:00:00Z").getUTCDay() === 1;
  const far = monday && Math.abs(Date.parse(plan.weekOf) - Date.now()) > 183 * 86400000 && answers.week !== plan.weekOf;
  const weekOk = monday && !far;
  return (
    <div className="adm-form" style={{ marginTop: 10 }}>
      <div className="adm-note">From {item.from}, {when(item.receivedAt)} · {item.file}</div>
      {item.said && <div className="adm-note">The email said: “{item.said}” <span className="quiet">(kept as a note; the site doesn't act on it.)</span></div>}
      {item.state === "failed" && (<>
        <div className="adm-msg err">{item.note}</div>
        <button type="button" className="adm-btn" disabled={!!busy} onClick={retry}>{busy || "Try reading it again"}</button>
      </>)}
      {item.state === "reading" && (<>
        <div className="adm-note">Still being read. If this hasn't changed in a few minutes, read it again.</div>
        <button type="button" className="adm-btn soft" disabled={!!busy} onClick={retry}>{busy || "Read it again"}</button>
      </>)}
      {item.state === "added" && (<>
        <div className="adm-msg ok">Added to the library{item.addedBy ? ` by ${item.addedBy}` : ""}.</div>
        {got.listed === false && got.pdf && (<>
          <div className="adm-msg warn">Some of its pages didn't arrive, so coaches can't see it yet.</div>
          <button type="button" className="adm-btn" disabled={!!busy} onClick={again}>{busy || "Send its pages again"}</button>
        </>)}
      </>)}
      {item.state === "review" && plan && (<>
        <div className="adm-body"><b>{plan.title}</b>{plan.weekOf ? ` · week beginning ${weekOf(plan.weekOf)}` : ""} · {item.sessions} {item.sessions === 1 ? "session" : "sessions"}, {item.blocks} blocks</div>
        {got.known && <div className="adm-msg ok">The site already has the data for this plan, so every line is as the club checked it.</div>}
        {!got.questions.length && <div className="adm-msg ok" role="status">Nothing to answer. Look it over and add it.</div>}
        {asked("dup") && (
          <div className={"adm-msg " + (answers.dup === "replace" ? "ok" : "warn")}>
            {plan.title} for this week is already in the library.{" "}
            {answers.dup === "replace" ? "This one will take its place." : <span className="plain">Replace it with this one, or dismiss this one to keep the one that is there.</span>}
            {answers.dup !== "replace" && <div><button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={() => setAnswers({ ...answers, dup: "replace" })}>Replace it with this one</button></div>}
          </div>
        )}
        {got.known && asked("week") && (
          <label className="adm-note">Week beginning (the Monday) <input type="date" aria-label="Week beginning" value={plan.weekOf || ""} onChange={(e) => setPlan({ ...plan, weekOf: e.target.value })} /></label>
        )}
        {asked("week") && (
          <div className={"adm-msg " + (weekOk ? "ok" : "warn")}>
            {got.weekLabel ? `The plan says “${got.weekLabel}”. ` : ""}
            {weekOk ? `Week beginning ${weekOf(plan.weekOf)}.`
              : far ? "That week is more than six months away."
                : plan.weekOf ? "That date isn't a Monday: choose the Monday the plan's week begins."
                  : "Its week couldn't be worked out: choose the Monday it begins."}
            {far && <div><button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={() => setAnswers({ ...answers, week: plan.weekOf })}>{weekOf(plan.weekOf)} is right</button></div>}
          </div>
        )}
        {!got.known && <PlanCheck plan={plan} onChange={setPlan} pages={pages} pagesText={got.pagesText} />}
        {amber > 0 && (
          <div className="adm-msg warn">
            {amber} {amber === 1 ? "line is" : "lines are"} not on the page as written (amber above).{" "}
            {answers.lines === amber ? "Marked right as written." : <button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={() => setAnswers({ ...answers, lines: amber })}>{amber === 1 ? "It is" : "They are"} right as written</button>}
          </div>
        )}
        <button type="button" className="adm-btn" disabled={!!busy} onClick={add}>{busy || "Add to the library"}</button>
      </>)}
      {err && <div className="adm-msg err" role="alert">{err}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {item.state !== "added" && (sure
          ? (<><button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={() => setSure(false)}>Keep it</button><button type="button" className="adm-btn sm" disabled={!!busy} onClick={dismiss}>Dismiss: nothing is kept</button></>)
          : <button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={() => setSure(true)}>Not a plan: dismiss</button>)}
        <button type="button" className="adm-btn soft sm" disabled={!!busy} onClick={close}>Close</button>
      </div>
    </div>
  );
}

// The card. `onAdded(words)` when the library has changed.
export default function PlanInbox({ onAdded = () => {} }) {
  const [box, setBox] = useState(null);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/session-plan/inbox", { cache: "no-store" });
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (Array.isArray(j?.items)) setBox(j);
    } catch { /* the card is left out */ }
  }, []);
  useEffect(() => {
    load();
    // A reply's link opens its item: /admin?section=plans&plan=<id>.
    const want = new URLSearchParams(window.location.search).get("plan") || "";
    if (/^i[0-9a-f]{12}$/.test(want)) setOpen(want);
  }, [load]);

  const check = async () => {
    setBusy(true); setErr(""); setSaid("");
    try {
      const got = await post({ action: "check" });
      const left = (got.left?.unproven || 0) + (got.left?.stranger || 0);
      setSaid(got.items ? `${got.items} ${got.items === 1 ? "plan" : "plans"} arrived.`
        : got.read ? `${got.read} ${got.read === 1 ? "email was" : "emails were"} read and no plan was kept: no PDF, or not from an address that may send plans. The sender has a reply saying why.`
          : left ? `Nothing new. ${left} unread ${left === 1 ? "email with a PDF was" : "emails with a PDF were"} left alone: ${[got.left.unproven ? `${got.left.unproven} from an address the mail server didn't vouch for` : "", got.left.stranger ? `${got.left.stranger} from an address that may not send plans` : ""].filter(Boolean).join(", ")}.`
            : "Nothing new.");
      await load();
    } catch (e) { setErr(String(e.message || e)); }
    setBusy(false);
  };
  const changed = (words) => { load(); if (words) { setSaid(words); onAdded(words); } };

  if (!box || (!box.on && !box.items.length)) return null;
  return (
    <section className="adm-card" aria-labelledby="adm-plans-inbox">
      <h2 className="adm-label" id="adm-plans-inbox">Received by email</h2>
      {box.on
        ? <div className="adm-note">Email a plan's PDF to <b>{box.address}</b> from the address you sign in with. The site reads it and it waits here. Nothing is in the library until you add it. A coach can send one too, for you to review.</div>
        : <div className="adm-note">Plans by email is switched off ({box.why}).</div>}
      {box.items.length ? box.items.map((it) => {
        const [cls, words] = pillOf(it);
        return (
          <div key={it.id}>
            <div className="adm-row">
              <div className="adm-row-main">
                {it.title || it.file}
                <div className="adm-row-sub">{[when(it.receivedAt), `from ${it.from}`, it.weekOf ? `week of ${weekOf(it.weekOf)}` : ""].filter(Boolean).join(" · ")}</div>
              </div>
              <span className={"adm-pill " + cls}>{words}</span>
              <button type="button" className="adm-btn soft sm" aria-expanded={open === it.id} aria-label={`${open === it.id ? "Close" : "Open"} ${it.title || it.file}`} onClick={() => setOpen(open === it.id ? "" : it.id)}>{open === it.id ? "Close" : "Open"}</button>
            </div>
            {open === it.id && <Item id={it.id} onChange={changed} close={() => setOpen("")} />}
          </div>
        );
      }) : <div className="adm-body">Nothing has arrived yet.</div>}
      {box.on && <button type="button" className="adm-btn soft" disabled={busy} onClick={check}>{busy ? "Checking… a new plan can take a minute or two" : "Check for new email"}</button>}
      {err && <div className="adm-msg err" role="alert">{err}</div>}
      {said && <div className="adm-msg ok" role="status">{said}</div>}
    </section>
  );
}
