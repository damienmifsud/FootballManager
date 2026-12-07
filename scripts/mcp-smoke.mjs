#!/usr/bin/env node
// Checks a site's AI assistant connection (MCP) from outside, the way Claude,
// ChatGPT or Grok first meet it, with how long each step took:
//
//   node scripts/mcp-smoke.mjs https://your-dev-site.onrender.com/api/mcp
//
// 1. The MCP address, with no token, answers 401 and says where sign-in is.
// 2. Its resource metadata names exactly that address and an issuer.
// 3. The issuer's metadata matches it (PKCE S256, registration, metadata
//    documents, endpoints).
// 4. An app can register itself (as Claude's connector does).
// 5. Starting a sign-in with no browser session goes to the site's login.
// With MCP_TOKEN set (a personal token from /connect), it also connects and
// lists the tools, and calls whoami.
//
// Step 4 registers a test app, which the site forgets after a day unless it is
// used. Nothing else is written.

const target = process.argv[2];
if (!target) {
  console.error("Usage: node scripts/mcp-smoke.mjs https://SITE/api/mcp");
  process.exit(2);
}
const mcpUrl = target.replace(/\/+$/, "");
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
let failed = 0;

async function step(name, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    console.log(`ok   ${name} (${Date.now() - t0} ms)${note ? `: ${note}` : ""}`);
    return true;
  } catch (e) {
    failed++;
    console.log(`FAIL ${name} (${Date.now() - t0} ms): ${e.message}`);
    return false;
  }
}
const must = (cond, msg) => { if (!cond) throw new Error(msg); };
const getJson = async (url, init) => {
  const r = await fetch(url, { redirect: "manual", ...init });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  return { r, body, text };
};

const INIT = {
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-smoke", version: "1" } }
};
const rpc = (body, token, extra = {}) => fetch(mcpUrl, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
  body: JSON.stringify(body)
});

let prmUrl, as, asMeta, clientId;

await step("MCP address asks for sign-in", async () => {
  const r = await rpc(INIT);
  must(r.status === 401, `expected 401, got ${r.status}${r.status === 404 ? " (is MCP on? MCP_ENABLED, AUTH_SECRET)" : ""}`);
  const www = r.headers.get("www-authenticate") || "";
  must(/^Bearer\b/i.test(www), `no Bearer challenge (${www || "none"})`);
  prmUrl = /resource_metadata="([^"]+)"/.exec(www)?.[1];
  must(prmUrl, `challenge names no resource_metadata (${www})`);
  return prmUrl;
});

if (prmUrl) await step("resource metadata names this address", async () => {
  const { r, body } = await getJson(prmUrl);
  must(r.ok && body, `${prmUrl} answered ${r.status}`);
  must(body.resource === mcpUrl, `resource is ${body.resource}, not ${mcpUrl} (use that address exactly, or set AUTH_URL / MCP_HOSTS)`);
  as = body.authorization_servers?.[0];
  must(as, "no authorization_servers");
  return `issuer ${as}`;
});

if (as) await step("sign-in server metadata", async () => {
  const u = new URL(as);
  const { r, body } = await getJson(`${u.origin}/.well-known/oauth-authorization-server${u.pathname === "/" ? "" : u.pathname}`);
  must(r.ok && body, `answered ${r.status}`);
  must(body.issuer === as, `issuer is ${body.issuer}, not ${as}`);
  must((body.code_challenge_methods_supported || []).includes("S256"), "no PKCE S256");
  for (const k of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) must(body[k], `no ${k}`);
  // ChatGPT and Grok sign in with a metadata document they publish (and Grok
  // Bot most likely with Cursor's).
  must(body.client_id_metadata_document_supported === true, "client_id_metadata_document_supported isn't true");
  asMeta = body;
  return `registration ${body.registration_endpoint}`;
});

if (asMeta) await step("an app can register (as Claude's connector does)", async () => {
  const { r, body, text } = await getJson(asMeta.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Smoke test", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] })
  });
  must(r.status === 201 || r.status === 200, `answered ${r.status}: ${text.slice(0, 200)}`);
  clientId = body?.client_id;
  must(clientId, "no client_id");
  return clientId;
});

if (clientId) await step("starting a sign-in goes to the site's login", async () => {
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: CALLBACK, state: "smoke",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", code_challenge_method: "S256",
    resource: mcpUrl, scope: "read write"
  });
  const r = await fetch(`${asMeta.authorization_endpoint}?${q}`, { redirect: "manual" });
  const loc = r.headers.get("location") || "";
  must(r.status >= 300 && r.status < 400, `expected a redirect to sign in, got ${r.status}`);
  must(/\/login\?/.test(loc) && /callbackUrl=/.test(loc), `redirected to ${loc}`);
  return loc.slice(0, 120);
});

const token = process.env.MCP_TOKEN;
if (token) {
  let names = [];
  await step("connects with MCP_TOKEN", async () => {
    const r = await rpc(INIT, token);
    const body = await r.json().catch(() => null);
    must(r.ok && body?.result?.serverInfo, `answered ${r.status}`);
    return `${body.result.serverInfo.name} ${body.result.serverInfo.version}, protocol ${body.result.protocolVersion}`;
  });
  await step("lists its tools", async () => {
    const r = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, token);
    const body = await r.json().catch(() => null);
    names = (body?.result?.tools || []).map((t) => t.name);
    must(names.length, `answered ${r.status}`);
    return names.join(", ");
  });
  if (names.includes("whoami")) await step("whoami", async () => {
    const r = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "whoami", arguments: {} } }, token);
    const body = await r.json().catch(() => null);
    const text = body?.result?.content?.[0]?.text;
    must(text && !body.result.isError, `answered ${r.status}: ${JSON.stringify(body).slice(0, 200)}`);
    return "\n" + text.split("\n").map((l) => "       " + l).join("\n");
  });
} else {
  console.log("     (set MCP_TOKEN to a personal token from /connect to call the tools too)");
}

process.exit(failed ? 1 : 0);
