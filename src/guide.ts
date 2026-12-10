/** Most tokens of the block (o200k_base as a proxy). */
export const INSTRUCTIONS_BUDGET = 620;

export const INSTRUCTIONS_HEADER = "## Code navigation: `groot` (on PATH)";

/** What groot is and when to use it: the line under the header. */
export const INSTRUCTIONS_INTRO =
  "`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.";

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

/** The block: `groot instructions` prints it (also `skills/groot/shell-instructions.md`, the README and CLAUDE.md). */
export function renderInstructions(): string {
  return `${INSTRUCTIONS_HEADER}
${INSTRUCTIONS_INTRO}
${INSTRUCTION_LINES.map((l) => `- ${l}`).join("\n")}
`;
}
