// The consent step of an AI assistant's sign-in (app/oauth/authorize): check
// what the app asked for, remember it while the person reads the page, and
// turn their answer into a one-time code for the app, or a "no".
//
// Nothing the page posts back is trusted but its answer: the request it
// answers is kept here under a random id (10 minutes, answered once), with
// the identity that saw the page, and the post must come from that same
// identity. That id is also what stops another site posting the form for
// someone.
import { mcpPut, mcpGet, mcpDrop } from "@/lib/store";
import { findClient, redirectMatches, validChallenge, ourResource, issuerFor, backTo } from "@/lib/mcp/oauth";
import { sha256, newToken, putCode, sameIdentity, cleanScopes, sealFor, openWith } from "@/lib/mcp/grants";

export const REQUEST_SECONDS = 600;
const ANSWER_SECONDS = 60;
const ANSWER_TRIES = 20;
const ANSWER_STEP_MS = 150;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"];

// The authorize request's parameters, as a page gets them (searchParams).
// Returns one of:
//   { fatal }          shown on the page: the app or its return address isn't
//                      known, so nothing may be sent back to it
//   { redirectError }  an OAuth error sent back to the app's address
//   { ok }             what the consent page needs
//
// Anyone can register an app here, or publish a metadata document, listing
// any return address they like. Sending a bad request's error straight back
// to that address would turn a link on this site into a link to anywhere
// (RFC 9700 §4.11.2, an "open redirector"), so an error is sent back only to
// one of the well-known assistants (`trusted`: lib/mcp/oauth.js findClient),
// whose return addresses are its maker's own. Any other app's error is shown
// here on the page instead. A request that is right goes back to the app only
// after the person has seen the consent page and chosen.
export async function checkAuthorizeRequest(searchParams, req, opts) {
  const sp = searchParams || {};
  for (const k of PARAMS) if (Array.isArray(sp[k])) return { fatal: `The sign-in request has ${k} more than once.` };
  const p = Object.fromEntries(PARAMS.map((k) => [k, typeof sp[k] === "string" ? sp[k] : ""]));
  const client = await findClient(p.client_id, opts);
  if (client.error) return { fatal: client.error };
  if (!p.redirect_uri || !redirectMatches(client.redirectUris, p.redirect_uri)) {
    return { fatal: "The app asked to come back to an address it didn't register. Remove the connector in the app and add it again." };
  }
  const iss = issuerFor(req);
  const err = (error, error_description) => (client.trusted
    ? { redirectError: backTo(p.redirect_uri, { error, error_description, state: p.state, iss }) }
    : { fatal: `The app asked to connect in a way Football MGR doesn't take (${error_description}) Go back to the app and connect again; if this keeps happening, the app can't connect to Football MGR yet.` });
  if (p.response_type !== "code") return err("unsupported_response_type", "Only response_type=code is supported.");
  // PKCE, unless a club app that may leave it out (lib/mcp/clubApps.js) does:
  // then its secret, required at the token endpoint, is the proof instead.
  const noPkce = client.club && client.pkceOptional && !p.code_challenge && !p.code_challenge_method;
  if (!noPkce && (p.code_challenge_method !== "S256" || !validChallenge(p.code_challenge))) return err("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  if (p.state.length > 1000) return err("invalid_request", "state is too long.");
  const resource = ourResource(p.resource || null, req);
  if (!resource) return err("invalid_target", "resource isn't this site's MCP server.");
  return {
    ok: {
      client: { clientId: client.clientId, clientName: client.clientName || "", cimd: !!client.cimd, club: !!client.club },
      redirectUri: p.redirect_uri,
      state: p.state,
      codeChallenge: noPkce ? null : p.code_challenge,
      resource,
      scopesAsked: p.scope ? cleanScopes(p.scope) : null,
      iss
    }
  };
}

// The request, kept while the person decides. Returns the id the form posts.
export async function startConsent(identity, ok) {
  const id = newToken("fmgr_rq_");
  await mcpPut("req", sha256(id), { ...ok, identity, createdAt: new Date().toISOString() }, REQUEST_SECONDS);
  return id;
}

// The person's answer. `identity` is who is signed in as the form is posted;
// `canAdmin` whether they run a club. Returns { redirect } (the app's
// address, with a code or access_denied) or { fatal } for the page.
//
// Each page is answered once. A second post of the same page within a
// minute (Allow clicked twice: the browser drops the first answer and shows
// the second) gets the first answer again, the same code, rather than "this
// page has run out", which would leave the app waiting for a code that was
// made but never arrived. The first answer is kept sealed with the page's own
// id (sealFor), which only that page held, and is given only to the same
// person. A post from someone else signed in uses nothing up.
export async function decideConsent({ id, allow, write, admin, identity, canAdmin }) {
  const ranOut = { fatal: "This page has run out. Go back to the app and connect again." };
  if (typeof id !== "string" || !id.startsWith("fmgr_rq_")) return ranOut;
  const hash = sha256(id);
  const rec = await mcpGet("req", hash);
  if (!rec) return (await answerGiven(id, hash, identity)) || ranOut;
  if (!sameIdentity(rec.identity, identity)) return { fatal: "You're signed in as someone else now. Go back to the app and connect again." };
  // One post answers the page: the first to claim it (set only if absent).
  const first = await mcpPut("reqdone", hash, { pending: true }, ANSWER_SECONDS, { onlyIfAbsent: true });
  if (!first) return (await answerGiven(id, hash, identity, { wait: true })) || ranOut;
  const back = (params) => backTo(rec.redirectUri, { ...params, state: rec.state, iss: rec.iss });
  let redirect;
  if (!allow) redirect = back({ error: "access_denied", error_description: "The person chose not to connect." });
  else {
    const scopes = ["read", write ? "write" : null, admin && canAdmin ? "admin" : null].filter(Boolean);
    const code = await putCode({ identity: { mode: "account", email: rec.identity.email }, clientId: rec.client.clientId, clientName: rec.client.clientName, redirectUri: rec.redirectUri, codeChallenge: rec.codeChallenge, resource: rec.resource, scopes });
    redirect = back({ code });
  }
  await mcpPut("reqdone", hash, { sealed: sealFor(id, "reqdone", { redirect, identity: rec.identity }) }, ANSWER_SECONDS);
  await mcpDrop("req", hash);
  return { redirect };
}

// The answer already given to this page, for the same person; with `wait`,
// waiting a moment (up to 3 seconds) for a first post still making it.
async function answerGiven(id, hash, identity, { wait = false } = {}) {
  for (let i = 0; ; i++) {
    const done = await mcpGet("reqdone", hash);
    const given = done?.sealed ? openWith(id, "reqdone", done.sealed) : null;
    if (given) return sameIdentity(given.identity, identity) ? { redirect: given.redirect } : null;
    if (!wait || !done?.pending || i >= ANSWER_TRIES) return null;
    await sleep(ANSWER_STEP_MS);
  }
}

// A return address as the page names it: the host, or the app's scheme.
export function returnPlace(uri) {
  try {
    const u = new URL(uri);
    return u.protocol === "https:" || u.protocol === "http:" ? u.host : u.protocol.replace(/:$/, "") + " app";
  } catch { return "the app"; }
}
