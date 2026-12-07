"use client";
// The club's session plans in the team hub (lib/sessionPlans.js): the
// Technical Director's plan for each week, for the team's coaches.
//
//   SessionPlanHomeCard  Home: this week's plan (else the next, else the last)
//   SessionPlanLine      a training session's sheet: the plan for its week
//   SessionPlanLibrary   every plan, by week (pushed screen "sessionplans")
//   SessionPlanScreen    one plan in full (pushed screen "sessionplan")
//
// The list is read once by the hub (useSessionPlanList) and shared through
// SessionPlans; a plan is read when it is opened. Nothing here is shown to a
// family: the list is only asked for by a coach or a club admin, and the
// route refuses everyone else.
import React, { createContext, useContext, useEffect, useState } from "react";
import { ClipboardList, ChevronRight } from "lucide-react";
import { apiFetch } from "@/lib/pageView";
import { isoLocal } from "@/lib/dashboardData";
import { planForDate, planToShow, weekLabel, setupLines } from "@/lib/sessionPlans";

// { plans, open(key), openAll(), named }: plans is null until the list has
// come (and for anyone who doesn't get one).
export const SessionPlans = createContext({ plans: null, open: () => {}, openAll: () => {}, named: undefined });

// The club's plans for this page's team, once: [] for a club with none, null
// while it isn't known or when it was refused.
export function useSessionPlanList(wanted, named) {
  const [plans, setPlans] = useState(null);
  useEffect(() => {
    if (!wanted) { setPlans(null); return; }
    let live = true;
    apiFetch("/api/session-plans", { cache: "no-store" }, named)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live) setPlans(Array.isArray(j?.plans) ? j.plans : null); })
      .catch(() => { if (live) setPlans(null); });
    return () => { live = false; };
  }, [wanted]);
  return plans;
}

export const SESSION_PLAN_CSS = `
.spcard{padding:14px 16px;}
.sp-head{display:flex;justify-content:space-between;align-items:center;gap:8px;}
.sp-open{display:flex;align-items:center;gap:12px;width:100%;background:none;border:none;padding:10px 0 0;font:inherit;color:inherit;text-align:left;cursor:pointer;}
.sp-open:focus-visible{outline:2px solid var(--pitch);outline-offset:2px;border-radius:8px;}
.sp-ic{width:36px;height:36px;border-radius:11px;background:var(--amber-tint);color:var(--amber-strong);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.sp-body{flex:1;min-width:0;}
.sp-title{font-weight:800;font-size:15px;line-height:1.3;}
.sp-meta{font-size:12px;color:var(--muted);line-height:1.4;margin-top:1px;}
.sp-row{display:flex;align-items:center;gap:12px;width:100%;background:none;border:none;border-bottom:1px solid var(--line);padding:12px 0;font:inherit;color:inherit;text-align:left;cursor:pointer;}
.sp-row:last-child{border-bottom:none;padding-bottom:2px;}
.sp-row:first-of-type{padding-top:4px;}
.sp-now{font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;background:var(--green-tint);color:var(--green-strong);border-radius:5px;padding:2px 6px;margin-left:6px;vertical-align:1px;}
.sp-line{display:flex;align-items:center;gap:12px;width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;}
.sp-big{font-size:17px;font-weight:800;line-height:1.3;margin-top:6px;}
.sp-p{font-size:13.5px;line-height:1.5;margin-top:6px;}
.sp-p.dim{color:var(--muted);}
.sp-sub{margin-top:14px;}
.sp-kv{display:flex;gap:10px;font-size:13.5px;line-height:1.45;margin-top:6px;}
.sp-kv .k{width:74px;flex-shrink:0;color:var(--muted);font-weight:700;font-size:12px;padding-top:1px;}
.sp-kv .v{flex:1;min-width:0;}
.sp-band{color:var(--muted);font-weight:700;font-size:12px;margin-right:6px;}
.sp-pt{font-size:13.5px;line-height:1.45;margin-top:8px;}
.sp-pt b{font-weight:800;}
.sp-list{margin:6px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px;}
.sp-list li{font-size:13.5px;line-height:1.45;display:flex;gap:8px;align-items:baseline;}
.sp-list li:before{content:"•";color:var(--pitch);flex-shrink:0;}
.sp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}
.sp-chip{font-size:12px;font-weight:700;background:var(--soft);border-radius:999px;padding:5px 10px;}
.sp-tabs{display:flex;gap:6px;margin-bottom:14px;}
.sp-tabs button{flex:1;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:10px 6px;font:inherit;font-size:13px;font-weight:800;color:var(--muted);cursor:pointer;}
.sp-tabs button.sel{background:var(--pitch);color:#fff;border-color:var(--pitch);}
.sp-glance{display:flex;align-items:baseline;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13.5px;}
.sp-glance:last-child{border-bottom:none;padding-bottom:0;}
.sp-glance .m{font-family:'DM Mono',monospace;font-size:12px;color:var(--pitch);width:48px;flex-shrink:0;}
.sp-glance .n{flex:1;min-width:0;font-weight:700;}
.sp-glance .t{font-size:11px;color:var(--muted);flex-shrink:0;}
.sp-bhead{display:flex;justify-content:space-between;align-items:center;gap:8px;}
.sp-tag{font-size:10px;font-weight:800;padding:3px 7px;border-radius:5px;text-transform:uppercase;letter-spacing:.04em;background:var(--amber-tint);color:var(--amber-strong);}
.sp-mins{font-family:'DM Mono',monospace;font-size:12px;color:var(--muted);}
.sp-ask{font-size:14px;font-weight:700;line-height:1.4;margin-top:6px;}
.sp-two{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;}
.sp-two>div{background:var(--soft);border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.4;}
.sp-two .label{display:block;margin-bottom:3px;}
`;

const sessionLabel = (s) => (s.kind === "Game day" ? "Game day" : `Session ${s.n}`);
const whenLabel = (when) => (when === "now" ? "This week's session plan" : when === "next" ? "Next session plan" : "Latest session plan");

// Home: one card, for a coach of a club with plans.
export function SessionPlanHomeCard() {
  const { plans, open, openAll } = useContext(SessionPlans);
  const shown = planToShow(plans, isoLocal(new Date()));
  if (!shown) return null;
  const { plan, when } = shown;
  return (
    <div className="card spcard">
      <div className="sp-head">
        <span className="label">{whenLabel(when)}</span>
        {plans.length > 1 && <button className="ghostlink" style={{ padding: "4px 0" }} onClick={openAll}>All plans ›</button>}
      </div>
      <button className="sp-open" onClick={() => open(plan.key)} aria-label={`Open the session plan, ${plan.title}`}>
        <span className="sp-ic"><ClipboardList size={18} /></span>
        <span className="sp-body">
          <div className="sp-title">{plan.title} · {plan.focus.skill}</div>
          <div className="sp-meta">{weekLabel(plan.weekOf, plan.weekEnds)}{plan.focus.principle ? ` · ${plan.focus.principle}` : ""}</div>
        </span>
        <ChevronRight size={16} color="#9AA3A6" style={{ flexShrink: 0 }} />
      </button>
    </div>
  );
}

// A training session's sheet: the plan for the week it falls in, if any.
export function SessionPlanLine({ iso, onOpen }) {
  const { plans, open } = useContext(SessionPlans);
  const plan = planForDate(plans, iso);
  if (!plan) return null;
  return (
    <button className="card sp-line" onClick={() => { if (onOpen) onOpen(); open(plan.key); }} aria-label={`Open the session plan, ${plan.title}`}>
      <span className="sp-ic"><ClipboardList size={18} /></span>
      <span className="sp-body">
        <div className="label">Session plan for this week</div>
        <div className="sp-title" style={{ marginTop: 2 }}>{plan.title} · {plan.focus.skill}</div>
      </span>
      <ChevronRight size={16} color="#9AA3A6" style={{ flexShrink: 0 }} />
    </button>
  );
}

// Every plan, by week.
export function SessionPlanLibrary() {
  const { plans, open } = useContext(SessionPlans);
  const today = isoLocal(new Date());
  if (!plans) return <div className="card quiet">Loading the session plans…</div>;
  if (!plans.length) return <div className="card"><div className="empty"><div className="disp">No session plans yet</div><div className="note">The club's plans show here when it adds them.</div></div></div>;
  const now = planForDate(plans, today);
  const from = plans.find((p) => p.from)?.from;
  return (
    <>
      <div className="card spcard">
        {plans.map((p) => (
          <button className="sp-row" key={p.key} onClick={() => open(p.key)}>
            <span className="sp-body">
              <div className="sp-title">{p.title}{now && now.key === p.key && <span className="sp-now">This week</span>}</div>
              <div className="sp-meta">{weekLabel(p.weekOf, p.weekEnds)}</div>
              <div className="sp-meta">{[p.focus.skill, p.focus.principle].filter(Boolean).join(" · ")}</div>
            </span>
            <ChevronRight size={16} color="#9AA3A6" style={{ flexShrink: 0 }} />
          </button>
        ))}
      </div>
      {from && <div className="note" style={{ padding: "0 4px" }}>From the {from}. Only coaches and the club see these.</div>}
    </>
  );
}

function Block({ b }) {
  return (
    <div className="card">
      <div className="sp-bhead">
        {b.tag ? <span className="sp-tag">{b.tag}</span> : <span />}
        <span className="sp-mins">{b.mins} min</span>
      </div>
      <div className="sp-big">{b.name}</div>
      {b.caption && <div className="sp-p dim" style={{ marginTop: 2 }}>{b.caption}</div>}

      {b.setup?.length > 0 && (
        <div className="sp-sub">
          <div className="label">Set-up</div>
          {b.setup.map((row, i) => (
            <div className="sp-kv" key={i}>
              <span className="k">{row.k}</span>
              <span className="v">{setupLines(row.v).map((l, j) => <div key={j}>{l.band && <span className="sp-band">{l.band}</span>}{l.text}</div>)}</span>
            </div>
          ))}
        </div>
      )}

      {b.rules?.length > 0 && (
        <div className="sp-sub">
          {b.tag !== "" && <div className="label">How it works</div>}
          <ul className="sp-list">{b.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}

      {b.stages?.length > 0 && (
        <div className="sp-chips">{b.stages.map((st, i) => <span className="sp-chip" key={i}>{st.name} · {st.mins} min</span>)}</div>
      )}

      {b.points?.length > 0 && (
        <div className="sp-sub">
          <div className="label">Coaching points</div>
          {b.points.map((p, i) => <div className="sp-pt" key={i}><b>{p.word}.</b> {p.line}</div>)}
        </div>
      )}

      {b.ask && (
        <div className="sp-sub">
          <div className="label">Ask the players</div>
          <div className="sp-ask">{b.ask}</div>
        </div>
      )}

      {b.link && (
        <div className="sp-sub">
          <div className="label">Link to the game</div>
          <div className="sp-p">{b.link}</div>
        </div>
      )}

      {(b.easier || b.harder) && (
        <div className="sp-two">
          {b.easier && <div><span className="label">Easier</span>{b.easier}</div>}
          {b.harder && <div><span className="label">Harder</span>{b.harder}</div>}
        </div>
      )}
    </div>
  );
}

const ListCard = ({ label, items }) => (items?.length > 0 ? (
  <div className="card">
    <div className="label">{label}</div>
    <ul className="sp-list">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
  </div>
) : null);

// One plan in full. `planKey` names it; `iso`, when the plan was opened from
// a day, is not needed: the plan is the whole week's.
export function SessionPlanScreen({ planKey }) {
  const { named } = useContext(SessionPlans);
  // undefined while it is read, null when it could not be.
  const [plan, setPlan] = useState(undefined);
  const [tries, setTries] = useState(0);
  const [pick, setPick] = useState(1);
  useEffect(() => {
    let live = true;
    setPlan(undefined);
    apiFetch("/api/session-plans?key=" + encodeURIComponent(planKey || ""), { cache: "no-store" }, named)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live) setPlan(j?.plan || null); })
      .catch(() => { if (live) setPlan(null); });
    return () => { live = false; };
  }, [planKey, tries]);

  if (plan === undefined) return <div className="card quiet">Loading the plan…</div>;
  if (!plan) {
    return (
      <div className="card">
        <div className="empty">
          <div className="disp">Couldn't load this plan</div>
          <div className="note">Check your connection and try again.</div>
          <button className="softbtn" onClick={() => setTries((n) => n + 1)}>Try again</button>
        </div>
      </div>
    );
  }

  const f = plan.focus || {};
  const sessions = plan.sessions || [];
  const s = sessions.find((x) => x.n === pick) || sessions[0];
  return (
    <>
      <div className="card">
        <div className="label">This week's focus</div>
        <div className="sp-big">{f.skill}{f.secondary ? ` · ${f.secondary}` : ""}</div>
        {f.moment && <div className="sp-p dim" style={{ marginTop: 2 }}>{f.moment}</div>}
        {f.momentLine && <div className="sp-p">{f.momentLine}</div>}
        {f.principle && (
          <div className="sp-sub">
            <div className="label">Principle</div>
            <div className="sp-ask">{f.principle}</div>
            {f.principleLine && <div className="sp-p">{f.principleLine}</div>}
          </div>
        )}
        {f.points?.length > 0 && (
          <div className="sp-sub">
            <div className="label">Coaching points</div>
            {f.points.map((p, i) => <div className="sp-pt" key={i}><b>{p.word}.</b> {p.title}{p.line ? <div className="sp-p dim" style={{ marginTop: 2 }}>{p.line}</div> : null}</div>)}
          </div>
        )}
      </div>

      <div className="card">
        <div className="label">Bring</div>
        <div className="sp-chips">{(plan.kit || []).map((k) => <span className="sp-chip" key={k}>{k}</span>)}</div>
        <div className="note" style={{ marginTop: 10 }}>
          {[plan.ages ? `Written for ${plan.ages}` : "", plan.writtenFor ? `${plan.writtenFor} players` : ""].filter(Boolean).join(", ")}
          {plan.ages || plan.writtenFor ? ". Change the numbers and sizes to suit your squad." : ""}
        </div>
      </div>

      {sessions.length > 1 && (
        <div className="sp-tabs" role="tablist" aria-label="Sessions">
          {sessions.map((x) => (
            <button key={x.n} role="tab" aria-selected={x.n === s.n} className={x.n === s.n ? "sel" : ""} onClick={() => setPick(x.n)}>{sessionLabel(x)}</button>
          ))}
        </div>
      )}

      {s && (
        <>
          <div className="card">
            <div className="sp-bhead">
              <span className="label">{s.kind}</span>
              <span className="sp-mins">{s.mins} min</span>
            </div>
            <div className="sp-big">{s.title}</div>
            <div className="sp-sub">
              {s.blocks.map((b) => (
                <div className="sp-glance" key={b.n}>
                  <span className="m">{b.mins} min</span>
                  <span className="n">{b.name}</span>
                  {b.tag && <span className="t">{b.tag}</span>}
                </div>
              ))}
            </div>
            {s.note && <div className="sp-p" style={{ marginTop: 12 }}>{s.note}</div>}
          </div>

          {s.blocks.map((b) => <Block key={b.n} b={b} />)}

          <ListCard label="Look for" items={s.lookFor} />
          <ListCard label="Game conditions" items={s.conditions} />
          <ListCard label="Coaching style" items={s.style} />
        </>
      )}

      <div className="note" style={{ padding: "0 4px" }}>
        {plan.source?.from ? `From the ${plan.source.from}. ` : ""}The pitch diagrams are on the club's printed plan.
      </div>
    </>
  );
}
