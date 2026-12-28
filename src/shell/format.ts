// Pure formatters of the shell command's own text: help, the list of matches, errors.
// Locked by golden tests, like the tool output.

import { q } from "../core/notes";
import type { Leftovers, WriteCommand } from "../core/write-lock";
import { BODY_LINE_MAX, type Body, bodyLines } from "../tools/format/body";
import { clip, headOf, symbolText } from "../tools/format/shared";

/** At most this many ready commands in a list; one count line says the rest. */
export const LIST_SIZE = 5;

export const HELP = `groot: TypeScript and JavaScript code navigation by a real language server; outline, at and grep also read CSS, HTML and JSON files.
Give a symbol NAME; add a place (<file>, <file>:<line> or <file>:<line>:<col>) only when groot
  lists several matches. In def, impl, refs, hover and brief, an argument after a name is its
  place when it has a / or ends in :<line>; write a file of this folder as ./x.ts.

  groot def <name> [<place>] [<name> …] [--no-body] [--type] [--offset N] - the source of a function, class or type
    groot def compose HonoRequest src/request.ts
  groot impl <name> [<place>] [<name> …] [--offset N] - the implementations of an interface or a method
    groot impl Router
  groot at <file>:<line> [<file>:<line> …] [--no-body] - the function, member or test around a line; a window in a long one
    groot at src/hono-base.ts:120
  groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N] - text search, hits under their function
    groot grep 'basePath' src --limit 20
  groot refs <name> [<place>] [<name> …] [--offset N] [--limit N] [--tests | --snippets | --no-snippets] [--declaration] - every use, with its function; --tests: the tests that use it
    groot refs mergePath
  groot hover <name> [<place>] [<name> …] - the type and the docs of a name
    groot hover c src/context.ts:120
  groot brief <name> [<place>] [<name> …] [--body] - what a symbol is and who uses it
    groot brief mergePath
  groot outline <file> [<file> …] [--depth N | --exports] - what files hold, with line numbers and ranges
    groot outline src/*.ts --exports
  groot symbols <query> [--limit N] - find symbols by a part of the name
    groot symbols Router
  groot check <file> [<file> …] [--severity error|warning|all] - errors and warnings of files, as saved on disk
    groot check src/context.ts src/request.ts
  groot rename <old> <new> [<place>] [--dry-run] - rename the real symbol in every file
    groot rename mergePath joinPaths --dry-run
  groot mv <from> <to> [--dry-run] - move a file and update every import
    groot mv src/utils/url.ts src/utils/path.ts
  groot status - the language servers found for this project, and where from
    groot status
  groot instructions - print the block for AGENTS.md or CLAUDE.md
    groot instructions

grep: JavaScript regex, not ripgrep's (no (?i), \\A, \\z); -F literal; --files: counts; tests need --tests.
Exit 0: answer (grep with no hits prints "no hits"; check found no errors, or says "not checked" for a file).
Exit 1: error, each line on stderr; with several targets the others are still answered.
Exit 2: several matches; groot prints one ready command per match, run the right one.
Exit 3: check listed errors on stdout; a file it could not check gives 1 instead.
Exit 129, 130, 143: a signal stopped rename or mv; the text says if the files were written.
def and hover at a place also ask the extra servers the project has (groot status lists them; GROOT_EXTRA_SERVERS=off: never).
Output is capped: a cut line says how to read the rest, so | head is not needed. Several groot commands can share one line with ;.
A flag value is written --flag N or --flag=N. groot --version prints the version.`;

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

/** Members named in the note of "declaration first"; one count line says the rest. */
export const MEMBERS_SHOWN = 3;

/**
 * The last line of an answer for a top-level declaration that has same-named members: the
 * members in rank order, each with its ready command.
 */
export function alsoMembers(
  members: readonly { name: string; command: string }[],
  symbol: string,
): string {
  const parts = members.slice(0, MEMBERS_SHOWN).map((m) => `${m.name} → ${m.command}`);
  const rest = members.length - MEMBERS_SHOWN;
  if (rest > 0) parts.push(`+${rest} more → groot symbols ${q(symbol)}`);
  return `also ${members.length === 1 ? "a member" : "members"}: ${parts.join("; ")}`;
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
  /**
   * For a body over the cap: the parts of it to show (1-based, inclusive, in order), printed
   * with line numbers and a gap line between them.
   */
  windows?: readonly (readonly [number, number])[] | undefined;
  /** With `--no-body`: the source line of the name. */
  nameLine?: string;
  /** One note line after the source. */
  note?: string;
}

const NAME_LINE_MAX = 120;

const atSymbol = (s: AtSymbol) =>
  `${symbolText(s.label, s.name)} (lines ${s.startLine}-${s.endLine})`;

/**
 * Parts of a long body, each line as `  <n>  <text>`; each run of lines not shown is one gap line,
 * and the last one, when the symbol goes on, says how to ask for another place.
 */
function windowLines(
  file: string,
  body: Body,
  windows: readonly (readonly [number, number])[],
): string[] {
  const out: string[] = [];
  let next = body.startLine;
  for (const [from, to] of windows) {
    if (from > next) out.push(`  … lines ${next}-${from - 1}`);
    for (let n = from; n <= to; n++) {
      const t = (body.lines[n - body.startLine] ?? "").trimEnd();
      const text = t.length > BODY_LINE_MAX ? `${headOf(t, BODY_LINE_MAX)}…` : t;
      out.push(text === "" ? `  ${n}` : `  ${n}  ${text}`);
    }
    next = to + 1;
  }
  if (next <= body.endLine)
    out.push(`  … lines ${next}-${body.endLine}; another place: groot at ${file}:<line>`);
  return out;
}

/**
 * The symbol around one or more lines of a file: one header line (the asked place, the
 * symbol, the symbol around it), then the source in the form of `def`.
 */
export function formatAt(input: AtInput): string {
  const out = [
    `${input.file}:${input.lines.join(",")} → ${atSymbol(input.symbol)}${input.parent ? ` in ${atSymbol(input.parent)}` : ""}`,
  ];
  if (input.body && input.windows) out.push(...windowLines(input.file, input.body, input.windows));
  else if (input.body) out.push(...bodyLines(input.body));
  else {
    const sig = clip(input.nameLine ?? "", NAME_LINE_MAX);
    if (sig !== "") out.push(`  ${sig}`);
  }
  if (input.note) out.push(input.note);
  return `${out.join("\n")}\n`;
}

/** Flags of other search tools (`grep`, `rg`) that groot grep answers in its own way. */
export const FOREIGN_GREP_FLAGS: readonly string[] = [
  "--include",
  "--exclude",
  "--exclude-dir",
  "-g",
  "--glob",
];
export const foreignGrepFlag = (flag: string) =>
  `groot grep has no ${flag}: tests are left out unless --tests, and a path narrows the search: groot grep <pattern> <path>`;
export const unknownFlag = (flag: string) => `unknown flag "${flag}"; run groot --help`;
export const flagNotTaken = (cmd: string, flag: string) =>
  `${cmd} does not take --${flag}; run groot --help`;
export const needsInteger = (flag: string, zeroOk = false) =>
  `--${flag} needs ${zeroOk ? "a non-negative" : "a positive"} integer`;
export const takesNoValue = (flag: string) => `--${flag} takes no value`;
export const unknownCommand = (cmd: string) => `unknown command "${cmd}"; run groot --help`;
export const fileNotFound = (path: string) => `file not found: ${path}`;
export const noSymbol = (name: string, symbol: string, file?: string) =>
  `no symbol named "${name}"; try: groot symbols ${q(symbol)}${file === undefined ? "" : `; for the file, write ./${file}`}`;
export const closestNames = (name: string, closest: readonly string[]) =>
  `no symbol named "${name}"; closest: ${closest.join(", ")}`;
const outside = (path: string, root: string) => `${path} is outside this workspace (${root})`;
/** A path in another project, with the command that works. */
export const runThere = (path: string, root: string, folder: string, command: string) =>
  `${outside(path, root)}; run it there: cd ${folder} && ${command}`;
export const oneProject = (path: string, root: string) =>
  `${outside(path, root)}; mv moves a file inside one project`;
export const needsWord = (flag: string, words: readonly string[]) =>
  `--${flag} needs one of: ${words.join(", ")}`;
export const notBoth = (a: string, b: string) => `--${a} and --${b} cannot be used together`;
/** A one-target command got a second argument that is no place and no file. */
export const oneNameOnly = (cmd: string, arg: string) =>
  `groot ${cmd} takes one name, and ${arg} is no file or place; run groot ${cmd} once per name`;
export const offsetWithSeveralNames = (cmd: string) =>
  `--offset pages the targets of one name; give one name: groot ${cmd} <name> --offset N`;
export const notAtColumn = (
  symbol: string,
  file: string,
  line: number,
  column: number,
  cols: readonly number[],
) =>
  `column ${column} of ${file}:${line} is not inside "${symbol}"${cols.length > 0 ? `; it is at col${cols.length === 1 ? "" : "s"} ${cols.join(", ")}` : `; the line does not hold it, give ${file}:<line>`}`;
export const notResolvedInFile = (symbol: string, file: string) =>
  `no declaration or use of "${symbol}" in ${file}; give ${file}:<line>`;
export const noSymbolCut = (name: string, symbol: string) =>
  `no symbol named "${name}" in the part of the search that ran (the search was cut); give a file, or try: groot symbols ${q(symbol)}`;
export const noSymbolYet = (name: string, symbol: string, elapsedMs: number) =>
  `no symbol named "${name}" yet: the language server was still loading after ${(elapsedMs / 1000).toFixed(1)} s; try: groot grep ${q(symbol)}`;
/** The root is only the working directory, and a project file lies in a folder above it. */
export const partOfProject = (folder: string) =>
  `(no git or workspace root: only this folder was searched; run it in ${folder} to search the whole project)`;
export const cutInFile = (name: string, file: string) =>
  `the search for "${name}" was cut, so its declarations in ${file} are not known; give ${file}:<line>`;
export const atNeedsLine = (arg: string) => `give a line: groot at ${arg}:<line>`;
export const noSuchLine = (file: string, line: number, count: number) =>
  `no line ${line} in ${file}: it has ${count} line${count === 1 ? "" : "s"}`;
/** `groot at` on a file with a very long line (minified, bundled): the symbols are not asked for. */
export const atLongLine = (file: string, chars: number) =>
  `${file} has a line over ${chars} characters (minified or bundled): no symbols for it; find the line with groot grep, or read it`;
/** `groot at` for a line of the file that no symbol holds: an answer, with the line itself. */
export function atTopLevel(file: string, line: number, text: string): string {
  const shown = clip(text, NAME_LINE_MAX);
  return `${file}:${line} → top level, outside every symbol${shown === "" ? "" : `\n  ${shown}`}`;
}
export const fileWithoutName = (file: string, usage: string) =>
  `${file} is a file with no name before it; usage: ${usage}`;
export const checkedOnly = (symbol: string, file: string, n: number) =>
  `checked only the first ${n} matches of "${symbol}" in ${file}; give ${file}:<line>`;
/** A rename of a worktree symbol whose uses may bind to the main checkout's copy (`twin`). */
export const renameMissesTwin = (twin: string) =>
  `not renamed: imports in this worktree resolve to the main checkout's copy, ${twin}, so a rename here would miss uses; install dependencies in this worktree so the package resolves here, then rename again`;
/** `rename` and `mv` in the texts about a write. */
const operation = (command: WriteCommand) => (command === "mv" ? "move" : "rename");
export const writeBusy = (command: WriteCommand, pid: number | undefined) =>
  `${operation(command)} not started, nothing written: another groot rename or mv is running here (process ${pid ?? "unknown"}); run the command again when it has ended`;
export const writeInterrupted = (command: WriteCommand) =>
  `${operation(command)} interrupted, nothing written`;
export const noLockNote = (reason: string) =>
  `(no lock: ${reason}; do not run another groot rename or mv here at the same time)`;
export const leftoversNote = ({ command, temps }: Leftovers) =>
  `(an earlier groot ${command} was killed during its write: ${temps} temp file${temps === 1 ? "" : "s"} removed; some of its files may be changed and some not, check git diff)`;
/** `groot outline` of a folder: the agent names the files (a shell glob gives them). */
export const outlineFolder = (folder: string) =>
  `${folder} is a folder; pass its files, e.g. groot outline ${folder.replace(/\/+$/, "")}/*.ts`;
/** The last line of an outline of several files when the next one does not fit the budget. */
export const outlineRest = (count: number, from: string) =>
  `+${count} more file${count === 1 ? "" : "s"} not shown, from ${from}; outline them in another call`;
export const filesWithoutExports = (count: number) =>
  `(${count} file${count === 1 ? "" : "s"} with no exports)`;
/** The first line of a hover found by name, and of each half of a type and a value: where it is. */
export const namePlace = (name: string, place: string) => `${name} → ${place}`;
