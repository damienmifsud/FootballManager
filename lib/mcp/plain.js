// Whether the words that name an event for a change are plain. A change
// (lib/mcp/tools/family.js: a reply, a duty) is saved in one step only when
// its event was named by a ref from another answer, or by plain words: words
// that say when, or what sort of event, and nothing that has to be matched
// against a name. Anything else (a club's or a ground's name, a title, "Sun"
// as Sunday or Sun Valley, a bare number) is where the finder
// (lib/mcp/refs.js) has to guess which event is meant. Round after round of
// fixing that guessing turned up as many new cases as it fixed, so a guess
// is never written: the tool reads back what it found, with its ref, for the
// person to confirm, and the ref sent back saves exactly that event.
//
// Plain words, after filler (the, a, on, for, at, of, this, coming, 's,
// please, and the like):
//  - a day: today, tonight, tomorrow, a weekday's full name, "this", "next"
//    or "this coming" with one, a written date (13 Dec, 13/12, 2026-12-13,
//    Sat 13 Dec when that weekday is the date's), or the `date` given apart;
//  - "next" ("next game", "the next one");
//  - kind words, all of one kind: game, match, fixture / training,
//    practice, session / carnival, gala day / event;
//  - a clock time (9am, 8:30) or a part of the day (morning, afternoon,
//    arvo, evening, night);
//  - a round: "Round 9", "Rd 9", "R9".
import { findDay, findOneDay } from "@/lib/mcp/when";
import { readTimes, refIn, fold } from "@/lib/mcp/refs";

const FILLER = new Set(["the", "a", "an", "on", "for", "at", "of", "this", "coming", "upcoming", "up", "s", "please", "one", "our", "my", "is", "in", "it"]);
const KIND = {
  game: "game", games: "game", match: "game", matches: "game", fixture: "game", fixtures: "game",
  training: "training", trainings: "training", practice: "training", practices: "training", session: "training", sessions: "training",
  carnival: "carnival", carnivals: "carnival", event: "event", events: "event"
};
const PARTS = new Set(["morning", "afternoon", "arvo", "evening", "night"]);
// A day as findDay matched it, said plainly: not a weekday's short form on
// its own ("sun" may be Sun Valley's), and never "last" or "yesterday".
const PLAIN_DAY = /^(?:today|tonight|tomorrow|tmrw|tmr|this (?:morning|afternoon|evening|arvo)|(?:(?:this|next|coming|on) )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))$/;

const wordsOf = (text) => String(text || "").toLowerCase().replace(/[‘’]/g, "'").replace(/'s\b/g, " ").split(/[^a-z0-9]+/).filter(Boolean);

// The words left once every day in them is taken out, or null when a day
// there isn't said plainly. A written date always is (findDay checks its
// weekday). In the `date` given apart (`apart`) any one day is: it names
// only the day.
function withoutDays(text, todayISO, apart = false) {
  let rest = String(text || "");
  for (let d = findDay(rest, todayISO), n = 0; d && n < 6; d = findDay(rest, todayISO), n++) {
    if (d.error) return null;
    const said = d.matched.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
    if (/\b(?:last|yesterday)\b/.test(said)) return null;
    if (!apart && !/\d/.test(said) && !PLAIN_DAY.test(said)) return null;
    rest = d.rest;
  }
  return rest;
}

// Whether an event's words are plain, and what they say: { plain: true,
// ref } for a ref (a game's, or a session's with its date), { plain: true,
// dayISO, kind } for plain words, else { plain: false }. `what` is
// set_availability's kind of event, which counts as a kind word.
export function plainEvent({ event = "", date = "", what = "" } = {}, todayISO) {
  const ref = refIn(event);
  if (ref) {
    const dated = ref.kind === "game" || !!ref.occ || !!findOneDay(`${ref.rest} ${date || ""}`, todayISO)?.iso;
    return dated ? { plain: true, ref } : { plain: false };
  }
  const inEvent = withoutDays(event, todayISO);
  const inDate = withoutDays(date, todayISO, true);
  if (inEvent == null || inDate == null) return { plain: false };
  // The day as the finder reads it: every day said must be the same one,
  // and a weekday word that disagrees with a date may be a name's.
  const day = findOneDay([event, date].filter(Boolean).join(" "), todayISO);
  if (day?.error || day?.retry) return { plain: false };
  const rest = readTimes(`${inEvent} ${inDate}`).rest.toLowerCase().replace(/\bgala days?\b/g, " carnival ").replace(/\b(?:round|rd|r)\s*\d{1,2}\b/g, " ");
  const kinds = new Set(KIND[what] ? [KIND[what]] : []);
  for (const w of wordsOf(rest)) {
    if (KIND[w]) kinds.add(KIND[w]);
    else if (!FILLER.has(w) && !PARTS.has(w) && w !== "next") return { plain: false };
  }
  if (kinds.size > 1) return { plain: false };
  return { plain: true, dayISO: day?.iso || null, kind: [...kinds][0] || null };
}

// Whether the event found is what plain words said: on the day said, of
// the kind said (a game may be a carnival's). The finder may read a weekday
// as a word of a name too ("Saturday" of "Saturday Social"); what it found
// that way is read back, never saved.
const kindOf = (g) => (g.kind === "game" ? "game" : g.what === "carnival" ? "carnival" : g.what === "event" ? "event" : "training");
export function plainFits(read, g) {
  if (!read?.plain || !g) return false;
  if (read.ref) return true;
  if (read.dayISO && g.dateISO !== read.dayISO) return false;
  return !read.kind || read.kind === kindOf(g) || (read.kind === "game" && kindOf(g) === "carnival" && g.games?.length > 0);
}

// Whether a duty's side is plain: a clock time ("9:30", "at 8:30am"), or
// exactly one of the round's side labels ("McKay", "the McKay side",
// "McKay's"). Anything else (an opponent, a field) is matched as a name.
export function plainSide(side, labels = []) {
  const s = String(side || "").trim();
  if (!s) return true;
  const clock = readTimes(s);
  if (clock.times.length && wordsOf(clock.rest).every((w) => w === "at" || w === "the")) return true;
  const said = fold(s).replace(/^the /, "").replace(/ side$/, "");
  return [...new Set(labels.filter(Boolean).map(fold))].filter((l) => said === l || said === `${l}s`).length === 1;
}
