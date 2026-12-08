// The same, at the address made from the MCP endpoint's own path (RFC 9728
// §3.1), which the 401 from /api/mcp points to.
export { GET, OPTIONS, dynamic } from "@/app/.well-known/oauth-protected-resource/route";
