import { NextResponse } from "next/server";
import { getPlanIndex, setPlanIndex, getPlanPage, setPlanPage } from "@/lib/store";
import { planCoach, planWriter, PLAN_ID } from "@/lib/sessionPlanGuard";

export const dynamic = "force-dynamic";

// One page of a plan as it was sent, as a picture.
//
// GET ?id=&n=                      the page's bytes. A page never changes, so
//                                  the coach's phone keeps it for good.
// POST { id, n, type, w, h, data } one page of a plan being added: a JPEG in
//                                  base64, made in the coach's browser from
//                                  the PDF. One request a page, so none is
//                                  large. The plan is listed once every page
//                                  has arrived.
const DATA_MAX = 500_000; // base64 characters: a page is kept under 350 KB
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const pageNo = (v, pages) => (Number.isInteger(v) && v >= 1 && v <= pages ? v : null);

export async function GET(req) {
  const g = await planCoach(req);
  if (g.refused) return g.refused;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") || "";
  const row = PLAN_ID.test(id) ? (await getPlanIndex()).find((p) => p.id === id) : null;
  const n = row ? pageNo(Number(q.get("n")), row.pages) : null;
  const page = n ? await getPlanPage(id, n) : null;
  if (!page?.data) return NextResponse.json({ error: "No such page." }, { status: 404 });
  return new Response(Buffer.from(page.data, "base64"), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Page-Width": String(page.w), "X-Page-Height": String(page.h)
    }
  });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const { id, n, type, w, h, data } = body || {};
  const size = (v) => Number.isInteger(v) && v >= 100 && v <= 4000;
  // "/9j/" is how every JPEG starts in base64.
  if (typeof id !== "string" || !PLAN_ID.test(id) || type !== "image/jpeg" || !size(w) || !size(h) ||
      typeof data !== "string" || data.length > DATA_MAX || !data.startsWith("/9j/") || !BASE64.test(data)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  // The page's plan says who may send it: the club's by whoever looks after
  // them, a coach's own by a coach.
  const before = (await getPlanIndex()).find((p) => p.id === id);
  const g = await planWriter(req, before?.owner === "coach" ? "coach" : "club");
  if (g.refused) return g.refused;

  const row = (await getPlanIndex()).find((p) => p.id === id);
  if (!row || pageNo(n, row.pages) == null) return NextResponse.json({ error: "No such page." }, { status: 404 });
  await setPlanPage(id, n, { type, w, h, data });
  // The list is read again after the page is kept, so two pages landing close
  // together each see the other's mark.
  const index = await getPlanIndex();
  const next = index.map((p) => (p.id === id ? { ...p, have: [...new Set([...(p.have || []), n])].sort((a, b) => a - b) } : p));
  await setPlanIndex(next);
  const now = next.find((p) => p.id === id);
  return NextResponse.json({ ok: true, listed: !!now && now.have.length >= now.pages });
}
