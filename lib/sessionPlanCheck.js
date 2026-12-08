// A session plan read from its PDF alone (app/api/session-plan/convert): the
// checks that make that safe, and the shape the model's copy comes back in.
// Pure helpers, shared by the route and the form the plan is checked in
// (components/SessionPlanRead.jsx).
//
//   asWritten     every string of a plan against the words on its PDF page
//   weekOfLabel   "11 Jan" as the plan prints it -> the Monday it means
//   snapBox       a diagram's box moved onto the panel's edges
//   COPY_SCHEMA, buildCopyPrompt, planFromCopy   the call and its reply
import { PLAN_FORMAT, sanitizePlan, isISODate } from "@/lib/sessionPlan";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// Words as they are compared: lower case, "&" read as "and", then letters,
// digits and "×" only. Spaces, punctuation and line breaks don't count, so a
// letter-spaced heading and a sentence wrapped over two lines both match.
export const looseText = (s) => String(s ?? "").normalize("NFKD").toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}×]/gu, "");

// Every string a plan holds, with where it sits in the plan and the pages its
// words must be on: a block's strings on the block's page, a session's on its
// blocks' pages, the plan's own anywhere in the PDF (pages: null).
export function planStrings(plan) {
  const out = [];
  const add = (path, value, pages) => { if (typeof value === "string" && value) out.push({ path: path.join("."), value, pages }); };
  if (!isObj(plan)) return out;
  add(["title"], plan.title, null);
  add(["ages"], plan.ages, null);
  (plan.kit || []).forEach((k, i) => add(["kit", i], k, null));
  const f = plan.focus || {};
  for (const k of ["moment", "momentLine", "skill", "secondary", "principle", "principleLine"]) add(["focus", k], f[k], null);
  (f.points || []).forEach((p, i) => { for (const k of ["word", "title", "line"]) add(["focus", "points", i, k], p?.[k], null); });
  (plan.sessions || []).forEach((s, si) => {
    const at = ["sessions", si];
    const pages = [...new Set((s.blocks || []).map((b) => b.page).filter(Boolean))];
    const on = pages.length ? pages : null;
    add([...at, "kind"], s.kind, on);
    add([...at, "title"], s.title, on);
    for (const k of ["lookFor", "conditions", "style"]) (s[k] || []).forEach((l, i) => add([...at, k, i], l, on));
    add([...at, "note"], s.note, on);
    (s.blocks || []).forEach((b, bi) => {
      const bat = [...at, "blocks", bi];
      const pg = b.page ? [b.page] : on;
      for (const k of ["tag", "name", "caption", "link", "ask", "easier", "harder", "more"]) add([...bat, k], b[k], pg);
      (b.setup || []).forEach((r, i) => {
        if (isObj(r.v)) Object.entries(r.v).forEach(([band, t]) => add([...bat, "setup", i, "v", band], t, pg));
        else add([...bat, "setup", i, "v"], r.v, pg);
      });
      (b.rules || []).forEach((l, i) => add([...bat, "rules", i], l, pg));
      (b.stages || []).forEach((st, i) => add([...bat, "stages", i, "name"], st?.name, pg));
      (b.points || []).forEach((p, i) => { add([...bat, "points", i, "word"], p?.word, pg); add([...bat, "points", i, "line"], p?.line, pg); });
    });
  });
  return out;
}

// The strings of a plan that are not on their page as written:
// [{ path, page }], page being the first page looked on (null: the whole
// PDF). `pagesText` is each page's words, page 1 first; a page may give its
// words in more than one reading order, separated by a form feed (\f), and a
// string passes when any of them has it. A value that joins items with " · "
// passes when each item is on the page.
export function asWritten(plan, pagesText) {
  const pages = (Array.isArray(pagesText) ? pagesText : []).map((t) => String(t ?? "").split("\f").map(looseText));
  const all = pages.flat();
  const has = (hay, needle) => hay.some((h) => h.includes(needle));
  const flags = [];
  for (const { path, value, pages: on } of planStrings(plan)) {
    const hay = on ? on.flatMap((n) => pages[n - 1] || []) : all;
    const whole = looseText(value);
    if (!whole || has(hay, whole)) continue;
    const items = value.split(" · ").map(looseText).filter(Boolean);
    if (items.length > 1 && items.every((it) => has(hay, it))) continue;
    flags.push({ path, page: on ? on[0] : null });
  }
  return flags;
}

// One page's words from pdf.js's text items, the way asWritten takes them:
// in the PDF's own order and, after a form feed, sorted down and across the
// page, so a line passes whichever way the PDF happened to store it. The
// browser (components/SessionPlanRead.jsx) and the server (lib/pdfText.js)
// both read a page with this.
export function pageWords(items) {
  const list = (Array.isArray(items) ? items : []).filter((i) => typeof i?.str === "string");
  const own = list.map((i) => i.str).join(" ");
  const at = (i) => [Math.round((i.transform?.[5] || 0) / 3), i.transform?.[4] || 0];
  const sorted = [...list].sort((a, b) => { const [ay, ax] = at(a), [by, bx] = at(b); return by - ay || ax - bx; }).map((i) => i.str).join(" ");
  return own === sorted ? own : own + "\f" + sorted;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// The week a plan prints ("11 Jan", "w/b 11 January") as a date: the nearest
// such day within six months of today that falls on a Monday. "" when the
// label has no day and month, or no year near today makes it a Monday.
export function weekOfLabel(label, todayISO) {
  const m = /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})/.exec(String(label ?? ""));
  if (!m || !isISODate(todayISO)) return "";
  const month = MONTHS.indexOf(m[2].toLowerCase());
  if (month < 0) return "";
  const day = Number(m[1]);
  const y = Number(todayISO.slice(0, 4));
  const today = Date.parse(todayISO + "T00:00:00Z");
  let best = "", gap = Infinity;
  for (const year of [y - 1, y, y + 1]) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!isISODate(iso)) continue;
    const t = Date.parse(iso + "T00:00:00Z");
    const away = Math.abs(t - today) / 86400000;
    if (away > 183 || new Date(t).getUTCDay() !== 1 || away >= gap) continue;
    best = iso; gap = away;
  }
  return best;
}

// A diagram's box moved onto its panel: each edge goes, within `reach` of the
// page (5%), to where the colour changes most along it, which is the panel's
// edge. An edge with no clear change near it stays where it was. `canvas` is
// the page drawn (anything with width, height and a 2d context that gives
// getImageData); the box is [x, y, w, h] in fractions of the page.
export function snapBox(canvas, box, reach = 0.05) {
  if (!Array.isArray(box) || box.length !== 4 || !canvas?.width || !canvas?.height) return box;
  const W = canvas.width, H = canvas.height;
  let px;
  try { px = canvas.getContext("2d").getImageData(0, 0, W, H).data; } catch { return box; }
  if (!px || px.length < W * H * 4) return box;
  const [bx, by, bw, bh] = box;
  const diff = (a, b) => Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]);
  // The strongest change across a line at `at` (a column when `vertical`),
  // looked for `reach` either side, summed along the box's other side.
  const edge = (at, vertical, from, to) => {
    const size = vertical ? W : H, other = vertical ? H : W;
    const lo = Math.max(1, Math.round((at - reach) * size)), hi = Math.min(size - 1, Math.round((at + reach) * size));
    const a = Math.max(0, Math.round((from + (to - from) * 0.1) * other)), b = Math.min(other - 1, Math.round((to - (to - from) * 0.1) * other));
    const step = Math.max(1, Math.floor((b - a) / 200));
    let best = Math.round(at * size), top = 0, n = 0;
    for (let p = lo; p <= hi; p++) {
      let sum = 0; n = 0;
      for (let q = a; q <= b; q += step, n++) {
        const i = vertical ? (q * W + p) * 4 : (p * W + q) * 4;
        sum += diff(i, vertical ? i - 4 : i - W * 4);
      }
      if (sum > top) { top = sum; best = p; }
    }
    // A change of less than about one shade in eight along the line is no edge.
    return n && top / n >= 24 ? best / size : at;
  };
  const x0 = edge(bx, true, by, by + bh), x1 = edge(bx + bw, true, by, by + bh);
  const y0 = edge(by, false, bx, bx + bw), y1 = edge(by + bh, false, bx, bx + bw);
  if (!(x1 > x0) || !(y1 > y0)) return box;
  const r = (v) => Math.round(v * 10000) / 10000;
  return [r(x0), r(y0), r(x1 - x0), r(y1 - y0)];
}

// ---- the call --------------------------------------------------------------
const str = { type: "string" };
const int = { type: "integer" };
const list = { type: "array", items: str };
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

// What the model sends back: the plan's format (lib/sessionPlan.js) with
// every key always there, so the reply can be held to it. A key the plan has
// nothing for is "" (or 0, or an empty list); a set-up value by age band is a
// list of bands; a box is four numbers, or an empty list for no diagram.
export const COPY_SCHEMA = obj({
  title: str, cycle: int, week: int, weekLabel: str, ages: str, writtenFor: int, from: str, kit: list,
  focus: obj({
    moment: str, momentLine: str, skill: str, secondary: str, principle: str, principleLine: str,
    points: { type: "array", items: obj({ word: str, title: str, line: str }) }
  }),
  sessions: {
    type: "array",
    items: obj({
      kind: str, title: str, mins: int,
      blocks: {
        type: "array",
        items: obj({
          tag: str, name: str, mins: int, page: int, box: { type: "array", items: { type: "number" } }, caption: str,
          setup: { type: "array", items: obj({ k: { type: "string", enum: ["Area", "Players", "Mark out"] }, v: str, bands: { type: "array", items: obj({ band: str, v: str }) } }) },
          rules: list, stages: { type: "array", items: obj({ name: str, mins: int }) },
          points: { type: "array", items: obj({ word: str, line: str }) },
          link: str, ask: str, easier: str, harder: str, more: str
        })
      },
      lookFor: list, conditions: list, style: list, note: str
    })
  }
});

// The instructions (the build brief's Appendix C), then how the format's keys
// are filled, then each page's words as the browser read them.
export function buildCopyPrompt(pagesText) {
  const pages = (Array.isArray(pagesText) ? pagesText : []).map((t, i) => `--- Page ${i + 1} ---\n${String(t ?? "").split("\f")[0].trim()}`);
  return [
    "You are copying a football club's weekly training plan from a PDF into a fixed data format for a coaching app. Copy; do not write.",
    "",
    "1. Use the plan's own words. Do not shorten, reword, correct or add anything. A heading set in capitals goes in sentence case; nothing else changes.",
    "2. One session per session in the plan, one block per numbered activity, in the plan's order. `mins` is the block's time as printed.",
    "3. `setup`: split the Organisation line into Area, Players and Mark out, each in the plan's words. Where a size is given per age band, `v` is an object keyed by the band as the plan writes it, with `default` for a size given without a band. Leave out the plan's total of players: it is `writtenFor`.",
    "4. `rules`: How it works, one sentence an item. `points`: each coaching point, `word` its bold heading and `line` its text. `link`, `ask`, `easier`, `harder` as written; `ask` without \"Ask:\" or its quote marks.",
    "5. `page` is the page the block is on, counting from 1. `box` is where the block's diagram panel sits on that page, caption included, as [x, y, width, height] in fractions of the page; null when the block has no diagram.",
    "6. A page of numbered tiles and lists (a game day): a block per tile; the lists into `lookFor`, `conditions` and `style`; a closing line into `note`.",
    "7. Words on the page that fit none of these go in `more` on the nearest block, as written. Never leave words out, and never put any in.",
    "8. `weekLabel`: only when the plan states its week. The day and month as printed, no year.",
    "",
    "How the format is filled:",
    "- Every key is always present. Where the plan has nothing for a key, give an empty string, an empty list, or 0 for a number. Never fill a gap with words of your own.",
    "- `title`: the plan's name as printed (for example its cycle and week). `cycle` and `week`: their numbers when the plan gives them. `ages`: the age groups it is for. `writtenFor`: the number of players it is written for. `from`: who wrote it, if it says. `kit`: the equipment it lists.",
    "- `focus`: the plan's opening page. `moment` and `momentLine`: the moment of the game and its sentence. `skill` and `secondary`: the core skill and the second skill. `principle` and `principleLine`: the principle and its sentence. `points`: the week's key points, each with its `word`, `title` and `line`.",
    "- A session: `kind` is the heading that says what sort of session it is, `title` its title, `mins` its total time. A block: `tag` is its label (such as Play or Practice), `name` its name, `caption` the words under its diagram, `stages` only where the plan gives a time to every stage.",
    "- `setup`: a value given once goes in `v` with `bands` empty. A value given per age band goes in `bands` (one item a band, `band` as the plan writes it, or \"default\"), with `v` empty.",
    "- `box`: four numbers, or an empty list when the block has no diagram.",
    "",
    "The PDF is attached. For exact wording, here are the words of each page as a program read them from the PDF (the order within a page may be jumbled; the PDF shows the layout):",
    "",
    ...pages
  ].join("\n");
}

const num = (v) => (Number.isInteger(v) && v > 0 ? v : undefined);
// The model's copy as a plan in the library's format, or null when it isn't
// one. `weekOf` is left for the form (weekOfLabel); the reply's weekLabel is
// handed back beside the plan.
export function planFromCopy(copy, { file = "", pages = 0 } = {}) {
  if (!isObj(copy) || !Array.isArray(copy.sessions)) return null;
  const block = (b) => {
    if (!isObj(b)) return null;
    const setup = (Array.isArray(b.setup) ? b.setup : []).map((r) => {
      if (!isObj(r)) return null;
      const bands = Array.isArray(r.bands) ? r.bands.filter((x) => isObj(x) && x.band && x.v) : [];
      return bands.length ? { k: r.k, v: Object.fromEntries(bands.map((x) => [x.band, x.v])) } : { k: r.k, v: r.v };
    }).filter(Boolean);
    return { ...b, page: num(b.page), box: Array.isArray(b.box) && b.box.length === 4 ? b.box : null, setup };
  };
  const plan = sanitizePlan({
    format: PLAN_FORMAT, version: 1, title: copy.title, cycle: num(copy.cycle), week: num(copy.week),
    ages: copy.ages, writtenFor: num(copy.writtenFor), kit: copy.kit,
    source: { file, pages, from: copy.from }, focus: copy.focus,
    sessions: copy.sessions.map((s, i) => (isObj(s) ? { ...s, n: i + 1, blocks: (Array.isArray(s.blocks) ? s.blocks : []).map(block).filter(Boolean).map((b, j) => ({ ...b, n: j + 1 })) } : null))
  });
  return plan && plan.sessions.length ? plan : null;
}

