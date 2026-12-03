import type { ToolSpec } from "../core/tool-core";
import { definitionTool } from "./definition";
import { diagnosticsTool } from "./diagnostics";
import { fixImportsTool } from "./fix-imports";
import { hoverTool } from "./hover";
import { moveFileTool } from "./move-file";
import { outlineTool } from "./outline";
import { referencesTool } from "./references";
import { renameTool } from "./rename";
import { statusTool } from "./status";
import { symbolBriefTool } from "./symbol-brief";
import { workspaceSymbolTool } from "./workspace-symbol";

export const readTools: readonly ToolSpec[] = [definitionTool, hoverTool, referencesTool];

export const allTools: readonly ToolSpec[] = [
  ...readTools,
  diagnosticsTool,
  renameTool,
  moveFileTool,
  fixImportsTool,
  outlineTool,
  symbolBriefTool,
  workspaceSymbolTool,
  statusTool,
];
