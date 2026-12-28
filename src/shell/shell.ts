import { q } from "../core/notes";
import { basename, fromCwd, join, resolve } from "../core/paths";
import { hasLongLine, LONG_LINE_CHARS } from "../core/text-files";
import type { RunOptions, ToolResult } from "../core/tool-core";
import { mainCheckout } from "../core/worktree";
import type { WriteCommand } from "../core/write-lock";
import { renderInstructions } from "../guide";
import type { DiagnosticsData } from "../tools/diagnostics";
import { type Body, bodyIsCut } from "../tools/format/body";
import { OUTLINE_MAX_LINES, parseErrorNote } from "../tools/format/outline";
import { HAS_LOCALS, type OutlineData } from "../tools/outline";
import { atWindows, enclosingSymbol } from "./at";
import {
  atLongLine,
  atNeedsLine,
  atTopLevel,
  FOREIGN_GREP_FLAGS,
  fileNotFound,
  filesWithoutExports,
  fileWithoutName,
  flagNotTaken,
  foreignGrepFlag,
  formatAt,
  HELP,
  leftoversNote,
  noLockNote,
  writeBusy,
  writeInterrupted,
  namePlace,
  needsInteger,
  needsWord,
  noSuchLine,
  notBoth,
  offsetWithSeveralNames,
  oneNameOnly,
  outlineFolder,
  outlineRest,
  partOfProject,
  renameMissesTwin,
  takesNoValue,
  unknownCommand,
  unknownFlag,
} from "./format";
import { grepCommand } from "./grep";
import {
  AMBIGUOUS_EXIT,
  answer,
  fail,
  print,
  type ShellDeps,
  type ShellOutput,
  withNotes,
} from "./host";
import {
  lastSegment,
  LOOKUP_ONLY,
  membersNote,
  PER_HALF,
  PLACE,
  resolveName,
  symbolsNamed,
  withTwin,
  type Halves,
  type Resolver,
  type Target,
} from "./resolve";
import { pathElsewhere } from "./elsewhere";
import { findRoot } from "./workspace-root";

export { HELP } from "./format";
export type { ShellDeps, ShellOutput } from "./host";

/** What the bin writes to stderr for an output: every error line with the `groot: ` prefix. */
export function stderrText(out: ShellOutput): string {
  if (out.stderr === "") return "";
  return out.stderr
    .split("\n")
    .map((l) => `groot: ${l}\n`)
    .join("");
}

/** Exit code when `groot check` lists at least one error: an answer, not a failure of groot. */
export const CHECK_ERRORS_EXIT = 3;

/** `int` is a positive integer, `count` may be 0; a list is the words a flag takes. */
type FlagKind = "bool" | "int" | "count" | readonly string[];
export const FLAGS: Record<string, FlagKind> = {
  help: "bool",
  version: "bool",
  "no-body": "bool",
  body: "bool",
  type: "bool",
  "dry-run": "bool",
  snippets: "bool",
  "no-snippets": "bool",
  declaration: "bool",
  exports: "bool",
  depth: "int",
  limit: "int",
  offset: "count",
  severity: ["error", "warning", "all"],
  fixed: "bool",
  "ignore-case": "bool",
  word: "bool",
  "line-number": "bool",
  tests: "bool",
  "no-tests": "bool",
  files: "bool",
};

/** Short flags of `grep`, as ripgrep spells them; `-n` is accepted (lines are always numbered). */
export const SHORT: Record<string, string> = {
  "-h": "help",
  "-F": "fixed",
  "-i": "ignore-case",
  "-w": "word",
  "-n": "line-number",
};

export interface CommandSpec {
  /** Positional arguments: required, then optional (`Infinity`: any number). */
  required: number;
  optional: number;
  usage: string;
  flags: readonly string[];
}

/** The command table: the one API of groot. */
export const COMMANDS: Record<string, CommandSpec> = {
  def: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot def <name> [<place>] [<name> [<place>] …] [--no-body] [--type] [--offset N]",
    // `--body` asks for the default: accepted, as agents bring it from `brief`.
    flags: ["no-body", "body", "type", "offset"],
  },
  impl: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot impl <name> [<place>] [<name> [<place>] …] [--offset N]",
    flags: ["offset"],
  },
  at: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot at <file>:<line> [<file>:<line> …] [--no-body]",
    flags: ["no-body"],
  },
  grep: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage:
      "groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]",
    // `--no-tests` asks for the default: accepted.
    flags: [
      "fixed",
      "ignore-case",
      "word",
      "line-number",
      "tests",
      "no-tests",
      "files",
      "limit",
      "offset",
    ],
  },
  refs: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage:
      "groot refs <name> [<place>] [<name> [<place>] …] [--offset N] [--limit N] [--tests | --snippets | --no-snippets] [--declaration]",
    flags: ["offset", "limit", "tests", "snippets", "no-snippets", "declaration"],
  },
  hover: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot hover <name> [<place>] [<name> [<place>] …]",
    flags: [],
  },
  brief: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot brief <name> [<place>] [<name> [<place>] …] [--body]",
    flags: ["body"],
  },
  outline: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot outline <file> [<file> …] [--depth N | --exports]",
    flags: ["depth", "exports"],
  },
  symbols: {
    required: 1,
    optional: 0,
    usage: "groot symbols <query> [--limit N]",
    flags: ["limit"],
  },
  check: {
    required: 1,
    optional: Number.POSITIVE_INFINITY,
    usage: "groot check <file> [<file> …] [--severity error|warning|all]",
    flags: ["severity"],
  },
  rename: {
    required: 2,
    optional: 1,
    usage: "groot rename <old> <new> [<place>] [--dry-run]",
    flags: ["dry-run"],
  },
  mv: { required: 2, optional: 0, usage: "groot mv <from> <to> [--dry-run]", flags: ["dry-run"] },
  status: { required: 0, optional: 0, usage: "groot status", flags: [] },
  instructions: { required: 0, optional: 0, usage: "groot instructions", flags: [] },
};

interface Parsed {
  positional: string[];
  flags: Map<string, number | string | true>;
  /** The short form a flag was given as (`-i`), by its long name. */
  shorts: Map<string, string>;
}

/**
 * Any argument that starts with `-` (longer than `-`) is a flag; unknown flags fail, so a typo
 * such as `--dryrun` never turns a dry run into a write.
 */
function parseArgv(argv: readonly string[]): Parsed | string {
  const positional: string[] = [];
  const flags = new Map<string, number | string | true>();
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
    const eq = a.indexOf("=");
    const typed = eq < 0 ? a : a.slice(0, eq);
    if (positional[0] === "grep" && FOREIGN_GREP_FLAGS.includes(typed))
      return foreignGrepFlag(typed);
    if (!a.startsWith("--")) return unknownFlag(a);
    const key = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const kind = Object.hasOwn(FLAGS, key) ? FLAGS[key] : undefined;
    if (kind === undefined) return unknownFlag(eq < 0 ? a : a.slice(0, eq));
    if (kind === "bool") {
      if (eq >= 0) return takesNoValue(key);
      flags.set(key, true);
      continue;
    }
    const raw = eq >= 0 ? a.slice(eq + 1) : argv[++i];
    if (typeof kind !== "string") {
      if (raw === undefined || !kind.includes(raw)) return needsWord(key, kind);
      flags.set(key, raw);
      continue;
    }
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

/** A `\|` whose backslash is not itself escaped (`\\|` is a literal backslash, then `|`). */
const ESCAPED_BAR = /(?<!\\)((?:\\\\)*)\\\|/g;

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

/** Commands that answer for one name: a second name is an error of its own. */
const ONE_TARGET = new Set(["rename"]);

/** A `file:line` argument; an optional `:column` (a stack-trace place) is dropped. */
const FILE_LINE = /^(.*?):(-?\d+)(?::\d+)?$/;

/**
 * An argument after a name is that name's place when it has a path separator or ends in
 * `:<line>` (or `:<line>:<col>`). Otherwise it is a name: a name never holds a `/` or a `:`,
 * while a dotted name may end like a file (`event.ts`). Only the text decides, never the disk,
 * so a command means the same in every folder.
 */
const isPlace = (arg: string) => arg.includes("/") || arg.includes("\\") || PLACE.test(arg);

/** The file of a place, or the argument itself. */
const fileOf = (place: string) => PLACE.exec(place)?.[1] ?? place;

/** The names of a reading command (`def`, `brief`, `refs`, `impl`, `hover`) with their files, or the argument that is a file without a name. */
function nameGroups(
  args: readonly string[],
): { name: string; where?: string }[] | { stray: string } {
  const groups: { name: string; where?: string }[] = [];
  for (const [i, a] of args.entries()) {
    const last = groups.at(-1);
    if (i === 0 || !isPlace(a)) groups.push({ name: a });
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
  /** What the answer may miss: a parse error above an asked line, or tests without ranges. */
  note?: string;
}

/**
 * `groot at`: for each `file:line`, the smallest symbol that holds the line, from the
 * server's document symbols. Lines inside the same symbol give one answer. A failed argument
 * is an error line; the others are still answered.
 */
async function atCommand(
  deps: ShellDeps,
  run: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>,
  args: readonly string[],
  noBody: boolean,
): Promise<ShellOutput> {
  const outlines = new Map<string, Promise<OutlineData | ShellOutput>>();
  const outlineOf = (abs: string) => {
    let p = outlines.get(abs);
    if (!p) {
      p = run("outline", { file: abs }).then((res): OutlineData | ShellOutput => {
        const data = res.data as OutlineData | undefined;
        return res.isError || !data ? print(res) : data;
      });
      outlines.set(abs, p);
    }
    return p;
  };
  const items: (ShellOutput | AtFound)[] = [];
  const byKey = new Map<string, AtFound>();
  const longLines = new Map<string, boolean>();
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
    // No symbols for a minified or bundled file (see `LONG_LINE_CHARS`).
    let long = longLines.get(abs);
    if (long === undefined) {
      long = hasLongLine((await deps.readText(abs)) ?? "");
      longLines.set(abs, long);
    }
    if (long) {
      items.push(fail(atLongLine(q(typed), LONG_LINE_CHARS)));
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
    // At or after a parse error of groot's own parse, the entries may be missing or moved.
    const note =
      data.errorLine !== undefined && line >= data.errorLine
        ? parseErrorNote(data.errorLine)
        : data.testsNote;
    if (!found) {
      const top = atTopLevel(q(typed), line, data.lines[line - 1] ?? "");
      items.push(answer(note ? `${top}\n${note}` : top));
      continue;
    }
    const { symbol, parent } = found;
    const key = `${data.path}\0${symbol.startLine}\0${symbol.line}\0${symbol.name}`;
    const seen = byKey.get(key);
    if (seen) {
      if (!seen.lines.includes(line)) seen.lines.push(line);
      seen.lines.sort((a, b) => a - b);
      if (note) seen.note = note;
      continue;
    }
    const item: AtFound = {
      key,
      file: q(typed),
      lines: [line],
      data,
      symbol,
      parent,
      ...(note ? { note } : {}),
    };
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
          // Over the body cap: windows around the asked lines, not a cut that may hide them.
          ...(body && bodyIsCut(body.startLine, body.endLine)
            ? { windows: atWindows(symbol, it.lines) }
            : {}),
          nameLine: data.lines[symbol.line - 1] ?? "",
          ...(it.note ? { note: it.note } : {}),
        }),
      );
    }),
  );
}

/**
 * `groot outline` of one or more files: one section each, in order, with one budget of entry
 * lines over all of them. A folder is an error with a hint to pass its files. Files after the
 * budget are not asked; one last line names where they start.
 */
async function outlineCommand(
  deps: ShellDeps,
  run: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>,
  paths: readonly string[],
  depth: number | undefined,
  exports: boolean,
): Promise<ShellOutput> {
  const several = paths.length > 1;
  const sections: string[] = [];
  const errors: string[] = [];
  let left = OUTLINE_MAX_LINES;
  let noExports = 0;
  for (const [i, typed] of paths.entries()) {
    const abs = resolve(deps.cwd, typed);
    if (!(await deps.exists(abs))) {
      errors.push(fileNotFound(q(typed)));
      continue;
    }
    if (deps.isFile && !(await deps.isFile(abs))) {
      errors.push(outlineFolder(q(typed)));
      continue;
    }
    const res = await run("outline", {
      file: abs,
      ...(depth ? { depth } : several && !exports ? { depth: 1 } : {}),
      ...(exports ? { exports } : {}),
    });
    if (res.isError) {
      errors.push(res.text.trim() || "error");
      continue;
    }
    const data = res.data as OutlineData | undefined;
    // A file with exports groot does not read keeps its section, which says so.
    if (several && exports && data?.exports === 0 && !data.exportsUnread) {
      noExports++;
      continue;
    }
    const entries = data?.entries ?? res.text.split("\n").length;
    // The first file is always shown; a later one only when it fits whole.
    if (sections.length > 0 && entries > left) {
      sections.push(outlineRest(paths.length - i, q(typed)));
      break;
    }
    left -= entries;
    sections.push(res.text.trimEnd());
  }
  if (noExports > 0) sections.push(filesWithoutExports(noExports));
  const stdout = sections.length > 0 ? `${sections.join("\n\n")}\n` : "";
  return { stdout, stderr: errors.join("\n"), code: errors.length > 0 ? 1 : 0 };
}

/**
 * Runs a command that writes: alone in the root, from before it looks up the name, so it never
 * plans on a half-written tree. A signal cancels it before its write and lets a write end.
 */
async function writing(
  deps: ShellDeps,
  root: string,
  command: WriteCommand,
  work: (opts: Pick<RunOptions, "signal" | "beforeWrite">) => Promise<ShellOutput>,
): Promise<ShellOutput> {
  const cancel = new AbortController();
  const { signal } = cancel;
  let exitCode: number | undefined;
  deps.onSignal?.((code) => {
    exitCode ??= code;
    cancel.abort();
  });
  const interrupted = () => ({
    stdout: "",
    stderr: writeInterrupted(command),
    code: exitCode ?? 1,
  });
  const got = await deps.writeLock?.({ root, command, signal });
  if (got && "cancelled" in got) return interrupted();
  if (got && "busy" in got) return fail(writeBusy(command, got.busy));
  const lock = got?.lock;
  let writes = false;
  let out: ShellOutput;
  try {
    out = await work({
      signal,
      beforeWrite: async (temps) => {
        writes = (await lock?.beforeWrite(temps)) ?? true;
        return writes;
      },
    });
  } finally {
    await lock?.release();
  }
  if (exitCode !== undefined) out = writes ? { ...out, code: exitCode } : interrupted();
  const failed = out.stdout === "";
  const notes = [
    ...(lock?.leftovers ? [leftoversNote(lock.leftovers)] : []),
    ...(lock?.missing !== undefined && !failed ? [noLockNote(lock.missing)] : []),
  ];
  if (notes.length === 0) return out;
  return failed
    ? { ...out, stderr: [out.stderr, ...notes].join("\n") }
    : { ...out, stdout: `${out.stdout}${notes.join("\n")}\n` };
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
  for (const [a, b] of [
    ["snippets", "no-snippets"],
    ["body", "no-body"],
    ["tests", "no-tests"],
    ["exports", "depth"],
    // The answer of `refs --tests` has its own form.
    ["tests", "snippets"],
    ["tests", "declaration"],
  ] as const)
    if (p.flags.has(a) && p.flags.has(b)) return fail(notBoth(a, b));
  if (cmd === "instructions") return answer(renderInstructions());

  const { root, project } = await findRoot(deps);
  /** For the answers that may miss uses in the rest of the project, and for a name not found. */
  const rootNote =
    project === undefined
      ? undefined
      : partOfProject(fromCwd(deps.cwd, project).replace(/\/$/, ""));
  const wholeProject = rootNote === undefined ? [] : [rootNote];
  /** Set by `write` for the calls of a command that writes. */
  let writeOpts: Pick<RunOptions, "signal" | "beforeWrite"> = {};
  const write = (command: WriteCommand, work: () => Promise<ShellOutput>) =>
    p.flags.has("dry-run")
      ? work()
      : writing(deps, root, command, (opts) => {
          writeOpts = opts;
          return work();
        });
  /** A core call: paths are printed from the working directory. */
  const call = (tool: string, args: Record<string, unknown>) =>
    deps.core.run(tool, args, { root, cwd: deps.cwd, ...writeOpts });
  const run = async (tool: string, args: Record<string, unknown>) => print(await call(tool, args));
  /** A path argument, checked before the call so that the error names it as typed. */
  const file = async (typed: string): Promise<string | ShellOutput> => {
    const abs = resolve(deps.cwd, typed);
    return (await deps.exists(abs)) ? abs : fail(fileNotFound(typed));
  };
  const isFile = (path: string) => (deps.isFile ?? deps.exists)(path);
  const flags = flagText(p);
  const num = (k: string) => {
    const v = p.flags.get(k);
    return typeof v === "number" ? v : undefined;
  };
  const offset = num("offset");

  /**
   * A place the agent gave, in a linked worktree: the main checkout's copy of its file when the
   * name search left one out (see `SymbolSearch.twins`). A plain checkout only reads `.git`.
   */
  const placeTwin = async (r: Resolver, t: Target): Promise<Target> => {
    if (t.twin !== undefined || (await mainCheckout(root, deps)) === undefined) return t;
    const found = await symbolsNamed(r);
    return "entries" in found ? withTwin(found, t) : t;
  };
  /**
   * A type and a value of one name: the answer for each, with its place, as for two names in one
   * call. An answer that is the same for both is printed once.
   */
  const answerHalves = async (
    name: string,
    target: Target,
    halves: Halves,
    answerAt: (t: Target) => Promise<ShellOutput>,
  ): Promise<ShellOutput> => {
    const answers: { places: string[]; out: ShellOutput }[] = [];
    for (const { line, column } of halves) {
      const out = await answerAt({ ...target, line, column });
      const place = `${fromCwd(deps.cwd, target.file)}:${line}:${column}`;
      const same = answers.find((a) => a.out.stdout === out.stdout && a.out.stderr === out.stderr);
      if (same) same.places.push(place);
      else answers.push({ places: [place], out });
    }
    return combine(
      answers.map(({ places, out }) =>
        // The header of `brief` has the place.
        cmd === "brief" || out.code !== 0
          ? out
          : { ...out, stdout: `${namePlace(name, places.join(", "))}\n${out.stdout}` },
      ),
    );
  };
  const named = async (
    name: string,
    where: string | undefined,
    answerAt: (t: Target) => Promise<ShellOutput>,
    fileHint = false,
    twins = false,
  ) => {
    const command = (place: string) => `groot ${cmd} ${q(name)} ${place}${flags}`;
    const declarationFirst = cmd !== "impl";
    const perHalf = PER_HALF.has(cmd);
    const r: Resolver = {
      deps,
      root,
      name,
      command,
      run: call,
      fileHint,
      declarationFirst,
      perHalf,
      rootNote,
    };
    const found = await resolveName(r, where);
    if ("out" in found) return found.out;
    const target = twins && where !== undefined ? await placeTwin(r, found.target) : found.target;
    const out =
      perHalf && target.halves
        ? await answerHalves(name, target, target.halves, answerAt)
        : await answerAt(target);
    if (out.code !== 0) return out;
    const { members } = target;
    return withNotes(out, [
      ...(members ? [membersNote(r, members)] : []),
      ...(LOOKUP_ONLY.has(cmd) ? (found.notes ?? []) : []),
    ]);
  };
  /**
   * A reading command with several names (`def`, `brief`, `refs`, `impl`, `hover`): each name
   * and its place gets the answer of `answerAt`, in order, joined by `combine`.
   */
  const reading = async (
    answerAt: (g: { name: string; where?: string }, t: Target) => Promise<ShellOutput>,
    twins = false,
  ): Promise<ShellOutput> => {
    const groups = nameGroups(rest);
    if ("stray" in groups) return fail(fileWithoutName(q(groups.stray), spec.usage));
    if (offset !== undefined && groups.length > 1) return fail(offsetWithSeveralNames(cmd));
    const outs: ShellOutput[] = [];
    // One after another: one core, so one language server start for every name.
    for (const g of groups)
      outs.push(await named(g.name, g.where, (t) => answerAt(g, t), true, twins));
    return LOOKUP_ONLY.has(cmd) ? combine(outs) : withNotes(combine(outs), wholeProject);
  };
  /** A core call at the target found for `name`. */
  const near = (tool: string, name: string, t: Target, args: Record<string, unknown>) =>
    run(tool, { ...at(t, lastSegment(name)), ...args });

  // A second name for a one-target command: the agent meant two calls, not a file.
  const placeArg = rest[2];
  if (
    ONE_TARGET.has(cmd) &&
    placeArg !== undefined &&
    !isPlace(placeArg) &&
    !(await deps.exists(resolve(deps.cwd, placeArg)))
  )
    return fail(oneNameOnly(cmd, placeArg));

  switch (cmd) {
    case "refs": {
      const limit = num("limit");
      const snippets = p.flags.has("snippets") ? true : p.flags.has("no-snippets") ? false : null;
      const args = {
        ...(offset ? { offset } : {}),
        ...(limit ? { limit } : {}),
        ...(snippets === null ? {} : { snippets }),
        ...(p.flags.has("declaration") ? { includeDeclaration: true } : {}),
        ...(p.flags.has("tests") ? { tests: true } : {}),
      };
      return reading(
        (g, t) =>
          near("refs", g.name, t, {
            ...args,
            ...(t.twin !== undefined ? { twin: t.twin } : {}),
          }),
        true,
      );
    }
    case "impl":
      return reading((g, t) =>
        near("def", g.name, t, {
          kind: "implementation",
          ...(offset ? { offset } : {}),
        }),
      );
    case "hover":
      return reading(async (g, t) => {
        // A place the agent gave: the extra servers are asked too (they have no name search).
        if (g.where !== undefined) return near("hover", g.name, t, { extra: true });
        // Found by name: the answer says where, as `def --no-body` does.
        const out = await near("hover", g.name, t, {});
        if (out.code !== 0 || t.halves) return out;
        const where = `${fromCwd(deps.cwd, t.file)}:${t.line}${t.column === undefined ? "" : `:${t.column}`}`;
        return { ...out, stdout: `${namePlace(g.name, where)}\n${out.stdout}` };
      });
    case "brief": {
      const body = p.flags.has("body");
      return reading(
        (g, t) =>
          near("brief", g.name, t, {
            body,
            ...(t.twin !== undefined ? { twin: t.twin } : {}),
          }),
        true,
      );
    }
    case "def": {
      const body = !p.flags.has("no-body");
      const kind = p.flags.has("type") ? { kind: "type" } : {};
      return reading((g, t) =>
        near("def", g.name, t, {
          body,
          ...kind,
          ...(offset ? { offset } : {}),
          // A place the agent gave: the extra servers are asked too (no name search).
          ...(g.where === undefined || p.flags.has("type") ? {} : { extra: true }),
        }),
      );
    }
    case "at":
      return atCommand(deps, call, rest, p.flags.has("no-body"));
    case "grep": {
      const [pattern, ...paths] = rest as [string, ...string[]];
      // A hint, not a rewrite: `\|\|` is a search for a literal `||`.
      const bars = pattern.replace(ESCAPED_BAR, "$1|");
      const alternation =
        !p.flags.has("fixed") && bars !== pattern
          ? `groot grep ${q(bars)}${paths.map((x) => ` ${q(x)}`).join("")}${flags}`
          : undefined;
      const given = await Promise.all(paths.map((x) => isFile(resolve(deps.cwd, x))));
      // A file is searched wherever it is; a missing one is an error of `grepCommand`.
      const there = [];
      for (const [i, x] of paths.entries())
        if (!given[i] && (await deps.exists(resolve(deps.cwd, x)))) there.push(x);
      const elsewhere = await pathElsewhere(
        deps,
        root,
        there,
        (own) => `groot grep ${q(pattern)} ${own.join(" ")}${flags}`,
      );
      if (elsewhere) return fail(elsewhere);
      return grepCommand(deps, root, pattern, paths, {
        alternation,
        fixed: p.flags.has("fixed"),
        ignoreCase: p.flags.has("ignore-case"),
        word: p.flags.has("word"),
        tests: p.flags.has("tests"),
        files: p.flags.has("files"),
        limit: num("limit"),
        offset,
      });
    }
    case "outline":
      return outlineCommand(deps, call, rest, num("depth"), p.flags.has("exports"));
    case "symbols": {
      const limit = num("limit");
      return run("symbols", { query: rest[0], ...(limit ? { limit } : {}) });
    }
    case "check": {
      const severity = p.flags.get("severity");
      const res = await call("check", {
        files: rest.map((f) => resolve(deps.cwd, f)),
        ...(typeof severity === "string" ? { severity } : {}),
      });
      const data = res.data as DiagnosticsData | undefined;
      if (!data) return print(res);
      // A failed file goes to stderr, as a failed target of `def`; 1 wins over 3.
      const stdout = res.isError ? "" : answer(res.text).stdout;
      const failures = data.failures;
      if (failures.length > 0) return { stdout, stderr: failures.join("\n"), code: 1 };
      return { stdout, stderr: "", code: data.errors > 0 ? CHECK_ERRORS_EXIT : 0 };
    }
    case "rename": {
      const [from, to, where] = rest as [string, string, string | undefined];
      const command = (place: string) => `groot rename ${q(from)} ${q(to)} ${place}${flags}`;
      const resolver: Resolver = { deps, root, name: from, command, rootNote, run: call };
      if (where !== undefined && (await deps.exists(resolve(deps.cwd, fileOf(where))))) {
        const elsewhere = await pathElsewhere(deps, root, [where], ([own]) => command(own ?? ""));
        if (elsewhere) return fail(elsewhere);
      }
      return write("rename", async () => {
        const r = await resolveName(resolver, where);
        if ("out" in r) return r.out;
        const target = where === undefined ? r.target : await placeTwin(resolver, r.target);
        if (target.twin !== undefined)
          return fail(renameMissesTwin(q(fromCwd(deps.cwd, target.twin))));
        const out = await run("rename", {
          ...at(target, lastSegment(from)),
          newName: to,
          dryRun: p.flags.has("dry-run"),
        });
        return withNotes(out, wholeProject);
      });
    }
    case "status":
      return run("status", {});
    case "mv": {
      const [from, to] = rest as [string, string];
      // A missing file is an error of the write: another command may be about to put it there.
      if (await deps.exists(resolve(deps.cwd, from))) {
        const elsewhere = await pathElsewhere(
          deps,
          root,
          [from, to],
          (own) => `groot mv ${own.join(" ")}${flags}`,
          { together: true },
        );
        if (elsewhere) return fail(elsewhere);
      }
      return write("mv", async () => {
        const f = await file(from);
        if (typeof f !== "string") return f;
        const asked = resolve(deps.cwd, to);
        const folder =
          /(?:^|\/)\.{0,2}$/.test(to) || ((await deps.exists(asked)) && !(await isFile(asked)));
        const out = await run("mv", {
          file: f,
          // Into a folder, as `mv` of the shell; also into one that is not there yet (`src/new/`).
          newPath: folder && to.trim() !== "" ? join(asked, basename(f)) : asked,
          dryRun: p.flags.has("dry-run"),
        });
        return withNotes(out, wholeProject);
      });
    }
  }
  return fail(unknownCommand(cmd));
}
