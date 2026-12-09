// Step 1: connect to datawebot over MCP and list what the server offers.
// Free: `discover` costs no credits.
//
//   npm run discover

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP_URL, apiKey } from "./config.js";

const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
  requestInit: { headers: { Authorization: `Bearer ${apiKey()}` } },
});
const client = new Client({ name: "datawebot-cheapest-seller-agent", version: "0.1.0" });

try {
  await client.connect(transport);

  const { tools } = await client.listTools();
  console.log(`Connected to ${MCP_URL}. ${tools.length} tools:\n`);
  for (const t of tools) {
    const params = Object.keys((t.inputSchema?.properties ?? {}) as object);
    console.log(`- ${t.name}(${params.join(", ")})`);
  }

  // datawebot asks agents to call `discover` first: it confirms sign-in and
  // returns the live catalogue, which can grow after a session starts.
  const result = await client.callTool({ name: "discover", arguments: {} });
  console.log("\ndiscover ->");
  for (const part of result.content as Array<{ type: string; text?: string }>) {
    if (part.type === "text") console.log(part.text?.slice(0, 1500));
  }
} finally {
  await client.close();
}
