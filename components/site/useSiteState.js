"use client";
import { createContext, createElement, useContext, useRef, useState } from "react";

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

const KITS = [["#C8102E", "Red"], ["#1F4FD1", "Royal blue"], ["#17703D", "Green"], ["#111418", "Black"], ["#6B3FB8", "Purple"], ["#C2570C", "Orange"]];

const Context = createContext(null);

// `page` is the page's key (components/site/content.js), sent with an entry.
export function SiteState({ form, page = "", children }) {
  const [s, setS] = useState({});
  const sending = useRef(false);
  return createElement(Context.Provider, { value: pageValues(form || {}, s, (patch) => setS((prev) => ({ ...prev, ...patch })), { page, sending }) }, children);
}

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
        body: JSON.stringify({ name: String(s.name || "").trim(), email, club: String(s.club || "").trim(), role, teams, page })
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
    sent: !!s.sent, notSent: !s.sent, submit,
    reset: () => setState({ sent: false, name: "", email: "", club: "" }),
    askQs, askQ: s.askQ || "", askN: s.askN || 0,
    kits, kitCol, kitName: s.kitName || "", setKitName: (e) => setState({ kitName: e.target.value })
  };
}
