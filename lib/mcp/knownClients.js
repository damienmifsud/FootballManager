// The client metadata documents of the assistants people here are most
// likely to connect, as each published them (ChatGPT, Grok and Claude Code
// fetched 6 December 2026; Cursor 7 December 2026). The consent page reads
// an app's document live; these are used only when that read fails (a
// datacentre address being sent a "check you're human" page instead of the
// JSON, say), so connecting ChatGPT, Grok, Grok Bot or Claude Code doesn't
// break for that. A changed live document always wins.
export const KNOWN_CLIENT_DOCUMENTS = {
  "https://chatgpt.com/oauth/client.json": {
    client_id: "https://chatgpt.com/oauth/client.json",
    client_name: "ChatGPT",
    redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
    token_endpoint_auth_method: "private_key_jwt",
    token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
    grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
    response_types: ["code"]
  },
  "https://grok.com/oauth/mcp-client.json": {
    client_id: "https://grok.com/oauth/mcp-client.json",
    client_name: "Grok",
    redirect_uris: ["https://grok.com/connectors-oauth-exchange-code/", "https://console.x.ai/connectors-oauth-exchange-code/", "http://localhost:8787/callback", "http://127.0.0.1:8787/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  },
  // Grok Bot and Grok Build (formerly Cursor) sign in through Cursor, so
  // connecting either shows this app.
  "https://cursor.com/oauth/mcp-client.json": {
    client_id: "https://cursor.com/oauth/mcp-client.json",
    client_name: "Cursor",
    redirect_uris: ["https://www.cursor.com/agents/mcp/oauth/callback", "https://www.cursor.com/bot/mcp/oauth/callback", "https://grok.com/connectors-oauth-exchange-code/", "http://localhost:8787/callback", "http://127.0.0.1:8787/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  },
  "https://claude.ai/oauth/claude-code-client-metadata": {
    client_id: "https://claude.ai/oauth/claude-code-client-metadata",
    client_name: "Claude Code",
    redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  }
};

// What the consent page adds under an app's name when the name alone would
// puzzle the person: someone who has just added Grok Bot is asked to allow
// "Cursor".
export const KNOWN_CLIENT_NOTES = {
  "https://cursor.com/oauth/mcp-client.json": "Cursor runs the sign-in for Grok Bot and Grok Build, so connecting either of them shows Cursor here."
};
