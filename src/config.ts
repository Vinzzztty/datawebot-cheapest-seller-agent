// Shared settings, read from environment variables (see .env.example).

export const MCP_URL = process.env.DATAWEBOT_MCP_URL ?? "https://mcp.datawebot.com/mcp";

export function apiKey(): string {
  const key = process.env.DATAWEBOT_API_KEY;
  if (!key) {
    console.error(
      "Missing DATAWEBOT_API_KEY.\n" +
        "Create a key at https://www.datawebot.com/dashboard (200 free credits, no card),\n" +
        "then copy .env.example to .env and paste it there.",
    );
    process.exit(1);
  }
  return key;
}

/** Most credits any single paid tool call may spend. 5 = one single-shop search. */
export const MAX_CREDITS_PER_CALL = Number(process.env.MAX_CREDITS_PER_CALL ?? 5);

/** Most paid tool calls one agent run may make. */
export const MAX_PAID_CALLS = Number(process.env.MAX_PAID_CALLS ?? 4);
