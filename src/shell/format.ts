// Pure formatters of the shell command's own text: help, the list of matches, errors.
// Locked by golden tests, like the tool output.

import { MAX_UNSEARCHED_LISTED } from "../core/notes";
import { type Body, bodyLines } from "../tools/format/body";
import { clip } from "../tools/format/shared";

/** At most this many ready commands in a list; one count line says the rest. */
export const LIST_SIZE = 5;

export const HELP = `groot: TypeScript and JavaScript code navigation by a real language server.
Give a symbol NAME; add <file> or <file>:<line> only when groot lists several matches.
After a name, an argument is its file when it has a / or a :<line>, or names a file.

  groot def <name> [<file>[:<line>]] [<name> …] [--no-body] - the source of a function, class or type
    groot def compose HonoRequest src/request.ts
  groot at <file>:<line> [<file>:<line> …] [--no-body] - the function or member around a line
    groot at src/hono-base.ts:120
  groot refs <name> [<file>[:<line>]] [--offset N] [--limit N] - every use, with its function
    groot refs mergePath
  groot outline <file> [--depth N] - what a file holds, with line numbers (depth 1: top level)
    groot outline src/context.ts --depth 1
  groot symbols <query> [--limit N] - find symbols by a part of the name
    groot symbols Router
  groot rename <old> <new> [<file>[:<line>]] [--dry-run] - rename the real symbol in every file
    groot rename mergePath joinPaths --dry-run
  groot mv <from> <to> [--dry-run] - move a file and update every import
    groot mv src/utils/url.ts src/utils/path.ts
  groot instructions - print the block for AGENTS.md or CLAUDE.md
    groot instructions >> AGENTS.md

Exit 0: answer. Exit 1: error, one line on stderr per failed target; the others are answered.
Exit 2: several matches; groot prints one ready command per match, run the right one.
A hint x=N in an answer is the flag --x=N. groot --version prints the version.`;

/** One match of a name, ready to print as a command. */
export interface ListedMatch {
  /** The command that answers for this match, as the agent can run it. */
  command: string;
  /** The name as found (`Container.member` for a member). */
  name: string;
  /** True for a match in a test file. */
  inTest: boolean;
}

export interface ListInput {
  /** The name as the agent gave it. */
  name: string;
  /** Matches in display order. */
  matches: readonly ListedMatch[];
  /** The command with `<file>` in place of the place, for the count line. */
  narrow: string;
  /** True when the search was cut, so the list may be incomplete. */
  cut?: boolean;
}

/** Several matches: a header, at most `LIST_SIZE` ready commands, one count line. */
export function formatList(input: ListInput): string {
  const { matches } = input;
  const shown = matches.slice(0, LIST_SIZE);
  const count = `${matches.length} ${matches.length === 1 ? "match" : "matches"}`;
  const out = [
    input.cut
      ? `at least ${count} for "${input.name}"; the search was cut, so more may exist; run one:`
      : `${count} for "${input.name}"; run one:`,
  ];
  for (const m of shown) out.push(`${m.command}   # ${m.name}`);
  const rest = matches.slice(LIST_SIZE);
  if (rest.length > 0) {
    const tests = rest.filter((m) => m.inTest).length;
    out.push(`+${rest.length} more (${tests} in tests): add a file, e.g. ${input.narrow}`);
  }
  return `${out.join("\n")}\n`;
}

/** A symbol as `groot at` names it. */
export interface AtSymbol {
  label: string;
  name: string;
  startLine: number;
  endLine: number;
}

export interface AtInput {
  /** The file as the agent typed it. */
  file: string;
  /** The asked lines inside the symbol, in order. */
  lines: readonly number[];
  symbol: AtSymbol;
  /** The next symbol around it; undefined at the top level. */
  parent?: AtSymbol | undefined;
  /** The symbol's source; undefined with `--no-body`. */
  body?: Body | undefined;
  /** With `--no-body`: the source line of the name. */
  nameLine?: string;
}

const NAME_LINE_MAX = 120;

const atSymbol = (s: AtSymbol) =>
  `${s.label}${s.label === "constructor" && s.name === s.label ? "" : ` ${s.name}`} (lines ${s.startLine}-${s.endLine})`;

/**
 * The symbol around one or more lines of a file: one header line (the asked place, the
 * symbol, the symbol around it), then the source in the form of `def`.
 */
export function formatAt(input: AtInput): string {
  const out = [
    `${input.file}:${input.lines.join(",")} → ${atSymbol(input.symbol)}${input.parent ? ` in ${atSymbol(input.parent)}` : ""}`,
  ];
  if (input.body) out.push(...bodyLines(input.body));
  else {
    const sig = clip(input.nameLine ?? "", NAME_LINE_MAX);
    if (sig !== "") out.push(`  ${sig}`);
  }
  return `${out.join("\n")}\n`;
}

export const unknownFlag = (flag: string) => `unknown flag "${flag}"; run groot --help`;
export const flagNotTaken = (cmd: string, flag: string) =>
  `${cmd} does not take --${flag}; run groot --help`;
export const needsInteger = (flag: string, zeroOk = false) =>
  `--${flag} needs ${zeroOk ? "a non-negative" : "a positive"} integer`;
export const takesNoValue = (flag: string) => `--${flag} takes no value`;
export const unknownCommand = (cmd: string) => `unknown command "${cmd}"; run groot --help`;
export const fileNotFound = (path: string) => `file not found: ${path}`;
export const noSymbol = (name: string, symbol: string) =>
  `no symbol named "${name}"; try: groot symbols ${symbol}`;
export const notResolvedInFile = (symbol: string, file: string) =>
  `no declaration or use of "${symbol}" in ${file}; give ${file}:<line>`;
export const noSymbolCut = (name: string, symbol: string) =>
  `no symbol named "${name}" in the part of the search that ran (the search was cut); give a file, or try: groot symbols ${symbol}`;
export const cutInFile = (name: string, file: string) =>
  `the search for "${name}" was cut, so its declarations in ${file} are not known; give ${file}:<line>`;
export const atNeedsLine = (arg: string) => `give a line: groot at ${arg}:<line>`;
export const noSuchLine = (file: string, line: number, count: number) =>
  `no line ${line} in ${file}: it has ${count} line${count === 1 ? "" : "s"}`;
export const atTopLevel = (file: string, line: number) =>
  `line ${line} of ${file} is at the top level of the file, outside every symbol; see groot outline ${file}`;
export const fileWithoutName = (file: string, usage: string) =>
  `${file} is a file with no name before it; usage: ${usage}`;
export const checkedOnly = (symbol: string, file: string, n: number) =>
  `checked only the first ${n} matches of "${symbol}" in ${file}; give ${file}:<line>`;

/**
 * A rename refused because files that use the name are in projects one run could not load.
 * A repeat of this one-shot command loads the same projects again, so it names other ways on.
 */
export function renameUnsearched(
  symbol: string,
  files: readonly string[],
  tooMany: boolean,
): string {
  const shown = files.slice(0, MAX_UNSEARCHED_LISTED);
  const more = files.length - shown.length;
  const n = files.length;
  const uses = `${n} file${n === 1 ? "" : "s"} use${n === 1 ? "s" : ""} "${symbol}"`;
  const where = tooMany
    ? "in more separate projects than can stay loaded at once"
    : "in projects or files that one groot run did not load";
  const ways = tooMany
    ? "use --dry-run for the edits known now and change the rest by hand"
    : "use --dry-run for the edits known now and change the rest by hand, or rename through the groot MCP server (lsp_rename loads the rest over repeat calls)";
  return `rename not started, nothing written: ${uses} ${where}: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}. A repeat of this command does not get further; ${ways}`;
}
