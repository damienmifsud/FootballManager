import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/directory";
import { addInterest, getInterest, countHit, takeTurn, giveBackTurn } from "@/lib/store";
import { brisbaneTodayISO } from "@/lib/visibility";
import { addressGroup } from "@/lib/mcp/oauth";
import {
  interestEntry, emailInterest, confirmInterest, interestCsv,
  INTEREST_MAX, PER_ADDRESS, PER_ADDRESS_SECONDS, EMAILS_PER_DAY, CONFIRM_EVERY_SECONDS
} from "@/lib/registerInterest";

export const dynamic = "force-dynamic";

// Register interest, from the form on FootballMGR's public site (lib/registerInterest.js).
//
// POST { name, email, club, role, teams, page }  open to anyone (PUBLIC_PATHS,
//   lib/access.js). The entry is kept, then a copy is emailed to
//   REGISTER_INTEREST_EMAILS. It answers { ok: true } once the entry is kept or
//   emailed, so the visitor is told they're on the list only when they are,
//   and only then is the person who registered emailed to say so (at most
//   once a day to an address; it never changes the answer).
//   400 { error } names what the form sent wrong; 429 when one address has
//   sent too many in a short while; 503 when it could be neither kept nor emailed.
//   Each entry leaves one line in the server's log saying what became of it.
// GET  the super admin downloads every entry kept, as a spreadsheet (CSV).

const json = (body, status = 200) => NextResponse.json(body, { status });

const hashOf = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24);

// Where an entry came from, only to count entries per address: never kept,
// and counted under a one-way hash of it, not the address itself.
// Azure App Service writes it with the connection's port ("203.0.113.7:51234"),
// which addressGroup takes off, so each new connection isn't a new sender.
function sender(req) {
  const fwd = req.headers.get("x-forwarded-for") || "";
  return hashOf(addressGroup(fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown"));
}

// What went wrong, for the log: the error's kind and code ("TypeError
// ECONNRESET"), each only if it is a plain word, and never its message,
// which could hold an address.
const why = (e) => [e?.name, e?.cause?.code]
  .filter((v) => typeof v === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(v))
  .join(" ") || "error";

// The copy to REGISTER_INTEREST_EMAILS: "emailed", or why not.
async function sendCopy(entry) {
  try {
    const today = await countHit(`interest:emails:${brisbaneTodayISO()}`, 2 * 24 * 3600).catch(() => 0);
    return today > EMAILS_PER_DAY ? "the day's emails are used up" : await emailInterest(entry);
  } catch (e) {
    return `email failed (${why(e)})`;
  }
}

// The confirmation to the person who registered: once a day to an address
// (its turn kept under a hash of it), and up to the day's cap. A turn that
// can't be read sends nothing: the visitor has been told on the page already.
// One taken and then not sent is given back, so registering again can still
// bring it, and the address's day starts from the one that's sent.
async function sendConfirmation(entry) {
  const key = `interest:confirmed:${hashOf(entry.email.toLowerCase())}`;
  let turn;
  try {
    turn = await takeTurn(key, CONFIRM_EVERY_SECONDS);
  } catch (e) {
    return `not sent, as its turn couldn't be read (${why(e)})`;
  }
  if (!turn) return "already confirmed today";
  let result;
  try {
    const today = await countHit(`interest:confirmations:${brisbaneTodayISO()}`, 2 * 24 * 3600);
    result = today > EMAILS_PER_DAY ? "the day's confirmations are used up" : await confirmInterest(entry);
  } catch (e) {
    result = `confirmation failed (${why(e)})`;
  }
  if (result !== "confirmed") {
    try { await giveBackTurn(key, turn); } catch { /* the turn ends with its day, as before */ }
  }
  return result;
}

// One line in the server's log for each entry: whether it was kept and what
// became of its two emails, so an email that didn't come can be traced. Only
// those outcomes, never a name or an address.
function report(kept, emailed, confirmed) {
  const done = kept === "kept" && emailed === "emailed" && (confirmed === "confirmed" || confirmed === "already confirmed today");
  const line = `[register-interest] ${kept}; copy: ${emailed}; ${confirmed ? `confirmation: ${confirmed}` : "no confirmation"}`;
  if (done) console.info(line);
  else console.warn(line);
}

export async function POST(req) {
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return json({ error: "send json" }, 415);
  let body;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const { entry, error } = interestEntry(body);
  if (error) return json({ error }, 400);

  // A count that can't be read never stops an entry.
  const sent = await countHit(`interest:from:${sender(req)}`, PER_ADDRESS_SECONDS).catch(() => 0);
  if (sent > PER_ADDRESS) return json({ error: "too many" }, 429);

  const kept = await addInterest(entry, INTEREST_MAX).then(() => "kept", (e) => `not kept (${why(e)})`);
  // Kept: the copy and the confirmation go together. Not kept: the
  // confirmation waits to see whether the copy got it through.
  const copying = sendCopy(entry);
  const confirming = kept === "kept" ? sendConfirmation(entry) : null;
  const emailed = await copying;
  if (kept !== "kept" && emailed !== "emailed") {
    report(kept, emailed, null);
    return json({ error: "not kept" }, 503);
  }
  report(kept, emailed, await (confirming || sendConfirmation(entry)));
  return json({ ok: true });
}

export async function GET() {
  if (!process.env.AUTH_SECRET) return json({ error: "The entries need account login (set AUTH_SECRET)." }, 400);
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return json({ error: "unauthorized" }, 401);
  if (!isAdminEmail(email)) return json({ error: "forbidden" }, 403);
  const entries = await getInterest(INTEREST_MAX);
  return new NextResponse(interestCsv(entries), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="register-interest-${brisbaneTodayISO()}.csv"`,
      "Cache-Control": "private, no-store"
    }
  });
}
