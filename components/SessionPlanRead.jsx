"use client";
// A club plan read from its PDF alone, for whoever looks after the club's
// plans (components/SessionPlan.jsx's Add a club plan, and /admin's):
//
//   readPlanFromPdf   the PDF's words page by page, then the site's copy of
//                     the plan (/api/session-plan/convert). Nothing is saved.
//   PlanCheck         the copy as a form: every line can be changed, and a
//                     line that is not on its page as written is marked amber
//                     (lib/sessionPlanCheck.js). Each diagram's crop is shown.
//
// The plan is added by the screen that shows the form, through the same
// route as a plan with a data file.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/pageView";
import { cropStyle, sanitizePlan } from "@/lib/sessionPlan";
import { asWritten, planStrings, weekOfLabel, snapBox } from "@/lib/sessionPlanCheck";

export const PDF_MAX_BYTES = 3.5 * 1024 * 1024;

// Each page's words, page 1 first. A page gives them twice, separated by a
// form feed: in the PDF's own order, and sorted down and across the page, so
// a line passes the check whichever way the PDF happened to store it.
export async function pagesTextOf(file, loadPdf) {
  const pdfjs = await loadPdf();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const items = ((await (await pdf.getPage(n)).getTextContent()).items || []).filter((i) => typeof i?.str === "string");
    const own = items.map((i) => i.str).join(" ");
    const at = (i) => [Math.round((i.transform?.[5] || 0) / 3), i.transform?.[4] || 0];
    const sorted = [...items].sort((a, b) => { const [ay, ax] = at(a), [by, bx] = at(b); return by - ay || ax - bx; }).map((i) => i.str).join(" ");
    out.push(own === sorted ? own : own + "\f" + sorted);
  }
  return out;
}

const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// The site's copy of the plan in this PDF: { plan, pagesText }, the plan's
// week worked out from the week it prints. Throws with words worth showing.
export async function readPlanFromPdf(file, loadPdf, named) {
  if (file.size > PDF_MAX_BYTES) throw new Error("That PDF is over 3.5 MB, which is more than can be read here. Save it at a smaller size, or add it with its data file.");
  let pagesText;
  try { pagesText = await pagesTextOf(file, loadPdf); } catch { throw new Error("Couldn't read that PDF."); }
  if (!pagesText.some((t) => t.trim().length > 20)) throw new Error("That PDF has no words to read (it may be a scan). Add it with its data file, or keep it for reference.");
  const form = new FormData();
  form.append("pdf", file, file.name);
  form.append("pages", JSON.stringify(pagesText));
  let res, j = null;
  try { res = await apiFetch("/api/session-plan/convert", { method: "POST", body: form }, named); j = await res.json(); } catch {}
  const plan = res?.ok ? sanitizePlan(j?.plan) : null;
  if (!plan) throw new Error(typeof j?.error === "string" && j.error && !/^(forbidden|unauthorized|bad request)$/.test(j.error) ? j.error : "Couldn't read the plan from that PDF. Try again.");
  const weekOf = weekOfLabel(j.weekLabel, todayISO());
  return { plan: weekOf ? { ...plan, weekOf } : plan, pagesText };
}

// Each diagram's box moved onto its panel's edges (snapBox), where the
// browser can draw the page to look. The plan comes back as it was otherwise.
export async function snapPlan(plan, pages) {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return plan;
  const canvases = {};
  const canvasOf = async (n) => {
    if (n in canvases) return canvases[n];
    canvases[n] = null;
    try {
      const p = pages[n - 1];
      const bmp = await createImageBitmap(await (await fetch(p.url)).blob());
      const c = document.createElement("canvas");
      c.width = bmp.width; c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0);
      canvases[n] = c;
    } catch {}
    return canvases[n];
  };
  const sessions = [];
  for (const s of plan.sessions) {
    const blocks = [];
    for (const b of s.blocks) {
      const c = b.box && b.page ? await canvasOf(b.page) : null;
      blocks.push(c ? { ...b, box: snapBox(c, b.box) } : b);
    }
    sessions.push({ ...s, blocks });
  }
  return { ...plan, sessions };
}

const WORDS = {
  title: "Title", ages: "Ages", kit: "Kit", moment: "Moment", momentLine: "Moment, in a sentence", skill: "Core skill", secondary: "Second skill",
  principle: "Principle", principleLine: "Principle, in a sentence", kind: "Kind", lookFor: "Look for", conditions: "Conditions", style: "Coaching style",
  note: "Closing line", tag: "Label", name: "Name", caption: "Diagram caption", link: "Link to the game", ask: "Ask", easier: "Easier", harder: "Harder",
  more: "More", rules: "How it works", stages: "Stage", points: "Coaching point", word: "heading", line: "text", v: "", setup: ""
};
// "sessions.0.blocks.1.points.2.line" -> where it belongs and what to call it.
function placeOf(path, plan) {
  const k = path.split(".");
  let group = "The plan", rest = k;
  if (k[0] === "focus") { group = "The week's focus"; rest = k.slice(1); }
  if (k[0] === "sessions") {
    const s = plan.sessions[Number(k[1])];
    group = `Session ${Number(k[1]) + 1}`;
    rest = k.slice(2);
    if (k[2] === "blocks") { group += ` · Block ${Number(k[3]) + 1}${s?.blocks[Number(k[3])]?.name ? ": " + s.blocks[Number(k[3])].name : ""}`; rest = k.slice(4); }
    else if (s?.title) group += ": " + s.title;
  }
  let label;
  if (rest[0] === "setup") {
    const row = k.slice(0, -rest.length + 2).reduce((o, key) => o?.[key], plan);
    label = (row?.k || "Set-up") + (rest[3] && rest[3] !== "default" ? ` (${rest[3]})` : "");
  } else {
    const [a, i, b] = rest;
    label = WORDS[a] || a;
    if (i !== undefined) label += ` ${Number(i) + 1}`;
    if (b) label += `, ${WORDS[b] || b}`;
  }
  return { group, label };
}
const getAt = (o, path) => path.split(".").reduce((v, key) => v?.[key], o);
function setAt(o, path, value) {
  const [key, ...rest] = path.split(".");
  const copy = Array.isArray(o) ? [...o] : { ...o };
  copy[key] = rest.length ? setAt(o[key], rest.join("."), value) : value;
  return copy;
}

const CSS = `
.pc{margin-top:14px;text-align:left}
.pc h3{font-size:13px;font-weight:700;margin:16px 0 6px}
.pc label{display:block;font-size:11.5px;color:var(--muted,#667);margin:8px 0 3px}
.pc input,.pc textarea{width:100%;box-sizing:border-box;font:inherit;font-size:14px;padding:7px 9px;border:1px solid var(--line,#d5d9e0);border-radius:8px;background:#fff;color:inherit}
.pc textarea{resize:vertical;min-height:38px}
.pc .pc-amber{border-color:#d08a00;background:#fff6dc}
.pc .pc-why{font-size:12px;color:#8a5a00;margin-top:3px}
.pc .pc-sum{font-size:13px;line-height:1.45;padding:9px 11px;border-radius:10px;border:1px solid var(--line,#d5d9e0);margin-bottom:6px}
.pc .pc-sum.amber{border-color:#d08a00;background:#fff6dc;color:#5c3d00}
.pc .pc-two{display:grid;grid-template-columns:1fr 90px;gap:8px}
.pc .pc-crop{border:1px solid var(--line,#d5d9e0);border-radius:10px;overflow:hidden;background:#fff;margin-top:8px;max-width:340px}
.pc .pc-link{background:none;border:0;padding:6px 0;font:inherit;font-size:12.5px;text-decoration:underline;color:inherit;cursor:pointer}
`;

// One line of the plan. Drawn again only when its own words or mark change,
// so typing in a plan of 200 lines stays quick.
const Line = React.memo(function Line({ path, label, value, amber, page, edit }) {
  const id = "pc-" + path;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={value.length > 60 ? 3 : 1} className={amber ? "pc-amber" : ""} value={value} aria-describedby={amber ? id + "-why" : undefined} onChange={(e) => edit(path, e.target.value)} />
      {amber && <div className="pc-why" id={id + "-why"}>{page ? `Not on page ${page} as written. Check it.` : "Not in the PDF as written. Check it."}</div>}
    </div>
  );
});

// The copy as a form. `plan` is the plan as it stands and `onChange(plan)`
// each change; `pages` are the PDF's pages drawn (pagesOf), for the crops.
export function PlanCheck({ plan, onChange, pages, pagesText }) {
  // The fields are the lines the copy came with: one emptied stays on the form.
  const [fields] = useState(() => planStrings(plan).map((f) => f.path));
  const [snapped, setSnapped] = useState(false);
  useEffect(() => {
    let live = true;
    if (pages?.length && !snapped) snapPlan(plan, pages).then((p) => { if (live) { setSnapped(true); onChange(p); } }).catch(() => {});
    return () => { live = false; };
  }, [pages?.length]); // once, when the pages are drawn
  const now = useRef({ plan, onChange });
  now.current = { plan, onChange };
  const edit = useCallback((path, value) => now.current.onChange(setAt(now.current.plan, path, value)), []);
  const flags = useMemo(() => new Map(asWritten(plan, pagesText).map((f) => [f.path, f.page])), [plan, pagesText]);
  const groups = [];
  for (const path of fields) {
    const { group, label } = placeOf(path, plan);
    if (!groups.length || groups[groups.length - 1].group !== group) groups.push({ group, path, rows: [] });
    groups[groups.length - 1].rows.push({ path, label });
  }
  const blockOf = (path) => { const k = path.split("."); return k[2] === "blocks" ? { at: k.slice(0, 4).join("."), b: plan.sessions[Number(k[1])]?.blocks[Number(k[3])] } : null; };
  const sessionOf = (path) => { const k = path.split("."); return k[0] === "sessions" && k[2] !== "blocks" ? { at: k.slice(0, 2).join("."), s: plan.sessions[Number(k[1])] } : null; };
  const mins = (id, label, at, value) => (
    <div><label htmlFor={id}>{label}</label><input id={id} type="number" inputMode="numeric" min={1} max={600} value={value ?? ""} onChange={(e) => onChange(setAt(plan, at + ".mins", e.target.value === "" ? "" : Number(e.target.value)))} /></div>
  );
  return (
    <div className="pc">
      <style>{CSS}</style>
      <div className={"pc-sum" + (flags.size ? " amber" : "")} role="status">
        {flags.size
          ? `${flags.size} ${flags.size === 1 ? "line is" : "lines are"} not on the page as written, marked amber below. Check each against the PDF and put it right before adding the plan.`
          : "Every line is on its page of the PDF as written. Check the week, the minutes and the diagrams, then add the plan."}
      </div>
      <label htmlFor="pc-week">Week beginning (the Monday)</label>
      <input id="pc-week" type="date" value={plan.weekOf || ""} onChange={(e) => onChange({ ...plan, weekOf: e.target.value })} />
      {!plan.weekOf && <div className="pc-why">The plan's week couldn't be worked out. Choose its Monday, so it is offered in the right week.</div>}
      {groups.map((g) => {
        const blk = blockOf(g.path), ses = sessionOf(g.path);
        const page = blk?.b?.page ? pages?.[blk.b.page - 1] : null;
        return (
          <section key={g.path} aria-label={g.group}>
            <h3>{g.group}</h3>
            {ses?.s && mins(`pc-${ses.at}-mins`, "Minutes for the session", ses.at, ses.s.mins)}
            {blk?.b && mins(`pc-${blk.at}-mins`, "Minutes", blk.at, blk.b.mins)}
            {g.rows.map(({ path, label }) => <Line key={path} path={path} label={label} value={getAt(plan, path) ?? ""} amber={flags.has(path)} page={flags.get(path)} edit={edit} />)}
            {blk?.b?.box && page && (<>
              <div className="pc-crop">{(() => { const st = cropStyle(blk.b.box, page.w, page.h); return <div style={st.frame}><img src={page.url} alt={`Diagram for ${blk.b.name}`} style={st.image} /></div>; })()}</div>
              {blk.b.box.join() !== "0,0,1,1" && <button type="button" className="pc-link" onClick={() => onChange(setAt(plan, blk.at + ".box", [0, 0, 1, 1]))}>Use the whole page instead</button>}
            </>)}
          </section>
        );
      })}
    </div>
  );
}

// The plan as it may be added, or the words for what still stops it. With
// the pages' words given, lines still amber are refused once: `sure` (the
// count agreed to) lets them through, for a line the check has wrong.
export function checkedPlan(plan, pagesText, sure) {
  const amber = pagesText ? asWritten(plan, pagesText).length : 0;
  if (amber && sure !== amber) return { amber, error: `${amber} ${amber === 1 ? "line is" : "lines are"} still amber: not on the page as written. Put ${amber === 1 ? "it" : "them"} right, or tap Add plan again to add the plan as it is.` };
  const clean = sanitizePlan(plan);
  if (!clean) return { error: "Give the plan a title, and every session and block a name and its minutes." };
  const lost = plan.sessions.length !== clean.sessions.length || plan.sessions.some((s, i) => s.blocks.length !== clean.sessions[i].blocks.length);
  if (lost) return { error: "Every session and block needs a name and its minutes." };
  return { plan: clean };
}
