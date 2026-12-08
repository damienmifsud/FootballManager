// Who an AI assistant is acting for, and on which team wearing which hat, for
// one tool call. Worked out afresh on every call from the site's own rules
// (lib/directory.js, lib/hats.js), never stored: take someone off a roster and
// their assistant loses that team at once, as their browser does.
//
// The site picks a team and a hat from two cookies, and quietly falls back
// when one names something the login doesn't hold (lib/hats.js resolveTeamSlug,
// pickHat). An assistant must never land on another team, or act as coach when
// it asked to act as a parent, so here a team or hat that was asked for and
// isn't held is refused with the list of what is, and the route is only ever
// handed values already checked.
//
// A person (loadPerson) is { mode: "account", email, admin, clubAdmin,
// memberships, teams }.
// teams are lib/hats.js teamsFor() entries: { teamSlug, teamName, hats, mine }.
import { teamsFor, hatsFor, hatLabel } from "@/lib/hats";
import { membershipsForEmail, isAdminEmail, isClubAdminEmail } from "@/lib/directory";

export const AUTH_ON = () => !!process.env.AUTH_SECRET;

export async function loadPerson(identity) {
  if (identity?.mode !== "account" || !identity.email) return null;
  const { email, memberships } = await membershipsForEmail(identity.email);
  return {
    mode: "account", email, memberships,
    admin: isAdminEmail(email),
    clubAdmin: await isClubAdminEmail(email),
    teams: teamsFor(memberships)
  };
}

const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// The teams a typed team matches: its slug, its whole name, or every word of
// what was typed appearing in the name ("u8 white" finds "Olympic FC U8
// Kangaroos White").
export function matchTeams(teams, wanted) {
  const w = fold(wanted);
  if (!w) return [];
  const exact = teams.filter((t) => t.teamSlug === wanted || fold(t.teamSlug) === w || fold(t.teamName) === w);
  if (exact.length) return exact;
  const words = w.split(" ");
  return teams.filter((t) => {
    const hay = ` ${fold(t.teamName)} ${fold(t.teamSlug)} `;
    return words.every((x) => hay.includes(` ${x}`) || hay.includes(x));
  });
}

const teamWords = (t) => `${t.teamName} (${t.hats.map(hatLabel).join(", ")})`;

// Which team and hat this call is for. `team` and `as` are what the tool was
// given; `prefs` is what the connection last chose with set_default_team.
// Returns { slug, teamName, hat, team } or { error } with a question an
// assistant can put to the person, and the choices.
export function chooseTeam(person, { team, as, prefs } = {}) {
  const teams = person?.teams || [];
  if (!teams.length) return { error: "This login isn't on any team yet.", choices: [] };

  let t;
  if (team !== undefined && team !== null && String(team).trim()) {
    const found = matchTeams(teams, String(team).trim());
    if (found.length === 0) {
      return { error: `No team called "${team}" here. Teams: ${teams.map(teamWords).join("; ")}.`, choices: teams.map((x) => x.teamName) };
    }
    if (found.length > 1) {
      return { error: `"${team}" could be ${found.map((x) => x.teamName).join(" or ")}. Which one?`, choices: found.map((x) => x.teamName) };
    }
    t = found[0];
  } else if (prefs?.team && teams.some((x) => x.teamSlug === prefs.team)) {
    t = teams.find((x) => x.teamSlug === prefs.team);
  } else {
    // As the site: the one team the person is on; failing that, the one team
    // they can open at all. Otherwise there is a choice to make.
    const mine = teams.filter((x) => x.mine);
    if (mine.length === 1) t = mine[0];
    else if (!mine.length && teams.length === 1) t = teams[0];
    else {
      const list = mine.length ? mine : teams;
      return { error: `Which team? ${list.map(teamWords).join("; ")}.`, choices: list.map((x) => x.teamName) };
    }
  }

  const hats = hatsFor(person.memberships, t.teamSlug);
  let hat;
  if (as) {
    hat = hats.find((h) => h.role === as);
    if (!hat) {
      return { error: `On ${t.teamName} this login is ${hats.map(hatLabel).join(" and ")}, not ${as === "parent" ? "a parent or player" : as}.`, choices: hats.map((h) => h.role) };
    }
  } else {
    // The hat chosen with set_default_team for this team, else the strongest, as the site does.
    hat = (prefs?.team === t.teamSlug && prefs?.as && hats.find((h) => h.role === prefs.as)) || hats[0];
  }
  if (!hat) return { error: `This login has no role on ${t.teamName}.`, choices: [] };
  return { slug: t.teamSlug, teamName: t.teamName, hat, team: t };
}
