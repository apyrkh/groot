import type { ToolSpec } from "../core/tool-core";
import { formatStatus } from "./format/status";

export const statusTool: ToolSpec = {
  name: "groot_status",
  description: "Language servers: root, state, memory, open files.",
  args: [],
  async run(ctx) {
    return { text: formatStatus(await ctx.status()) };
  },
};
