// The club's plans the site already has the data for: the data files made by
// scripts/session-plan-reader from the Technical Director's PDFs. With these,
// adding one of those plans takes only its PDF: the data is found by the
// PDF's name. A plan that is not here still needs its data file chosen.
import week1 from "./session-plan-cycle1-week1.json";
import week2 from "./session-plan-cycle1-week2.json";
import week3 from "./session-plan-cycle1-week3.json";
import week4 from "./session-plan-cycle1-week4.json";
import week5 from "./session-plan-cycle1-week5.json";

export const KNOWN_PLANS = [week1, week2, week3, week4, week5];

// A PDF's name as letters and digits only, without ".pdf" or the " (1)" and
// " copy" a download or a duplicate adds.
const plain = (name) => String(name || "").toLowerCase().replace(/\.pdf$/, "").replace(/\(\d+\)|\bcopy\b/g, "").replace(/[^a-z0-9]/g, "");
// "cycle 1 ... week 3" anywhere in a name: [1, 3].
const cycleWeek = (name) => { const m = /cycle\D{0,3}(\d{1,2})\D{0,6}week\D{0,3}(\d{1,2})/i.exec(String(name || "").replace(/[_-]+/g, " ")); return m ? [Number(m[1]), Number(m[2])] : null; };

// The data for a PDF, by its file name: the name the data was read from, or a
// name that states the same cycle and week. Null when the site doesn't have it.
export function knownPlanFor(fileName) {
  const want = plain(fileName);
  if (!want) return null;
  const exact = KNOWN_PLANS.find((p) => plain(p.source?.file) === want);
  if (exact) return exact;
  const cw = cycleWeek(fileName);
  return (cw && KNOWN_PLANS.find((p) => p.cycle === cw[0] && p.week === cw[1])) || null;
}
