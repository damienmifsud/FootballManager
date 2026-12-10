// What an AI assistant is told, as short lines it can read out or speak.
// Pure: a team document, as the route served it for the person's hat (so
// already trimmed to what that hat may see: lib/visibility.js), plus who is
// asking, in; text out.
//
// Kept small on purpose, because what is said here goes to another company's
// model: first names and initials as the site shows them, never a birthday,
// photo, email, phone number, PIN or a coach's private notes unless the tool
// was asked for them and the hat could see them on the site anyway. Reasons
// for an "out" reply are shown to a coach (as on the site), and to a family
// only for its own players.
import { dutyMode, dutySlots, slotPeriodName } from "@/lib/dutyRotation";
import { roundLabel, recentChanges, computeStats, playersFor, activeOn, competitionOf, countsForSeason, inSeason, pitchLabel, carnivalFixtures, playerFullName, sharedGround, fieldOf, groundOf } from "@/lib/dashboardData";
import { gameKit, teamFeatures, teamSeason } from "@/lib/teamSetup";
import { fmtDay, dayWords, speakTime, speakWindow, shiftHHMM } from "@/lib/mcp/when";
import { groupRef, gameRef, findPlayers, unmarked } from "@/lib/mcp/refs";

// One line of someone's text, cut to length. Line breaks go too (including
// the Unicode ones), so nothing typed on the site can start a line of its own
// that looks like part of the answer.
const clip = (s, n) => {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
// Someone else's words, in quotes, as a quotation and never as part of the
// answer's own sentence: a family's reason for "out" reaches the coach's
// assistant, which can make changes. A quote mark inside can't end the quote.
export const quote = (s, n) => `"${clip(s, n).replace(/["“”]/g, "'")}"`;
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
// A sentence's full stop, unless it already ends with one ("Levi H.").
export const endDot = (s) => (/[.!?…]$/.test(String(s).trim()) ? String(s).trim() : String(s).trim() + ".");
export const listWords = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const byId = (doc) => new Map((doc?.players || []).filter(Boolean).map((p) => [p.id, p]));

// ---- Games and sessions --------------------------------------------------------

function resultWords(f) {
  if (f.status === "cancelled") return "Cancelled";
  if (f.status !== "played") return "";
  if (f.us == null || f.them == null) return "Played, score not recorded";
  const pens = f.pens && f.pens.us != null && f.pens.them != null ? ` (${f.pens.us}–${f.pens.them} on penalties)` : "";
  const r = f.us > f.them ? "Won" : f.us < f.them ? "Lost" : "Drew";
  return `${r} ${f.us}–${f.them}${pens}`;
}

const kitWords = (team, f) => {
  const k = gameKit(team, f);
  return k ? `${k.name} (${k.colour})` : "";
};

function changeWords(f) {
  return recentChanges(f).filter((c) => c.field !== "New game").map((c) => {
    const what = c.field === "Time" ? "Date/time" : c.field;
    return `${what} changed${c.oldText ? ` from ${clip(c.oldText, 40)}` : ""} to ${clip(c.newText, 60)}`;
  });
}

// Duties for a game, as the site's Duties screen names them.
export function dutyWords(doc, f) {
  const feats = teamFeatures(doc?.team);
  const players = byId(doc);
  const who = (pid, family) => {
    const p = pid && players.get(pid);
    if (!pid) return "nobody yet";
    return p ? `${p.name}${family ? "'s family" : ""}` : "someone no longer on the team";
  };
  // A duty handed on after its holder replied Out says so until a coach sets it.
  const moved = (key) => {
    const m = f.dutyMoved?.[key];
    const p = m?.from && players.get(m.from);
    return m ? ` (${m.ask ? "free again" : "handed on"}: ${p ? p.name : "the player who had it"} replied Out)` : "";
  };
  const out = [];
  // A duty asked of volunteers that nobody has yet is open to any family.
  const open = (key) => (!f[key] && dutyMode(doc?.team, key) === "volunteer" ? ", open for a volunteer" : "");
  if (feats.fruitDuty) out.push(`Fruit: ${who(f.fruit, true)}${open("fruit")}${moved("fruit")}`);
  if (feats.jerseyDuty) out.push(`Jerseys: ${who(f.jersey, true)}${open("jersey")}${moved("jersey")}`);
  // With a keeper each half or third, a line for each period's keeper.
  if (feats.gkDuty) for (const k of dutySlots(doc, f, "gk")) {
    const pd = slotPeriodName(doc, f, k);
    out.push(`In goal${pd ? `, ${pd}` : ""}: ${who(f[k], false)}${open(k)}${moved(k)}`);
  }
  return out;
}

// One game, one line: "Round 9 vs Rovers (home), kick-off 8:30am at Perry
// Park – Field 4C, arrive by 8:00am, home kit (red)".
function gameCore(doc, f, { withDay = false, todayISO } = {}) {
  const parts = [];
  const label = roundLabel(f);
  const ha = f.homeAway === "H" ? " (home)" : f.homeAway === "A" ? " (away)" : "";
  parts.push(`${f.side ? f.side + ": " : ""}${label ? label + " " : ""}vs ${clip(f.opponent, 60) || "an opponent to be confirmed"}${ha}`);
  if (withDay) parts.push(dayWords(f.dateISO, todayISO));
  const result = resultWords(f);
  if (f.time && !result) parts.push(`kick-off ${speakTime(f.time)}`);
  if (f.venue) parts.push(`at ${clip(f.venue, 80)}${f.pitch ? ", " + pitchLabel(f.pitch) : ""}`);
  if (result) parts.push(result);
  else {
    if (f.time) parts.push(`arrive by ${speakTime(shiftHHMM(f.time, -30))}`);
    const kit = kitWords(doc?.team, f);
    if (kit) parts.push(kit);
  }
  return parts.join(", ");
}

// A family's own child as the replies print them: the plainest name that,
// sent back by this login, is that child. A coach's "Sam" is read among
// every player, where it may be another family's Sam, so their own Sam S.
// is "Sam S."; none that reads as someone else with its accents off.
function ownName(doc, p, own, coach) {
  const full = playerFullName(p) || p.name, n = Number(p.number);
  const forms = [firstName(p.name), full, n > 0 ? `${full} #${n}` : "", /^[A-Za-z0-9_-]+$/.test(String(p.id || "")) ? `${full} (player:${p.id})` : ""].filter(Boolean);
  const is = (form, loose) => { const r = findPlayers(doc.players, form, { own, onlyOwn: !coach }); return r.error ? loose && !(r.choices || []).length : r.players.length === 1 && r.players[0].id === p.id; };
  return forms.find((form) => is(form, false) && (unmarked(form) === form || is(unmarked(form), true))) || full;
}

// The replies the person sees: for a family, their own players'; for a
// coach, the counts (and names with detail).
function replyLines(doc, group, { own = [], coach = false, todayISO }) {
  const players = byId(doc);
  const games = group.kind === "game" ? group.games : [];
  const av = group.kind === "game" ? games[0].availability || {} : group.s.availability?.[group.occ] || {};
  const lines = [];
  const asked = (p) => activeOn(p, group.dateISO || todayISO) && (group.kind !== "game" || games.some((f) => playersFor(doc, f).some((x) => x.id === p.id)));
  const mine = own.map((id) => players.get(id)).filter((p) => p && asked(p));
  if (mine.length && !(group.kind === "game" && games.every((f) => f.status !== "upcoming" && f.status))) {
    lines.push(mine.map((p) => {
      const e = av[p.id];
      return `${ownName(doc, p, own, coach)}: ${e?.status === "in" ? "in" : e?.status === "out" ? `out${e.reason ? ` (reason: ${quote(e.reason, 80)})` : ""}` : "no reply yet"}`;
    }).join("; "));
  }
  if (coach) {
    const pool = (doc.players || []).filter((p) => p && asked(p));
    const n = { in: 0, out: 0, none: 0 };
    for (const p of pool) { const s = av[p.id]?.status; if (s === "in") n.in++; else if (s === "out") n.out++; else n.none++; }
    if (pool.length) lines.push(`Replies: ${n.in} in, ${n.out} out, ${n.none} still to reply`);
  }
  return lines;
}

// A group (lib/mcp/refs.js groupEvents) as a few lines. `who`: { own, coach }.
export function describeGroup(doc, group, { todayISO, own = [], coach = false, teamName = "", detail = false } = {}) {
  const lines = [];
  const head = `${dayWords(group.dateISO, todayISO)}${teamName ? ` — ${teamName}` : ""}`;
  if (group.kind === "game") {
    const games = group.games;
    if (games.length === 1) lines.push(`${head}: ${gameCore(doc, games[0])}.`);
    else {
      const shared = sharedGround(games[0].venue, games[1].venue);
      lines.push(`${head}: ${roundLabel(games[0]) || "this round"}, two games${shared ? ` at ${shared}` : ""}. One reply covers both.`);
      for (const f of games) {
        const g = shared ? { ...f, venue: fieldOf(f.venue) } : f;
        lines.push(`  ${gameCore(doc, { ...g, round: null, roundName: "", comp: null })}.`);
      }
    }
    for (const f of games) {
      const ch = changeWords(f);
      if (ch.length) lines.push(`  Heads-up${games.length > 1 ? ` (${f.side})` : ""}: ${ch.join("; ")}.`);
      if (f.status !== "played" && f.status !== "cancelled") {
        const d = dutyWords(doc, f);
        // Each side's game has its own duties, so its own ref: the round's
        // ref is its first game's, and sent back for the other side's fruit
        // it once put the duty on the wrong game. The ref ends the line, as
        // every ref does, so it's never read aloud.
        if (d.length) lines.push(`  ${games.length > 1 ? f.side + " duties" : "Duties"}: ${d.join("; ")}.${games.length > 1 ? ` (ref ${gameRef(f)})` : ""}`);
      }
      if (detail) {
        if (f.focusTitle) lines.push(`  Focus${games.length > 1 ? ` (${f.side})` : ""}: ${clip(f.focusTitle, 80)}${f.focusQuestion ? ` — ${clip(f.focusQuestion, 160)}` : ""}.`);
        if (f.notes) lines.push(`  Notes: ${clip(f.notes, 400)}`);
        if (f.status === "played") {
          const players = byId(doc);
          const scorers = (f.goals || []).map((g) => `${players.get(g.pid)?.name || "?"}${g.n > 1 ? ` ${g.n}` : ""}`);
          if (scorers.length) lines.push(endDot(`  Goals: ${scorers.join(", ")}`));
        }
      }
    }
  } else {
    const s = group.s;
    const title = clip(s.title, 60) || (group.what === "carnival" ? "Carnival" : group.what === "event" ? "Event" : "Training");
    const time = speakWindow(s.time, s.endTime);
    lines.push(`${head}: ${title}${group.what !== "training" && !/carnival|training/i.test(title) ? ` (${group.what})` : ""}${time ? `, ${time}` : ""}${s.location ? ` at ${clip(s.location, 80)}` : ""}.`);
    if (group.what === "carnival") {
      const games = carnivalFixtures(doc, s);
      lines.push(games.length
        ? `  Games: ${games.map((f) => `${f.time ? speakTime(f.time) + " " : ""}vs ${clip(f.opponent, 40)}${f.pitch ? ` (${pitchLabel(f.pitch)})` : ""}${resultWords(f) ? ` — ${resultWords(f)}` : ""}`).join("; ")}.`
        : "  Games to be announced.");
    }
    if (detail && s.notes) lines.push(`  Notes: ${clip(s.notes, 400)}`);
  }
  lines.push(...replyLines(doc, group, { own, coach, todayISO }).map((l) => "  " + endDot(l)));
  lines.push(`  (ref ${groupRef(group)})`);
  return lines;
}

// Who's in for one event, as the site's Who's in screen: a coach sees every
// name and reason; a family every name, and reasons for its own players.
// A coach also gets the reminder the site would copy for the group chat.
//
// In, out and still to reply are the families' own replies, for a coach too,
// exactly as the site's tiles and reminder count them. A coach's changes in
// the match-day planner aren't replies: they get a line of their own, so the
// counts agree with the site and a player who never replied is still in the
// reminder.
export function whosIn(doc, group, { todayISO, own = [], coach = false, game = null } = {}) {
  const isGame = group.kind === "game";
  const f = isGame ? game || group.games[0] : null;
  const av = isGame ? f.availability || {} : group.s.availability?.[group.occ] || {};
  const pool = (isGame ? playersFor(doc, f) : doc.players || []).filter((p) => p && activeOn(p, group.dateISO || todayISO))
    .sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
  const rows = pool.map((p) => ({ id: p.id, name: p.name, status: av[p.id]?.status || null }));
  const reason = (r) => {
    const e = av[r.id];
    return e?.status === "out" && e.reason && (coach || own.includes(r.id)) ? ` (reason: ${quote(e.reason, 80)})` : "";
  };
  const ins = rows.filter((r) => r.status === "in"), outs = rows.filter((r) => r.status === "out"), none = rows.filter((r) => !r.status);
  const lines = [
    endDot(`In (${ins.length}): ${ins.map((r) => r.name).join(", ") || "nobody yet"}`),
    endDot(`Out (${outs.length}): ${outs.map((r) => r.name + reason(r)).join(", ") || "nobody"}`),
    endDot(`Still to reply (${none.length}): ${none.map((r) => r.name).join(", ") || "nobody"}`)
  ];
  if (isGame && coach) {
    // Each side's game in a paired round has its own plan.
    const games = game ? [game] : group.games;
    const changed = games.map((g) => {
      const o = g.plan?.overrides || {};
      const names = rows.filter((r) => o[r.id] === "in" || o[r.id] === "out").map((r) => `${r.name} ${o[r.id]}`);
      return names.length ? `${games.length > 1 && g.side ? g.side + ": " : ""}${names.join(", ")}` : "";
    }).filter(Boolean);
    if (changed.length) lines.push(endDot(`Changed in the match-day planner (not replies): ${changed.join("; ")}`));
  }
  if (isGame && group.games.length > 1) lines.push("One reply covers both games this round.");
  if (coach && none.length) {
    const name = isGame ? `${roundLabel(f) ? roundLabel(f) + " " : ""}vs ${clip(f.opponent, 60) || "TBC"}` : clip(group.s.title, 60) || "Training";
    const time = isGame ? f.time : group.s.time;
    lines.push(`Reminder you could post: "${name}, ${fmtDay(group.dateISO, todayISO)}${time ? " " + speakTime(time) : ""}. Still need In or Out from ${listWords(none.map((r) => firstName(r.name)))}. Reply on the team page please."`);
  }
  return lines;
}

// ---- The season ------------------------------------------------------------------

export function statsLines(doc) {
  const s = computeStats({ ...doc, fixtures: (doc.fixtures || []).filter(Boolean), players: (doc.players || []).filter(Boolean) });
  const lines = [];
  if (!s.played) lines.push("No season results recorded yet.");
  else {
    lines.push(`Season (league games only): played ${s.played}, won ${s.w}, drew ${s.dr}, lost ${s.l}; goals ${s.gf} for, ${s.ga} against; ${s.pts} points.`);
    if (s.form.length > 1) lines.push(`Form, oldest to newest of the last ${s.form.length}: ${s.form.join(" ")}.`);
    const top = s.scorers.filter((p) => p.goals > 0).slice(0, 8);
    if (top.length) lines.push(`Season goals: ${top.map((p) => `${p.name} ${p.goals}`).join(", ")}.`);
    const assists = [...s.scorers].filter((p) => p.assists > 0).sort((a, b) => b.assists - a.assists).slice(0, 5);
    if (assists.length) lines.push(`Season assists: ${assists.map((p) => `${p.name} ${p.assists}`).join(", ")}.`);
  }
  const other = (doc.fixtures || []).filter((f) => f && f.status === "played" && f.us != null && f.them != null && !countsForSeason(doc, f));
  if (other.length) {
    const byComp = new Map();
    for (const f of other) { const k = competitionOf(f)?.name || "Carnival games"; byComp.set(k, [...(byComp.get(k) || []), f]); }
    for (const [name, fs] of byComp) {
      const w = fs.filter((f) => f.us > f.them).length, d = fs.filter((f) => f.us === f.them).length, l = fs.length - w - d;
      lines.push(`${name} (not in the season record): ${w} won, ${d} drawn, ${l} lost.`);
    }
  }
  // League games dated outside the season: not in its record, and said so.
  const outside = (doc.fixtures || []).filter((f) => f && f.status === "played" && f.us != null && f.them != null && countsForSeason(doc, f) && !inSeason(doc, f));
  if (outside.length) {
    const s = teamSeason(doc.team);
    lines.push(`Not in the season record (dated outside the season, ${fmtDay(s.startISO, "0000-01-01")} to ${fmtDay(s.endISO, "0000-01-01")}): ${outside.length} game${outside.length === 1 ? "" : "s"}, ${listWords(outside.slice(0, 4).map((f) => `vs ${clip(f.opponent || "TBC", 40)} ${fmtDay(f.dateISO, "0000-01-01")} ${f.us}–${f.them}`))}${outside.length > 4 ? " and more" : ""}.`);
  }
  return lines;
}

// One player, as the squad list and the player's screen show them. Goals are
// counted two ways, and said so: the season's (league) and all games
// (competitions and carnivals too), as the player's screen counts them.
export function playerLines(doc, p, { coach = false, own = false, include = [] } = {}) {
  const lines = [];
  const pos = { GK: "keeper", DEF: "defender", MID: "midfielder", FWD: "forward" }[p.position] || "";
  lines.push(endDot(`${playerFullName(p)}${Number(p.number) > 0 ? `, number ${p.number}` : ""}${pos ? `, ${pos}` : ""}${p.guest ? `, guest${p.fromISO || p.untilISO ? ` ${p.fromISO ? "from " + fmtDay(p.fromISO) : ""}${p.untilISO ? " until " + fmtDay(p.untilISO) : ""}` : ""}` : ""}`));
  const played = (doc.fixtures || []).filter((f) => f && f.status === "played");
  const count = (fs, key) => fs.reduce((n, f) => n + (f[key] || []).filter((x) => x.pid === p.id).reduce((a, x) => a + (Number(x.n) || 0), 0), 0);
  const season = played.filter((f) => countsForSeason(doc, f) && inSeason(doc, f));
  const g1 = count(season, "goals"), g2 = count(played, "goals"), a1 = count(season, "assists"), a2 = count(played, "assists");
  const inGoal = played.filter((f) => dutySlots(doc, f, "gk").some((k) => f[k] === p.id)).length;
  lines.push(`Goals: ${g1} this season (league)${g2 !== g1 ? `, ${g2} in all games incl. cups, carnivals and other seasons` : ""}. Assists: ${a1}${a2 !== a1 ? ` (${a2} in all games)` : ""}.${inGoal ? ` In goal for ${inGoal} game${inGoal === 1 ? "" : "s"}.` : ""}`);
  if (include.includes("contacts") && (coach || own)) {
    const g = (p.guardians || []).filter((x) => x && (x.name || x.mobile)).map((x) => `${clip(x.name, 40) || "Guardian"}${x.mobile ? " " + clip(x.mobile, 20) : ""}`);
    lines.push(g.length ? `Guardians: ${g.join("; ")}.` : "No guardian contacts recorded.");
  }
  if (include.includes("coach_notes") && coach && p.coach) {
    const r = p.coach.ratings || {};
    const rated = ["GK", "DEF", "MID", "FWD"].filter((k) => r[k] != null).map((k) => `${k} ${r[k]}/5`);
    if (rated.length) lines.push(`Coach ratings: ${rated.join(", ")}.`);
    if (p.coach.note) lines.push(`Coach's note: ${clip(p.coach.note, 400)}`);
  }
  return lines;
}

export function squadLines(doc, { todayISO }) {
  const ps = (doc.players || []).filter((p) => p && activeOn(p, todayISO));
  const later = (doc.players || []).filter((p) => p && !activeOn(p, todayISO));
  const name = (p) => `${p.name}${Number(p.number) > 0 ? ` (${p.number})` : ""}${p.guest ? " – guest" : ""}`;
  const lines = [`${ps.length} player${ps.length === 1 ? "" : "s"}: ${ps.map(name).join(", ") || "none yet"}.`];
  if (later.length) lines.push(`Guests outside their dates today: ${later.map((p) => p.name).join(", ")}.`);
  return lines;
}

export function staffLines(doc, { contacts = false } = {}) {
  const staff = (Array.isArray(doc?.team?.staff) ? doc.team.staff : []).filter((s) => s && (s.name || s.role));
  if (!staff.length) return [];
  return [`Staff: ${staff.map((s) => `${clip(s.name, 40) || "?"}${s.role ? ` (${clip(s.role, 30)})` : ""}${contacts && s.mobile ? " " + clip(s.mobile, 20) : ""}`).join("; ")}.`];
}

// Training pattern: "Training Tuesdays 5:30–6:30pm at Oxley Common".
export function trainingPattern(doc) {
  const names = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
  return (doc.sessions || []).filter((s) => s && s.recur === "weekly").map((s) =>
    `${clip(s.title, 40) || "Training"} ${names[s.weekday ?? 2]} ${speakWindow(s.time, s.endTime)}${s.location ? ` at ${clip(s.location, 60)}` : ""}${s.untilISO ? ` until ${fmtDay(s.untilISO)}` : ""}`);
}

export { clip, firstName, gameRef, groundOf };
