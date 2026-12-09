import { describe, it, expect, vi } from "vitest";
import * as z from "zod";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";

// Every tool as an assistant first sees it (tools/list), checked against what
// Microsoft's agents can take (README, "Microsoft Copilot and Copilot
// Studio"). Copilot Studio throws on a numeric exclusiveMinimum, keeps only
// the first of several types, drops a tool whose input uses $ref, and reads
// enums as plain strings; Microsoft Copilot ignores a description past 1,024
// characters. So: one plain type per property, string enums only, no
// $ref/anyOf/oneOf/allOf, no exclusive bounds, and short descriptions.
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock("next-auth/providers/resend", () => ({ default: vi.fn() }));
vi.mock("@auth/upstash-redis-adapter", () => ({ UpstashRedisAdapter: vi.fn() }));

const { ALL_TOOLS } = await import("@/lib/mcp/server");

// tools/list from a server with every tool registered as buildServer does.
async function listed() {
  const server = new McpServer({ name: "test", version: "1" }, { capabilities: { tools: {} } });
  for (const tool of ALL_TOOLS) {
    server.registerTool(tool.name, { title: tool.title, description: tool.description, inputSchema: z.object(tool.input || {}), annotations: { title: tool.title, ...tool.annotations } }, async () => ({ content: [] }));
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  }));
  return (await res.json()).result.tools;
}

const BANNED = ["$ref", "$defs", "definitions", "anyOf", "oneOf", "allOf", "not", "exclusiveMinimum", "exclusiveMaximum", "patternProperties"];

// Every problem in one schema, with where it is.
function problems(schema, at, out = []) {
  if (!schema || typeof schema !== "object") return out;
  for (const k of BANNED) if (k in schema) out.push(`${at}: ${k}`);
  if (Array.isArray(schema.type)) out.push(`${at}: type is a list (${schema.type.join(", ")})`);
  if (schema.enum && schema.type !== "string") out.push(`${at}: enum on ${schema.type}`);
  if (typeof schema.description === "string" && schema.description.length > 1024) out.push(`${at}: description is ${schema.description.length} characters`);
  for (const [k, v] of Object.entries(schema.properties || {})) problems(v, `${at}.${k}`, out);
  if (schema.items) problems(schema.items, `${at}[]`, out);
  return out;
}

describe("tool schemas Microsoft's agents can take", () => {
  it("lists every tool, each with a short description and a flat, single-typed input", async () => {
    const tools = await listed();
    expect(tools.map((t) => t.name).sort()).toEqual(ALL_TOOLS.map((t) => t.name).sort());
    const found = [];
    for (const t of tools) {
      if (!t.description || t.description.length > 1024) found.push(`${t.name}: description is ${t.description?.length ?? 0} characters`);
      expect(t.inputSchema.type).toBe("object");
      problems(t.inputSchema, t.name, found);
      if (t.outputSchema) problems(t.outputSchema, `${t.name} output`, found);
    }
    expect(found).toEqual([]);
  });

  it("marks reads as read-only and the changes as not, which is all Copilot looks at", async () => {
    const tools = await listed();
    for (const t of tools) {
      const writes = ALL_TOOLS.find((x) => x.name === t.name).scope !== "read";
      expect([t.name, t.annotations?.readOnlyHint]).toEqual([t.name, !writes]);
    }
  });

  // A family sees the reads and their two changes; a coach sees more (the
  // coach tools, lib/mcp/tools/coach.js), past the guidance, as a coach's
  // assistant has more to do.
  it("fits near Microsoft Copilot's 10-tool guidance for a family, and has stable names", async () => {
    const names = (await listed()).map((t) => t.name);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z_]{2,63}$/);
    const family = ALL_TOOLS.filter((t) => t.roles.some((r) => r !== "coach"));
    expect(family.length).toBeLessThanOrEqual(12);
    expect(names.length).toBeLessThanOrEqual(24);
  });
});
