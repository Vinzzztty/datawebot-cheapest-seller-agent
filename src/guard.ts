// A credit guard for MCP tools.
//
// datawebot charges credits for searches, product reads and Jobs. Every paid
// tool accepts `max_credits`: if a call would cost more, the server refuses it
// before charging anything. This wrapper makes sure the agent always sends a
// cap, and stops the run after a set number of paid calls, so a looping model
// cannot drain your balance.

import type { ToolSet } from "ai";

/** Tools that can spend credits. Everything else (discover, check_site, get_results, ...) is free. */
export const PAID_TOOLS = new Set(["search_products", "get_product", "submit_job"]);

export interface GuardOptions {
  maxCreditsPerCall: number;
  maxPaidCalls: number;
  onCall?: (name: string, input: unknown) => void;
}

type Args = Record<string, unknown>;

function capCredits(args: Args, cap: number): Args {
  const asked = typeof args.max_credits === "number" ? args.max_credits : cap;
  return { ...args, max_credits: Math.min(asked, cap) };
}

/** Returns the tool's arguments with a credit cap applied, or null when the tool is free. */
export function applyCap(name: string, input: unknown, cap: number): Args | null {
  const args = (input ?? {}) as Args;
  if (PAID_TOOLS.has(name)) return capCredits(args, cap);
  // run_tool runs another tool by name: cap it when that tool is a paid one.
  if (name === "run_tool" && typeof args.tool === "string" && PAID_TOOLS.has(args.tool)) {
    return { ...args, arguments: capCredits((args.arguments ?? {}) as Args, cap) };
  }
  return null;
}

export function withCreditGuard<T extends ToolSet>(tools: T, opts: GuardOptions): T {
  let paidCalls = 0;
  const guarded: Record<string, unknown> = {};

  for (const [name, original] of Object.entries(tools)) {
    const execute = original.execute;
    if (!execute) {
      guarded[name] = original;
      continue;
    }
    guarded[name] = {
      ...original,
      execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
        const capped = applyCap(name, input, opts.maxCreditsPerCall);
        if (capped) {
          if (paidCalls >= opts.maxPaidCalls) {
            return {
              error: "budget_reached",
              message: `This run already made ${opts.maxPaidCalls} paid calls. Answer with what you have.`,
            };
          }
          paidCalls++;
        }
        const finalInput = capped ?? input;
        opts.onCall?.(name, finalInput);
        return execute(finalInput as never, options);
      },
    };
  }
  return guarded as T;
}
