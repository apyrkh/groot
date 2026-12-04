import type { LanguageProvider } from "./providers/types";

/**
 * The routing guide. One source for MCP `instructions`, the `groot_guide` prompt,
 * the `groot://guide` resource and `skills/groot/SKILL.md`.
 * Each new tool item adds its line here. Keep the total at or under GUIDE_BUDGET tokens.
 */
export const GUIDE_BUDGET = 270;

export const GUIDE_LINES: readonly string[] = [
  // When
  "Use groot tools instead of grep or Read on medium and large repos: path aliases, barrel re-exports, overloaded names, renames.",
  // Addressing
  "Address a symbol by file + line + symbol (no exact column).",
  // Reading
  "For a large file, call outline before Read (depth: 1 for the top level only).",
  "To read a function or class, call lsp_definition with body: true instead of Read (kind: type or implementation).",
  "To learn what a symbol is and who uses it, call symbol_brief instead of definition + hover + references; body: true adds the source.",
  "No file? Find a symbol by name with lsp_workspace_symbol.",
  // References: the callers trigger
  "To find who calls X or where X is used, call lsp_references: every use with its enclosing function in one call (grep drops lines).",
  // Edits
  "To rename, call lsp_rename (dryRun: true previews), not Read + Edit.",
  "To move or rename a file, call lsp_move_file instead of mv: it updates the imports.",
  "After moving or deleting code, call lsp_fix_imports.",
  "The answers of these 3 tools list new errors in the changed files: no type check needed. After other edits, call lsp_diagnostics.",
  // Troubleshooting
  "If a call is slow or fails, call groot_status.",
];

export const GUIDE = GUIDE_LINES.map((l) => `- ${l}`).join("\n");

/** One line per language: its server and the official link, so an agent can look up docs and issues. */
export function renderEngines(
  providers: readonly Pick<LanguageProvider, "label" | "engineLinks">[],
): string {
  return providers
    .map((p) => `- ${p.label}: ${p.engineLinks.map((e) => `${e.name} (${e.url})`).join(", ")}`)
    .join("\n");
}

/** The MCP `instructions`: the guide, plus the servers of the languages present in the workspace. */
export function renderServerInstructions(
  active: readonly Pick<LanguageProvider, "label" | "engineLinks">[],
): string {
  return active.length === 0 ? GUIDE : `${GUIDE}\nLanguage servers:\n${renderEngines(active)}`;
}

export const PROMPT_NAME = "groot_guide";
export const RESOURCE_URI = "groot://guide";

/** Contents of `skills/groot/SKILL.md`. */
export function renderSkill(): string {
  return `---
name: groot
description: Use groot LSP tools (outline, symbol_brief, lsp_workspace_symbol, lsp_references, lsp_rename, lsp_move_file, lsp_fix_imports, lsp_diagnostics, lsp_definition, lsp_hover) for TypeScript, JavaScript, Python and Java navigation and renames in medium and large repos.
---

${GUIDE}
`;
}

export const INSTRUCTIONS_BUDGET = 150;
export const INSTRUCTIONS_HEADER = "## Code navigation (groot MCP)";

/** Rules for a user's own `CLAUDE.md` or `AGENTS.md`: tool name first, then the case. */
export const INSTRUCTION_LINES: readonly string[] = [
  "`lsp_references`: who calls X, where X is used; every use with its enclosing function.",
  "`lsp_rename`: rename only the real symbol; lists text mentions left.",
  "`lsp_move_file`: move or rename a file; updates imports, lists text mentions left.",
  "`lsp_fix_imports`: fix imports after moving code.",
  "`lsp_definition` with `body: true`: read a function or class.",
  "`outline`: what a large file holds.",
  "`lsp_diagnostics`: after other edits (the edit tools above list new errors: no type check).",
];

/** Contents of `skills/groot/agent-instructions.md`, also pasted into the README. */
export function renderInstructions(): string {
  return `${INSTRUCTIONS_HEADER}

When groot tools are present, use them on code instead of text search:
${INSTRUCTION_LINES.map((l) => `- ${l}`).join("\n")}
`;
}
