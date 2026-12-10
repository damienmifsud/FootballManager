// Emails after an Out reply handed on a duty (lib/dutyRotation.js handOnForOut).
// Server only. Three kinds of people hear about each move:
//   - the family (or player, for in goal) now holding the duty: it's theirs,
//     and where to go if they can't do it;
//   - the family of the player who replied Out: the duty is off their hands;
//   - the coaches (team.coachEmails and staff with an email): what moved, or
//     that nobody else could take it and they need to pick someone.
// A development site never emails (lib/siteEnv.js), and nothing is sent
// without mail settings (lib/mail.js). Returns a status for the log.
import { mailVia, sendEmail } from "@/lib/mail";
import { isDevSite } from "@/lib/siteEnv";
import { getStaff } from "@/lib/teamSetup";
import { fmtDay } from "@/lib/mcp/when";
import { slotDuty, slotPeriodName } from "@/lib/dutyRotation";

const LABEL = { fruit: ["fruit duty", true], jersey: ["washing the jerseys", true], gk: ["in goal", false] };
const okEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || "").trim());
const norm = (e) => String(e || "").trim().toLowerCase();

// The emails a player's family is reached at (guardians, older flat fields,
// and the player's own when they sign in themselves).
export function familyEmails(p) {
  if (!p) return [];
  const all = [
    ...(Array.isArray(p.guardians) ? p.guardians.map((g) => g?.email) : []),
    ...(Array.isArray(p.parentEmails) ? p.parentEmails : []),
    p.email
  ];
  return [...new Set(all.filter(okEmail).map(norm))];
}

export function coachEmails(teamConfig, teamDoc) {
  const all = [...(teamConfig?.coachEmails || []), ...getStaff(teamDoc).map((s) => s?.email)];
  return [...new Set(all.filter(okEmail).map(norm))];
}

// The messages for a set of moves, as [{ to: [...], subject, text }]. Pure.
export function dutyMessages({ teamName, data, moves, coaches, link }) {
  const byId = new Map((data?.players || []).map((p) => [p.id, p]));
  const name = (id) => byId.get(id)?.name || "A player";
  const msgs = [];
  const coachLines = [];
  for (const m of moves) {
    const f = (data.fixtures || []).find((x) => x.id === m.fixtureId);
    if (!f) continue;
    // A later period's keeper ("gk2") is in goal for that half or third.
    const [base, family] = LABEL[slotDuty(m.duty)] || [m.duty, false];
    const pd = slotPeriodName(data, f, m.duty);
    const what = pd ? `${base} for the ${pd}` : base;
    const game = `${fmtDay(f.dateISO)}${f.time ? ` at ${f.time}` : ""} vs ${f.opponent || "TBC"}`;
    const fromName = name(m.from);
    const toName = m.to ? name(m.to) : "";
    const holder = (n) => (family ? `${n}'s family` : n);
    if (m.to) {
      const to = familyEmails(byId.get(m.to));
      if (to.length) msgs.push({
        to,
        subject: `${teamName}: you're on ${what} for ${fmtDay(f.dateISO)}`,
        text: `Hi,\n\n${fromName} can't make the game on ${game}, so ${what} has passed to ${holder(toName)}, brought forward from the end of the rotation. Nobody else's turn changes.\n\n`
          + (family ? "If you can't do it, open the Duties screen on Football MGR and hand it back, or tell the coach, so someone else can take it."
            : "If that doesn't work, tell the coach so they can pick someone else.") + `\n\n${link}\n`
      });
    }
    const from = familyEmails(byId.get(m.from));
    if (from.length) msgs.push({
      to: from,
      subject: `${teamName}: ${what} for ${fmtDay(f.dateISO)} is covered`,
      text: `Hi,\n\nThanks for letting us know ${fromName} can't make the game on ${game}. `
        + (m.to ? `${holder(toName)} is now on ${what}, so there's nothing more you need to do.\n`
          : m.ask ? `${what[0].toUpperCase() + what.slice(1)} is open again for another family to volunteer, so there's nothing more you need to do.\n`
          : `The coach will find someone else for ${what}.\n`)
    });
    coachLines.push(m.to
      ? `• ${game}: ${fromName} replied Out and had ${what}. It has moved to ${holder(toName)}.`
      : m.ask ? `• ${game}: ${fromName} replied Out and had ${what}. It's open again for a volunteer: families see it when they reply for that game, or you can pick someone on the Duties screen.`
      : `• ${game}: ${fromName} replied Out and had ${what}. Nobody else could take it: please pick someone on the Duties screen.`);
  }
  if (coachLines.length && coaches.length) msgs.push({
    to: coaches,
    subject: `${teamName}: duty ${coachLines.length === 1 ? "change" : "changes"} after an Out reply`,
    text: `Hi,\n\n${coachLines.join("\n")}\n\nThe families involved have been told. The Duties screen flags the change until you set that duty yourself.\n\n${link}\n`
  });
  return msgs;
}

export async function notifyHandedOn({ teamName, teamConfig, data, moves, link }, env = process.env) {
  if (!moves?.length) return "nothing moved";
  if (isDevSite(env)) return "email off on the development site";
  if (!mailVia(env)) return "email not configured";
  const msgs = dutyMessages({ teamName, data, moves, coaches: coachEmails(teamConfig, data?.team), link });
  let sent = 0;
  for (const m of msgs) {
    try {
      const r = await sendEmail({ from: env.NOTIFY_FROM || "Team Dashboard <onboarding@resend.dev>", ...m }, env);
      if (r.ok) sent++;
    } catch (e) {
      console.error("[duty] email failed:", e?.message || e);
    }
  }
  return `${sent} of ${msgs.length} emailed`;
}
