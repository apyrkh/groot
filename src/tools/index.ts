import type { ToolSpec } from "../core/tool-core";
import { definitionTool } from "./definition";
import { diagnosticsTool } from "./diagnostics";
import { hoverTool } from "./hover";
import { outlineTool } from "./outline";
import { referencesTool } from "./references";
import { renameTool } from "./rename";
import { statusTool } from "./status";

export const readTools: readonly ToolSpec[] = [definitionTool, hoverTool, referencesTool];

export const allTools: readonly ToolSpec[] = [
  ...readTools,
  diagnosticsTool,
  renameTool,
  outlineTool,
  statusTool,
];
