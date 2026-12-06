// The consent step of an AI assistant's sign-in (app/oauth/authorize): check
// what the app asked for, remember it while the person reads the page, and
// turn their answer into a one-time code for the app, or a "no".
//
// Nothing the page posts back is trusted but its answer: the request it
// answers is kept here under a random id (10 minutes, used once), with the
// identity that saw the page, and the post must come from that same identity.
// That id is also what stops another site posting the form for someone.
import { mcpPut, mcpTake } from "@/lib/store";
import { findClient, redirectMatches, validChallenge, ourResource, issuerFor, backTo } from "@/lib/mcp/oauth";
import { sha256, newToken, putCode, sameIdentity, cleanScopes } from "@/lib/mcp/grants";

export const REQUEST_SECONDS = 600;
const PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"];

// The authorize request's parameters, as a page gets them (searchParams).
// Returns one of:
//   { fatal }          shown on the page: the app or its return address isn't
//                      known, so nothing may be sent back to it
//   { redirectError }  an OAuth error sent back to the app's address
//   { ok }             what the consent page needs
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
  const err = (error, error_description) => ({ redirectError: backTo(p.redirect_uri, { error, error_description, state: p.state, iss }) });
  if (p.response_type !== "code") return err("unsupported_response_type", "Only response_type=code is supported.");
  if (p.code_challenge_method !== "S256" || !validChallenge(p.code_challenge)) return err("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  if (p.state.length > 1000) return err("invalid_request", "state is too long.");
  const resource = ourResource(p.resource || null, req);
  if (!resource) return err("invalid_target", "resource isn't this site's MCP server.");
  return {
    ok: {
      client: { clientId: client.clientId, clientName: client.clientName || "", cimd: !!client.cimd },
      redirectUri: p.redirect_uri,
      state: p.state,
      codeChallenge: p.code_challenge,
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
export async function decideConsent({ id, allow, write, admin, identity, canAdmin }) {
  const rec = typeof id === "string" && id.startsWith("fmgr_rq_") ? await mcpTake("req", sha256(id)) : null;
  if (!rec) return { fatal: "This page has run out. Go back to the app and connect again." };
  if (!sameIdentity(rec.identity, identity)) return { fatal: "You're signed in as someone else now. Go back to the app and connect again." };
  const back = (params) => ({ redirect: backTo(rec.redirectUri, { ...params, state: rec.state, iss: rec.iss }) });
  if (!allow) return back({ error: "access_denied", error_description: "The person chose not to connect." });
  const scopes = ["read", write ? "write" : null, admin && canAdmin ? "admin" : null].filter(Boolean);
  const code = await putCode({ identity: { mode: "account", email: rec.identity.email }, clientId: rec.client.clientId, clientName: rec.client.clientName, redirectUri: rec.redirectUri, codeChallenge: rec.codeChallenge, resource: rec.resource, scopes });
  return back({ code });
}

// A return address as the page names it: the host, or the app's scheme.
export function returnPlace(uri) {
  try {
    const u = new URL(uri);
    return u.protocol === "https:" || u.protocol === "http:" ? u.host : u.protocol.replace(/:$/, "") + " app";
  } catch { return "the app"; }
}
