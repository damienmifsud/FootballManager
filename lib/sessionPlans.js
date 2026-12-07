// The club's session plans: the Technical Director's weekly plans for
// coaches, read from the club's own PDFs (scripts/session-plan-reader) and
// kept here as data, so a plan reaches the real site the way code does: tried
// on the development site first.
//
// A library belongs to one club (a key in lib/clubs.js). It lists its plans
// (session-plan-library.json) and holds one file for each
// (footballmgr-session-plan v1). A plan covers one week, Monday to Sunday,
// from its weekOf.
//
// Who gets them is decided in app/api/session-plans: the coaches of the
// club's teams and the people who run the club. Families never do.
import library from "@/lib/sessionPlans/olympic-fc/session-plan-library.json";
import c1w1 from "@/lib/sessionPlans/olympic-fc/session-plan-cycle1-week1.json";
import c1w2 from "@/lib/sessionPlans/olympic-fc/session-plan-cycle1-week2.json";
import c1w3 from "@/lib/sessionPlans/olympic-fc/session-plan-cycle1-week3.json";
import c1w4 from "@/lib/sessionPlans/olympic-fc/session-plan-cycle1-week4.json";
import c1w5 from "@/lib/sessionPlans/olympic-fc/session-plan-cycle1-week5.json";

const LIBRARIES = {
  "olympic-fc": {
    library,
    plans: { "cycle1-week1": c1w1, "cycle1-week2": c1w2, "cycle1-week3": c1w3, "cycle1-week4": c1w4, "cycle1-week5": c1w5 }
  }
};

// The club whose plans a team gets. A team with no club set is Olympic FC's,
// as it is for its crest (lib/clubs.js clubCrestOrOurs): the app began as
// theirs, and their first teams were made before clubs were asked for.
export function planClubOf(teamDoc) {
  const club = teamDoc && typeof teamDoc.club === "string" ? teamDoc.club.trim() : "";
  return club || "olympic-fc";
}

// "2027-01-11" + 6 -> "2027-01-17", with no time zone in it.
export function addDaysISO(iso, n) {
  const [y, m, d] = String(iso).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

// What the list shows for a plan: enough for a row and the Home card.
function summaryOf(entry, plan) {
  return {
    key: entry.key,
    title: plan.title,
    cycle: plan.cycle,
    week: plan.week,
    weekOf: plan.weekOf,
    weekEnds: addDaysISO(plan.weekOf, 6),
    ages: plan.ages || "",
    from: plan.source?.from || "",
    focus: { moment: plan.focus?.moment || "", skill: plan.focus?.skill || "", secondary: plan.focus?.secondary || "", principle: plan.focus?.principle || "" },
    sessions: (plan.sessions || []).map((s) => ({ n: s.n, title: s.title, kind: s.kind, mins: s.mins }))
  };
}

// A club's plans, oldest week first: [] for a club with none.
export function planSummaries(club) {
  const lib = LIBRARIES[club];
  if (!lib) return [];
  return lib.library.plans
    .filter((e) => lib.plans[e.key])
    .map((e) => summaryOf(e, lib.plans[e.key]))
    .sort((a, b) => a.weekOf.localeCompare(b.weekOf));
}

// One plan in full, or null.
export function planByKey(club, key) {
  const lib = LIBRARIES[club];
  return (lib && typeof key === "string" && Object.prototype.hasOwnProperty.call(lib.plans, key) && lib.plans[key]) || null;
}

// The plan whose week holds a date, from a list of summaries, or null.
export function planForDate(plans, iso) {
  if (!iso) return null;
  return (plans || []).find((p) => p.weekOf <= iso && iso <= p.weekEnds) || null;
}

// The plan to put in front of a coach today: this week's; else the next one
// to come; else the last one there was. { plan, when: "now" | "next" | "past" }.
export function planToShow(plans, todayISO) {
  const list = plans || [];
  if (!list.length) return null;
  const now = planForDate(list, todayISO);
  if (now) return { plan: now, when: "now" };
  const next = list.find((p) => p.weekOf > todayISO);
  if (next) return { plan: next, when: "next" };
  return { plan: list[list.length - 1], when: "past" };
}

// "11 to 17 Jan 2027", "25 Jan to 1 Feb 2027".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function weekLabel(weekOf, weekEnds) {
  const [y1, m1, d1] = String(weekOf).split("-").map(Number);
  const [y2, m2, d2] = String(weekEnds || addDaysISO(weekOf, 6)).split("-").map(Number);
  const end = `${d2} ${MONTHS[m2 - 1]} ${y2}`;
  if (y1 !== y2) return `${d1} ${MONTHS[m1 - 1]} ${y1} to ${end}`;
  return m1 === m2 ? `${d1} to ${end}` : `${d1} ${MONTHS[m1 - 1]} to ${end}`;
}

// A set-up value is a line, or a line for each age band ("U9–U10", and
// "default" for everyone else): [{ band, text }], band "" for a plain line.
export function setupLines(v) {
  if (v && typeof v === "object") {
    return Object.entries(v).map(([band, text]) => ({ band: band === "default" ? "Other ages" : band, text: String(text) }));
  }
  return [{ band: "", text: String(v ?? "") }];
}
