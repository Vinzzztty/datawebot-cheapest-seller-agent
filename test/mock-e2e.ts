// End-to-end wiring test against a LOCAL MOCK MCP server (fake data, no
// network, no credits). It checks that the AI SDK MCP client connects with a
// bearer key, loads the tools, and that the guard injects max_credits on the
// way to the server. It does not test datawebot itself.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMCPClient } from "@ai-sdk/mcp";
import { z } from "zod";
import { withCreditGuard } from "../src/guard.js";

const received: Record<string, unknown>[] = [];

function buildServer() {
  const server = new McpServer({ name: "mock-datawebot", version: "0.0.0" });
  server.registerTool(
    "search_products",
    { description: "mock", inputSchema: { query: z.string(), site: z.string(), max_credits: z.number().optional() } },
    async (args) => {
      received.push(args);
      return { content: [{ type: "text", text: JSON.stringify({ products: [{ title: "Mock mouse", product_id: "m1" }] }) }] };
    },
  );
  server.registerTool("discover", { description: "mock", inputSchema: {} }, async () => ({
    content: [{ type: "text", text: "mock catalog" }],
  }));
  return server;
}

const http = createServer(async (req, res) => {
  if (req.headers.authorization !== "Bearer test-key") {
    res.writeHead(401).end();
    return;
  }
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  const server = buildServer();
  res.on("close", () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
});
await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
const port = (http.address() as { port: number }).port;

const mcp = await createMCPClient({
  transport: { type: "http", url: `http://127.0.0.1:${port}/mcp`, headers: { Authorization: "Bearer test-key" } },
});
try {
  const tools = withCreditGuard(await mcp.tools(), { maxCreditsPerCall: 5, maxPaidCalls: 1 });
  assert.ok(tools.search_products && tools.discover, "tools loaded from the server");

  const exec = (n: string, i: unknown) => tools[n].execute!(i as never, { toolCallId: "t", messages: [] } as never);
  await exec("search_products", { query: "mouse", site: "any", max_credits: 25 });
  assert.deepEqual(received[0], { query: "mouse", site: "any", max_credits: 5 }, "server got the capped call");

  const blocked = (await exec("search_products", { query: "again", site: "any" })) as unknown as { error: string };
  assert.equal(blocked.error, "budget_reached");
  assert.equal(received.length, 1, "blocked call never reached the server");
  console.log("mock-e2e.ts: MCP wiring and credit guard work end to end");
} finally {
  await mcp.close();
  http.close();
}
