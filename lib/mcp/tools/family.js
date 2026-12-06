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
import { findEvent, findPlayers, pickGame, groupEvents, eventsBetween, replyTarget, notAskedWhy, groupName, fold } from "@/lib/mcp/refs";
import { findRange, explicitRange, fmtDay, speakTime } from "@/lib/mcp/when";
import { teamFeatures } from "@/lib/teamSetup";
import { activeOn, inSquad, playerFullName } from "@/lib/dashboardData";
import { clip, firstName, listWords } from "@/lib/mcp/views";
import { findOnTeams, teamDocs, notSetUpLine } from "@/lib/mcp/tools/read";

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ROLES = ["coach", "parent"];
const MAX_REPLIES = 20;
// What one reply on the site is kept against: a round's games (both sides,
// whichever days they play), or one occurrence of a session or carnival.
const replyKey = (g) => (g.kind === "game"
  ? [...g.games.map((f) => f.id), g.alsoCovers?.id].filter(Boolean).sort().join(",")
  : `${g.s.id}@${g.occ}`);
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

// The words lib/mcp/refs.js findPlayers reads as the person's own family or
// as themselves. Only these may cover players on more than one team.
const FAMILY_OR_SELF = /^(my kids?|my children|my child|the kids|kids|both( kids)?|all( of them| my kids)?|both of them|everyone in my family|my family|the family|us|we|all of us|me|myself|i)$/;
// How findPlayers splits "Sam and Ava" or "Sam, Mia & Leo" into names.
const NAME_SPLIT = /\s*(?:,|&|\band\b|\bplus\b)\s*/i;
const orWords = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

// How closely a player fits a name, in the order lib/mcp/refs.js (matchOne)
// tries them within a team: 0 for the exact name, number or ref, 1 for the
// start of their full name, 2 for their first name, 3 for their surname;
// null for no fit. Within a team the closest fit wins ("Jack" is the player
// called Jack before Jack C.), so across teams it must too, or the same words
// would mean a different child depending on how many teams the person is on.
// If matchOne's order ever changes, this has to change with it.
function fitOf(p, text) {
  if (!p) return null;
  if (p.id === text) return 0;
  const t = fold(text), words = t.split(" "), name = String(p.name || "");
  const num = /^(?:#|no |number |num )\s*(\d{1,3})$/.exec(t) || /^#(\d{1,3})$/.exec(String(text).trim());
  if (num) return Number(p.number) === Number(num[1]) ? 0 : null;
  if (fold(name) === t || fold(playerFullName(p)) === t) return 0;
  if (fold(`${name} ${p.surname || ""}`).startsWith(t + " ") || fold(playerFullName(p)).startsWith(t + " ")) return 1;
  if (fold(name).split(" ")[0] === words[0] && (words.length === 1 || fold(p.surname || name.split(" ").slice(1).join(" ")).startsWith(words.slice(1).join(" ")))) return 2;
  if (p.surname && fold(p.surname) === t) return 3;
  return null;
}
// The players a name fits most closely, and how closely.
function closest(players, text) {
  const fits = (players || []).filter((p) => p && p.id).map((p) => ({ p, fit: fitOf(p, text) })).filter((x) => x.fit !== null);
  const fit = Math.min(...fits.map((x) => x.fit));
  return { fit, players: fits.filter((x) => x.fit === fit).map((x) => x.p) };
}

// Which players the words name, on which teams, and with which hat each
// reply goes: [{ choice, doc, player, as }]. `notes` collects anything worth
// saying alongside (a team left out because it isn't set up yet).
//
// Each name is looked for on every team the person can reply on, and must
// come out as one player on one team, or the answer is a question: "Jack"
// with a Jack B. on one team and a Jack C. on another is two different
// children, and a write never guesses. Across teams a name follows the rules
// it follows within a team (lib/mcp/refs.js): the closest fit wins, and among
// equally close fits the family's own child is the one they mean. Two cases
// are asked about instead, because a wrong guess puts a reply on the wrong
// child: a closer fit on another team that would pass over the family's own
// child, and a child the name fits on a team where this login is a parent,
// not a coach, and so can't reply for them (they may well have meant that
// child; the other team's is a guess). Family words ("my kids", "me"), alone
// or in a list ("Sam and my kids"), rightly cover every team the family is on.
export async function findPeople(ctx, text, teamArg, { notes = [] } = {}) {
  const teams = replyTeams(ctx, teamArg);
  if (!teams.length) throw new ToolError("This login can't reply for anyone on its teams.");
  const { docs, skipped } = await teamDocs(ctx, teams, { hat: (c) => (hatOn(c, "coach") ? "coach" : "parent") });
  const parts = String(text || "").trim().split(NAME_SPLIT).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) throw new ToolError("Who for? Say the player's name, \"me\" or \"my kids\".");
  const out = [];
  let anyFamily = false;
  for (const part of parts) {
    const family = FAMILY_OR_SELF.test(fold(part));
    anyFamily = anyFamily || family;
    // What each team made of the name: a player (hits), players it couldn't
    // tell apart (unsure), a child this login can't reply for (cant), or
    // nobody (misses). Each with how closely the name fits (`fit`).
    const hits = [], unsure = [], cant = [], misses = [];
    for (const { choice, doc } of docs) {
      const parent = hatOn(choice, "parent"), coach = hatOn(choice, "coach");
      const own = parent?.playerIds || [];
      const r = findPlayers(doc.players, part, { own, selfIds: parent?.selfIds || [], onlyOwn: !coach });
      if (!r.error) {
        for (const p of r.players) hits.push({ choice, doc, player: p, as: own.includes(p.id) ? "parent" : "coach", own: own.includes(p.id), fit: fitOf(p, part) ?? 0 });
        continue;
      }
      // A team where the name fits two players is a question, not a miss.
      if (r.choices?.length > 1) {
        const near = closest(coach ? doc.players : (doc.players || []).filter((p) => p && own.includes(p.id)), part);
        unsure.push({ choice, error: r.error, choices: r.choices, fit: near.players.length ? near.fit : 0 });
        continue;
      }
      // Nor is a team where this login is only a parent and the name fits
      // someone else's child: the person may have meant that child.
      const theirs = family || coach ? null : closest(doc.players, part);
      if (theirs?.players.length) {
        const why = /^You can only/.test(r.error) ? r.error : `You can only answer for your own ${own.length > 1 ? "children" : "child"} on that team.`;
        cant.push({ choice, players: theirs.players, fit: theirs.fit, error: docs.length > 1 ? why.replace("on that team", `on ${choice.teamName}`) : why });
        continue;
      }
      misses.push({ choice, error: r.error });
    }
    const best = Math.min(...[...hits, ...unsure, ...cant].map((x) => x.fit));
    const top = (xs) => xs.filter((x) => x.fit === best);
    let keep = hits;
    if (!family) {
      const mine = top(hits).filter((h) => h.own);
      keep = mine.length ? mine : top(hits);
      // Everyone the name could be: the closest fits (the family's own
      // child, when one of them is), and with them the family's own child
      // when a closer fit on another team would pass them over, or, when the
      // closest fit is a child they can't reply for, the ones they can.
      const could = mine.length ? mine : [...new Set([
        ...top(hits), ...top(unsure), ...top(cant),
        ...hits.filter((h) => h.own && h.fit !== best),
        ...(top(hits).length || top(unsure).length ? [] : [...hits, ...unsure])
      ])];
      const names = could.flatMap((x) => (x.player ? [{ name: playerFullName(x.player), team: x.choice }]
        : x.choices ? x.choices.map((name) => ({ name, team: x.choice }))
          : x.players.map((p) => ({ name: playerFullName(p), team: x.choice, cant: true }))));
      const order = (c) => docs.findIndex((d) => d.choice.slug === c.team.slug);
      names.sort((x, y) => order(x) - order(y));
      if (new Set(names.map((c) => c.team.slug)).size > 1) {
        const say = (c) => `${c.name} (${c.team.teamName}${c.cant ? ", where you can only reply for your own child" : ""})`;
        throw new ToolError(`"${part}" could be ${orWords(names.map(say))}. Which one? Say the name as the team has it, or name the team.`);
      }
    }
    if (!keep.length) {
      // The closest fit's own question or refusal, else why nobody fits.
      const first = (family ? null : top(unsure)[0] || top(cant)[0])?.error || misses[0]?.error || "No player by that name.";
      // A team's own words ("on that team") are about every team here.
      const said = docs.length > 1 ? first.replace("on the team", "on your teams").replace("on that team", "on any of your teams") : first;
      throw new ToolError([said, notSetUpLine(skipped)].filter(Boolean).join(" "));
    }
    for (const h of keep) if (!out.some((o) => o.choice.slug === h.choice.slug && o.player.id === h.player.id)) out.push(h);
  }
  // "My kids" can't reach a team that isn't set up yet: say so, not nothing.
  if (anyFamily && skipped.length) notes.push(notSetUpLine(skipped));
  return out;
}

const KINDS = { game: ["game"], training: ["training"], event: ["event"], carnival: ["carnival"], everything: null };

// The events one reply is for, on one team, for one player (so "next game" is
// the next one they're in): { groups }. When the reply is for
// players on several teams (`many`) and this team has nothing then,
// { groups: [], none: why } instead of stopping everyone's reply: the others
// still go. "Which one?" always stops: nothing is guessed.
function eventsFor(ctx, doc, r, { many = false, playerId = null } = {}) {
  const span = explicitRange(r.from, r.to, ctx.todayISO);
  const kinds = r.what ? KINDS[r.what] : null;
  if (span) {
    if (!r.what) throw new ToolError("For a span of dates, say what for: game, training, event, carnival or everything.");
    return { groups: groupEvents(doc, eventsBetween(doc, span.from, span.to, ctx.todayISO))
      .filter((g) => !kinds || kinds.includes(g.kind === "game" ? "game" : g.what === "carnival" ? "carnival" : g.what === "event" ? "event" : "training")) };
  }
  if (!r.event && !r.date) throw new ToolError("Which game or session? Say a day (\"Saturday\"), \"next game\", \"training Thursday\" or the opponent.");
  const found = findEvent(doc, { event: [r.what && r.what !== "everything" ? r.what : "", r.event || ""].join(" ").trim(), date: r.date }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM, kinds, playerIds: playerId ? [playerId] : null });
  if (found.group) return { groups: [found.group] };
  if (found.groups && r.what === "everything") return { groups: found.groups };
  if (many && !found.groups) return { groups: [], none: found.error };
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
        const people = await findPeople(ctx, r.player, a.team, { notes });
        // Players on more than one team: each team's schedule is its own.
        const many = new Set(people.map((p) => p.choice.slug)).size > 1;
        for (const who of people) {
          const where = ctx.person.teams.length > 1 ? ` (${who.choice.teamName})` : "";
          let found;
          try {
            found = eventsFor(ctx, who.doc, r, { many, playerId: who.player.id });
          } catch (e) {
            // Which child's team the question is about, when there are several.
            if (many && e instanceof ToolError) throw new ToolError(`For ${firstName(who.player.name)}${where}: ${e.message}`);
            throw e;
          }
          const groups = found.groups;
          if (!groups.length) { notes.push(found.none ? `${firstName(who.player.name)}${where}: ${found.none}` : `Nothing on then for ${firstName(who.player.name)}${where}.`); continue; }
          for (const g of groups) {
            if (g.dateISO && g.dateISO < ctx.todayISO) { notes.push(`${groupName(who.doc, g, ctx.todayISO)} has already happened, so ${firstName(who.player.name)}'s reply wasn't changed.`); continue; }
            const why = notAskedWhy(who.doc, g, who.player, ctx.todayISO);
            if (why) { notes.push(`${groupName(who.doc, g, ctx.todayISO)}: ${why}`); continue; }
            plan.push({ ...who, group: g, status: r.status, reason: r.reason });
          }
        }
        if (plan.length > MAX_REPLIES) throw new ToolError(`That's more than ${MAX_REPLIES} replies at once. Ask for a shorter span.`);
      }
      // The site keeps one reply per player for a round's two games, even
      // when the sides play on different days, and for a carnival's day. Two
      // answers for the same one would leave only the last, so two different
      // answers are a question; the same answer twice is sent once.
      const seen = new Map();
      const unique = [];
      for (const p of plan) {
        const k = `${p.choice.slug}|${p.player.id}|${replyKey(p.group)}`;
        const was = seen.get(k);
        if (!was) { seen.set(k, p); unique.push(p); continue; }
        if (was.status !== p.status) {
          const what = p.group.kind === "game" ? "both games of that round" : "that day";
          throw new ToolError(`The site keeps one reply for ${firstName(p.player.name)} for ${what}, so it can't be ${was.status} for one and ${p.status} for the other. Which should it be?`);
        }
      }
      const done = [];
      for (const p of unique) {
        const entry = await sendReply(ctx, p);
        const status = p.status === "clear" ? "reply cleared" : p.status === "out" ? `out (${entry?.reason || clip(p.reason, 80) || "Away"})` : "in";
        const pair = p.group.kind === "game" && p.group.games.length > 1 ? ` This covers both the ${listWords(p.group.games.map((f) => f.side))} games.` : "";
        done.push(`${firstName(p.player.name)}: ${status} for ${groupName(p.doc, p.group, ctx.todayISO)}${ctx.person.teams.length > 1 ? ` (${p.choice.teamName})` : ""}.${pair}`);
        if (p.status === "in" && p.reason) notes.push(`The site only keeps a note on an Out reply, so "${clip(p.reason, 60)}" wasn't saved: tell the coach directly.`);
      }
      const said = [...new Set(notes)];
      if (!done.length) throw new ToolError(said.join(" ") || "No reply was changed.");
      return [...done, ...said].join("\n");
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
      // A family's "next game" is the next one its own child plays in.
      const forFamily = a.action === "take" || a.action === "hand_back";
      const { choice, doc, group, game } = await findOnTeams(ctx, { team: a.team, event: a.event || "next game", date: a.date, kinds: ["game"], playersOf: forFamily ? (c) => hatOn(c, "parent")?.playerIds || [] : null });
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

      // Only the players the site's duty pickers offer for this game: its
      // squad, and guests only between their dates.
      const playing = (p) => activeOn(p, f.dateISO) && inSquad(doc, f, p.id);
      const notPlaying = (p) => (!activeOn(p, f.dateISO)
        ? `${p.name} isn't playing on ${fmtDay(f.dateISO, ctx.todayISO)}: they're a guest outside their dates.`
        : `${p.name} isn't in the squad for ${f.compName || "that competition"}, so can't have a duty for this game.`);
      const onePlayer = (opts) => {
        const r = findPlayers(doc.players, a.player, opts);
        if (r.error) throw new ToolError(r.error);
        if (r.players.length !== 1) throw new ToolError("Name one player.");
        if (!playing(r.players[0])) throw new ToolError(notPlaying(r.players[0]));
        return r.players[0];
      };

      let playerId = "", as;
      if (a.action === "assign" || a.action === "clear") {
        if (!coach) throw new ToolError(`Only a coach can ${a.action === "assign" ? "assign" : "clear"} a duty. A family can take one or hand its own back.`);
        as = "coach";
        if (a.action === "assign") {
          // Never the coach's own child by default: an assign names its player.
          if (!String(a.player || "").trim()) throw new ToolError("Assign it to whom? Name the player.");
          playerId = onePlayer({ own }).id;
        }
      } else if (a.action === "take") {
        if (a.duty === "gk" && !coach) throw new ToolError("Only a coach picks who's in goal.");
        const eligible = (doc.players || []).filter((p) => own.includes(p.id) && playing(p));
        let p;
        if (String(a.player || "").trim()) p = onePlayer({ own, onlyOwn: !coach });
        else if (eligible.length === 1) p = eligible[0];
        else throw new ToolError(eligible.length ? `For which child: ${listWords(eligible.map((x) => firstName(x.name)))}?` : "Which player?");
        as = own.includes(p.id) && a.duty !== "gk" ? "parent" : "coach";
        if (as === "coach" && !coach) throw new ToolError("You can only take a duty for your own child.");
        if (current && current !== p.id && as === "parent" && !own.includes(current)) throw new ToolError(`${label} is already ${players.get(current)?.name || "someone else"}'s${a.duty === "gk" ? "" : " family"}.`);
        playerId = p.id;
      } else {
        // hand_back: the family's own, back to nobody. Someone else's duty is
        // never handed back for them, even by a coach: emptying another
        // family's duty is a coach's "clear", asked for as such.
        if (!current) throw new ToolError(`Nobody has ${label.toLowerCase()} yet.`);
        if (!own.includes(current)) {
          throw new ToolError(`${label} is ${players.get(current)?.name || "someone else"}'s${a.duty === "gk" ? "" : " family's"}, not yours.${coach ? " To empty it anyway, a coach uses action clear." : ""}`);
        }
        as = a.duty === "gk" ? "coach" : "parent";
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
