/** Most tokens of the block (o200k_base as a proxy). */
export const INSTRUCTIONS_BUDGET = 620;

export const INSTRUCTIONS_HEADER = "## Code navigation: `groot` (on PATH)";

/** What groot is and what it is for: the line under the header. */
export const INSTRUCTIONS_INTRO =
  "`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). It finds the place in code and gives exact line ranges, in subagents too. It replaces these guesses:";

/** Shell habits that guess, each `` `<habit>` → `<groot command>` ``. */
export const INSTRUCTION_SWAPS: readonly string[] = [
  "`cat a.ts` to find one function → `groot outline a.ts`, then read the lines it names",
  "`rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) → `groot def X`",
  '`rg "^export" a.ts` → `groot outline a.ts --exports` (several files: `src/*.ts`)',
  '`rg "it\\(|test\\(" a.test.ts` → `groot outline a.test.ts`',
  "`rg X src` for the uses of a symbol → `groot refs X`",
];

/** The idea in one line: groot finds the place, the agent reads exactly those lines. */
export const INSTRUCTION_IDEA =
  "Every answer has line ranges: read exactly those lines (`sed -n 40,80p a.ts`), not the whole file.";

/** One line per command, `` `groot <form>` - what it does ``. */
export const INSTRUCTION_LINES: readonly string[] = [
  "`groot def <name> [<name> …]` - the source of a function, class or type; `--no-body`: only where; `--type`: the type of a value",
  "`groot impl <name>` - the implementations of an interface or a method",
  "`groot at <file>:<line>` - the function, member or test around a line (a window in a long one)",
  "`groot grep <pattern> [<path> …]` - text search; hits under their function, with ranges",
  "`groot refs <name>` - every use, with its function",
  "`groot brief <name>` - signature, doc line, ref count and callers; `--body` adds the source",
  "`groot hover <name> <file>:<line>` - type and docs of a name, also a local",
  "`groot outline <file> …` - symbols with line ranges, export marks, test titles; `--exports`: exports only",
  "`groot symbols <query>` - symbols by a part of the name",
  "`groot check <file> …` - errors and warnings, after an edit (instead of `tsc`)",
  "`groot rename <old> <new> [--dry-run]` - rename the real symbol in every file",
  "`groot mv <from> <to> [--dry-run]` - move a file and update every import",
];

/** Facts that save a call; then `--help` last. */
export const INSTRUCTION_FACTS: readonly string[] = [
  "Output is capped; a cut says how to read the rest: no `| head`.",
  "Tests are left out of `grep` unless `--tests`.",
  "Several matches: one ready command per match (exit code 2); run the right one.",
  "Several commands fit in one shell line: `groot def A; groot refs B`.",
  "`groot --help` - all options",
];

const items = (xs: readonly string[]) => xs.map((l) => `- ${l}`).join("\n");

/** The block: `groot instructions` prints it (also `skills/groot/shell-instructions.md`, the README and CLAUDE.md). */
export function renderInstructions(): string {
  return `${INSTRUCTIONS_HEADER}
${INSTRUCTIONS_INTRO}
${items(INSTRUCTION_SWAPS)}
${INSTRUCTION_IDEA}
Commands:
${items(INSTRUCTION_LINES)}
${items(INSTRUCTION_FACTS)}
`;
}
