import { dirname, join, relative, resolve } from "../core/paths";
import type { ToolCore, ToolResult } from "../core/tool-core";

/** What one shell call prints, and its exit code. */
export interface ShellOutput {
  stdout: string;
  stderr: string;
  code: number;
}

export interface ShellDeps {
  core: Pick<ToolCore, "run">;
  /** The working directory of the call. */
  cwd: string;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string | undefined>;
}

/** Exit code when a name matches several symbols: the candidates are on stdout. */
export const AMBIGUOUS_EXIT = 2;

export const HELP = `groot: code navigation for agents, backed by real language servers.
Give a symbol NAME; add file or file:line only when groot lists several matches.

  groot refs <name> [file[:line]]       every use, with its enclosing function
    groot refs mergePath
  groot def <name> [file[:line]] [--no-body]   definition with its source
    groot def Hono src/hono.ts
  groot outline <file> [--depth N]      what a file holds (depth 1: top level)
    groot outline src/context.ts --depth 1
  groot symbols <query> [--limit N]     find symbols by name, no file needed
    groot symbols Router
  groot rename <old> <new> [file[:line]] [--dry-run]   rename everywhere, writes files
    groot rename mergePath joinPaths --dry-run

Several matches: groot prints one ready command per match and exits 2.
Use it instead of rg/cat when you know a symbol name: fewer tokens, no false hits.`;

interface Parsed {
  positional: string[];
  flags: Map<string, string | true>;
}

const VALUE_FLAGS = new Set(["depth", "limit"]);
// Unknown flags fail: a typo such as `--dryrun` must not turn a dry run into a write.
const BOOL_FLAGS = new Set(["help", "no-body", "dry-run"]);

function parseArgv(argv: readonly string[]): Parsed | string {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2) as [string, string | undefined];
      if (VALUE_FLAGS.has(k)) {
        const value = v ?? argv[++i];
        if (value === undefined) return `--${k} needs a value`;
        flags.set(k, value);
      } else if (BOOL_FLAGS.has(k) && v === undefined) flags.set(k, true);
      else return `unknown flag "${a}"; run groot --help`;
    } else if (a === "-h") flags.set("help", true);
    else positional.push(a);
  }
  return { positional, flags };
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

interface Target {
  file: string;
  line: number;
}

interface Candidate {
  name: string;
  path: string;
  line: number;
}

const fail = (stderr: string, code = 1): ShellOutput => ({ stdout: "", stderr, code });

/** Lines of `lsp_workspace_symbol` output: `name  label  path:line`. */
function parseSymbols(text: string): Candidate[] {
  const out: Candidate[] = [];
  for (const line of text.split("\n")) {
    const m = /^(\S+) {2}.+? {2}(.+):(\d+)$/.exec(line);
    if (m) out.push({ name: m[1] as string, path: m[2] as string, line: Number(m[3]) });
  }
  return out;
}

/** True when a symbol entry is exactly `name` (`Class.method` input matches the full name). */
function sameName(entry: string, name: string): boolean {
  return entry === name || entry.endsWith(`.${name}`);
}

const lastSegment = (name: string) => name.slice(name.lastIndexOf(".") + 1);

function wordLine(text: string, word: string): number | undefined {
  const re = new RegExp(`(^|[^\\w$])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w$])`);
  const lines = text.split("\n");
  const i = lines.findIndex((l) => re.test(l));
  return i < 0 ? undefined : i + 1;
}

type Resolved = { target: Target } | { out: ShellOutput };

/**
 * Finds the place of `name`: the given `file:line`, the symbol's line in the given file, or the
 * one workspace symbol with that exact name. Several matches give ready commands to pick from.
 */
async function resolveName(
  deps: ShellDeps,
  root: string,
  name: string,
  where: string | undefined,
  retry: (place: string) => string,
): Promise<Resolved> {
  const symbol = lastSegment(name);
  if (where !== undefined) {
    const m = /^(.*?):(\d+)$/.exec(where);
    const file = resolve(deps.cwd, m ? (m[1] as string) : where);
    if (m) return { target: { file, line: Number(m[2]) } };
    const listed = await symbolsNamed(deps, root, name);
    const inFile = listed.ok ? listed.list.filter((c) => resolve(root, c.path) === file) : [];
    if (inFile[0]) return { target: { file, line: inFile[0].line } };
    const text = await deps.readText(file);
    if (text === undefined) return { out: fail(`no such file: ${where}`) };
    const line = wordLine(text, symbol);
    if (line === undefined) return { out: fail(`"${symbol}" is not in ${where}`) };
    return { target: { file, line } };
  }
  const listed = await symbolsNamed(deps, root, name);
  if (!listed.ok) return { out: fail(listed.error) };
  const exact = listed.list;
  if (exact.length === 0)
    return {
      out: fail(`no symbol named "${name}"; try: groot symbols ${symbol}, or give file:line`),
    };
  // Overloads and merged declarations: one name in one file is one symbol.
  const groups = new Set(exact.map((c) => `${c.name}\0${c.path}`));
  const first = exact[0] as Candidate;
  if (groups.size === 1) return { target: { file: resolve(root, first.path), line: first.line } };
  const cwdRel = (p: string) => {
    const abs = resolve(root, p);
    const rel = relative(deps.cwd, abs);
    return rel === abs ? abs : rel;
  };
  const lines = exact.map((c) => `${retry(`${cwdRel(c.path)}:${c.line}`)}   # ${c.name}`);
  return {
    out: {
      stdout: `${exact.length} symbols named "${name}"; run one:\n${lines.join("\n")}\n`,
      stderr: "",
      code: AMBIGUOUS_EXIT,
    },
  };
}

async function symbolsNamed(
  deps: ShellDeps,
  root: string,
  name: string,
): Promise<{ ok: true; list: Candidate[] } | { ok: false; error: string }> {
  const res = await deps.core.run(
    "lsp_workspace_symbol",
    { query: lastSegment(name), limit: 100 },
    { root },
  );
  if (res.isError) return { ok: false, error: res.text };
  return { ok: true, list: parseSymbols(res.text).filter((c) => sameName(c.name, name)) };
}

function print(res: ToolResult): ShellOutput {
  if (res.isError) return fail(res.text.split("\n")[0] ?? "error");
  return { stdout: res.text.endsWith("\n") ? res.text : `${res.text}\n`, stderr: "", code: 0 };
}

function intFlag(p: Parsed, name: string): number | undefined | string {
  const v = p.flags.get(name);
  if (v === undefined) return undefined;
  const n = Number(v);
  return typeof v === "string" && Number.isInteger(n) && n > 0
    ? n
    : `--${name} needs a positive integer`;
}

/** Runs one shell command. Never throws. */
export async function runShell(deps: ShellDeps, argv: readonly string[]): Promise<ShellOutput> {
  const p = parseArgv(argv);
  if (typeof p === "string") return fail(p);
  const [cmd, ...rest] = p.positional;
  if (cmd === undefined || cmd === "help" || p.flags.has("help"))
    return {
      stdout: `${HELP}\n`,
      stderr: "",
      code: cmd === undefined && !p.flags.has("help") ? 1 : 0,
    };
  const root = await findRoot(deps);
  const opts = { root };

  switch (cmd) {
    case "refs":
    case "def": {
      const [name, where] = rest;
      if (!name) return fail(`usage: groot ${cmd} <name> [file[:line]]`);
      const extra = cmd === "def" && p.flags.has("no-body") ? " --no-body" : "";
      const r = await resolveName(
        deps,
        root,
        name,
        where,
        (at) => `groot ${cmd} ${name} ${at}${extra}`,
      );
      if ("out" in r) return r.out;
      const base = { file: r.target.file, line: r.target.line, symbol: lastSegment(name) };
      if (cmd === "refs") return print(await deps.core.run("lsp_references", base, opts));
      return print(
        await deps.core.run("lsp_definition", { ...base, body: !p.flags.has("no-body") }, opts),
      );
    }
    case "outline": {
      const [file] = rest;
      if (!file) return fail("usage: groot outline <file> [--depth N]");
      const depth = intFlag(p, "depth");
      if (typeof depth === "string") return fail(depth);
      return print(
        await deps.core.run(
          "outline",
          { file: resolve(deps.cwd, file), ...(depth ? { depth } : {}) },
          opts,
        ),
      );
    }
    case "symbols": {
      const [query] = rest;
      if (!query) return fail("usage: groot symbols <query> [--limit N]");
      const limit = intFlag(p, "limit");
      if (typeof limit === "string") return fail(limit);
      return print(
        await deps.core.run("lsp_workspace_symbol", { query, ...(limit ? { limit } : {}) }, opts),
      );
    }
    case "rename": {
      const [from, to, where] = rest;
      if (!from || !to) return fail("usage: groot rename <old> <new> [file[:line]] [--dry-run]");
      const dry = p.flags.has("dry-run");
      const r = await resolveName(
        deps,
        root,
        from,
        where,
        (at) => `groot rename ${from} ${to} ${at}${dry ? " --dry-run" : ""}`,
      );
      if ("out" in r) return r.out;
      return print(
        await deps.core.run(
          "lsp_rename",
          { ...r.target, symbol: lastSegment(from), newName: to, dryRun: dry },
          opts,
        ),
      );
    }
    default:
      return fail(`unknown command "${cmd}"; run groot --help`);
  }
}
