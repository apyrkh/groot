import { dirname, isInside, join, resolve } from "../core/paths";
import type { ToolCore, ToolResult } from "../core/tool-core";
import { renderShellInstructions } from "../guide";
import type { SymbolTier } from "../providers/types";
import type { DefinitionData } from "../tools/definition";
import type { Body } from "../tools/format/body";
import { HAS_LOCALS, type OutlineData } from "../tools/outline";
import type { RenameUnsearched } from "../tools/rename";
import type { SymbolMatch, SymbolSearch } from "../tools/workspace-symbol";
import { enclosingSymbol } from "./at";
import {
  atNeedsLine,
  atTopLevel,
  checkedOnly,
  cutInFile,
  fileNotFound,
  fileWithoutName,
  flagNotTaken,
  formatAt,
  formatList,
  HELP,
  type ListedMatch,
  needsInteger,
  noSuchLine,
  noSymbol,
  noSymbolCut,
  notResolvedInFile,
  renameUnsearched,
  takesNoValue,
  unknownCommand,
  unknownFlag,
} from "./format";
import { type GrepFiles, grepCommand } from "./grep";
import { fromCwd } from "./paths";

export { HELP } from "./format";

/** What one shell call prints, and its exit code. */
export interface ShellOutput {
  stdout: string;
  /**
   * Error lines without the `groot: ` prefix (the bin adds it to each), or empty: one line, or
   * one per failed argument of a call with several.
   */
  stderr: string;
  code: number;
}

export interface ShellDeps {
  core: Pick<ToolCore, "run">;
  /** The working directory of the call. */
  cwd: string;
  /** The package version, for `--version`. */
  version: string;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string | undefined>;
  /**
   * The characters that can be part of a name in `file`, as the body of a regex character
   * class (`LanguageProvider.identifierChars`); undefined when the language has no rule.
   */
  identifierChars?(file: string): string | undefined;
  /** True when the path is an existing file (not a folder); `exists` when not given. */
  isFile?(path: string): Promise<boolean>;
  /** Realpath of a path; the path itself when it cannot be resolved. */
  realpath(path: string): Promise<string>;
  /** The files for `groot grep`; the command fails without it. */
  grep?: GrepFiles;
}

/** Exit code when a name matches several symbols: the ready commands are on stdout. */
export const AMBIGUOUS_EXIT = 2;

/** Word matches in a file that groot asks the server about, when the file has no declaration. */
export const MAX_WORD_MATCHES = 200;

/** Characters of a name when the language says nothing: letters, digits and `_`. */
const DEFAULT_IDENTIFIER_CHARS = "\\w";

/** `int` is a positive integer, `count` may be 0. */
type FlagKind = "bool" | "int" | "count";
const FLAGS: Record<string, FlagKind> = {
  help: "bool",
  version: "bool",
  "no-body": "bool",
  "dry-run": "bool",
  depth: "int",
  limit: "int",
  offset: "count",
  fixed: "bool",
  "ignore-case": "bool",
  word: "bool",
  "line-number": "bool",
  tests: "bool",
  files: "bool",
};

/** Short flags of `grep`, as ripgrep spells them; `-n` is accepted (lines are always numbered). */
const SHORT: Record<string, string> = {
  "-h": "help",
  "-F": "fixed",
  "-i": "ignore-case",
  "-w": "word",
  "-n": "line-number",
};

interface CommandSpec {
  /** Positional arguments: required, then optional (`Infinity`: any number). */
  required: number;
  optional: number;
  usage: string;
  flags: readonly string[];
}

const COMMANDS: Record<string, CommandSpec> = {
  refs: {
    required: 1,
    optional: 1,
    usage: "groot refs <name> [file[:line]] [--offset N] [--limit N]",
    flags: ["offset", "limit"],
  },
  def: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot def <name> [file[:line]] [<name> [file[:line]] …] [--no-body]",
    flags: ["no-body"],
  },
  at: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot at <file>:<line> [<file>:<line> …] [--no-body]",
    flags: ["no-body"],
  },
  outline: {
    required: 1,
    optional: 0,
    usage: "groot outline <file> [--depth N]",
    flags: ["depth"],
  },
  symbols: {
    required: 1,
    optional: 0,
    usage: "groot symbols <query> [--limit N]",
    flags: ["limit"],
  },
  rename: {
    required: 2,
    optional: 1,
    usage: "groot rename <old> <new> [file[:line]] [--dry-run]",
    flags: ["dry-run"],
  },
  mv: { required: 2, optional: 0, usage: "groot mv <from> <to> [--dry-run]", flags: ["dry-run"] },
  grep: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage:
      "groot grep <pattern> [path …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]",
    flags: ["fixed", "ignore-case", "word", "line-number", "tests", "files", "limit", "offset"],
  },
  instructions: { required: 0, optional: 0, usage: "groot instructions", flags: [] },
};

interface Parsed {
  positional: string[];
  flags: Map<string, number | true>;
  /** The short form a flag was given as (`-i`), by its long name. */
  shorts: Map<string, string>;
}

const fail = (stderr: string): ShellOutput => ({ stdout: "", stderr, code: 1 });
const answer = (stdout: string): ShellOutput => ({
  stdout: stdout.endsWith("\n") ? stdout : `${stdout}\n`,
  stderr: "",
  code: 0,
});

/**
 * Any argument that starts with `-` (longer than `-`) is a flag; unknown flags fail, so a typo
 * such as `--dryrun` never turns a dry run into a write.
 */
function parseArgv(argv: readonly string[]): Parsed | string {
  const positional: string[] = [];
  const flags = new Map<string, number | true>();
  const shorts = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    // After `--` every argument is positional (a grep pattern that starts with `-`).
    if (a === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    const short = Object.hasOwn(SHORT, a) ? SHORT[a] : undefined;
    if (short !== undefined) {
      flags.set(short, true);
      if (short !== "help") shorts.set(short, a);
      continue;
    }
    if (!a.startsWith("-") || a === "-") {
      positional.push(a);
      continue;
    }
    if (!a.startsWith("--")) return unknownFlag(a);
    const eq = a.indexOf("=");
    const key = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const kind = Object.hasOwn(FLAGS, key) ? FLAGS[key] : undefined;
    if (kind === undefined) return unknownFlag(eq < 0 ? a : a.slice(0, eq));
    if (kind === "bool") {
      if (eq >= 0) return takesNoValue(key);
      flags.set(key, true);
      continue;
    }
    const raw = eq >= 0 ? a.slice(eq + 1) : argv[++i];
    const n = Number(raw);
    if (
      raw === undefined ||
      raw.trim() === "" ||
      !Number.isInteger(n) ||
      n < (kind === "count" ? 0 : 1)
    )
      return needsInteger(key, kind === "count");
    flags.set(key, n);
  }
  return { positional, flags, shorts };
}

/** Nearest folder with `.git` from `cwd`, else `cwd`. */
async function findRoot(deps: ShellDeps): Promise<string> {
  let dir = deps.cwd;
  for (;;) {
    if (await deps.exists(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return deps.cwd;
    dir = parent;
  }
}

/** A word for a ready command, single-quoted when the shell would change it (`$state`, spaces). */
const q = (word: string) =>
  /^[\w./:@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

const lastSegment = (name: string) => name.slice(name.lastIndexOf(".") + 1);

/** True when a symbol entry is exactly `name` (`Class.method` input matches the full name). */
const sameName = (entry: string, name: string) => entry === name || entry.endsWith(`.${name}`);

/** A place to run the command at: a file and a line, and the column when known. */
interface Target {
  file: string;
  line: number;
  column?: number;
}

/** One candidate place of a name, before it is shown as a ready command. */
interface Candidate {
  file: string;
  line: number;
  name: string;
  tier: SymbolTier;
}

type Resolved = { target: Target } | { out: ShellOutput };

interface Resolver {
  deps: ShellDeps;
  root: string;
  name: string;
  /** The ready command for one place (`path:line`). */
  command(place: string): string;
}

function byRank(a: Candidate, b: Candidate): number {
  return a.tier - b.tier || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
}

/** Several candidates: the ranked list of ready commands, exit 2. The order is not a choice. */
function list(r: Resolver, candidates: readonly Candidate[], cut = false): ShellOutput {
  const sorted = [...candidates].sort(byRank);
  const matches: ListedMatch[] = sorted.map((c) => ({
    command: r.command(q(`${fromCwd(r.deps.cwd, c.file)}:${c.line}`)),
    name: c.name,
    inTest: c.tier === 3,
  }));
  return {
    stdout: formatList({ name: r.name, matches, narrow: r.command("<file>"), cut }),
    stderr: "",
    code: AMBIGUOUS_EXIT,
  };
}

/** One candidate per name and file: overloads and merged declarations are one symbol. */
function onePerFile(entries: readonly SymbolMatch[]): Candidate[] {
  const seen = new Map<string, Candidate>();
  for (const e of entries) {
    if (e.line === undefined) continue;
    const key = `${e.name}\0${e.file}`;
    if (!seen.has(key)) seen.set(key, { file: e.file, line: e.line, name: e.name, tier: e.tier });
  }
  return [...seen.values()];
}

/** The exact-name matches of the workspace search, and whether the search may have dropped some. */
interface Named {
  entries: SymbolMatch[];
  cut: boolean;
}

async function symbolsNamed(r: Resolver): Promise<Named | ShellOutput> {
  // The tool keeps every exact match of the query outside its own limit; the limit is only for the text.
  const res = await r.deps.core.run(
    "lsp_workspace_symbol",
    { query: lastSegment(r.name), limit: 1 },
    { root: r.root },
  );
  if (res.isError) return print(r.deps, r.root, res);
  const data = res.data as SymbolSearch | undefined;
  return {
    entries: (data?.exact ?? []).filter((e) => sameName(e.name, r.name)),
    cut: data?.exactCut ?? false,
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 1-based line and column of each whole-word match of `word`, in order, at most `max`; `more`
 * says that the file holds further matches.
 */
function wordMatches(
  text: string,
  word: string,
  chars: string,
  max: number,
): { found: { line: number; column: number }[]; more: boolean } {
  const re = new RegExp(`(?<![${chars}])${escapeRe(word)}(?![${chars}])`, "g");
  const found: { line: number; column: number }[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const m of (lines[i] as string).matchAll(re)) {
      if (found.length >= max) return { found, more: true };
      found.push({ line: i + 1, column: m.index + 1 });
    }
  }
  return { found, more: false };
}

/**
 * A file without a line: the declarations of the name in that file, else its word matches that
 * the server resolves to a definition (a match in a comment or a string resolves to none).
 */
async function resolveInFile(r: Resolver, file: string, typed: string): Promise<Resolved> {
  const named = await symbolsNamed(r);
  if (!("entries" in named)) return { out: named };
  // A cut search may have dropped a declaration of this file: then only the file itself is trusted.
  if (!named.cut) {
    const declared = onePerFile(named.entries.filter((e) => e.file === file));
    if (declared.length === 1) {
      const d = declared[0] as Candidate;
      return { target: { file, line: d.line } };
    }
    if (declared.length > 1) return { out: list(r, declared) };
  }
  // A word match cannot tell `A.run` from `B.run`: ask for the line instead of choosing.
  if (r.name.includes(".")) {
    if (!named.cut) return { out: fail(notResolvedInFile(r.name, typed)) };
    const declared = onePerFile(named.entries.filter((e) => e.file === file));
    return { out: declared.length > 0 ? list(r, declared, true) : fail(cutInFile(r.name, typed)) };
  }

  const symbol = lastSegment(r.name);
  const text = (await r.deps.readText(file)) ?? "";
  const chars = r.deps.identifierChars?.(file) ?? DEFAULT_IDENTIFIER_CHARS;
  const { found: places, more } = wordMatches(text, symbol, chars, MAX_WORD_MATCHES);
  const byDefinition = new Map<string, { at: Target; def: Candidate }>();
  for (const m of places) {
    const res = await r.deps.core.run(
      "lsp_definition",
      { file, line: m.line, column: m.column, body: false },
      { root: r.root },
    );
    const first = (res.data as DefinitionData | undefined)?.places[0];
    if (res.isError || first === undefined || first.external) continue;
    const key = `${first.path}:${first.line}`;
    if (!byDefinition.has(key))
      byDefinition.set(key, {
        at: { file, line: m.line, column: m.column },
        def: { file: first.path, line: first.line, name: symbol, tier: 2 },
      });
  }
  const found = [...byDefinition.values()];
  // Matches left unchecked: never "no use", and never a choice from a part of the file.
  if (found.length === 0)
    return {
      out: fail(
        more ? checkedOnly(symbol, typed, MAX_WORD_MATCHES) : notResolvedInFile(symbol, typed),
      ),
    };
  if (found.length === 1 && !more) return { target: (found[0] as { at: Target }).at };
  return {
    out: list(
      r,
      found.map((f) => f.def),
      more,
    ),
  };
}

/**
 * Finds the place of a name: the given `file:line`, the name in the given file, or the one
 * workspace symbol with that exact name. Several matches give the ranked list, never a choice.
 */
async function resolveName(r: Resolver, where: string | undefined): Promise<Resolved> {
  if (where !== undefined) {
    const m = /^(.*?):(\d+)$/.exec(where);
    const typed = m ? (m[1] as string) : where;
    const abs = resolve(r.deps.cwd, typed);
    if (!(await r.deps.exists(abs))) return { out: fail(fileNotFound(typed)) };
    const file = await r.deps.realpath(abs);
    if (m) return { target: { file, line: Number(m[2]) } };
    return resolveInFile(r, file, typed);
  }
  const named = await symbolsNamed(r);
  if (!("entries" in named)) return { out: named };
  const candidates = onePerFile(named.entries);
  if (candidates.length === 0)
    return {
      out: fail(
        named.cut
          ? noSymbolCut(r.name, lastSegment(r.name))
          : noSymbol(r.name, lastSegment(r.name)),
      ),
    };
  // A cut list is never a complete answer: it is listed, so no command (a rename too) runs from it.
  if (named.cut) return { out: list(r, candidates, true) };
  if (candidates.length === 1) {
    const c = candidates[0] as Candidate;
    return { target: { file: c.file, line: c.line } };
  }
  return { out: list(r, candidates) };
}

/**
 * The tools show paths from the workspace root. An error line shows them from the working
 * directory, like the shell's own errors: a word that is an absolute path inside the root, a
 * relative path with a slash whose first part is in the root, or a file name that exists in
 * the root, is written again from the
 * working directory.
 */
async function pathsFromCwd(deps: ShellDeps, root: string, line: string): Promise<string> {
  const re = /[^\s"'`()<>,;=]+/g;
  const next = / [^\s"'`()<>,;=]+/y;
  const split = (w: string) => /^(.*?)((?::\d+){0,2}[.,:]*)$/.exec(w) as RegExpExecArray;
  const absOf = (p: string) => (p.startsWith("/") ? p : join(root, p));
  let out = "";
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    let word = m[0];
    // A path with spaces: take the next words too while the longer path is in the root.
    if (word.includes("/")) {
      next.lastIndex = m.index + word.length;
      for (let k = 0; k < 4 && next.exec(line); k++) {
        const longer = line.slice(m.index, next.lastIndex);
        const longPath = split(longer)[1] as string;
        const dir = dirname(longPath);
        if (
          !(await deps.exists(absOf(longPath))) &&
          !(dir.includes(" ") && (await deps.exists(absOf(dir))))
        )
          break;
        word = longer;
        re.lastIndex = next.lastIndex;
      }
    }
    const parts = split(word);
    const path = parts[1] as string;
    const slashed = path.includes("/");
    // A word with no slash is a path only when a file of that name is in the root.
    if (!slashed && !/^[\w@+-][\w@.+-]*\.\w+$/.test(path)) continue;
    const abs = absOf(path);
    if (!isInside(abs, root) || deps.cwd === root) continue;
    // A relative word is a path only when its first part is in the root (not a package
    // name such as `@scope/pkg`, a URL or `and/or`).
    if (
      !path.startsWith("/") &&
      !(await deps.exists(abs)) &&
      !(slashed && (await deps.exists(join(root, path.split("/")[0] as string))))
    )
      continue;
    const shown = fromCwd(deps.cwd, abs);
    if (shown === path) continue;
    out += line.slice(last, m.index) + shown + (parts[2] as string);
    last = m.index + word.length;
  }
  return out + line.slice(last);
}

async function print(deps: ShellDeps, root: string, res: ToolResult): Promise<ShellOutput> {
  if (res.isError) return fail(await pathsFromCwd(deps, root, res.text.split("\n")[0] || "error"));
  return answer(res.text);
}

/** The command's own flags, as they go into a ready command. */
function flagText(p: Parsed): string {
  let out = "";
  for (const [k, v] of p.flags) out += v === true ? ` --${k}` : ` --${k} ${v}`;
  return out;
}

/** Position arguments of a tool for a resolved place. */
function at(t: Target, symbol: string): Record<string, unknown> {
  return t.column !== undefined
    ? { file: t.file, line: t.line, column: t.column }
    : { file: t.file, line: t.line, symbol };
}

/**
 * The answers of a call with several targets, in order: stdout blocks with an empty line
 * between them, one error line per failed target. Exit 1 when one failed, else 2 when one
 * printed a list, else 0.
 */
function combine(outs: readonly ShellOutput[]): ShellOutput {
  const [only] = outs;
  if (outs.length === 1 && only) return only;
  const code = outs.some((o) => o.code === 1)
    ? 1
    : outs.some((o) => o.code === AMBIGUOUS_EXIT)
      ? AMBIGUOUS_EXIT
      : 0;
  return {
    stdout: outs.flatMap((o) => (o.stdout ? [o.stdout] : [])).join("\n"),
    stderr: outs.flatMap((o) => (o.stderr ? [o.stderr] : [])).join("\n"),
    code,
  };
}

/** A `file:line` argument; an optional `:column` (a stack-trace place) is dropped. */
const FILE_LINE = /^(.*?):(-?\d+)(?::\d+)?$/;

/**
 * An argument after a name is that name's file when it has a path separator, ends in
 * `:<line>`, or names an existing file (not a folder). Otherwise it is a name: a name never
 * holds a `/` or a `:`, while a dotted name may end like a file (`event.ts`).
 */
async function isFileRef(deps: ShellDeps, arg: string): Promise<boolean> {
  if (arg.includes("/") || arg.includes("\\") || /:\d+$/.test(arg)) return true;
  const abs = resolve(deps.cwd, arg);
  return deps.isFile ? deps.isFile(abs) : deps.exists(abs);
}

/** The names of `groot def` with their files, or the argument that is a file without a name. */
async function nameGroups(
  deps: ShellDeps,
  args: readonly string[],
): Promise<{ name: string; where?: string }[] | { stray: string }> {
  const groups: { name: string; where?: string }[] = [];
  for (const [i, a] of args.entries()) {
    const last = groups.at(-1);
    if (i === 0 || !(await isFileRef(deps, a))) groups.push({ name: a });
    else if (last && last.where === undefined) last.where = a;
    else return { stray: a };
  }
  return groups;
}

/** A symbol of the answer, and the key that tells it from others. */
interface AtFound {
  key: string;
  file: string;
  lines: number[];
  data: OutlineData;
  symbol: OutlineData["nodes"][number];
  parent?: OutlineData["nodes"][number] | undefined;
}

/**
 * `groot at`: for each `file:line`, the smallest symbol that holds the line, from the
 * server's document symbols. Lines inside the same symbol give one answer. A failed argument
 * is an error line; the others are still answered.
 */
async function atCommand(
  deps: ShellDeps,
  root: string,
  args: readonly string[],
  noBody: boolean,
): Promise<ShellOutput> {
  const outlines = new Map<string, Promise<OutlineData | ShellOutput>>();
  const outlineOf = (abs: string) => {
    let p = outlines.get(abs);
    if (!p) {
      p = deps.core
        .run("outline", { file: abs }, { root })
        .then((res): Promise<OutlineData | ShellOutput> | OutlineData => {
          const data = res.data as OutlineData | undefined;
          return res.isError || !data ? print(deps, root, res) : data;
        });
      outlines.set(abs, p);
    }
    return p;
  };
  const items: (ShellOutput | AtFound)[] = [];
  const byKey = new Map<string, AtFound>();
  for (const arg of args) {
    const m = FILE_LINE.exec(arg);
    if (!m) {
      items.push(fail(atNeedsLine(q(arg))));
      continue;
    }
    const typed = m[1] as string;
    const line = Number(m[2]);
    const abs = resolve(deps.cwd, typed);
    if (!(await deps.exists(abs))) {
      items.push(fail(fileNotFound(typed)));
      continue;
    }
    const data = await outlineOf(abs);
    if (!("nodes" in data)) {
      items.push(data);
      continue;
    }
    // A file that ends with a line break has no line after it.
    const count = data.lines.length - (data.lines.at(-1) === "" ? 1 : 0);
    if (line < 1 || line > count) {
      items.push(fail(noSuchLine(q(typed), line, count)));
      continue;
    }
    const found = enclosingSymbol(data.nodes, line);
    if (!found) {
      items.push(fail(atTopLevel(q(typed), line)));
      continue;
    }
    const { symbol, parent } = found;
    const key = `${data.path}\0${symbol.startLine}\0${symbol.line}\0${symbol.name}`;
    const seen = byKey.get(key);
    if (seen) {
      if (!seen.lines.includes(line)) seen.lines.push(line);
      seen.lines.sort((a, b) => a - b);
      continue;
    }
    const item: AtFound = { key, file: q(typed), lines: [line], data, symbol, parent };
    byKey.set(key, item);
    items.push(item);
  }
  return combine(
    items.map((it) => {
      if (!("key" in it)) return it;
      const { symbol, data } = it;
      const endLine = Math.max(symbol.startLine, symbol.endLine);
      const body: Body | undefined = noBody
        ? undefined
        : {
            startLine: symbol.startLine,
            endLine,
            lines: data.lines.slice(symbol.startLine - 1, endLine),
            members: symbol.children.length > 0 && !HAS_LOCALS.has(symbol.label),
          };
      return answer(
        formatAt({
          file: it.file,
          lines: it.lines,
          symbol,
          parent: it.parent,
          body,
          nameLine: data.lines[symbol.line - 1] ?? "",
        }),
      );
    }),
  );
}

/** Runs one shell command. Never throws. */
export async function runShell(deps: ShellDeps, argv: readonly string[]): Promise<ShellOutput> {
  const p = parseArgv(argv);
  if (typeof p === "string") return fail(p);
  const [cmd, ...rest] = p.positional;
  if (p.flags.has("help") || cmd === "help") return answer(HELP);
  if (p.flags.has("version")) return answer(`groot ${deps.version}`);
  if (cmd === undefined) return { stdout: `${HELP}\n`, stderr: "", code: 1 };
  const spec = Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd] : undefined;
  if (!spec) return fail(unknownCommand(cmd));
  for (const k of p.flags.keys()) {
    if (spec.flags.includes(k)) continue;
    // A short flag of another command (`groot refs -n`) is unknown here, as it was typed.
    const short = p.shorts.get(k);
    return fail(short ? unknownFlag(short) : flagNotTaken(cmd, k));
  }
  if (rest.length < spec.required || rest.length > spec.required + spec.optional)
    return fail(`usage: ${spec.usage}`);
  if (cmd === "instructions") return answer(renderShellInstructions());

  const root = await findRoot(deps);
  const run = async (tool: string, args: Record<string, unknown>) =>
    print(deps, root, await deps.core.run(tool, args, { root }));
  /** A path argument, checked before the call so that the error names it as typed. */
  const file = async (typed: string): Promise<string | ShellOutput> => {
    const abs = resolve(deps.cwd, typed);
    return (await deps.exists(abs)) ? abs : fail(fileNotFound(typed));
  };
  const flags = flagText(p);

  const named = async (
    name: string,
    where: string | undefined,
    answerAt: (t: Target) => Promise<ShellOutput>,
  ) => {
    const command = (place: string) => `groot ${cmd} ${q(name)} ${place}${flags}`;
    const r = await resolveName({ deps, root, name, command }, where);
    return "out" in r ? r.out : answerAt(r.target);
  };

  switch (cmd) {
    case "refs": {
      const [name, where] = rest as [string, string | undefined];
      const offset = p.flags.get("offset");
      const limit = p.flags.get("limit");
      return named(name, where, (t) =>
        run("lsp_references", {
          ...at(t, lastSegment(name)),
          ...(offset ? { offset } : {}),
          ...(limit ? { limit } : {}),
        }),
      );
    }
    case "def": {
      const groups = await nameGroups(deps, rest);
      if ("stray" in groups) return fail(fileWithoutName(q(groups.stray), spec.usage));
      const body = !p.flags.has("no-body");
      const outs: ShellOutput[] = [];
      // One after another: one core, so one language server start for every name.
      for (const g of groups)
        outs.push(
          await named(g.name, g.where, (t) =>
            run("lsp_definition", { ...at(t, lastSegment(g.name)), body }),
          ),
        );
      return combine(outs);
    }
    case "at":
      return atCommand(deps, root, rest, p.flags.has("no-body"));
    case "grep": {
      const [pattern, ...paths] = rest as [string, ...string[]];
      const n = (k: string) => {
        const v = p.flags.get(k);
        return typeof v === "number" ? v : undefined;
      };
      return grepCommand(deps, root, pattern, paths, {
        fixed: p.flags.has("fixed"),
        ignoreCase: p.flags.has("ignore-case"),
        word: p.flags.has("word"),
        tests: p.flags.has("tests"),
        files: p.flags.has("files"),
        limit: n("limit"),
        offset: n("offset"),
      });
    }
    case "outline": {
      const f = await file(rest[0] as string);
      if (typeof f !== "string") return f;
      const depth = p.flags.get("depth");
      return run("outline", { file: f, ...(depth ? { depth } : {}) });
    }
    case "symbols": {
      const limit = p.flags.get("limit");
      return run("lsp_workspace_symbol", { query: rest[0], ...(limit ? { limit } : {}) });
    }
    case "rename": {
      const [from, to, where] = rest as [string, string, string | undefined];
      const command = (place: string) => `groot rename ${q(from)} ${q(to)} ${place}${flags}`;
      const r = await resolveName({ deps, root, name: from, command }, where);
      if ("out" in r) return r.out;
      const res = await deps.core.run(
        "lsp_rename",
        { ...at(r.target, lastSegment(from)), newName: to, dryRun: p.flags.has("dry-run") },
        { root },
      );
      const refused = res.isError ? (res.data as RenameUnsearched | undefined) : undefined;
      if (refused) {
        const text = renameUnsearched(refused.symbol, refused.files, refused.tooMany);
        return print(deps, root, { text, isError: true });
      }
      return print(deps, root, res);
    }
    case "mv": {
      const [from, to] = rest as [string, string];
      const f = await file(from);
      if (typeof f !== "string") return f;
      return run("lsp_move_file", {
        file: f,
        newPath: resolve(deps.cwd, to),
        dryRun: p.flags.has("dry-run"),
      });
    }
  }
  return fail(unknownCommand(cmd));
}
