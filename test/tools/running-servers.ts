import type { ToolSpec } from "../../src/core/tool-core";
import { formatStatus } from "../../src/tools/format/status";

/**
 * Lists the servers that run in the core, to prove which engine answered. `groot status` does
 * not show them: a shell process starts none for it.
 */
export const runningServersTool: ToolSpec = {
  name: "running_servers",
  args: [],
  run: async (ctx) => ({ text: formatStatus({ ...(await ctx.status()), oneShot: false }) }),
};
