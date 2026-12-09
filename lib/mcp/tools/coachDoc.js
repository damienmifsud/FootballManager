// A coach's changes to the team's own records: games (adding one, changing
// or cancelling one, recording its result), players (adding one, changing
// a name, number or position) and the team's details (division, WhatsApp
// link). The site saves these as the whole team document (/api/data, as the
// dashboard does), so each one, under the team's lock, reads the document
// afresh, changes only what was asked, and saves it with the number it read
// (lib/saveGuard.js): a dashboard page left open from before can't then undo
// it, and if a page saves at the very same moment, it reads again and tries
// once more. The route decides, as for a browser: a coach hat on the team.
//
// Every change is read back first, with what it changes from and to, and
// saves only when the same call comes back with the code it gave
// (lib/mcp/tools/coach.js readBackOrSave). A game is named by its ref
// (game:<id>) or in words; words that could be two games are a question.
// What changes who can sign in (an email on a player or the staff), and
// deleting anything, are not here: those are done on the site.
import crypto from "node:crypto";
import * as z from "zod";
import { ToolError, routeProblem } from "@/lib/mcp/errors";
import { findEvent, gameName, gameRef } from "@/lib/mcp/refs";
import { quote, listWords, endDot } from "@/lib/mcp/views";
import { fmtDay, speakTime, isISODate } from "@/lib/mcp/when";
import { playerFullName, activeOn } from "@/lib/dashboardData";
import { changedKeys } from "@/lib/protect";
import { teamSeason } from "@/lib/teamSetup";
import { WRITE, COACH, team, confirm, readBackOrSave, coachOn, named, onePlayer, seen } from "@/lib/mcp/tools/coach";

// A whole number in a range, refused with words a person can be told (the
// model is sent them as the tool's error, and should not pick another number
// for them): "Shirt numbers go from 0 to 99." Never moved into range.
export const whole = (lo, hi, what) => z.number().int(`${what} must be a whole number.`).min(lo, `${what} go${/s$/.test(what) ? "" : "es"} from ${lo} to ${hi}.`).max(hi, `${what} go${/s$/.test(what) ? "" : "es"} from ${lo} to ${hi}.`);

const uid = () => crypto.randomBytes(5).toString("hex").slice(0, 7);
const POSITIONS = ["GK", "DEF", "MID", "FWD"];

// The team's document read afresh, changed by `apply`, and saved with the
// number it was read at. Retried once if a page saved in between. Returns
// the saved document.
export async function saveDoc(ctx, choice, apply) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const got = await ctx.route("data", { team: choice.slug, as: "coach" });
    if (!got.ok) throw new ToolError(routeProblem(got, "see that team"));
    const doc = got.data;
    if (!doc || typeof doc !== "object") throw new ToolError(`${choice.teamName} isn't set up yet. A coach needs to open it on the site first.`);
    const next = apply(doc);
    const body = {
      ...next,
      docChanged: changedKeys(doc, next),
      teamChanged: changedKeys(doc.team, next.team),
      _page: "mcp-" + crypto.randomBytes(6).toString("hex"),
      ...(Number.isInteger(doc._rev) ? { _rev: doc._rev } : {})
    };
    const res = await ctx.route("data", { team: choice.slug, as: "coach", method: "POST", body });
    if (res.status === 412 && attempt === 0) continue;
    if (res.status === 412) throw new ToolError("The team was being changed on the site at that moment, so nothing was saved. Try again.");
    if (!res.ok) throw new ToolError(routeProblem(res, "change the team"));
    ctx.forget(choice.slug, "coach");
    return next;
  }
}

// "8:30", "08:30", "8.30am", "6pm" as "HH:MM", or null.
export function readTime(text) {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i.exec(String(text || ""));
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const half = (m[3] || "").toLowerCase().replace(/\./g, "");
  if (!m[2] && !half) return null;
  if (half) { if (h < 1 || h > 12) return null; h = (h % 12) + (half === "pm" ? 12 : 0); }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const when = (f, todayISO) => `${fmtDay(f.dateISO, todayISO)}${f.time ? `, ${speakTime(f.time)}` : ""}`;
const side = (h) => (h === "A" ? "away" : "home");

// One game from a ref or words, or a question.
function oneGame(ctx, doc, text) {
  const said = String(text || "").trim();
  if (!said) throw new ToolError("Which game? Name it (\"Saturday's game\", \"Round 9\") or send its ref.");
  const ref = /^game:\s*([A-Za-z0-9_-]+)$/i.exec(said);
  if (ref) {
    const f = (doc.fixtures || []).find((x) => x.id === ref[1]);
    if (!f) throw new ToolError("There's no game with that ref on the team's schedule.");
    return f;
  }
  const hit = findEvent(doc, { event: said }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM, kinds: ["game"] });
  if (hit?.error) throw new ToolError(hit.error);
  const games = hit?.game ? [hit.game] : hit?.group?.kind === "game" ? hit.group.games : [];
  if (games.length === 1) return games[0];
  if (!games.length) throw new ToolError(`${quote(said, 60)} isn't a game on the team's schedule.`);
  throw new ToolError(`${quote(said, 60)} could be ${games.map((f) => `${gameName(doc, hit.group, f, ctx.todayISO)} (ref ${gameRef(f)})`).join(" or ")}. Which one?`);
}
const gameWords = (doc, f, todayISO) => `${gameName(doc, { kind: "game", dateISO: f.dateISO, games: [f] }, f, todayISO)} (${gameRef(f)})`;

// Goals or assists as [{ pid, n }], from [{ player, count }].
function tally(doc, list, what) {
  const out = new Map();
  for (const x of list || []) {
    const p = onePlayer(doc, x.player);
    out.set(p.id, (out.get(p.id) || 0) + x.count);
  }
  return [...out].filter(([, n]) => n > 0).map(([pid, n]) => ({ pid, n }));
}
const tallyWords = (doc, list) => (list.length ? listWords(list.map(({ pid, n }) => {
  const p = (doc.players || []).find((x) => x.id === pid);
  return `${p ? playerFullName(p) || p.name : "a player who has left"}${n > 1 ? ` ${n}` : ""}`;
})) : "none");
const sameTally = (a, b) => JSON.stringify([...(a || [])].map((x) => `${x.pid}:${x.n}`).sort()) === JSON.stringify([...(b || [])].map((x) => `${x.pid}:${x.n}`).sort());

const count = z.array(z.object({ player: z.string().max(80), count: whole(1, 20, "Counts of goals or assists") })).max(30);
const SCHEDULE = ["date", "time", "opponent", "venue", "home_away"];

export const COACH_DOC_TOOLS = [
  {
    name: "add_game",
    title: "Add a game",
    description: "A coach adds a game the league's draw doesn't bring in (a friendly, a cup game): date (YYYY-MM-DD), kick-off time, opponent, home or away, and optionally the venue, round and a note. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: { ...WRITE, idempotentHint: false },
    input: {
      date: z.string().max(10).describe("YYYY-MM-DD."),
      time: z.string().max(10).describe("Kick-off, like 08:30 or 6:15pm."),
      opponent: z.string().max(80),
      home_away: z.enum(["home", "away"]),
      venue: z.string().max(120).optional(),
      round: whole(1, 60, "Round numbers").optional(),
      notes: z.string().max(500).optional(),
      confirm, team
    },
    async run(a, ctx) {
      if (!isISODate(a.date)) throw new ToolError("The date must be a date like 2027-01-09.");
      const time = readTime(a.time);
      if (!time) throw new ToolError(`${quote(a.time, 20)} isn't a time. Send it like 08:30 or 6:15pm.`);
      const opponent = String(a.opponent || "").trim();
      if (!opponent) throw new ToolError("Who is the game against?");
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const game = { round: a.round ?? null, dateISO: a.date, time, opponent, venue: String(a.venue || "").trim(), homeAway: a.home_away === "away" ? "A" : "H", notes: String(a.notes || "").trim() };
      const sameDay = (doc.fixtures || []).filter((f) => f.dateISO === a.date && f.status !== "cancelled");
      const warn = sameDay.length ? ` The team already has ${listWords(sameDay.map((f) => gameWords(doc, f, ctx.todayISO)))} that day; check this isn't the same game.` : "";
      const past = a.date < ctx.todayISO ? " That day has passed." : "";
      // A game dated outside the team's season isn't in its record.
      const season = teamSeason(doc.team, ctx.todayISO);
      const outside = a.date < season.startISO || a.date > season.endISO
        ? ` That day is outside the team's season (${fmtDay(season.startISO, "0000-01-01")} to ${fmtDay(season.endISO, "0000-01-01")}), so its result won't count in the season record.`
        : "";
      const what = `${game.round ? `Round ${game.round} ` : ""}vs ${opponent}, ${fmtDay(a.date, ctx.todayISO)}, ${speakTime(time)}, ${side(game.homeAway)}${game.venue ? `, at ${game.venue}` : ""}${game.notes ? `, note ${quote(game.notes, 120)}` : ""}`;
      return readBackOrSave(ctx, {
        sent: a.confirm, tool: "add_game", choice,
        change: { game, sameDay: sameDay.map((f) => f.id) },
        readBack: `a new game: ${what}.${past}${outside}${warn}`,
        async save() {
          const f = { id: uid(), ...game, status: "upcoming", us: null, them: null, fruit: "", gk: "", goals: [], assists: [], video: "", chapters: [], manual: true };
          await saveDoc(ctx, choice, (d) => ({ ...d, fixtures: [...(d.fixtures || []), f], isSample: false }));
          return { text: `Saved. Added ${what} (${gameRef(f)}).`, audit: `added game ${f.id}` };
        }
      });
    }
  },

  {
    name: "update_game",
    title: "Change or cancel a game",
    description: "A coach changes one game: date (YYYY-MM-DD), kick-off time, opponent, venue, home or away (only for games not from the league's draw, which a sync would put back), the kit for this game, its note, or cancels it (status cancelled) or puts a cancelled game back (status upcoming). Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      game: z.string().max(80).describe("The game's ref (game:f1) or words: \"Saturday's game\", \"Round 9\"."),
      date: z.string().max(10).optional(),
      time: z.string().max(10).optional(),
      opponent: z.string().max(80).optional(),
      venue: z.string().max(120).optional(),
      home_away: z.enum(["home", "away"]).optional(),
      kit: z.enum(["home", "away", "usual"]).optional().describe("The kit for this game: home, away, or the team's usual."),
      notes: z.string().max(500).optional().describe("The game's note (\"\" clears it)."),
      status: z.enum(["upcoming", "cancelled"]).optional(),
      confirm, team
    },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const f = oneGame(ctx, doc, a.game);
      if (f.squadiId && SCHEDULE.some((k) => a[k] !== undefined)) {
        throw new ToolError(`${gameWords(doc, f, ctx.todayISO)} comes from the league's draw, so its day, time, opponent, venue and home or away follow the draw: a sync would put them back. The kit, the note, and cancelling can be changed.`);
      }
      const patch = {}, lines = [];
      const set = (key, value, words) => { if ((f[key] ?? "") !== value) { patch[key] = value; lines.push(words); } };
      if (a.date !== undefined) {
        if (!isISODate(a.date)) throw new ToolError("The date must be a date like 2027-01-09.");
        set("dateISO", a.date, `the day ${fmtDay(f.dateISO, ctx.todayISO)} to ${fmtDay(a.date, ctx.todayISO)}`);
      }
      if (a.time !== undefined) {
        const t = readTime(a.time);
        if (!t) throw new ToolError(`${quote(a.time, 20)} isn't a time. Send it like 08:30 or 6:15pm.`);
        set("time", t, `kick-off ${f.time ? speakTime(f.time) : "not set"} to ${speakTime(t)}`);
      }
      if (a.opponent !== undefined) {
        const o = String(a.opponent).trim();
        if (!o) throw new ToolError("The opponent can't be blank.");
        set("opponent", o, `the opponent ${f.opponent || "TBC"} to ${o}`);
      }
      if (a.venue !== undefined) set("venue", String(a.venue).trim(), `the venue ${f.venue ? quote(f.venue, 80) : "not set"} to ${String(a.venue).trim() ? quote(String(a.venue).trim(), 80) : "not set"}`);
      if (a.home_away !== undefined) set("homeAway", a.home_away === "away" ? "A" : "H", `${side(f.homeAway)} to ${a.home_away}`);
      if (a.kit !== undefined) {
        const strip = a.kit === "home" ? "Red" : a.kit === "away" ? "Blue" : "";
        const now = f.strip === "Red" || f.strip === "Blue" ? f.strip : "";
        const word = (s) => (s === "Red" ? "the home kit" : s === "Blue" ? "the away kit" : "the team's usual kit");
        if (now !== strip) { patch.strip = strip; lines.push(`the kit for this game ${word(now)} to ${word(strip)}`); }
      }
      if (a.notes !== undefined) set("notes", String(a.notes).trim(), String(a.notes).trim() ? `the note to ${quote(String(a.notes).trim(), 200)}` : "the note cleared");
      if (a.status !== undefined && a.status !== (f.status === "cancelled" ? "cancelled" : "upcoming")) {
        if (a.status === "upcoming" && f.status === "played") throw new ToolError("That game has been played. Change its result with record_result.");
        patch.status = a.status;
        if (a.status === "cancelled") { patch.us = null; patch.them = null; lines.push("cancelled (families see it's off)"); } else lines.push("back on (not cancelled)");
      }
      if (!lines.length) return `${gameWords(doc, f, ctx.todayISO)} is already like that. Nothing to save.`;
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, f[k] ?? null]));
      return readBackOrSave(ctx, {
        sent: a.confirm, tool: "update_game", choice,
        change: { game: f.id, patch, before, seen: seen(f) },
        readBack: endDot(`${gameWords(doc, f, ctx.todayISO)}: ${lines.join("; ")}`),
        async save() {
          await saveDoc(ctx, choice, (d) => {
            if (!(d.fixtures || []).some((x) => x.id === f.id)) throw new ToolError("That game isn't on the team's schedule any more. Nothing was saved.");
            return { ...d, fixtures: d.fixtures.map((x) => {
              if (x.id !== f.id) return x;
              const out = { ...x, ...patch };
              if (patch.strip === "") delete out.strip;
              return out;
            }) };
          });
          return { text: endDot(`Saved. ${gameWords(doc, f, ctx.todayISO)}: ${lines.join("; ")}`), audit: `changed game ${f.id}: ${Object.keys(patch).join(", ")}` };
        }
      });
    }
  },

  {
    name: "record_result",
    title: "Record a game's result",
    description: "A coach records a played game's score (ours and theirs), and optionally who scored and who assisted (each player with a count; the lists sent replace the game's), and a match report. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      game: z.string().max(80).describe("The game's ref (game:f1) or words: \"last game\", \"Saturday's game\"."),
      us: whole(0, 99, "Scores"),
      them: whole(0, 99, "Scores"),
      scorers: count.optional().describe("Who scored, each with how many."),
      assists: count.optional().describe("Who assisted, each with how many."),
      report: z.string().max(4000).optional(),
      confirm, team
    },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const f = oneGame(ctx, doc, a.game);
      if (f.status === "cancelled") throw new ToolError(`${gameWords(doc, f, ctx.todayISO)} was cancelled. Put it back on with update_game first, if it was played after all.`);
      if (isISODate(f.dateISO) && f.dateISO > ctx.todayISO) throw new ToolError(`${gameWords(doc, f, ctx.todayISO)} hasn't been played yet.`);
      const goals = a.scorers ? tally(doc, a.scorers, "goals") : f.goals || [];
      const assists = a.assists ? tally(doc, a.assists, "assists") : f.assists || [];
      const scored = goals.reduce((n, x) => n + x.n, 0);
      if (scored > a.us) throw new ToolError(`That's ${scored} goals by players, more than the ${a.us} we scored.`);
      const away = (doc.players || []).filter((p) => [...goals, ...assists].some((x) => x.pid === p.id) && !activeOn(p, f.dateISO));
      const lines = [];
      const had = f.us != null && f.them != null ? `${f.us}–${f.them}` : "no score";
      if (f.us !== a.us || f.them !== a.them || f.status !== "played") lines.push(`the score ${had} to ${a.us}–${a.them}${f.status !== "played" ? " (marked played)" : ""}`);
      if (a.scorers && !sameTally(goals, f.goals)) lines.push(`scorers ${tallyWords(doc, f.goals || [])} to ${tallyWords(doc, goals)}`);
      if (a.assists && !sameTally(assists, f.assists)) lines.push(`assists ${tallyWords(doc, f.assists || [])} to ${tallyWords(doc, assists)}`);
      const report = a.report === undefined ? undefined : String(a.report).trim();
      if (report !== undefined && report !== String(f.report || "").trim()) lines.push(report ? `the match report set (${report.length} characters)` : "the match report cleared");
      if (!lines.length) return `${gameWords(doc, f, ctx.todayISO)} already has that result. Nothing to save.`;
      const note = away.length ? ` Note: ${listWords(away.map((p) => playerFullName(p) || p.name))} ${away.length === 1 ? "isn't" : "aren't"} on the team for that day.` : "";
      const patch = { status: "played", us: a.us, them: a.them, ...(a.scorers ? { goals } : {}), ...(a.assists ? { assists } : {}), ...(report !== undefined ? { report } : {}) };
      return readBackOrSave(ctx, {
        sent: a.confirm, tool: "record_result", choice,
        change: { game: f.id, patch, seen: seen(f), before: { status: f.status, us: f.us ?? null, them: f.them ?? null, goals: f.goals || [], assists: f.assists || [], report: f.report || "" } },
        readBack: endDot(`${gameWords(doc, f, ctx.todayISO)}: ${lines.join("; ")}`) + note,
        async save() {
          await saveDoc(ctx, choice, (d) => {
            if (!(d.fixtures || []).some((x) => x.id === f.id)) throw new ToolError("That game isn't on the team's schedule any more. Nothing was saved.");
            return { ...d, fixtures: d.fixtures.map((x) => (x.id === f.id ? { ...x, ...patch } : x)) };
          });
          return { text: endDot(`Saved. ${gameWords(doc, f, ctx.todayISO)}: ${lines.join("; ")}`), audit: `result for ${f.id}: ${a.us}-${a.them}` };
        }
      });
    }
  },

  {
    name: "add_player",
    title: "Add a player",
    description: "A coach adds a player to the squad: first name, and optionally surname, shirt number and position (GK, DEF, MID, FWD). Parents' emails, which let a family sign in, are added on the site. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: { ...WRITE, idempotentHint: false },
    input: {
      name: z.string().max(60),
      surname: z.string().max(60).optional(),
      number: whole(0, 99, "Shirt numbers").optional(),
      position: z.enum(["GK", "DEF", "MID", "FWD"]).optional(),
      confirm, team
    },
    async run(a, ctx) {
      const name = String(a.name || "").trim(), surname = String(a.surname || "").trim();
      if (!name) throw new ToolError("What's the player's name?");
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const player = { name, ...(surname ? { surname } : {}), number: a.number || 0, position: a.position || "MID", guardians: [], parentName: "", parentContact: "", parentEmails: [] };
      const full = playerFullName(player) || name;
      const fold = (s) => String(s || "").toLowerCase().trim();
      const same = (doc.players || []).filter((p) => fold(playerFullName(p) || p.name) === fold(full));
      const shirt = a.number ? (doc.players || []).filter((p) => Number(p.number) === a.number) : [];
      const warns = [
        same.length ? `The squad already has ${listWords(same.map(named))}; check this isn't the same child.` : "",
        shirt.length ? `#${a.number} is already ${listWords(shirt.map((p) => playerFullName(p) || p.name))}'s.` : ""
      ].filter(Boolean).join(" ");
      const what = `${full}${a.number ? ` #${a.number}` : ""}, ${player.position}`;
      return readBackOrSave(ctx, {
        sent: a.confirm, tool: "add_player", choice,
        change: { player, same: same.map((p) => p.id), shirt: shirt.map((p) => p.id) },
        readBack: `a new player: ${what}.${warns ? " " + warns : ""}`,
        async save() {
          const p = { id: uid(), ...player };
          await saveDoc(ctx, choice, (d) => ({ ...d, players: [...(d.players || []), p], isSample: false }));
          return { text: `Saved. Added ${what} (player:${p.id}). A parent's email, so the family can sign in, is added on the site.`, audit: `added player ${p.id}` };
        }
      });
    }
  },

  {
    name: "update_player",
    title: "Change a player's details",
    description: "A coach changes a player's first name, surname, shirt number or position (GK, DEF, MID, FWD). Emails, which decide who can sign in, are changed on the site. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      player: z.string().max(80).describe("The player: name, \"#7\", or a ref like player:p1."),
      name: z.string().max(60).optional(),
      surname: z.string().max(60).optional().describe("\"\" clears it."),
      number: whole(0, 99, "Shirt numbers").optional().describe("0 for none."),
      position: z.enum(["GK", "DEF", "MID", "FWD"]).optional(),
      confirm, team
    },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const p = onePlayer(doc, a.player);
      const patch = {}, lines = [];
      if (a.name !== undefined) {
        const n = String(a.name).trim();
        if (!n) throw new ToolError("The first name can't be blank.");
        if (n !== p.name) { patch.name = n; lines.push(`first name ${p.name} to ${n}`); }
      }
      if (a.surname !== undefined && String(a.surname).trim() !== String(p.surname || "")) {
        patch.surname = String(a.surname).trim();
        lines.push(patch.surname ? `surname ${p.surname || "not set"} to ${patch.surname}` : "surname cleared");
      }
      if (a.number !== undefined && a.number !== (Number(p.number) || 0)) {
        const shirt = (doc.players || []).filter((q) => q.id !== p.id && a.number && Number(q.number) === a.number);
        patch.number = a.number;
        lines.push(`number ${Number(p.number) || "none"} to ${a.number || "none"}${shirt.length ? ` (#${a.number} is also ${listWords(shirt.map((q) => playerFullName(q) || q.name))}'s)` : ""}`);
      }
      if (a.position !== undefined && a.position !== p.position) { patch.position = a.position; lines.push(`position ${p.position || "not set"} to ${a.position}`); }
      if (!lines.length) return `${named(p)} is already like that. Nothing to save.`;
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, p[k] ?? null]));
      return readBackOrSave(ctx, {
        sent: a.confirm, tool: "update_player", choice,
        change: { player: p.id, patch, before, seen: seen(p) },
        readBack: endDot(`${named(p)}: ${lines.join("; ")}`),
        async save() {
          await saveDoc(ctx, choice, (d) => {
            if (!(d.players || []).some((x) => x.id === p.id)) throw new ToolError("That player isn't on the team any more. Nothing was saved.");
            return { ...d, players: d.players.map((x) => {
              if (x.id !== p.id) return x;
              const out = { ...x, ...patch };
              if (patch.surname === "") delete out.surname;
              return out;
            }) };
          });
          return { text: endDot(`Saved. ${named(p)}: ${lines.join("; ")}`), audit: `changed player ${p.id}: ${Object.keys(patch).join(", ")}` };
        }
      });
    }
  },

  {
    name: "update_team_details",
    title: "Change the team's details",
    description: "A coach changes the team's division or its WhatsApp group link (a https://chat.whatsapp.com/ link; \"\" clears it). Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      division: z.string().max(80).optional(),
      whatsapp: z.string().max(200).optional(),
      confirm, team
    },
    async run(a, ctx) {
      if (a.division === undefined && a.whatsapp === undefined) throw new ToolError("Say what to change: the division or the WhatsApp link.");
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const t = doc.team || {};
      const patch = {}, lines = [];
      if (a.division !== undefined && String(a.division).trim() !== String(t.division || "")) {
        patch.division = String(a.division).trim();
        lines.push(`the division ${t.division ? quote(t.division, 80) : "not set"} to ${patch.division ? quote(patch.division, 80) : "not set"}`);
      }
      if (a.whatsapp !== undefined) {
        const link = String(a.whatsapp).trim();
        if (link && !/^https:\/\/(chat\.whatsapp\.com|wa\.me)\/[A-Za-z0-9_-]+\/?$/.test(link)) throw new ToolError("That isn't a WhatsApp group link. It looks like https://chat.whatsapp.com/ and a code.");
        if (link !== String(t.whatsapp || "")) { patch.whatsapp = link; lines.push(link ? `the WhatsApp link ${t.whatsapp ? "changed " : ""}to ${link}` : "the WhatsApp link cleared"); }
      }
      if (!lines.length) return "The team's details are already like that. Nothing to save.";
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, t[k] ?? null]));
      return readBackOrSave(ctx, {
        sent: a.confirm, tool: "update_team_details", choice,
        change: { patch, before },
        readBack: endDot(lines.join("; ")),
        async save() {
          await saveDoc(ctx, choice, (d) => ({ ...d, team: { ...(d.team || {}), ...patch } }));
          return { text: endDot(`Saved: ${lines.join("; ")}`), audit: `team details: ${Object.keys(patch).join(", ")}` };
        }
      });
    }
  }
];
