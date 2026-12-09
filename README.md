# Cheapest-seller agent with datawebot MCP (TypeScript)

A small, runnable example of an AI agent that answers one shopping question:

> "Where is the cheapest place to buy this product right now, including shipping?"

It connects to the [datawebot](https://www.datawebot.com) MCP server, gives its tools to Claude through the [Vercel AI SDK](https://ai-sdk.dev), and keeps spending safe with a small **credit guard**.

datawebot's docs show Python and curl, and say the Vercel AI SDK works the same way. This repo is that TypeScript path, end to end.

## What it does

```
you ──"Logitech MX Master 3S, US"──▶ agent (Claude + AI SDK)
                                       │
                                       ├─ search_products  (one shop, ≤5 credits)
                                       ├─ get_product      (every seller: price, shipping, link)
                                       └─ get_results      (only if a request says "working")
                                       ▼
                         cheapest seller, total with shipping, link, data timestamp
```

## Quickstart

Needs Node 20+ and a datawebot key. The Anthropic key is only for the LLM agent.

```bash
git clone <this repo> && cd datawebot-cheapest-seller-agent
npm install
cp .env.example .env        # then paste your keys into .env
```

1. **datawebot key:** sign in by email at <https://www.datawebot.com/dashboard> and create an API key. New accounts get 200 free credits, no card.
2. **Anthropic key (optional):** from <https://console.anthropic.com>, only for `npm run agent`.

```bash
npm run discover                                   # free: lists the live tools
npm run cheapest -- "Logitech MX Master 3S" --site amazon.com --country US   # no LLM, ~6 credits
npm run agent -- "Logitech MX Master 3S" --country US                       # Claude decides, ~6 credits
```

**One shop vs. many shops.** On a single shop such as amazon.com, `get_product` returns the main (buy-box) seller with shipping and delivery, plus `offers_count` and `offers_min_price` for the other offers on that shop, but not the list of those offers. To compare sellers across shops, search with `--site any` (25 credits).

`cheapest` calls the tools in a fixed order (search → product → rank sellers) and saves the raw answers to `./out`, so you can see every field. `agent` lets Claude choose the shop, the listing and the calls.

## The credit guard

Agents loop. When every tool call costs money, a loop costs real money, so `src/guard.ts` wraps the MCP tools before the model sees them:

- **Every paid call gets a cap.** `search_products`, `get_product` and `submit_job` (directly or through `run_tool`) always carry `max_credits` (default 5). datawebot refuses a call that would cost more *before* charging, so a cross-shop search (25 credits) is blocked for free.
- **Paid calls per run are capped** (default 4). After that the tool returns `budget_reached` and the model answers with what it has.

Change the limits in `.env` with `MAX_CREDITS_PER_CALL` and `MAX_PAID_CALLS`.

## Use it from Claude Code instead

No code needed. datawebot's docs give:

```bash
claude mcp add --transport http --scope user datawebot https://mcp.datawebot.com/mcp
claude mcp login datawebot
```

Then ask Claude Code: *"Find the cheapest seller for a Logitech MX Master 3S in the US. Use at most 6 credits."*

## Tests

```bash
npm run typecheck
npm test
```

`npm test` runs without keys or network: a unit test of the guard, and an end-to-end test against a **local mock MCP server with fake data** that checks the bearer auth, tool loading and credit caps. It does not call datawebot.

## Files

| File | What it is |
| --- | --- |
| `src/discover.ts` | Connects with the official MCP SDK and calls `discover` (free) |
| `src/cheapest.ts` | The same task with no LLM: fixed calls, raw JSON saved to `./out` |
| `src/agent.ts` | The agent: AI SDK + Claude + datawebot tools |
| `src/guard.ts` | The credit guard |
| `test/` | Guard unit test and mock end-to-end test |

## Notes

- Answers come wrapped as `{ data, summary, next, meta }`. When `data.status` is `"working"`, call `get_results` with `data.request_id` after `data.check_after_seconds`; `next` names that call for you.

- Prices are best-effort snapshots with a timestamp (`meta.as_of`), not live prices. The agent says so.
- Never put your key in a URL or commit `.env`.

MIT License.
