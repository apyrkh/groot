import type { ToolSpec } from "../core/tool-core";
import { formatStatus } from "./format/status";

export const statusTool: ToolSpec = {
  name: "status",
  args: [],
  run: async (ctx) => ({ text: formatStatus(await ctx.status()) }),
};
