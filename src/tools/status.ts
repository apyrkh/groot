import type { ToolSpec } from "../core/tool-core";
import { formatStatus } from "./format/status";

export const statusTool: ToolSpec = {
  name: "groot_status",
  args: [],
  async run(ctx) {
    const snap = await ctx.status();
    const found = await ctx.found();
    return {
      text: formatStatus({
        ...snap,
        root: ctx.root,
        found,
        // A one-shot process has no session: its running-server part is empty by design.
        ...(ctx.oneShot ? { oneShot: true } : {}),
      }),
    };
  },
};
