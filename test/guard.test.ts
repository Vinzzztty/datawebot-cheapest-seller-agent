// Unit tests for the credit guard. No network, no credits.
import assert from "node:assert/strict";
import type { ToolSet } from "ai";
import { applyCap, withCreditGuard } from "../src/guard.js";

// Free tools are left alone.
assert.equal(applyCap("discover", {}, 5), null);
assert.equal(applyCap("check_site", { site: "amazon.com" }, 5), null);

// Paid tools always get a cap, and a higher cap from the model is lowered.
assert.deepEqual(applyCap("search_products", { query: "x", site: "any" }, 5), { query: "x", site: "any", max_credits: 5 });
assert.deepEqual(applyCap("get_product", { product_id: "p1", max_credits: 50 }, 5), { product_id: "p1", max_credits: 5 });
assert.deepEqual(applyCap("get_product", { product_id: "p1", max_credits: 1 }, 5), { product_id: "p1", max_credits: 1 });

// run_tool is capped when it runs a paid tool.
assert.deepEqual(
  applyCap("run_tool", { tool: "search_products", arguments: { query: "x" } }, 5),
  { tool: "search_products", arguments: { query: "x", max_credits: 5 } },
);
assert.equal(applyCap("run_tool", { tool: "get_account", arguments: {} }, 5), null);

// The guard stops after the paid-call budget and never calls the server again.
const seen: unknown[] = [];
const fake = {
  search_products: { inputSchema: {}, execute: async (input: unknown) => (seen.push(input), "ok") },
  discover: { inputSchema: {}, execute: async () => "free" },
} as unknown as ToolSet;
const tools = withCreditGuard(fake, { maxCreditsPerCall: 5, maxPaidCalls: 2 });
const run = (name: string, input: unknown) => tools[name].execute!(input as never, {} as never);

assert.equal(await run("search_products", { query: "a" }), "ok");
assert.equal(await run("discover", {}), "free");
assert.equal(await run("search_products", { query: "b" }), "ok");
const third = (await run("search_products", { query: "c" })) as { error: string };
assert.equal(third.error, "budget_reached");
assert.equal(seen.length, 2);
assert.deepEqual(seen[0], { query: "a", max_credits: 5 });

console.log("guard.test.ts: all checks passed");
