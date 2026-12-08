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
  const pages = whole(input.source?.pages, 1, PLAN_MAX.pages) ?? 1;
  const seen = new Set();
  const sessions = (Array.isArray(input.sessions) ? input.sessions : []).slice(0, PLAN_MAX.sessions)
    .map((s, i) => cleanSession(s, i, pages)).filter((s) => s && !seen.has(s.n) && seen.add(s.n));
  if (!sessions.length) return null;

  const out = { format: PLAN_FORMAT, version: 1, title };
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
export function indexEntryOf(id, plan, { addedBy = "", addedAt = "" } = {}) {
  return {
    id, title: plan.title,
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
  const entry = (index || []).find((p) => weekHolds(p, occISO));
  if (!entry) return null;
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
  const n = of.blocks.length;
  return `Session ${entry.sessions.indexOf(of) + 1} of ${entry.sessions.length} · ${of.mins} min · ${n} ${n === 1 ? "block" : "blocks"}`;
}

// "1st training that week", for the sessions of a plan opened in the chooser.
export const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
