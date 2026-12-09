"use client";
import { createContext, createElement, useContext, useEffect, useRef, useState } from "react";

// The public site's page state, as the design canvas's pages keep it (their
// renderVals, design/public-site-2026-12/*.dc.html): the register form, the
// Ask questions and the Teams page's kit picker. One per page, shared by the
// parts of the page a visitor can tap (components/site/islands) and the phones
// they drive (an Ask question is answered by the phone beside it, the kit
// picker dresses its phone): <SiteState> holds it, useSiteState() reads it.
//
// `form`, per page (components/site/content.js, read from the page's logic):
//   role, teams      - the register form's starting choices
//   roles, teamSizes - the choices on offer
//   questions        - the Ask questions, for a page that has them
//
// The register form keeps what's typed and checks the email, then sends the
// entry to /api/register-interest (lib/registerInterest.js), with the page it
// was sent from, and says "You're on the list" once the site has kept it.
// The canvas has no words for an entry that didn't go: these are ours.
export const EMAIL = /^\S+@\S+\.\S+$/;
export const EMAIL_MISSING = "Add your email address so we can reach you.";
export const NOT_SENT = "That didn't go through. Check your connection and try again.";
export const TOO_MANY = "That's a lot of tries in a row. Please wait a few minutes, then try again.";
export const INTEREST_URL = "/api/register-interest";
export const FIND_URL = "/api/find-team";
export const FIND_MIN = 2;
export const FIND_WAIT_MS = 250;

// Find your team / Find your club: the form searches the teams and clubs in
// the Squadi draws the app has synced (/api/find-team, lib/teamFinder.js),
// a quarter of a second after the typing stops. A team picked fills in its
// club, age group and boys or girls; one not found is told by its club (found
// or as typed), age group, boys or girls and division.
export const AGES = ["U6", "U7", "U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16", "U17", "U18"];
export const GENDERS = ["Boys", "Girls"];
// No division is kept for the draws' teams yet, so "Not sure" is all there is.
export const DIVISIONS = ["Not sure"];
export const NOT_LISTED = "Not found on Squadi";
const FROM_SQUADI = "From Squadi";

const KITS = [["#C8102E", "Red"], ["#1F4FD1", "Royal blue"], ["#17703D", "Green"], ["#111418", "Black"], ["#6B3FB8", "Purple"], ["#C2570C", "Orange"]];

const Context = createContext(null);

// `page` is the page's key (components/site/content.js), sent with an entry.
export function SiteState({ form, page = "", children }) {
  const [s, setS] = useState({});
  const sending = useRef(false);
  const setState = (patch) => setS((prev) => ({ ...prev, ...patch }));
  useSearch(s.fq, "team", (results, q) => setS((prev) => (prev.fq === q ? { ...prev, fHits: results } : prev)));
  useSearch(s.cq, "club", (results, q) => setS((prev) => (prev.cq === q ? { ...prev, cHits: results } : prev)));
  return createElement(Context.Provider, { value: pageValues(form || {}, s, setState, { page, sending }) }, children);
}

// Searches `q` once the typing stops; `got(results, q)` takes what came back
// for the words it was asked about, or "failed".
function useSearch(q, kind, got) {
  const latest = useRef(got);
  latest.current = got;
  useEffect(() => {
    const query = String(q || "").trim();
    if (query.length < FIND_MIN) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      // A search that fails (too many, the site busy, no connection) is not
      // "no team matches": it shows no results, and the way to tell us about
      // the team, but never says the team isn't there.
      let results = "failed";
      try {
        const res = await fetch(`${FIND_URL}?kind=${kind}&q=${encodeURIComponent(query)}`);
        const got = res.ok ? (await res.json())?.results : null;
        if (Array.isArray(got)) results = got;
      } catch {}
      if (live) latest.current(results, q);
    }, FIND_WAIT_MS);
    return () => { live = false; clearTimeout(t); };
  }, [q, kind]);
}

// The crest beside a team or club: Olympic FC's own, or the club's initials.
const badge = (club, olympic) => ({
  olympic: !!olympic, other: !olympic,
  ini: String(club || "").replace(/\b(FC|SC)\b/g, "").trim().split(/\s+/).map((x) => x.charAt(0)).join("").slice(0, 2).toUpperCase()
});
const teamLine = (t) => [t.age, t.gender].filter(Boolean).join(" · ") || "From Squadi";

// `optional`: a phone, which can stand on its own, gets null outside a page.
export function useSiteState({ optional = false } = {}) {
  const v = useContext(Context);
  if (!v && !optional) throw new Error("useSiteState needs <SiteState> around the page");
  return v;
}

// The page's values, as the canvas's renderVals gives them.
function pageValues({ role: role0 = "Coach", teams: teams0 = "1", roles = [], teamSizes = [], questions = [] }, s, setState, { page = "", sending = { current: false } } = {}) {
  const role = s.role || role0;
  const teams = s.teams || teams0;
  const set = (k) => (e) => setState({ [k]: e.target.value, err: "" });
  const f = {
    name: s.name || "", email: s.email || "", club: s.club || "",
    setName: set("name"), setEmail: set("email"), setClub: set("club"),
    err: s.err || "", hasErr: !!s.err
  };
  const pickable = (list, cur, key) => list.map((label) => ({
    label, on: label === cur ? "on" : "", pressed: label === cur ? "true" : "false",
    pick: () => setState({ [key]: label })
  }));
  const fq = s.fq || "";
  const fReady = fq.trim().length >= FIND_MIN;
  // Results are for the words typed: typing clears them till the new ones come.
  const fHits = fReady && Array.isArray(s.fHits) ? s.fHits : [];
  const tp = s.fpick || null;
  const find = {
    q: fq, setQ: (e) => setState({ fq: e.target.value, fpick: null, fHits: null }),
    searching: !tp && !s.fman, typing: !tp && !s.fman && fReady, none: fReady && Array.isArray(s.fHits) && s.fHits.length === 0,
    matches: fHits.map((t) => ({ name: t.name, line: teamLine(t), ...badge(t.club, t.olympic), pick: () => setState({ fpick: t }) })),
    picked: !!tp, name: tp ? tp.name : "", line: tp ? teamLine(tp) : "", ...badge(tp ? tp.club : "", tp?.olympic),
    change: () => setState({ fpick: null, fq: "", fHits: null }),
    manual: !tp && !!s.fman, toManual: () => setState({ fman: true }), toSearch: () => setState({ fman: false })
  };
  const cq = s.cq || "";
  const cReady = cq.trim().length >= FIND_MIN;
  const cp = s.cpick || null;
  const cHits = cReady && Array.isArray(s.cHits) ? s.cHits : [];
  const clubFind = {
    q: cq, setQ: (e) => setState({ cq: e.target.value, cpick: null, cHits: null }),
    searching: !cp, typing: !cp && cReady,
    matches: cHits.map((c) => ({ name: c.name, ...badge(c.name, c.olympic), pick: () => setState({ cpick: { name: c.name, olympic: !!c.olympic } }) })),
    keepLabel: "Not listed? Use \u201c" + cq.trim() + "\u201d",
    keep: () => setState({ cpick: { name: cq.trim().slice(0, 160), kept: true } }),
    picked: !!cp, name: cp ? cp.name : "", line: cp?.kept ? NOT_LISTED : FROM_SQUADI, ...badge(cp ? cp.name : "", cp?.olympic),
    change: () => setState({ cpick: null, cq: "", cHits: null })
  };
  // The team, as the entry carries it: the one found, or the one described.
  // The clubs' form asks only for the club, with no team search before it.
  // Details from a way the visitor left ("Search for your team instead")
  // never go: only those of the way showing when the entry is sent.
  const clubsForm = page === "clubs";
  const teamOf = () => {
    if (tp) return { found: true, name: tp.name, club: tp.club || "", age: tp.age || "", gender: tp.gender || "" };
    if (clubsForm) return cp ? { found: false, club: cp.name, clubListed: !cp.kept } : null;
    if (!s.fman) return null;
    const t = { found: false, club: cp ? cp.name : "", clubListed: !!cp && !cp.kept, age: s.mage || "", gender: s.mg || "", division: s.mdiv || "" };
    return t.club || t.age || t.gender || t.division ? t : null;
  };
  const clubOfEntry = () => String(s.club || (tp ? tp.club : (clubsForm || s.fman) && cp ? cp.name : "") || "").trim();

  // Sent once at a time: a second tap while the first is on its way does nothing.
  const submit = async () => {
    if (sending.current) return;
    const email = String(s.email || "").trim();
    if (!EMAIL.test(email)) { setState({ err: EMAIL_MISSING }); return; }
    sending.current = true;
    setState({ err: "" });
    let err = NOT_SENT;
    try {
      const res = await fetch(INTEREST_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: String(s.name || "").trim(), email, club: clubOfEntry(), role, teams, page, team: teamOf() })
      });
      if (res.ok) err = "";
      else if (res.status === 429) err = TOO_MANY;
      else if (res.status === 400 && (await res.json().catch(() => ({}))).error === "email") err = EMAIL_MISSING;
    } catch {}
    sending.current = false;
    setState(err ? { err } : { sent: true, err: "" });
  };

  // A question tapped is asked on the phone beside it, brought into view.
  const askQs = questions.map((q) => ({
    q, on: s.askQ === q ? "on" : "",
    tap: () => {
      setState({ askQ: q, askN: (s.askN || 0) + 1 });
      const el = document.getElementById("ask-phone");
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.top > window.innerHeight * 0.5 || r.bottom < 160) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }));

  const kitCol = s.kitCol || "#C8102E";
  const kits = KITS.map(([hex, name]) => ({
    hex, name, on: hex === kitCol ? "on" : "", pressed: hex === kitCol ? "true" : "false",
    pick: () => setState({ kitCol: hex })
  }));

  return {
    f, roles: pickable(roles, role, "role"), teamSizes: pickable(teamSizes, teams, "teams"),
    find, clubFind, ages: pickable(AGES, s.mage || "", "mage"), genders: pickable(GENDERS, s.mg || "", "mg"),
    divisions: pickable(DIVISIONS, s.mdiv || "", "mdiv"),
    sent: !!s.sent, notSent: !s.sent, submit,
    reset: () => setState({
      sent: false, name: "", email: "", club: "",
      fq: "", fpick: null, fman: false, fHits: null, cq: "", cpick: null, cHits: null, mage: "", mg: "", mdiv: ""
    }),
    askQs, askQ: s.askQ || "", askN: s.askN || 0,
    kits, kitCol, kitName: s.kitName || "", setKitName: (e) => setState({ kitName: e.target.value })
  };
}
