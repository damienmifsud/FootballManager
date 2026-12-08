import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import {
  getPlanIndex, setPlanIndex, setPlanDoc, deletePlanDoc, getPlanInbox, setPlanInbox,
  getInboxItem, setInboxItem, getInboxPdf, deleteInboxPdf
} from "@/lib/store";
import { planManager, planCoach } from "@/lib/sessionPlanGuard";
import { sanitizePlan, indexEntryOf, isISODate } from "@/lib/sessionPlan";
import { inboxSetting, questionsOf, itemRow, readItem, sweep, ensureSubscription } from "@/lib/planInbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // reading a PDF again can take a couple of minutes

const ITEM_ID = /^i[0-9a-f]{12}$/;
const LIBRARY_MAX = 200;
const bad = (error, status = 400) => NextResponse.json({ error }, { status });

// Session plans that arrived by email (lib/planInbox.js), for whoever looks
// after the club's plans. Nothing that arrives is in the library until one of
// them adds it here.
//
// GET            { on, address, why?, items }   the list, newest first
// GET ?id=       { item, plan, pagesText?, known, questions, pdf }  one item
// GET ?mine=1    { items }  a coach's own emails and where each is up to
export async function GET(req) {
  const q = new URL(req.url).searchParams;
  if (q.get("mine")) {
    const g = await planCoach(req);
    if (g.refused) return g.refused;
    const mine = g.email ? (await getPlanInbox()).filter((r) => r.from === g.email.toLowerCase() && ["reading", "review", "added"].includes(r.state)) : [];
    return NextResponse.json({ items: mine.slice(0, 5).map((r) => ({ id: r.id, title: r.title || r.file, state: r.state, receivedAt: r.receivedAt })) });
  }
  const g = await planManager(req);
  if (g.refused) return g.refused;
  // An email's words are not kept or shown (an item from before that was so
  // may still hold some: they are left off).
  const list = (await getPlanInbox()).map(({ said, ...row }) => row);
  const id = q.get("id");
  if (id) {
    const row = ITEM_ID.test(id) ? list.find((r) => r.id === id) : null;
    if (!row) return bad("No such email.", 404);
    const doc = await getInboxItem(id);
    return NextResponse.json({
      item: row, plan: doc?.plan || null, known: !!doc?.known, weekLabel: doc?.weekLabel || "",
      ...(doc?.pagesText ? { pagesText: doc.pagesText } : {}),
      questions: questionsOf(doc, await getPlanIndex()),
      pdf: !row.pdfGone && !!(await getInboxPdf(id)),
      // Whether the plan this became has every page (it is listed once it has).
      ...(row.state === "added" ? { listed: (await getPlanIndex()).some((p) => p.id === row.planId && (p.have || []).length >= p.pages) } : {})
    });
  }
  const s = inboxSetting();
  return NextResponse.json({ on: s.on, address: s.address || "", ...(s.on ? {} : { why: s.why }), items: list.filter((r) => r.state !== "dismissed") });
}

// POST { action: "check" }                    read the mailbox now
// POST { action: "retry", id }                read an item's PDF again
// POST { action: "answer", id, plan?, answers? }  the plan as corrected, and
//        answers: { week: "<the plan's weekOf>" } that a far-off week is
//        right, { lines: <count> } that the lines not found on their page are
//        right as written, { dup: "replace" } to take the place of the plan
//        already in the library
// POST { action: "add", id }                  into the library, every question
//        settled: answers { planId, pages }; its pages follow one at a time
//        (/api/session-plan/page)
// POST { action: "dismiss", id }              not a plan: nothing is kept
export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return bad("bad json"); }
  const g = await planManager(req, { write: true });
  if (g.refused) return g.refused;
  const action = body?.action;

  if (action === "check") {
    const sub = await ensureSubscription().catch(() => "Microsoft couldn't be reached");
    const got = await sweep();
    if (!got.ok) return bad(got.why, 503);
    return NextResponse.json({ ...got, sub });
  }

  const id = body?.id;
  const list = await getPlanInbox();
  const row = typeof id === "string" && ITEM_ID.test(id) ? list.find((r) => r.id === id) : null;
  if (!row) return bad("No such email.", 404);
  const save = async (next) => setPlanInbox((await getPlanInbox()).map((r) => (r.id === id ? next : r)));

  if (action === "retry") {
    if (!["failed", "reading"].includes(row.state)) return bad("That one has been read.");
    const next = await readItem(row);
    return NextResponse.json({ item: next });
  }
  if (action === "dismiss") {
    if (row.state === "added") return bad("That plan is in the library. Delete it there.");
    await deleteInboxPdf(id);
    await save({ ...row, state: "dismissed", pdfGone: true });
    return NextResponse.json({ ok: true });
  }

  if (row.state !== "review") return bad(row.state === "added" ? "That plan is already in the library." : "That one can't be added yet.");
  const doc = await getInboxItem(id);
  if (!doc?.plan) return bad("That one can't be added yet.");
  const index = await getPlanIndex();

  if (action === "answer") {
    let plan = doc.plan;
    if (body.plan !== undefined) {
      plan = sanitizePlan({ ...body.plan, source: { ...body.plan?.source, file: doc.plan.source.file, pages: doc.plan.source.pages } });
      if (!plan || plan.reference) return bad("That isn't a session plan.");
    }
    const a = body.answers || {};
    const answers = { ...doc.answers };
    if (isISODate(a.week)) answers.week = a.week;
    if (Number.isInteger(a.lines)) answers.lines = a.lines;
    if (a.dup === "replace" || a.dup === "") answers.dup = a.dup;
    const next = { ...doc, plan, answers };
    next.asked = [...new Set([...(doc.asked || []), ...questionsOf(next, index).map((x) => x.k)])];
    await setInboxItem(id, next);
    const item = itemRow(row, next, index);
    await save(item);
    return NextResponse.json({ item, plan, questions: questionsOf(next, index) });
  }

  if (action === "add") {
    const questions = questionsOf(doc, index);
    if (questions.some((x) => !x.done)) return bad("Answer the questions first.");
    const plan = doc.plan;
    const same = index.filter((p) => p.owner !== "coach" && p.title === plan.title && (p.weekOf || "") === (plan.weekOf || ""));
    // In the place of the plan it replaces: the same id, so the trainings
    // that plan is on show this one.
    const kept = same.find((p) => (p.have || []).length >= p.pages);
    for (const p of same) await deletePlanDoc(p.id, p.pages);
    const rest = index.filter((p) => !same.includes(p));
    if (rest.length >= LIBRARY_MAX) return bad("The library is full. Delete a plan first.");
    const planId = kept?.id || "p" + randomBytes(6).toString("hex");
    await setPlanDoc(planId, plan);
    await setPlanIndex([...rest, {
      ...indexEntryOf(planId, plan, { addedBy: g.email || "", addedAt: new Date().toISOString(), owner: "club" }),
      ...(kept?.hidden ? { hidden: true } : {}), from: row.from, have: []
    }]);
    const item = { ...itemRow(row, doc, index), state: "added", planId, addedBy: g.email || "", addedAt: new Date().toISOString() };
    await save(item);
    return NextResponse.json({ item, planId, pages: plan.source.pages });
  }
  return bad("bad request");
}
