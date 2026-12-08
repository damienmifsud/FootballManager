// Keeps a page that has been open a while from undoing a whole-document save
// made since it loaded.
//
// The dashboard saves the team's document whole (app/api/data), from the
// copy it loaded. lib/protect.js keeps the fields the narrow routes write
// (replies, duties, plans, ratings, squads, the league setup, the team's
// settings) from that copy. Everything else (games, training, players, the
// team's details) is taken as the page sends it, so a page opened before
// another coach (or a coach's AI assistant, lib/mcp/tools) added a game would
// save the document without it, and the game would be gone.
//
// So each whole-document save is numbered (_rev on the document) and marked
// with the page that made it (_page: a random id a page makes when it opens,
// lib/clientStorage.js). A save says which number its page loaded. One from a
// page that loaded an older number is refused (412, `stale`), unless the
// last save was that page's own: its saves one after another, the second
// sent before the first's answer came back, never refuse each other. The
// page then loads the document again and the coach makes the change again.
// The narrow routes neither number nor check: they keep what they don't
// write, so a reply or a duty never makes a coach's next save fail.
// A save that says no number (a page loaded before this) is taken as it
// always was.

export const STALE_SAVE = "Someone else changed this team since this page was opened, so your change wasn't saved. The page has been brought up to date: make the change again.";

const PAGE = /^[A-Za-z0-9_:-]{1,60}$/;
const isRecord = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const revOf = (doc) => (isRecord(doc) && Number.isInteger(doc._rev) && doc._rev >= 0 ? doc._rev : 0);

// The number and page a save says it came from, and the document without them.
export function saveMarks(body) {
  if (!isRecord(body)) return { doc: body, rev: null, page: "" };
  const { _rev, _page, ...doc } = body;
  return {
    doc,
    rev: Number.isInteger(_rev) && _rev >= 0 ? _rev : null,
    page: typeof _page === "string" && PAGE.test(_page) ? _page : ""
  };
}

// Whether a save from a page that loaded `rev` would undo a save made since.
export function isStale(stored, { rev, page }) {
  if (rev === null || !isRecord(stored)) return false;
  if (rev === revOf(stored)) return false;
  return !(page && stored._page === page);
}

// The document to store: numbered one on from the stored one, marked with the
// page. A save that says neither, to a document never numbered, is stored as
// it always was: numbering starts with the first page that sends its marks.
export function stamp(next, stored, { rev = null, page = "" } = {}) {
  if (!isRecord(next)) return next;
  if (rev === null && !page && !(isRecord(stored) && "_rev" in stored)) return next;
  const out = { ...next, _rev: revOf(stored) + 1 };
  if (page) out._page = page; else delete out._page;
  return out;
}

// The document as a reader gets it: its number, never which page saved it.
export function withoutPage(doc) {
  if (!isRecord(doc) || !("_page" in doc)) return doc;
  const { _page, ...rest } = doc;
  return rest;
}
