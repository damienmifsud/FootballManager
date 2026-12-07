// The team, hat and view-as a team's page was opened with, named on every
// request the page makes, so its saves go to that team in that hat whatever
// another tab does to the browser's cookies since (lib/viewer.js reads the
// headers and checks them against what the login holds).
//
// app/page.jsx and app/league/page.jsx work the view out from the cookies as
// the page renders, once (lib/openedView.js). The page's host component sets
// it here as it commits, in a layout effect, so before any of the page's own
// effects ask for anything, and only from a render that commits. Requests
// made through apiFetch carry it. A page that isn't a team's page (club
// admin, My teams) sets none, and its requests go as they always have.
//
// One page per browser tab, and a module's state lasts as long as the tab's
// page: a full page load starts again with none.

let current = null; // { view, token }

// view: { team: slug, role?: "coach" | "parent" | "viewer", viewingAs?: true }.
// Anything without a team clears it. Only ever in the browser: on the server
// this module is shared by every request. Returns a token that clears this
// setting, and only this one (clearPageView).
export function setPageView(view) {
  if (typeof window === "undefined") return null;
  const token = {};
  current = view && typeof view.team === "string" && view.team
    ? { token, view: { team: view.team, ...(typeof view.role === "string" && view.role ? { role: view.role } : {}), ...(view.viewingAs ? { viewingAs: true } : {}) } }
    : null;
  return token;
}

// Clears the view, if it is still the one that setPageView call set. A page
// leaving never clears the view of the page that replaces it, even when the
// two are opened for the same team in the same hat.
export function clearPageView(token) {
  if (current && token && current.token === token) current = null;
}

export const getPageView = () => current?.view || null;

// The headers that name a view, or none.
export function headersFor(view) {
  if (!view || typeof view.team !== "string" || !view.team) return {};
  return {
    "X-Page-Team": encodeURIComponent(view.team),
    ...(typeof view.role === "string" && view.role ? { "X-Page-Role": view.role } : {}),
    ...(view.viewingAs ? { "X-Page-Viewing-As": "1" } : {})
  };
}

// The headers that name the page's view, or none.
export const pageHeaders = () => headersFor(getPageView());

// fetch, with the page's view named. A header the caller set itself stays.
// `named`, when given, is used instead of the page's view as it is now: the
// headers of the page a save was made on, for one that may be sent after that
// page has gone (a save waiting its turn). Given as {}, nothing is named.
export function apiFetch(url, init = {}, named = pageHeaders()) {
  if (!Object.keys(named).length) return fetch(url, init);
  const own = init.headers;
  let headers;
  if (typeof Headers !== "undefined" && own instanceof Headers) {
    headers = new Headers(own);
    for (const [k, v] of Object.entries(named)) if (!headers.has(k)) headers.set(k, v);
  } else {
    headers = { ...named, ...(own || {}) };
  }
  return fetch(url, { ...init, headers });
}

// The team an answer from /api/data is for (its X-Team-Slug header,
// URI-encoded by the server), or null when it doesn't say.
export function answerTeam(res) {
  const raw = res?.headers?.get?.("X-Team-Slug");
  if (!raw) return null;
  try { return decodeURIComponent(raw); } catch { return null; }
}
