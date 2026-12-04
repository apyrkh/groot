import type { LanguageProvider } from "./providers/types";

/**
 * The routing guide. One source for MCP `instructions`, the `groot_guide` prompt,
 * the `groot://guide` resource and `skills/groot/SKILL.md`.
 * Each new tool item adds its line here. Keep the total at or under GUIDE_BUDGET tokens.
 */
export const GUIDE_BUDGET = 270;

export const GUIDE_LINES: readonly string[] = [
  // When
  "Use groot tools instead of grep or Read on medium and large repos: path aliases, barrel re-exports, overloaded names, multi-file renames.",
  // Addressing
  "Address a symbol with file + line + symbol; no exact column needed.",
  // Reading
  "To see what a large file holds, call outline before Read; depth: 1 gives the top level only.",
  "To read a function or class, call lsp_definition with body: true instead of Read (kind: type or implementation).",
  "To learn what a symbol is and who uses it, call symbol_brief instead of definition + hover + references; body: true adds the source.",
  "To find a symbol by name without a file, call lsp_workspace_symbol.",
  // References: the callers trigger
  "To find who calls X or where X is used, call lsp_references: every use with its enclosing function in one call. grep needs extra reads and can drop lines.",
  // Edits
  "To rename, call lsp_rename (dryRun: true previews) instead of Read + Edit.",
  "To move or rename a file, call lsp_move_file instead of mv: it updates the imports.",
  "After edits, call lsp_diagnostics with the changed files.",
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
description: Use groot LSP tools (outline, symbol_brief, lsp_workspace_symbol, lsp_references, lsp_rename, lsp_move_file, lsp_diagnostics, lsp_definition, lsp_hover) for TypeScript, JavaScript, Python and Java navigation and renames in medium and large repos.
---

${GUIDE}
`;
}

export const INSTRUCTIONS_BUDGET = 150;
export const INSTRUCTIONS_HEADER = "## Code navigation (groot MCP)";

/** Rules for a user's own `CLAUDE.md` or `AGENTS.md`: tool name first, then the case. */
export const INSTRUCTION_LINES: readonly string[] = [
  "`lsp_references`: who calls X, where X is used. Every use and its enclosing function in one call.",
  "`lsp_rename`: rename a symbol. Edits only the real symbol, lists text mentions left.",
  "`lsp_move_file`: move or rename a file. Updates every import, lists text mentions left.",
  "`lsp_definition` with `body: true`: read one function or class.",
  "`outline`: what a large file holds.",
  "`lsp_diagnostics`: after edits, on changed files.",
];

/** Contents of `skills/groot/agent-instructions.md`, also pasted into the README. */
export function renderInstructions(): string {
  return `${INSTRUCTIONS_HEADER}

When groot tools are present, use them on code instead of text search:
${INSTRUCTION_LINES.map((l) => `- ${l}`).join("\n")}
`;
}

export const SHELL_INSTRUCTIONS_BUDGET = 450;
export const SHELL_INSTRUCTIONS_HEADER = "## Code navigation: `groot` (on PATH)";

/** What `groot` is and when to use it: the line under the header. */
export const SHELL_INSTRUCTIONS_INTRO =
  "`groot`: TypeScript and JavaScript code navigation by a real language server. Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.";

/**
 * One line per usage form, `` `example` - what it does ``; then several matches; `--help` last.
 * Rules for the `groot` shell command, for a user's own `CLAUDE.md` or `AGENTS.md`.
 */
export const SHELL_INSTRUCTION_LINES: readonly string[] = [
  "`groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)",
  "`groot def <name> --no-body` - only where it is defined",
  "`groot def <name> <name> …` - several definitions in one call",
  "`groot at <file>:<line>` - the function or class member around a line, after an `rg` hit or a stack trace (instead of `sed -n`)",
  "`groot grep <pattern> [path]` - text search; every hit shown under its enclosing function with the line range (instead of `rg -n` + `sed -n`)",
  "`groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)",
  "`groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places",
  "`groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only",
  "`groot symbols <query>` - find symbols by a part of the name",
  "`groot rename <old> <new> --dry-run` - preview a rename in every file",
  "`groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)",
  "`groot mv <from> <to> --dry-run` - preview a file move",
  "`groot mv <from> <to>` - move a file and update every import (instead of `git mv`)",
  "Several matches: groot prints one ready command per match and exits with code 2; run the right one.",
  "`groot --help` - all options",
];

/**
 * Contents of `skills/groot/shell-instructions.md`, printed by `groot instructions` and pasted
 * into the README.
 */
export function renderShellInstructions(): string {
  return `${SHELL_INSTRUCTIONS_HEADER}
${SHELL_INSTRUCTIONS_INTRO}
${SHELL_INSTRUCTION_LINES.map((l) => `- ${l}`).join("\n")}
`;
}
