"use client";
// The sideline board (ported from GameDay v8's board mode): one block at a
// glance, big enough to read at arm's length. Who is on and where, who is on
// the bench, and who comes on and off at the next change. Display only: the
// clock, the alarm and the match log stay on the Game tab.
//
// It follows the clock ("LIVE") once the clock has started, or pages through
// the blocks by hand. Bystanders can read a board, so it shows first names
// only (lib/liveGame boardNames) and no reply dots. Coach only.
//
// Rendered inside the planner's `.mdp` root so the scoped utility classes
// apply; it covers the whole screen, tab bar included.
import React, { useEffect, useState } from "react";
import { X, ChevronLeft, ChevronRight } from "lucide-react";
import { fmtMin, fmtRange, diffOnOff } from "@/lib/planner";
import { P, DISPLAY, Disc } from "@/components/matchday/atoms";

export default function BoardView({
  title, kit, kitText, segments, plan, posFor, shapeAt, playersById, names, roster,
  liveIdx, started, clockText, countdownText, score, periodTagFor, periodNameAt, startIdx, onClose
}) {
  // Live-follow while the clock has started; else the block picked on the Plan tab.
  const [live, setLive] = useState(started);
  const [idx, setIdx] = useState(started ? liveIdx : startIdx);
  const last = Math.max(0, segments.length - 1);
  const following = live && started;
  const shown = Math.max(0, Math.min(last, following ? liveIdx : idx));

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const seg = segments[shown];
  if (!seg) return null;
  const assign = plan[shown] || {};
  const next = shown < last ? segments[shown + 1] : null;
  const diff = next ? diffOnOff(assign, plan[shown + 1] || {}) : null;
  const onNow = new Set(Object.values(assign));
  const bench = roster.filter((p) => p.available && !onNow.has(p.id));
  // The next change is at a break when the next block opens a new period.
  const nextTag = next ? periodTagFor(next.start) : null;
  const breakText = nextTag === "HT" ? "HALF-TIME" : nextTag ? "BREAK" : "";
  const period = periodNameAt ? periodNameAt(shown) : "";
  const nameOf = (id) => names[id] || (playersById[id]?.name || "").split(" ")[0] || "?";
  const hasScore = !!score && score.us + score.them > 0;
  const nextShape = next && shapeAt(shown + 1) !== shapeAt(shown) ? shapeAt(shown + 1) : null;

  // Leaving live keeps the block on screen (GameDay jumped back to block 1).
  const step = (d) => { setLive(false); setIdx(Math.max(0, Math.min(last, shown + d))); };
  const toggleLive = () => { if (following) { setIdx(shown); setLive(false); } else setLive(true); };

  return (
    <div className="fixed inset-0 z-50 flex flex-col" role="dialog" aria-modal="true" aria-label="Board view" style={{ background: P.paper }}>
      <div className="flex items-center justify-between gap-2 px-4" style={{ background: P.pitchA, color: "#fff", paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)", paddingBottom: 12 }}>
        <div className="min-w-0">
          <div className="uppercase" style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 18, lineHeight: 1.15, letterSpacing: 0.6, overflowWrap: "anywhere" }}>{title}</div>
          <div className="text-xs" style={{ color: "rgba(255,255,255,0.88)", fontWeight: 600 }}>
            Block {shown + 1} of {segments.length} · {fmtRange(seg.start, seg.end)}
            {period ? " · " + period : ""}
            {started ? " · " + clockText : ""}
            {hasScore ? " · " + score.us + "–" + score.them : ""}
          </div>
        </div>
        <button onClick={onClose} aria-label="Close board" className="flex shrink-0 items-center justify-center rounded-full" style={{ width: 44, height: 44, background: "rgba(255,255,255,0.16)" }}>
          <X size={22} color="#fff" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-2" style={{ overscrollBehavior: "contain" }}>
        {posFor(shown).map((pos) => {
          const pl = assign[pos.key] ? playersById[assign[pos.key]] : null;
          return (
            <div key={pos.key} className="flex items-center gap-3 py-1" style={{ borderBottom: "1px solid " + P.hair }}>
              <Disc player={pl} size={38} gk={pos.gk} kit={kit} kitText={kitText} plain />
              <span className="shrink-0 text-xs" style={{ width: 48, fontWeight: 800, letterSpacing: 0.5, color: pos.gk ? "#A8831B" : P.dim }}>{pos.label}</span>
              <span className="min-w-0 flex-1 truncate" style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 26, lineHeight: 1.15, color: pl ? P.ink : P.faint }}>
                {pl ? nameOf(pl.id) : "—"}
              </span>
            </div>
          );
        })}

        <div className="mt-2 text-sm" style={{ color: P.dim }}>
          <b>Bench:</b> {bench.map((p) => nameOf(p.id)).join(", ") || "—"}
        </div>

        <div className="mt-3 rounded-2xl p-3" style={{ background: P.card, border: "1px solid " + P.hair }}>
          {next ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 20 }}>
                  SUBS AT {fmtMin(next.start)}'{breakText ? " · " + breakText : ""}
                </span>
                {following && countdownText && <span style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 20, color: P.dim }}>{countdownText}</span>}
              </div>
              {diff.on.length || diff.off.length ? (
                <div className="mt-2 flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <span className="mt-1 rounded px-2 py-1 text-sm" style={{ background: P.on, color: "#fff", fontWeight: 800 }}>ON</span>
                    <span style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 22, lineHeight: 1.2 }}>{diff.on.map(nameOf).join(", ") || "—"}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="mt-1 rounded px-2 py-1 text-sm" style={{ background: P.off, color: "#fff", fontWeight: 800 }}>OFF</span>
                    <span style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 22, lineHeight: 1.2, color: P.dim }}>{diff.off.map(nameOf).join(", ") || "—"}</span>
                  </div>
                </div>
              ) : (
                <div className="mt-1 text-sm" style={{ color: P.dim }}>No changes. The same team stays on.</div>
              )}
              {nextShape && <div className="mt-2 text-sm" style={{ color: P.warn, fontWeight: 700 }}>New shape: {nextShape}</div>}
            </>
          ) : (
            <span style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 20 }}>FULL TIME AT {fmtMin(seg.end)}'</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 px-4 pt-2" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)", borderTop: "1px solid " + P.hair, background: P.paper }}>
        <button onClick={() => step(-1)} disabled={shown === 0} aria-label="Previous block" className="flex flex-1 items-center justify-center rounded-2xl"
          style={{ height: 56, border: "1px solid " + P.hair, background: P.card, opacity: shown === 0 ? 0.4 : 1 }}>
          <ChevronLeft size={26} />
        </button>
        {started && (
          <button onClick={toggleLive} aria-pressed={following} aria-label={following ? "Following the clock" : "Follow the clock"} className="rounded-2xl px-4 text-sm"
            style={{ height: 56, fontWeight: 800, letterSpacing: 1, background: following ? P.on : P.card, color: following ? "#fff" : P.dim, border: "1px solid " + (following ? P.on : P.hair) }}>
            LIVE
          </button>
        )}
        <button onClick={() => step(1)} disabled={shown === last} aria-label="Next block" className="flex flex-1 items-center justify-center rounded-2xl"
          style={{ height: 56, border: "1px solid " + P.hair, background: P.card, opacity: shown === last ? 0.4 : 1 }}>
          <ChevronRight size={26} />
        </button>
      </div>
    </div>
  );
}
