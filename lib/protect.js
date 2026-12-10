// Protects the fields owned by the narrow routes from the whole-document save.
//
// Why: the dashboard posts its ENTIRE in-memory copy to /api/data whenever the
// coach changes anything (a score, a fixture, a player's number). Meanwhile
// parents' RSVPs are written through /api/rsvp, game plans through /api/plan,
// duty claims through /api/duty and coach ratings through /api/player-coach —
// and none of those writes ever flow back into the coach's open tab. So a
// coach recording a score used to post a copy that was stale for those fields
// and wipe every reply that had landed since their page loaded. The fix: the whole-doc save is never the
// source of truth for those fields. For every record that exists on both
// sides (matched by id) the stored value wins:
//   fixtures: availability, plan, record, fruit, gk (and gk2-gk4), jersey, dutyMoved,
//             sidePlayers, sidePublished (a paired round's teams, /api/side-team)
//   sessions: availability
//   players:  coach
// Records only in the incoming document (something the coach just created) are
// kept exactly as sent; records only in the stored document (something the
// coach just deleted) stay deleted. Inputs are never mutated and no key the
// stored record lacks is ever invented — if stored has no plan, the result has
// no plan either, even if the stale copy carried one.
//
// Three whole keys are owned by narrow routes too, and the whole-document save
// never writes any of them: the stored value wins, and a document that has none
// stays without one, whatever is sent (the first save of a new document
// included).
//   squadi: the league page's setup. /api/league is its only writer, and the
//     only place a pasted link is checked. Two stale copies are in mind: a
//     dashboard tab opened before a coach saved the setup, which would post
//     the old one (or none) back with its next save, and a league tab left
//     open from before /api/league existed, whose whole-document save carries
//     a setup that route never saw.
//   competitionSquads: who is in each competition's squad, written through
//     /api/competition-squad. A dashboard tab opened before the coach picked a
//     squad would otherwise put everyone back in it with its next save.
//   unity: the Unity Cup's games and results (lib/unity.js), written
//     through /api/unity. A tab opened before a result went in would
//     otherwise take it out again with its next save.
//
// The team's own settings (data.team) are kept from the stored document too,
// in two ways:
//   Settings with writers of their own, which the whole-document save never
//     writes: what parents see, the match format, the lineup rules, the
//     season, the kit and the logo (Team settings' cards, through
//     /api/team-settings, and Club admin's team form, through /api/teams),
//     and the features, who may use Suggest and the labels of a two-team
//     squad's sides (Club admin's team form only). The stored value wins, and
//     a team that has none stays without one, as with squadi.
//   The team's details: its name, age group, division, WhatsApp link, coach
//     PIN and staff, and anything else on data.team. The whole-document save
//     does write these (Save team details, a player import bringing staff,
//     Clear everything), but a page holds them as they were when it loaded,
//     so its save would put back whatever another coach or Club admin has
//     changed since. A page says which of them its save changes
//     (`teamChanged`, a list of keys: changedKeys below), and only those
//     are taken from it; the rest stay as stored. If two people change the
//     same detail, the later save wins. A page loaded before pages said so
//     sends no list, and its details are taken as sent, as they always were.
//     The list itself is never stored.
//   The features, who may use Suggest and the labels of a two-team squad's
//   sides are written only by the team setup (/api/teams), so a save that
//   brings any of them is never their source, even when nothing of the team is
//   stored yet. Whether Suggest is on (features.suggest) and who may use it
//   (suggestCoaches) are the super admin's there: Suggest calls the model the
//   site's owner pays for, so a coach's whole-document save can neither switch
//   it on nor, from a tab opened before the super admin did, off again.
//
// The team's knowledge (the documents Ask reads, Team settings' Team
// knowledge card) is whole-document like the team's details, and kept from the
// stored document the same way: a page says which of the document's keys its
// save changes (`docChanged`, the same kind of list), and a save that doesn't
// list it leaves the knowledge as stored, so a page opened earlier saving a
// score doesn't take away a document another coach has added since, or bring
// back one they removed. A page that sends no list is taken as sent. That
// list is never stored either.

const PROTECTED = {
  fixtures: ["availability", "plan", "record", "fruit", "gk", "gk2", "gk3", "gk4", "jersey", "dutyMoved", "sidePlayers", "sidePublished"],
  sessions: ["availability"],
  players: ["coach"]
};
const PROTECTED_KEYS = ["squadi", "competitionSquads", "unity"];
const TEAM_PROTECTED = ["parentsSee", "matchFormat", "rules", "season", "strip", "kit", "logo", "logoFill", "logoSite", "features", "suggestCoaches", "sides"];
// Of those, the ones only Club admin's team form writes.
const TEAM_ADMIN_ONLY = ["features", "suggestCoaches", "sides"];
// The document's keys kept as stored unless a save lists them (docChanged).
const DOC_LISTED = ["knowledge"];
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isRecord = (value) => value != null && typeof value === "object" && !Array.isArray(value);
const sameValue = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

// The keys that differ between `before` (the page's document, or its team, as
// it was) and `after` (what its save sends), as JSON sees them: a key that is
// there in one and not the other counts. Sent with the save as docChanged
// (the document's) and teamChanged (the team's).
export function changedKeys(before, after) {
  const was = isRecord(before) ? before : {};
  const now = isRecord(after) ? after : {};
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => !sameValue(was[key], now[key]));
}

// A failed save undone on the page as it is now (`now`): each key it changed
// (docChanged, and teamChanged within the team) goes back to what it was
// before (`before`), unless something has changed it again since it was sent
// (`sent`), which is left. So a settings card or another save that went
// through while this one was out isn't undone with it, and the page shows
// what is stored: a key put back by a later save's undo would otherwise be
// shown but never sent again.
export function undoChanges(now, before, sent, docChanged, teamChanged) {
  if (!isRecord(now)) return before;
  // Each of `keys` back to `was`'s, where `into` still has what was sent of it.
  const putBack = (into, was, sentRec, keys) => {
    for (const key of keys) if (sameValue(into[key], sentRec?.[key])) keepFrom(into, isRecord(was) ? was : {}, key);
  };
  const out = { ...now };
  // The team key by key, as it was sent (teamChanged); anything else whole.
  const byKey = isRecord(now.team) && isRecord(before?.team) && isRecord(sent?.team);
  putBack(out, before, sent, byKey ? docChanged.filter((key) => key !== "team") : docChanged);
  if (byKey && docChanged.includes("team")) {
    out.team = { ...now.team };
    putBack(out.team, before.team, sent.team, teamChanged);
  }
  return out;
}

// A list a save sends (teamChanged, docChanged), or null when it sends none (a
// page loaded before pages sent one).
function listOf(value) {
  if (!Array.isArray(value)) return null;
  return value.filter((key) => typeof key === "string" && key !== "__proto__");
}

// `out[key]` as `from` has it: removed when `from` has none.
function keepFrom(out, from, key) {
  if (hasOwn(from, key)) out[key] = from[key];
  else delete out[key];
}

// The team a whole-document save leaves (see above). With a list, the stored
// team with the listed keys as the page sent them (removed, when its team no
// longer has one); without, the team as sent. Either way, the settings with
// writers of their own as stored.
function protectTeam(storedTeam, incomingTeam, changed) {
  let team;
  if (changed) {
    team = { ...storedTeam };
    if (isRecord(incomingTeam)) {
      for (const key of changed) {
        if (hasOwn(incomingTeam, key)) team[key] = incomingTeam[key];
        else delete team[key];
      }
    }
  } else {
    team = { ...incomingTeam };
  }
  for (const key of TEAM_PROTECTED) keepFrom(team, storedTeam, key);
  return team;
}

function protectList(storedList, incomingList, keys) {
  if (!Array.isArray(incomingList)) return incomingList;
  const byId = new Map();
  for (const rec of Array.isArray(storedList) ? storedList : []) {
    if (rec && rec.id != null) byId.set(rec.id, rec);
  }
  return incomingList.map((rec) => {
    if (!rec || rec.id == null || !byId.has(rec.id)) return rec;
    const stored = byId.get(rec.id);
    const out = { ...rec };
    for (const key of keys) {
      if (hasOwn(stored, key)) out[key] = stored[key];
      else delete out[key];
    }
    return out;
  });
}

// A team sent with no stored team to keep from: as sent, without what only
// Club admin's form sets. The same object comes back when there is nothing to
// drop.
function withoutAdminOnly(team) {
  if (!isRecord(team) || !TEAM_ADMIN_ONLY.some((key) => hasOwn(team, key))) return team;
  const out = { ...team };
  for (const key of TEAM_ADMIN_ONLY) delete out[key];
  return out;
}

// Nothing is stored yet: the document is kept as sent, minus any whole key a
// narrow route owns and what of the team only Club admin sets. The same
// object comes back when there is nothing to drop.
function withoutProtectedKeys(incoming) {
  const team = withoutAdminOnly(incoming.team);
  if (team === incoming.team && !PROTECTED_KEYS.some((key) => hasOwn(incoming, key))) return incoming;
  const out = { ...incoming };
  for (const key of PROTECTED_KEYS) delete out[key];
  if (hasOwn(incoming, "team")) out.team = team;
  return out;
}

// A new document equal to `incoming`, except that the protected fields on any
// record that also exists in `stored` come from `stored`, a protected whole
// key is whatever `stored` has (absent when `stored` has none), the knowledge
// is stored's too unless the save lists it, and the team is as protectTeam
// leaves it. The teamChanged and docChanged lists are never kept.
export function preserveNarrowFields(stored, incoming) {
  if (!isRecord(incoming)) return incoming;
  const teamChanged = listOf(incoming.teamChanged);
  const docChanged = listOf(incoming.docChanged);
  let sent = incoming;
  if (hasOwn(incoming, "teamChanged") || hasOwn(incoming, "docChanged")) {
    sent = { ...incoming };
    delete sent.teamChanged;
    delete sent.docChanged;
  }
  if (!isRecord(stored)) return withoutProtectedKeys(sent);
  const out = { ...sent };
  for (const [list, keys] of Object.entries(PROTECTED)) {
    if (list in sent) out[list] = protectList(stored[list], sent[list], keys);
  }
  for (const key of PROTECTED_KEYS) keepFrom(out, stored, key);
  if (docChanged) {
    for (const key of DOC_LISTED) if (!docChanged.includes(key)) keepFrom(out, stored, key);
  }
  // The stored team is always kept from: a save with no list whose team isn't
  // a record (or that has none) changes none of it. With no stored team to
  // keep from, the team as sent, less what only Club admin sets.
  if (isRecord(stored.team)) out.team = protectTeam(stored.team, sent.team, teamChanged ?? (isRecord(sent.team) ? null : []));
  else if (hasOwn(sent, "team")) out.team = withoutAdminOnly(sent.team);
  return out;
}
