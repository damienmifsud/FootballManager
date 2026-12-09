"use client";
// Drop-in replacement for the artifact's `window.storage`, backed by the server.
// The login cookie is sent automatically (same-origin), so no token handling here.
// The dashboard only reads/writes one shared JSON document, so we ignore the
// key/shared arguments and round-trip the whole thing through /api/data.

import { syncDribl } from "@/lib/driblSync";
import { apiFetch, answerTeam } from "@/lib/pageView";

// 401: not signed in (or no team) -> login. 409: signed in with several
// teams and none chosen -> "/", which sends them on to My teams (/teams);
// picking one there sets the team_slug (and act_as) cookies and comes back.
function bounce(res) {
  if (res.status === 401) { window.location.href = "/login"; return true; }
  if (res.status === 409) { window.location.href = "/"; return true; }
  return false;
}

// The server's error text from a failed JSON response, or a fallback.
async function errorText(res, fallback) {
  try {
    const json = await res.json();
    if (json && typeof json.error === "string" && json.error) return json.error;
  } catch {}
  return fallback;
}

async function refresh(named) {
  try { await apiFetch("/api/sync?ifStale=1", {}, named); } catch {}
  try { await syncDribl({ named }); } catch {}
}

// Both name the team and hat the page was opened with (lib/pageView.js), so
// another tab choosing another team or hat since can't move them. `named`,
// after the artifact API's own arguments, is the headers of the page the call
// is for, given by a page that knows its own (the dashboard passes them): the
// call can go after that page has been left, a save waiting on a photo, say,
// and still names it. Without them, the page view as it is when the call goes.
async function get(_key, _shared, named) {
  const res = await apiFetch("/api/data", { cache: "no-store" }, named);
  if (bounce(res)) throw new Error(res.status === 401 ? "not signed in" : "pick a team first");
  if (!res.ok) throw Object.assign(new Error(await errorText(res, "load failed")), { status: res.status });
  const data = await res.json();
  // Keep the schedule fresh: quietly trigger a sync in the background. The
  // server pulls Squadi's draws, at most once per 15 minutes. A competition
  // whose draw is on Dribl is fetched here in the browser instead (Dribl turns
  // servers away) and posted back; only a coach's browser is given anything to
  // fetch, and no more often. One after the other, never at once: both write
  // the team's document. Nothing waits on either, and any changes will be
  // visible on the next load.
  refresh(named);
  // The team the document is for, as the server names it (app/api/data): the
  // dashboard checks it is the page's own, and keeps it, so an answer fetched
  // later for another team (another tab switched teams) is never taken for
  // this page's.
  const team = answerTeam(res);
  if (data == null) return team ? { value: null, team } : null;
  return { value: JSON.stringify(data), shared: true, ...(team ? { team } : {}) };
}

// This page, as its saves name it (lib/saveGuard.js): a save it makes after
// another page (or an AI assistant) has saved the document since it loaded is
// refused, and its own saves one after another never are.
const PAGE_ID = "p" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

// Resolves { ok, rev }: rev, the number the document was saved as. A save
// refused because the page's copy is out of date throws with `stale` set.
// A document read before it had a number was read at 0: so said, a save from
// that copy is refused once anything else has saved since (an AI assistant
// adding a game, another coach's page), as it is for a numbered one.
async function set(_key, value, _shared, named) {
  let doc = value;
  if (typeof value === "string") { try { doc = JSON.parse(value); } catch { doc = null; } }
  const body = doc && typeof doc === "object" && !Array.isArray(doc) ? JSON.stringify({ _rev: 0, ...doc, _page: PAGE_ID }) : (typeof value === "string" ? value : JSON.stringify(value));
  const res = await apiFetch("/api/data", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body
  }, named);
  if (bounce(res)) throw new Error(res.status === 401 ? "session expired" : "pick a team first");
  if (res.status === 412) throw Object.assign(new Error(await errorText(res, "This page is out of date. Reload it.")), { stale: true });
  if (!res.ok) throw new Error(await errorText(res, "save failed"));
  let rev = null;
  try { const json = await res.json(); if (Number.isInteger(json?.rev)) rev = json.rev; } catch {}
  return { ok: true, rev };
}

const storage = {
  get,
  set,
  delete: async () => ({ deleted: true }),
  list: async () => ({ keys: [] })
};

if (typeof window !== "undefined") {
  window.storage = storage;
}

export default storage;
