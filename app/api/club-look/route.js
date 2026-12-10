import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getTeams } from "@/lib/teams";
import { getData, updateData } from "@/lib/store";
import { isAdminEmail, clubAdminClub, sameClub, viewingAs, coachClubTeams } from "@/lib/directory";
import { sanitizeClub, sanitizeKit, sanitizeLogo } from "@/lib/teamSetup";
import { clubName } from "@/lib/clubDirectory";
import { cleanFill } from "@/lib/clubs";
import { siteUrl } from "@/lib/clubSite";
import { lookOf, sameLook, withLook } from "@/lib/clubLook";

export const dynamic = "force-dynamic";

// A club's logo and kit colours, set once for every team in the club
// (lib/clubLook.js). For the site's admin (any club) and a club admin (the
// club they run, or every club when they were given none).
//
// GET  → { clubs: [{ club, name, teams, logo, logoFill, logoSite, kit, mixed }] }
//        `mixed`: its teams don't all have the same look yet (the first
//        team's is shown; a save makes them the same).
// POST { club, logo, logoFill, logoSite, kit: { home?, away? } } → { ok, teams }
//        The whole look, written to every team of the club.

async function gate() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "unauthorized", status: 401 };
  if (isAdminEmail(email)) return { email, club: "" };
  const club = await clubAdminClub(email);
  if (club !== null) return { email, club };
  // A coach whose club has no club admin stands in for one, for their own teams.
  const slugs = await coachClubTeams(email);
  return slugs.length ? { email, club: "", slugs } : { error: "forbidden", status: 403 };
}

// The site's teams by club: [{ club, name, teams: [{ slug, team }] }], those `only` runs.
async function clubsOf(only, slugs) {
  const teams = await getTeams();
  const docs = await Promise.all(teams.map((t) => Promise.resolve(getData(t.slug)).catch(() => null)));
  const clubs = [];
  teams.forEach((t, i) => {
    const club = sanitizeClub(docs[i]?.team?.club ?? t.club);
    if (!club || (only && !sameClub(only, club)) || (slugs && !slugs.includes(t.slug))) return;
    let c = clubs.find((x) => sameClub(x.club, club));
    if (!c) clubs.push(c = { club, name: clubName(club) || club, teams: [] });
    c.teams.push({ slug: t.slug, team: docs[i]?.team || null });
  });
  return clubs.sort((a, b) => a.name.localeCompare(b.name));
}

export async function GET() {
  const g = await gate();
  if (g.error) return NextResponse.json({ error: g.error }, { status: g.status });
  const clubs = (await clubsOf(g.club, g.slugs)).map((c) => {
    const looks = c.teams.map((t) => lookOf(t.team));
    return { club: c.club, name: c.name, teams: c.teams.length, ...looks[0], mixed: looks.some((l) => !sameLook(l, looks[0])) };
  });
  return NextResponse.json({ clubs });
}

export async function POST(req) {
  const g = await gate();
  if (g.error) return NextResponse.json({ error: g.error }, { status: g.status });
  if (viewingAs(req, g.email)) return NextResponse.json({ error: "Read only while viewing as someone else." }, { status: 403 });
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const club = sanitizeClub(body?.club);
  const found = club ? (await clubsOf(g.club, g.slugs)).find((c) => sameClub(c.club, club)) : null;
  if (!found) return NextResponse.json({ error: "No such club." }, { status: 404 });
  const logo = sanitizeLogo(body.logo) || "";
  if (body.logo && !logo) return NextResponse.json({ error: "That picture can't be used as the logo. Try a smaller one." }, { status: 400 });
  const look = { logo, logoFill: logo ? cleanFill(body.logoFill) : 1, logoSite: siteUrl(body.logoSite)?.href || "", kit: sanitizeKit(body.kit) };
  let done = 0;
  for (const t of found.teams) {
    // Over each team's document as stored, so nothing else in it is undone.
    const r = await updateData(t.slug, (data) => (data ? { write: { ...data, team: withLook(data.team, look) }, ok: true } : {}));
    if (r?.ok) done += 1;
  }
  return NextResponse.json({ ok: true, teams: done });
}
