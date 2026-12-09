// No-LLM version: call the datawebot MCP tools directly, in a fixed order.
// Needs only DATAWEBOT_API_KEY. Costs about 6 credits (one search + one product read).
//
//   npm run cheapest -- "Logitech MX Master 3S" --site amazon.com --country US
//
// Raw responses are saved to ./out so you can see every field datawebot returns.

import { mkdirSync, writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP_URL, apiKey } from "./config.js";

type Json = Record<string, any>;

function parseArgs(argv: string[]) {
  const flags: Record<string, string> = {};
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) flags[argv[i].slice(2)] = argv[++i] ?? "";
    else words.push(argv[i]);
  }
  const query = words.join(" ").trim();
  if (!query) {
    console.error('Usage: npm run cheapest -- "<product>" [--site amazon.com] [--country US]');
    process.exit(1);
  }
  return { query, site: flags.site || "amazon.com", country: (flags.country || "US").toUpperCase() };
}

const { query, site, country } = parseArgs(process.argv.slice(2));
mkdirSync("out", { recursive: true });

const client = new Client({ name: "datawebot-cheapest-seller-agent", version: "0.1.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${apiKey()}` } },
  }),
);

/**
 * Calls a tool and returns its answer. datawebot wraps answers as
 * { data, summary, next, meta }; when data.status is "working" it gives a
 * request_id and check_after_seconds, and get_results (free) collects the answer.
 */
async function call(name: string, args: Json, file: string): Promise<{ data: Json; meta: Json; summary: string }> {
  let result = await client.callTool({ name, arguments: args });
  let env = parse(result);
  for (let i = 0; body(env).status === "working" && body(env).request_id && i < 12; i++) {
    const wait = Number(body(env).check_after_seconds ?? 5);
    console.log(`  ...still working, checking again in ${wait}s`);
    await new Promise((r) => setTimeout(r, Math.min(Math.max(wait, 1), 15) * 1000));
    result = await client.callTool({ name: "get_results", arguments: { request_id: body(env).request_id } });
    env = parse(result);
  }
  writeFileSync(`out/${file}.json`, JSON.stringify(env, null, 2));
  if (result.isError) throw new Error(`${name} failed: ${env.summary ?? JSON.stringify(env).slice(0, 500)}`);
  if (body(env).status === "working") throw new Error(`${name} still working after ~1 minute. Raw answer in out/${file}.json`);
  return { data: body(env), meta: env.meta ?? {}, summary: env.summary ?? "" };
}

/** The payload inside datawebot's { data, summary, next, meta } envelope. */
const body = (env: Json): Json => env?.data ?? env;

function parse(result: Awaited<ReturnType<Client["callTool"]>>): Json {
  if (result.structuredContent) return result.structuredContent as Json;
  const text = (result.content as Array<{ type: string; text?: string }>)
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("\n");
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

/** datawebot prices are objects: { amount, currency, text }. */
const money = (v: any): string => (v == null ? "?" : typeof v === "object" ? (v.text ?? `${v.amount} ${v.currency ?? ""}`) : String(v));
const amount = (v: any): number => (typeof v === "object" && v ? Number(v.amount) : Number(v));

try {
  const searchCredits = site === "any" ? 25 : 5; // a cross-shop search costs 25
  console.log(`Searching "${query}" on ${site} (${country})...`);
  const { data: search } = await call("search_products", { query, site, country, limit: 5, max_credits: searchCredits }, "1-search");
  const products: Json[] = (search.products ?? []).filter((p: Json) => !p.sponsored);
  if (!products.length) {
    console.log("No products in the answer. Raw answer saved to out/1-search.json");
    process.exit(0);
  }
  products.forEach((p, i) => console.log(`  ${i + 1}. ${money(p.price)}  ${p.title.slice(0, 90)} (${p.shop})`));

  const pick = products[0];
  console.log(`\nReading product details: ${pick.title.slice(0, 90)}`);
  const { data, meta, summary } = await call("get_product", { product_id: pick.product_id, max_credits: 1 }, "2-product");
  const product: Json = data.product ?? {};
  const d: Json = product.details ?? {};

  // Offers from other shops (filled when the product is sold by several shops).
  const others: Json[] = d.other_sellers ?? [];
  const ship = Number(d.shipping_price ?? 0);
  const rows = [
    { seller: d.seller?.name ?? product.shop, price: amount(product.price), shipping: ship, link: product.url },
    ...others.map((o) => ({
      seller: o.seller?.name ?? o.seller ?? o.shop,
      price: amount(o.price),
      shipping: amount(o.shipping_price ?? o.shipping ?? 0) || 0,
      link: o.url ?? o.link,
    })),
  ]
    .filter((r) => Number.isFinite(r.price))
    .map((r) => ({ ...r, total: r.price + r.shipping }))
    .sort((a, b) => a.total - b.total);

  const cur = product.price?.currency ?? "";
  const fmt = (n: number) => `${n.toFixed(2)} ${cur}`.trim();
  const best = rows[0];
  console.log(`\nCheapest found: ${best.seller} — ${fmt(best.total)} total (${fmt(best.price)} + ${best.shipping ? fmt(best.shipping) : "free"} shipping)`);
  console.log(`Link: ${best.link}`);
  if (d.delivery?.[0]?.text) console.log(`Delivery: ${d.delivery[0].text.replace(/\s*\.?\s*Details$/, "")}`);
  rows.slice(1, 4).forEach((r) => console.log(`  also: ${r.seller} — ${fmt(r.total)}`));
  if (!others.length && d.offers_count > 1) {
    console.log(
      `\nNote: ${product.shop} lists ${d.offers_count} offers from ${fmt(Number(d.offers_min_price))}, ` +
        `but this answer only includes the main seller. Use --site any to compare sellers across shops (25 credits).`,
    );
  }
  if (d.warnings?.length) console.log(`Warnings from datawebot: ${d.warnings.join(", ")}`);
  console.log(`\nData as of: ${meta.as_of ?? "unknown"} (a snapshot, not a live price).`);
  const credits = summary.match(/\d+ credits? used, \d+ left/);
  if (credits) console.log(`Credits: ${credits[0]}. Raw JSON in ./out`);
} finally {
  await client.close();
}
