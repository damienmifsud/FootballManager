import { mcpEnabled, findClient, keepClient, clientSecretOk, clientCredentials, pkceMatches, ourResource, senderOf } from "@/lib/mcp/oauth";
import { takeCode, takeRefresh, peekRefresh, createGrant, getGrant, issueTokens, identityStillValid, cleanScopes, codeMadeGrant, rememberRefreshAnswer, refreshNotAnswered, sha256 } from "@/lib/mcp/grants";
import { json, notFound, preflight, oauthError, readForm } from "@/lib/mcp/http";
import { countHit, peekCount } from "@/lib/store";

export const dynamic = "force-dynamic";

// Failed tries per registered app and address (ten minutes), and refreshes
// per connection (an hour). Failed tries are counted only for an app that
// registered itself here (an fmgr_c_ id: one per sign-up, so one person's).
// An app known by its metadata document (ChatGPT, Grok) and a club app
// (lib/mcp/clubApps.js: Microsoft Copilot, Copilot Studio) each have one id
// for everyone, and call from their maker's few servers, so a count on them
// would be shared by every family using them: other people's out-of-date
// tokens, or anyone sending the club app's id with a wrong secret, could
// lock them all out. Nothing here can be guessed anyway: codes, refresh
// tokens and secrets are 256-bit random (lib/mcp/grants.js newToken).
const FAILS_PER_10_MIN = 30;
const REFRESHES_PER_HOUR = 30;

// The token endpoint (OAuth 2.1): a one-time code from the consent page, or
// a refresh token, for an access token (a day) and a new refresh token (30
// days from now; the old one stops working). Every code needs its PKCE
// verifier and must come back from the app it was made for. An app known by
// its metadata document isn't read here: its codes and refresh tokens are
// already bound to its id, and only the consent page reads its details.
// Going too fast is answered 429 with Retry-After and invalid_request (RFC
// 6749 has no error of its own for it; "slow_down" is a device sign-in's).
export async function POST(req) {
  if (!mcpEnabled()) return notFound();
  const form = await readForm(req);
  if (!form) return oauthError("invalid_request", "The request couldn't be read.");
  const { clientId, secret, basic } = clientCredentials(req, form);
  if (!clientId) return oauthError("invalid_client", "client_id is required.", 401);
  const client = await findClient(clientId, { fetch: false });
  const failKey = clientId.startsWith("fmgr_c_") && !client.club ? `mcp:tokenfail:${sha256(clientId + "|" + senderOf(req)).slice(0, 24)}` : null;
  const fail = async (...args) => { if (failKey) await countHit(failKey, 600).catch(() => 0); return oauthError(...args); };
  if (failKey && (await peekCount(failKey).catch(() => 0)) >= FAILS_PER_10_MIN) return oauthError("invalid_request", "Too many failed tries. Try again in a few minutes.", 429, { "retry-after": "600" });

  if (client.error || !clientSecretOk(client, secret) || form.get("client_assertion")) {
    return fail("invalid_client", "The app's credentials weren't accepted.", 401, basic ? { "www-authenticate": 'Basic realm="Football MGR"' } : {});
  }

  const grantType = form.get("grant_type");
  if (grantType === "authorization_code") {
    const code = await takeCode(form.get("code") || "");
    if (!code) return fail("invalid_grant", "The code is wrong, used or out of date. Sign in again.");
    if (code.clientId !== clientId) return fail("invalid_grant", "The code was made for another app.");
    if (form.has("redirect_uri") && form.get("redirect_uri") !== code.redirectUri) return fail("invalid_grant", "redirect_uri doesn't match the sign-in.");
    if (code.codeChallenge) {
      if (!pkceMatches(form.get("code_verifier") || "", code.codeChallenge)) return fail("invalid_grant", "code_verifier doesn't match.");
    } else if (!(client.club && client.pkceOptional && secret) || form.get("code_verifier")) {
      // A sign-in without PKCE is only a club app's that may leave it out,
      // with its secret; a verifier for a sign-in that had no challenge is
      // someone else's (RFC 9700 §2.1.1).
      return fail("invalid_grant", "code_verifier doesn't match.");
    }
    if (form.get("resource") && ourResource(form.get("resource"), req) !== code.resource) return fail("invalid_target", "resource doesn't match the sign-in.");
    if (!(await identityStillValid(code.identity))) return fail("invalid_grant", "That sign-in is no longer valid. Sign in again.");
    const grant = await createGrant({ identity: code.identity, kind: "oauth", clientId, clientName: code.clientName || client.clientName, scopes: code.scopes, resource: code.resource });
    await codeMadeGrant(code.hash, grant.id);
    await keepClient(client);
    return json(await issueTokens(grant));
  }

  if (grantType === "refresh_token") {
    const presented = form.get("refresh_token") || "";
    // Turned away before the token is used up, so the app can try again
    // with the same token: another app's token, or too many refreshes.
    const waiting = await peekRefresh(presented);
    if (waiting) {
      if (waiting.clientId !== clientId) return fail("invalid_grant", "The refresh token was made for another app.");
      if ((await countHit(`mcp:refresh:${waiting.grantId}`, 3600).catch(() => 0)) > REFRESHES_PER_HOUR) return oauthError("invalid_request", "Too many refreshes. Try again later.", 429, { "retry-after": "600" });
    }
    const rt = await takeRefresh(presented, { justSeen: !!waiting });
    // The same refresh token again within ten minutes (two calls racing, or
    // an answer lost on the way): the same answer as the first time.
    if (rt?.answer) return rt.clientId === clientId ? json(rt.answer) : fail("invalid_grant", "The refresh token was made for another app.");
    if (!rt) return fail("invalid_grant", "The refresh token is wrong, used or out of date. Sign in again.");
    // From here the old token is used up: whatever stops this refresh now is
    // noted, so a second try racing it gets its "no" at once.
    const spent = async (...args) => { await refreshNotAnswered(presented, { clientId }).catch(() => {}); return fail(...args); };
    if (rt.clientId !== clientId) return spent("invalid_grant", "The refresh token was made for another app.");
    const grant = await getGrant(rt.grantId);
    if (!grant || !(await identityStillValid(grant.identity))) return spent("invalid_grant", "This connection was removed or is no longer valid. Sign in again.");
    if (form.get("resource") && ourResource(form.get("resource"), req) !== (rt.resource || grant.resource)) return spent("invalid_target", "resource doesn't match the sign-in.");
    // A refresh may ask for less than it had, never more.
    const asked = form.get("scope");
    const scopes = asked ? cleanScopes(asked, grant.identity).filter((s) => rt.scopes.includes(s)) : rt.scopes;
    const answer = await issueTokens(grant, { scopes, resource: rt.resource });
    await rememberRefreshAnswer(presented, { clientId, answer });
    await keepClient(client);
    return json(answer);
  }

  return fail("unsupported_grant_type", "grant_type must be authorization_code or refresh_token.");
}
export const OPTIONS = preflight;
