// Session plans on a training: the club's weekly plan (the Technical
// Director's PDF, kept as data in the format below) attached to a training
// and cut down to what a coach uses at each moment. Pure helpers, shared by
// the routes (app/api/session-plan) and the screens (components/SessionPlan.jsx).
//
// One plan is one PDF: a week of sessions (footballmgr-session-plan v1).
//   { format, version, title, cycle?, week?, weekOf?: "yyyy-mm-dd", ages,
//     writtenFor, kit: [..], source: { file, pages, from? },
//     focus: { moment, momentLine, skill, secondary, principle, principleLine,
//              points: [{ word, title, line }] },
//     sessions: [{ n, kind, title, mins,
//       blocks: [{ n, tag, name, mins, page, box: [x, y, w, h] | null, caption?,
//                  setup?: [{ k, v: string | { "<age band>" | "default": string } }],
//                  rules: [..], stages?: [{ name, mins }], points?: [{ word, line }],
//                  link?, ask?, easier?, harder?, more? }],
//       lookFor?: [..], conditions?: [..], style?: [..], note? }] }
// weekOf is the Monday the plan prints as "w/b"; the plan covers that Monday
// to the Sunday after. box is the diagram's place on its page, as fractions
// of the page. The words are the plan's own: nothing here rewrites a line.
//
// Besides the club's plans the library holds coaches' own (lib/sessionPlan.js
// keeps the plan; the library's row says whose it is: owner "club" | "coach"):
//   - a session drafted from a coach's answers (planFromDraft): the same
//     format with no pages, so no diagrams; `made: "ai"` on its row
//   - a PDF kept for reference: `reference: true`, its pages and one session
//     with no blocks, shown as the pages themselves
//
// The focus of a plan is its focus.skill (else its principle). A coach picks
// the focus for a week from the club's (focusList), kept on the team's
// document as planFocus[mondayISO].
//
// A plan on a training is `session.plans[occISO] = { plan, session }` on the
// training's entry in data.sessions[]: the plan's id in the site's library
// and the number of the session used. A one-off training's occISO is its date.
import { occurrences } from "@/lib/dashboardData";
import { teamSeason } from "@/lib/teamSetup";

export const PLAN_FORMAT = "footballmgr-session-plan";
export const PLAN_MAX = { text: 600, sessions: 8, blocks: 10, rules: 12, list: 12, kit: 20, pages: 20 };
const SETUP_KEYS = ["Area", "Players", "Mark out"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v.trim().slice(0, PLAN_MAX.text) : "");
const whole = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
// A list of the plan's lines: strings only, empty ones dropped.
const lines = (v, max = PLAN_MAX.list) => (Array.isArray(v) ? v.map(text).filter(Boolean).slice(0, max) : []);
// { key: "words" } for each named key that holds words.
const texts = (src, keys) => Object.fromEntries(keys.map((k) => [k, text(src?.[k])]).filter(([, v]) => v));

export const isISODate = (v) => {
  if (typeof v !== "string" || !ISO.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

// "2027-01-11" + 6 -> "2027-01-17", with no time zone in it.
export function addDaysISO(iso, n) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// A box that lies inside the page, else null.
function cleanBox(b) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const [x, y, w, h] = b;
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) return null;
  return [x, y, w, h];
}

function cleanSetup(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 6).map((row) => {
    if (!isObj(row) || !SETUP_KEYS.includes(row.k)) return null;
    if (isObj(row.v)) {
      const bands = Object.fromEntries(Object.entries(row.v).slice(0, 6).map(([band, t]) => [text(band).slice(0, 24), text(t)]).filter(([band, t]) => band && t));
      return Object.keys(bands).length ? { k: row.k, v: bands } : null;
    }
    const t = text(row.v);
    return t ? { k: row.k, v: t } : null;
  }).filter(Boolean);
}

function cleanBlock(b, i, pages) {
  if (!isObj(b)) return null;
  const name = text(b.name);
  const mins = whole(b.mins, 1, 300);
  if (!name || mins == null) return null;
  const out = { n: whole(b.n, 1, 99) ?? i + 1, tag: text(b.tag), name, mins };
  const page = whole(b.page, 1, pages);
  if (page != null) { out.page = page; out.box = cleanBox(b.box); }
  if (text(b.caption)) out.caption = text(b.caption);
  const setup = cleanSetup(b.setup);
  if (setup.length) out.setup = setup;
  out.rules = lines(b.rules, PLAN_MAX.rules);
  if (Array.isArray(b.stages)) {
    const stages = b.stages.slice(0, 8).map((s) => (isObj(s) && text(s.name) && whole(s.mins, 1, 300) != null ? { name: text(s.name), mins: s.mins } : null)).filter(Boolean);
    if (stages.length) out.stages = stages;
  }
  if (Array.isArray(b.points)) {
    const points = b.points.slice(0, PLAN_MAX.list).map((p) => (isObj(p) && text(p.word) && text(p.line) ? { word: text(p.word), line: text(p.line) } : null)).filter(Boolean);
    if (points.length) out.points = points;
  }
  return { ...out, ...texts(b, ["link", "ask", "easier", "harder", "more"]) };
}

function cleanSession(s, i, pages) {
  if (!isObj(s)) return null;
  const title = text(s.title);
  const mins = whole(s.mins, 1, 600);
  const blocks = (Array.isArray(s.blocks) ? s.blocks : []).slice(0, PLAN_MAX.blocks).map((b, j) => cleanBlock(b, j, pages)).filter(Boolean);
  if (!title || mins == null || !blocks.length) return null;
  const out = { n: whole(s.n, 1, 99) ?? i + 1, kind: text(s.kind), title, mins, blocks };
  for (const k of ["lookFor", "conditions", "style"]) { const l = lines(s[k]); if (l.length) out[k] = l; }
  if (text(s.note)) out.note = text(s.note);
  return out;
}

// A plan as it may be kept: known keys only, strings trimmed and capped, at
// most 8 sessions of 10 blocks of 12 rules, a box kept only when it lies
// inside the page. Null for anything that isn't a plan (the wrong format, no
// title, no session with a block). Session numbers are unique.
export function sanitizePlan(input) {
  if (!isObj(input) || input.format !== PLAN_FORMAT || input.version !== 1) return null;
  const title = text(input.title);
  if (!title) return null;
  const reference = input.reference === true;
  const pages = whole(input.source?.pages, reference ? 1 : 0, PLAN_MAX.pages) ?? (reference ? 1 : 0);
  const seen = new Set();
  const sessions = reference ? [{ n: 1, kind: "Reference", title, mins: 0, blocks: [] }]
    : (Array.isArray(input.sessions) ? input.sessions : []).slice(0, PLAN_MAX.sessions)
      .map((s, i) => cleanSession(s, i, pages)).filter((s) => s && !seen.has(s.n) && seen.add(s.n));
  if (!sessions.length) return null;

  const out = { format: PLAN_FORMAT, version: 1, title, ...(reference ? { reference: true } : {}) };
  for (const k of ["cycle", "week"]) if (whole(input[k], 1, 999) != null) out[k] = input[k];
  if (isISODate(input.weekOf)) out.weekOf = input.weekOf;
  out.ages = text(input.ages);
  if (whole(input.writtenFor, 1, 99) != null) out.writtenFor = input.writtenFor;
  out.kit = lines(input.kit, PLAN_MAX.kit);
  out.source = { file: text(input.source?.file).slice(0, 200), pages, ...texts(input.source, ["from"]) };
  const f = isObj(input.focus) ? input.focus : {};
  out.focus = {
    ...texts(f, ["moment", "momentLine", "skill", "secondary", "principle", "principleLine"]),
    points: (Array.isArray(f.points) ? f.points : []).slice(0, PLAN_MAX.list)
      .map((p) => (isObj(p) && text(p.word) ? { word: text(p.word), ...texts(p, ["title", "line"]) } : null)).filter(Boolean)
  };
  out.sessions = sessions;
  return out;
}

// What the library's list keeps of a plan: enough for a row in the chooser,
// the card on a training and the plan opened in the sheet.
export function indexEntryOf(id, plan, { addedBy = "", addedAt = "", owner = "club", made = "" } = {}) {
  return {
    id, title: plan.title, owner: owner === "coach" ? "coach" : "club",
    ...(plan.reference ? { reference: true } : {}), ...(made ? { made } : {}),
    ...(plan.weekOf ? { weekOf: plan.weekOf } : {}),
    ages: plan.ages || "", writtenFor: plan.writtenFor ?? null, pages: plan.source.pages,
    skill: plan.focus?.skill || "", secondary: plan.focus?.secondary || "", principle: plan.focus?.principle || "", moment: plan.focus?.moment || "",
    kit: plan.kit || [],
    sessions: plan.sessions.map((s) => ({ n: s.n, title: s.title, kind: s.kind, mins: s.mins, blocks: s.blocks.map((b) => ({ n: b.n, name: b.name, tag: b.tag, mins: b.mins })) })),
    addedBy, addedAt
  };
}

// The first number in an age group: "U9" -> 9, "Under 11s" -> 11.
const ageOf = (ageGroup) => { const m = /(\d{1,2})/.exec(String(ageGroup || "")); return m ? Number(m[1]) : null; };
// Whether a band as a plan writes it ("U9–U10", "U11-U12", "U9") holds an age.
function bandHolds(band, age) {
  const nums = (String(band).match(/\d{1,2}/g) || []).map(Number);
  if (!nums.length) return false;
  return age >= Math.min(...nums) && age <= Math.max(...nums);
}

// A set-up value for a team: a line as it is; for a size given by age band,
// the band the team's age group is in, else `default`, else every band.
export function valueForAge(v, ageGroup) {
  if (!isObj(v)) return typeof v === "string" ? v : "";
  const age = ageOf(ageGroup);
  if (age != null) {
    const hit = Object.keys(v).find((band) => band !== "default" && bandHolds(band, age));
    if (hit) return v[hit];
    if (typeof v.default === "string") return v.default;
  }
  return Object.entries(v).map(([band, t]) => (band === "default" ? t : `${band} ${t}`)).join(" · ");
}

// The plan attached to a training: { plan, session, entry, of } where entry is
// the library's row for the plan and `of` its session, or null (nothing
// attached, or a plan that has since been deleted).
export function planFor(data, session, occISO, plans) {
  const at = session?.plans?.[occISO];
  if (!at || typeof at.plan !== "string") return null;
  const entry = (plans || []).find((p) => p.id === at.plan);
  const of = entry?.sessions.find((s) => s.n === at.session);
  return entry && of ? { plan: at.plan, session: at.session, entry, of } : null;
}

// ---- focus ------------------------------------------------------------------
export const isClubPlan = (p) => p?.owner !== "coach";
// What a plan works on, in the plan's own words.
export const focusOf = (p) => p?.skill || p?.principle || "";
// The Monday of the week a date is in.
export function weekStartISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return addDaysISO(iso, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
}
// The focuses a coach may pick from: those of the club's plans, in the order
// the club comes to them (by week, undated last), each once.
export function focusList(index) {
  const club = (index || []).filter((p) => isClubPlan(p) && focusOf(p));
  club.sort((a, b) => (a.weekOf || "9999").localeCompare(b.weekOf || "9999"));
  return [...new Set(club.map(focusOf))];
}
// The focus chosen for the week a training is in, else that of the club's
// plan for the week, else "".
export function focusFor(data, occISO, index) {
  const chosen = isISODate(occISO) ? data?.planFocus?.[weekStartISO(occISO)] : "";
  if (typeof chosen === "string" && chosen) return chosen;
  return focusOf((index || []).find((p) => isClubPlan(p) && weekHolds(p, occISO)));
}
// The plans for a focus, for the chooser: the club's (the one for this week
// first, then by week) and the coaches' own (newest first).
export function plansForFocus(index, focus, occISO) {
  const hit = (index || []).filter((p) => !focus || focusOf(p) === focus);
  const club = hit.filter(isClubPlan).sort((a, b) =>
    (weekHolds(b, occISO) - weekHolds(a, occISO)) || (a.weekOf || "9999").localeCompare(b.weekOf || "9999") || a.title.localeCompare(b.title));
  const own = hit.filter((p) => !isClubPlan(p)).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
  return { club, own };
}
export const planHoldsWeek = (p, iso) => weekHolds(p, iso);

// Monday to Sunday for a plan that states its week.
const weekHolds = (p, iso) => !!p.weekOf && p.weekOf <= iso && iso <= addDaysISO(p.weekOf, 6);

// The trainings (not activities or carnivals) with a date from one day to
// another, in date and time order: [{ id, occ, time }].
export function trainingsBetween(data, fromISO, toISO) {
  const season = teamSeason(data?.team);
  const years = new Set([Number(fromISO.slice(0, 4)), Number(toISO.slice(0, 4))]);
  const out = [];
  for (const s of data?.sessions || []) {
    if (!s || (s.kind || "training") !== "training") continue;
    const seen = new Set();
    for (const y of years) {
      for (const occ of occurrences(s, y, season)) {
        if (occ >= fromISO && occ <= toISO && !seen.has(occ)) { seen.add(occ); out.push({ id: s.id, occ, time: s.time || "" }); }
      }
    }
  }
  return out.sort((a, b) => (a.occ + a.time).localeCompare(b.occ + b.time) || String(a.id).localeCompare(String(b.id)));
}

// For a training with nothing attached: the plan whose week holds it, and
// which of its sessions falls to this training when that week's trainings are
// put in date and time order: { plan, session, entry, of }. Null when no plan
// states that week, or the week has more trainings than the plan has sessions.
// Nothing is attached by this: it is what one tap would attach.
export function offerFor(data, session, occISO, index) {
  if (!session || !isISODate(occISO)) return null;
  const entry = (index || []).find((p) => isClubPlan(p) && weekHolds(p, occISO));
  if (!entry) return null;
  // A coach who chose another focus for the week is not offered this plan.
  const chosen = data?.planFocus?.[weekStartISO(occISO)];
  if (chosen && chosen !== focusOf(entry)) return null;
  const week = trainingsBetween(data, entry.weekOf, addDaysISO(entry.weekOf, 6));
  if (week.length > entry.sessions.length) return null;
  const i = week.findIndex((t) => t.id === session.id && t.occ === occISO);
  if (i < 0) return null;
  const of = entry.sessions[i];
  return { plan: entry.id, session: of.n, entry, of, nth: i + 1 };
}

// The chooser's lists for a training: `now` (the plan whose week holds it, or
// null), `next` (later weeks, soonest first), `earlier` (weeks that ended
// before it, latest first) and `undated` (no week stated).
export function libraryFor(index, occISO) {
  const list = index || [];
  const dated = list.filter((p) => p.weekOf);
  return {
    now: dated.find((p) => weekHolds(p, occISO)) || null,
    next: dated.filter((p) => p.weekOf > occISO).sort((a, b) => a.weekOf.localeCompare(b.weekOf)),
    earlier: dated.filter((p) => addDaysISO(p.weekOf, 6) < occISO).sort((a, b) => b.weekOf.localeCompare(a.weekOf)),
    undated: list.filter((p) => !p.weekOf)
  };
}

// The CSS that shows a box of a page image: a container the shape of the box
// that hides what falls outside it, and the image scaled and moved so the box
// fills it. pageW and pageH are the page image's size in pixels.
export function cropStyle(box, pageW, pageH) {
  const [x, y, w, h] = box;
  return {
    frame: { aspectRatio: `${Math.round(w * pageW)} / ${Math.round(h * pageH)}`, overflow: "hidden" },
    image: { display: "block", width: `calc(100% / ${w})`, maxWidth: "none", transform: `translate(calc(-100% * ${x}), calc(-100% * ${y}))` }
  };
}

// "Session 1 of 3 · 75 min · 3 blocks".
export function sessionMeta(entry, of) {
  if (entry.reference) return `PDF for reference · ${entry.pages} ${entry.pages === 1 ? "page" : "pages"}`;
  const n = of.blocks.length;
  if (!isClubPlan(entry) && entry.sessions.length === 1) return `Coach's own · ${of.mins} min · ${n} ${n === 1 ? "block" : "blocks"}`;
  return `Session ${entry.sessions.indexOf(of) + 1} of ${entry.sessions.length} · ${of.mins} min · ${n} ${n === 1 ? "block" : "blocks"}`;
}

// "1st training that week", for the sessions of a plan opened in the chooser.
export const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;

// ---- a coach's own session, drafted from their answers ----------------------
// What the coach is asked. Nothing here names a child: numbers, not names.
export const DRAFT_MAX = { notes: 400, kit: 12 };
export function sanitizeAnswers(a, { ageGroup = "" } = {}) {
  if (!isObj(a)) return null;
  const focus = text(a.focus).slice(0, 80);
  const players = whole(a.players, 2, 40);
  const mins = whole(a.mins, 20, 120);
  if (!focus || players == null || mins == null) return null;
  return {
    focus, players, mins, ageGroup: text(ageGroup).slice(0, 20),
    space: text(a.space).slice(0, 80),
    kit: lines(a.kit, DRAFT_MAX.kit).map((k) => k.slice(0, 40)),
    level: ["mixed", "new", "experienced"].includes(a.level) ? a.level : "mixed",
    notes: text(a.notes).slice(0, DRAFT_MAX.notes)
  };
}

const str = { type: "string" };
export const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    title: str,
    blocks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tag: str, name: str, mins: { type: "integer" }, area: str, players: str, markOut: str,
          rules: { type: "array", items: str },
          points: { type: "array", items: { type: "object", properties: { word: str, line: str }, required: ["word", "line"], additionalProperties: false } },
          ask: str, easier: str, harder: str
        },
        required: ["tag", "name", "mins", "area", "players", "markOut", "rules", "points", "ask", "easier", "harder"],
        additionalProperties: false
      }
    }
  },
  required: ["title", "blocks"],
  additionalProperties: false
};

export function buildDraftPrompt(a) {
  const level = { mixed: "a mix of abilities", new: "mostly new to football", experienced: "mostly experienced players" }[a.level];
  return [
    "You are helping a volunteer junior football (soccer) coach in Australia plan one training session.",
    "Write a session the coach can run from a phone at the side of the pitch.",
    "",
    `Focus for the week: ${a.focus}`,
    `Age group: ${a.ageGroup || "juniors"}`,
    `Players expected: ${a.players} (${level})`,
    `Time: ${a.mins} minutes in total`,
    `Space: ${a.space || "not stated; assume a quarter of a full pitch"}`,
    `Kit: ${a.kit.length ? a.kit.join(", ") : "balls, bibs and cones"}`,
    a.notes ? `The coach adds: ${a.notes}` : "",
    "",
    "Rules for the session:",
    "- 3 or 4 blocks whose minutes add up to exactly the total time. Follow play, practice, play: a small-sided game on arrival, one or two practices on the focus, and a game to finish.",
    "- Every block works on the focus. Every player has a ball or is in the game: no laps, no lines, no long talks.",
    "- Areas and numbers must suit the age group and the number of players expected, and use only the kit listed.",
    "- tag: one or two words (Play, Practice, Game). name: a short name for the block.",
    "- area: the size in metres. players: how they are organised (for example \"2 pitches of 3v3\"). markOut: what to put down, or an empty string.",
    "- rules: 2 to 4 short sentences on how it works. points: 2 or 3 coaching points, each a cue word of one to three words and one sentence the coach can say.",
    "- ask: one question to ask the players. easier and harder: one short change each.",
    "- title: a short title for the session, under 50 characters.",
    "- Plain words a parent-coach understands. Metric units. Do not name any player."
  ].filter((l) => l !== "").join("\n");
}

// The model's draft as a plan in the library's format: one session, no pages.
// Minutes are made to add up to the time asked for by the last block.
export function planFromDraft(draft, a) {
  if (!isObj(draft) || !Array.isArray(draft.blocks)) return null;
  const blocks = draft.blocks.slice(0, 6).map((b, i) => {
    if (!isObj(b)) return null;
    const setup = [["Area", b.area], ["Players", b.players], ["Mark out", b.markOut]].map(([k, v]) => ({ k, v: text(v) })).filter((r) => r.v);
    return { n: i + 1, tag: text(b.tag).slice(0, 24), name: text(b.name).slice(0, 80), mins: whole(b.mins, 1, 120) ?? 10, setup,
      rules: lines(b.rules, 6), points: Array.isArray(b.points) ? b.points : [], ask: text(b.ask), easier: text(b.easier), harder: text(b.harder) };
  }).filter((b) => b && b.name);
  if (!blocks.length) return null;
  const others = blocks.slice(0, -1).reduce((n, b) => n + b.mins, 0);
  if (a.mins - others >= 5) blocks[blocks.length - 1].mins = a.mins - others;
  const total = blocks.reduce((n, b) => n + b.mins, 0);
  return sanitizePlan({
    format: PLAN_FORMAT, version: 1, title: text(draft.title).slice(0, 80) || a.focus,
    ages: a.ageGroup, writtenFor: a.players, kit: a.kit, source: { file: "", pages: 0, from: "Drafted from the coach's answers" },
    focus: { skill: a.focus },
    sessions: [{ n: 1, kind: "Coach's own", title: text(draft.title).slice(0, 80) || a.focus, mins: total, blocks }]
  });
}
