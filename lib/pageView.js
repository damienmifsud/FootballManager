// The team, hat and view-as a team's page was opened with, named on every
// request the page makes, so its saves go to that team in that hat whatever
// another tab does to the browser's cookies since (lib/viewer.js reads the
// headers and checks them against what the login holds).
//
// app/page.jsx works the view out from the cookies when it renders the page,
// once, and components/DashboardHost.jsx sets it here before the dashboard
// asks for anything. Requests made through apiFetch carry it. A page that
// isn't a team's page (club admin, My teams) sets none, and its requests go
// as they always have.
//
// One page per browser tab, and a module's state lasts as long as the tab's
// page: a full page load starts again with none.

let current = null;

// view: { team: slug, role?: "coach" | "parent" | "viewer", viewingAs?: true }.
// Anything without a team clears it. Only ever in the browser: on the server
// this module is shared by every request.
export function setPageView(view) {
  if (typeof window === "undefined") return;
  current = view && typeof view.team === "string" && view.team
    ? { team: view.team, ...(typeof view.role === "string" && view.role ? { role: view.role } : {}), ...(view.viewingAs ? { viewingAs: true } : {}) }
    : null;
}

// Clears the view, if it's still the one set from `view` (a page leaving,
// which mustn't clear a newer page's).
export function clearPageView(view) {
  if (current && view && current.team === view.team && current.role === (view.role || undefined)) current = null;
}

export const getPageView = () => current;

// The headers that name it, or none.
export function pageHeaders() {
  if (!current) return {};
  return {
    "X-Page-Team": encodeURIComponent(current.team),
    ...(current.role ? { "X-Page-Role": current.role } : {}),
    ...(current.viewingAs ? { "X-Page-Viewing-As": "1" } : {})
  };
}

// fetch, with the page's view named. A header the caller set itself stays.
export function apiFetch(url, init = {}) {
  const named = pageHeaders();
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
