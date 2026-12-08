// The saves a team hub queues (components/Dashboard.jsx: the match format's,
// the competition squads', and the queues of lib/saveQueue.js), kept for the
// browser tab rather than for one page: a hub left and opened again in the
// same tab (a client-side Back, then "Back to the team hub") joins the saves
// still out for its team instead of sending a second one beside them, which
// the server could make in either order, undoing the coach's last choice.
//
// One set per page view (its team, hat and view-as), made by `make` the first
// time it is asked for; `joined(set)`, if given, is run when a page takes up a
// set another page made. A page that names no team (`key` empty) gets a set of
// its own, as before.
const sets = new Map();

export function tabSaves(key, make, joined) {
  if (!key) return make();
  let set = sets.get(key);
  if (!set) { set = make(); sets.set(key, set); } else joined?.(set);
  return set;
}

// Forgets every set: for tests, so one test's saves never reach the next.
export function forgetTabSaves() {
  sets.clear();
}
