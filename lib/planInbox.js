// Session plans by email. The club's plan is sent to the site's address for
// plans (PLANS_INBOX_ADDRESS: the mailbox the site sends from, or a shared
// mailbox of its own in the same Microsoft 365 organisation) and read by
// itself into an item that waits for a club admin. Nothing here adds a plan to the library: that is the
// club admin's tap (app/api/session-plan/inbox). Server only.
//
//   sweep()               read what has arrived, once each, and answer it
//   ensureSubscription()  keep Microsoft telling the site when mail arrives
//   readPdf(), questionsOf(), itemRow()   one PDF into an item
//
// Where plans share the mailbox the site sends from (PLANS_INBOX_ADDRESS is
// M365_MAILBOX), the only mail touched is an unread email with a PDF from
// someone who may send plans: it is read, marked read and moved to the
// mailbox's "Session plans" folder. Every other email there is left as it
// was, unread and unmoved, and gets no reply. Where plans have a mailbox of
// their own, all its mail is plans mail, and the sending mailbox is never
// read. An email's words are never read for instructions: its PDFs are the
// plans.
//
// The plans address is never an alias: Exchange shows mail sent to an alias
// from inside the organisation as sent to the mailbox's main address, so
// nothing on the message says it was meant for plans.
//
// A site that sends through Resend has no mailbox to read, so no inbox.
import { createHash, randomBytes } from "node:crypto";
import { graphFetch, microsoftSetting, sendEmail } from "@/lib/mail";
import {
  getData, countHit, getPlanIndex, getPlanInbox, setPlanInbox, getInboxItem, setInboxItem,
  getInboxPdf, setInboxPdf, deleteInboxPdf, deleteInboxItem, getInboxSub, setInboxSub, INBOX_PDF_DAYS
} from "@/lib/store";
import { isAdminEmail, isClubAdminEmail, membershipsForEmail } from "@/lib/directory";
import { teamFeatures } from "@/lib/teamSetup";
import { brisbaneTodayISO } from "@/lib/visibility";
import { sanitizePlan, isISODate, isClubPlan } from "@/lib/sessionPlan";
import { asWritten, weekOfLabel } from "@/lib/sessionPlanCheck";
import { knownPlanFor } from "@/lib/sessionPlans";
import { pdfPagesText } from "@/lib/pdfText";
import { copyPlan, PDF_MAX_BYTES } from "@/lib/planCopy";

export const INBOX_MAX = 100;            // items listed
export const PDFS_PER_EMAIL = 5;
export const INBOX_FOLDER = "Session plans";
const SUB_DAYS = 6;                      // Microsoft allows a mailbox subscription under 7
const norm = (v) => String(v ?? "").trim().toLowerCase();
const sha = (v) => createHash("sha256").update(String(v)).digest("hex");

// { on: true, mailbox, address, shared } when plans can arrive by email
// (`shared`: plans arrive in the mailbox the site sends from), else
// { on: false, why }.
export function inboxSetting(env = process.env) {
  const ms = microsoftSetting(env);
  const address = norm(env.PLANS_INBOX_ADDRESS);
  if (!ms.on) return { on: false, why: "The site doesn't send through Microsoft 365", address };
  if (!address) return { on: false, why: "PLANS_INBOX_ADDRESS not set", address };
  return { on: true, mailbox: address, address, shared: address === norm(ms.mailbox) };
}

// The site's address, for links in replies and the address Microsoft calls.
export const siteBase = (env = process.env) => String(env.AUTH_URL || env.NEXTAUTH_URL || "").trim().replace(/\/+$/, "");
export const itemLink = (id, env = process.env) => `${siteBase(env)}/admin?section=plans&plan=${id}`;
// What Microsoft sends back with each notification, so the site knows it is
// Microsoft's: made from the site's own secret, never sent anywhere else.
export const notifySecret = (env = process.env) => sha(`plan-inbox:${env.AUTH_SECRET || env.CRON_SECRET || ""}`).slice(0, 64);

// ---- who an email is from ---------------------------------------------------
const header = (msg, name) => (msg?.internetMessageHeaders || []).filter((h) => norm(h?.name) === name).map((h) => String(h.value ?? ""));
const domainOf = (address) => norm(address).split("@")[1] || "";
const within = (domain, of) => !!domain && !!of && (domain === of || domain.endsWith("." + of) || of.endsWith("." + domain));

// Whether the mail server vouches that the From address is real. From inside
// the same Microsoft 365 organisation there is no check to read: Exchange
// marks such mail itself (and strips the mark from anything arriving from
// outside). From outside: the first Authentication-Results header (the one
// the receiving server wrote) must show a DMARC pass, or SPF and DKIM passes
// for the From address's own domain.
export function senderProven(msg) {
  const from = norm(msg?.from?.emailAddress?.address);
  if (!from) return false;
  if (header(msg, "x-ms-exchange-organization-authas").some((v) => norm(v) === "internal")) return true;
  const results = norm(header(msg, "authentication-results")[0]);
  if (!results) return false;
  if (/\bdmarc=pass\b/.test(results)) return true;
  const d = domainOf(from);
  const spf = /\bspf=pass\b/.test(results) && within(/smtp\.mailfrom=(?:[^\s;@]*@)?([^\s;]+)/.exec(results)?.[1], d);
  const dkim = /\bdkim=pass\b/.test(results) && within(/header\.d=([^\s;]+)/.exec(results)?.[1], d);
  return spf && dkim;
}

// "manager" (a super admin or club admin), "coach" (of a team with Session
// plans on), or null for anyone else.
export async function senderRole(email) {
  const e = norm(email);
  if (!e) return null;
  if (isAdminEmail(e) || await isClubAdminEmail(e)) return "manager";
  const { memberships = [] } = (await membershipsForEmail(e)) || {};
  for (const m of memberships) {
    if (m.role !== "coach") continue;
    if (teamFeatures((await getData(m.teamSlug))?.team).sessionPlans) return "coach";
  }
  return null;
}

// ---- the mailbox (Microsoft Graph) -------------------------------------------
const box = (s) => `/users/${encodeURIComponent(s.mailbox)}`;
async function graphJson(path, init) {
  const res = await graphFetch(path, init);
  if (!res.ok) throw Object.assign(new Error(`graph ${res.status}`), { status: res.status });
  return res.status === 204 ? null : res.json().catch(() => null);
}

// Unread mail in the plans mailbox's inbox, oldest first.
export async function listNew(s) {
  const q = new URLSearchParams({
    $filter: "isRead eq false",
    $select: "id,subject,from,toRecipients,ccRecipients,receivedDateTime,hasAttachments,bodyPreview,internetMessageHeaders",
    $top: "25"
  });
  const got = await graphJson(`${box(s)}/mailFolders/inbox/messages?${q}`);
  return (got?.value || []).sort((a, b) => String(a.receivedDateTime).localeCompare(String(b.receivedDateTime)));
}
// A message's file attachments: [{ id, name, type, size }], pictures in the
// email's body left out.
export async function listAttachments(s, messageId) {
  const got = await graphJson(`${box(s)}/messages/${encodeURIComponent(messageId)}/attachments?$select=id,name,contentType,size,isInline`);
  return (got?.value || []).filter((a) => !a.isInline && String(a["@odata.type"] || "").endsWith("fileAttachment")).map((a) => ({ id: a.id, name: String(a.name || ""), type: norm(a.contentType), size: Number(a.size) || 0 }));
}
export async function getAttachment(s, messageId, attachmentId) {
  const got = await graphJson(`${box(s)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
  return Buffer.from(String(got?.contentBytes || ""), "base64");
}
// Read, and out of the inbox into the "Session plans" folder (made the first
// time), so the mailbox's own mail stays as it was.
export async function markDone(s, messageId) {
  await graphJson(`${box(s)}/messages/${encodeURIComponent(messageId)}`, { method: "PATCH", body: JSON.stringify({ isRead: true }) });
  const found = await graphJson(`${box(s)}/mailFolders?$filter=${encodeURIComponent(`displayName eq '${INBOX_FOLDER}'`)}&$select=id`);
  const folder = found?.value?.[0]?.id || (await graphJson(`${box(s)}/mailFolders`, { method: "POST", body: JSON.stringify({ displayName: INBOX_FOLDER }) }))?.id;
  if (folder) await graphJson(`${box(s)}/messages/${encodeURIComponent(messageId)}/move`, { method: "POST", body: JSON.stringify({ destinationId: folder }) });
}

// Microsoft tells the site when mail arrives in the inbox
// (app/api/session-plan/inbox/notify). A subscription lasts under seven days,
// so the scheduled sync renews it, and makes it again when it has gone.
// Answers "renewed", "made", "kept", or why not.
export async function ensureSubscription(env = process.env, now = Date.now()) {
  const s = inboxSetting(env);
  if (!s.on) return s.why;
  const base = siteBase(env);
  if (!/^https:\/\//.test(base)) return "AUTH_URL isn't an https address, so Microsoft has nowhere to call";
  const expires = new Date(now + SUB_DAYS * 24 * 3600 * 1000).toISOString();
  const resource = `users/${s.mailbox}/mailFolders('inbox')/messages`;
  let have = await getInboxSub();
  // One made for another mailbox (before plans had their own) is let go.
  if (have?.id && have.resource !== resource) {
    await graphFetch(`/subscriptions/${encodeURIComponent(have.id)}`, { method: "DELETE" }, env).catch(() => {});
    have = null;
  }
  if (have?.id) {
    if (Date.parse(have.expires) - now > (SUB_DAYS - 1) * 24 * 3600 * 1000) return "kept";
    const res = await graphFetch(`/subscriptions/${encodeURIComponent(have.id)}`, { method: "PATCH", body: JSON.stringify({ expirationDateTime: expires }) }, env);
    if (res.ok) { await setInboxSub({ id: have.id, expires, resource }); return "renewed"; }
  }
  const res = await graphFetch("/subscriptions", {
    method: "POST",
    body: JSON.stringify({
      changeType: "created",
      notificationUrl: `${base}/api/session-plan/inbox/notify`,
      resource,
      expirationDateTime: expires,
      clientState: notifySecret(env)
    })
  }, env);
  const made = res.ok ? await res.json().catch(() => null) : null;
  if (!made?.id) return `Microsoft didn't take the subscription (${res.status})`;
  await setInboxSub({ id: made.id, expires, resource });
  return "made";
}

// ---- one PDF into an item ----------------------------------------------------
// The plan in a PDF: { plan, known: true } for one the site has the data for
// (by its file name; no model call), else the model's copy with the pages'
// words to check it against: { plan, pagesText, weekLabel }. { error } in
// words worth showing when it can't be read.
export async function readPdf({ bytes, name }) {
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") return { error: "That isn't a PDF." };
  const known = sanitizePlan(knownPlanFor(name));
  if (known) return { plan: known, known: true };
  let pagesText;
  try { pagesText = await pdfPagesText(bytes); } catch { return { error: "The PDF couldn't be opened." }; }
  if (!pagesText.some((t) => t.trim().length > 20)) return { error: "The PDF has no words to read (it may be a scan)." };
  const got = await copyPlan({ bytes, file: name, pagesText });
  if (got.error) return { error: got.error };
  const weekOf = weekOfLabel(got.weekLabel, brisbaneTodayISO());
  return { plan: weekOf ? { ...got.plan, weekOf } : got.plan, pagesText, weekLabel: got.weekLabel };
}

const isMonday = (iso) => isISODate(iso) && new Date(iso + "T00:00:00Z").getUTCDay() === 1;
const daysApart = (a, b) => Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000;
// The club plan already in the library under this title and week, if any.
export const sameInLibrary = (plan, index) => (index || []).find((p) => isClubPlan(p) && p.title === plan.title && (p.weekOf || "") === (plan.weekOf || "") && (p.have || []).length >= p.pages) || null;

// What a club admin is asked about an item before it can be added, each with
// whether it is settled: [{ k, done, ... }].
//   week   the plan's week wasn't found, isn't a Monday or is over six months away
//   lines  lines of a copied plan aren't on their page as written (count)
//   dup    a plan of this title and week is already in the library
// A question once asked stays on the item (doc.asked), answered.
export function questionsOf(doc, index, todayISO = brisbaneTodayISO()) {
  const plan = doc?.plan;
  if (!plan) return [];
  const asked = new Set(doc.asked || []);
  const answers = doc.answers || {};
  const out = [];
  const weekOk = isMonday(plan.weekOf) && (daysApart(plan.weekOf, todayISO) <= 183 || answers.week === plan.weekOf);
  if (!weekOk || asked.has("week")) out.push({ k: "week", done: weekOk, printed: doc.weekLabel || "" });
  const amber = doc.pagesText ? asWritten(plan, doc.pagesText).length : 0;
  if (amber || asked.has("lines")) out.push({ k: "lines", done: !amber || answers.lines === amber, count: amber });
  const same = sameInLibrary(plan, index);
  if (same || asked.has("dup")) out.push({ k: "dup", done: !same || answers.dup === "replace", ...(same ? { planId: same.id } : {}) });
  return out;
}

// An item's row in the list, from its document.
export function itemRow(row, doc, index) {
  const plan = doc?.plan;
  const questions = questionsOf(doc, index).map(({ k, done }) => ({ k, done }));
  return {
    ...row,
    ...(plan ? { title: plan.title, weekOf: plan.weekOf || "", sessions: plan.sessions.length, blocks: plan.sessions.reduce((n, x) => n + x.blocks.length, 0) } : {}),
    questions
  };
}

const newId = () => "i" + randomBytes(6).toString("hex");
async function saveRow(row) {
  const list = await getPlanInbox();
  const next = [row, ...list.filter((r) => r.id !== row.id)].sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)));
  for (const gone of next.slice(INBOX_MAX)) await deleteInboxItem(gone.id);
  await setPlanInbox(next.slice(0, INBOX_MAX));
}

// Read (or read again) the PDF kept for an item, and write what was found.
export async function readItem(row) {
  const pdf = await getInboxPdf(row.id);
  if (!pdf?.data) {
    const failed = { ...row, state: "failed", note: "The PDF is no longer kept. Send it again." };
    await saveRow(failed);
    return failed;
  }
  const got = await readPdf({ bytes: Buffer.from(pdf.data, "base64"), name: row.file });
  if (got.error) {
    const failed = { ...row, state: "failed", note: got.error, questions: [] };
    await saveRow(failed);
    return failed;
  }
  const index = await getPlanIndex();
  const doc = { plan: got.plan, ...(got.known ? { known: true } : { pagesText: got.pagesText, weekLabel: got.weekLabel || "" }), answers: {} };
  doc.asked = questionsOf(doc, index).map((q) => q.k);
  await setInboxItem(row.id, doc);
  const { note, ...clean } = row;
  const next = itemRow({ ...clean, state: "review" }, doc, index);
  await saveRow(next);
  return next;
}

// ---- the replies ---------------------------------------------------------------
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const weekWords = (iso) => { const d = new Date(iso + "T00:00:00Z"); return `week beginning ${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// What the sender is told about one PDF.
export function replyFor(row, role) {
  if (row.state === "failed") return `${row.file} couldn't be read: ${row.note} A club admin can try it again from Club admin → Session plans.`;
  const open = (row.questions || []).filter((q) => !q.done).length;
  const first = `${row.title}${isISODate(row.weekOf) ? ` (${weekWords(row.weekOf)})` : ""} has arrived: ${count(row.sessions, "session")}, ${count(row.blocks, "block")}.`;
  if (role !== "manager") return `${first} A club admin will review it.`;
  return open
    ? `${first} ${count(open, "thing needs", "things need")} an answer first: ${itemLink(row.id)}`
    : `${first} Look it over and add it to the library: ${itemLink(row.id)}`;
}

async function reply(to, subject, lines) {
  try { await sendEmail({ to: [to], subject: `Re: ${String(subject || "Session plan").slice(0, 120)}`, text: lines.join("\n\n") }); } catch { /* the item is in the list either way */ }
}

// ---- the sweep -------------------------------------------------------------------
// Every new message once: who it is from, its PDFs into items, a reply, then
// out of the inbox. Answers what it did, for the job's log and the button:
// { ok, read, items, skipped, left } or { ok: false, why }. `left`, in a
// shared mailbox, counts the unread emails with a PDF that were left alone:
// { unproven } from an address the mail server didn't vouch for, { stranger }
// from one that may not send plans.
export async function sweep(env = process.env) {
  const s = inboxSetting(env);
  if (!s.on) return { ok: false, why: s.why };
  let messages;
  try { messages = await listNew(s); } catch (e) { return { ok: false, why: `The mailbox couldn't be read (${e.status || "no answer"})` }; }
  const done = { ok: true, read: 0, items: 0, skipped: 0, left: { unproven: 0, stranger: 0 } };
  const isPdf = (a) => a.type === "application/pdf" || /\.pdf$/i.test(a.name);
  for (const msg of messages) {
    const from = norm(msg.from?.emailAddress?.address);
    const proven = senderProven(msg);
    const role = proven ? await senderRole(from) : null;
    let files = null;
    if (s.shared) {
      // The mailbox has mail of its own: only a PDF from someone who may send
      // plans is taken. Anything else is not opened, answered or moved.
      if (!msg.hasAttachments) continue;
      try { files = await listAttachments(s, msg.id); } catch { continue; }
      if (!files.some(isPdf)) continue;
      if (!role) { done.left[proven ? "stranger" : "unproven"]++; continue; }
    }
    // Once: the first sweep to count this message takes it.
    if ((await countHit(`plan-inbox:msg:${sha(msg.id)}`, 30 * 24 * 3600)) !== 1) { done.skipped++; continue; }
    done.read++;
    try {
      if (!role) {
        // A stranger's files are never kept. One reply a day to an address.
        if (from && proven && (await countHit(`plan-inbox:unknown:${sha(from)}:${brisbaneTodayISO()}`, 2 * 24 * 3600)) === 1) {
          await reply(from, msg.subject, ["This address isn't set up to send session plans to FootballMGR."]);
        }
      } else {
        const all = files || (msg.hasAttachments ? await listAttachments(s, msg.id) : []);
        const pdfs = all.filter(isPdf);
        const lines = [];
        if (!pdfs.length) lines.push("There was no PDF attached.");
        for (const a of pdfs.slice(0, PDFS_PER_EMAIL)) {
          if (a.size > PDF_MAX_BYTES) { lines.push(`${a.name} is over 3.5 MB, which is more than can be read. Save it at a smaller size and send it again.`); continue; }
          const bytes = await getAttachment(s, msg.id, a.id);
          if (bytes.length > PDF_MAX_BYTES) { lines.push(`${a.name} is over 3.5 MB, which is more than can be read. Save it at a smaller size and send it again.`); continue; }
          const row = { id: newId(), receivedAt: msg.receivedDateTime || new Date().toISOString(), from, subject: String(msg.subject || "").slice(0, 200), file: a.name.slice(0, 200), bytes: bytes.length, state: "reading", questions: [], ...(msg.bodyPreview ? { said: String(msg.bodyPreview).slice(0, 300) } : {}) };
          await setInboxPdf(row.id, { name: row.file, data: bytes.toString("base64") });
          await saveRow(row);
          lines.push(replyFor(await readItem(row), role));
          done.items++;
        }
        if (pdfs.length > PDFS_PER_EMAIL) lines.push(`Only the first ${PDFS_PER_EMAIL} PDFs of an email are read. Send the others in another email.`);
        await reply(from, msg.subject, lines);
      }
    } catch (e) {
      console.warn(`[plan-inbox] a message couldn't be finished: ${e?.status || e?.message || e}`);
    }
    try { await markDone(s, msg.id); } catch (e) { console.warn(`[plan-inbox] a message couldn't be moved: ${e?.status || e?.message || e}`); }
  }
  await tidy();
  return done;
}

// PDFs are kept while their item is open and for 30 days at most: one whose
// item was added (every page in), dismissed, or is older than that goes.
export async function tidy(now = Date.now()) {
  const [list, index] = await Promise.all([getPlanInbox(), getPlanIndex()]);
  let changed = false;
  const next = [];
  for (const r of list) {
    if (r.pdfGone) { next.push(r); continue; }
    const old = now - Date.parse(r.receivedAt) > INBOX_PDF_DAYS * 24 * 3600 * 1000;
    const plan = r.state === "added" ? index.find((p) => p.id === r.planId) : null;
    const finished = r.state === "dismissed" || (r.state === "added" && (!plan || (plan.have || []).length >= plan.pages));
    if (old || finished) { await deleteInboxPdf(r.id); next.push({ ...r, pdfGone: true }); changed = true; } else next.push(r);
  }
  if (changed) await setPlanInbox(next);
}
