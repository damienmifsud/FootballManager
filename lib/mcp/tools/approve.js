// A coach's changes that wait for the coach's own yes on the site, not in the
// chat (lib/mcp/approvals.js): deleting a game or a training, removing a
// player, and changing an email that lets someone sign in (a parent's, or a
// player's own). Families' words, documents and web pages reach an
// assistant, and a model can be talked into things: these are the changes
// that can't be put back from the site or that let a stranger in.
//
// Called from the chat, a tool works out exactly what it would change, keeps
// that for approval (the thing by its id, the team by its slug) and answers
// that it's waiting, with the link to /connect. Approved there, the same tool
// runs again with what it kept (ctx.approval set by lib/mcp/server.js
// runApproved, which nothing an assistant sends can reach): it checks the
// thing is still as it was described, and makes the change as the whole-
// document save the dashboard makes (lib/mcp/tools/coachDoc.js saveDoc).
import * as z from "zod";
import { ToolError } from "@/lib/mcp/errors";
import { findEvent, gameName, gameRef, groupName } from "@/lib/mcp/refs";
import { quote, listWords } from "@/lib/mcp/views";
import { fmtDay, speakTime } from "@/lib/mcp/when";
import { playerFullName } from "@/lib/dashboardData";
import { requestApproval, APPROVAL_SECONDS } from "@/lib/mcp/approvals";
import { COACH, team, coachOn, onePlayer } from "@/lib/mcp/tools/coach";
import { saveDoc } from "@/lib/mcp/tools/coachDoc";

const ASK = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// A name as the approval card shows it: in quotes, as it was typed (by a
// coach, or a family through a registration import), so words in it read as
// a name and not as part of what the change does.
const fullName = (p) => quote(playerFullName(p) || p.name, 60);
// Dates in an approval read the same whenever it is approved (the card is
// checked against the team again then): with the year, never "tomorrow".
const FIXED = "0000-01-01";
const normEmail = (e) => String(e || "").trim().toLowerCase();

// Asked from the chat: kept for approval, and the answer says so. Carried out
// on approval: `make(doc)` the changed document, saved; the answer is `done`.
// `what` is the change in words, worked out from the team as it is now: if it
// no longer reads the same as when it was asked, nothing is changed.
async function askOrDo(ctx, { choice, args, what, make, done }) {
  const a = ctx.approval;
  if (a) {
    if (a.team !== choice.slug) throw new ToolError("That change was for another team. Nothing was changed.");
    if (a.summary !== String(what).slice(0, 500)) throw new ToolError(`The team has changed since this was asked for, so nothing was changed. It now reads: ${what} Ask the assistant again if that's still wanted.`);
    await ctx.write(choice.slug, () => saveDoc(ctx, choice, make));
    await ctx.audit(choice.slug, `approved: ${what}`);
    return done;
  }
  const r = await requestApproval({ grant: ctx.grant, scopes: ctx.scopes, tool: ctx.tool.name, args: { ...args, team: choice.slug }, team: choice.slug, teamName: choice.teamName, summary: what });
  if (r.error) throw new ToolError(r.error);
  throw new ToolError(`Not done: this needs the person's own approval on the site. ${r.again ? "It's already waiting there" : "It's waiting there now"}: "${what}" Ask them to open ${ctx.connectUrl}#approve, signed in, and choose Approve within ${APPROVAL_SECONDS / 60} minutes. Nothing changes until they do, and you'll get no word when they have: if they ask, look the team up again.`);
}

// The game, training or player a request names, by ref or in words.
function oneGame(ctx, doc, text) {
  const said = String(text || "").trim();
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
function oneSession(ctx, doc, text) {
  const said = String(text || "").trim();
  const ref = /^(?:session|training):\s*([A-Za-z0-9_-]+)(?:@[\d-]+)?$/i.exec(said);
  if (ref) {
    const s = (doc.sessions || []).find((x) => x.id === ref[1]);
    if (!s) throw new ToolError("There's no training or event with that ref on the team's schedule.");
    return s;
  }
  const hit = findEvent(doc, { event: said }, { todayISO: ctx.todayISO, nowHHMM: ctx.nowHHMM, kinds: ["training", "event", "carnival"] });
  if (hit?.error) throw new ToolError(hit.error);
  if (hit?.group?.kind === "session") return hit.group.s;
  throw new ToolError(`${quote(said, 60)} isn't a training or event on the team's schedule.`);
}
const sessionWords = (ctx, doc, s) => {
  const title = String(s.title || "").trim() || (s.kind === "event" ? "Event" : s.kind === "carnival" ? "Carnival" : "Training");
  if (s.recur === "weekly") return `the weekly ${quote(title, 60)} on ${DAYS[s.weekday ?? 2]}s${s.time ? ` at ${speakTime(s.time)}` : ""}: every week of it, not one week`;
  return `${quote(title, 60)}, ${fmtDay(s.dateISO, FIXED)}${s.time ? ` ${speakTime(s.time)}` : ""}`;
};
const gameWords = (ctx, doc, f) => `${gameName(doc, { kind: "game", dateISO: f.dateISO, games: [f] }, f, FIXED)}`;

// A player's parents as the dashboard's player form keeps them: guardians
// (name, mobile, email), with parentName, parentContact and parentEmails
// worked out from them. An older record with only the three flat fields is
// brought into guardians first (as the form does when it opens one, but
// keeping every email, not only the first): otherwise its next save in the
// form would rebuild the emails from guardians alone and drop a parent's
// sign-in nobody approved dropping.
function withParents(x, change) {
  let guardians = Array.isArray(x.guardians) && x.guardians.length ? x.guardians.filter(Boolean).map((g) => ({ ...g })) : null;
  if (!guardians) {
    const emails = [...new Set((x.parentEmails || []).map(normEmail).filter(Boolean))];
    guardians = x.parentName || x.parentContact || emails.length
      ? [{ name: x.parentName || "", mobile: x.parentContact || "", email: emails[0] || "" }, ...emails.slice(1).map((email) => ({ name: "", mobile: "", email }))]
      : [];
  }
  guardians = change(guardians).filter((g) => g.name || g.mobile || g.email);
  return {
    ...x,
    guardians,
    parentName: guardians[0]?.name || "",
    parentContact: guardians[0]?.mobile || "",
    parentEmails: [...new Set(guardians.map((g) => normEmail(g.email)).filter(Boolean))]
  };
}

export const APPROVE_TOOLS = [
  {
    name: "delete_from_team",
    title: "Delete a game, training or player (needs approval)",
    description: "A coach asks to delete a game, a training or event (a weekly one goes for every week), or to remove a player from the squad. Never done from the chat: the coach approves it on the site, and this answers how. To call a game off, use update_game with status cancelled instead.",
    scope: "write", roles: COACH, annotations: ASK, needsApproval: true,
    input: {
      what: z.enum(["game", "training", "player"]).describe("training covers events and carnivals too."),
      which: z.string().max(80).describe("A ref (game:f1, session:s1, player:p1), or words: \"Saturday's game\", \"Tuesday training\", \"Sam\"."),
      team
    },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      if (a.what === "game") {
        const f = oneGame(ctx, doc, a.which);
        if (f.squadiId) throw new ToolError(`${gameWords(ctx, doc, f)} comes from the league's draw: deleted, the next fetch of the fixtures would bring it back. Cancel it instead (update_game, status cancelled).`);
        const extra = [
          f.status === "played" ? "its result and stats" : "",
          Object.keys(f.availability || {}).length ? "everyone's replies to it" : "",
          f.plan ? "its game plan" : "",
          f.record ? "its match record" : "",
          f.fruit || f.gk || f.gk2 || f.gk3 || f.gk4 || f.jersey ? "its duties" : ""
        ].filter(Boolean);
        return askOrDo(ctx, {
          choice, args: { what: "game", which: gameRef(f) },
          what: `Delete the game ${gameWords(ctx, doc, f)} from ${choice.teamName}${extra.length ? `, with ${listWords(extra)}` : ""}.`,
          make: (d) => {
            if (!(d.fixtures || []).some((x) => x.id === f.id)) throw new ToolError("That game has already gone.");
            return { ...d, fixtures: d.fixtures.filter((x) => x.id !== f.id), isSample: false };
          },
          done: `Deleted the game ${gameWords(ctx, doc, f)}.`
        });
      }
      if (a.what === "training") {
        const s = oneSession(ctx, doc, a.which);
        const linked = (doc.fixtures || []).filter((f) => f.carnivalId === s.id);
        return askOrDo(ctx, {
          choice, args: { what: "training", which: `session:${s.id}` },
          what: `Delete ${sessionWords(ctx, doc, s)}, from ${choice.teamName}${Object.keys(s.availability || {}).length ? `, with everyone's replies to it${s.recur === "weekly" ? " for every week" : ""}` : ""}${linked.length ? `. Its ${linked.length === 1 ? "game stays as a game" : `${linked.length} games stay as games`}` : ""}.`,
          make: (d) => {
            if (!(d.sessions || []).some((x) => x.id === s.id)) throw new ToolError("That training has already gone.");
            const unlink = ({ carnivalId, ...f }) => f;
            return { ...d, fixtures: (d.fixtures || []).map((f) => (f.carnivalId === s.id ? unlink(f) : f)), sessions: d.sessions.filter((x) => x.id !== s.id), isSample: false };
          },
          done: `Deleted ${sessionWords(ctx, doc, s)}.`
        });
      }
      const p = onePlayer(doc, a.which);
      return askOrDo(ctx, {
        choice, args: { what: "player", which: `player:${p.id}` },
        what: `Remove ${fullName(p)}${p.number ? ` (#${p.number})` : ""} from ${choice.teamName}'s squad: their family can no longer sign in to the team through them, and they leave the squad lists.`,
        make: (d) => {
          if (!(d.players || []).some((x) => x.id === p.id)) throw new ToolError("That player has already gone.");
          return { ...d, players: d.players.filter((x) => x.id !== p.id), isSample: false };
        },
        done: `Removed ${fullName(p)} from the squad.`
      });
    }
  },

  {
    name: "set_login_email",
    title: "Change a sign-in email (needs approval)",
    description: "A coach asks to add or remove a parent's email on a player (a parent's email lets them sign in as that child's family), or to set or clear the player's own email (their own sign-in). One change per call. Never done from the chat: the coach approves it on the site, and this answers how.",
    scope: "write", roles: COACH, annotations: ASK, needsApproval: true,
    input: {
      player: z.string().max(80).describe("The player: name, \"#7\", or a ref like player:p1."),
      change: z.enum(["add_parent", "remove_parent", "set_own", "clear_own"]),
      email: z.string().max(120).optional().describe("The address to add, remove or set. Not for clear_own."),
      parent_name: z.string().max(80).optional().describe("For add_parent: the parent's name, if known."),
      team
    },
    async run(a, ctx) {
      const choice = coachOn(ctx, a.team);
      const doc = await ctx.doc(choice.slug, "coach");
      const p = onePlayer(doc, a.player);
      const email = normEmail(a.email);
      if (a.change !== "clear_own" && !EMAIL_RE.test(email)) throw new ToolError("That doesn't look like an email address.");
      const parents = [...new Set((p.parentEmails || []).map(normEmail).filter(Boolean))];
      let what, apply;
      if (a.change === "add_parent") {
        if (parents.includes(email)) return `${email} is already one of ${fullName(p)}'s parents' emails. Nothing to change.`;
        const name = String(a.parent_name || "").trim().slice(0, 80);
        what = `Add ${email}${name ? ` (named by the assistant ${quote(name, 60)})` : ""} as a parent of ${fullName(p)} on ${choice.teamName}: whoever signs in with it sees and replies for ${fullName(p)}, and sees the team.`;
        apply = (x) => withParents(x, (gs) => [...gs, { name, mobile: "", email }]);
      } else if (a.change === "remove_parent") {
        if (!parents.includes(email)) throw new ToolError(`${email} isn't one of ${fullName(p)}'s parents' emails.${parents.length ? "" : " There are none."}`);
        what = `Remove ${email} from ${fullName(p)}'s parents on ${choice.teamName}: it can no longer sign in as ${fullName(p)}'s family.`;
        apply = (x) => withParents(x, (gs) => gs.map((g) => (normEmail(g.email) === email ? { ...g, email: "" } : g)));
      } else if (a.change === "set_own") {
        if (normEmail(p.email) === email) return `${email} is already ${fullName(p)}'s own sign-in. Nothing to change.`;
        const taken = (doc.players || []).find((x) => x.id !== p.id && normEmail(x.email) === email);
        if (taken) throw new ToolError(`That email is already ${fullName(taken)}'s own sign-in. An address a family shares is a parent's email (add_parent).`);
        what = `Set ${fullName(p)}'s own sign-in email on ${choice.teamName} to ${email}${p.email ? ` (it was ${normEmail(p.email)})` : ""}: whoever signs in with it is ${fullName(p)} on the team.`;
        apply = (x) => ({ ...x, email });
      } else {
        if (!normEmail(p.email)) return `${fullName(p)} has no sign-in email of their own. Nothing to change.`;
        what = `Clear ${fullName(p)}'s own sign-in email (${normEmail(p.email)}) on ${choice.teamName}: it can no longer sign in as ${fullName(p)}.`;
        apply = (x) => { const { email: _, ...rest } = x; return rest; };
      }
      return askOrDo(ctx, {
        choice, args: { player: `player:${p.id}`, change: a.change, ...(a.change === "clear_own" ? {} : { email }), ...(a.change === "add_parent" && a.parent_name ? { parent_name: String(a.parent_name).trim().slice(0, 80) } : {}) },
        what,
        make: (d) => {
          if (!(d.players || []).some((x) => x.id === p.id)) throw new ToolError("That player isn't on the team any more.");
          return { ...d, players: d.players.map((x) => (x.id === p.id ? apply(x) : x)) };
        },
        done: `Done. ${what}`
      });
    }
  }
];
