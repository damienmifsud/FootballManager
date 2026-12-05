"use client";
// The coach's match log on the planner's Game tab (ported from GameDay v8):
// one tap for a goal either way, a short note, each stamped with the match
// clock. The score is the goals in the log, so removing a goal takes it off
// the score. Coach only: parents never receive the log (lib/visibility.js).
import React, { useState } from "react";
import { ClipboardList, X } from "lucide-react";
import { fmtMin } from "@/lib/planner";
import { sortedLog, MAX_LOG, MAX_NOTE } from "@/lib/liveGame";
import { P, DISPLAY, Card, Eyebrow, ArmedButton } from "@/components/matchday/atoms";

export default function MatchLogCard({ kit, kitText, log, score, minuteNow, onGoal, onNote, onRemove, onClear }) {
  const [text, setText] = useState("");
  const rows = sortedLog(log);
  const full = log.length >= MAX_LOG;
  const commit = () => {
    const t = text.trim();
    if (!t || full) return;
    onNote(t);
    setText("");
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-2"><ClipboardList size={14} color={P.dim} /><Eyebrow>Match log</Eyebrow></span>
        <span aria-label={`Score: us ${score.us}, them ${score.them}`} style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 26, lineHeight: 1 }}>
          {score.us}–{score.them}
        </span>
      </div>

      <div className="mt-3 flex gap-2">
        <button onClick={() => onGoal("us")} disabled={full} className="flex-1 rounded-xl py-3 text-center text-sm"
          style={{ background: kit, color: kitText, fontWeight: 700, opacity: full ? 0.45 : 1 }}>Goal, us</button>
        <button onClick={() => onGoal("them")} disabled={full} className="flex-1 rounded-xl py-3 text-center text-sm"
          style={{ background: P.card, border: "1px solid " + P.hair, fontWeight: 700, opacity: full ? 0.45 : 1 }}>Goal, them</button>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <input
          value={text}
          maxLength={MAX_NOTE}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
          aria-label="Note"
          placeholder={`Note at ${fmtMin(minuteNow)}' (e.g. they went 3 at the back)`}
          className="min-w-0 flex-1 rounded-xl px-3 py-2 text-sm"
          style={{ border: "1px solid " + P.hair, background: P.card }}
        />
        <button onClick={commit} disabled={!text.trim() || full} className="rounded-xl px-3 py-2 text-sm"
          style={{ border: "1px solid " + P.hair, fontWeight: 700, opacity: !text.trim() || full ? 0.45 : 1 }}>Log</button>
      </div>

      {rows.length === 0 ? (
        <div className="mt-3 text-xs" style={{ color: P.dim }}>Goals and notes are stamped with the match clock and saved with this game.</div>
      ) : (
        <div className="mt-3">
          {rows.map((e) => (
            <div key={e.id} className="flex items-center gap-2 py-1" style={{ borderTop: "1px solid " + P.soft }}>
              <span className="shrink-0 text-xs" style={{ width: 40, color: P.dim, fontWeight: 700 }}>{fmtMin(e.t)}'</span>
              {e.kind === "goal" ? (
                <span className="min-w-0 flex-1 text-sm" style={{ fontWeight: 700, color: e.side === "us" ? P.on : P.off }}>{e.side === "us" ? "Goal, us" : "Goal, them"}</span>
              ) : (
                <span className="min-w-0 flex-1 text-sm" style={{ overflowWrap: "anywhere" }}>{e.text}</span>
              )}
              <button onClick={() => onRemove(e.id)} aria-label={"Remove entry: " + (e.kind === "goal" ? (e.side === "us" ? "goal, us" : "goal, them") : e.text) + " at " + fmtMin(e.t) + "'"}
                className="flex shrink-0 items-center justify-center rounded-full" style={{ width: 28, height: 28, color: P.dim }}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {full && <div className="mt-2 text-xs" style={{ color: P.warn, fontWeight: 600 }}>The log is full ({MAX_LOG} entries). Remove one to add another.</div>}

      {rows.length > 0 && (
        <div className="mt-3">
          <ArmedButton label="Clear score and log" armedLabel="Sure? Tap again" onConfirm={onClear} danger style={{ paddingTop: 4, paddingBottom: 4, fontSize: 12 }} />
        </div>
      )}
    </Card>
  );
}
