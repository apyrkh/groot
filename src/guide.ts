import type { LanguageProvider } from "./providers/types";

/**
 * The instructions block: one list of lines, two forms. The shell form is for an agent that
 * has `groot` on PATH; the MCP form is for an agent that has the groot MCP server, and is also
 * the server's `instructions`. The forms differ only in the header and the intro line.
 */
export type InstructionsForm = "shell" | "mcp";

/** Most tokens of one form (o200k_base as a proxy). */
export const INSTRUCTIONS_BUDGET = 620;
/** Most characters of the server's `instructions`: some clients cut longer ones. */
export const SERVER_INSTRUCTIONS_MAX_CHARS = 3500;

export const INSTRUCTIONS_HEADER: Record<InstructionsForm, string> = {
  shell: "## Code navigation: `groot` (on PATH)",
  mcp: "## Code navigation: the `groot` MCP tool",
};

/** What groot is and when to use it: the line under the header. */
export const INSTRUCTIONS_INTRO: Record<InstructionsForm, string> = {
  shell:
    "`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.",
  mcp: "The `groot` tool: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). Use it when you know a symbol name, in subagents too. Put one of these command lines into `command`. It is not a shell: no pipes. `rename` and `mv` write files unless `--dry-run` is given.",
};

/** One line per usage form, `` `groot <form>` - what it does ``; then several matches; `--help` last. */
export const INSTRUCTION_LINES: readonly string[] = [
  "`groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)",
  "`groot def <name> --no-body` - only where it is defined",
  "`groot def <name> <name> …` - several definitions in one call",
  "`groot def <name> --type` - the definition of the type of a value",
  "`groot impl <name>` - the implementations of an interface or a method",
  "`groot at <file>:<line>` - the function or class member around a line, after an `rg` hit or a stack trace (instead of `sed -n`)",
  "`groot grep <pattern> [path]` - text search; every hit shown under its enclosing function with the line range (instead of `rg -n` + `sed -n`)",
  "`groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)",
  "`groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places",
  "`groot brief <name>` - signature, doc line, ref count and callers in one call; `--body` adds the source",
  "`groot hover <name> <file>:<line>` - the type and the docs of a name, also a local or a parameter",
  "`groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only",
  "`groot symbols <query>` - find symbols by a part of the name",
  "`groot check <file> …` - the errors and warnings of files, after an edit (instead of `tsc`)",
  "`groot rename <old> <new> --dry-run` - preview a rename in every file",
  "`groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)",
  "`groot mv <from> <to> --dry-run` - preview a file move",
  "`groot mv <from> <to>` - move a file and update every import (instead of `git mv`)",
  "Several matches: groot prints one ready command per match (exit code 2 in a shell); run the right one.",
  "`groot --help` - all options",
];

/**
 * One form of the block: `groot instructions` prints the shell form (also
 * `skills/groot/shell-instructions.md` and the README), `groot instructions --mcp` the MCP form
 * (also `skills/groot/mcp-instructions.md`).
 */
export function renderInstructions(form: InstructionsForm): string {
  return `${INSTRUCTIONS_HEADER[form]}
${INSTRUCTIONS_INTRO[form]}
${INSTRUCTION_LINES.map((l) => `- ${l}`).join("\n")}
`;
}

/** One line per language: its server and the official link, so an agent can look up docs and issues. */
export function renderEngines(
  providers: readonly Pick<LanguageProvider, "label" | "engineLinks">[],
): string {
  return providers
    .map((p) => `- ${p.label}: ${p.engineLinks.map((e) => `${e.name} (${e.url})`).join(", ")}`)
    .join("\n");
}

/** The MCP `instructions`: the MCP form, plus the servers of the languages present in the workspace. */
export function renderServerInstructions(
  active: readonly Pick<LanguageProvider, "label" | "engineLinks">[],
): string {
  const block = renderInstructions("mcp");
  return active.length === 0 ? block : `${block}Language servers:\n${renderEngines(active)}`;
}
