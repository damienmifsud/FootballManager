import { NextResponse } from "next/server";
import { getData, updateData } from "@/lib/store";
import { resolveViewer, viewerError } from "@/lib/viewer";
import { redactForViewer, brisbaneTodayISO } from "@/lib/visibility";
import { preserveNarrowFields } from "@/lib/protect";
import { withCrestsSafely, withoutCrests } from "@/lib/clubLogoStore";
import { withCompetitionFormats, withoutCompetitionFormats } from "@/lib/competitions";
import { saveMarks, isStale, stamp, withoutPage, STALE_SAVE } from "@/lib/saveGuard";

export const dynamic = "force-dynamic";

// Who is asking, on which team, wearing which hat: lib/viewer resolves the
// session, the validated team_slug cookie and the act_as cookie into
// { team, hat: { role, playerIds, playerNames } } (401/409 when it can't).
// A coach who is also a parent and has chosen the parent hat is, for this
// request, exactly a parent — same redaction, same refusals. A super admin
// "viewing as" someone resolves as that person and gets that person's hat,
// which is exactly how they check what a parent sees. Legacy team-code mode
// (no AUTH_SECRET) has no roles: one shared code, the whole document, hat
// role "coach" — the "what parents see" switches are UI-only there.

// READ: any member of the team (account mode) or anyone with the team code
// (legacy mode) can read team data — but what they get back depends on the
// hat they wear. Coaches see the whole document; parents and viewers get it
// redacted server-side by lib/visibility (no rules, no coach ratings or
// notes, plan and match record only as far as the coach's "what parents see"
// switches allow, with game day judged on Brisbane's calendar).
//
// The X-Team-Slug header names the team the answer is for (URI-encoded). The
// team comes from cookies, which another tab can change (My teams, Viewing
// as), so a page keeps the team it loaded (lib/clientStorage) and, following
// a live game, drops an answer for any other (components/Dashboard.jsx).
export async function GET(req) {
  const v = await resolveViewer(req);
  if (v.error) return viewerError(v);
  const headers = { "X-Team-Slug": encodeURIComponent(v.team.slug) };
  const doc = await getData(v.team.slug);
  if (doc == null) return NextResponse.json(null, { headers });
  // Each game's crest from the club logo library rides along (opponentCrest,
  // lib/clubLogoStore.js), and the format each competition is played in from
  // the club's set-up (competitionFormats, lib/competitions.js): worked out on
  // every read, never stored.
  const shown = redactForViewer(withoutPage(doc), { role: v.hat.role, playerIds: v.hat.playerIds, todayISO: brisbaneTodayISO() });
  return NextResponse.json(await withCrestsSafely(withCompetitionFormats(shown, v.team)), { headers });
}

// WRITE: the coach hat only in account mode — parents use the narrow
// /api/rsvp route, and a coach-parent acting as parent is refused too. In
// legacy team-code mode everyone with the code can edit (the original access
// model: one shared code, no roles). Impersonation is strictly read-only
// (lib/viewer refuses the write before anything else).
//
// Protected fields: the dashboard posts its whole in-memory copy, which is
// stale for everything written through the narrow routes since the page
// loaded (RSVPs via /api/rsvp, plans via /api/plan, ratings via
// /api/player-coach). lib/protect re-reads the stored document and keeps
// those fields from it, so recording a score can no longer wipe a reply that
// landed a moment ago. The team's settings and its knowledge for Ask are kept
// from it too, except what the page says its save changes (teamChanged,
// docChanged), so a page opened earlier no longer puts back what another
// coach or Club admin has changed.
export async function POST(req) {
  const v = await resolveViewer(req, { write: true });
  if (v.error) return viewerError(v);
  if (v.mode === "account" && v.hat.role !== "coach") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  // A page that loaded the document before another whole-document save would
  // undo it (games, players, training added or changed since): refused, and
  // the page loads the document again (lib/saveGuard.js). The check, and the
  // fields kept from the document, are made against it as stored when
  // written (lib/store.js updateData): a save or a reply landing meanwhile
  // is seen too.
  const marks = saveMarks(body);
  // The crests and competition formats a read added are the library's and the
  // set-up's, not the team document's: never saved.
  const sent = withoutCompetitionFormats(withoutCrests(marks.doc));
  const { reply } = await updateData(v.team.slug, (stored) => {
    if (isStale(stored, marks)) return { reply: NextResponse.json({ error: STALE_SAVE, stale: true }, { status: 412 }) };
    const next = stamp(preserveNarrowFields(stored, sent), stored, marks);
    return { write: next, reply: NextResponse.json({ ok: true, ...(Number.isInteger(next?._rev) ? { rev: next._rev } : {}) }) };
  });
  return reply;
}
