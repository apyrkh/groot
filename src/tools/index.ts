import type { ToolSpec } from "../core/tool-core";
import { definitionTool } from "./definition";
import { diagnosticsTool } from "./diagnostics";
import { hoverTool } from "./hover";
import { referencesTool } from "./references";

export const readTools: readonly ToolSpec[] = [definitionTool, hoverTool, referencesTool];

export const allTools: readonly ToolSpec[] = [...readTools, diagnosticsTool];
