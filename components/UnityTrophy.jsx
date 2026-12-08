"use client";
// The Unity Trophy on a training (lib/unity.js), for coaches:
//
//   UnityCard     the card on a training's sheet: how far its games have got
//   UnityTrophy   the full-screen takeover: Games (who's here, the teams for
//                 each round, a result per game), Leaderboard (one session or
//                 the running total) and Rules (the club deck's own)
//
// The teams are drawn here, in the browser; every write goes through the one
// narrow route (app/api/unity) and the page shows what the server kept.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trophy, ChevronRight, ChevronLeft, ChevronDown, Check, Plus, Minus, Shuffle, Users, Copy, X, Upload } from "lucide-react";
import { apiFetch } from "@/lib/pageView";
import { activeOn } from "@/lib/dashboardData";
import {
  rng, shuffle, newSeed, DECK, hasDeck, maxPitches, defaultPitches, layoutFor, layoutLabel, makeRounds, deckRounds,
  resKey, isRes, gamePoints, roundPlayers, dayPlayers, dayTable, roundStatus, resultCount, firstFreeRound, rank,
  unityDays, dayFor, playedRounds, seasonTable, BIBS, BIB_CHOICES, bibKey, dayBibs, setupBibs, withBib,
  wishMisses, pairingText, kidLabels, matchNames, mapDays, UNITY_FORMAT, MAX_ROUNDS, MIN_PLAYERS,
  niceDate, shortDate, plural, resultsText
} from "@/lib/unity";

const SETUP_MIN_ROUNDS = 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const joinAll = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const joinSome = (names) => (names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : joinAll(names));

async function readJson(res) { try { return await res.json(); } catch { return null; } }
// The server's own words for a refusal, when it gave some worth showing.
const said = (j, fallback) => (typeof j?.error === "string" && j.error && !/^(forbidden|unauthorized|bad request|bad json)$/.test(j.error) ? j.error : fallback);

export const UNITY_CSS = `
/* Unity Trophy (coach only): the Team Hub's cards, hairline rows and tracked
   labels, Anton for numbers. The bib colours are the squad's own six. */
.ut{--bib-blue:#1E63C8;--bib-green:#17874A;--bib-white:#FFFFFF;--bib-orange:#F58220;--bib-yellow:#F7D117;--bib-red:#C8102E;--bib-navy:#2D3A4C;}
.ut-wrap{display:flex;flex-direction:column;gap:var(--card-gap);padding:16px 16px 48px}
.ut-wrap>.card{margin-bottom:0}
.ut-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
.ut-count{font-size:13px;color:var(--muted);white-space:nowrap}
.ut-count b{font-family:'Anton',sans-serif;font-weight:400;font-size:20px;color:var(--ink)}
.ut-big{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin-top:10px;font-family:'Anton',sans-serif;font-size:34px;line-height:1;text-transform:uppercase}
.ut-big.sm{font-size:24px}
.ut-big small{font-family:'DM Sans',system-ui,sans-serif;font-size:13px;font-weight:700;color:var(--muted);text-transform:none}
.ut-sub{font-size:13px;color:var(--muted);line-height:1.45;margin-top:6px}
.ut-said{margin-top:12px;font-weight:700;color:var(--ink)}
.ut-pips{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.ut-pip{position:relative;width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:#fff;color:var(--muted);font-family:'Anton',sans-serif;font-size:17px;cursor:pointer;padding:0;transition:background .18s,color .18s}
.ut-pip.done{background:var(--green-tint);border-color:var(--green-tint);color:var(--green-strong)}
.ut-pip.cur{border-color:var(--pitch);box-shadow:0 0 0 2px var(--pitch);color:var(--ink)}
.ut-pip.part::after{content:"";position:absolute;top:5px;right:5px;width:7px;height:7px;border-radius:50%;background:var(--amber)}
.ut-chips{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:8px}
.ut-chip{display:flex;align-items:center;gap:7px;min-height:44px;padding:4px 10px;text-align:left;border-radius:12px;border:1px solid var(--line);background:#fff;font:inherit;font-weight:700;font-size:14px;line-height:1.2;color:var(--ink);cursor:pointer;transition:background .18s,color .18s}
.ut-chip i{flex:none;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:var(--pitch);color:#fff}
.ut-chip span{min-width:0;overflow-wrap:anywhere}
.ut-chip.away{background:var(--soft);border-color:transparent;color:var(--muted);font-weight:500}
.ut-chip.away i{background:transparent;box-shadow:inset 0 0 0 1.5px #9AA3A6}
.ut-chip.away i svg{visibility:hidden}
.ut-links{display:flex;flex-wrap:wrap;gap:0 16px;margin-top:4px}
.ut-link{min-height:44px;padding:0 2px;border:none;background:none;font:inherit;font-weight:800;font-size:12.5px;color:var(--pitch);cursor:pointer;text-align:left}
.ut-link.quiet{color:var(--muted)}
.ut-link.danger{color:var(--red-strong)}
.ut-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}
.ut-row:last-child{border-bottom:none;padding-bottom:0}
.ut-row.col{flex-direction:column;align-items:stretch;gap:8px}
.ut-row b{display:block;font-weight:800;font-size:14px}
.ut-row small,.ut-hint{display:block;font-size:12px;color:var(--muted);line-height:1.45}
.ut-step{display:inline-flex;align-items:center;gap:4px}
.ut-step button{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:13px;border:1px solid var(--line);background:#fff;color:var(--ink);cursor:pointer;padding:0}
.ut-step button:disabled{opacity:.35;cursor:not-allowed}
.ut-step span{min-width:40px;text-align:center;font-family:'Anton',sans-serif;font-size:24px;line-height:1}
.ut-bib{display:inline-flex;align-items:center;gap:3px;height:26px;padding:0 10px;border-radius:6px;color:#fff;font-size:11px;font-weight:800;letter-spacing:.1em;line-height:1;text-transform:uppercase;white-space:nowrap}
.ut-bibbtn{display:inline-flex;align-items:center;min-height:44px;padding:0 2px;border:none;background:none;cursor:pointer}
.ut-bibbtn .ut-bib{padding-right:6px}
.ut .c-blue{background:var(--bib-blue);color:#fff}.ut .c-green{background:var(--bib-green);color:#fff}.ut .c-red{background:var(--bib-red);color:#fff}.ut .c-navy{background:var(--bib-navy);color:#fff}
.ut .c-orange{background:var(--bib-orange);color:var(--ink)}.ut .c-yellow{background:var(--bib-yellow);color:var(--ink)}
.ut .c-white{background:var(--bib-white);color:var(--ink);box-shadow:inset 0 0 0 1.5px #A99FA1}
.ut-dot{display:inline-block;flex:none;width:10px;height:10px;border-radius:50%}
.ut-dot.big{width:28px;height:28px}
.ut-bibrow{display:flex;align-items:center;gap:8px;min-height:44px}
.ut-bibrow .label{flex:none;width:62px}
.ut-bibrow em{font-style:normal;font-size:12px;font-weight:700;color:var(--muted)}
.ut-game{padding:14px}
.ut-ghead{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:10px}
.ut-gsize{font-family:'Anton',sans-serif;font-size:20px;line-height:1;text-transform:uppercase}
.ut-sides{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.ut-side{min-width:0;padding:8px 10px 14px 0}
.ut-side+.ut-side{padding:8px 0 14px 12px;border-left:1px solid var(--line)}
.ut-shead{display:flex;align-items:center;gap:8px;min-height:44px}
.ut-pts{margin-left:auto;font-family:'Anton',sans-serif;font-size:22px;line-height:1}
.ut-pts.w{color:var(--win)}.ut-pts.d{color:var(--muted)}.ut-pts.l{color:#9AA3A6}
.ut-side ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px}
.ut-side li{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:700;line-height:1.25;overflow-wrap:anywhere}
.ut-num{flex:none;min-width:24px;height:22px;padding:0 4px;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:var(--soft);color:var(--muted);font-family:'Anton',sans-serif;font-size:13px}
.ut-res{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:12px}
.ut-rbtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:46px;padding:0 4px;border:none;border-radius:13px;background:var(--soft);color:var(--ink);font:inherit;font-weight:700;font-size:14px;line-height:1.15;cursor:pointer;transition:background .18s,color .18s}
.ut .ut-rbtn:not(.on){background:var(--soft);color:var(--ink);box-shadow:none}
.ut .ut-rbtn.d.on{background:var(--ink);color:#fff}
.ut-rbtn.on .ut-dot{display:none}
.ut-nav{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.ut-nav .btn{margin-top:0;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:48px}
.ut-nav .btn:disabled{opacity:.45;cursor:not-allowed}
.ut-act{width:100%;display:flex;align-items:center;gap:12px;padding:12px 0;border:none;border-bottom:1px solid var(--line);background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.ut-act:last-child{border-bottom:none;padding-bottom:2px}
.ut-act>i{flex:none;width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border-radius:11px;background:var(--pitch-tint);color:var(--pitch)}
.ut-act>span{flex:1;min-width:0}
.ut-act b{display:block;font-weight:800;font-size:14px}
.ut-act small{display:block;font-size:12px;color:var(--muted);line-height:1.4}
.ut-act>svg{color:#9AA3A6;flex:none}
.ut-lead{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-top:10px}
.ut-lead .who{font-size:20px;font-weight:800;line-height:1.2;overflow-wrap:anywhere}
.ut-lead .k{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--amber-strong)}
.ut-lead .pts{flex:none;text-align:right;font-family:'Anton',sans-serif;font-size:56px;line-height:.95}
.ut-lead .pts small{display:block;font-family:'DM Sans',system-ui,sans-serif;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);line-height:1.4}
.ut-tw{overflow-x:auto}
.ut-lb{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.ut-lb th{padding:4px 3px 8px;font-size:11px;font-weight:700;letter-spacing:.08em;line-height:1.2;text-transform:uppercase;text-align:center;white-space:nowrap;color:var(--muted)}
.ut-lb td{padding:8px 2px;border-top:1px solid var(--line);text-align:center;font-size:14px}
.ut-lb .pos{width:30px;min-width:30px;font-family:'Anton',sans-serif;font-size:16px;color:var(--muted)}
.ut-lb .nm{max-width:116px;padding-right:6px;overflow:hidden;text-overflow:ellipsis;text-align:left;font-weight:800;font-size:14px;white-space:nowrap}
.ut-lb th.nm{font-size:11px;font-weight:700}
.ut-lb .tot{width:44px;min-width:44px;font-family:'Anton',sans-serif;font-size:20px;color:var(--ink)}
.ut-lb th.tot{font-family:'DM Sans',system-ui,sans-serif;font-size:11px;color:var(--muted)}
.ut-lb .pos,.ut-lb .nm,.ut-lb .tot{position:sticky;background:#fff;z-index:1}
.ut-lb .pos{left:0}.ut-lb .nm{left:30px}.ut-lb .tot{right:0;box-shadow:-1px 0 0 var(--line)}
.ut-lb tr.top td,.ut-lb tr.top .pos,.ut-lb tr.top .nm,.ut-lb tr.top .tot{background:var(--amber-tint)}
.ut-lb tr.top .pos{color:var(--amber-strong)}
.ut-pt{display:inline-flex;align-items:center;justify-content:center;width:22px;height:24px;border-radius:7px;font-weight:700;font-size:13px}
.ut-pt.w{background:var(--green-tint);color:var(--green-strong)}.ut-pt.d{background:var(--soft);color:var(--muted)}.ut-pt.l{color:#9AA3A6}
.ut-pt.p::after{content:"";width:5px;height:5px;border-radius:50%;background:var(--line)}
.ut-sv{font-weight:700}.ut-sv.zero{color:#9AA3A6;font-weight:500}
.ut-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:12px;font-size:12px;color:var(--muted)}
.ut-legend span{display:inline-flex;align-items:center;gap:6px}
.ut-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}
.ut-list{list-style:none;margin:6px 0 0;padding:0}
.ut-list li{padding:10px 0;border-bottom:1px solid var(--line);font-size:14px;line-height:1.45}
.ut-list li:last-child{border-bottom:none;padding-bottom:0}
.ut-list li b{display:block;font-weight:800}
.ut-list li span{color:var(--muted)}
.ut-purpose{font-size:17px;font-weight:800;line-height:1.3;margin-top:8px}
.ut-body{font-size:14px;line-height:1.5}
.ut-ov{z-index:320}
.ut-swatches{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.ut-swatch{display:flex;align-items:center;gap:10px;min-height:58px;padding:8px 12px;border-radius:14px;border:1px solid var(--line);background:#fff;font:inherit;color:inherit;text-align:left;cursor:pointer}
.ut-swatch.on{background:var(--soft);border-color:var(--ink)}
.ut-swatch b{display:block;font-size:14px}.ut-swatch small{display:block;font-size:12px;color:var(--muted)}
.ut-picks{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 16px}
.ut-pick{min-height:44px;padding:0 14px;border:none;border-radius:999px;background:var(--soft);font:inherit;font-weight:700;font-size:14px;color:var(--muted);cursor:pointer}
.ut-pick.on{background:var(--pitch);color:#fff}
.ut-copy{width:100%;min-height:200px;padding:12px;border-radius:11px;border:1px solid var(--line);background:var(--soft);font-family:'DM Mono',monospace;font-size:13px;line-height:1.5}
.ut-map{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)}
.ut-map:last-child{border-bottom:none}
.ut-map b{flex:1;min-width:0;font-size:14px}
.ut-map select{max-width:58%}
.ut-wide{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;margin-top:0}
.ut .btn:disabled{opacity:.45;cursor:not-allowed}
`;

// ---- the card on a training -------------------------------------------------
// One slot in the duties-card pattern, as the Session plan card is built.
export function UnityCard({ data, s, occ, setModal, readOnly }) {
  const day = dayFor(data, s.id, occ);
  const labels = useMemo(() => kidLabels(data.players), [data.players]);
  const open = () => setModal({ type: "unity", payload: { sessionId: s.id, occ } });
  let val = readOnly ? "No games at this training" : "No games yet", meta = readOnly ? "See the leaderboard so far." : "Tick who's here and make the teams.";
  if (day) {
    const R = day.rounds.length, done = day.rounds.filter((_, r) => roundStatus(day, r) === "done").length;
    val = `${done} of ${plural(R, "round")} played`;
    const t = dayTable(day);
    const top = resultCount(day) ? rank(Object.keys(t).map((id) => ({ name: labels[id] || "Left the team", total: t[id].total }))).filter((x) => x.pos === 1) : [];
    meta = `${plural(dayPlayers(day).length, "player")}${top.length ? ` · ${top.length > 1 ? "Level at the top" : "Leading"}: ${joinSome(top.map((x) => x.name))}, ${top[0].total}` : ""}`;
  }
  return (
    <div className="card dutycard" role="button" tabIndex={0} aria-label="Unity Trophy"
      onClick={open} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}>
      <div className="dc-slot">
        <span className="dc-ic fruit"><Trophy size={16} /></span>
        <div className="dc-txt">
          <div className="dc-label">Unity Trophy</div>
          <div className={"dc-val" + (day ? "" : " none")}>{val}</div>
          <div className="dc-meta">{meta}</div>
        </div>
      </div>
      <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
    </div>
  );
}

// ---- small pieces -----------------------------------------------------------
const Bib = ({ colour, tappable }) => <span className={`ut-bib c-${colour}`}>{BIBS[colour]}{tappable && <ChevronDown size={12} />}</span>;
const BibButton = ({ g, colour, onPick }) => (
  <button type="button" className="ut-bibbtn" aria-label={`Game ${g + 1} bib, now ${BIBS[colour]}. Change colour`} onClick={onPick}><Bib colour={colour} tappable /></button>
);
const Stepper = ({ v, lo, hi, locked, what, set }) => (
  <div className="ut-step">
    <button type="button" aria-label={`Fewer ${what}`} disabled={locked || v <= lo} onClick={() => set(v - 1)}><Minus size={18} /></button>
    <span aria-live="polite" aria-label={`${v} ${what}`}>{v}</span>
    <button type="button" aria-label={`More ${what}`} disabled={locked || v >= hi} onClick={() => set(v + 1)}><Plus size={18} /></button>
  </div>
);
const HereChips = ({ players, away, toggle, labels }) => (
  <div className="ut-chips">
    {players.map((p) => {
      const here = !away[p.id];
      return <button type="button" key={p.id} className={"ut-chip" + (here ? "" : " away")} aria-pressed={here} onClick={() => toggle(p.id)}><i><Check size={13} /></i><span>{labels[p.id]}</span></button>;
    })}
  </div>
);
const Sheet = ({ title, close, children }) => (
  <div className="ov ut-ov" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <div className="grab" />
      <div className="sh-head"><h2>{title}</h2><button type="button" className="xbtn" aria-label="Close" onClick={close}><X size={18} /></button></div>
      {children}
    </div>
  </div>
);
const Lead = ({ left, right, rows, any }) => {
  const top = any ? rows.filter((x) => x.pos === 1) : [];
  return (
    <div className="card">
      <div className="ut-head" style={{ marginBottom: 0 }}><span className="label">{left}</span><span className="ut-count">{right}</span></div>
      {top.length ? (
        <div className="ut-lead">
          <div><div className="k">{top.length > 1 ? "Level at the top" : "Leading"}</div><div className="who">{joinSome(top.map((x) => x.name))}</div></div>
          <div className="pts">{top[0].total}<small>{top[0].total === 1 ? "point" : "points"}</small></div>
        </div>
      ) : (<><div className="ut-big sm">No results yet</div><div className="ut-sub">Points show here as soon as the first result goes in.</div></>)}
    </div>
  );
};
const PtCell = ({ v }) => (v === undefined ? <td /> : v === null ? <td><span className="ut-pt p" aria-label="No result yet" /></td>
  : <td><span className={`ut-pt ${v === 3 ? "w" : v === 1 ? "d" : "l"}`}>{v}</span></td>);

// ---- the screen ---------------------------------------------------------------
// readOnly: a parent or player looking (nothing can be changed, and nothing is
// sent). parentsSee: whether the coach has switched that on, for the Rules.
export default function UnityTrophy({ data, sessionId, occ, named, patchLocal, showToast, close, readOnly = false, parentsSee = false }) {
  const training = (data.sessions || []).find((x) => x.id === sessionId);
  const days = useMemo(() => unityDays(data), [data.unity]); // eslint-disable-line react-hooks/exhaustive-deps
  const labels = useMemo(() => kidLabels(data.players), [data.players]);
  const nameOf = (id) => labels[id] || "Left the team";
  const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: "base" });
  const squad = useMemo(() => (data.players || []).filter((p) => p && p.id != null && activeOn(p, occ)).sort((a, b) => String(labels[a.id]).localeCompare(String(labels[b.id]), undefined, { sensitivity: "base" })), [data.players, occ, labels]);
  const own = dayFor(data, sessionId, occ);

  const [tab, setTab] = useState(readOnly && !own ? "board" : "games");
  const [pick, setPick] = useState(null);       // another day being looked at
  const [round, setRound] = useState(null);     // the round shown, null: the first without all its results
  const [sheet, setSheet] = useState(null);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lb, setLb] = useState("day");
  const [lbDay, setLbDay] = useState(null);
  // Set-up: who isn't here (those who said they're out, to begin with), and the choices.
  const [away, setAway] = useState(() => {
    const replies = training?.availability?.[occ] || {};
    return Object.fromEntries(Object.keys(replies).filter((id) => replies[id]?.status === "out").map((id) => [id, true]));
  });
  const [setup, setSetup] = useState({ pitches: 0, rounds: 0, mode: "mix", bibs: null });

  const day = (pick && days.find((d) => d.id === pick)) || own;
  useEffect(() => { setRound(null); setArmed(false); }, [day?.id]);
  const scroller = useRef(null);
  const toTop = () => { try { scroller.current?.scrollTo(0, 0); } catch { /* not in this browser */ } };

  // One save at a time, in the order tapped. What the server kept is shown once
  // the last one is back, so an answer to an older tap never undoes a newer one.
  const queue = useRef({ tail: Promise.resolve(), waiting: 0, base: undefined, last: null });
  const send = (body, optimistic) => {
    const q = queue.current;
    // base: the games as they were before the first tap still waiting.
    if (optimistic) patchLocal((d) => { if (q.base === undefined) q.base = d.unity ?? null; return { ...d, unity: optimistic(d.unity || { days: [] }) }; });
    q.waiting++;
    const run = q.tail.then(async () => {
      let res = null, j = null;
      try {
        res = await apiFetch("/api/unity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, named);
        j = await readJson(res);
      } catch { /* no connection */ }
      q.waiting--;
      if (j?.unity) q.last = j.unity;
      if (q.waiting === 0) {
        // The last the server said it kept; if it never answered, as it was before.
        const show = q.last !== null ? q.last : (!res?.ok ? q.base : undefined);
        if (show !== undefined) patchLocal((d) => { if (show !== null) return { ...d, unity: show }; const { unity, ...rest } = d; return rest; });
        q.base = undefined; q.last = null;
      }
      if (!res?.ok) throw new Error(said(j, "That didn't save. Check the connection and try again."));
      return j;
    });
    q.tail = run.catch(() => {});
    return run;
  };
  const act = async (body, { then, optimistic } = {}) => {
    if (busy) return;
    setBusy(true);
    try { const j = await send(body, optimistic); then?.(j); } catch (e) { showToast(e.message); }
    setBusy(false);
  };
  const onDay = (id, change) => (u) => ({ ...u, days: (u.days || []).map((d) => (d.id === id ? change(d) : d)) });

  // ---- set-up ----
  const here = squad.filter((p) => !away[p.id]);
  const n = here.length;
  const deckOK = hasDeck(n);
  const mode = deckOK && setup.mode === "deck" ? "deck" : "mix";
  const maxP = maxPitches(n);
  const lastRounds = days.length ? days[days.length - 1].rounds.length : 6;
  const pitches = mode === "deck" ? DECK[n][0].length : clamp(setup.pitches || defaultPitches(n), 1, maxP);
  const roundsN = mode === "deck" ? DECK[n].length : clamp(setup.rounds || lastRounds, SETUP_MIN_ROUNDS, MAX_ROUNDS);
  const sizes = mode === "deck" ? DECK[n][0].map((gm) => gm[0].length + gm[1].length) : layoutFor(n, pitches);
  const bibsNow = setupBibs(sizes.length, setup.bibs, days);
  const enough = n >= MIN_PLAYERS;

  const make = () => {
    if (!enough) return;
    const seed = newSeed(), ids = here.map((p) => p.id);
    let rounds, nums = null;
    if (mode === "deck") {
      const order = shuffle(ids, rng(seed));
      rounds = deckRounds(order);
      nums = Object.fromEntries(order.map((id, i) => [id, i + 1]));
    } else {
      rounds = makeRounds({ ids, pitches, rounds: roundsN, seed, history: playedRounds(days, null), prev: null, bibs: bibsNow });
    }
    act({ action: "make", sessionId, occ, day: { mode, pitches, present: ids, rounds, bibs: setupBibs(rounds[0].games.length, setup.bibs, days), ...(nums ? { nums } : {}) } },
      { then: () => { setPick(null); setLb("day"); setLbDay(null); toTop(); } });
  };

  // ---- a day in play ----
  const R = day ? day.rounds.length : 0;
  const status = day ? day.rounds.map((_, i) => roundStatus(day, i)) : [];
  const firstOpen = Math.max(0, status.findIndex((x) => x !== "done"));
  const r = day ? clamp(round == null ? (status.every((x) => x === "done") ? R - 1 : firstOpen) : round, 0, R - 1) : 0;
  const goRound = (i) => { setRound(clamp(i, 0, R - 1)); setArmed(false); toTop(); };

  const setResult = (g, v) => {
    const key = resKey(r, g), value = (day.results || {})[key] === v ? null : v;
    setRound(r); // stay on this round once its last result is in
    send({ action: "result", id: day.id, round: r, game: g, value }, onDay(day.id, (d) => {
      const results = { ...(d.results || {}) };
      if (value) results[key] = value; else delete results[key];
      return { ...d, results };
    })).catch((e) => showToast(e.message));
  };
  const earlier = () => playedRounds(days, day.id);
  const reshuffle = () => {
    const rd = day.rounds[r], others = day.rounds.filter((_, i) => i !== r);
    // The round being replaced counts against the new draw, so the teams always change.
    const fresh = makeRounds({ ids: roundPlayers(rd), pitches: rd.games.length, rounds: 1, history: [...earlier(), ...others, rd], prev: r > 0 ? day.rounds[r - 1] : null, bibs: dayBibs(day), seed: newSeed(), wishes: day.wishes });
    if (!fresh.length) return;
    act({ action: "redraw", id: day.id, from: r, rounds: [fresh[0], ...day.rounds.slice(r + 1)], mix: true }, { then: () => showToast(`New teams for round ${r + 1}.`) });
  };
  const addRound = () => {
    const last = day.rounds[R - 1];
    const fresh = makeRounds({ ids: roundPlayers(last), pitches: last.games.length, rounds: 1, history: [...earlier(), ...day.rounds], prev: last, bibs: dayBibs(day), seed: newSeed(), wishes: day.wishes });
    if (!fresh.length) return;
    act({ action: "redraw", id: day.id, from: R, rounds: fresh }, { then: () => showToast(`Round ${R + 1} added.`) });
  };
  const removeLast = () => act({ action: "redraw", id: day.id, from: R - 1, rounds: [] }, { then: () => { setRound(null); showToast(`Round ${R} removed.`); } });
  const openPlayers = () => {
    const first = firstFreeRound(day), inRound = new Set(roundPlayers(day.rounds[first]));
    setSheet({ type: "players", from: first, away: Object.fromEntries(squad.filter((p) => !inRound.has(p.id)).map((p) => [p.id, true])) });
  };
  const applyPlayers = () => {
    const first = firstFreeRound(day), from = clamp(sheet.from, first, R - 1);
    const ids = squad.filter((p) => !sheet.away[p.id]).map((p) => p.id);
    if (ids.length < MIN_PLAYERS) return;
    const kept = day.rounds.slice(0, from);
    const fresh = makeRounds({ ids, pitches: clamp(day.pitches || defaultPitches(ids.length), 1, maxPitches(ids.length)), rounds: R - from, history: [...earlier(), ...kept], prev: kept.length ? kept[kept.length - 1] : null, bibs: dayBibs(day), seed: newSeed(), wishes: day.wishes });
    act({ action: "redraw", id: day.id, from, rounds: fresh, present: ids, mix: true }, {
      then: () => { setSheet(null); setRound(from); showToast(from === R - 1 ? `Round ${R} drawn again for ${ids.length} players.` : `Rounds ${from + 1} to ${R} drawn again for ${ids.length} players.`); }
    });
  };
  const setBib = (colour) => {
    const { g, side, ctx } = sheet;
    setSheet(null);
    if (ctx === "setup") return setSetup((x) => ({ ...x, bibs: withBib(bibsNow, g, side, colour) }));
    const bibs = withBib(dayBibs(day), g, side, colour);
    send({ action: "bibs", id: day.id, bibs }, onDay(day.id, (d) => ({ ...d, bibs }))).catch((e) => showToast(e.message));
  };
  const del = () => {
    if (!armed) return setArmed(true);
    act({ action: "delete", id: day.id }, { then: () => { setArmed(false); setPick(null); setLbDay(null); showToast("Session deleted."); } });
  };

  // ---- leaderboard ----
  const boardDay = (lbDay && days.find((d) => d.id === lbDay)) || day || days[days.length - 1] || null;
  const dayRows = (d) => { const t = dayTable(d); return rank(Object.keys(t).map((id) => ({ id, name: nameOf(id), total: t[id].total, r: t[id].r }))); };
  const season = useMemo(() => {
    const st = seasonTable(days);
    const ids = [...new Set([...(data.players || []).filter((p) => p && p.id != null && !p.guest).map((p) => p.id), ...Object.keys(st.per)])];
    return { cols: st.cols, rows: rank(ids.map((id) => ({ id, name: labels[id] || "Left the team", total: st.per[id]?.total || 0, s: st.per[id]?.s || {} }))) };
  }, [days, data.players, labels]);
  const copy = async () => {
    let text;
    if (lb === "season") text = resultsText(`Unity Trophy, running total after ${plural(season.cols.length, "session")}`, season.rows);
    else {
      const done = boardDay.rounds.filter((_, i) => roundStatus(boardDay, i) === "done").length;
      text = resultsText(`Unity Trophy, ${niceDate(boardDay.dateISO)} (${done} of ${plural(boardDay.rounds.length, "round")} played)`, dayRows(boardDay));
    }
    try { await navigator.clipboard.writeText(text); showToast("Copied. Paste it into a message."); } catch { setSheet({ type: "copy", text }); }
  };

  // ---- views ----
  const earlierCard = () => {
    const list = days.filter((d) => d.id !== day?.id).reverse();
    return (
      <div className="card">
        <div className="label">Other sessions</div>
        {list.length === 0 && <div className="ut-sub">None yet. Each training's games show here once they are made.</div>}
        {list.map((d) => {
          const done = d.rounds.filter((_, i) => roundStatus(d, i) === "done").length;
          return (
            <button type="button" className="ut-act" key={d.id} onClick={() => { setPick(d.id); setTab("games"); toTop(); }}>
              <span><b>{niceDate(d.dateISO)}</b><small>{plural(dayPlayers(d).length, "player")} · {done} of {plural(d.rounds.length, "round")} played</small></span>
              <ChevronRight size={18} />
            </button>
          );
        })}
        {!readOnly && <div className="ut-links"><button type="button" className="ut-link quiet" onClick={() => setSheet({ type: "import", text: "", map: null })}>Bring in results from the old Unity Trophy page</button></div>}
      </div>
    );
  };

  const setupView = () => {
    if (readOnly) return (<><div className="card"><div className="label">{niceDate(occ)}</div><div className="ut-big sm">No games at this training</div><div className="ut-sub">The teams show here once the coach has made them.</div></div>{earlierCard()}</>);
    if (!squad.length) return (<><div className="card"><div className="ut-big sm">No players yet</div><div className="ut-sub">Add the squad on the Squad tab, then come back to set up the games.</div></div>{earlierCard()}</>);
    const label = enough ? layoutLabel(sizes) : "";
    const uneven = sizes.some((x) => x % 2 === 1);
    const locked = mode === "deck";
    const toggle = (id) => setAway((a) => { const b = { ...a }; if (b[id]) delete b[id]; else b[id] = true; return b; });
    return (<>
      <div className="card">
        <div className="ut-head" style={{ marginBottom: 0 }}><span className="label">New session</span><span className="ut-count">{niceDate(occ)}</span></div>
        <div className={"ut-big" + (label.length > 17 ? " sm" : "")}>{enough ? label : "Tick 4 or more"}</div>
        {enough
          ? <div className="ut-sub">{plural(n, "player")} · {plural(sizes.length, "game")} a round · {plural(roundsN, "round")}. Everyone plays every round.{uneven ? " One game has an extra player on one side, and that side is shared around." : ""}</div>
          : <div className="ut-sub">Tick who is here and the games appear.</div>}
      </div>
      <div className="card">
        <div className="ut-head"><span className="label">Who's here</span><span className="ut-count"><b>{n}</b> of {squad.length}</span></div>
        <HereChips players={squad} away={away} toggle={toggle} labels={labels} />
        <div className="ut-links">
          <button type="button" className="ut-link" onClick={() => setAway({})}>Everyone's here</button>
          <button type="button" className="ut-link quiet" onClick={() => setAway(Object.fromEntries(squad.map((p) => [p.id, true])))}>Clear all</button>
        </div>
        <div className="ut-hint">Anyone who replied that they're out starts unticked.</div>
      </div>
      <div className="card">
        <div className="label">Set-up</div>
        <div className="ut-row"><div><b>Games at once</b><small>One pitch each</small></div>
          <Stepper v={pitches} lo={1} hi={maxP} locked={locked || !enough} what="games at once" set={(v) => setSetup((x) => ({ ...x, pitches: clamp(v, 1, maxP) }))} /></div>
        <div className="ut-row"><div><b>Rounds</b><small>6 to 8 minutes each</small></div>
          <Stepper v={roundsN} lo={SETUP_MIN_ROUNDS} hi={MAX_ROUNDS} locked={locked} what="rounds" set={(v) => setSetup((x) => ({ ...x, rounds: clamp(v, SETUP_MIN_ROUNDS, MAX_ROUNDS) }))} /></div>
        <div className="ut-row col"><b>Teams</b>
          <div className="wi-seg" role="group" aria-label="How teams are picked">
            <button type="button" className={mode === "mix" ? "on" : ""} aria-pressed={mode === "mix"} onClick={() => setSetup((x) => ({ ...x, mode: "mix" }))}>Mixed for today</button>
            <button type="button" className={mode === "deck" ? "on" : ""} aria-pressed={mode === "deck"} disabled={!deckOK} style={deckOK ? undefined : { opacity: .45, cursor: "not-allowed" }} onClick={() => setSetup((x) => ({ ...x, mode: "deck" }))}>Deck table</button>
          </div>
          <span className="ut-hint">{mode === "deck"
            ? `The fixture table from the club's deck: ${roundsN} rounds, with numbers handed out at random.`
            : deckOK
              ? `New teams every round, mixed so kids play with as many different team-mates as they can. With ${n} players you can use the deck's fixture table instead.`
              : "New teams every round, mixed so kids play with as many different team-mates as they can. The deck's fixture table needs exactly 12, 16 or 24 players."}</span>
        </div>
        {enough && (
          <div className="ut-row col"><b>Bibs</b>
            <div>{bibsNow.map((p, g) => (
              <div className="ut-bibrow" key={g}><span className="label">Game {g + 1}</span>
                <BibButton g={g} colour={p.a} onPick={() => setSheet({ type: "bib", ctx: "setup", g, side: "a" })} /><em>v</em>
                <BibButton g={g} colour={p.b} onPick={() => setSheet({ type: "bib", ctx: "setup", g, side: "b" })} /></div>
            ))}</div>
            <span className="ut-hint">Tap a colour to change it. Each game keeps its two colours for the whole session.</span>
          </div>
        )}
      </div>
      <button type="button" className="btn ut-wide" disabled={!enough || busy} onClick={make}>{busy ? "Making the teams…" : "Make the teams"}</button>
      {earlierCard()}
    </>);
  };

  const sideView = (g, side, list, res) => {
    const pts = gamePoints(res, side), colour = bibKey(day, g, side);
    return (
      <div className="ut-side">
        <div className="ut-shead">
          {readOnly ? <Bib colour={colour} /> : <BibButton g={g} colour={colour} onPick={() => setSheet({ type: "bib", ctx: "day", g, side })} />}
          {pts !== null && <span className={`ut-pts ${pts === 3 ? "w" : pts === 1 ? "d" : "l"}`} aria-label={`${plural(pts, "point")} each`}>{pts ? `+${pts}` : "0"}</span>}
        </div>
        <ul>{[...(list || [])].sort(byName).map((id) => <li key={id}>{day.nums?.[id] ? <span className="ut-num">{day.nums[id]}</span> : null}<span>{nameOf(id)}</span></li>)}</ul>
      </div>
    );
  };
  const dayView = () => {
    const rd = day.rounds[r], games = rd.games || [];
    const size = (gm) => `${Math.max(gm.a.length, gm.b.length)}v${Math.min(gm.a.length, gm.b.length)}`;
    const inCount = games.filter((_, g) => isRes((day.results || {})[resKey(r, g)])).length;
    const state = status[r] === "done" ? "All results in" : inCount ? `${inCount} of ${games.length} results in` : "No results yet";
    const done = status[r] === "done";
    const first = firstFreeRound(day);
    const missed = day.wishes?.length ? [...new Set(wishMisses(day.rounds, day.wishes).map((m) => m.round + 1))].sort((a, b) => a - b) : [];
    return (<>
      {day.id !== own?.id && (
        <div className="card quiet">You're looking at {niceDate(day.dateISO)}.
          <div className="ut-links"><button type="button" className="ut-link" onClick={() => { setPick(null); toTop(); }}>Back to {niceDate(occ)}</button></div>
        </div>
      )}
      <div className="card">
        <div className="ut-head" style={{ marginBottom: 0 }}><span className="label">{niceDate(day.dateISO)}</span><span className="ut-count">{plural(roundPlayers(rd).length, "player")}</span></div>
        <div className="ut-big">Round {r + 1}<small>of {R}</small></div>
        <div className="ut-sub">{games.map(size).join(" · ")} · {state}</div>
        <div className="ut-pips" role="group" aria-label="Rounds">
          {day.rounds.map((_, i) => (
            <button type="button" key={i} className={`ut-pip ${status[i]}${i === r ? " cur" : ""}`} aria-current={i === r ? "true" : undefined}
              aria-label={`Round ${i + 1}, ${status[i] === "done" ? "played" : status[i] === "part" ? "part played" : "not played"}`} onClick={() => goRound(i)}>{i + 1}</button>
          ))}
        </div>
      </div>
      {games.map((gm, g) => {
        const v = (day.results || {})[resKey(r, g)], res = isRes(v) ? v : null;
        const ka = bibKey(day, g, "a"), kb = bibKey(day, g, "b");
        return (
          <div className="card ut-game" key={g}>
            <div className="ut-ghead"><span className="label">Game {g + 1}</span><span className="ut-gsize">{size(gm)}</span></div>
            <div className="ut-sides">{sideView(g, "a", gm.a, res)}{sideView(g, "b", gm.b, res)}</div>
            {readOnly ? <div className="ut-sub ut-said">{res === "D" ? "Draw" : res ? `${BIBS[res === "A" ? ka : kb]} won` : "No result yet"}</div> : <div className="ut-res" role="group" aria-label={`Result of game ${g + 1}`}>
              {[["A", `${BIBS[ka]} win`, ka], ["D", "Draw", ""], ["B", `${BIBS[kb]} win`, kb]].map(([val, text, c]) => (
                <button type="button" key={val} className={`ut-rbtn${c ? ` c-${c}` : " d"}${res === val ? " on" : ""}`} aria-pressed={res === val} onClick={() => setResult(g, val)}>
                  {c && <span className={`ut-dot c-${c}`} />}{text}
                </button>
              ))}
            </div>}
          </div>
        );
      })}
      <div className="ut-nav">
        <button type="button" className="btn ghost" disabled={r === 0} onClick={() => goRound(r - 1)}><ChevronLeft size={18} />{r === 0 ? "Back" : `Round ${r}`}</button>
        {r < R - 1
          ? <button type="button" className={"btn" + (done ? "" : " ghost")} onClick={() => goRound(r + 1)}>Round {r + 2}<ChevronRight size={18} /></button>
          : <button type="button" className={"btn" + (done ? "" : " ghost")} onClick={() => { setTab("board"); setLb("day"); setLbDay(day.id); toTop(); }}><Trophy size={18} />Leaderboard</button>}
      </div>
      {!readOnly && day.wishes?.length > 0 && (
        <div className="card">
          <div className="ut-head"><span className="label">Set pairings</span><span className="ut-count">This session</span></div>
          {day.wishes.map((w, i) => <div className="ut-body" key={i}>{pairingText(w, nameOf)}</div>)}
          <div className="ut-sub">{missed.length ? `Not kept in round${missed.length > 1 ? "s" : ""} ${joinAll(missed.map(String))}, with the players who were there.` : "Kept in every round. Rounds drawn again keep them too."}</div>
        </div>
      )}
      {!readOnly && <div className="card">
        <div className="label">Changes</div>
        {first < R && <button type="button" className="ut-act" disabled={busy} onClick={openPlayers}><i><Users size={18} /></i><span><b>Change who's playing</b><small>A late arrival, or someone heading home. Played rounds stay as they are.</small></span><ChevronRight size={18} /></button>}
        {status[r] === "todo" && <button type="button" className="ut-act" disabled={busy} onClick={reshuffle}><i><Shuffle size={18} /></i><span><b>Reshuffle round {r + 1}</b><small>Draw this round's teams again.{day.mode === "deck" ? " It will no longer follow the deck table." : ""}</small></span><ChevronRight size={18} /></button>}
        {R < MAX_ROUNDS && <button type="button" className="ut-act" disabled={busy} onClick={addRound}><i><Plus size={18} /></i><span><b>Add a round</b><small>One more mixed round at the end.</small></span><ChevronRight size={18} /></button>}
        {R > 1 && status[R - 1] === "todo" && <button type="button" className="ut-act" disabled={busy} onClick={removeLast}><i><Minus size={18} /></i><span><b>Remove round {R}</b><small>It has no result. For a session that stops early.</small></span><ChevronRight size={18} /></button>}
        <div className="ut-links"><button type="button" className="ut-link danger" disabled={busy} onClick={del}>{armed ? "Tap again to delete it and its results" : "Delete this session"}</button></div>
      </div>}
      {earlierCard()}
    </>);
  };

  const boardView = () => {
    if (!days.length) return <div className="card"><div className="label">Leaderboard</div><div className="ut-big sm">No games yet</div><div className="ut-sub">Set up a session in Games. The leaderboard fills in as results go in. Win 3, draw 1, loss 0.</div></div>;
    const seg = (
      <div className="wi-seg" role="group" aria-label="Which leaderboard">
        <button type="button" className={lb !== "season" ? "on" : ""} aria-pressed={lb !== "season"} onClick={() => setLb("day")}>One session</button>
        <button type="button" className={lb === "season" ? "on" : ""} aria-pressed={lb === "season"} onClick={() => setLb("season")}>Running total</button>
      </div>
    );
    const copyBtn = <button type="button" className="btn ghost ut-wide" onClick={copy}><Copy size={18} />Copy the results</button>;
    if (lb === "season") {
      const { cols, rows } = season, any = cols.length > 0 && rows.some((x) => x.total > 0);
      return (<>{seg}
        <Lead left="Running total" right={plural(cols.length, "session")} rows={rows} any={any} />
        <div className="card"><div className="ut-tw"><table className="ut-lb">
          <thead><tr><th className="pos" scope="col">#</th><th className="nm" scope="col">Player</th>{cols.map((c) => <th scope="col" key={c.id}>{shortDate(c.dateISO)}</th>)}<th className="tot" scope="col">Pts</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id} className={any && row.pos === 1 ? "top" : undefined}><td className="pos">{row.pos}</td><td className="nm">{row.name}</td>
              {cols.map((c) => { const v = row.s[c.id]; return v === undefined ? <td key={c.id} /> : <td key={c.id}><span className={"ut-sv" + (v ? "" : " zero")}>{v}</span></td>; })}
              <td className="tot">{row.total}</td></tr>
          ))}</tbody>
        </table></div><div className="ut-legend"><span>Blank: wasn't there, so no points that day</span></div></div>
        {cols.length > 0 && copyBtn}
      </>);
    }
    const d = boardDay, rows = dayRows(d), any = resultCount(d) > 0;
    const done = d.rounds.filter((_, i) => roundStatus(d, i) === "done").length;
    return (<>{seg}
      <Lead left={niceDate(d.dateISO)} right={`${done} of ${plural(d.rounds.length, "round")} played`} rows={rows} any={any} />
      <div className="card">
        {days.length > 1 && (
          <div className="field"><label htmlFor="ut-lb-day">Session</label>
            <select id="ut-lb-day" className="inp" value={d.id} onChange={(e) => setLbDay(e.target.value)}>{[...days].reverse().map((x) => <option key={x.id} value={x.id}>{niceDate(x.dateISO)}</option>)}</select></div>
        )}
        <div className="ut-tw"><table className="ut-lb">
          <thead><tr><th className="pos" scope="col">#</th><th className="nm" scope="col">Player</th>{d.rounds.map((_, i) => <th scope="col" key={i}>R{i + 1}</th>)}<th className="tot" scope="col">Pts</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id} className={any && row.pos === 1 ? "top" : undefined}><td className="pos">{row.pos}</td><td className="nm">{row.name}</td>
              {d.rounds.map((_, i) => <PtCell key={i} v={row.r[i]} />)}<td className="tot">{row.total}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="ut-legend"><span><span className="ut-pt w">3</span>Win</span><span><span className="ut-pt d">1</span>Draw</span><span><span className="ut-pt l">0</span>Loss</span><span>Blank: not in that round</span></div>
      </div>
      {any && copyBtn}
    </>);
  };

  const rulesView = () => (<>
    <div className="card"><div className="label">In-house games</div><div className="ut-purpose">An individual competition that maximises touches, intensity and decisions under pressure.</div></div>
    <div className="card"><div className="label">Scoring</div>
      <div className="ut-tiles"><div className="wi-tile in"><div className="v">3</div><div className="k">Win</div></div><div className="wi-tile"><div className="v">1</div><div className="k">Draw</div></div><div className="wi-tile"><div className="v">0</div><div className="k">Loss</div></div></div>
      <div className="ut-body">Every player earns their own points each round. Points add up across rounds on the leaderboard. The focus is how each player does, not where a team finishes.</div></div>
    <div className="card"><div className="label">Game format</div><ul className="ut-list"><li>6 to 8 minute games</li><li>Mix the fields: mini goals, ¾ goals and full-size goals</li><li>Fast, continuous play with minimal stoppages</li><li>3v3, 4v4, 5v5 or 6v6 depending on numbers</li></ul></div>
    <div className="card"><div className="label">Restarts</div><ul className="ut-list"><li>Players restart play themselves. No coach or referee resets</li><li>Builds ownership, speed of play and game understanding</li><li>Balls kept in a central spot for quick restarts</li></ul></div>
    <div className="card"><div className="label">Coach notes</div><ul className="ut-list">
      <li><b>Play over a few weeks</b><span>Poor attendance means no points, and it affects other players too. A good message about team unity.</span></li>
      <li><b>Prizes</b><span>Prizes for the group winners. Let the organiser know who wins.</span></li>
      <li><b>Combine teams</b><span>Join two teams together for the larger formats.</span></li>
      <li><b>Goalkeepers</b><span>GKs can take a number, or be given an extra number to balance numbers.</span></li>
      <li><b>Balls in a central spot</b><span>So players can restart quickly themselves.</span></li>
      <li><b>Between rounds</b><span>Players return all balls before points go on the leaderboard.</span></li></ul></div>
    <div className="card"><div className="label">How the teams are picked</div><ul className="ut-list">
      <li>Tick who's here and every round is drawn for that number. Everyone plays every round.</li>
      <li>Each round takes the teams that repeat the fewest team-mates and opponents, and keeps players moving between pitches.</li>
      <li>Rounds played on earlier days are remembered, so each new session favours kids who haven't been team-mates yet.</li>
      <li>With an odd number, one game has an extra player on one side. That side is shared around.</li>
      <li>Each game keeps its two bib colours for the whole session.{readOnly ? "" : " Tap a colour to change it."} A player who stays in the same game keeps the same bib where the draw allows.</li>
      <li>With exactly 12, 16 or 24 players you can use the deck's fixture table instead.</li>
      <li>Level on points means level on the leaderboard. The deck names no tie-breaker, so none is applied.</li>
      <li>{readOnly ? "Only coaches make the teams and enter the results."
        : parentsSee ? "Parents and players can see the games and the leaderboard, and can't change them. A coach can switch that off in Team settings, under Parents can see."
        : "Only coaches see any of this. A coach can let parents and players see the games and the leaderboard in Team settings, under Parents can see."}</li></ul></div>
  </>);

  // ---- sheets ----
  const sheetView = () => {
    if (!sheet) return null;
    const shut = () => setSheet(null);
    if (sheet.type === "copy") return (
      <Sheet title="Copy the results" close={shut}>
        <div className="note" style={{ marginBottom: 12 }}>Copying didn't work from here. Select the text below and copy it yourself.</div>
        <textarea className="ut-copy" readOnly aria-label="Results text" value={sheet.text} onFocus={(e) => e.target.select()} />
      </Sheet>
    );
    if (sheet.type === "bib") {
      const pairs = sheet.ctx === "day" ? dayBibs(day) : bibsNow, pair = pairs[sheet.g];
      if (!pair) return null;
      const mine = pair[sheet.side], theirs = pair[sheet.side === "a" ? "b" : "a"], used = {};
      pairs.forEach((p, g) => { if (g !== sheet.g) [p.a, p.b].forEach((c) => { (used[c] = used[c] || []).push(g + 1); }); });
      return (
        <Sheet title="Bib colour" close={shut}>
          <div className="note" style={{ marginBottom: 12 }}>Game {sheet.g + 1}, the team in {BIBS[mine]}.{sheet.ctx === "day" ? " The change shows on every round of this session. Results stay as they are." : ""}</div>
          <div className="ut-swatches">{BIB_CHOICES.map((c) => {
            const note = c === mine ? "This team now" : c === theirs ? "Swaps with the other team" : used[c] ? `Also in game ${used[c].join(" and ")}` : "";
            return <button type="button" key={c} className={"ut-swatch" + (c === mine ? " on" : "")} aria-pressed={c === mine} onClick={() => setBib(c)}><span className={`ut-dot big c-${c}`} /><span><b>{BIBS[c]}</b>{note && <small>{note}</small>}</span></button>;
          })}</div>
        </Sheet>
      );
    }
    if (sheet.type === "players") {
      const first = firstFreeRound(day), from = clamp(sheet.from, first, R - 1);
      const count = squad.filter((p) => !sheet.away[p.id]).length;
      const span = from === R - 1 ? `round ${R}` : `rounds ${from + 1} to ${R}`;
      const toggle = (id) => setSheet((s) => { const a = { ...s.away }; if (a[id]) delete a[id]; else a[id] = true; return { ...s, away: a }; });
      return (
        <Sheet title="Change who's playing" close={shut}>
          <div className="note" style={{ marginBottom: 12 }}>Rounds with a result stay as they are. The rest are drawn again for the new group. If a round is being played now, start from the one after it.</div>
          <div className="label">New teams from</div>
          <div className="ut-picks" role="group" aria-label="First round to draw again">
            {Array.from({ length: R - first }, (_, i) => first + i).map((i) => <button type="button" key={i} className={"ut-pick" + (i === from ? " on" : "")} aria-pressed={i === from} onClick={() => setSheet((s) => ({ ...s, from: i }))}>Round {i + 1}</button>)}
          </div>
          <div className="label" style={{ marginBottom: 8 }}>Who's here now · {count}</div>
          <HereChips players={squad} away={sheet.away} toggle={toggle} labels={labels} />
          <button type="button" className="btn" style={{ marginTop: 16 }} disabled={count < MIN_PLAYERS || busy} onClick={applyPlayers}>{count >= MIN_PLAYERS ? `Draw ${span} again` : "Tick 4 or more players"}</button>
        </Sheet>
      );
    }
    if (sheet.type === "import") return <ImportSheet {...{ sheet, setSheet, shut, data, days, labels, busy, act, showToast }} />;
    return null;
  };

  return (
    <div className="sp-take ut" ref={scroller}>
      <div className="sp-col">
        <header className="head">
          <button className="backbtn" aria-label="Back" onClick={close}><ChevronLeft size={18} /></button>
          <div className="hbody">
            <div className="hname sub">Unity Trophy</div>
            <div className="hkick">{niceDate(occ).replace(" ", ", ")}{training?.time ? ` · ${training.time}${training.endTime ? ` – ${training.endTime}` : ""}` : ""}</div>
          </div>
        </header>
        <div className="ut-wrap">
          <div className="wi-seg" role="tablist" aria-label="Unity Trophy">
            {[["games", "Games"], ["board", "Leaderboard"], ["rules", "Rules"]].map(([k, t]) => <button type="button" key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); toTop(); }}>{t}</button>)}
          </div>
          {tab === "board" ? boardView() : tab === "rules" ? rulesView() : day ? dayView() : setupView()}
        </div>
      </div>
      {sheetView()}
    </div>
  );
}

// ---- bringing in the old page's results ---------------------------------------
// The file is the old page's own data ({ format, players: { id: name },
// sessions: [...] }). Each name is matched to one of this team's players
// before anything is sent; the coach puts right any that could not be.
function ImportSheet({ sheet, setSheet, shut, data, days, labels, busy, act, showToast }) {
  const parsed = useMemo(() => {
    if (!sheet.text.trim()) return null;
    try {
      const f = JSON.parse(sheet.text);
      if (f?.format !== UNITY_FORMAT || !f.players || typeof f.players !== "object" || !Array.isArray(f.sessions)) return { error: "That isn't a Unity Trophy results file." };
      return { file: f };
    } catch { return { error: "That file couldn't be read." }; }
  }, [sheet.text]);
  const file = parsed?.file;
  const auto = useMemo(() => (file ? matchNames(file.players, data.players) : {}), [file, data.players]);
  const map = { ...auto, ...(sheet.map || {}) };
  const names = file ? Object.entries(file.players).sort((a, b) => String(a[1]).localeCompare(String(b[1]))) : [];
  const mapped = file ? mapDays(file, map) : [];
  const fresh = mapped.filter((d) => !days.some((x) => x.id === d.id));
  const unmatched = names.filter(([id]) => !map[id]).length;
  const twice = Object.values(map).filter(Boolean).some((v, i, a) => a.indexOf(v) !== i);
  const players = [...(data.players || [])].filter((p) => p && p.id != null).sort((a, b) => String(labels[a.id]).localeCompare(String(labels[b.id])));
  const read = (f) => { if (!f) return; const fr = new FileReader(); fr.onload = () => setSheet((s) => ({ ...s, text: String(fr.result || ""), map: null })); fr.readAsText(f); };
  const go = () => act({ action: "import", days: fresh }, { then: (j) => { shut(); showToast(`${plural(j?.added ?? fresh.length, "session")} brought in.`); } });
  return (
    <Sheet title="Bring in results" close={shut}>
      <div className="note" style={{ marginBottom: 12 }}>For the sessions played on the old Unity Trophy page. Choose the results file, check each name is matched to the right player, then bring them in. Nothing already here is changed.</div>
      <label className="btn ghost ut-wide" style={{ width: "100%", cursor: "pointer" }}><Upload size={18} />Choose the results file
        <input type="file" accept=".json,application/json" style={{ display: "none" }} aria-label="Results file" onChange={(e) => read(e.target.files?.[0])} /></label>
      <div className="field" style={{ marginTop: 12 }}><label htmlFor="ut-imp">Or paste it here</label>
        <textarea id="ut-imp" className="inp" rows={3} value={sheet.text} onChange={(e) => setSheet((s) => ({ ...s, text: e.target.value, map: null }))} /></div>
      {parsed?.error && <div className="note bad" role="alert">{parsed.error}</div>}
      {file && (<>
        <div className="note" role="status" style={{ marginBottom: 10 }}>
          {plural(mapped.length, "session")} in the file: {mapped.map((d) => `${shortDate(d.dateISO)} (${plural(Object.keys(d.results).length, "result")})`).join(", ") || "none that can be read"}.
          {mapped.length > fresh.length ? ` ${mapped.length - fresh.length} already here.` : ""}
        </div>
        <div className="label">Names in the file</div>
        {names.map(([id, name]) => (
          <div className="ut-map" key={id}><b>{String(name)}</b>
            <select className="inp" aria-label={`Player for ${name}`} value={map[id] || ""} onChange={(e) => setSheet((s) => ({ ...s, map: { ...(s.map || {}), [id]: e.target.value } }))}>
              <option value="">Not in this team</option>
              {players.map((p) => <option key={p.id} value={p.id}>{labels[p.id]}</option>)}
            </select></div>
        ))}
        {unmatched > 0 && <div className="note bad" style={{ marginTop: 10 }}>{plural(unmatched, "name")} not matched. Their games come in without them, so they get no points for those sessions.</div>}
        {twice && <div className="note bad" role="alert" style={{ marginTop: 10 }}>Two names are matched to the same player. Change one.</div>}
        <button type="button" className="btn" style={{ marginTop: 14 }} disabled={!fresh.length || twice || busy} onClick={go}>{fresh.length ? `Bring in ${plural(fresh.length, "session")}` : "Nothing new to bring in"}</button>
      </>)}
    </Sheet>
  );
}
