// Step 2: an agent that finds the cheapest seller for a product.
//
//   npm run agent -- "Logitech MX Master 3S" --country US
//
// It uses the Vercel AI SDK with Claude, gets its tools from the datawebot MCP
// server, and wraps them in a credit guard (see guard.ts).

import { anthropic } from "@ai-sdk/anthropic";
import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, stepCountIs } from "ai";
import { MAX_CREDITS_PER_CALL, MAX_PAID_CALLS, MCP_URL, apiKey } from "./config.js";
import { withCreditGuard } from "./guard.js";

function parseArgs(argv: string[]) {
  const countryAt = argv.indexOf("--country");
  const country = countryAt >= 0 ? (argv[countryAt + 1] ?? "US") : "US";
  const rest = countryAt >= 0 ? argv.filter((_, i) => i !== countryAt && i !== countryAt + 1) : argv;
  const product = rest.join(" ").trim();
  if (!product) {
    console.error('Usage: npm run agent -- "<product>" [--country US]');
    process.exit(1);
  }
  return { product, country: country.toUpperCase() };
}

const { product, country } = parseArgs(process.argv.slice(2));

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Missing ANTHROPIC_API_KEY (the agent's model). Add it to .env.");
  process.exit(1);
}

const SYSTEM = `You help a shopper find the cheapest place to buy one product.
Use the datawebot tools:
You may spend at most ${MAX_CREDITS_PER_CALL} credits per call and make ${MAX_PAID_CALLS} paid calls in total.
1. search_products needs a site. Searching one shop costs about 5 credits; site "any" costs 25 and is refused under a small budget, so start with the biggest marketplace in the country (check_site is free if unsure).
2. Pick the listing that is clearly the requested product (same model, not an accessory or a bundle).
3. Call get_product on it to see every seller's price, shipping and link.
4. If a result says status "working", call get_results with its request_id.
Answer in this format:
- Cheapest: <seller> — <total incl. shipping> (<price> + <shipping>)
- Link: <direct link>
- Other sellers: up to 3, cheapest first
- Data as of: <meta.as_of>
Never invent prices or links. If the data is missing or a call failed, say so.
Prices are snapshots, not live prices: say that in one short line.`;

const mcp = await createMCPClient({
  transport: { type: "http", url: MCP_URL, headers: { Authorization: `Bearer ${apiKey()}` } },
});

try {
  const tools = withCreditGuard(await mcp.tools(), {
    maxCreditsPerCall: MAX_CREDITS_PER_CALL,
    maxPaidCalls: MAX_PAID_CALLS,
    onCall: (name, input) => console.log(`→ ${name} ${JSON.stringify(input)}`),
  });

  const { text, steps } = await generateText({
    model: anthropic(process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5"),
    system: SYSTEM,
    tools,
    stopWhen: stepCountIs(8),
    prompt: `Find the cheapest seller for "${product}" in country ${country}.`,
  });

  console.log(`\n${text}\n\n(${steps.length} steps, at most ${MAX_PAID_CALLS} paid calls of ≤${MAX_CREDITS_PER_CALL} credits each)`);
} finally {
  await mcp.close();
}
