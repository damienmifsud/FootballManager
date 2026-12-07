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
import { findEvent, findPlayers, groupEvents, eventsBetween, replyTarget, notAskedWhy, groupName, groupRef, gameName, gameRef, begunToday, begunWords, kickOffWords, fold, holdsPair, readable } from "@/lib/mcp/refs";
import { plainEvent, plainSpan, kindTwins, spanInWords, joinedDays, edgeTime, lateNight, nextWeekIn, saysNothing } from "@/lib/mcp/plain";
import { explicitRange, fmtDay, speakTime, isISODate, addDaysISO, daysBetween } from "@/lib/mcp/when";
import { teamFeatures } from "@/lib/teamSetup";
import { activeOn, inSquad, playerFullName, twinOf, roundLabel } from "@/lib/dashboardData";
import { clip, endDot, firstName, listWords, quote } from "@/lib/mcp/views";
import { findOnTeams, teamDocs, readTeams, notSetUpLine, oneGame, nameParts } from "@/lib/mcp/tools/read";

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ROLES = ["coach", "parent"];
// Replies in one call: enough for a span's read-back to be sent back in one.
const MAX_REPLIES = 20;
// Events one read-back lists: past this, a shorter span is asked for.
const READ_BACK_MAX = 40;
// What one reply on the site is kept against: a round's games (both sides,
// whichever days they play, dated or not, as the rsvp route finds the other
// side's game with twinOf), or one occurrence of a session or carnival.
const replyKey = (doc, g) => (g.kind === "game"
  ? [...new Set(g.games.flatMap((f) => [f.id, twinOf(doc, f)?.id]).filter(Boolean))].sort().join(",")
  : `${g.s.id}@${g.occ}`);
// What that one reply covers, in words: "both games of Round 10".
const oneReplyFor = (doc, g) => (g.kind !== "game" ? "that day"
  : replyKey(doc, g).includes(",") ? `both games of ${roundLabel(g.games[0]) || "that round"}` : "that game");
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
const orWords = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
const SELF = /^(me|myself|i)$/;

// What to call a player in an answer: their first name ("Sam"), or their
// full name when another player on the team has the same first name, so
// "Tom: out" can't be either Tom.
function callName(doc, p) {
  const first = firstName(p.name);
  const same = (doc?.players || []).some((q) => q && q.id !== p.id && firstName(q.name) === first);
  return same ? playerFullName(p) || p.name : first;
}
// A player's name as the site shows it ("Tom N."), or their full name when
// another player on the team is shown with the same one.
function shownName(doc, p) {
  if (!p) return "someone else";
  const same = (doc?.players || []).some((q) => q && q.id !== p.id && fold(q.name) === fold(p.name));
  return same ? playerFullName(p) || p.name : p.name;
}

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
  const parts = nameParts(text);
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
const kindOf = (g) => (g.kind === "game" ? "game" : g.what === "carnival" ? "carnival" : g.what === "event" ? "event" : "training");
// What one of `what`'s events is called in a sentence.
const KIND_WORD = { game: "game", training: "training", event: "event", carnival: "carnival", everything: "event" };

// A team's events between two days, of the kind said, grouped as one reply
// each. With Brisbane's clock, so a round's other game that kicked off
// earlier today is named as such, as it is when the reply names the event.
// A carnival with games is games too, as the finder takes it for "Sunday's
// game": "this weekend's games" once left out Sunday's carnival, and said
// nothing about it.
function inSpan(ctx, doc, from, to, what) {
  const kinds = what ? KINDS[what] : null;
  const games = (g) => kinds?.includes("game") && kindOf(g) === "carnival" && g.games?.length > 0;
  return groupEvents(doc, eventsBetween(doc, from, to, ctx.todayISO), { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM })
    .filter((g) => !kinds || kinds.includes(kindOf(g)) || games(g));
}

// The events one reply is for, on one team, for one player (so "next game" is
// the next one they're in): { groups, span }, `span` when they came from a
// span of days rather than being named. When the reply is for
// players on several teams (`many`) and this team has nothing then,
// { groups: [], none: why } instead of stopping everyone's reply: the others
// still go. "Which one?" always stops: nothing is guessed.
function eventsFor(ctx, doc, r, { many = false, playerId = null } = {}) {
  const span = explicitRange(r.from, r.to, ctx.todayISO);
  const kinds = r.what ? KINDS[r.what] : null;
  if (span) {
    if (!r.what) throw new ToolError(`For a span of dates (${fmtDay(span.from, ctx.todayISO)} to ${fmtDay(span.to, ctx.todayISO)}), say what for: game, training, event, carnival or everything.`);
    return { span: true, groups: inSpan(ctx, doc, span.from, span.to, r.what) };
  }
  // Words with nothing in them to read ("星期六", "⚽", "   ") are no words:
  // read as none, they once took the next event. Asked for, they're quoted.
  // So are words that only point ("it", "this one", "her one"): they say
  // which event to the person, never to the finder.
  const given = (x) => (readable(x) && !saysNothing(x) ? x : "");
  if (!given(r.event) && !given(r.date)) throw new ToolError(whichEvent([r.event, r.date], "game or session"));
  const found = findEvent(doc, { event: [r.what && r.what !== "everything" ? r.what : "", given(r.event)].join(" ").trim(), date: given(r.date) }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM, kinds, playerIds: playerId ? [playerId] : null, ahead: true });
  if (found.group) return { groups: [found.group], ...(found.shortDay ? { shortDay: found.shortDay } : {}) };
  // A round's two games on two days are one reply, so "which one?" between
  // them asks nothing a reply needs: either is the same reply. The one still
  // to come is taken, so the reply isn't turned away as already happened.
  if (found.groups && new Set(found.groups.map((g) => replyKey(doc, g))).size === 1) {
    return { groups: [found.groups.find((g) => !(g.dateISO && g.dateISO < ctx.todayISO)) || found.groups[0]] };
  }
  if (found.groups && r.what === "everything") return { groups: found.groups };
  if (many && !found.groups) return { groups: [], none: found.error };
  throw new ToolError(found.groups ? `${found.error} Or say what "everything" to reply for all of them.` : found.error);
}

// "Which game or session?" for words that name no event, quoting them when
// there were some. `kind`: what to ask for.
function whichEvent(said, kind) {
  const odd = said.map((x) => String(x || "").trim()).filter(Boolean).join(" ");
  return `${odd ? `I couldn't read ${quote(odd, 40)} as a day or an event. ` : ""}Which ${kind}? Say a day ("Saturday"), "next game"${kind === "game" ? "" : " or \"training Thursday\""}, or send a ref from another answer.`;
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

// One reply on the site: the team, the player and what the reply is kept against.
const keyOf = (p) => `${p.choice.slug}|${p.player.id}|${replyKey(p.doc, p.group)}`;
// The reason an Out reply carries, as the route keeps it ("" for none).
const reasonOf = (p) => (p.status === "out" ? clip(String(p.reason || "").trim(), 80) : "");

// One reply for several players names one event for all of them: "Levi and
// Zoe, next game" is a game, not each child's own next game. Those can
// differ (a guest whose dates start later, a competition only one is in),
// and taking each one's would write one sentence to different games, so
// that's a question naming each one's. Players on different teams each go by
// their own team's schedule, so only players on one team are compared.
function sameEventForAll(ctx, r, each) {
  const teams = new Map();
  for (const x of each) teams.set(x.who.choice.slug, [...(teams.get(x.who.choice.slug) || []), x]);
  for (const xs of teams.values()) {
    const keys = xs.map((x) => x.groups.map((g) => replyKey(x.who.doc, g)).sort().join("|"));
    if (new Set(keys).size < 2) continue;
    const its = (x) => (x.groups.length ? x.groups.map((g) => `${groupName(x.who.doc, g, ctx.todayISO)} (ref ${groupRef(g)})`).join(" and ") : "nothing");
    // First names, unless two of them share one (Sam S. and Sam T.).
    const first = (x) => firstName(x.who.player.name);
    const name = (x) => (xs.filter((y) => first(y) === first(x)).length > 1 ? x.who.player.name : first(x));
    const words = [r.event, r.date].filter(Boolean).join(" ") || r.what || "that";
    throw new ToolError(`${quote(words, 60)} isn't the same event for each of them: for ${xs.map((x) => `${name(x)} it's ${its(x)}`).join("; for ")}. Which one? Name it (its ref will do), or reply for each player on their own.`);
  }
}

// A pick taken only by reading a weekday's short form as the day before a
// name's word (refs.js findEvent `shortDay`: Ava's Sunday game against
// Valley, for "the Sun Valley game") when another of the person's teams
// has that name on its schedule (Sam's team plays Sun Valley): the words
// may name that team's game. With someone on that team in the reply too,
// this one is only a note and theirs goes; with nobody there, it's asked.
// "My kids, the Sun Valley game" once wrote Ava's game too, weeks before
// Sam's. `each`: what eventsFor found for each player.
async function shortDayElsewhere(ctx, teamArg, each) {
  for (const x of each) {
    if (!x.shortDay) continue;
    const { docs } = await teamDocs(ctx, replyTeams(ctx, teamArg), { hat: (c) => (hatOn(c, "coach") ? "coach" : "parent") });
    const there = docs.filter(({ choice, doc }) => choice.slug !== x.who.choice.slug && holdsPair(doc, x.shortDay.pair, ctx.todayISO)).map(({ choice }) => choice);
    if (!there.length) continue;
    if (there.some((c) => each.some((y) => y.who.choice.slug === c.slug))) { x.groups = []; x.none = x.shortDay.ask.error; continue; }
    throw new ToolError(`For ${callName(x.who.doc, x.who.player)}${x.where}: ${x.shortDay.ask.error} "${x.shortDay.pair}" is a name on ${listWords(there.map((c) => c.teamName))}'s schedule.`);
  }
}

// A guest's reply to one game of a round whose other game is on a day
// outside their dates: the one reply is kept on that game too (the rsvp
// route copies it), so the person is told they aren't playing it.
function offDates(p, todayISO) {
  const t = p.group.alsoCovers;
  if (!t || !isISODate(t.dateISO) || activeOn(p.player, t.dateISO)) return "";
  return ` ${p.player.name} isn't playing ${t.side ? t.side + " " : ""}vs ${t.opponent || "TBC"} on ${fmtDay(t.dateISO, todayISO)}: it's outside their guest dates, though the site keeps this one reply on that game too.`;
}

// A span from today, when one of today's events is under way: some of its
// games have kicked off and others are still to come. The site keeps one
// reply for all of them, so changing it would change the reply for games
// already played. Left out of the span's list, saying so, with its ref in
// case the person wants it changed all the same.
// Which games have kicked off is said as refs.js says it (kickOffWords).
function underWay(g, its, name, ctx) {
  return `${its} (ref ${groupRef(g)}) is under way now: ${kickOffWords(g, ctx.nowHHMM)}. The site keeps one reply for all of it, so it's left out for ${name}. If the person wants that reply changed too, add a reply with its ref.`;
}

// Two requests for one reply on the site (`was` to be sent, `p` another):
// the same answer, or a question. A reason given with only one of them is
// kept. The question names the two answers in the order they were asked.
const sameAnswer = (a, b) => a.status === b.status && !(reasonOf(a) && reasonOf(b) && fold(reasonOf(a)) !== fold(reasonOf(b)));
function oneAnswer(was, p) {
  const first = callName(p.doc, p.player), what = oneReplyFor(p.doc, p.group);
  const [x, y] = (was.i ?? 0) <= (p.i ?? 0) ? [was, p] : [p, was];
  if (was.status !== p.status) {
    throw new ToolError(`The site keeps one reply for ${first} for ${what}, so it can't be ${x.status} for one and ${y.status} for the other. Which should it be?`);
  }
  if (!sameAnswer(was, p)) {
    throw new ToolError(`The site keeps one reply for ${first} for ${what}, so it holds one reason: ${quote(reasonOf(x), 80)} or ${quote(reasonOf(y), 80)}?`);
  }
  if (!reasonOf(was) && reasonOf(p)) was.reason = p.reason;
}

// A reply to one game of a round split over two days, when the one reply
// held a different answer before (given for the other day, perhaps): it is
// now this answer for both games, and the person is told, as they may have
// meant a different one for each day. "" when nothing changed but this.
function wasBefore(p, before, entry, name) {
  if (!before?.status) return "";
  const word = (e) => (e.status === "in" ? "In" : `Out (${clip(e.reason, 80) || "Away"})`);
  const now = p.status === "clear" ? null : { status: p.status, reason: entry?.reason || reasonOf(p) || "Away" };
  if (now && now.status === before.status && (now.status === "in" || fold(now.reason) === fold(before.reason || "Away"))) return "";
  return ` ${name}'s reply was ${word(before)}; it's now ${now ? word(now) : "cleared"} for ${oneReplyFor(p.doc, p.group)}.`;
}

// The events the players in a reply have between two days, of the kind
// said, team by team: [{ choice, doc, groups }], each team once.
function teamsSpan(ctx, people, from, to, what) {
  const seen = new Map();
  for (const who of people) if (!seen.has(who.choice.slug)) seen.set(who.choice.slug, { choice: who.choice, doc: who.doc });
  return [...seen.values()].map((t) => ({ ...t, groups: from <= to ? inSpan(ctx, t.doc, from, to, what) : [] }));
}

// Events as a question names them, each with its ref, and the team's name
// when the person has several. "" for none.
// At most LIST_MAX a team, then how many more: a long span's list would
// bury the question.
const LIST_MAX = 15;
function eventList(ctx, teams, kindWord = "event") {
  const many = ctx.person.teams.length > 1;
  const more = (t) => (t.groups.length > LIST_MAX ? `; and ${t.groups.length - LIST_MAX} more` : "");
  const named = (t) => t.groups.slice(0, LIST_MAX).map((g) => `${groupName(t.doc, g, ctx.todayISO)} (ref ${groupRef(g)})`).join("; ") + more(t);
  const lines = teams.filter((t) => t.groups.length).map((t) => (many ? `${t.choice.teamName}: ${named(t)}` : named(t)));
  return lines.length ? lines.join(". ") : `no ${kindWord}`;
}

// A span of days in words, as a question says it: "Sat 12 Dec only",
// "Sat 12 Dec to Sun 13 Dec".
const daysWords = (from, to, todayISO) => (from === to ? `${fmtDay(from, todayISO)} only` : `${fmtDay(from, todayISO)} to ${fmtDay(to, todayISO)}`);

// How a reply named its event (lib/mcp/plain.js). `fits(group)`: whether
// what the finder found for it is saved now, which it is only when a ref
// named it (one event, dated). `people`: who the reply is for (findPeople),
// whose teams' events a question about the words names.
function replyRead(r, ctx, people) {
  const span = explicitRange(r.from, r.to, ctx.todayISO);
  if (span) return spanRead(r, ctx, people, span);
  // "Saturday and Sunday": two days, so two events, and a reply is for one.
  const joined = joinedDays(r.event, ctx.todayISO) || joinedDays(r.date, ctx.todayISO);
  if (joined) throw new ToolError(twoDays(ctx, r, people, joined));
  const read = plainEvent({ event: r.event, date: r.date, what: r.what }, ctx.todayISO, ctx.nowHHMM);
  // Only a ref saves: words, however plain, are read back with the event's
  // ref for the person to confirm. Deciding when words were plain enough to
  // save at once never settled: each rule let some new phrasing write the
  // wrong event.
  return { ...read, fits: () => !!read.ref };
}

// Two or more days named in one reply's event. Each day's events are named
// with their refs, and how to send them: a reply each, or from and to with
// what when the days run on. "Which day is it?" once read as if the person
// had said two different things.
function twoDays(ctx, r, people, isos) {
  const runOn = isos.every((d, k) => !k || daysBetween(isos[k - 1], d) === 1);
  const what = r.what || "everything";
  const each = isos.map((d) => `${fmtDay(d, ctx.todayISO)}: ${eventList(ctx, teamsSpan(ctx, people, d, d, what), KIND_WORD[what])}`);
  const span = runOn ? `, or one reply with from ${isos[0]} and to ${isos[isos.length - 1]} and what (it covers every one of that kind on those days)` : "";
  return `${quote(saidOf(r), 60)} names ${isos.length} days, and a reply is for one event. ${each.join(". ")}. Send a reply for each event the person means, by its ref${span}.`;
}

// A span of days (from and to) is read back as its list of events, each with
// its ref, and saved as a reply per ref once the person has said yes to the
// list. A first or last day that may mean another day ("tomorrow" just
// after midnight, "next Saturday") is asked about first, as are words that
// pick some of its events: the span takes no notice of them (plainSpan).
// One said with a time ("from Saturday arvo") leaves out that day's events
// on the other side of it (`aside`), saying so.
function spanRead(r, ctx, people, span) {
  const what = r.what || "everything";
  const covers = (from, to) => teamsSpan(ctx, people, from, to, what).flatMap((t) => t.groups.map((g) => `${t.choice.slug}|${groupRef(g)}`));
  const edge = otherDays(r, ctx, span);
  if (edge) throw new ToolError(edge);
  const said = plainSpan({ event: r.event, date: r.date, what: r.what }, span, ctx.todayISO, { covers });
  if (said?.ask) throw new ToolError(said.ask);
  const from = span.from < ctx.todayISO ? ctx.todayISO : span.from;
  const teams = teamsSpan(ctx, people, from, span.to, what);
  const count = teams.reduce((n, t) => n + t.groups.length, 0);
  if (said?.narrow || (said?.one && count > 1)) throw new ToolError(narrowed(ctx, r, teams, from, span.to, said.one ? count : 0));
  return { span: true, fits: () => false, aside: edgeTimes(r, ctx, span) };
}

// Words beside a span that would pick some of its events ("Thursday
// training", "vs Rovers", a ref), or name one event when it holds several
// ("the game"). The span covers every event of the kind, so the person is
// asked, with each event and its ref. Dropping the words and sending from
// and to alone once replied for every game when the person meant one.
function narrowed(ctx, r, teams, from, to, count) {
  const kind = KIND_WORD[r.what || "everything"];
  const words = quote(saidOf(r), 60);
  const days = daysWords(from, to, ctx.todayISO);
  if (!teams.some((t) => t.groups.length)) {
    return `${words} beside from and to: from and to take no notice of those words, and ${days} has no ${kind}. If the person meant another day, name it on its own, without from and to.`;
  }
  const all = `${days} ${count ? `has ${count} of them` : `covers every ${kind} then`}: ${eventList(ctx, teams, kind)}.`;
  const head = count ? `${words} is one ${kind}, but ${all}` : `${words} beside from and to: from and to take no notice of those words. ${all}`;
  return `${head} If the person meant only some of them, name each on its own, by its day or its ref, without from and to. Send from and to alone only if the person says they mean all of them.`;
}

// A span's first or last day that may mean another day: "tomorrow" or
// "tonight" just after midnight, or "next Saturday" (the 12th or the 19th).
// The question names both readings. Null when there's nothing to ask.
function otherDays(r, ctx, span) {
  const shift = (said, iso) => {
    const late = lateNight(said, ctx.todayISO, ctx.nowHHMM);
    if (late) return { why: late, iso: addDaysISO(iso, -1) };
    const next = nextWeekIn(said, ctx.todayISO);
    return next ? { why: next.why, iso: next.otherDay } : null;
  };
  const a = r.from ? shift(r.from, span.from) : null, b = r.to ? shift(r.to, span.to) : null;
  if (!a && !b) return null;
  const clamp = (iso) => (iso < ctx.todayISO ? ctx.todayISO : iso);
  const read = { from: clamp(span.from), to: span.to };
  const alt = { from: clamp(a ? a.iso : span.from), to: b ? b.iso : span.to };
  if (alt.from === read.from && alt.to === read.to) return null;
  const why = [...new Set([a?.why, b?.why].filter(Boolean))].join(" ");
  const either = alt.from <= alt.to ? `${daysWords(read.from, read.to, ctx.todayISO)}, or ${daysWords(alt.from, alt.to, ctx.todayISO)}` : daysWords(read.from, read.to, ctx.todayISO);
  return `Not saved yet. ${why} Which days: ${either}? Ask the person, then send from and to as dates.`;
}

// A span's first or last day said with a time or a part of the day ("from
// Saturday arvo", "until Thursday 5pm"): from and to take whole days, so
// that day's events on the other side of the time would be in the list
// too. "From Saturday arvo" once wrote Saturday's 8:30am game, and then
// asked about it in a way that, answered, only asked again. Returns
// `aside(g)`: why an event is left out of the read-back (the read-back
// names it with its ref, in case the person means it too), or "".
function edgeTimes(r, ctx, span) {
  const start = (g) => [g.time, ...(g.games || []).map((f) => f.time)].filter(Boolean).sort()[0] || "";
  const from = r.from && edgeTime(r.from);
  const to = r.to && edgeTime(r.to, true);
  return (g) => {
    const before = from && g.dateISO === span.from && !(start(g) >= from);
    const after = to && g.dateISO === span.to && !(start(g) < to);
    if (!before && !after) return "";
    const said = quote(before ? r.from : r.to, 40);
    if (!start(g)) return `has no start time yet, so it may not be ${before ? "after" : "before"} ${said}`;
    return before ? `starts before ${said}` : `starts after ${said}`;
  };
}

// A reply's words as said for one player: the player's own name with 's
// ("Sam's game on Saturday", for Sam) says only whose it is, so it's taken
// out. A span said only in words ("the next two weeks", "training next
// week") is read as from and to, as if they'd been given.
function asSaid(ctx, r, people) {
  const p = people.length === 1 ? people[0].player : null;
  const event = p ? withoutOwn(r.event, [firstName(p.name), p.name, callName(people[0].doc, p)]) : r.event;
  const out = { ...r, event };
  if (!r.from && !r.to) {
    const span = spanInWords({ event, date: r.date, what: r.what }, ctx.todayISO);
    if (span) return { ...out, from: span.from, to: span.to, what: span.what || r.what };
  }
  return out;
}

// `text` without any of `names` said with 's ("Sam's game" for Sam).
function withoutOwn(text, names) {
  const ns = [...new Set(names.map((x) => String(x || "").trim()).filter(Boolean))];
  if (!text || !ns.length) return text;
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return String(text).replace(new RegExp(`(^|[^\\p{L}])(?:${ns.map(esc).join("|")})(?:'s|’s|s')(?=[^\\p{L}]|$)`, "giu"), "$1 ").replace(/\s+/g, " ").trim();
}

// What else the person may have meant by "next Saturday" (plain.js
// nextWeekWhy): the same kind of event a week on, with its ref, or that
// there's none. "" when the words didn't say such a day.
function otherWeekLine(ctx, read, doc, group, games = false) {
  if (!read?.otherDay) return "";
  const kind = group.kind === "game" ? "game" : group.what === "carnival" ? "carnival" : group.what === "event" ? "event" : "training";
  const gs = inSpan(ctx, doc, read.otherDay, read.otherDay, kind);
  const day = fmtDay(read.otherDay, ctx.todayISO);
  const each = gs.flatMap((g) => (games && g.kind === "game" ? g.games.map((f) => `${gameName(doc, g, f, ctx.todayISO)} (ref ${gameRef(f)})`) : [`${groupName(doc, g, ctx.todayISO)} (ref ${groupRef(g)})`]));
  return each.length ? ` If they meant ${day}, that's ${each.join(" or ")}.` : ` ${day} has no ${KIND_WORD[kind]}.`;
}

// A team's events on one day, each named with its ref: of the kind a ref
// named (a game's day: its games; a session's: everything), and for a duty
// each game of a pair by its own ref. What an answer about a ref from
// another team names as the child's own that day.
function ownThatDay(ctx, doc, iso, kind, games = false) {
  if (!isISODate(iso)) return [];
  return inSpan(ctx, doc, iso, iso, kind === "game" ? "game" : "everything").flatMap((g) => (games && g.kind === "game"
    ? g.games.map((f) => `${gameName(doc, g, f, ctx.todayISO)} (ref ${gameRef(f)})`)
    : [`${groupName(doc, g, ctx.todayISO)} (ref ${groupRef(g)})`]));
}

// A ref that isn't on the schedule of any team the change is for, but is
// on another of the person's teams: "That ref is U10 Red's game (Round 3 vs
// Bulls, Sat 12 Dec 10am); Sam is on U8 White, whose game that day is Round
// 9 vs Rovers, Sat 12 Dec 8:30am (ref game:f1)." Said as such, never as
// the event having gone, and as a question for the person: "or name Ava as
// the player" once read as a swap the assistant could make alone, and it
// put Ava out when the person had said Sam. `slugs`: the teams looked at;
// `who`: the player named, if one; `games`: for a duty, each game of a
// pair by its own ref. Null otherwise.
async function refElsewhere(ctx, ref, slugs, who = "", { games = false } = {}) {
  if (!ref) return null;
  const holds = (doc) => (ref.kind === "game" ? (doc?.fixtures || []).some((f) => f.id === ref.id) : (doc?.sessions || []).some((x) => x.id === ref.id));
  const { docs } = await teamDocs(ctx, replyTeams(ctx, null), { hat: (c) => (hatOn(c, "coach") ? "coach" : "parent") });
  if (docs.some(({ choice, doc }) => slugs.includes(choice.slug) && holds(doc))) return null;
  const there = docs.find(({ choice, doc }) => !slugs.includes(choice.slug) && holds(doc));
  if (!there) return null;
  const text = `${ref.kind}:${ref.id}${ref.occ ? `@${ref.occ}` : ""}`;
  const found = findEvent(there.doc, { event: text }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM });
  const g = found.group;
  const name = !g ? "" : found.game && g.games.length > 1 ? gameName(there.doc, g, found.game, ctx.todayISO) : groupName(there.doc, g, ctx.todayISO);
  const day = found.game?.dateISO || g?.dateISO || "";
  const here = docs.filter(({ choice }) => slugs.includes(choice.slug));
  const herePlace = listWords(here.map(({ choice }) => choice.teamName));
  const kids = (hatOn(there.choice, "parent")?.playerIds || []).map((id) => (there.doc.players || []).find((p) => p.id === id)).filter(Boolean).map((p) => callName(there.doc, p));
  const kind = ref.kind === "game" ? "game" : "event";
  const theirs = `That ref is ${there.choice.teamName}'s ${kind}${name ? ` (${name})` : ""}`;
  const other = kids.length ? `${orWords(kids)}'s (the ${there.choice.teamName} one)` : `a ${there.choice.teamName} player's`;
  const then = "then call again with that one's player and ref";
  if (!who) return `Nothing was saved. ${theirs}, not ${herePlace}'s. Ask the person which they mean, ${herePlace}'s or ${other}, ${then}.`;
  const own = here.flatMap(({ doc }) => ownThatDay(ctx, doc, day, kind, games));
  const ownLine = own.length ? `, whose ${kind}${own.length > 1 ? "s" : ""} that day ${own.length > 1 ? "are" : "is"} ${own.join(" and ")}` : isISODate(day) ? `, which has no ${kind} that day` : "";
  return `Nothing was saved. ${theirs}; ${who} is on ${herePlace}${ownLine}. Ask the person whether they mean ${who}'s ${kind}, or ${other}, ${then}.`;
}

// A kind word said with plain words ("the match on Sunday") that another
// event that day has in its title (the "Charity match vs Wolves") tells
// them apart no better than the day alone, which asks: so it asks too,
// naming both with their refs (lib/mcp/plain.js kindTwins).
function sameDayTitles(ctx, r, who, where, g, read, many) {
  const twins = kindTwins(who.doc, read, g, ctx.todayISO);
  if (!twins.length) return;
  const all = [g, ...twins].map((x) => `${groupName(who.doc, x, ctx.todayISO)} (ref ${groupRef(x)})`);
  const ask = `${quote(saidOf(r), 60)} could be ${all.length} things on ${fmtDay(g.dateISO, ctx.todayISO)}: ${all.join("; ")}. Which one?`;
  throw new ToolError(many ? `For ${callName(who.doc, who.player)}${where}: ${ask}` : ask);
}

// A ref sent with players on two teams ("my kids" with the ref of one
// child's game) names only one team's event. The others' replies aren't
// saved, and that's said as such, never as the event having gone: "That
// game isn't on the team's schedule any more" read as if all was done.
// Their own event that day is named with its ref, for the person to say
// whether they meant it too.
function otherTeamsRef(ctx, who, where, name, each) {
  const hit = each.find((x) => x.groups.length);
  const there = [...new Set(each.filter((x) => x.groups.length).map((x) => x.who.choice.teamName))];
  const g = hit.groups[0];
  const own = ownThatDay(ctx, who.doc, g.dateISO, g.kind === "game" ? "game" : "event");
  const kind = g.kind === "game" ? "game" : "event";
  const theirs = own.length ? ` ${name}'s own ${kind}${own.length > 1 ? "s" : ""} that day ${own.length > 1 ? "are" : "is"} ${own.join(" and ")}: ask the person if they mean ${own.length > 1 ? "one of those" : "that"} for ${name} too.` : isISODate(g.dateISO) ? ` ${name} has nothing on that day.` : "";
  return `${name}${where}: not saved. That ref is ${listWords(there)}'s event, not ${who.choice.teamName}'s.${theirs}`;
}

// The words a reply named its event by, as said.
const saidOf = (r) => [r.event, r.date].filter(Boolean).join(" ") || (r.from || r.to ? [r.from && `from ${r.from}`, r.to && `to ${r.to}`].filter(Boolean).join(" ") : "") || r.what || "that";

// How a read-back says an event of today's that has begun, so the person
// isn't asked about it as if it were still to come: ", which finished
// earlier today", ", which is under way now", or "".
function begunNote(g, ctx) {
  const w = begunWords(g, ctx.todayISO, ctx.nowHHMM);
  return !w ? "" : w === "under way now" ? ", which is under way now" : `, which ${w}`;
}

// The status and reason a reply is sent with, as a read-back says to send
// it again: status "out" and reason "Away".
const howSent = (r) => `status "${r.status}"${r.status === "out" && String(r.reason || "").trim() ? ` and reason ${quote(clip(r.reason, 80), 80)}` : ""}`;

// What replies named by words (or a span) were read as, for the person to
// confirm, with nothing saved: each event with its ref and, when it matters
// (several children or teams), whose it is, and how to send it back: one
// event's ref as the event, or for several, one reply per ref with its
// player. It asks the assistant to ask: the read may be a guess. `people`:
// each reply's players, so a line for only some of them names its player
// ("my kids", with only Sam's team playing then). `more`: other replies in
// the request, also not saved.
function readBack(ctx, replies, unsure, { more = false, reads = [], people = [] } = {}) {
  const lines = new Map();
  for (const p of unsure) {
    const k = `${p.i}|${p.choice.slug}|${groupRef(p.group)}`;
    if (!lines.has(k)) lines.set(k, { p, names: [], n: 0 });
    const line = lines.get(k);
    const name = callName(p.doc, p.player);
    if (!line.names.includes(name)) line.names.push(name);
    line.n++;
  }
  const xs = [...lines.values()];
  if (xs.length > READ_BACK_MAX) throw new ToolError(`That's ${xs.length} events, too many to check with the person at once. Ask them for a shorter span, or which events they mean.`);
  const event = (x) => `${groupName(x.p.doc, x.p.group, ctx.todayISO)}${begunNote(x.p.group, ctx)} (ref ${groupRef(x.p.group)})`;
  const said = (x) => quote(saidOf(replies[x.p.i]), 80);
  const tail = more ? " Nothing else in this request was saved either, so send the other replies again with it." : "";
  // Why plain-sounding words were read as they were ("tomorrow" just after
  // midnight).
  const why = [...new Set(xs.map((x) => reads[x.p.i]?.why).filter(Boolean))].map((w) => ` ${w}`).join("");
  // "Next Saturday": what's on the Saturday after, too.
  const alt = (x) => otherWeekLine(ctx, reads[x.p.i], x.p.doc, x.p.group);
  // Sent back beside a ref, from and to would only ask again.
  const span = xs.some((x) => reads[x.p.i]?.span) ? " and no from or to" : "";
  if (xs.length === 1) {
    const x = xs[0];
    const all = x.n >= (people[x.p.i]?.length || 0);
    const with_ = `with ${all ? "" : `player "${listWords(x.names)}" and `}event "${groupRef(x.p.group)}"${span}`;
    if (alt(x)) return `Not saved yet. I read ${said(x)} as ${event(x)}.${why}${alt(x)} Ask the person which they mean, then call set_availability again with that one's ref as the event${all ? "" : `, and player "${listWords(x.names)}"`}${span}.${tail}`;
    return `Not saved yet. I read ${said(x)} as ${event(x)}.${why} Ask the person if that's the one. If they say yes, call set_availability again ${with_}; if not, ask which one they mean.${tail}`;
  }
  const teams = ctx.person.teams.length > 1;
  const whose = (x) => `${listWords(x.names)}${teams ? ` (${x.p.choice.teamName})` : ""}`;
  const named = new Set(xs.map(whose)).size > 1;
  const bySaid = new Map();
  for (const x of xs) bySaid.set(said(x), [...(bySaid.get(said(x)) || []), x]);
  const read = [...bySaid.entries()].map(([words, ys]) => `I read ${words} as${ys.length > 1 ? ":" : ""} ${ys.map((x) => `${named ? `for ${whose(x)}, ` : ""}${event(x)}`).join("; ")}.`).join(" ");
  const same = new Set(xs.map((x) => howSent(replies[x.p.i]))).size === 1;
  const calls = xs.map((x) => `player "${listWords(x.names)}" with event "${groupRef(x.p.group)}"${same ? "" : ` and ${howSent(replies[x.p.i])}`}`).join("; ");
  const alts = [...new Set(xs.map((x) => (alt(x) ? `${whose(x)}:${alt(x)}`.replace(/: If they/, ": if they") : "")).filter(Boolean))].map((l) => ` ${l}`).join("");
  const parts = xs.length > MAX_REPLIES ? ` That's ${xs.length} replies: send them in calls of up to ${MAX_REPLIES} replies each.` : "";
  return `Not saved yet. ${read}${why}${alts} Ask the person if those are the ones. If they say yes, call set_availability again with one reply per ref${span}${same ? `, each with ${howSent(replies[xs[0].p.i])}` : ""}: ${calls}.${parts} If not, ask which ones they mean.${tail}`;
}

// A game whose duties can't change (cancelled, played, or already gone),
// named with its ref, and what the person may mean instead, each with its
// ref: the same round's other game, when it's still on, then the next game
// still on from the gone game's day. "That game is cancelled" once left them
// guessing which game had been read; looking from today once offered a
// Wednesday cup game for "Saturday", and passed over the round's other half
// on the Sunday.
function gameGone(ctx, doc, group, f) {
  const gone = f.status === "cancelled" ? "is cancelled" : "has been played";
  const head = `${gameName(doc, group, f, ctx.todayISO)} (ref ${gameRef(f)}) ${gone}, so its duties can't change.`;
  const live = (x) => !!x && x !== f && isISODate(x.dateISO) && x.dateISO >= ctx.todayISO && x.status !== "cancelled" && x.status !== "played";
  const twin = twinOf(doc, f);
  const from = isISODate(f.dateISO) && f.dateISO > ctx.todayISO ? f.dateISO : ctx.todayISO;
  const later = (doc.fixtures || [])
    .filter((x) => live(x) && x !== twin && !x.carnivalId && x.dateISO >= from)
    .filter((x) => !f.side || !x.side || x.side === f.side)
    .sort((x, y) => `${x.dateISO} ${x.time || ""}`.localeCompare(`${y.dateISO} ${y.time || ""}`));
  const named = (x) => {
    const r = findEvent(doc, { event: gameRef(x) }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM, kinds: ["game"] });
    return r.group ? `${gameName(doc, r.group, r.game || x, ctx.todayISO)} (ref ${gameRef(x)})` : "";
  };
  const half = live(twin) ? named(twin) : "";
  const next = later.length ? named(later[0]) : "";
  if (!half && !next) return head;
  if (!half || !next) {
    const g = half ? twin : later[0];
    return `${head} ${half ? `The same round's other game is still on: ${half}` : `The next game still on is ${next}`}. Ask the person if they mean that one; if they do, call set_duty again with event "${gameRef(g)}".`;
  }
  return `${head} Still on: the same round's other game, ${half}; and the next game, ${next}. Ask the person which one they mean, if either, then call set_duty again with that one's ref as the event.`;
}

// Two or more days named for one duty ("Saturday and Sunday"): a duty is
// one game's, so each day's games are named with their refs to pick from.
async function dutyDays(ctx, teamArg, a, isos) {
  const { docs } = await teamDocs(ctx, readTeams(ctx, teamArg));
  const many = docs.length > 1;
  const day = (d) => {
    const each = docs.flatMap(({ choice, doc }) => inSpan(ctx, doc, d, d, "game")
      .flatMap((g) => g.games.map((f) => `${gameName(doc, g, f, ctx.todayISO)}${many ? ` (${choice.teamName})` : ""} (ref ${gameRef(f)})`)));
    return `${fmtDay(d, ctx.todayISO)}: ${each.length ? each.join("; ") : "no game"}`;
  };
  const said = [a.event, a.date].filter(Boolean).join(" ");
  return `${quote(said, 60)} names ${isos.length} days, and a duty is for one game. ${isos.map(day).join(". ")}. Which one? Call set_duty once for each game the person means, with its ref as the event.`;
}

// The team a duty's `player` is on, when the person is on several teams and
// the name fits a child on just one of them (as set_availability finds
// players, findPeople): "fruit for Ava's game tomorrow" is Ava's team's
// game, not a "which team?" question. Null otherwise, and anything unsure
// about the name is left for the duty's own checks to ask.
async function playerTeam(ctx, player) {
  if (!String(player || "").trim() || ctx.person.teams.length < 2) return null;
  try {
    const found = await findPeople(ctx, player, null);
    const slugs = [...new Set(found.map((x) => x.choice.slug))];
    return slugs.length === 1 ? slugs[0] : null;
  } catch (e) {
    if (e instanceof ToolError) return null;
    throw e;
  }
}

export const FAMILY_TOOLS = [
  {
    name: "set_availability",
    title: "Reply in or out",
    description: "Mark players in or out (or clear the reply) for games, training, events or carnivals. A family replies for its own children (and itself if it plays); a coach for anyone on the team. One reply covers both games of a paired round; a carnival is one reply for the day. A reply saves only when its event is a ref from another answer. Anything else (a day, \"next game\", from/to) saves nothing and answers \"Not saved yet\" with each event it read and its ref: say them back in a few words (name, day, time; never the ref) and wait for a yes, then call again with that ref as the event (for several, one reply per ref, each with its player). If they say no, ask which they mean. A ref for an event the person picked from get_schedule or get_event can be sent at once. from/to with what list every event of that kind on those days: use them only when the person means all of them, never in place of the event they named. Give days as the person said them (\"Saturday arvo\"), not as dates. Reasons are kept only on an Out reply.",
    scope: "write", roles: ROLES, annotations: WRITE,
    input: {
      replies: z.array(z.object({
        player: z.string().min(1).max(120).describe("Who: a name, several (\"Sam and Ava\"), \"me\" or \"my kids\"."),
        event: z.string().max(300).optional().describe("Which: a ref from another answer, sent alone as printed (\"game:f1\"), which saves; or the person's words (\"Saturday\", \"next game\", \"training Thursday\", \"vs Rovers\"), which are read back with the event's ref to confirm first."),
        date: z.string().max(30).optional().describe("Its date, if not in `event`."),
        what: z.enum(["game", "training", "event", "carnival", "everything"]).optional().describe("What sort of event; \"everything\" for all of them that day or span."),
        from: z.string().max(30).optional().describe("For every event of `what` over several days: the first day, as the person said it. Only when they mean all of them. The events are read back, each with its ref, to confirm first. Beside a span, `event` may only say the same span again (\"this weekend\"); words, a ref or a `date` that pick some of its events are asked about."),
        to: z.string().max(30).optional().describe("For a span of days: the last, as the person said it."),
        status: z.enum(["in", "out", "clear"]).describe("in, out, or clear to remove the reply."),
        reason: z.string().max(200).optional().describe("Why out: Away, Sick, Injured, School event, or a short note (kept to 80 characters).")
      })).min(1).max(MAX_REPLIES),
      team
    },
    async run(a, ctx) {
      const plan = [];
      // What else to say: a line, or for a request that wasn't sent to its
      // event, { key, text, status, reason, i, who, group, past? }: said
      // only if that reply isn't sent after all through the round's other
      // game (its `key`), whose line says so.
      const notes = [];
      const reads = [], whoFor = [];
      for (const [i, said] of a.replies.entries()) {
        const people = await findPeople(ctx, said.player, a.team, { notes });
        whoFor[i] = people;
        const r = asSaid(ctx, said, people);
        const read = replyRead(r, ctx, people);
        reads[i] = read;
        // A ref from another of the person's teams, for a player not on it.
        const away = read.ref && await refElsewhere(ctx, read.ref, [...new Set(people.map((p) => p.choice.slug))], people.length === 1 ? callName(people[0].doc, people[0].player) : "");
        if (away) throw new ToolError(away);
        // Players on more than one team: each team's schedule is its own.
        const many = new Set(people.map((p) => p.choice.slug)).size > 1;
        const each = [];
        for (const who of people) {
          const where = ctx.person.teams.length > 1 ? ` (${who.choice.teamName})` : "";
          try {
            each.push({ who, where, ...eventsFor(ctx, who.doc, r, { many, playerId: who.player.id }) });
          } catch (e) {
            if (!(e instanceof ToolError)) throw e;
            // Which child's team the question is about, when there are
            // several, and why plain words may mean another day.
            const said = read.why ? `${e.message} ${read.why}` : e.message;
            if (many) throw new ToolError(`For ${callName(who.doc, who.player)}${where}: ${said}`);
            throw read.why ? new ToolError(said) : e;
          }
        }
        await shortDayElsewhere(ctx, a.team, each);
        sameEventForAll(ctx, r, each);
        // A ref is one team's event. Found on two of the players' teams (ids
        // can repeat across teams), it can't say which.
        const onTeams = new Set(each.filter((x) => x.groups.length).map((x) => x.who.choice.slug));
        if (read.ref && onTeams.size > 1) throw new ToolError(`That ref is on more than one team's schedule. Reply for one player at a time, or name the team.`);
        for (const { who, where, groups, none, span } of each) {
          const name = callName(who.doc, who.player);
          if (!groups.length && read.ref && onTeams.size) { notes.push(otherTeamsRef(ctx, who, where, name, each)); continue; }
          if (!groups.length) { notes.push(none ? `${name}${where}: ${none}` : `Nothing on then for ${name}${where}.`); continue; }
          for (const g of groups) {
            const asked = { key: keyOf({ ...who, group: g }), status: r.status, reason: r.reason, i, who, group: g };
            const its = groupName(who.doc, g, ctx.todayISO);
            if (g.dateISO && g.dateISO < ctx.todayISO) { notes.push({ ...asked, past: true, text: `${its} has already happened, so ${name}'s reply wasn't changed.` }); continue; }
            // What the player isn't asked about (a cancelled round, a guest
            // outside their dates) is only a note, before anything below
            // could turn the whole span into a question about it.
            const why = notAskedWhy(who.doc, g, who.player, ctx.todayISO);
            if (why) { notes.push({ ...asked, text: `${its}: ${why}` }); continue; }
            // A span from today leaves out of its list what has already
            // started or finished today, as a past day's are left out: "out
            // from today, he broke his arm at training" isn't a reply for the
            // training he was at. Named on its own (its ref), it can still be
            // changed. So does a span's first or last day said with a time
            // leave out that day's events on the other side of it.
            const begun = span && begunToday(g, ctx.todayISO, ctx.nowHHMM);
            if (begun === "partly") { notes.push({ ...asked, past: true, text: underWay(g, its, name, ctx) }); continue; }
            if (begun) { notes.push({ ...asked, past: true, text: `${its} (ref ${groupRef(g)}) has already ${begun} today, so it's left out for ${name}. If the person means it too, add a reply with its ref.` }); continue; }
            const aside = span && read.aside?.(g);
            if (aside) { notes.push({ ...asked, text: `${its} (ref ${groupRef(g)}) ${aside}, so it's left out. If the person means it too, add a reply with its ref.` }); continue; }
            const sure = read.fits(g);
            if (!sure && !span) sameDayTitles(ctx, r, who, where, g, read, many);
            plan.push({ ...who, group: g, status: r.status, reason: r.reason, i, sure });
          }
        }
      }
      // The site keeps one reply per player for a round's two games, even
      // when the sides play on different days, and for a carnival's day. Two
      // answers for the same one would leave only the last, so two different
      // answers are a question, and so are two different reasons, as the one
      // reply holds one; the same answer twice is sent once.
      const seen = new Map();
      const unique = [];
      for (const p of plan) {
        const k = keyOf(p);
        const was = seen.get(k);
        if (!was) { seen.set(k, { ...p }); unique.push(seen.get(k)); continue; }
        oneAnswer(was, p);
        was.sure = was.sure && p.sure;
      }
      // So is a request for a game that has already happened (or started
      // today) when the round's other game is still to come: the reply sent
      // there is kept on the past game too (the rsvp route copies it), so
      // "out on Saturday" and "in on Sunday" can't both stand. The same
      // answer is said once, by the other game's line.
      for (const n of notes) {
        if (typeof n === "string" || !seen.has(n.key)) continue;
        const was = seen.get(n.key);
        if (n.past) oneAnswer(was, { ...n.who, group: n.group, status: n.status, reason: n.reason, i: n.i });
        // A request the player isn't asked for (a guest's other day) is said
        // when it asked for something else.
        if (n.past || sameAnswer(was, n)) n.covered = true;
      }
      // A reply whose event wasn't named by a ref (one event, dated) is read
      // back with its ref, and nothing in the request is saved. What
      // couldn't be sent anyway (another child's team has nothing then, a
      // span's event already under way) is said too, so it isn't lost while
      // the person is asked.
      const unsure = unique.filter((p) => !p.sure);
      const noted = () => [...new Set(notes.map((n) => (typeof n === "string" ? n : n.covered ? "" : n.text)).filter(Boolean))];
      if (unsure.length) throw new ToolError([readBack(ctx, a.replies, unsure, { more: unique.length > unsure.length, reads, people: whoFor }), ...noted()].join("\n"));
      if (unique.length > MAX_REPLIES) throw new ToolError(`That's ${unique.length} replies, more than ${MAX_REPLIES} at once. Send them in calls of up to ${MAX_REPLIES}.`);
      const done = [];
      for (const p of unique) {
        // The one reply as it stood, for a round split over two days.
        const before = p.group.alsoCovers ? (p.group.games[0].availability || {})[p.player.id] || null : null;
        const entry = await sendReply(ctx, p);
        const name = callName(p.doc, p.player);
        const status = p.status === "clear" ? "reply cleared" : p.status === "out" ? `out (${entry?.reason || clip(p.reason, 80) || "Away"})` : "in";
        const pair = p.group.kind === "game" && p.group.games.length > 1 ? ` This covers both the ${listWords(p.group.games.map((f) => f.side))} games.` : "";
        done.push(`${name}: ${status} for ${groupName(p.doc, p.group, ctx.todayISO)}${ctx.person.teams.length > 1 ? ` (${p.choice.teamName})` : ""}.${pair}${offDates(p, ctx.todayISO)}${wasBefore(p, before, entry, name)}`);
        if (p.status === "in" && p.reason) notes.push(`The site only keeps a note on an Out reply, so "${clip(p.reason, 60)}" wasn't saved: tell the coach directly.`);
      }
      const said = noted();
      if (!done.length) throw new ToolError(said.join(" ") || "No reply was changed.");
      return [...done, ...said].join("\n");
    }
  },

  {
    name: "set_duty",
    title: "Take or assign a duty",
    description: "Take, hand back, assign or clear a game's duty: fruit, jerseys, or in goal. A family can take fruit or jerseys for its own child when nobody has it, and hand back its own; only a coach assigns anyone, clears a duty, or sets who's in goal. In a paired round each side's game has its own duties and its own ref, so name the side. One game per call. Saved only when the event is a game's ref from another answer. Anything else, and no event (the next game), saves nothing and answers \"Not saved yet\" with the game it read and its ref: say it back to the person in a few words (name, day, time; never the ref) and wait for a yes, then call again with that ref as the event. If they say no, ask which they mean. A ref for a game the person picked from get_schedule, get_event or get_duties can be sent at once.",
    scope: "write", roles: ROLES, annotations: WRITE,
    input: {
      event: z.string().max(300).optional().describe("Which game: a game's ref from another answer, sent alone as printed (\"game:f1\"), which saves; or the person's words (\"Saturday\", \"next game\", \"vs Rovers\"), read back with the game's ref to confirm first. Default: the next game, read back the same way."),
      date: z.string().max(30).optional(),
      side: z.string().max(40).optional().describe("For a squad with two sides: the side's name, or its kick-off time (\"9:30\")."),
      duty: z.enum(["fruit", "jersey", "gk"]).describe("fruit, jersey (washing the jerseys) or gk (who's in goal)."),
      action: z.enum(["take", "hand_back", "assign", "clear"]).describe("take: the family takes it; hand_back: the family gives it back; assign: a coach gives it to a player; clear: a coach empties it."),
      player: z.string().max(80).optional().describe("Whose family takes it, or who a coach assigns it to. For a family on two teams, the child's name also says which team's game."),
      team: z.string().max(80).optional()
    },
    async run(a, ctx) {
      // A family's "next game" is the next one its own child plays in.
      const forFamily = a.action === "take" || a.action === "hand_back";
      // The side may name one game of a round whose sides play on two days.
      // A player named on only one of the person's teams says which team.
      const teamArg = a.team || await playerTeam(ctx, a.player);
      // "Ava's game", for Ava: whose it is, which the player says already.
      const event = withoutOwn(a.event, [a.player]);
      // Words that only point ("it", "this one") name no game: asked, as the
      // next game is taken only when no event was given at all.
      const named = [event, a.date].filter((x) => String(x || "").trim());
      if (named.length && named.every((x) => saysNothing(x))) throw new ToolError(whichEvent(named, "game"));
      const joined = joinedDays(event, ctx.todayISO) || joinedDays(a.date, ctx.todayISO);
      if (joined) throw new ToolError(await dutyDays(ctx, teamArg, a, joined));
      const read = plainEvent({ event, date: a.date }, ctx.todayISO, ctx.nowHHMM);
      const away = read.ref && await refElsewhere(ctx, read.ref, readTeams(ctx, teamArg).map((c) => c.slug), String(a.player || "").trim() ? clip(a.player, 40) : "", { games: true });
      if (away) throw new ToolError(away);
      // Why plain words may mean another day ("tomorrow" just after
      // midnight), said beside any question about them too.
      const why = read.why ? ` ${read.why}` : "";
      const { choice, doc, group, game } = await findOnTeams(ctx, { team: teamArg, event: event || "next game", date: a.date, kinds: ["game"], playersOf: forFamily ? (c) => hatOn(c, "parent")?.playerIds || [] : null, side: a.side, ahead: true })
        .catch((e) => { throw e instanceof ToolError && why ? new ToolError(`${e.message}${why}`) : e; });
      // A side given with a game named by its time or ref must be that game.
      const pick = oneGame(doc, group, game, a.side, ctx.todayISO, a.event, { tool: "set_duty" });
      if (pick.error) throw new ToolError(`${pick.error}${why}`);
      const f = pick.game;
      if (f.status === "played" || f.status === "cancelled" || (f.dateISO && f.dateISO < ctx.todayISO)) throw new ToolError(gameGone(ctx, doc, group, f));
      const feats = teamFeatures(doc.team);
      const on = { fruit: feats.fruitDuty, jersey: feats.jerseyDuty, gk: feats.gkDuty }[a.duty];
      const dutyName = { fruit: "Fruit", jersey: "Jerseys", gk: "In goal" }[a.duty];
      if (!on) throw new ToolError(`${dutyName} isn't a duty this team uses.`);
      const parent = hatOn(choice, "parent"), coach = hatOn(choice, "coach");
      const own = parent?.playerIds || [], selfIds = parent?.selfIds || [];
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
          playerId = onePlayer({ own, selfIds }).id;
        }
      } else if (a.action === "take") {
        if (a.duty === "gk" && !coach) throw new ToolError("Only a coach picks who's in goal.");
        // The family's children playing this game; a parent who also plays
        // (selfIds) only when no child of theirs is.
        const mine = (doc.players || []).filter((p) => own.includes(p.id) && playing(p));
        const kids = mine.filter((p) => !selfIds.includes(p.id));
        const eligible = kids.length ? kids : mine;
        // "Me" from a family login that isn't a player itself means the
        // family, as taking a duty with no name does.
        const said = String(a.player || "").trim();
        const meIsFamily = SELF.test(fold(said)) && !selfIds.length;
        let p;
        if (said && !meIsFamily) p = onePlayer({ own, selfIds, onlyOwn: !coach });
        else if (eligible.length === 1) p = eligible[0];
        else throw new ToolError(eligible.length ? `For which child: ${orWords(eligible.map((x) => callName(doc, x)))}?` : "Which player?");
        as = own.includes(p.id) && a.duty !== "gk" ? "parent" : "coach";
        if (as === "coach" && !coach) throw new ToolError("You can only take a duty for your own child.");
        if (current && current !== p.id && as === "parent" && !own.includes(current)) throw new ToolError(`${label} is already ${shownName(doc, players.get(current))}'s${a.duty === "gk" ? "" : " family"}.`);
        playerId = p.id;
      } else {
        // hand_back: the family's own, back to nobody. Someone else's duty is
        // never handed back for them, even by a coach: emptying another
        // family's duty is a coach's "clear", asked for as such.
        if (!current) throw new ToolError(`Nobody has ${label.toLowerCase()} yet.`);
        if (!own.includes(current)) {
          throw new ToolError(`${label} is ${shownName(doc, players.get(current))}'s${a.duty === "gk" ? "" : " family's"}, not yours.${coach ? " To empty it anyway, a coach uses action clear." : ""}`);
        }
        as = a.duty === "gk" ? "coach" : "parent";
        if (as === "coach" && !coach) throw new ToolError("Only a coach changes who's in goal.");
      }

      // Saved only when the game was named by its ref. Anything else, the
      // default "next game" too, is read back with the game's ref for the
      // person to confirm. An event that day whose title has the kind word
      // said ("Sunday's match" beside the Charity match) may be the one
      // meant; it takes no duty, so the read-back names it.
      if (read.ref?.kind !== "game") {
        const twins = kindTwins(doc, read, group, ctx.todayISO);
        const words = quote([a.event, a.date].filter(Boolean).join(" ") || "next game", 80);
        const side = String(a.side || "").trim() ? ` with side ${quote(a.side, 40)}` : "";
        const teams = ctx.person.teams.length > 1;
        const also = twins.length ? ` ${fmtDay(group.dateISO, ctx.todayISO)} also has ${listWords(twins.map((x) => groupName(doc, x, ctx.todayISO)))}, which isn't a game and has no duties.` : "";
        const begun = begunNote({ dateISO: f.dateISO, time: f.time, games: [f] }, ctx);
        const head = `Not saved yet. I read ${words}${side} as ${gameName(doc, group, f, ctx.todayISO)}${begun}${teams ? ` (${choice.teamName})` : ""} (ref ${gameRef(f)}).${also}${why}`;
        const onTeam = teams ? ` and team "${choice.teamName}"` : "";
        // "Next Saturday": the game a week on, too.
        const alt = otherWeekLine(ctx, read, doc, group, true);
        if (alt) throw new ToolError(`${head}${alt} Ask the person which they mean, then call set_duty again with that one's ref as the event${onTeam}.`);
        throw new ToolError(`${head} Ask the person if that's the one. If they say yes, call set_duty again with event "${gameRef(f)}"${onTeam}; if not, ask which one they mean.`);
      }
      const res = await ctx.write(choice.slug, () => ctx.route("duty", { team: choice.slug, as, method: "POST", body: { fixtureId: f.id, duty: a.duty, playerId } }));
      if (!res.ok) throw new ToolError(routeProblem(res, "change that duty"));
      ctx.forget(choice.slug, "coach"); ctx.forget(choice.slug, "parent");
      const who = playerId ? `${shownName(doc, players.get(playerId))}${a.duty === "gk" ? "" : "'s family"}` : "nobody";
      await ctx.audit(choice.slug, `${label}: ${who}`);
      return `${endDot(`${label} is now ${who}`)}${playerId && a.duty === "gk" ? " The planner's first keeper is set to match." : ""}`;
    }
  }
];
