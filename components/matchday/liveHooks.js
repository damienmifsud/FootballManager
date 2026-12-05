"use client";
// Device-side hooks for the planner's live game (ported from GameDay v8): the
// alarm at sub times (beeps and vibration), keeping the screen awake, and the
// per-device alarm on/off preference. Everything here is feature-detected and
// swallows failures: a phone with no vibration, no wake lock or blocked audio
// still runs the clock. Coach devices only (the planner passes enabled=false
// for a parent's read-only view, whose clock ticks too).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ALERTS, alertBoundaries, alertsDue, alertsPast } from "@/lib/liveGame";

/* ----------------------------- alarm preference --------------------------- */

// On or muted, remembered on this device only: one coach muting their phone
// must not silence another's, and it is nothing a plan save should carry.
const ALARM_KEY = "fmgr.alarm";
export function useAlarmPref() {
  const [on, setOn] = useState(() => {
    try { return window.localStorage.getItem(ALARM_KEY) !== "off"; } catch { return true; }
  });
  const set = useCallback((next) => {
    setOn(next);
    try { window.localStorage.setItem(ALARM_KEY, next ? "on" : "off"); } catch {}
  }, []);
  return [on, set];
}

/* --------------------------------- alarm ---------------------------------- */

// One short triangle-wave beep (GameDay's chirp).
function chirp(ctx, at, freq, dur) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = "triangle";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(at);
  o.stop(at + dur + 0.05);
}

// Sounds the alerts as the clock (elapsedNow, seconds) moves: two beeps 30
// seconds before a change, three at the change, a siren at full time, each
// with vibration where the phone has it. The schedule itself is pure
// (lib/liveGame alertsDue).
//
// The clock is saved with the plan, so the planner can open on one that is
// already running or finished: whatever has already gone is treated as fired
// and never replayed. Muting silences sound and vibration both; alerts that
// pass while muted stay passed.
//
// Returns unlock(): browsers only let audio start from a tap, so the planner
// calls it from the play button and the alarm switch. A clock that was
// already running when the planner opened is unlocked by the first tap
// anywhere.
export function useSubAlarm({ enabled, elapsedNow, running, segments, gameLength, soundOn }) {
  const audioRef = useRef(null);
  const firedRef = useRef(null);
  const prevRef = useRef(null);
  const wasRunningRef = useRef(false);
  const boundaries = useMemo(() => alertBoundaries(segments, gameLength), [segments, gameLength]);

  const unlock = useCallback(() => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioRef.current) audioRef.current = new AC();
      if (audioRef.current.state === "suspended") Promise.resolve(audioRef.current.resume()).catch(() => {});
      return audioRef.current;
    } catch { return null; }
  }, []);

  const play = useCallback((kind) => {
    const spec = ALERTS[kind];
    if (!spec) return;
    try {
      const ctx = unlock();
      if (ctx) {
        const sound = () => {
          const t0 = ctx.currentTime + 0.03;
          for (let i = 0; i < spec.n; i++) chirp(ctx, t0 + i * spec.gap, spec.f, spec.d);
        };
        // Never queue onto a context that isn't running: its clock stands
        // still, so the beeps would all burst out together whenever it is
        // finally unlocked. Sound now, or as soon as it starts if that is
        // within a second; otherwise this alert is dropped.
        if (ctx.state === "running") sound();
        else {
          const asked = Date.now();
          Promise.resolve(ctx.resume()).then(() => { if (ctx.state === "running" && Date.now() - asked < 1000) sound(); }).catch(() => {});
        }
      }
    } catch {}
    // Separate, so a phone whose audio is blocked still buzzes.
    try { if (navigator.vibrate) navigator.vibrate(spec.vibrate); } catch {}
  }, [unlock]);

  useEffect(() => {
    if (!enabled) return;
    const prev = prevRef.current;
    const moving = running || wasRunningRef.current; // includes the tick that stops the clock at full time
    prevRef.current = elapsedNow;
    wasRunningRef.current = running;
    if (firedRef.current === null || prev === null) {
      firedRef.current = new Set(alertsPast(elapsedNow, boundaries));
      return;
    }
    if (elapsedNow < 1) { firedRef.current = new Set(); return; } // back at kick-off: everything is armed again
    if (!moving) return; // a paused clock nudged past a change sounds nothing
    const due = alertsDue(prev, elapsedNow, boundaries, firedRef.current);
    due.mark.forEach((k) => firedRef.current.add(k));
    if (due.play && soundOn) play(due.play);
  }, [enabled, elapsedNow, running, boundaries, soundOn, play]);

  // A clock already running when the planner opened: no tap has unlocked
  // audio yet, so the next one anywhere does. Only the end of a touch counts
  // as a tap to the browser (a finger going down does not), so this listens
  // on the events that do, and keeps listening until audio is really running.
  useEffect(() => {
    if (!enabled || !running || !soundOn) return;
    const EVENTS = ["pointerup", "touchend", "click", "keydown"];
    const off = () => EVENTS.forEach((ev) => document.removeEventListener(ev, onTap, true));
    const onTap = () => { const ctx = unlock(); if (!ctx || ctx.state === "running") off(); };
    EVENTS.forEach((ev) => document.addEventListener(ev, onTap, true));
    return off;
  }, [enabled, running, soundOn, unlock]);

  // Let the audio device go when the planner closes.
  useEffect(() => () => {
    try { if (audioRef.current) Promise.resolve(audioRef.current.close()).catch(() => {}); } catch {}
    audioRef.current = null;
  }, []);

  return unlock;
}

/* ------------------------------- wake lock -------------------------------- */

// Keeps the screen awake while `active`. Browsers drop the lock when the page
// is hidden, so it is asked for again when the page comes back. A lock that
// arrives after it is no longer wanted is released straight away.
export function useWakeLock(active) {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !navigator.wakeLock) return;
    let lock = null;
    let wanted = true;
    const release = (l) => { try { Promise.resolve(l.release()).catch(() => {}); } catch {} };
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (!wanted) { release(got); return; }
        if (lock && lock !== got) release(lock);
        lock = got;
      } catch {} // the screen may still sleep: not critical
    };
    request();
    const onVisible = () => { if (document.visibilityState === "visible") request(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      wanted = false;
      document.removeEventListener("visibilitychange", onVisible);
      if (lock) release(lock);
    };
  }, [active]);
}
