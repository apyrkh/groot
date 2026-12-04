import type { ToolSpec } from "../core/tool-core";
import { formatStatus } from "./format/status";

export const statusTool: ToolSpec = {
  name: "groot_status",
  args: [],
  async run(ctx) {
    return { text: formatStatus(await ctx.status()) };
  },
};
