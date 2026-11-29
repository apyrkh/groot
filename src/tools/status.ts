import type { ToolSpec } from "../core/tool-core";
import { formatStatus } from "./format/status";

export const statusTool: ToolSpec = {
  name: "groot_status",
  description: "Running language servers: root, readiness, memory, open files.",
  args: [],
  async run(ctx) {
    return { text: formatStatus(await ctx.status()) };
  },
};
