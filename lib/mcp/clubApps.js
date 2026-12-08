// Club apps: sign-in apps a super admin sets up on /connect for a service the
// whole club uses, such as Microsoft Copilot (Teams, Copilot Chat) or a
// Copilot Studio agent (README, "Microsoft Copilot and Copilot Studio").
//
// An app that registers itself (POST /oauth/register) is forgotten after a
// day if nobody signs in through it, then 180 days after it was last used.
// A Microsoft setup holds one app's id and secret for every coach, so it
// can't lose them in a quiet off-season. A club app never runs out. Its return
// addresses can be changed (Copilot Studio shows its own only after its tool
// is saved), and its secret replaced. It is always confidential: every token
// request brings its secret.
//
// `pkceOptional`: Copilot Studio's sign-in for a chat on a website (Generic
// OAuth 2) has no way to send PKCE. Such an app may leave it out; a sign-in
// that does send it must still prove it.
//
// Taken away, it can't sign anyone in or refresh a token: its connections
// stop within a day, when their access tokens run out.
import crypto from "node:crypto";
import { mcpGet, mcpPut, mcpDrop } from "@/lib/store";
import { sha256, newToken } from "@/lib/mcp/grants";
import { redirectUriProblem, cleanText } from "@/lib/mcp/oauth";

export const MAX_CLUB_APPS = 10;
const MAX_ADDRESSES = 5;
const LIST = "all";

async function ids() {
  const rec = await mcpGet("clubapps", LIST);
  return Array.isArray(rec?.ids) ? rec.ids : [];
}

const view = (clientId, rec) => ({
  clientId,
  name: rec.clientName,
  redirectUris: rec.redirectUris,
  pkceOptional: !!rec.pkceOptional,
  createdAt: rec.createdAt,
  createdBy: rec.createdBy,
  secretMadeAt: rec.secretMadeAt
});

// The club's apps, newest first.
export async function listClubApps() {
  const out = [];
  for (const id of await ids()) {
    const rec = await mcpGet("client", id);
    if (rec?.club) out.push(view(id, rec));
  }
  return out.reverse();
}

// { name, redirectUris, pkceOptional } as the form sends them, checked:
// { name, uris, pkceOptional } or { error }.
function checked({ name, redirectUris, pkceOptional }) {
  const clean = cleanText(name, 100);
  if (!clean) return { error: "Give the app a name." };
  const list = (Array.isArray(redirectUris) ? redirectUris : String(redirectUris || "").split(/[\s,]+/))
    .map((u) => String(u).trim()).filter(Boolean);
  const uris = [...new Set(list)];
  if (uris.length > MAX_ADDRESSES) return { error: `An app may have up to ${MAX_ADDRESSES} return addresses.` };
  for (const u of uris) {
    const problem = redirectUriProblem(u);
    if (problem) return { error: `${u}: ${problem}.` };
    if (!u.startsWith("https://")) return { error: `${u}: a club app's return address must start with https://.` };
  }
  return { name: clean, uris, pkceOptional: pkceOptional === true };
}

// Make one. Answers { app, secret } (the secret is shown once and kept only
// as its hash) or { error }.
export async function createClubApp(form, by) {
  const c = checked(form || {});
  if (c.error) return c;
  const list = await ids();
  if (list.length >= MAX_CLUB_APPS) return { error: `The club has ${MAX_CLUB_APPS} apps already. Remove one first.` };
  const clientId = "fmgr_c_" + crypto.randomBytes(16).toString("base64url");
  const secret = newToken("fmgr_cs_");
  const now = new Date().toISOString();
  const rec = { clientName: c.name, redirectUris: c.uris, authMethod: "client_secret_post", secretOptional: false, secretHash: sha256(secret), club: true, pkceOptional: c.pkceOptional, createdAt: now, createdBy: String(by || ""), secretMadeAt: now };
  await mcpPut("client", clientId, rec);
  await mcpPut("clubapps", LIST, { ids: [...list, clientId] });
  return { app: view(clientId, rec), secret };
}

async function clubApp(clientId) {
  if (typeof clientId !== "string" || !clientId.startsWith("fmgr_c_")) return null;
  const rec = await mcpGet("client", clientId);
  return rec?.club ? rec : null;
}

// Change its name, return addresses or PKCE rule. { app } or { error }.
export async function updateClubApp(clientId, form) {
  const rec = await clubApp(clientId);
  if (!rec) return { error: "That app isn't one of the club's." };
  const c = checked(form || {});
  if (c.error) return c;
  const next = { ...rec, clientName: c.name, redirectUris: c.uris, pkceOptional: c.pkceOptional };
  if (!(await mcpPut("client", clientId, next, undefined, { onlyIfExists: true }))) return { error: "That app isn't one of the club's." };
  return { app: view(clientId, next) };
}

// A new secret; the old one stops working at once. { app, secret } or { error }.
export async function newClubAppSecret(clientId) {
  const rec = await clubApp(clientId);
  if (!rec) return { error: "That app isn't one of the club's." };
  const secret = newToken("fmgr_cs_");
  const next = { ...rec, secretHash: sha256(secret), secretMadeAt: new Date().toISOString() };
  if (!(await mcpPut("client", clientId, next, undefined, { onlyIfExists: true }))) return { error: "That app isn't one of the club's." };
  return { app: view(clientId, next), secret };
}

export async function removeClubApp(clientId) {
  const rec = await clubApp(clientId);
  if (!rec) return { error: "That app isn't one of the club's." };
  await mcpDrop("client", clientId);
  await mcpPut("clubapps", LIST, { ids: (await ids()).filter((id) => id !== clientId) });
  return { ok: true };
}
