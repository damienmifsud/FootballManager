import { NextResponse } from "next/server";
import { randomInt } from "crypto";
import { updateData } from "@/lib/store";
import { unityCoach } from "@/lib/unityGuard";
import { cleanDay, cleanRounds, cleanBibs, isISODate, isRes, resKey, roundStatus, gamesIn, dayBibs, DAY_ID, MAX_ROUNDS, MAX_DAYS, MIN_PLAYERS, roundPlayers } from "@/lib/unity";

export const dynamic = "force-dynamic";

// The Unity Trophy on a training (lib/unity.js). Coaches only, on a team with
// Unity Trophy switched on (lib/unityGuard.js). Each action is its own narrow
// write to data.unity and nothing else in the team's document, made over the
// document as stored (lib/store.js updateData), so two coaches entering
// results at once both land. Every answer carries the team's `unity` as kept.
//
// POST { action: "make", sessionId, occ, day }
//        the games for ONE training: who is there, the rounds as the page
//        drew them, the bibs. Refused if that training already has them.
// POST { action: "result", id, round, game, value: "A" | "B" | "D" | null }
//        one game's result, or none again
// POST { action: "redraw", id, from, rounds, present?, mix? }
//        the day's rounds from round `from` on replaced by `rounds` (a
//        reshuffle, a change of who is playing, a round added, unplayed rounds
//        removed). Refused if any round from there on has a result.
// POST { action: "bibs", id, bibs }      the day's bib colours
// POST { action: "delete", id }          the day and its results
// POST { action: "import", days: [...] } days brought in from the page this
//        came from, each with its own id and date; one already here is left
const bad = (error = "bad request", status = 400) => ({ reply: NextResponse.json({ error }, { status }) });
const ALPHA = "abcdefghijklmnopqrstuvwxyz0123456789";
const newId = (occ) => `u${occ.replace(/-/g, "")}-${Array.from({ length: 5 }, () => ALPHA[randomInt(ALPHA.length)]).join("")}`;

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const action = body?.action;
  if (!["make", "result", "redraw", "bibs", "delete", "import"].includes(action)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const g = await unityCoach(req, { write: true });
  if (g.refused) return g.refused;

  const { reply } = await updateData(g.v.team.slug, (data) => {
    if (!data) return bad("No such team.", 404);
    const known = new Set((data.players || []).filter((p) => p && typeof p.id === "string").map((p) => p.id));
    const days = Array.isArray(data.unity?.days) ? data.unity.days.filter((d) => d && typeof d.id === "string") : [];
    const done = (next, extra = {}) => {
      const unity = { ...(data.unity && typeof data.unity === "object" ? data.unity : {}), days: next };
      return { write: { ...data, unity }, reply: NextResponse.json({ ok: true, unity, ...extra }) };
    };

    if (action === "make") {
      const { sessionId, occ } = body;
      if (typeof sessionId !== "string" || !sessionId || !isISODate(occ)) return bad();
      const s = (data.sessions || []).find((x) => x && x.id === sessionId);
      // The date has to be one of the training's own: its day for a one-off,
      // its weekday for a weekly one.
      const [y, m, d] = occ.split("-").map(Number);
      const onDay = s && (s.recur === "weekly" ? new Date(y, m - 1, d).getDay() === (s.weekday ?? 2) : s.dateISO === occ);
      if (!onDay) return bad("No such training.", 404);
      if (days.some((x) => x.dateISO === occ && (!x.sessionId || x.sessionId === sessionId))) {
        return { reply: NextResponse.json({ error: "This training already has its games. They are shown now.", unity: data.unity }, { status: 409 }) };
      }
      const day = cleanDay(body.day, known);
      if (!day || roundPlayers(day.rounds[0]).length < MIN_PLAYERS) return bad("Those teams couldn't be saved. Make them again.");
      if (days.length >= MAX_DAYS) return bad(`The trophy holds ${MAX_DAYS} sessions. Delete an old one to make room.`, 409);
      let id = newId(occ);
      while (days.some((x) => x.id === id)) id = newId(occ);
      return done([...days, { id, dateISO: occ, sessionId, createdAt: Date.now(), ...day, results: {} }], { id });
    }

    if (action === "import") {
      if (!Array.isArray(body.days) || body.days.length < 1 || body.days.length > MAX_DAYS) return bad();
      const next = [...days];
      let added = 0;
      for (const d of body.days) {
        if (!d || typeof d.id !== "string" || !DAY_ID.test(d.id) || !isISODate(d.dateISO)) return bad("That file has a session that can't be read.");
        if (next.some((x) => x.id === d.id)) continue;
        const day = cleanDay(d, known, { keepNoBibs: true });
        if (!day) return bad("That file has a session that can't be read.");
        next.push({ id: d.id, dateISO: d.dateISO, createdAt: Number.isFinite(d.createdAt) ? d.createdAt : Date.now(), ...day });
        added++;
      }
      if (next.length > MAX_DAYS) return bad(`The trophy holds ${MAX_DAYS} sessions.`, 409);
      return done(next, { added });
    }

    const day = typeof body.id === "string" ? days.find((x) => x.id === body.id) : null;
    if (!day) return { reply: NextResponse.json({ error: "That session isn't there any more.", unity: data.unity || { days: [] } }, { status: 404 }) };
    const swap = (next) => done(days.map((x) => (x.id === day.id ? next : x)));

    if (action === "delete") return done(days.filter((x) => x.id !== day.id));

    if (action === "result") {
      const { round, game, value } = body;
      if (!Number.isInteger(round) || !Number.isInteger(game) || !(value === null || isRes(value))) return bad();
      if (!day.rounds?.[round]?.games?.[game]) return bad("No such game.", 404);
      const results = { ...(day.results || {}) };
      if (value) results[resKey(round, game)] = value; else delete results[resKey(round, game)];
      return swap({ ...day, results });
    }

    if (action === "bibs") {
      const bibs = cleanBibs(body.bibs, gamesIn(day));
      if (!bibs) return bad();
      return swap({ ...day, bibs });
    }

    // redraw
    const from = body.from, R = (day.rounds || []).length;
    if (!Number.isInteger(from) || from < 0 || from > R) return bad();
    const fresh = cleanRounds(body.rounds, known);
    if (!fresh || from + fresh.length < 1 || from + fresh.length > MAX_ROUNDS) return bad("Those teams couldn't be saved. Try again.");
    if (!fresh.length && from === R) return bad();
    for (let r = from; r < R; r++) {
      if (roundStatus(day, r) !== "todo") return { reply: NextResponse.json({ error: `Round ${r + 1} has a result now, so nothing was changed.`, unity: data.unity }, { status: 409 }) };
    }
    const rounds = [...day.rounds.slice(0, from), ...fresh];
    const results = Object.fromEntries(Object.entries(day.results || {}).filter(([k]) => Number(k.split("_")[0]) < from));
    const next = { ...day, rounds, results };
    // A day made before bib colours keeps its two as they show, for any new game.
    if (Array.isArray(day.bibs)) next.bibs = dayBibs(next);
    if (Array.isArray(body.present)) {
      const present = [...new Set(body.present.filter((id) => typeof id === "string" && known.has(id)))];
      if (present.length) next.present = present;
    }
    if (body.mix && day.mode === "deck") { next.mode = "mix"; delete next.nums; }
    return swap(next);
  });
  return reply;
}
