"use client";
// Session plans on a training (lib/sessionPlan.js), for coaches:
//
//   SessionPlanCard    the card on a training's sheet: the plan on it, the one
//                      its week offers, or "No plan yet"
//   SessionPlansSheet  the chooser (bottom sheet): the focus for the week,
//                      the club's sessions for it and coaches' own, a plan
//                      opened, Make my own (drafted from the coach's answers)
//                      and a PDF kept for reference. Whoever looks after the
//                      club's plans can add one from its PDF (read and checked:
//                      components/SessionPlanRead.jsx) or with a data file.
//   SessionPlan        the full-screen takeover: the plan for the training,
//                      then each block's Set up and Coach with its clock
//
// Every write goes through its own narrow route (app/api/session-plan). The
// words shown are the plan's own; nothing here shortens or rewrites a line.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, ChevronRight, ChevronLeft, ChevronDown, X, Play, Pause, RotateCcw, Check, Upload, Plus, ArrowDown, ArrowUp, ZoomIn, ZoomOut, Trash2, Sparkles, FileText, Trophy } from "lucide-react";
import { apiFetch } from "@/lib/pageView";
import { readPlanFromPdf, PlanCheck, checkedPlan } from "@/components/SessionPlanRead";
import { sanitizePlan, valueForAge, planFor, offerFor, cropStyle, sessionMeta, addDaysISO, nth, focusList, focusFor, focusOf, plansForFocus, planHoldsWeek, isClubPlan, isISODate, PLAN_FORMAT } from "@/lib/sessionPlan";

const PAGE_W = 1600;            // a page is drawn this wide
const PAGE_MAX_BYTES = 350_000; // and kept under this as a JPEG
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dateOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
// "Tue 12 Jan"
const dayLabel = (iso) => { const d = dateOf(iso); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
// "11 to 17 Jan 2027"
const weekLabel = (weekOf) => {
  const a = dateOf(weekOf), b = dateOf(addDaysISO(weekOf, 6));
  const end = `${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${end}` : `${a.getDate()} ${MONTHS[a.getMonth()]} to ${end}`;
};
const mmss = (secs) => `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

// ---- the routes -----------------------------------------------------------
async function readJson(res) { try { return await res.json(); } catch { return null; } }
// The server's own words for a refusal, when it gave some worth showing.
const said = (j, fallback) => (typeof j?.error === "string" && j.error && !/^(forbidden|unauthorized|bad request|bad json)$/.test(j.error) ? j.error : fallback);

async function fetchIndex(named) {
  const res = await apiFetch("/api/session-plan", { cache: "no-store" }, named);
  if (!res.ok) throw new Error("index " + res.status);
  const j = await res.json();
  return { plans: Array.isArray(j?.plans) ? j.plans : [], manage: !!j?.manage };
}
// The site's plans: undefined while they are read, null when they could not be.
function usePlanIndex(named, on = true) {
  const [got, setIndex] = useState(undefined);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    fetchIndex(named).then((v) => { if (live) setIndex(v); }).catch(() => { if (live) setIndex(null); });
    return () => { live = false; };
  }, [on, n]);
  // The plans, a way to read them again, and whether this login may change the club's.
  return [got ? got.plans : got, useCallback(() => setN((x) => x + 1), []), !!got?.manage];
}

// A plan's data, then its pages one at a time; resolves to the new plan's id.
export async function sendPlan({ plan, pages = [], owner = "club", made, replace, named, onPage = () => {} }) {
  const res = await apiFetch("/api/session-plan/add", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan: { ...plan, source: { ...plan.source, pages: pages.length } }, owner, ...(made ? { made } : {}), ...(replace ? { id: replace } : {}) })
  }, named);
  const j = await readJson(res);
  if (!res.ok || !j?.id) throw new Error(said(j, "Couldn't add the plan. Try again."));
  for (const p of pages) {
    const r = await apiFetch("/api/session-plan/page", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: j.id, n: p.n, type: p.type, w: p.w, h: p.h, data: p.data })
    }, named);
    if (!r.ok) throw new Error(said(await readJson(r), `Couldn't send page ${p.n}. Try again.`));
    onPage(p.n);
  }
  return j.id;
}

// Put a plan's session on one training (or take it off), then show it at once.
async function savePlanOn({ action, sessionId, occ, plan, session, named, patchLocal }) {
  const res = await apiFetch("/api/session-plan", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action === "attach" ? { action, sessionId, occ, plan, session } : { action, sessionId, occ })
  }, named);
  const j = await readJson(res);
  if (!res.ok) throw new Error(said(j, "Couldn't save. Try again."));
  patchLocal((d) => ({ ...d, sessions: (d.sessions || []).map((x) => (x.id === sessionId ? { ...x, plans: j?.plans || {} } : x)) }));
}

export const SESSION_PLAN_CSS = `
/* Session plan (coach only): new patterns for the Team Hub, built on its tokens.
   Cards, hairline rows, tracked labels, Anton for numbers only, tinted fills. */
.sp-take{position:fixed;inset:0;z-index:300;overflow-y:auto;background:var(--paper);}
.sp-col{max-width:560px;margin:0 auto;min-height:100%;position:relative;}
.sp-col.foot{padding-bottom:96px;}
.sp-take .head{top:0;}
.sp-blocks{padding:12px 16px 4px}
.sp-title{font-size:17px;font-weight:800;line-height:1.3;margin-top:4px}
.sp-kind{font-size:12px;color:var(--muted);margin-top:2px}
.sp-mins{display:flex;gap:4px;margin:12px 0 2px}
.sp-mins span{display:flex;align-items:center;justify-content:center;gap:3px;height:34px;min-width:48px;border-radius:10px;background:var(--soft);font-family:'Anton',sans-serif;font-size:16px;line-height:1;color:var(--ink)}
.sp-mins small{font-family:'DM Sans',system-ui,sans-serif;font-size:10px;font-weight:700;color:var(--muted)}
.sp-row{display:flex;align-items:center;gap:12px;width:100%;min-height:58px;padding:11px 0;border:none;border-bottom:1px solid var(--line);background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.sp-row:last-child{border-bottom:none}
.sp-n{width:26px;flex-shrink:0;font-family:'Anton',sans-serif;font-size:20px;line-height:1;color:var(--pitch)}
.sp-b{flex:1;min-width:0}
.sp-name{display:block;font-size:14px;font-weight:800;line-height:1.25}
.sp-sub{display:block;font-size:12px;color:var(--muted);margin-top:2px;line-height:1.35}
.sp-sub.one{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-min{flex-shrink:0;font-size:12px;font-weight:700;color:var(--muted);white-space:nowrap}
.sp-pad{padding:12px 16px 14px}
.sp-kit{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.sp-kit span{font-size:12.5px;font-weight:600;padding:6px 11px;border-radius:999px;background:var(--soft)}
.sp-list{margin:8px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.sp-list li{display:flex;gap:8px;align-items:baseline;font-size:13px;line-height:1.4}
.sp-list li:before{content:"•";color:var(--pitch);flex-shrink:0}
.sp-start{width:100%;min-height:48px;font-size:15px;font-weight:800;margin-bottom:14px}
.sp-fp{display:flex;gap:10px;align-items:baseline;font-size:13px;line-height:1.35;margin-top:6px}
.sp-fp b{font-weight:800;flex-shrink:0}

/* a block: progress, set up */
.sp-prog{display:flex;gap:4px;margin-bottom:12px}
.sp-prog i{display:block;height:5px;border-radius:3px;background:var(--line)}
.sp-prog i.done{background:var(--muted)}
.sp-prog i.now{background:var(--pitch)}
.sp-seg{margin-bottom:14px}
.sp-dia{padding:8px}
.sp-dia button{display:block;width:100%;padding:0;border:none;background:none;cursor:zoom-in;border-radius:12px;overflow:hidden}
.sp-dianote{font-size:11.5px;color:var(--muted);text-align:center;padding:7px 0 1px}
.sp-fact{display:flex;gap:12px;align-items:baseline;margin-top:8px}
.sp-k{width:62px;flex-shrink:0;font-size:12px;font-weight:700;color:var(--muted)}
.sp-v{flex:1;min-width:0;font-size:13.5px;font-weight:600;line-height:1.4}
.sp-steps{margin:10px 0 0;padding:0;list-style:none;counter-reset:s;display:flex;flex-direction:column;gap:9px}
.sp-steps li{counter-increment:s;display:flex;gap:10px;font-size:13.5px;line-height:1.4}
.sp-steps li:before{content:counter(s);flex-shrink:0;width:20px;height:20px;margin-top:1px;border-radius:50%;background:var(--soft);color:var(--muted);font-size:11px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}
.sp-more{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:44px;padding:0;border:none;background:none;font:inherit;color:inherit;cursor:pointer}
.sp-more svg{color:var(--muted);transition:transform .15s}
.sp-more[aria-expanded="true"] svg{transform:rotate(180deg)}
.sp-moretext{font-size:13.5px;line-height:1.45;margin-top:4px}

/* a block: coach */
.sp-clock{display:flex;align-items:center;gap:14px;padding:14px 16px}
.sp-time{font-family:'Anton',sans-serif;font-size:44px;line-height:1;color:var(--ink);font-variant-numeric:tabular-nums}
.sp-time.live{color:var(--pitch)}
.sp-tmeta{flex:1;min-width:0;font-size:12px;color:var(--muted);line-height:1.35}
.sp-tmeta b{display:block;font-size:13px;font-weight:800;color:var(--ink)}
.sp-go{flex-shrink:0;min-width:96px;min-height:44px;padding:0 14px;border:none;border-radius:13px;background:var(--pitch);color:#fff;font:inherit;font-size:14px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px}
.sp-go.pause{background:var(--soft);color:var(--ink)}
.sp-stages{display:flex;gap:4px;margin-bottom:14px}
.sp-stages span{display:flex;align-items:center;justify-content:center;gap:5px;height:34px;min-width:0;padding:0 6px;border-radius:10px;background:#fff;border:1px solid var(--line);font-size:12.5px;font-weight:800;white-space:nowrap;overflow:hidden}
.sp-stages small{font-size:11px;font-weight:600;color:var(--muted)}
.sp-cues{padding:12px 16px 4px}
.sp-cue{padding:10px 0;border-bottom:1px solid var(--line)}
.sp-cue:last-child{border-bottom:none}
.sp-cw{font-size:17px;font-weight:800;line-height:1.2}
.sp-cl{font-size:13px;color:var(--muted);margin-top:3px;line-height:1.4}
.sp-ask{padding:12px 16px 14px;background:var(--red-tint);border-color:var(--red-tint);box-shadow:none}
.sp-ask .label{color:var(--red-strong)}
.sp-q{font-size:16px;font-weight:800;line-height:1.3;margin-top:5px}
.sp-two{margin-bottom:14px}
.sp-step{border-radius:16px;padding:11px 12px 12px}
.sp-step .k{display:flex;align-items:center;gap:5px;font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.sp-step .v{font-size:13px;font-weight:600;line-height:1.35;margin-top:5px}
.sp-step.easier{background:var(--green-tint)}
.sp-step.easier svg{color:var(--green-strong)}
.sp-step.harder{background:var(--amber-tint)}
.sp-step.harder svg{color:var(--amber-strong)}
.sp-look{display:flex;align-items:flex-start;gap:10px;width:100%;min-height:44px;padding:10px 0;border:none;border-bottom:1px solid var(--line);background:none;font:inherit;font-size:13.5px;line-height:1.4;color:inherit;text-align:left;cursor:pointer}
.sp-look:last-child{border-bottom:none}
.sp-tick{flex-shrink:0;width:22px;height:22px;margin-top:-1px;border-radius:7px;background:var(--soft);color:transparent;display:inline-flex;align-items:center;justify-content:center}
.sp-look.on .sp-tick{background:var(--green-tint);color:var(--green-strong)}

/* the bar at the foot of a block: one action, in thumb reach */
.sp-foot{position:fixed;left:0;right:0;bottom:0;z-index:20;background:var(--header-bg);backdrop-filter:blur(var(--header-blur));-webkit-backdrop-filter:blur(var(--header-blur));border-top:1px solid var(--line)}
.sp-foot>div{max-width:560px;margin:0 auto;padding:10px 16px calc(14px + env(safe-area-inset-bottom))}
.sp-foot .btn{width:100%;margin-top:0;min-height:48px;font-size:15px;font-weight:800}

/* a page of the plan as sent, whole */
.sp-page{position:fixed;inset:0;z-index:320;background:var(--ink);display:flex;flex-direction:column}
.sp-pagehead{display:flex;align-items:center;gap:8px;padding:10px 12px;color:#fff;font-size:14px;font-weight:800}
.sp-pagehead span{flex:1;min-width:0}
.sp-pagehead button{width:40px;height:40px;border:none;border-radius:12px;background:rgba(255,255,255,.14);color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.sp-pagehead button:disabled{opacity:.4}
.sp-pagebody{flex:1;overflow:auto;touch-action:pan-x pan-y pinch-zoom;display:flex;align-items:flex-start}
.sp-pagebody img{display:block;margin:auto 0;max-width:none}

/* the library: the club's plans, each on its own week */
.lib-for{font-size:12.5px;color:var(--muted);line-height:1.4;margin:-10px 0 4px}
.lib-sec{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px}
.lib-row{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:11px 0;border:none;border-bottom:1px solid var(--line);background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.lib-row .wk-meta{white-space:normal;line-height:1.35;margin-top:1px}
.lib-row.now{width:calc(100% + 20px);margin:6px -10px 0;padding:11px 10px;border-bottom:none;border-radius:14px;background:var(--red-tint)}
.lib-row.now .wk-num{color:var(--pitch)}
.lib-add{display:inline-flex;align-items:center;justify-content:center;gap:8px;margin-top:14px;width:100%}
.lib-note{font-size:12px;color:var(--muted);line-height:1.45;margin-top:12px}
.lib-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.lib-head h2{flex:1;min-width:0;margin:6px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lib-back{width:36px;height:36px;border-radius:12px;border:none;background:var(--soft);color:var(--ink);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;padding:0}
.lib-tabs{margin-top:14px}
.lib-block{cursor:default;min-height:52px}
.lib-use{width:100%;margin-top:12px}
.lib-facts{margin-top:14px;padding-top:4px;border-top:1px solid var(--line)}
.lib-facts .sp-k{width:72px}
.lib-err{font-size:12.5px;color:var(--red);line-height:1.4;margin-top:10px}
.lib-crops{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.lib-crops>div{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff}
.lib-crops small{display:block;font-size:11px;color:var(--muted);padding:4px 6px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lib-foc{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 2px}
.lib-foc button{font:inherit;font-size:13px;font-weight:700;min-height:36px;padding:7px 12px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink);cursor:pointer}
.lib-foc button.on{background:var(--pitch);border-color:var(--pitch);color:#fff}
.own-block{border:1px solid var(--line);border-radius:14px;padding:12px 12px 2px;margin:0 0 12px;min-width:0}
.own-two{display:grid;grid-template-columns:1fr 84px;gap:10px}
.sp-ref{display:block;width:100%;padding:0;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;margin-bottom:10px;cursor:zoom-in}
.sp-ref img{display:block;width:100%}
.lib-del{display:inline-flex;align-items:center;gap:6px;margin-top:14px;background:none;border:none;color:var(--red);font:inherit;font-size:12.5px;font-weight:800;cursor:pointer;padding:8px 0}
`;

// ---- the card on a training -------------------------------------------------
// One slot in the duties-card pattern, as the Match day card is built.
export function SessionPlanCard({ data, s, occ, named, setModal, patchLocal, showToast }) {
  const [index] = usePlanIndex(named);
  const [busy, setBusy] = useState(false);
  if (!index) return null;
  const on = planFor(data, s, occ, index);
  const offer = on ? null : offerFor(data, s, occ, index);
  const openPlan = () => setModal({ type: "sessionPlan", payload: { sessionId: s.id, occ } });
  const tap = async () => {
    if (busy) return;
    if (on) return openPlan();
    if (!offer) return setModal({ type: "sessionPlans", payload: { sessionId: s.id, occ } });
    setBusy(true);
    try {
      await savePlanOn({ action: "attach", sessionId: s.id, occ, plan: offer.plan, session: offer.session, named, patchLocal });
      openPlan();
    } catch (e) { showToast(e.message); setBusy(false); }
  };
  const val = on ? on.of.title : offer ? offer.of.title : "No plan yet";
  const focus = focusFor(data, occ, index);
  const meta = on ? sessionMeta(on.entry, on.of) : offer ? `From ${offer.entry.title}. Tap to use it.` : focus ? `Focus: ${focus}. Choose a session.` : "Choose the focus for the week";
  return (
    <div className="card dutycard" role="button" tabIndex={0} aria-label="Session plan" aria-busy={busy}
      onClick={tap} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tap(); } }}>
      <div className="dc-slot">
        <span className="dc-ic gk"><ClipboardList size={16} /></span>
        <div className="dc-txt">
          <div className="dc-label">Session plan</div>
          <div className={"dc-val" + (on || offer ? "" : " none")}>{val}</div>
          <div className="dc-meta">{meta}</div>
        </div>
      </div>
      <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
    </div>
  );
}

// ---- the chooser ------------------------------------------------------------
const LibRow = ({ p, now, onOpen }) => {
  const d = p.weekOf ? dateOf(p.weekOf) : null;
  return (
    <button className={"lib-row" + (now ? " now" : "")} onClick={onOpen}>
      {d && <span className="wk-day"><span className="wk-dow" style={{ display: "block" }}>{MONTHS[d.getMonth()]}</span><span className="wk-num" style={{ display: "block" }}>{d.getDate()}</span></span>}
      <span className="wk-body">
        <span className="wk-title" style={{ display: "block" }}>{p.title}</span>
        <span className="wk-meta" style={{ display: "block" }}>{[now ? "This week" : "", isClubPlan(p) ? "" : p.reference ? "PDF for reference" : "Coach's own", p.skill, p.principle].filter(Boolean).join(" · ")}</span>
      </span>
      <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
    </button>
  );
};

// The data the site already has for a club PDF, by the PDF's name
// (lib/sessionPlans), read only when a PDF is chosen. Null when it has none.
export async function knownPlan(fileName) {
  try { return sanitizePlan((await import("@/lib/sessionPlans")).knownPlanFor(fileName)); } catch { return null; }
}

// Draw each page of a PDF 1600 px wide and keep it as a JPEG under 350 KB:
// [{ n, type, w, h, data, url }], data in base64 and url for showing it here.
// JPEG, not WebP: Safari's canvas does not encode WebP.
export async function pagesOf(file, loadPdf) {
  const pdfjs = await loadPdf();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const view = page.getViewport({ scale: PAGE_W / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(view.width); canvas.height = Math.round(view.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: view }).promise;
    let url = "";
    for (const q of [0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) {
      url = canvas.toDataURL("image/jpeg", q);
      if ((url.length - url.indexOf(",") - 1) * 0.75 <= PAGE_MAX_BYTES) break;
    }
    const data = url.slice(url.indexOf(",") + 1);
    if (data.length * 0.75 > PAGE_MAX_BYTES) throw new Error(`Page ${n} is too detailed to keep. Try a PDF saved at a smaller size.`);
    out.push({ n, type: "image/jpeg", w: canvas.width, h: canvas.height, data, url });
  }
  return out;
}

const Crop = ({ box, page, alt = "" }) => {
  const st = cropStyle(box, page.w, page.h);
  return <div style={st.frame}><img src={page.url} alt={alt} style={st.image} /></div>;
};

function AddPlan({ named, loadPdf, back, done }) {
  const [pdfFile, setPdfFile] = useState(null);
  const [plan, setPlan] = useState(null);
  const [planName, setPlanName] = useState("");
  const [pages, setPages] = useState(null);
  const [err, setErr] = useState("");
  const [state, setState] = useState("idle"); // idle | reading | sending
  const [sent, setSent] = useState(0);
  const [found, setFound] = useState(false); // the site had the data for this PDF itself
  const [read, setRead] = useState(null);    // the plan was read from the PDF: { pagesText }

  const onData = async (e) => {
    const f = e.target.files?.[0];
    setErr(""); setPlan(null); setFound(false); setRead(null); setPlanName(f?.name || "");
    if (!f) return;
    let raw = null;
    try { raw = JSON.parse(await f.text()); } catch {}
    const clean = sanitizePlan(raw);
    if (!clean) return setErr("That isn't a session plan data file.");
    setPlan(clean);
  };
  const onPdf = async (e) => {
    const f = e.target.files?.[0];
    setErr(""); setPages(null); setPdfFile(f || null);
    if (!f) return;
    setState("reading");
    // A plan the site knows needs no data file: it is found by the PDF's name.
    if (!planName) { const known = await knownPlan(f.name); setPlan(known); setFound(!!known); setRead(null); }
    try { setPages(await pagesOf(f, loadPdf)); }
    catch (x) { setErr(x?.message && /Page \d+ is too/.test(x.message) ? x.message : "Couldn't read that PDF."); }
    finally { setState("idle"); }
  };

  const blocks = plan ? plan.sessions.flatMap((s) => s.blocks) : [];
  const diagrams = blocks.filter((b) => b.box);
  // A data file that names a page the PDF doesn't have is refused.
  const missing = plan && pages ? blocks.find((b) => b.page && b.page > pages.length) : null;

  // The site's copy of the plan in the PDF, to check before it is added.
  const readIt = async () => {
    setErr(""); setState("copying");
    try { const got = await readPlanFromPdf(pdfFile, loadPdf, named); setPlan(got.plan); setRead({ pagesText: got.pagesText }); }
    catch (x) { setErr(x.message); }
    finally { setState("idle"); }
  };
  const canRead = !!pages && !plan && !planName;

  const add = async () => {
    // Say what is missing, so the button never does nothing.
    if (!pages) return setErr(pdfFile ? "That PDF couldn't be read. Choose it again." : "Choose the plan's PDF first.");
    if (!plan) return setErr("The site doesn't have the data for this PDF yet. Tap “Read the plan from this PDF”, or choose its data file.");
    if (missing) return;
    const checked = read ? checkedPlan(plan, read.pagesText, read.sure) : { plan };
    if (checked.amber) setRead({ ...read, sure: checked.amber });
    if (checked.error) return setErr(checked.error);
    setErr(""); setState("sending"); setSent(0);
    try {
      done(await sendPlan({ plan: checked.plan, pages, owner: "club", named, onPage: setSent }));
    } catch (x) { setErr(x.message); setState("idle"); }
  };

  return (<>
    <div className="lib-head">
      <button className="lib-back" aria-label="Back" onClick={back}><ChevronLeft size={18} /></button>
      <h2>Add a club plan</h2>
    </div>
    <div className="note" style={{ marginBottom: 12 }}>Choose the plan the club sent as a PDF. For a plan the site already knows, that is all it needs. For any other, the site reads the plan from the PDF and you check it before it is added. Every team with Session plans on will see it.</div>
    <label className="filebtn">
      <Upload size={16} aria-hidden="true" />{pdfFile ? "Plan PDF: " + pdfFile.name : "Plan PDF"}
      <input type="file" accept="application/pdf,.pdf" aria-label="Plan PDF" onChange={onPdf} />
    </label>
    {state === "reading" && <div className="note" style={{ marginTop: 10 }}>Reading the PDF…</div>}
    {canRead && state !== "reading" && (<>
      <div className="note" style={{ marginTop: 10 }}>The site doesn't have the data for this PDF. It can read the plan from the PDF: you check every line before it is added.</div>
      <button className="btn ghost" style={{ width: "100%", marginTop: 8 }} disabled={state !== "idle"} onClick={readIt}>{state === "copying" ? "Reading the plan… this can take a minute or two" : "Read the plan from this PDF"}</button>
    </>)}
    <details style={{ marginTop: 10 }} open={!!planName}>
      <summary className="lib-note" style={{ cursor: "pointer" }}>Have a plan data file?</summary>
      <label className="filebtn" style={{ marginTop: 8 }}>
        <Upload size={16} aria-hidden="true" />{planName ? "Plan data file: " + planName : found ? "Plan data file (not needed)" : "Plan data file"}
        <input type="file" accept="application/json,.json" aria-label="Plan data file" onChange={onData} />
      </label>
    </details>
    {found && plan && <div className="note" style={{ marginTop: 10 }} role="status">The site has the data for {plan.title}, so no data file is needed.</div>}
    {missing && <div className="lib-err" role="alert">The data file puts “{missing.name}” on page {missing.page}, and this PDF has {pages.length} {pages.length === 1 ? "page" : "pages"}. Check they are the same plan.</div>}
    {err && <div className="lib-err" role="alert">{err}</div>}
    {plan && pages && !missing && (<>
      <div className="sp-title" style={{ marginTop: 14 }}>{plan.title}</div>
      <div className="sp-kind">{plan.sessions.length} {plan.sessions.length === 1 ? "session" : "sessions"} · {blocks.length} blocks · {diagrams.length} diagrams · {pages.length} {pages.length === 1 ? "page" : "pages"}</div>
      {plan.weekOf && isISODate(plan.weekOf) && <div className="sp-kind">Week of {weekLabel(plan.weekOf)}</div>}
      {read ? <PlanCheck plan={plan} onChange={setPlan} pages={pages} pagesText={read.pagesText} /> : (
        <div className="lib-crops">
          {diagrams.map((b, i) => <div key={i}><Crop box={b.box} page={pages[b.page - 1]} alt={`Diagram for ${b.name}`} /><small>{b.name}</small></div>)}
        </div>
      )}
    </>)}
    <button className="btn ds-btn" style={{ width: "100%" }} disabled={state !== "idle"} onClick={add}>
      {state === "sending" ? `Adding… page ${Math.min(sent + 1, pages.length)} of ${pages.length}` : "Add plan"}
    </button>
  </>);
}

// A plan opened in the sheet: its sessions, and "Use on Tue 12 Jan".
function PlanOpened({ data, p, s, occ, index, manage, named, patchLocal, showToast, back, onUsed, onDeleted, onEdit }) {
  const on = planFor(data, s, occ, index);
  const offer = offerFor(data, s, occ, index);
  const mine = offer && offer.plan === p.id ? offer.session : on && on.plan === p.id ? on.session : null;
  const [pick, setPick] = useState(mine ?? p.sessions[0].n);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const of = p.sessions.find((x) => x.n === pick) || p.sessions[0];
  const attached = on && on.plan === p.id && on.session === of.n;
  const act = async (action) => {
    setBusy(true);
    try {
      await savePlanOn({ action, sessionId: s.id, occ, plan: p.id, session: of.n, named, patchLocal });
      if (action === "attach") onUsed(); else { showToast("Plan taken off this training"); setBusy(false); }
    } catch (e) { showToast(e.message); setBusy(false); }
  };
  const del = async () => {
    setBusy(true);
    try {
      const res = await apiFetch("/api/session-plan?id=" + encodeURIComponent(p.id), { method: "DELETE" }, named);
      if (!res.ok) throw new Error(said(await readJson(res), "Couldn't delete the plan. Try again."));
      onDeleted();
    } catch (e) { showToast(e.message); setBusy(false); }
  };
  return (<>
    <div className="lib-head">
      <button className="lib-back" aria-label="Back" onClick={back}><ChevronLeft size={18} /></button>
      <h2>{p.title}</h2>
    </div>
    <div className="sp-kind">{[isClubPlan(p) ? "The club's" : p.reference ? "A coach's PDF, for reference" : p.made === "ai" ? "A coach's own, drafted with the assistant" : "A coach's own", p.weekOf ? weekLabel(p.weekOf) : "", p.ages, p.writtenFor ? `written for ${p.writtenFor}` : ""].filter(Boolean).join(" · ")}</div>
    {p.sessions.length > 1 && (
      <div className="wi-seg lib-tabs" role="tablist" aria-label="Sessions">
        {p.sessions.map((x, i) => <button key={x.n} role="tab" aria-selected={x.n === of.n} className={x.n === of.n ? "on" : ""} onClick={() => setPick(x.n)}>{x.kind === "Game day" ? "Game day" : `Session ${i + 1}`}</button>)}
      </div>
    )}
    <div className="wi-head" style={{ marginTop: 14 }}>
      <span className="label">{mine === of.n ? "This training" : p.weekOf ? `${nth(p.sessions.indexOf(of) + 1)} training that week` : p.reference ? "For reference" : `Session ${p.sessions.indexOf(of) + 1}`}</span>
      {!p.reference && <span className="wi-count">{of.mins} min</span>}
    </div>
    <div className="sp-title">{of.title}</div>
    {!p.reference && <div className="sp-kind">{of.kind}</div>}
    {of.blocks.length > 0 && <div className="sp-mins">{of.blocks.map((b) => <span key={b.n} style={{ flex: b.mins }}>{b.mins}<small>min</small></span>)}</div>}
    <div>
      {of.blocks.map((b, i) => (
        <div className="sp-row lib-block" key={b.n}>
          <span className="sp-n">{String(i + 1).padStart(2, "0")}</span>
          <span className="sp-b"><span className="sp-name">{b.name}</span>{b.tag && <span className="sp-sub">{b.tag}</span>}</span>
          <span className="sp-min">{b.mins} min</span>
        </div>
      ))}
    </div>
    {attached
      ? <button className="btn ghost lib-use" disabled={busy} onClick={() => act("detach")}>Take it off this training</button>
      : <button className={"btn lib-use" + (mine === of.n || mine == null ? "" : " ghost")} disabled={busy} onClick={() => act("attach")}>Use on {dayLabel(occ)}</button>}
    <div className="lib-facts">
      {[["Principle", p.principle], ["Moment", p.moment], ["Skill", p.skill], ["Secondary", p.secondary]].filter(([, v]) => v).map(([k, v]) => (
        <div className="sp-fact" key={k}><span className="sp-k">{k}</span><span className="sp-v">{v}</span></div>
      ))}
    </div>
    {p.kit?.length > 0 && (<>
      <div className="label" style={{ marginTop: 14 }}>Bring</div>
      <div className="sp-kit">{p.kit.map((k) => <span key={k}>{k}</span>)}</div>
    </>)}
    {!isClubPlan(p) && !p.reference && p.pages === 0 && (manage || p.mine) && <button className="btn ghost lib-use" onClick={onEdit}>Edit this session</button>}
    {p.pages > 0 && <div className="lib-note">The plan as sent · {p.pages} {p.pages === 1 ? "page" : "pages"}</div>}
    {!(isClubPlan(p) ? manage : manage || p.mine) ? (isClubPlan(p) ? <div className="lib-note">The club's plans are looked after by your club admin.</div> : null) : sure
      ? <div className="row2" style={{ marginTop: 12 }}><button className="btn ghost" onClick={() => setSure(false)}>Keep it</button><button className="btn danger" disabled={busy} onClick={del}>Delete for every team</button></div>
      : <button className="lib-del" onClick={() => setSure(true)}><Trash2 size={14} />Delete this plan from the library</button>}
  </>);
}

// ---- a coach's own ----------------------------------------------------------
const SPACES = ["A quarter of a pitch", "Half a pitch", "A full pitch", "A small court or hall"];
const KIT = ["Balls", "Bibs", "Cones", "Poles", "Mini goals", "Full-size goals"];
const LEVELS = [["mixed", "A mix"], ["new", "Mostly new"], ["experienced", "Mostly experienced"]];
const Chips = ({ label, options, on, tap }) => (
  <div className="lib-foc" role="group" aria-label={label}>
    {options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return <button key={v} type="button" aria-pressed={on(v)} className={on(v) ? "on" : ""} onClick={() => tap(v)}>{t}</button>; })}
  </div>
);
const pointsText = (pts) => (pts || []).map((p) => `${p.word}: ${p.line}`).join("\n");
const pointsOf = (t) => t.split("\n").map((l) => { const i = l.indexOf(":"); return i > 0 ? { word: l.slice(0, i).trim(), line: l.slice(i + 1).trim() } : null; }).filter((p) => p && p.word && p.line);
const setupOf = (b, k) => { const r = (b.setup || []).find((x) => x.k === k); return r && typeof r.v === "string" ? r.v : ""; };

// Make my own: a few questions, a session drafted from the answers, and the
// draft for the coach to change before it is kept. `done(id)` once kept.
function OwnPlan({ data, named, focus, focuses, occ, back, done }) {
  const [a, setA] = useState({ focus: focus || focuses[0] || "", players: Math.min(40, Math.max(2, (data.players || []).length || 12)), mins: 60, space: SPACES[0], kit: ["Balls", "Bibs", "Cones"], level: "mixed", notes: "" });
  const [plan, setPlan] = useState(null);
  const [state, setState] = useState("idle"); // idle | drafting | saving
  const [err, setErr] = useState("");
  const set = (k, v) => setA((x) => ({ ...x, [k]: v }));

  const draft = async () => {
    setErr(""); setState("drafting");
    try {
      const res = await apiFetch("/api/session-plan/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: a }) }, named);
      const j = await readJson(res);
      if (!res.ok || !j?.plan) throw new Error(said(j, "Couldn't draft a session. Try again."));
      setPlan(j.plan);
    } catch (x) { setErr(x.message); }
    setState("idle");
  };

  if (!plan) {
    return (<>
      <div className="lib-head"><button className="lib-back" aria-label="Back" onClick={back}><ChevronLeft size={18} /></button><h2>Make my own</h2></div>
      <div className="note" style={{ marginBottom: 12 }}>Answer a few questions and the assistant drafts a session for you to check and change. Don't name any players.</div>
      <div className="field"><label htmlFor="own-focus">Focus</label>
        {focuses.length
          ? <select id="own-focus" className="inp" value={a.focus} onChange={(e) => set("focus", e.target.value)}>{focuses.map((f) => <option key={f}>{f}</option>)}</select>
          : <input id="own-focus" className="inp" value={a.focus} maxLength={80} placeholder="Passing and receiving" onChange={(e) => set("focus", e.target.value)} />}
      </div>
      <div className="row2">
        <div className="field"><label htmlFor="own-players">Players coming</label><input id="own-players" className="inp" type="number" inputMode="numeric" min={2} max={40} value={a.players} onChange={(e) => set("players", Number(e.target.value))} /></div>
        <div className="field"><label htmlFor="own-mins">Minutes</label><input id="own-mins" className="inp" type="number" inputMode="numeric" min={20} max={120} step={5} value={a.mins} onChange={(e) => set("mins", Number(e.target.value))} /></div>
      </div>
      <div className="field"><label htmlFor="own-space">Space</label><select id="own-space" className="inp" value={a.space} onChange={(e) => set("space", e.target.value)}>{SPACES.map((x) => <option key={x}>{x}</option>)}</select></div>
      <div className="field"><label>Kit you have</label><Chips label="Kit you have" options={KIT} on={(k) => a.kit.includes(k)} tap={(k) => set("kit", a.kit.includes(k) ? a.kit.filter((x) => x !== k) : [...a.kit, k])} /></div>
      <div className="field"><label>The group</label><Chips label="The group" options={LEVELS} on={(v) => a.level === v} tap={(v) => set("level", v)} /></div>
      <div className="field"><label htmlFor="own-notes">Anything else</label><textarea id="own-notes" className="inp" rows={2} maxLength={400} value={a.notes} placeholder="We lose the ball when we're pressed" onChange={(e) => set("notes", e.target.value)} /></div>
      {err && <div className="lib-err" role="alert">{err}</div>}
      <button className="btn ds-btn" style={{ width: "100%" }} disabled={state !== "idle" || !a.focus.trim() || !(a.players >= 2) || !(a.mins >= 20)} onClick={draft}>
        <Sparkles size={16} style={{ verticalAlign: "-3px", marginRight: 6 }} />{state === "drafting" ? "Drafting your session…" : "Draft my session"}
      </button>
      <div className="lib-note">Your answers and the team's age group are sent to the assistant. Nothing about a player is.</div>
    </>);
  }

  return <PlanEditor start={plan} heading="Your session" asked={a.mins}
    note="Drafted by the assistant from your answers. Check it, and change anything, before you use it."
    saveLabel={`Save and use on ${dayLabel(occ)}`} save={async (clean) => done(await sendPlan({ plan: clean, owner: "coach", made: "ai", named }))}
    back={() => setPlan(null)} backLabel="Back to the questions" second="Change my answers" />;
}

// A coach's own session as a form: every line can be changed. `save(clean)`
// keeps it; a refusal is shown and the form stays as it was.
function PlanEditor({ start, heading, note, asked, saveLabel, save, back, backLabel, second }) {
  const [plan, setPlan] = useState(start);
  const [state, setState] = useState("idle"); // idle | saving
  const [err, setErr] = useState("");
  const of = plan.sessions[0];
  const total = of.blocks.reduce((n, b) => n + (Number(b.mins) || 0), 0);
  const setBlock = (i, patch) => setPlan((p) => ({ ...p, sessions: [{ ...p.sessions[0], blocks: p.sessions[0].blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)) }] }));
  const setSetup = (i, k, v) => setBlock(i, { setup: [...(of.blocks[i].setup || []).filter((r) => r.k !== k), ...(v.trim() ? [{ k, v }] : [])] });
  const drop = (i) => setPlan((p) => ({ ...p, sessions: [{ ...p.sessions[0], blocks: p.sessions[0].blocks.filter((_, j) => j !== i) }] }));
  const go = async () => {
    setErr(""); setState("saving");
    const clean = sanitizePlan({ ...plan, sessions: [{ ...of, title: plan.title, mins: total, blocks: of.blocks.map((b) => ({ ...b, mins: Number(b.mins) })) }] });
    if (!clean) { setErr("Give the session a title, and every block a name and its minutes."); return setState("idle"); }
    try { await save(clean); }
    catch (x) { setErr(x.message); setState("idle"); }
  };
  const F = ({ id, label, children }) => <div className="field"><label htmlFor={id}>{label}</label>{children}</div>;
  return (<>
    <div className="lib-head"><button className="lib-back" aria-label={backLabel} onClick={back}><ChevronLeft size={18} /></button><h2>{heading}</h2></div>
    <div className="note" style={{ marginBottom: 12 }}>{note}</div>
    {F({ id: "own-title", label: "Title", children: <input id="own-title" className="inp" maxLength={80} value={plan.title} onChange={(e) => setPlan((p) => ({ ...p, title: e.target.value }))} /> })}
    {of.blocks.map((b, i) => (
      <fieldset className="own-block" key={b.n} aria-label={`Block ${i + 1}`}>
        <div className="wi-head"><span className="label">Block {i + 1}{b.tag ? ` · ${b.tag}` : ""}</span>
          {of.blocks.length > 1 && <button type="button" className="ghostlink" style={{ padding: 0 }} onClick={() => drop(i)}>Remove</button>}</div>
        <div className="own-two">
          {F({ id: `own-name-${i}`, label: "Name", children: <input id={`own-name-${i}`} className="inp" maxLength={80} value={b.name} onChange={(e) => setBlock(i, { name: e.target.value })} /> })}
          {F({ id: `own-min-${i}`, label: "Min", children: <input id={`own-min-${i}`} className="inp" type="number" inputMode="numeric" min={1} max={120} value={b.mins} onChange={(e) => setBlock(i, { mins: e.target.value === "" ? "" : Number(e.target.value) })} /> })}
        </div>
        {F({ id: `own-area-${i}`, label: "Area", children: <input id={`own-area-${i}`} className="inp" value={setupOf(b, "Area")} onChange={(e) => setSetup(i, "Area", e.target.value)} /> })}
        {F({ id: `own-pl-${i}`, label: "Players", children: <input id={`own-pl-${i}`} className="inp" value={setupOf(b, "Players")} onChange={(e) => setSetup(i, "Players", e.target.value)} /> })}
        {F({ id: `own-mark-${i}`, label: "Mark out", children: <input id={`own-mark-${i}`} className="inp" value={setupOf(b, "Mark out")} onChange={(e) => setSetup(i, "Mark out", e.target.value)} /> })}
        {F({ id: `own-rules-${i}`, label: "How it works (a line each)", children: <textarea id={`own-rules-${i}`} className="inp" rows={4} value={(b.rules || []).join("\n")} onChange={(e) => setBlock(i, { rules: e.target.value.split("\n") })} /> })}
        {F({ id: `own-pts-${i}`, label: "Coaching points (cue: what to say)", children: <textarea id={`own-pts-${i}`} className="inp" rows={3} defaultValue={pointsText(b.points)} onChange={(e) => setBlock(i, { points: pointsOf(e.target.value) })} /> })}
        {F({ id: `own-ask-${i}`, label: "Ask", children: <input id={`own-ask-${i}`} className="inp" value={b.ask || ""} onChange={(e) => setBlock(i, { ask: e.target.value })} /> })}
        <div className="row2">
          {F({ id: `own-easy-${i}`, label: "Easier", children: <input id={`own-easy-${i}`} className="inp" value={b.easier || ""} onChange={(e) => setBlock(i, { easier: e.target.value })} /> })}
          {F({ id: `own-hard-${i}`, label: "Harder", children: <input id={`own-hard-${i}`} className="inp" value={b.harder || ""} onChange={(e) => setBlock(i, { harder: e.target.value })} /> })}
        </div>
      </fieldset>
    ))}
    <div className="lib-note" role="status">{total} minutes in {of.blocks.length} {of.blocks.length === 1 ? "block" : "blocks"}{asked && total !== asked ? ` (you asked for ${asked})` : ""}. Kept in the coaches' library, where every team's coaches can use it.</div>
    {err && <div className="lib-err" role="alert">{err}</div>}
    <button className="btn lib-use" disabled={state !== "idle"} onClick={go}>{state === "saving" ? "Saving…" : saveLabel}</button>
    {second && <button className="btn ghost lib-use" disabled={state !== "idle"} onClick={back}>{second}</button>}
  </>);
}

// A coach's own drafted session opened again to change. `done()` once kept.
function EditPlan({ id, named, back, done }) {
  const [plan, setPlan] = useState(undefined); // undefined while it is read, null when it could not be
  useEffect(() => {
    let live = true;
    apiFetch("/api/session-plan?id=" + encodeURIComponent(id), { cache: "no-store" }, named)
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (live) setPlan(j?.plan?.canEdit ? j.plan : null); }).catch(() => { if (live) setPlan(null); });
    return () => { live = false; };
  }, [id]);
  if (!plan) {
    return (<>
      <div className="lib-head"><button className="lib-back" aria-label="Back" onClick={back}><ChevronLeft size={18} /></button><h2>Edit session</h2></div>
      {plan === undefined ? <div className="note">Loading the session…</div> : <div className="lib-err" role="alert">This session can't be edited here.</div>}
    </>);
  }
  return <PlanEditor start={plan} heading="Edit session" note="Change any line. The changes show for every coach who uses this session, on every training it is on."
    saveLabel="Save changes" save={async (clean) => { await sendPlan({ plan: clean, owner: "coach", replace: id, named }); done(); }} back={back} backLabel="Back" />;
}

// A PDF of the coach's own kept for reference: its pages, a title and a focus.
function RefPdf({ named, loadPdf, focus, focuses, occ, back, done }) {
  const [file, setFile] = useState(null);
  const [pages, setPages] = useState(null);
  const [title, setTitle] = useState("");
  const [foc, setFoc] = useState(focus || "");
  const [state, setState] = useState("idle"); // idle | reading | sending
  const [sent, setSent] = useState(0);
  const [err, setErr] = useState("");
  const onPdf = async (e) => {
    const f = e.target.files?.[0];
    setErr(""); setPages(null); setFile(f || null);
    if (!f) return;
    if (!title) setTitle(f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").slice(0, 80));
    setState("reading");
    try {
      const got = await pagesOf(f, loadPdf);
      if (got.length > 20) throw new Error("That PDF has more than 20 pages. Keep the pages you coach from.");
      setPages(got);
    } catch (x) { setErr(/Page \d+ is too|more than 20/.test(x?.message || "") ? x.message : "Couldn't read that PDF."); }
    setState("idle");
  };
  const add = async () => {
    setErr(""); setState("sending"); setSent(0);
    const plan = sanitizePlan({ format: PLAN_FORMAT, version: 1, title, reference: true, source: { file: file?.name || "", pages: pages.length }, focus: foc ? { skill: foc } : {} });
    try { await done(await sendPlan({ plan, pages, owner: "coach", named, onPage: setSent })); }
    catch (x) { setErr(x.message); setState("idle"); }
  };
  return (<>
    <div className="lib-head"><button className="lib-back" aria-label="Back" onClick={back}><ChevronLeft size={18} /></button><h2>A PDF for reference</h2></div>
    <div className="note" style={{ marginBottom: 12 }}>Keep a session you already have as a PDF. It is shown as its pages: nothing is read out of it or rewritten.</div>
    <label className="filebtn"><Upload size={16} aria-hidden="true" />{file ? "PDF: " + file.name : "Choose a PDF"}
      <input type="file" accept="application/pdf,.pdf" aria-label="Reference PDF" onChange={onPdf} /></label>
    {state === "reading" && <div className="note" style={{ marginTop: 10 }}>Reading the PDF…</div>}
    <div className="field" style={{ marginTop: 12 }}><label htmlFor="ref-title">Title</label><input id="ref-title" className="inp" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
    {focuses.length > 0 && (
      <div className="field"><label htmlFor="ref-focus">Focus</label>
        <select id="ref-focus" className="inp" value={foc} onChange={(e) => setFoc(e.target.value)}><option value="">No focus</option>{focuses.map((f) => <option key={f}>{f}</option>)}</select></div>
    )}
    {pages && <div className="lib-note">{pages.length} {pages.length === 1 ? "page" : "pages"}. Kept in the coaches' library, where every team's coaches can use it.</div>}
    {err && <div className="lib-err" role="alert">{err}</div>}
    <button className="btn lib-use" disabled={!pages || !title.trim() || state !== "idle"} onClick={add}>
      {state === "sending" ? `Adding… page ${Math.min(sent + 1, pages.length)} of ${pages.length}` : `Add and use on ${dayLabel(occ)}`}
    </button>
  </>);
}

// Bottom sheet "Session plans". payload: { sessionId, occ }.
// Plans this coach emailed to the club (lib/planInbox.js) that a club admin
// has still to review, said quietly.
function Emailed({ named }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let live = true;
    apiFetch("/api/session-plan/inbox?mine=1", { cache: "no-store" }, named)
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && Array.isArray(j?.items)) setItems(j.items.filter((i) => i.state !== "added")); }).catch(() => {});
    return () => { live = false; };
  }, []); // once, when the chooser opens
  return items.map((i) => <div className="note" style={{ marginTop: 8 }} key={i.id}>You emailed {i.title}. A club admin will review it before it is in the library.</div>);
}

export function SessionPlansSheet({ data, payload, named, setModal, patchLocal, showToast, close, loadPdf }) {
  const s = (data.sessions || []).find((x) => x.id === payload.sessionId);
  const occ = payload.occ;
  const [index, reload, manage] = usePlanIndex(named);
  const [view, setView] = useState(payload.edit ? { at: "edit", id: payload.edit } : { at: "list" }); // list | plan (id) | edit (id) | add | own | ref
  const [saving, setSaving] = useState(false);
  if (!s) return null;
  const openPlan = () => setModal({ type: "sessionPlan", payload: { sessionId: s.id, occ } });
  const list = () => setView({ at: "list" });
  const focuses = focusList(index || []);
  const focus = focusFor(data, occ, index || []);
  // A coach's own, once kept, goes straight onto this training.
  const useNew = async (id) => { await savePlanOn({ action: "attach", sessionId: s.id, occ, plan: id, session: 1, named, patchLocal }); openPlan(); };

  if (view.at === "add") return <AddPlan {...{ named, loadPdf }} back={list} done={(id) => { reload(); setView({ at: "plan", id }); }} />;
  if (view.at === "edit") return <EditPlan id={view.id} named={named} back={() => setView({ at: "plan", id: view.id })} done={() => { showToast("Session saved"); reload(); setView({ at: "plan", id: view.id }); }} />;
  if (view.at === "own") return <OwnPlan {...{ data, named, focus, focuses, occ }} back={list} done={useNew} />;
  if (view.at === "ref") return <RefPdf {...{ named, loadPdf, focus, focuses, occ }} back={list} done={useNew} />;
  const opened = view.at === "plan" ? (index || []).find((p) => p.id === view.id) : null;
  if (view.at === "plan" && index && opened) {
    return <PlanOpened {...{ data, p: opened, s, occ, index, manage, named, patchLocal, showToast }} back={list} onUsed={openPlan} onEdit={() => setView({ at: "edit", id: opened.id })}
      onDeleted={() => { showToast("Plan deleted"); reload(); list(); }} />;
  }

  const pickFocus = async (f) => {
    if (saving || f === focus) return;
    setSaving(true);
    try {
      const res = await apiFetch("/api/session-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "focus", occ, focus: f }) }, named);
      const j = await readJson(res);
      if (!res.ok) throw new Error(said(j, "Couldn't save. Try again."));
      patchLocal((d) => ({ ...d, planFocus: j?.planFocus || {} }));
    } catch (e) { showToast(e.message); }
    setSaving(false);
  };
  const { club, own } = plansForFocus(index || [], focus, occ);
  const Section = ({ title, plans }) => (plans.length ? (<>
    <div className="lib-sec"><span className="label">{title}</span><span className="wi-count">{plans.length}</span></div>
    {plans.map((p) => <LibRow key={p.id} p={p} now={isClubPlan(p) && planHoldsWeek(p, occ)} onOpen={() => setView({ at: "plan", id: p.id })} />)}
  </>) : null);
  return (<>
    <div className="sh-head"><h2>Session plans</h2><button className="xbtn" aria-label="Close" onClick={close}><X size={18} /></button></div>
    <div className="lib-for">For training on {dayLabel(occ)}{s.time ? ` · ${s.time}` : ""}</div>
    {index === undefined && <div className="note" style={{ marginTop: 14 }}>Loading the plans…</div>}
    {index === null && <div className="lib-err" role="alert">Couldn't load the plans. <button className="ghostlink" style={{ padding: 0 }} onClick={reload}>Try again</button></div>}
    {index && (<>
      {focuses.length > 0 && (<>
        <div className="lib-sec"><span className="label">Focus for the week</span></div>
        <Chips label="Focus for the week" options={focuses} on={(f) => f === focus} tap={pickFocus} />
      </>)}
      {focuses.length === 0 && <div className="note" style={{ marginTop: 14 }}>The club hasn't added any plans yet. You can still make your own.</div>}
      <Section title={focus ? "The club's sessions" : "The club's plans"} plans={club} />
      {focus && club.length === 0 && focuses.length > 0 && <div className="note" style={{ marginTop: 12 }}>The club has no session for this focus.</div>}
      <Section title="Coaches' own" plans={own} />
      <div className="lib-sec"><span className="label">Your own</span></div>
      <button className="btn ghost lib-add" style={{ marginTop: 8 }} onClick={() => setView({ at: "own" })}><Sparkles size={16} />Make my own</button>
      <button className="btn ghost lib-add" style={{ marginTop: 8 }} onClick={() => setView({ at: "ref" })}><FileText size={16} />Add a PDF for reference</button>
      <Emailed named={named} />
      {manage && <button className="btn ghost lib-add" onClick={() => setView({ at: "add" })}><Plus size={16} />Add a club plan</button>}
    </>)}
    <div className="lib-note">The club's plan for a week is offered on that week's trainings, in date order. Nothing goes on a training until you tap.</div>
  </>);
}

// ---- the takeover -----------------------------------------------------------
// The pages of a plan as pictures, read once when the plan opens so the rest
// of the session needs no signal: { [n]: { url, w, h } }.
function usePlanPages(id, count, named) {
  const [pages, setPages] = useState({});
  useEffect(() => {
    if (!id || !count) return undefined;
    let live = true;
    const urls = [];
    (async () => {
      for (let n = 1; n <= count; n++) {
        try {
          const res = await apiFetch(`/api/session-plan/page?id=${encodeURIComponent(id)}&n=${n}`, {}, named);
          if (!res.ok) continue;
          const w = Number(res.headers?.get?.("X-Page-Width")) || PAGE_W, h = Number(res.headers?.get?.("X-Page-Height")) || Math.round(PAGE_W * 9 / 16);
          const url = URL.createObjectURL(await res.blob());
          urls.push(url);
          if (live) setPages((p) => ({ ...p, [n]: { url, w, h } }));
        } catch {}
      }
    })();
    return () => { live = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [id, count]);
  return pages;
}

// A countdown from a block's minutes, on this phone only: not saved, and gone
// when the coach leaves the block. While it runs the screen is kept awake
// where the browser can.
function useClock(mins) {
  const total = mins * 60;
  const [left, setLeft] = useState(total);
  const [running, setRunning] = useState(false);
  const endAt = useRef(0);
  useEffect(() => {
    if (!running) return undefined;
    const tick = () => {
      const rest = Math.max(0, Math.round((endAt.current - Date.now()) / 1000));
      setLeft(rest);
      if (rest === 0) setRunning(false);
    };
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    if (!running || typeof navigator === "undefined" || !navigator.wakeLock?.request) return undefined;
    let lock = null, gone = false;
    const take = () => navigator.wakeLock.request("screen").then((l) => { if (gone) l.release().catch(() => {}); else lock = l; }).catch(() => {});
    const drop = () => { if (lock) { lock.release().catch(() => {}); lock = null; } };
    // The lock goes when the tab is hidden; it is taken again when it shows.
    const seen = () => { if (document.visibilityState === "visible") take(); else drop(); };
    take();
    document.addEventListener("visibilitychange", seen);
    return () => { gone = true; document.removeEventListener("visibilitychange", seen); drop(); };
  }, [running]);
  const start = () => { endAt.current = Date.now() + (left > 0 ? left : total) * 1000; if (left === 0) setLeft(total); setRunning(true); };
  const pause = () => setRunning(false);
  return { left, total, running, start, pause, state: running ? "running" : left === 0 ? "done" : left === total ? "ready" : "paused" };
}

function PageView({ page, n, close }) {
  const [zoom, setZoom] = useState(1);
  return (
    <div className="sp-page" role="dialog" aria-label={`Page ${n} of the plan as sent`}>
      <div className="sp-pagehead">
        <span>Page {n} of the plan as sent</span>
        <button aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.75))}><ZoomOut size={18} /></button>
        <button aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z + 0.75))}><ZoomIn size={18} /></button>
        <button aria-label="Close" onClick={close}><X size={18} /></button>
      </div>
      <div className="sp-pagebody">
        <img src={page.url} alt={`Page ${n} of the plan`} style={{ width: `${zoom * 100}%` }} onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2.5))} />
      </div>
    </div>
  );
}

function BlockScreen({ plan, session, at, ageGroup, pages, back, go }) {
  const b = session.blocks[at];
  const last = at === session.blocks.length - 1;
  const nextB = last ? null : session.blocks[at + 1];
  const [tab, setTab] = useState("setup");
  const [more, setMore] = useState(false);
  const [whole, setWhole] = useState(false);
  const [ticked, setTicked] = useState(() => new Set());
  const clock = useClock(b.mins);
  const page = b.page ? pages[b.page] : null;
  const gameDay = !b.setup && !b.points; // a tile of a game day: its lists are the session's
  const startBlock = () => { setTab("coach"); if (!clock.running) clock.start(); };
  const tick = (i) => setTicked((t) => { const n = new Set(t); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const clockBtn = clock.state === "running" ? ["Pause", Pause, clock.pause, " pause"]
    : clock.state === "paused" ? ["Resume", Play, clock.start, ""]
    : clock.state === "done" ? ["Restart", RotateCcw, clock.start, ""]
    : ["Start", Play, clock.start, ""];
  const ClockIcon = clockBtn[1];
  return (
    <div className="sp-col foot">
      <header className="head">
        <button className="backbtn" aria-label="Back to the plan" onClick={back}><X size={18} /></button>
        <div className="hbody">
          <div className="hname sub">{b.name}</div>
          <div className="hkick">{[b.tag, `${b.mins} min`, `block ${at + 1} of ${session.blocks.length}`].filter(Boolean).join(" · ")}</div>
        </div>
      </header>
      <div className="wrap">
        <div className="sp-prog" aria-hidden="true">
          {session.blocks.map((x, i) => <i key={x.n} className={i < at ? "done" : i === at ? "now" : ""} style={{ flex: x.mins }} />)}
        </div>
        <div className="wi-seg sp-seg" role="tablist" aria-label="Set up or coach">
          <button role="tab" aria-selected={tab === "setup"} className={tab === "setup" ? "on" : ""} onClick={() => setTab("setup")}>Set up</button>
          <button role="tab" aria-selected={tab === "coach"} className={tab === "coach" ? "on" : ""} onClick={() => setTab("coach")}>Coach</button>
        </div>

        {tab === "setup" && (<>
          {b.box && page && (
            <div className="card sp-dia">
              <button aria-label={`Open page ${b.page} of the plan as sent`} onClick={() => setWhole(true)}><Crop box={b.box} page={page} alt={b.caption || `Diagram for ${b.name}`} /></button>
            </div>
          )}
          {b.box && !page && <div className="card quiet">Loading the diagram…</div>}
          {b.setup?.length > 0 && (
            <div className="card sp-pad">
              <div className="label">Set up</div>
              {b.setup.map((row, i) => <div className="sp-fact" key={i}><span className="sp-k">{row.k}</span><span className="sp-v">{valueForAge(row.v, ageGroup)}</span></div>)}
            </div>
          )}
          {b.rules.length > 0 && (
            <div className="card sp-pad">
              <div className="label">How it works</div>
              <ol className="sp-steps">{b.rules.map((r, i) => <li key={i}><span>{r}</span></li>)}</ol>
            </div>
          )}
          {gameDay && session.conditions?.length > 0 && (
            <div className="card sp-pad"><div className="label">Game conditions</div><ul className="sp-list">{session.conditions.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
          )}
          {(b.link || b.more) && (
            <div className="card sp-pad" style={{ paddingTop: 4, paddingBottom: more ? 14 : 4 }}>
              <button className="sp-more" aria-expanded={more} onClick={() => setMore((m) => !m)}><span className="label">More from the plan</span><ChevronDown size={16} /></button>
              {more && b.link && <div className="sp-moretext">{b.link}</div>}
              {more && b.more && <div className="sp-moretext">{b.more}</div>}
            </div>
          )}
        </>)}

        {tab === "coach" && (<>
          <div className="card sp-clock">
            <div className={"sp-time" + (clock.running ? " live" : "")} role="timer" aria-label="Time left in this block">{mmss(clock.left)}</div>
            <div className="sp-tmeta"><b>{clock.state === "done" ? "Time" : clock.state === "running" ? "Running" : clock.state === "paused" ? "Paused" : "Ready"}</b>{b.mins} min block</div>
            <button className={"sp-go" + clockBtn[3]} onClick={clockBtn[2]}><ClockIcon size={16} />{clockBtn[0]}</button>
          </div>
          {b.stages?.length > 0 && (
            <div className="sp-stages">{b.stages.map((st, i) => <span key={i} style={{ flex: st.mins }}>{st.name}<small>{st.mins} min</small></span>)}</div>
          )}
          {b.points?.length > 0 && (
            <div className="card sp-cues">
              <div className="label">Coaching points</div>
              {b.points.map((p, i) => <div className="sp-cue" key={i}><div className="sp-cw">{p.word}</div><div className="sp-cl">{p.line}</div></div>)}
            </div>
          )}
          {b.ask && <div className="card sp-ask"><div className="label">Ask</div><div className="sp-q">{b.ask}</div></div>}
          {(b.easier || b.harder) && (
            <div className="row2 sp-two">
              {b.easier && <div className="sp-step easier"><div className="k"><ArrowDown size={12} />Easier</div><div className="v">{b.easier}</div></div>}
              {b.harder && <div className="sp-step harder"><div className="k"><ArrowUp size={12} />Harder</div><div className="v">{b.harder}</div></div>}
            </div>
          )}
          {gameDay && b.rules.length > 0 && (
            <div className="card sp-pad"><div className="label">How it works</div><ol className="sp-steps">{b.rules.map((r, i) => <li key={i}><span>{r}</span></li>)}</ol></div>
          )}
          {gameDay && session.lookFor?.length > 0 && (
            <div className="card sp-cues">
              <div className="label">Look for this week</div>
              {session.lookFor.map((t, i) => (
                <button key={i} className={"sp-look" + (ticked.has(i) ? " on" : "")} aria-pressed={ticked.has(i)} onClick={() => tick(i)}><span className="sp-tick"><Check size={14} /></span><span>{t}</span></button>
              ))}
            </div>
          )}
          {gameDay && session.style?.length > 0 && (
            <div className="card sp-pad"><div className="label">Coaching style</div><ul className="sp-list">{session.style.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
          )}
        </>)}
      </div>
      <div className="sp-foot"><div>
        {tab === "setup"
          ? <button className="btn" onClick={startBlock}>Start block</button>
          : last ? <button className="btn" onClick={back}>Finish session</button>
          : <button className="btn" onClick={() => go(at + 1)}>Next: {nextB.name} · {nextB.mins} min</button>}
      </div></div>
      {whole && page && <PageView page={page} n={b.page} close={() => setWhole(false)} />}
    </div>
  );
}

// The full-screen plan for one training. `close` goes back to the training;
// `change` opens the chooser.
// `unity`, on a team that uses the Unity Cup, opens it for this
// training: offered on a plan's game day, whose games it can run.
export default function SessionPlan({ data, sessionId, occ, named, close, change, unity }) {
  const s = (data.sessions || []).find((x) => x.id === sessionId);
  const at = s?.plans?.[occ];
  // undefined while the plan is read, null when it could not be.
  const [plan, setPlan] = useState(undefined);
  const [tries, setTries] = useState(0);
  const [block, setBlock] = useState(null); // the open block's place, or null for the plan
  const [whole, setWhole] = useState(null); // a reference PDF's page shown whole
  useEffect(() => {
    if (!at?.plan) { setPlan(null); return undefined; }
    let live = true;
    setPlan(undefined);
    apiFetch("/api/session-plan?id=" + encodeURIComponent(at.plan), { cache: "no-store" }, named)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live) setPlan(j?.plan || null); })
      .catch(() => { if (live) setPlan(null); });
    return () => { live = false; };
  }, [at?.plan, tries]);
  const pages = usePlanPages(plan?.id, plan?.source?.pages, named);
  const session = useMemo(() => plan?.sessions.find((x) => x.n === at?.session) || null, [plan, at?.session]);
  const scroller = useRef(null);
  const show = (i) => { setBlock(i); if (scroller.current) scroller.current.scrollTop = 0; };
  const ageGroup = data.team?.ageGroup;

  let body;
  if (plan === undefined) body = <div className="wrap"><div className="card quiet">Loading the plan…</div></div>;
  else if (!plan || !session) {
    body = (
      <div className="wrap"><div className="card"><div className="empty">
        <div className="disp">Couldn't load this plan</div>
        <div className="note">Check your connection and try again.</div>
        <button className="softbtn" onClick={() => setTries((n) => n + 1)}>Try again</button>
      </div></div></div>
    );
  } else if (plan.reference) {
    body = (
      <div className="wrap">
        <div className="card sp-blocks" style={{ paddingBottom: 12 }}>
          <div className="wk-head">
            <span className="label">PDF for reference</span>
            <button className="ghostlink" style={{ padding: "4px 0" }} onClick={() => change()}>Change plan</button>
          </div>
          <div className="sp-title">{plan.title}</div>
          <div className="sp-kind">A coach's own PDF, shown as it was added</div>
        </div>
        {Array.from({ length: plan.source.pages }, (_, i) => i + 1).map((n) => (pages[n]
          ? <button className="sp-ref" key={n} aria-label={`Open page ${n}`} onClick={() => setWhole(n)}><img src={pages[n].url} alt={`Page ${n} of ${plan.title}`} /></button>
          : <div className="card quiet" key={n}>Loading page {n}…</div>))}
        {whole && pages[whole] && <PageView page={pages[whole]} n={whole} close={() => setWhole(null)} />}
      </div>
    );
  } else if (block != null) {
    return (
      <div className="sp-take" ref={scroller}>
        <BlockScreen key={block} {...{ plan, session, at: block, ageGroup, pages }} back={() => show(null)} go={show} />
      </div>
    );
  } else {
    const f = plan.focus || {};
    const idx = plan.sessions.indexOf(session);
    const second = (b) => {
      const players = b.setup?.find((r) => r.k === "Players");
      return players ? [b.tag, valueForAge(players.v, ageGroup)].filter(Boolean).join(" · ") : [b.tag, b.rules[0]].filter(Boolean).join(" · ");
    };
    body = (
      <div className="wrap">
        <div className="card sp-blocks">
          <div className="wk-head">
            <span className="label">{plan.owner === "coach" ? "Coach's own" : `Session ${idx + 1}`} · {session.mins} min</span>
            <span style={{ display: "flex", gap: 14 }}>
              {plan.canEdit && <button className="ghostlink" style={{ padding: "4px 0" }} onClick={() => change(plan.id)}>Edit</button>}
              <button className="ghostlink" style={{ padding: "4px 0" }} onClick={() => change()}>Change plan</button>
            </span>
          </div>
          <div className="sp-title">{session.title}</div>
          <div className="sp-kind">{plan.made === "ai" ? "Drafted with the assistant from a coach's answers. Not the club's plan." : session.kind}</div>
          <div className="sp-mins">{session.blocks.map((b) => <span key={b.n} style={{ flex: b.mins }}>{b.mins}<small>min</small></span>)}</div>
          <div>
            {session.blocks.map((b, i) => (
              <button className="sp-row" key={b.n} onClick={() => show(i)}>
                <span className="sp-n">{String(i + 1).padStart(2, "0")}</span>
                <span className="sp-b"><span className="sp-name">{b.name}</span><span className="sp-sub one">{second(b)}</span></span>
                <span className="sp-min">{b.mins} min</span>
                <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
              </button>
            ))}
          </div>
        </div>

        <button className="btn sp-start" onClick={() => show(0)}>Start session</button>
        {session.kind === "Game day" && unity && (<>
          <button className="btn ghost sp-start" style={{ marginTop: 0 }} onClick={unity}><Trophy size={18} />Unity Cup</button>
          <div className="note" style={{ margin: "-4px 2px 0" }}>Run today's games as the Unity Cup: teams that change every round, and points for every player.</div>
        </>)}

        {(f.principle || f.points?.length > 0) && (
          <div className="card focuscard">
            <div className="label">This week's focus</div>
            {f.principle && <div className="fc-title">{f.principle}</div>}
            {f.principleLine && <div className="fc-q">{f.principleLine}</div>}
            {f.points?.length > 0 && <div style={{ marginTop: 8 }}>{f.points.map((p, i) => <div className="sp-fp" key={i}><b>{p.word}</b><span>{p.title}</span></div>)}</div>}
            <div className="fc-foot">{[plan.title, f.moment].filter(Boolean).join(" · ")}</div>
          </div>
        )}
        {session.lookFor?.length > 0 && <div className="card sp-pad"><div className="label">Look for this week</div><ul className="sp-list">{session.lookFor.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
        {session.conditions?.length > 0 && <div className="card sp-pad"><div className="label">Game conditions</div><ul className="sp-list">{session.conditions.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
        {plan.kit?.length > 0 && <div className="card sp-pad"><div className="label">Bring</div><div className="sp-kit">{plan.kit.map((k) => <span key={k}>{k}</span>)}</div></div>}
      </div>
    );
  }
  return (
    <div className="sp-take" ref={scroller}>
      <div className="sp-col">
        <header className="head">
          <button className="backbtn" aria-label="Back" onClick={close}><ChevronLeft size={18} /></button>
          <div className="hbody">
            <div className="hname sub">Session plan</div>
            <div className="hkick">{s ? `${dayLabel(occ).replace(" ", ", ")}${s.time ? ` · ${s.time}${s.endTime ? ` – ${s.endTime}` : ""}` : ""}` : ""}</div>
          </div>
        </header>
        {body}
      </div>
    </div>
  );
}
