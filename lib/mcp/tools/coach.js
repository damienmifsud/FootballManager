// A coach's changes that the site saves one at a time, each through its own
// narrow route: a player's ratings and note (/api/player-coach), who is in a
// competition's squad (/api/competition-squad), the team's settings
// (/api/team-settings: what parents see, the match format, the season and
// the usual kit), the league page's draw link (/api/league), and fetching
// the fixtures again (/api/sync). The route decides, as for a browser; a
// coach hat is needed on the team.
//
// Every change is read back before it is saved, with what it changes from
// and to: the call without `confirm` saves nothing and answers with a code;
// the same call with that code saves exactly what was read back. The code is
// made from the change and from what it changes (lib below: confirmCode), so
// if the details sent differ, or the team's own values have moved on since
// (another coach saved meanwhile), it no longer matches and the change is
// read back again instead of being saved. A name that could be two players
// or two competitions is a question, never a guess. Syncing changes nothing
// a coach entered, and runs at once.
import crypto from "node:crypto";
import * as z from "zod";
import { ToolError, routeProblem } from "@/lib/mcp/errors";
import { findPlayers, fold } from "@/lib/mcp/refs";
import { quote, listWords, endDot } from "@/lib/mcp/views";
import { fmtDay } from "@/lib/mcp/when";
import { playerFullName } from "@/lib/dashboardData";
import { PARENTS_SEE_LABELS, teamParentsSee, sanitizeMatchFormat, formationFits, sanitizeSeason, sanitizeCoachFields } from "@/lib/teamSetup";
import { defaultFormatForAgeGroup } from "@/lib/planner";
import { applySquadChanges } from "@/lib/competitions";
import { sanitizeLeagueSetup } from "@/lib/leagueSetup";

export const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const COACH = ["coach"];
export const team = z.string().max(80).optional().describe("Team name or part of it. Leave out for the coach's own team.");
export const confirm = z.string().max(20).optional().describe("Leave out the first time: the change is read back with a code. Send the code, with exactly the same details, only after the coach has said yes to that read-back.");

// The code that ties a save to the read-back the coach agreed to: the
// connection, the tool, the team, the change with what it changes from (and
// the game or player as it was read: seen below), and the quarter hour it was
// given in. It works for that quarter hour and the next, so a read-back left
// unanswered can't be said yes to much later.
export const CODE_WINDOW_MS = 15 * 60 * 1000;
export function confirmCode(ctx, tool, slug, change, window = Math.floor((ctx.now ?? Date.now()) / CODE_WINDOW_MS)) {
  const h = crypto.createHash("sha256").update(JSON.stringify([ctx.grant?.id || "", tool, slug, change, window])).digest("hex");
  return h.slice(0, 8);
}

// A game or player as a read-back describes it, for its code: everything but
// what changes without anyone touching its details (replies, duties, plans,
// the match record, ratings). If anything else about it changes after the
// read-back (another coach moves the game, renames the player), the code no
// longer matches and the change is read back again.
export function seen(x) {
  if (!x || typeof x !== "object") return x ?? null;
  const { availability, plan, record, fruit, gk, gk2, gk3, gk4, jersey, dutyMoved, coach, ...rest } = x;
  return rest;
}

// Saves when the code matches; otherwise the read-back, with a word on why
// a code that was sent didn't match. `save` runs under the team's lock.
export async function readBackOrSave(ctx, { tool, choice, change, readBack, save, sent }) {
  const code = confirmCode(ctx, tool, choice.slug, change);
  const now = Math.floor((ctx.now ?? Date.now()) / CODE_WINDOW_MS);
  if (sent && [code, confirmCode(ctx, tool, choice.slug, change, now - 1)].includes(String(sent).trim())) {
    const done = await ctx.write(choice.slug, save);
    await ctx.audit(choice.slug, done.audit || done.text);
    return done.text;
  }
  const stale = sent ? "That code doesn't match the change as it stands now (the details differ, the team has changed since, or the code is over 15 minutes old), so nothing was saved. " : "";
  // An error result, as every read-back is, so it is never taken for done.
  throw new ToolError(`${stale}Not saved yet. On ${choice.teamName}: ${readBack} Read this back to the coach. If they say yes, call ${tool} again with exactly the same details and confirm "${code}". If not, ask what they want instead.`);
}

export const coachOn = (ctx, teamArg) => ctx.pick({ team: teamArg, roles: COACH });
export const named = (p) => `${playerFullName(p) || p.name} (player:${p.id})`;

export function onePlayer(doc, text) {
  const r = findPlayers(doc.players, text, { own: [], selfIds: [] });
  if (r.error) throw new ToolError(r.error);
  if (r.players.length !== 1) throw new ToolError(`${quote(text, 80)} names ${r.players.length} players (${listWords(r.players.map(named))}). Name one at a time.`);
  return r.players[0];
}

const RATING_KEYS = [["GK", "gk"], ["DEF", "def"], ["MID", "mid"], ["FWD", "fwd"]];
const rating = z.number().int("Ratings must be a whole number.").min(0, "Ratings go from 0 to 5.").max(5, "Ratings go from 0 to 5.").optional();
const rated = (v) => (v === null || v === undefined ? "none" : String(v));

// The competition a name means, from the team's own list.
function oneCompetition(comps, text) {
  const said = fold(text);
  if (!said) throw new ToolError(`Which competition? ${comps.map((c) => c.name).join("; ")}.`);
  const exact = comps.filter((c) => c.id === text || fold(c.name) === said);
  const hits = exact.length ? exact : comps.filter((c) => said.split(" ").every((w) => ` ${fold(c.name)} `.includes(` ${w}`)));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new ToolError(`This team has no competition called ${quote(text, 60)}. Its competitions: ${comps.map((c) => c.name).join("; ") || "none"}.`);
  throw new ToolError(`${quote(text, 60)} could be ${listWords(hits.map((c) => `${c.name} (competition:${c.id})`))}. Which one?`);
}

const squadWords = (doc, ids) => (ids === null ? "everyone on the team" : `${ids.length} player${ids.length === 1 ? "" : "s"}: ${listWords(ids.map((id) => (doc.players || []).find((p) => p.id === id)).filter(Boolean).map((p) => playerFullName(p) || p.name))}`);

const SEE_ARGS = {
  plan_before_kickoff: "planBeforeKickoff",
  live_score: "liveScore",
  live_lineup: "liveLineup",
  own_child_minutes: "ownChildMinutes",
  everyone_minutes: "everyoneMinutes"
};
const FORMAT_ARGS = { game_length: "gameLength", periods: "periods", players_on_field: "playersOnField", has_gk: "hasGK", sub_interval: "subInterval", formation: "formation" };
const FORMAT_WORDS = { gameLength: "game length (minutes)", periods: "periods", playersOnField: "players on the field", hasGK: "a goalkeeper", subInterval: "minutes between subs", formation: "formation" };
const yesNo = (v) => (v ? "yes" : "no");
const KIT_STRIP = { home: "Red", away: "Blue" };
const STRIP_WORDS = { Red: "the home kit", Blue: "the away kit", "": "not set" };

export const COACH_TOOLS = [
  {
    name: "rate_player",
    title: "Rate a player",
    description: "A coach sets one player's position ratings (GK, DEF, MID, FWD, each 0 to 5; clear takes ratings off) and/or their private coach note (only coaches see it; \"\" clears it). Ratings not sent stay as they are. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      player: z.string().max(80).describe("The player: name, \"#7\", or a ref like player:p1."),
      ratings: z.object({ gk: rating, def: rating, mid: rating, fwd: rating }).optional(),
      clear: z.array(z.enum(["gk", "def", "mid", "fwd"])).max(4).optional().describe("Ratings to take off (not rated)."),
      note: z.string().max(400).optional(),
      confirm, team
    },
    async run(a, ctx) {
      if (!a.ratings && !(a.clear || []).length && a.note === undefined) throw new ToolError("Say which ratings to set or clear, or the note.");
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const p = onePlayer(doc, a.player);
      const before = sanitizeCoachFields(p.coach || {});
      const ratings = { ...before.ratings };
      for (const [key, arg] of RATING_KEYS) {
        if ((a.clear || []).includes(arg)) ratings[key] = null;
        else if (a.ratings && a.ratings[arg] !== undefined) ratings[key] = a.ratings[arg];
      }
      const note = a.note === undefined ? before.note : String(a.note).trim().slice(0, 400);
      const lines = RATING_KEYS.filter(([key]) => ratings[key] !== before.ratings[key]).map(([key]) => `${key} rating from ${rated(before.ratings[key])} to ${rated(ratings[key])}`);
      if (note !== before.note) lines.push(note ? `note ${before.note ? `changed from ${quote(before.note, 120)} ` : ""}to ${quote(note, 400)}` : "note cleared");
      if (!lines.length) {
        // Said of what was asked about only: "already has GK 2", never a
        // note that wasn't mentioned.
        const asked = RATING_KEYS.filter(([key, arg]) => (a.clear || []).includes(arg) || a.ratings?.[arg] !== undefined).map(([key]) => `${key} ${rated(ratings[key])}`);
        const has = [...asked, ...(a.note !== undefined ? [note ? "that note" : "no note"] : [])];
        return `${named(p)} already has ${listWords(has)}. Nothing to save.`;
      }
      return readBackOrSave(ctx, {
        sent: a.confirm,
        tool: "rate_player", choice,
        change: { player: p.id, ratings, note, before, seen: seen(p) },
        readBack: endDot(`${named(p)}: ${lines.join("; ")}`),
        async save() {
          const res = await ctx.route("playerCoach", { team: choice.slug, as: "coach", method: "POST", body: { playerId: p.id, ratings, note } });
          if (!res.ok) throw new ToolError(routeProblem(res, "rate players"));
          return { text: endDot(`Saved. ${named(p)}: ${lines.join("; ")}`), audit: `rated ${p.id}` };
        }
      });
    }
  },

  {
    name: "set_competition_squad",
    title: "Pick a competition's squad",
    description: "A coach picks who is in one of the team's competitions (a tournament or another league): only those players are asked to reply and counted for its games. Add or remove players, or set it back to everyone. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      competition: z.string().max(100).describe("The competition's name, or a ref like competition:c1."),
      everyone: z.boolean().optional().describe("true: the whole team is in it (clears the pick)."),
      add: z.array(z.string().max(80)).max(40).optional().describe("Players to put in."),
      remove: z.array(z.string().max(80)).max(40).optional().describe("Players to take out."),
      confirm, team
    },
    async run(a, ctx) {
      if (!a.everyone && !(a.add || []).length && !(a.remove || []).length) throw new ToolError("Say who to add or remove, or everyone: true.");
      if (a.everyone && ((a.add || []).length || (a.remove || []).length)) throw new ToolError("Send everyone: true on its own, or players to add and remove, not both.");
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const got = await ctx.route("competitionSquad", { team: choice.slug, as: "coach" });
      if (!got.ok) throw new ToolError(routeProblem(got, "see the competitions"));
      const comps = got.data?.competitions || [];
      if (!comps.length) throw new ToolError("This team has no competitions besides its season, so there's no squad to pick.");
      const comp = oneCompetition(comps, String(a.competition || "").trim().replace(/^competition:\s*/i, ""));
      const changes = a.everyone ? [{ everyone: true }] : [
        ...(a.add || []).map((t) => ({ player: onePlayer(doc, t).id, in: true })),
        ...(a.remove || []).map((t) => ({ player: onePlayer(doc, t).id, in: false }))
      ];
      // From the entry as stored, as the route works it out: a stored list
      // naming nobody still on the team reads as everyone, but a player
      // switched in starts it again (lib/competitions.js applySquadChanges).
      const squads = doc.competitionSquads && typeof doc.competitionSquads === "object" ? doc.competitionSquads : {};
      const stored = Object.hasOwn(squads, comp.id) ? squads[comp.id] : undefined;
      const before = comp.playerIds;
      const { playerIds: after, stale } = applySquadChanges(stored, changes, doc.players);
      if (stale) throw new ToolError("None of those players is on the team any more. Check the squad on the site.");
      if (JSON.stringify(after) === JSON.stringify(before)) return `${comp.name}'s squad is already ${squadWords(doc, before)}. Nothing to save.`;
      return readBackOrSave(ctx, {
        sent: a.confirm,
        tool: "set_competition_squad", choice,
        change: { comp: comp.id, changes, stored: stored ?? null, before },
        readBack: endDot(`${comp.name}'s squad changes from ${squadWords(doc, before)} to ${squadWords(doc, after)}`),
        async save() {
          const res = await ctx.route("competitionSquad", { team: choice.slug, as: "coach", method: "POST", body: { comp: comp.id, changes } });
          if (!res.ok) throw new ToolError(routeProblem(res, "pick squads"));
          return { text: endDot(`Saved. ${comp.name}'s squad is now ${squadWords(doc, res.data?.playerIds ?? null)}`), audit: `squad for ${comp.id}` };
        }
      });
    }
  },

  {
    name: "update_team_settings",
    title: "Change team settings",
    description: "A coach changes the team's settings: what parents see (each switch on or off), the match format (game length, periods, players on the field, goalkeeper, minutes between subs, formation like \"2-3-1\"), the season's first and last day, and which kit the team usually wears. Only what is sent changes. Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: WRITE,
    input: {
      parents_see: z.object({
        plan_before_kickoff: z.boolean().optional().describe("The lineup and sub plan before kick-off."),
        live_score: z.boolean().optional().describe("The live score and clock."),
        live_lineup: z.boolean().optional().describe("Who's on the pitch on game day."),
        own_child_minutes: z.boolean().optional().describe("Their own child's minutes after the game."),
        everyone_minutes: z.boolean().optional().describe("Everyone's minutes after the game.")
      }).optional(),
      match_format: z.object({
        game_length: z.number().int("Game length in minutes must be a whole number.").min(10, "Game length in minutes: 10 to 120.").max(120, "Game length in minutes: 10 to 120.").optional(),
        periods: z.number().int("Periods must be a whole number.").min(1, "Periods: 1 to 4.").max(4, "Periods: 1 to 4.").optional(),
        players_on_field: z.number().int("Players on the field must be a whole number.").min(3, "Players on the field: 3 to 11.").max(11, "Players on the field: 3 to 11.").optional(),
        has_gk: z.boolean().optional(),
        sub_interval: z.number().int("The sub interval in minutes must be a whole number.").min(2, "The sub interval in minutes: 2 to 45.").max(45, "The sub interval in minutes: 2 to 45.").optional(),
        formation: z.string().max(20).optional()
      }).optional(),
      season: z.object({ start: z.string().max(10), end: z.string().max(10) }).optional().describe("ISO dates, e.g. 2027-02-01 and 2027-09-30."),
      kit: z.enum(["home", "away"]).optional().describe("The kit the team usually wears."),
      confirm, team
    },
    async run(a, ctx) {
      if (!a.parents_see && !a.match_format && !a.season && !a.kit) throw new ToolError("Say which setting to change.");
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const t = doc.team || {};
      const body = {}, lines = [], before = {};

      if (a.parents_see) {
        const now = teamParentsSee(t), sent = {};
        for (const [arg, key] of Object.entries(SEE_ARGS)) {
          if (a.parents_see[arg] === undefined || a.parents_see[arg] === now[key]) continue;
          sent[key] = a.parents_see[arg];
          lines.push(`parents ${sent[key] ? "will see" : "won't see"} ${PARENTS_SEE_LABELS[key].toLowerCase()}`);
        }
        if (Object.keys(sent).length) { body.parentsSee = sent; before.parentsSee = now; }
      }
      if (a.match_format) {
        const stored = t.matchFormat && typeof t.matchFormat === "object" ? t.matchFormat : {};
        const now = sanitizeMatchFormat(stored, t.ageGroup), sent = {};
        for (const [arg, key] of Object.entries(FORMAT_ARGS)) if (a.match_format[arg] !== undefined) sent[key] = typeof a.match_format[arg] === "string" ? a.match_format[arg].trim() : a.match_format[arg];
        const next = sanitizeMatchFormat({ ...stored, ...sent }, t.ageGroup);
        const outfield = next.playersOnField - (next.hasGK ? 1 : 0);
        if ("formation" in sent && !formationFits(sent.formation, outfield)) throw new ToolError(`The formation "${sent.formation}" doesn't fit ${outfield} outfield players. Rows of players, front to back, adding up to ${outfield} (like "${defaultFormatForAgeGroup(t.ageGroup)?.formation || "2-3-1"}").`);
        let changed = 0;
        for (const key of Object.keys(FORMAT_WORDS)) {
          if (next[key] === now[key]) continue;
          changed++;
          lines.push(`${FORMAT_WORDS[key]} ${key === "hasGK" ? `${yesNo(now[key])} to ${yesNo(next[key])}` : `${now[key]} to ${next[key]}`}${key === "formation" && !("formation" in sent) ? " (the old one doesn't fit the new number)" : ""}`);
        }
        if (changed) { body.matchFormat = sent; before.matchFormat = now; }
      }
      if (a.season) {
        const season = sanitizeSeason({ startISO: a.season.start, endISO: a.season.end });
        if (!season) throw new ToolError("The season needs a first and last day as dates (2027-02-01), the first not after the last, and no longer than 18 months.");
        const now = sanitizeSeason(t.season);
        if (!now || now.startISO !== season.startISO || now.endISO !== season.endISO) {
          lines.push(`the season ${now ? `changes from ${fmtDay(now.startISO)} ${now.startISO.slice(0, 4)} – ${fmtDay(now.endISO)} ${now.endISO.slice(0, 4)} ` : ""}to ${fmtDay(season.startISO)} ${season.startISO.slice(0, 4)} – ${fmtDay(season.endISO)} ${season.endISO.slice(0, 4)}`);
          body.season = season; before.season = now;
        }
      }
      if (a.kit) {
        const strip = KIT_STRIP[a.kit], now = t.strip || "";
        if (strip !== now) { lines.push(`the usual kit changes from ${STRIP_WORDS[now] || "not set"} to ${STRIP_WORDS[strip]}`); body.strip = strip; before.strip = now; }
      }
      if (!lines.length) return "Those settings are already like that. Nothing to save.";
      return readBackOrSave(ctx, {
        sent: a.confirm,
        tool: "update_team_settings", choice,
        change: { body, before },
        readBack: `${endDot(lines.join("; "))}`,
        async save() {
          const res = await ctx.route("teamSettings", { team: choice.slug, as: "coach", method: "POST", body });
          if (!res.ok) throw new ToolError(routeProblem(res, "change team settings"));
          return { text: `Saved: ${endDot(lines.join("; "))}`, audit: `settings: ${Object.keys(body).join(", ")}` };
        }
      });
    }
  },

  {
    name: "set_league_link",
    title: "Set the league page's draw link",
    description: "A coach sets the Squadi draw link the team's league page shows (a link copied from the Squadi website). Read back first; saves with confirm.",
    scope: "write", roles: COACH, annotations: { ...WRITE, openWorldHint: true },
    input: {
      url: z.string().max(500).describe("The Squadi link."),
      confirm, team
    },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const got = await ctx.route("league", { team: choice.slug, as: "coach" });
      if (!got.ok) throw new ToolError(routeProblem(got, "see the league page"));
      const current = got.data?.squadi || {};
      const { squadi, error } = sanitizeLeagueSetup({ ...current, mode: "url", url: a.url });
      if (error) throw new ToolError(endDot(error));
      if (!squadi.url) throw new ToolError("That isn't a Squadi link. Copy the link from the draw on the Squadi website.");
      if (current.mode === "url" && current.url === squadi.url) return "The league page already shows that draw. Nothing to save.";
      return readBackOrSave(ctx, {
        sent: a.confirm,
        tool: "set_league_link", choice,
        change: { squadi, before: current },
        readBack: `the league page will show the draw at ${squadi.url}${current.url ? ` instead of ${current.url}` : ""}.`,
        async save() {
          const res = await ctx.route("league", { team: choice.slug, as: "coach", method: "POST", body: { teamSlug: choice.slug, squadi } });
          if (!res.ok) throw new ToolError(routeProblem(res, "change the league page"));
          return { text: `Saved. The league page shows the draw at ${res.data?.squadi?.url || squadi.url}.`, audit: "league link" };
        }
      });
    }
  },

  {
    name: "sync_fixtures",
    title: "Fetch the fixtures again",
    description: "A coach fetches the team's draw again from the league's website now (as the league page's Sync now button), and hears what changed: new games, times, venues. It changes no score, reply or anything a coach entered.",
    scope: "write", roles: COACH, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    input: { team },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const res = await ctx.route("sync", { team: choice.slug, as: "coach" });
      if (!res.ok) {
        if (res.status === 502) throw new ToolError(`The league's website didn't answer: ${String(res.data?.error || "no answer").slice(0, 200)}. Try again later.`);
        throw new ToolError(routeProblem(res, "sync fixtures"));
      }
      const d = res.data || {};
      if (d.skipped === "no squadi config") return `${choice.teamName} has no draw the site can fetch (a Squadi or Majestri competition). A Dribl draw is fetched from the league page in a browser.`;
      if (d.skipped) return `${choice.teamName}: nothing fetched (${d.skipped}).`;
      if (d.busy) return "Another sync is running for this team. Try again in a minute.";
      ctx.forget(choice.slug, "coach");
      await ctx.audit(choice.slug, `sync: ${(d.changes || []).length} changes`);
      const changes = (d.changes || []).slice(0, 15);
      const failed = (d.failed || []).map((f) => `${f.name} couldn't be fetched (${String(f.error).slice(0, 80)})`);
      return [
        `${choice.teamName}: checked ${d.matchesSeen || 0} games${d.checked?.length ? ` on ${listWords(d.checked)}` : ""}. ${changes.length ? `${(d.changes || []).length} change${(d.changes || []).length === 1 ? "" : "s"}:` : "No changes."}`,
        ...changes.map((c) => `- ${c}`),
        ...((d.changes || []).length > changes.length ? [`- and ${(d.changes || []).length - changes.length} more`] : []),
        ...failed
      ].join("\n");
    }
  }
];
