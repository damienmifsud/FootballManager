"use client";
// Shared look of the match-day planner (components/MatchDayPlanner.jsx) and
// its live-game pieces in this folder: the palette, fonts and small UI atoms.
// A coach's magnetic tactics board: paper sheet, striped pitch, kit-coloured
// discs. Everything here renders inside the planner's `.mdp` root, where the
// scoped utility classes (MDP_CSS in the planner) apply.
import React, { useState, useEffect } from "react";
import { round1 } from "@/lib/planner";
import { initials } from "@/lib/dashboardData";

export const P = {
  paper: "#F2F4EE",
  card: "#FFFFFF",
  ink: "#17211B",
  dim: "#6C7A70",
  faint: "#9AA79D",
  hair: "#E1E7DD",
  soft: "#EBEFE7",
  pitchA: "#2E7D48",
  pitchB: "#358952",
  line: "rgba(255,255,255,0.72)",
  on: "#1F8F52",
  off: "#D64545",
  warn: "#E07B1F",
  gk: "#F2C43D"
};
export const DISPLAY = "'Barlow Condensed','Arial Narrow',system-ui,sans-serif";
export const BODY = "'Barlow',system-ui,-apple-system,'Segoe UI',sans-serif";

export function kitFg(hex) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? P.ink : "#FFFFFF";
}

/* ------------------------------- UI atoms -------------------------------- */

export function Card({ children, style, className }) {
  return (
    <div
      className={"rounded-2xl " + (className || "")}
      style={{ background: P.card, border: "1px solid " + P.hair, boxShadow: "0 1px 2px rgba(23,33,27,0.04)", ...style }}
    >
      {children}
    </div>
  );
}
export function Eyebrow({ children }) {
  return (
    <div className="uppercase" style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 12, letterSpacing: 1.6, color: P.dim }}>
      {children}
    </div>
  );
}
export function Chip({ active, onClick, children, kit, dot }) {
  const fg = active ? kitFg(kit) : P.ink;
  return (
    <button
      onClick={onClick}
      className="relative shrink-0 rounded-full px-3 py-1 text-sm select-none"
      style={{
        background: active ? kit : P.card,
        color: fg,
        border: "1px solid " + (active ? kit : P.hair),
        fontWeight: active ? 600 : 500
      }}
    >
      {children}
      {dot && (
        <span className="absolute rounded-full" style={{ width: 7, height: 7, background: P.warn, top: -1, right: -1 }} />
      )}
    </button>
  );
}
export function NumBox({ value, onCommit, min, max, width, suffix }) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => { setTxt(String(value)); }, [value]);
  const commit = () => {
    let v = parseFloat(txt);
    if (isNaN(v)) v = value;
    v = Math.max(min, Math.min(max, v));
    v = round1(v);
    setTxt(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="number"
        inputMode="decimal"
        value={txt}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); }}
        className="rounded-xl px-2 py-1 text-center text-sm"
        style={{ width: width || 58, border: "1px solid " + P.hair, background: P.card, color: P.ink, fontWeight: 600 }}
      />
      {suffix && <span className="text-xs" style={{ color: P.dim }}>{suffix}</span>}
    </span>
  );
}
export function ArmedButton({ label, armedLabel, onConfirm, danger, className, style, ariaLabel }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 2600);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}
      aria-label={ariaLabel ? (armed ? ariaLabel + ": tap again to confirm" : ariaLabel) : undefined}
      className={"rounded-xl px-3 py-2 text-sm select-none " + (className || "")}
      style={{
        border: "1px solid " + (armed ? P.off : P.hair),
        color: danger ? P.off : P.ink,
        background: armed ? "rgba(214,69,69,0.08)" : P.card,
        fontWeight: 600,
        ...style
      }}
    >
      {armed ? (armedLabel || "Tap again to confirm") : label}
    </button>
  );
}
export function ToggleRow({ label, sub, value, onChange, kit }) {
  return (
    <button onClick={() => onChange(!value)} className="flex w-full items-center justify-between py-1 select-none">
      <span className="text-left">
        <span className="block text-sm" style={{ fontWeight: 600 }}>{label}</span>
        {sub && <span className="block text-xs" style={{ color: P.dim }}>{sub}</span>}
      </span>
      <span
        className="relative rounded-full transition"
        style={{ width: 44, height: 26, background: value ? kit : "#D7DED3", flexShrink: 0 }}
      >
        <span
          className="absolute rounded-full transition"
          style={{ width: 20, height: 20, top: 3, left: value ? 21 : 3, background: "#FFF", boxShadow: "0 1px 2px rgba(0,0,0,0.25)" }}
        />
      </span>
    </button>
  );
}
export function NoReplyTag() {
  return (
    <span className="rounded-full px-2 text-xs" style={{ background: "rgba(224,123,31,0.14)", color: P.warn, fontWeight: 700, paddingTop: 1, paddingBottom: 1 }}>
      no reply
    </span>
  );
}

/* -------------------------------- pitch ---------------------------------- */

export function PitchSVG() {
  const stripes = [];
  const H = 134, N = 8, bh = H / N;
  for (let i = 0; i < N; i++) {
    stripes.push(<rect key={i} x="0" y={i * bh} width="100" height={bh + 0.2} fill={i % 2 ? P.pitchB : P.pitchA} />);
  }
  const L = { stroke: P.line, strokeWidth: 0.7, fill: "none" };
  return (
    <svg viewBox="0 0 100 134" className="block h-full w-full" preserveAspectRatio="none">
      {stripes}
      <rect x="2.5" y="2.5" width="95" height="129" {...L} />
      <line x1="2.5" y1="67" x2="97.5" y2="67" {...L} />
      <circle cx="50" cy="67" r="9.5" {...L} />
      <circle cx="50" cy="67" r="0.9" fill={P.line} />
      {/* bottom (our) goal */}
      <rect x="28" y="106" width="44" height="25.5" {...L} />
      <rect x="39" y="121.5" width="22" height="10" {...L} />
      <circle cx="50" cy="112.5" r="0.9" fill={P.line} />
      <path d="M 40 106 A 10.5 10.5 0 0 1 60 106" {...L} />
      {/* top goal */}
      <rect x="28" y="2.5" width="44" height="25.5" {...L} />
      <rect x="39" y="2.5" width="22" height="10" {...L} />
      <circle cx="50" cy="21.5" r="0.9" fill={P.line} />
      <path d="M 40 28 A 10.5 10.5 0 0 0 60 28" {...L} />
      {/* corners */}
      <path d="M 2.5 6.5 A 4 4 0 0 0 6.5 2.5" {...L} />
      <path d="M 93.5 2.5 A 4 4 0 0 0 97.5 6.5" {...L} />
      <path d="M 97.5 127.5 A 4 4 0 0 0 93.5 131.5" {...L} />
      <path d="M 6.5 131.5 A 4 4 0 0 0 2.5 127.5" {...L} />
    </svg>
  );
}

/* --------------------------------- disc ---------------------------------- */

// Kit-coloured disc with the shirt number (or initials); gold for the keeper.
// A no-reply player gets a red dot on the shoulder unless `plain` is set.
export function Disc({ player, size, gk, kit, kitText, plain }) {
  const bg = gk ? P.gk : kit;
  const fg = gk ? P.ink : kitText;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className="inline-flex items-center justify-center rounded-full"
        style={{
          width: size, height: size, background: bg, color: fg,
          fontFamily: DISPLAY, fontWeight: 700, fontSize: size * 0.46,
          boxShadow: "inset 0 -2px 0 rgba(0,0,0,0.18), 0 1px 2px rgba(0,0,0,0.25)",
          border: "2px solid rgba(255,255,255,0.85)",
          flexShrink: 0
        }}
      >
        {player ? (player.number || initials(player.name)) : ""}
      </span>
      {!plain && player?.noReply && <span className="rdot" aria-label="No reply" />}
    </span>
  );
}
