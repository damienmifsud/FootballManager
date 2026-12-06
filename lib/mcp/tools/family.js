// The two changes a family makes: replying in or out, and taking a duty. A
// coach can make both for anyone on their team, as on the site.
//
// Each change goes through the site's own narrow route (/api/rsvp,
// /api/duty) as the person, with the hat that fits: the family hat for their
// own children (so the reply reads as the family's, and a coach-parent's
// reply for their own child is the family's, as on the site), the coach hat
// for anyone else's. The route decides; this only finds what was meant, and
// refuses what the site would never offer (a game already played, a guest
// outside their dates, a player not in a competition's squad).
//
// Players are found before teams: "Sam" says which team Sam is on, so a
// family on two teams isn't asked "which team?" first.
import * as z from "zod";
import { ToolError, routeProblem } from "@/lib/mcp/errors";
import { findEvent, findPlayers, pickGame, groupEvents, eventsBetween, replyTarget, notAskedWhy, groupName } from "@/lib/mcp/refs";
import { findRange, explicitRange, fmtDay, speakTime } from "@/lib/mcp/when";
import { teamFeatures } from "@/lib/teamSetup";
import { activeOn, inSquad } from "@/lib/dashboardData";
import { clip, firstName, listWords } from "@/lib/mcp/views";
import { findOnTeams } from "@/lib/mcp/tools/read";

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ROLES = ["coach", "parent"];
const MAX_REPLIES = 20;
const team = z.string().max(80).optional().describe("Team name, only when the person has players on two teams with the same name.");

// The teams where this login can reply: a family or coach hat, own teams first.
function replyTeams(ctx, teamArg) {
  if (teamArg && String(teamArg).trim()) {
    const c = ctx.pick({ team: teamArg, roles: ROLES });
    return [c];
  }
  return ctx.person.teams
    .filter((t) => t.hats.some((h) => ROLES.includes(h.role)))
    .filter((t) => t.mine || ctx.person.teams.length === 1)
    .map((t) => ctx.pick({ team: t.teamSlug, roles: ROLES }));
}

const hatOn = (choice, role) => choice.team.hats.find((h) => h.role === role) || null;

// Which players the words name, on which teams, and with which hat each
// reply goes: [{ choice, doc, player, as }].
export async function findPeople(ctx, text, teamArg) {
  const teams = replyTeams(ctx, teamArg);
  if (!teams.length) throw new ToolError("This login can't reply for anyone on its teams.");
  const hits = [];
  let firstError = null;
  for (const choice of teams) {
    const parent = hatOn(choice, "parent"), coach = hatOn(choice, "coach");
    const doc = await ctx.doc(choice.slug, coach ? "coach" : "parent");
    const own = parent?.playerIds || [];
    const r = findPlayers(doc.players, text, { own, selfIds: parent?.selfIds || [], onlyOwn: !coach });
    if (r.error) { firstError = firstError || r.error; continue; }
    for (const p of r.players) hits.push({ choice, doc, player: p, as: own.includes(p.id) ? "parent" : "coach", own: own.includes(p.id) });
  }
  if (!hits.length) throw new ToolError(teams.length > 1 && !/^There's no player/.test(firstError || "") ? firstError : (firstError || "No player by that name.").replace("on the team", "on your teams"));
  // A name found on two teams: their own child is the one they mean.
  const byName = new Map();
  for (const h of hits) byName.set(h.player.name, [...(byName.get(h.player.name) || []), h]);
  const out = [];
  for (const [, hs] of byName) {
    const mine = hs.filter((h) => h.own);
    const keep = mine.length ? mine : hs;
    const teamsHit = new Set(keep.map((h) => h.choice.slug));
    if (teamsHit.size > 1 && !/^(my |both|all|the kids|kids|us|we|me)/i.test(String(text).trim())) {
      throw new ToolError(`${keep[0].player.name} is on ${keep.map((h) => h.choice.teamName).join(" and ")}. Which team?`);
    }
    out.push(...keep);
  }
  return out;
}

const KINDS = { game: ["game"], training: ["training"], event: ["event"], carnival: ["carnival"], everything: null };

// The events one reply is for, on one team. Returns groups.
function eventsFor(ctx, doc, r) {
  const span = explicitRange(r.from, r.to, ctx.todayISO);
  const kinds = r.what ? KINDS[r.what] : null;
  if (span) {
    if (!r.what) throw new ToolError("For a span of dates, say what for: game, training, event, carnival or everything.");
    return groupEvents(doc, eventsBetween(doc, span.from, span.to, ctx.todayISO))
      .filter((g) => !kinds || kinds.includes(g.kind === "game" ? "game" : g.what === "carnival" ? "carnival" : g.what === "event" ? "event" : "training"));
  }
  if (!r.event && !r.date) throw new ToolError("Which game or session? Say a day (\"Saturday\"), \"next game\", \"training Thursday\" or the opponent.");
  const found = findEvent(doc, { event: [r.what && r.what !== "everything" ? r.what : "", r.event || ""].join(" ").trim(), date: r.date }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM, kinds });
  if (found.group) return [found.group];
  if (found.groups && r.what === "everything") return found.groups;
  throw new ToolError(found.groups ? `${found.error} Or say what "everything" to reply for all of them.` : found.error);
}

// Sends one reply through /api/rsvp, one change at a time per team.
async function sendReply(ctx, { choice, doc, as, player, group, status, reason }) {
  const target = replyTarget(group);
  const body = {
    kind: target.kind, id: target.id, ...(target.occ ? { occ: target.occ } : {}),
    playerId: player.id, status: status === "clear" ? null : status,
    ...(status === "out" && reason ? { reason: clip(reason, 80) } : {}),
    // The family hat, pinned as the site's My teams view does.
    ...(as === "parent" ? { teamSlug: choice.slug } : {})
  };
  const res = await ctx.write(choice.slug, () => ctx.route("rsvp", { team: choice.slug, as, method: "POST", body }));
  if (!res.ok) throw new ToolError(routeProblem(res, `reply for ${player.name}`));
  ctx.forget(choice.slug, "coach"); ctx.forget(choice.slug, "parent");
  await ctx.audit(choice.slug, `${player.name}: ${status} for ${groupName(doc, group, ctx.todayISO)}`);
  return res.data?.entry || null;
}

export const FAMILY_TOOLS = [
  {
    name: "set_availability",
    title: "Reply in or out",
    description: "Mark players in or out (or clear the reply) for games, training, events or carnivals, as on the site. A family replies for its own children (and for themselves if they play); a coach for anyone on their team. One reply covers both games of a paired round; a carnival is one reply for the day. For several dates at once give from/to and what. Reasons are kept only on an Out reply.",
    scope: "write", roles: ROLES, annotations: WRITE,
    input: {
      replies: z.array(z.object({
        player: z.string().min(1).max(120).describe("Who: a name, several (\"Sam and Ava\"), \"me\" or \"my kids\"."),
        event: z.string().max(120).optional().describe("Which: \"Saturday\", \"next game\", \"training Thursday\", \"vs Rovers\", an ISO date, or a ref from another answer."),
        date: z.string().max(30).optional().describe("Its date, if not in `event`."),
        what: z.enum(["game", "training", "event", "carnival", "everything"]).optional().describe("What sort of event; \"everything\" for all of them that day or span."),
        from: z.string().max(30).optional().describe("For a span of dates: the first (with `what`)."),
        to: z.string().max(30).optional().describe("For a span of dates: the last."),
        status: z.enum(["in", "out", "clear"]).describe("in, out, or clear to remove the reply."),
        reason: z.string().max(200).optional().describe("Why out: Away, Sick, Injured, School event, or a short note (kept to 80 characters).")
      })).min(1).max(10),
      team
    },
    async run(a, ctx) {
      const plan = [];
      const notes = [];
      for (const r of a.replies) {
        const people = await findPeople(ctx, r.player, a.team);
        for (const who of people) {
          const groups = eventsFor(ctx, who.doc, r);
          if (!groups.length) { notes.push(`Nothing on then for ${who.player.name}.`); continue; }
          for (const g of groups) {
            if (g.dateISO && g.dateISO < ctx.todayISO) { notes.push(`${groupName(who.doc, g, ctx.todayISO)} has already happened, so ${firstName(who.player.name)}'s reply wasn't changed.`); continue; }
            const why = notAskedWhy(who.doc, g, who.player, ctx.todayISO);
            if (why) { notes.push(`${groupName(who.doc, g, ctx.todayISO)}: ${why}`); continue; }
            plan.push({ ...who, group: g, status: r.status, reason: r.reason });
          }
        }
        if (plan.length > MAX_REPLIES) throw new ToolError(`That's more than ${MAX_REPLIES} replies at once. Ask for a shorter span.`);
      }
      const done = [];
      for (const p of plan) {
        const entry = await sendReply(ctx, p);
        const status = p.status === "clear" ? "reply cleared" : p.status === "out" ? `out (${entry?.reason || clip(p.reason, 80) || "Away"})` : "in";
        const pair = p.group.kind === "game" && p.group.games.length > 1 ? ` This covers both the ${listWords(p.group.games.map((f) => f.side))} games.` : "";
        done.push(`${firstName(p.player.name)}: ${status} for ${groupName(p.doc, p.group, ctx.todayISO)}${ctx.person.teams.length > 1 ? ` (${p.choice.teamName})` : ""}.${pair}`);
        if (p.status === "in" && p.reason) notes.push(`The site only keeps a note on an Out reply, so "${clip(p.reason, 60)}" wasn't saved: tell the coach directly.`);
      }
      if (!done.length) throw new ToolError(notes.join(" ") || "No reply was changed.");
      return [...done, ...notes].join("\n");
    }
  },

  {
    name: "set_duty",
    title: "Take or assign a duty",
    description: "Take, hand back, assign or clear a game's duty: fruit, jerseys, or in goal. A family can take fruit or jerseys for its own child when nobody has it, and hand back its own; only a coach assigns anyone, clears a duty, or sets who's in goal. In a paired round each side's game has its own duties, so name the side.",
    scope: "write", roles: ROLES, annotations: WRITE,
    input: {
      event: z.string().max(120).optional().describe("Which game: \"Saturday\", \"next game\", \"vs Rovers\", an ISO date or a ref. Default: the next game."),
      date: z.string().max(30).optional(),
      side: z.string().max(40).optional().describe("For a squad with two sides: which side's game, or its kick-off time."),
      duty: z.enum(["fruit", "jersey", "gk"]).describe("fruit, jersey (washing the jerseys) or gk (who's in goal)."),
      action: z.enum(["take", "hand_back", "assign", "clear"]).describe("take: the family takes it; hand_back: the family gives it back; assign: a coach gives it to a player; clear: a coach empties it."),
      player: z.string().max(80).optional().describe("Whose family takes it, or who a coach assigns it to."),
      team: z.string().max(80).optional()
    },
    async run(a, ctx) {
      const { choice, doc, group, game } = await findOnTeams(ctx, { team: a.team, event: a.event || "next game", date: a.date, kinds: ["game"] });
      const pick = game ? { game } : pickGame(doc, group, a.side, ctx.todayISO);
      if (pick.error) throw new ToolError(pick.error);
      const f = pick.game;
      if (f.status === "played" || f.status === "cancelled" || (f.dateISO && f.dateISO < ctx.todayISO)) throw new ToolError(`That game ${f.status === "cancelled" ? "is cancelled" : "has been played"}, so its duties can't change.`);
      const feats = teamFeatures(doc.team);
      const on = { fruit: feats.fruitDuty, jersey: feats.jerseyDuty, gk: feats.gkDuty }[a.duty];
      const dutyName = { fruit: "Fruit", jersey: "Jerseys", gk: "In goal" }[a.duty];
      if (!on) throw new ToolError(`${dutyName} isn't a duty this team uses.`);
      const parent = hatOn(choice, "parent"), coach = hatOn(choice, "coach");
      const own = parent?.playerIds || [];
      const players = new Map((doc.players || []).map((p) => [p.id, p]));
      const current = f[a.duty] || "";
      const label = `${dutyName} for ${fmtDay(f.dateISO, ctx.todayISO)} vs ${clip(f.opponent, 40)}${f.side ? ` (${f.side})` : ""}${f.time ? " " + speakTime(f.time) : ""}`;

      let playerId = "", as;
      if (a.action === "assign" || a.action === "clear") {
        if (!coach) throw new ToolError(`Only a coach can ${a.action === "assign" ? "assign" : "clear"} a duty. A family can take one or hand its own back.`);
        as = "coach";
        if (a.action === "assign") {
          const r = findPlayers(doc.players, a.player, { own });
          if (r.error) throw new ToolError(a.player ? r.error : "Assign it to whom?");
          if (r.players.length !== 1) throw new ToolError("Name one player.");
          playerId = r.players[0].id;
        }
      } else if (a.action === "take") {
        if (a.duty === "gk" && !coach) throw new ToolError("Only a coach picks who's in goal.");
        const eligible = (doc.players || []).filter((p) => own.includes(p.id) && activeOn(p, f.dateISO) && inSquad(doc, f, p.id));
        let p;
        if (a.player) {
          const r = findPlayers(doc.players, a.player, { own, onlyOwn: !coach });
          if (r.error) throw new ToolError(r.error);
          if (r.players.length !== 1) throw new ToolError("Name one player.");
          p = r.players[0];
        } else if (eligible.length === 1) p = eligible[0];
        else throw new ToolError(eligible.length ? `For which child: ${listWords(eligible.map((x) => firstName(x.name)))}?` : "Which player?");
        as = own.includes(p.id) && a.duty !== "gk" ? "parent" : "coach";
        if (as === "coach" && !coach) throw new ToolError("You can only take a duty for your own child.");
        if (current && current !== p.id && as === "parent" && !own.includes(current)) throw new ToolError(`${label} is already ${players.get(current)?.name || "someone else"}'s${a.duty === "gk" ? "" : " family"}.`);
        playerId = p.id;
      } else {
        // hand_back: the family's own, back to nobody.
        if (!current) throw new ToolError(`Nobody has ${label.toLowerCase()} yet.`);
        if (own.includes(current)) as = a.duty === "gk" ? "coach" : "parent";
        else if (coach) as = "coach";
        else throw new ToolError(`${label} is ${players.get(current)?.name || "someone else"}'s, not your family's.`);
        if (as === "coach" && !coach) throw new ToolError("Only a coach changes who's in goal.");
      }

      const res = await ctx.write(choice.slug, () => ctx.route("duty", { team: choice.slug, as, method: "POST", body: { fixtureId: f.id, duty: a.duty, playerId } }));
      if (!res.ok) throw new ToolError(routeProblem(res, "change that duty"));
      ctx.forget(choice.slug, "coach"); ctx.forget(choice.slug, "parent");
      const who = playerId ? `${players.get(playerId)?.name || "?"}${a.duty === "gk" ? "" : "'s family"}` : "nobody";
      await ctx.audit(choice.slug, `${label}: ${who}`);
      return `${label} is now ${who}.${playerId && a.duty === "gk" ? " The planner's first keeper is set to match." : ""}`;
    }
  }
];
