/**
 * The routing guide. One source for MCP `instructions`, the `groot_guide` prompt,
 * the `groot://guide` resource and `skills/groot/SKILL.md`.
 * Each new tool item adds its line here. Keep the total at or under GUIDE_BUDGET tokens.
 */
export const GUIDE_BUDGET = 250;

export const GUIDE_LINES: readonly string[] = [
  // When
  "Use groot tools instead of grep or Read on medium and large repos: path aliases, barrel re-exports, overloaded names, multi-file renames. On tiny repos rg and tsc are fine.",
  // Addressing
  "Address a symbol with file + line + symbol. No exact column needed.",
  // Reading
  "To see what a large file holds, call outline before Read; use depth: 1 for the top level only.",
  "To read a function or class, call lsp_definition with body: true instead of Read. It takes kind: type or implementation.",
  "To learn what a symbol is and who uses it, call symbol_brief instead of definition + hover + references; body: true adds the source.",
  "To find a symbol by name when you have no file, call lsp_workspace_symbol.",
  // References: names, paging and snippets
  "lsp_references groups refs by enclosing function and pages with limit and offset. It shows source lines for 10 refs or fewer in total; snippets: true or false forces them.",
  // Edits
  "To rename, call lsp_rename (dryRun: true to preview) instead of Read + Edit.",
  "After edits, call lsp_diagnostics with the files you changed.",
  // Troubleshooting
  "If a call is slow or fails, call groot_status.",
];

export const GUIDE = GUIDE_LINES.map((l) => `- ${l}`).join("\n");

export const PROMPT_NAME = "groot_guide";
export const RESOURCE_URI = "groot://guide";

/** Contents of `skills/groot/SKILL.md`. */
export function renderSkill(): string {
  return `---
name: groot
description: Use groot LSP tools (outline, symbol_brief, lsp_workspace_symbol, lsp_references, lsp_rename, lsp_diagnostics, lsp_definition, lsp_hover) for TypeScript, JavaScript, Python and Java navigation and renames in medium and large repos.
---

${GUIDE}
`;
}
