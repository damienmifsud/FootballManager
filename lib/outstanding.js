// The replies a family still owes: each of its players' games and training in
// the next `days` days with no In or Out yet. A reply anyone gave counts (the
// coach or manager answering for them settles it), and so does the one reply
// a paired round shares across its two games. Cancelled and played games, and
// events a player isn't asked to (a guest outside their dates, a competition
// squad they aren't in), are left out. Soonest first.
import { upcomingItems, activeOn, inSquad, twinOf } from "@/lib/dashboardData";

export function outstandingReplies(data, own, todayISO, days = 7) {
  const out = [];
  const seen = new Set();
  for (const it of upcomingItems(data, todayISO, days)) {
    if (it.kind === "birthday") continue;
    const isGame = it.kind === "game";
    const ref = it.ref;
    if (isGame && (ref.status === "cancelled" || ref.status === "played" || (ref.us != null && ref.them != null))) continue;
    const av = (isGame ? ref.availability : ref.availability?.[it.occ]) || {};
    const twin = isGame ? twinOf(data, ref) : null;
    for (const p of own || []) {
      if (!activeOn(p, it.dateISO) || (isGame && !inSquad(data, ref, p.id))) continue;
      const st = av[p.id]?.status;
      if (st === "in" || st === "out") continue;
      // One row for the two games of a paired round.
      const key = `${p.id}|${isGame ? [ref.id, twin?.id].filter(Boolean).sort()[0] : ref.id + it.occ}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: isGame ? "game" : "session", ...(isGame ? { fixture: ref } : { session: ref, occ: it.occ }), player: p, dateISO: it.dateISO, time: it.time || "", title: String(it.title || "").trim() || (isGame ? "Game" : "Training") });
    }
  }
  return out;
}
