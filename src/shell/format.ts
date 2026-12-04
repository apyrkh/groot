// Pure formatters of the shell command's own text: help, the list of matches, errors.
// Locked by golden tests, like the tool output.

import { MAX_UNSEARCHED_LISTED } from "../core/notes";

/** At most this many ready commands in a list; one count line says the rest. */
export const LIST_SIZE = 5;

export const HELP = `groot: TypeScript and JavaScript code navigation by a real language server.
Give a symbol NAME; add <file> or <file>:<line> only when groot lists several matches.

  groot def <name> [<file>[:<line>]] [--no-body] - the source of a function, class or type
    groot def HonoRequest src/request.ts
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

Exit 0: answer. Exit 1: error, one line on stderr.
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
  perRun: number,
): string {
  const shown = files.slice(0, MAX_UNSEARCHED_LISTED);
  const more = files.length - shown.length;
  const n = files.length;
  const uses = `${n} file${n === 1 ? "" : "s"} use${n === 1 ? "s" : ""} "${symbol}"`;
  const where = tooMany
    ? "in more separate projects than can stay loaded at once"
    : `in projects that one groot run cannot load (at most ${perRun} per run)`;
  const ways = tooMany
    ? "use --dry-run for the edits known now and change the rest by hand"
    : "use --dry-run for the edits known now and change the rest by hand, or rename through the groot MCP server (lsp_rename loads the rest over repeat calls)";
  return `rename not started, nothing written: ${uses} ${where}: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}. A repeat of this command does not get further; ${ways}`;
}
