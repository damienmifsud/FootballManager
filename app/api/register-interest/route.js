import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/directory";
import { addInterest, getInterest, countHit } from "@/lib/store";
import { brisbaneTodayISO } from "@/lib/visibility";
import {
  interestEntry, emailInterest, interestCsv,
  INTEREST_MAX, PER_ADDRESS, PER_ADDRESS_SECONDS, EMAILS_PER_DAY
} from "@/lib/registerInterest";

export const dynamic = "force-dynamic";

// Register interest, from the form on FootballMGR's public site (lib/registerInterest.js).
//
// POST { name, email, club, role, teams, page }  open to anyone (PUBLIC_PATHS,
//   lib/access.js). The entry is kept, then a copy is emailed to
//   REGISTER_INTEREST_EMAILS. It answers { ok: true } once the entry is kept or
//   emailed, so the visitor is told they're on the list only when they are.
//   400 { error } names what the form sent wrong; 429 when one address has
//   sent too many in a short while; 503 when it could be neither kept nor emailed.
// GET  the super admin downloads every entry kept, as a spreadsheet (CSV).

const json = (body, status = 200) => NextResponse.json(body, { status });

// Where an entry came from, only to count entries per address: never kept,
// and counted under a one-way hash of it, not the address itself.
function sender(req) {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 24);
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

  const kept = await addInterest(entry, INTEREST_MAX).then(() => true, () => false);
  let emailed;
  try {
    const today = await countHit(`interest:emails:${brisbaneTodayISO()}`, 2 * 24 * 3600).catch(() => 0);
    emailed = today > EMAILS_PER_DAY ? "the day's emails are used up" : await emailInterest(entry);
  } catch {
    emailed = "email failed";
  }
  if (!kept && emailed !== "emailed") return json({ error: "not kept" }, 503);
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
