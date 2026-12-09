// Changes an AI assistant may ask for but never make on its own say-so:
// deleting a game, training or a player, and changing an email that decides
// who can sign in. Text other people wrote (a reply's reason, a document)
// reaches the assistant, and a model can be talked into things, so these
// wait for the person to approve them on the site, outside the model, on
// /connect.
//
// The tool keeps the request here (30 minutes) and tells the assistant to
// ask the person to open /connect. Approving there runs the same tool, as
// the person, with the details stored when it asked (never new ones), and
// only while the connection that asked is still live and the thing to change
// is still as it was described.
import { mcpPut, mcpGet, mcpTake, mcpIndexAdd, mcpIndexRemove, mcpIndexList } from "@/lib/store";
import { ownerKey, newId, getGrant, sameIdentity } from "@/lib/mcp/grants";
import { logEvent } from "@/lib/mcp/audit";

export const APPROVAL_SECONDS = 30 * 60;
export const MAX_PENDING = 20;

const idx = (owner) => "approvals:" + owner;
const view = (a) => ({ id: a.id, app: a.app, tool: a.tool, team: a.teamName || a.team, summary: a.summary, createdAt: a.createdAt, expiresAt: a.expiresAt });

// The changes waiting for this person, oldest first. Ones that ran out are
// tidied from the list as it is read.
async function pendingOf(owner) {
  const ids = await mcpIndexList(idx(owner));
  const recs = await Promise.all(ids.map((id) => mcpGet("approval", id)));
  await Promise.all(ids.filter((_, i) => !recs[i]).map((id) => mcpIndexRemove(idx(owner), id)));
  return recs.filter(Boolean).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

// Keep a change for the person to approve. The same change asked for again
// (same connection, tool and details) is the one already waiting, not a
// second. Returns { id } or { error }.
export async function requestApproval({ grant, scopes, tool, args, team, teamName, summary }) {
  const owner = ownerKey(grant?.identity);
  if (!owner) return { error: "This connection isn't signed in as anyone, so it can't ask for approval." };
  const pending = await pendingOf(owner);
  // The same change asked for again is the one waiting, if it still reads
  // the same; if the team has changed since, the new wording replaces it.
  const same = pending.find((a) => a.grantId === grant.id && a.tool === tool && a.team === team && JSON.stringify(a.args) === JSON.stringify(args));
  if (same && same.summary === String(summary || "").slice(0, 500)) return { id: same.id, again: true };
  if (same) { await mcpTake("approval", same.id); await mcpIndexRemove(idx(owner), same.id); pending.splice(pending.indexOf(same), 1); }
  if (pending.length >= MAX_PENDING) return { error: `There are already ${MAX_PENDING} changes waiting for approval on the site. Approve or decline those first.` };
  const now = Date.now();
  const rec = {
    id: newId(),
    owner,
    identity: grant.identity,
    grantId: grant.id,
    // What the call that asked could do (a token can do less than its
    // grant): the change is made with no more than this.
    scopes: Array.isArray(scopes) ? scopes : [],
    app: grant.clientName,
    tool,
    args,
    team,
    teamName,
    summary: String(summary || "").slice(0, 500),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + APPROVAL_SECONDS * 1000).toISOString()
  };
  await mcpPut("approval", rec.id, rec, APPROVAL_SECONDS);
  await mcpIndexAdd(idx(owner), rec.id);
  await logEvent({ event: "asked for approval", grant, team, tool, detail: rec.summary });
  return { id: rec.id };
}

export async function listApprovals(identity) {
  const owner = ownerKey(identity);
  return owner ? (await pendingOf(owner)).map(view) : [];
}

// The person's answer. `run(record, grant)` carries the change out (the
// tool's own code, lib/mcp/server.js runApproved) and returns { ok, text }.
// Taken from the store before it runs, so two clicks run it once. Returns
// { ok, text } or { error, status }.
export async function decideApproval(identity, id, approve, run) {
  const gone = { error: "That change isn't waiting any more. Ask the assistant again.", status: 404 };
  if (typeof id !== "string" || !id) return gone;
  const seen = await mcpGet("approval", id);
  if (!seen || !sameIdentity(seen.identity, identity)) return gone;
  const rec = await mcpTake("approval", id);
  if (!rec) return gone;
  await mcpIndexRemove(idx(rec.owner), rec.id);
  const grant = await getGrant(rec.grantId);
  if (!approve) {
    await logEvent({ event: "declined", grant, identity, team: rec.team, tool: rec.tool, detail: rec.summary });
    return { ok: true, text: "Declined. Nothing was changed." };
  }
  if (!grant) {
    await logEvent({ event: "approved too late", identity, team: rec.team, tool: rec.tool, detail: "the connection had ended" });
    return { error: "The connection that asked for this has ended, so nothing was changed.", status: 410 };
  }
  const out = await run(rec, grant);
  await logEvent({ event: out.ok ? "approved" : "approved but not done", grant, identity, team: rec.team, tool: rec.tool, detail: out.ok ? rec.summary : out.text });
  return out.ok ? { ok: true, text: out.text } : { error: out.text, status: 409 };
}
