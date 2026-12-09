"use client";
// Both teams together (My teams, account mode): for a family on two or more
// teams, the next two weeks across all of them in one list, with a reply
// control for each of the family's own players. A parent with a child in each
// of two teams answers both from here; someone who also plays answers for
// themselves as "You".
//
// The choice between this and one team at a time is theirs and is remembered
// (the teams_view cookie). The team cards below always open a single team.
//
// Reads /api/family, which gives only the schedule every parent on a team
// already sees and this family's own replies. A reply is one POST to
// /api/rsvp naming its team; the route answers it as the family there and
// refuses anything else, whatever this page offers.
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import { ClipboardList, Star, Medal, Check, X, MapPin, Navigation } from "lucide-react";
import { initials, placeUrl, fieldOf, sharedGround } from "@/lib/dashboardData";
import { shortTeamNames } from "@/lib/people";
import { OppCrest } from "@/components/Crest";

const MAX_AGE = 60 * 60 * 24 * 180; // 180 days, like the team and role cookies
const readChoice = () => {
  try { return /(?:^|;\s*)teams_view=separate(?:;|$)/.test(document.cookie) ? "separate" : "together"; } catch { return "together"; }
};
const saveChoice = (value) => { document.cookie = `teams_view=${value}; path=/; max-age=${MAX_AGE}; samesite=lax`; };

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateOf = (iso) => new Date(iso + "T00:00:00");
// "Sat 28 Nov"
export const shortDay = (iso) => { const d = dateOf(iso); return `${DOW[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
// "Today" / "Tomorrow" for the first two days of the list, else nothing.
const nearDay = (iso, todayISO) => {
  const gap = Math.round((dateOf(iso) - dateOf(todayISO)) / 86400000);
  return gap === 0 ? "Today" : gap === 1 ? "Tomorrow" : "";
};
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
// A game shows the opposition's crest; the other kinds an icon.
const ICONS = { training: ClipboardList, event: Star, carnival: Medal };
const EventMark = ({ item }) => {
  if (item.what === "game") return <span className="auth-ev-ic opp"><OppCrest name={item.opponent} crest={item.opponentCrest} className="auth-opp" discClass="auth-opp ph" /></span>;
  const Icon = ICONS[item.what] || Star;
  return <span className={"auth-ev-ic " + item.what}><Icon size={16} aria-hidden="true" /></span>;
};
const homeAway = (item) => (item.homeAway === "H" ? "Home" : item.homeAway === "A" ? "Away" : "");
// Where it is, with the way there when there is a place to find.
const PlaceLine = ({ text, link, map }) => {
  const href = link || map ? placeUrl(link, map) : "";
  return (
    <div className="auth-brief-place">
      <span><MapPin size={12} aria-hidden="true" />{href ? <a tabIndex={-1} href={href} target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "underline" }}>{text}</a> : <span>{text}</span>}</span>
      {href && <a className="auth-dir" href={href} target="_blank" rel="noopener noreferrer"><Navigation size={13} aria-hidden="true" />Directions</a>}
    </div>
  );
};
// What a reply is for, said in full on the sheet that asks: the opposition's
// crest and name (or the event's icon and title), when, for which team, and
// where. A paired round's reply covers both games, so each side has its own
// line; a ground the two share is named once, with the way there.
function Brief({ item, teamName }) {
  const sides = Array.isArray(item.sides) && item.sides.length === 2 ? item.sides : null;
  const shared = sides ? sharedGround(sides[0].place, sides[1].place) : "";
  return (
    <div className="auth-brief">
      <div className="auth-ev-top">
        <EventMark item={item} />
        <div className="auth-ev-body">
          <div className="auth-ev-title">{item.title}</div>
          <div className="auth-ev-meta">{[shortDay(item.dateISO), sides ? "" : whenText(item), teamName, homeAway(item)].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      {sides ? (<>
        {shared && <PlaceLine text={shared} link={shared} />}
        <div className={"auth-brief-sides" + (shared ? "" : " first")}>
          {sides.map((g) => (
            <div className="auth-brief-side" key={g.side}>
              <span className="auth-pill">{g.side}</span>
              <b>{g.time || "TBC"}</b>
              <span>{(shared ? fieldOf(g.place) : g.place) || "Venue to be confirmed"}</span>
            </div>
          ))}
        </div>
      </>) : (item.place || item.what === "game") && <PlaceLine text={item.place || "Venue to be confirmed"} link={item.place} map={item.mapUrl} />}
    </div>
  );
}
const whenText = (item) => (item.time ? (item.endTime ? `${item.time}–${item.endTime}` : item.time) : "Time to come");
const statusWord = (status) => (status === "in" ? "In" : status === "out" ? "Out" : "Reply");

export default function FamilyWeek() {
  const [choice, setChoice] = useState(null); // read from the cookie once on the client
  const [data, setData] = useState(null);     // /api/family
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);     // { item, reply } being answered
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheetErr, setSheetErr] = useState("");
  const [said, setSaid] = useState("");       // what just happened, said once
  const sheetRef = useRef(null);              // the open reply sheet
  // Replies saved so far. The list is read again after each one, in the
  // background; a read that began before a later reply was saved is not shown
  // over it (that reply's own read follows).
  const saved = useRef(0);
  const fromRef = useRef(null);               // the button it was opened from

  useEffect(() => { setChoice(readChoice()); }, []);
  const load = useCallback(async () => {
    const at = saved.current;
    try {
      const r = await fetch("/api/family", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load what is coming up.");
      if (saved.current !== at) return;
      setData(j); setErr("");
    } catch (e) { if (saved.current === at) setErr(String(e.message || e)); }
  }, []);
  useEffect(() => { if (choice === "together") load(); }, [choice, load]);
  useEffect(() => {
    if (!said) return undefined;
    const t = setTimeout(() => setSaid(""), 2200);
    return () => clearTimeout(t);
  }, [said]);

  const choose = (value) => { saveChoice(value); setChoice(value); };
  const short = useMemo(() => shortTeamNames((data?.teams || []).map((t) => t.teamName)), [data]);
  // The list by day, in the order the route sends it.
  const days = useMemo(() => {
    const out = [];
    for (const item of data?.items || []) {
      const last = out[out.length - 1];
      if (last && last.iso === item.dateISO) last.items.push(item); else out.push({ iso: item.dateISO, items: [item] });
    }
    return out;
  }, [data]);
  const toGive = (data?.items || []).reduce((n, item) => n + item.replies.filter((r) => !r.status).length, 0);
  const asked = (data?.items || []).some((item) => item.replies.length > 0);
  const readOnly = !!data?.readOnly;

  const answer = (item, reply, from) => { fromRef.current = from || null; setOpen({ item, reply }); setNote(""); setSheetErr(""); };
  const close = () => { if (!busy) setOpen(null); };

  // The reply sheet is a modal dialog: focus moves into it when it opens and
  // goes back to the button it came from when it closes. A layout effect, so
  // focus moves in the same step as the sheet comes and goes: with a plain
  // effect there was a moment, after the sheet was gone and before focus came
  // back, when it was on the page itself.
  const sheetOpen = !!open;
  useLayoutEffect(() => {
    if (!sheetOpen) return undefined;
    sheetRef.current?.focus();
    return () => { const from = fromRef.current; if (from && from.isConnected) from.focus(); };
  }, [sheetOpen]);
  // Escape closes it, and Tab stays inside it.
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") { if (!busy) setOpen(null); return; }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const stops = [...sheetRef.current.querySelectorAll("a[href]:not([tabindex=\"-1\"]), button:not([disabled]), input")];
      if (!stops.length) return;
      const at = document.activeElement;
      if (e.shiftKey && (at === stops[0] || at === sheetRef.current)) { e.preventDefault(); stops[stops.length - 1].focus(); }
      else if (!e.shiftKey && at === stops[stops.length - 1]) { e.preventDefault(); stops[0].focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen, busy]);
  const send = async (value) => {
    const { item, reply } = open;
    const status = reply.status === value ? null : value; // the one already chosen clears it
    setBusy(true); setSheetErr("");
    try {
      const r = await fetch("/api/rsvp", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: item.kind, id: item.id, ...(item.kind === "session" ? { occ: item.occ } : {}),
          playerId: reply.playerId, status, ...(status === "out" ? { reason: note.trim() } : {}), teamSlug: item.teamSlug
        })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error && j.error !== "forbidden" ? j.error : "Couldn't save that reply. Try again.");
      const who = reply.isSelf ? "You're" : `${firstName(reply.name)}'s`;
      const day = DAYS[dateOf(item.dateISO).getDay()];
      // An Out reply passes on that player's duties for the game (/api/rsvp).
      const passed = status === "out" && Array.isArray(j.handedOn) && j.handedOn.length
        ? ` · ${j.handedOn.length === 1 ? "their duty" : "their duties"} for that game passed on to someone else, and the coach is told` : "";
      setSaid((status === "in" ? `${who} in for ${day}` : status === "out" ? `${who} out for ${day}` : reply.isSelf ? "Your reply is cleared" : `${firstName(reply.name)}'s reply cleared`) + passed);
      // The row shows the reply at once, and the next sheet can be used straight
      // away: the list is read again from the server in the background.
      saved.current += 1;
      const reason = status === "out" ? note.trim().slice(0, 80) : "";
      const same = (it) => it.teamSlug === item.teamSlug && it.kind === item.kind && it.id === item.id && (it.occ || "") === (item.occ || "");
      setData((d) => d && {
        ...d,
        items: (d.items || []).map((it) => (!same(it) ? it : {
          ...it,
          replies: it.replies.map((r) => {
            if (r.playerId !== reply.playerId) return r;
            const { reason: _was, ...rest } = r;
            return { ...rest, status, ...(reason ? { reason } : {}) };
          })
        }))
      });
      setOpen(null);
    } catch (e) { setSheetErr(String(e.message || e)); setBusy(false); return; }
    setBusy(false);
    load();
  };

  if (!choice) return null;
  return (
    <section className="auth-week" aria-label="My teams together">
      <div className="auth-seg" role="group" aria-label="How to see my teams">
        <button type="button" className={choice === "together" ? "on" : ""} aria-pressed={choice === "together"} onClick={() => choose("together")}>Together</button>
        <button type="button" className={choice === "separate" ? "on" : ""} aria-pressed={choice === "separate"} onClick={() => choose("separate")}>One team at a time</button>
      </div>

      {choice === "separate" && <div className="auth-help auth-week-help">Open a team below. Together shows the next two weeks for all of them in one list.</div>}

      {choice === "together" && (<>
        <div className="auth-week-head">
          <span className="auth-label">Coming up</span>
          {data && asked && <span className="auth-week-count" role="status">{toGive === 0 ? "All replied" : `${toGive} ${toGive === 1 ? "reply" : "replies"} to give`}</span>}
        </div>
        {err && (
          <div className="auth-card">
            <div className="auth-err" role="alert" style={{ marginTop: 0 }}>{err}</div>
            <button type="button" className="auth-ghost" onClick={load}>Try again</button>
          </div>
        )}
        {!data && !err && <div className="auth-card auth-loading">Loading what is coming up…</div>}
        {data && days.length === 0 && <div className="auth-card auth-body">Nothing on in the next two weeks.</div>}
        {readOnly && days.length > 0 && <div className="auth-help auth-week-help">Read only while viewing as someone else.</div>}

        {days.map((day) => (
          <div className="auth-card auth-day" key={day.iso}>
            <div className="auth-day-head">
              {nearDay(day.iso, data.todayISO) && <span>{nearDay(day.iso, data.todayISO)}</span>}{shortDay(day.iso)}
            </div>
            {day.items.map((item) => {
              return (
                <div className="auth-ev" key={item.teamSlug + ":" + item.id + ":" + (item.occ || "")}>
                  <div className="auth-ev-top">
                    <EventMark item={item} />
                    <div className="auth-ev-body">
                      <div className="auth-ev-title">{item.title}</div>
                      <div className="auth-ev-meta"><b>{whenText(item)}</b>{item.place ? " · " + item.place : ""}</div>
                      <div className="auth-ev-tags">
                        <span className="auth-pill">{short(item.teamName)}</span>
                        {item.label && <span className="auth-ev-label">{item.label}</span>}
                        {item.cancelled && <span className="auth-pill cancelled">Cancelled</span>}
                      </div>
                    </div>
                  </div>
                  {item.replies.map((reply) => {
                    const who = reply.isSelf ? "You" : firstName(reply.name);
                    return (
                      <div className="auth-reply" key={reply.playerId}>
                        <span className="avatar" aria-hidden="true">{initials(reply.name)}</span>
                        <span className="who">{who}</span>
                        {readOnly
                          ? <span className={"auth-pill st" + (reply.status ? " " + reply.status : "")}>{reply.status ? statusWord(reply.status) : "No reply"}</span>
                          : <button type="button" className={"auth-rr" + (reply.status ? " " + reply.status : "")}
                              aria-label={`${reply.isSelf ? "Your reply" : `Reply for ${firstName(reply.name)}`}, ${item.title}, ${shortDay(item.dateISO)}: ${reply.status ? statusWord(reply.status) : "not given"}`}
                              onClick={(e) => answer(item, reply, e.currentTarget)}>{statusWord(reply.status)}</button>}
                      </div>
                    );
                  })}
                  {!item.cancelled && item.replies.length === 0 && <div className="auth-ev-note">No reply needed for this one.</div>}
                </div>
              );
            })}
          </div>
        ))}
      </>)}

      {open && (
        <div className="auth-ov" onClick={close}>
          <div className="auth-sheet" role="dialog" aria-modal="true" aria-labelledby="fw-sheet-title" tabIndex={-1} ref={sheetRef} onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <div className="auth-sheet-title" id="fw-sheet-title">{open.reply.isSelf ? "Your reply" : `Reply for ${firstName(open.reply.name)}`}</div>
            <Brief item={open.item} teamName={short(open.item.teamName)} />
            <div className="auth-rs-grid">
              <button type="button" className={"auth-rs in" + (open.reply.status === "in" ? " sel" : "")} aria-pressed={open.reply.status === "in"} disabled={busy} onClick={() => send("in")}><Check size={18} aria-hidden="true" />In</button>
              <button type="button" className={"auth-rs out" + (open.reply.status === "out" ? " sel" : "")} aria-pressed={open.reply.status === "out"} disabled={busy} onClick={() => send("out")}><X size={18} aria-hidden="true" />Out</button>
            </div>
            {open.item.paired && <div className="auth-sheet-foot">Your reply covers both games this round.</div>}
            <input className="auth-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for coach (optional)" aria-label="Note for coach" />
            {sheetErr && <div className="auth-err" role="alert">{sheetErr}</div>}
            <div className="auth-sheet-foot">The coach sees replies straight away. You can change it any time before {open.item.kind === "game" ? "kick-off" : "it starts"}.</div>
            <button type="button" className="auth-ghost" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </div>
      )}
      {said && <div className="auth-toast" role="status">{said}</div>}
    </section>
  );
}
