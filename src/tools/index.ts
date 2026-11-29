import type { ToolSpec } from "../core/tool-core";
import { definitionTool } from "./definition";
import { hoverTool } from "./hover";
import { referencesTool } from "./references";

export const readTools: readonly ToolSpec[] = [definitionTool, hoverTool, referencesTool];
