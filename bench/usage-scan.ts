// Scans local Claude Code session transcripts and prints COUNTS of how agents work and whether they
// call groot. Local and read-only; prints no transcript content, prompts or file paths.
// Usage: bun bench/usage-scan.ts [--root <dir>] [--project <text>]... [--since <ISO>]
//        [--until <ISO>] [--names] [--json]
// `--project groot` and `--project groot-mcp` select the folders that end in `-groot` or
// `-groot-mcp`; any other text selects the folders whose name contains it.
// Not shipped.
import { createReadStream, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import {
  answerFiles,
  type CallRec,
  defResultFiles,
  type FollowStats,
  findLists,
  followUps,
  grootFiles,
  type Item,
  mergeNav,
  type NavCount,
  navKind,
  navShares,
  newFollowStats,
  newNav,
  quantile,
  slot,
} from "./usage-scan-calls";

// ---------- pure classifiers ----------

export interface Segment {
  sep: string; // separator before this segment: "" (first), "&&", "||", ";", "|", "&", "\n"
  words: string[];
  raw: string;
}

// A heredoc with its body: the body is text, not commands.
// Only the delimiter and the body go; the rest of the opening line (`| groot def x`) stays.
const HEREDOC = /<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g;

// Splits a shell command on unquoted separators and unquotes the words. Not a full parser.
export function splitCommand(command: string): Segment[] {
  const cmd = command.replace(HEREDOC, "$3");
  const segs: Segment[] = [];
  let words: string[] = [];
  let cur = "";
  let has = false;
  let raw = "";
  let sep = "";
  let quote = "";
  const endWord = () => {
    if (has) words.push(cur);
    cur = "";
    has = false;
  };
  const endSeg = (next: string) => {
    endWord();
    if (words.length > 0) segs.push({ sep, words, raw: raw.trim() });
    words = [];
    raw = "";
    sep = next;
  };
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i] as string;
    if (quote) {
      raw += ch;
      if (ch === quote) quote = "";
      else if (quote === '"' && ch === "\\" && cmd[i + 1] === '"') {
        cur += '"';
        raw += '"';
        i++;
      } else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
      raw += ch;
      continue;
    }
    if (ch === "\\" && cmd[i + 1] === "\n") {
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < cmd.length) {
      cur += ch + cmd[i + 1];
      has = true;
      raw += ch + cmd[i + 1];
      i++;
      continue;
    }
    const two = cmd.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      endSeg(two);
      i++;
    } else if (ch === ";" || ch === "|" || ch === "\n" || (ch === "&" && cmd[i - 1] !== ">")) {
      endSeg(ch);
    } else if (ch === " " || ch === "\t") {
      endWord();
      raw += ch;
    } else {
      cur += ch;
      has = true;
      raw += ch;
    }
  }
  endSeg("");
  return segs;
}

const WRAPPERS = new Set(["time", "command", "exec", "!", "do", "then", "else", "{", "("]);

// Drops leading `VAR=x` words and a few wrappers.
function head(words: string[]): string[] {
  let i = 0;
  while (
    i < words.length &&
    (/^[A-Za-z_]\w*=/.test(words[i] as string) || WRAPPERS.has(words[i] as string))
  )
    i++;
  return words.slice(i);
}

// Drops redirections (`2>&1`, `> file`, `< file`) from the words of one command.
function dropRedirs(words: string[]): string[] {
  const out: string[] = [];
  let skip = false;
  for (const x of words) {
    if (skip) {
      skip = false;
      continue;
    }
    // A word like `<Button` is a search pattern, not a redirection: only `<` alone is one.
    if (/^\d*(>>?|<)$/.test(x)) {
      skip = true;
      continue;
    }
    if (/^\d*>>?(?!=)\S/.test(x) || /^&>/.test(x)) continue;
    out.push(x);
  }
  return out;
}

// Every command of the shell table (a test compares the two), plus `map`, which only old logs have.
export const GROOT_COMMANDS = [
  "def",
  "impl",
  "at",
  "grep",
  "refs",
  "hover",
  "brief",
  "outline",
  "symbols",
  "check",
  "rename",
  "mv",
  "status",
  "instructions",
  "map",
];

export interface GrootSegment {
  at: number; // index of the segment in the command
  cmd: string;
  args: string[];
  piped: boolean; // the next part is `| head`, `| tail`, `| rg` or `| grep`
  devnull: boolean; // `2>/dev/null`
}

const OUTPUT_FILTERS = new Set(["head", "tail", "rg", "grep"]);

// `groot <command>` at the start of a segment (after `cd … &&`, `;`, `|`, env vars).
export function grootSegments(cmd: string): GrootSegment[] {
  const out: GrootSegment[] = [];
  const segs = splitCommand(cmd);
  segs.forEach((s, i) => {
    const w = dropRedirs(head(s.words));
    const name = w[0]?.split("/").pop();
    if (name !== "groot" || !GROOT_COMMANDS.includes(w[1] as string)) return;
    const next = segs[i + 1];
    out.push({
      at: i,
      cmd: w[1] as string,
      args: w.slice(2),
      piped: next?.sep === "|" && OUTPUT_FILTERS.has(dropRedirs(head(next.words))[0] as string),
      devnull: s.raw.includes("2>/dev/null"),
    });
  });
  return out;
}

export const grootShellCommands = (cmd: string): string[] => grootSegments(cmd).map((s) => s.cmd);

const FLAGS_WITH_ARG = new Set([
  "-g",
  "-t",
  "-T",
  "-A",
  "-B",
  "-C",
  "-m",
  "-j",
  "-f",
  "--glob",
  "--type",
  "--type-not",
  "--include",
  "--exclude",
  "--max-count",
  "--context",
  "--max-depth",
  "--exclude-dir",
  "--iglob",
]);

export interface ShellSearch {
  pattern: string;
  noncode: boolean; // aimed at docs, config or data files, not at code
  bareFolder: boolean; // one bare identifier over a folder or no path: the uses of a symbol by hand
}

const NONCODE_EXT = new Set([
  "md",
  "json",
  "yaml",
  "yml",
  "txt",
  "toml",
  "diff",
  "patch",
  "output",
  "log",
  "lock",
  "sql",
  "css",
  "html",
  "plist",
  "sh",
  "csv",
  "xml",
  "svg",
]);
const NONCODE_DIR = /(^|\/)(docs?|\.claude|node_modules)(\/|$)/;
const GLOB_FLAGS = new Set(["-g", "--glob", "-t", "--type", "--include", "--iglob"]);

// `rg`/`grep`/`git grep` searches. Segments after a pipe are output filters: skipped.
export function shellSearches(cmd: string): ShellSearch[] {
  const out: ShellSearch[] = [];
  for (const s of splitCommand(cmd)) {
    if (s.sep === "|") continue;
    let w = dropRedirs(head(s.words));
    if (w[0] === "git" && w[1] === "grep") w = w.slice(1);
    else if (w[0] !== "rg" && w[0] !== "grep") continue;
    if (w.includes("--files")) continue;
    let pat: string | undefined;
    const paths: string[] = [];
    const globs: string[] = [];
    let dashes = false;
    for (let i = 1; i < w.length; i++) {
      const x = w[i] as string;
      if (!dashes && x === "--") dashes = true;
      else if (!dashes && (x === "-e" || x === "--regexp")) {
        pat ??= w[i + 1];
        i++;
      } else if (!dashes && FLAGS_WITH_ARG.has(x)) {
        if (GLOB_FLAGS.has(x) && w[i + 1] !== undefined) globs.push(w[i + 1] as string);
        i++;
      } else if (!dashes && /^--(glob|include|type)=/.test(x))
        globs.push(x.slice(x.indexOf("=") + 1));
      else if (!dashes && /^-t\w+$/.test(x)) globs.push(x.slice(2));
      else if (!dashes && x.startsWith("-")) continue;
      else if (pat === undefined) pat = x;
      else paths.push(x);
    }
    if (pat === undefined) continue;
    const pos = globs.filter((g) => !g.startsWith("!"));
    const exts = paths.map(extOf);
    const tsjs =
      (paths.length > 0 && exts.every((e) => TSJS_EXT.has(e))) ||
      pos.some((g) => /\b(tsx?|jsx?|js|ts)\b/.test(g));
    const docs =
      (paths.length > 0 &&
        paths.every((p, k) => NONCODE_EXT.has(exts[k] as string) || NONCODE_DIR.test(p))) ||
      (pos.length > 0 && pos.every((g) => /\b(md|json|yaml|yml|txt)\b/.test(g)));
    const folders = paths.length === 0 || paths.every((p) => extOf(p) === "");
    out.push({
      pattern: pat,
      noncode: !tsjs && docs,
      bareFolder: !docs && folders && /^[A-Za-z_$][\w$]*$/.test(pat),
    });
  }
  return out;
}

// Patterns of `rg`/`grep`/`git grep` searches.
export const shellSearchPatterns = (cmd: string): string[] =>
  shellSearches(cmd).map((x) => x.pattern);

// One identifier or several joined with `|`: camelCase, snake_case or Capitalized, 4+ characters.
export function isSymbolPattern(pat: string): boolean {
  const alts = pat.split(/\\?\|/).filter((a) => a !== "");
  if (alts.length === 0) return false;
  return alts.every((a) => {
    const id = a
      .replace(/\\[bB<>]/g, "")
      .replace(/^\^|\$$/g, "")
      .replace(/\\?[()]/g, "");
    return /^[A-Za-z_][A-Za-z0-9_]{3,}$/.test(id) && (/[a-z][A-Z]|_/.test(id) || /^[A-Z]/.test(id));
  });
}

export const CODE_EXT = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "vue",
  "py",
  "java",
  "go",
  "rs",
  "kt",
  "cs",
  "sql",
]);
const TSJS_EXT = new Set(["ts", "tsx", "js", "jsx", "mjs", "vue"]);

const extOf = (p: string): string => {
  const m = /\.([A-Za-z0-9]+)$/.exec(p);
  return m ? (m[1] as string).toLowerCase() : "";
};

export const isCodeFile = (p: string): boolean => CODE_EXT.has(extOf(p));
export const isTsJsFile = (p: string): boolean => TSJS_EXT.has(extOf(p));

// A shell command shows a code file with cat / sed -n / head / nl. `whole` is cat or nl.
export function shellCodeRead(cmd: string): { whole: boolean } | null {
  let found: { whole: boolean } | null = null;
  for (const s of splitCommand(cmd)) {
    if (s.sep === "|") continue;
    const w = head(s.words);
    const name = w[0];
    if (name !== "cat" && name !== "nl" && name !== "head" && !(name === "sed" && w.includes("-n")))
      continue;
    if (w.some((x) => /^(\d?>>?|<<)/.test(x))) continue;
    const args = w.slice(1).filter((x) => !x.startsWith("-") && !/^\d+$/.test(x));
    const files = name === "sed" ? args.slice(1) : args;
    if (files.some(isCodeFile)) {
      found = { whole: name === "cat" || name === "nl" };
      break;
    }
  }
  return found;
}

const READERS = new Set(["cat", "nl", "head", "tail", "bat", "less"]);

/** A `sed -n` script that prints from line 1: `1,400p`. */
const SED_FROM_TOP = /^1(?:,\d+)?p$/;
const WHOLE_READERS = new Set(["cat", "nl", "bat", "less"]);

// Shell reads of TS/JS files: `cat`, `nl`, `head`, `tail`, `sed -n`, with the files they name.
// `whole`: the file from its first line (`cat`, `nl`, `sed -n 1,Np`); else a part of it.
export function shellTsJsReads(cmd: string): { at: number; files: string[]; whole: boolean }[] {
  const out: { at: number; files: string[]; whole: boolean }[] = [];
  const segs = splitCommand(cmd);
  segs.forEach((s, at) => {
    if (s.sep === "|") return;
    const w = dropRedirs(head(s.words));
    const name = w[0] as string;
    const sed = name === "sed" && w.slice(1).some((x) => /^-[a-zA-Z]*n/.test(x));
    if (!READERS.has(name) && !sed) return;
    const args = w.slice(1).filter((x) => !x.startsWith("-") && !/^\d+$/.test(x));
    const files = (sed ? args.slice(1) : args).filter(isTsJsFile);
    // `nl -ba a.ts | sed -n 40,80p`: the pipe reads a part of the file.
    const next = segs[at + 1];
    const piped = next?.sep === "|" ? dropRedirs(head(next.words)) : [];
    const cut = piped[0] === "sed" || piped[0] === "head" || piped[0] === "tail";
    const fromTop =
      piped[0] === "sed" && SED_FROM_TOP.test(piped.filter((x) => !x.startsWith("-"))[1] ?? "");
    const whole = cut
      ? fromTop
      : WHOLE_READERS.has(name) || (sed && SED_FROM_TOP.test(args[0] ?? ""));
    if (files.length > 0) out.push({ at, files, whole });
  });
  return out;
}

const SWAP = /^s(.)(?:\\[b<])?([A-Za-z_]\w{2,})(?:\\[b>])?\1([A-Za-z_]\w{2,})\1[gI]*$/;

// `sed -i` / `perl -pi` that swaps one identifier for another. `multi`: several files.
export function shellRename(cmd: string): { multi: boolean } | null {
  for (const s of splitCommand(cmd)) {
    let w = head(s.words);
    if (w[0] === "xargs") w = w.slice(1);
    const inPlace =
      (w[0] === "sed" && w.some((x) => /^-[A-Za-z]*i/.test(x))) ||
      (w[0] === "perl" && w.some((x) => /^-[A-Za-z]*i/.test(x)));
    if (!inPlace) continue;
    const expr = w.find((x) => {
      const m = SWAP.exec(x);
      return m !== null && m[2] !== m[3];
    });
    if (!expr) continue;
    const files = w.filter((x) => x !== expr && /\.\w{1,5}$/.test(x) && !x.startsWith("-"));
    const multi =
      files.length >= 2 || /xargs|\$\(|\bfind\b|-exec|\*|\bfor\b|\brg -l|grep -rl/.test(cmd);
    return { multi };
  }
  return null;
}

export type CheckKind = "typecheck" | "test" | "lint" | "build" | "verify";

export function checkKinds(cmd: string): CheckKind[] {
  const out: CheckKind[] = [];
  for (const s of splitCommand(cmd)) {
    if (s.sep === "|") continue;
    let w = head(s.words);
    if (w[0] === "npx" || w[0] === "bunx") w = w.slice(1);
    const [a, b, c] = w;
    let k: CheckKind | null = null;
    if (a === "tsc" || a === "tsgo" || a === "pyright" || a === "mypy") k = "typecheck";
    else if (["pytest", "vitest", "jest"].includes(a as string)) k = "test";
    else if (["eslint", "biome", "ruff"].includes(a as string)) k = "lint";
    else if (["bun", "npm", "pnpm", "yarn"].includes(a as string)) {
      const t = b === "run" || b === "exec" ? c : b;
      if (t === "check" || t === "typecheck") k = "typecheck";
      else if (t === "test") k = "test";
      else if (t === "lint") k = "lint";
      else if (t === "build") k = "build";
      else if (t === "verify") k = "verify";
    } else if ((a === "go" && (b === "test" || b === "vet")) || (a === "cargo" && b === "test"))
      k = "test";
    else if (a === "cargo" && (b === "check" || b === "build"))
      k = b === "check" ? "typecheck" : "build";
    else if (a === "go" && b === "build") k = "build";
    else if (["gradle", "gradlew", "./gradlew", "mvn"].includes(a as string)) k = "build";
    if (k) out.push(k);
  }
  return out;
}

// A shell command that names a TS/JS file (not a bare glob such as `*.ts`).
export const shellTouchesTsJs = (cmd: string): boolean =>
  /[\w\])@-]\.(?:tsx?|jsx?|mjs|vue)\b/.test(cmd);

export const GROOT_MCP = /^mcp__groot(?:-dev)?__(.+)$/;

// The key of one MCP call: the tool name, and for the one `groot` tool also its command
// (`groot refs`), so the 0.7 server is counted per command like the shell.
export function grootMcpKey(tool: string, input: { command?: unknown }): string {
  if (tool !== "groot" || typeof input.command !== "string") return tool;
  const w = input.command.trim().split(/\s+/);
  const c = w[0] === "groot" ? w[1] : w[0];
  return GROOT_COMMANDS.includes(c as string) ? `groot ${c}` : "groot";
}

export function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let t = "";
  for (const x of content) {
    if (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string")
      t += (x as { text: string }).text;
  }
  return t;
}

// ---------- stats ----------

export interface Counter {
  main: number;
  sub: number;
  err: number;
  piped: number; // piped into head, tail, rg or grep
  devnull: number; // with 2>/dev/null
}
export interface ReadStat {
  calls: number;
  chars: number;
  whole: number;
}
export interface CheckStat {
  runs: number;
  failed: number;
  typeErrors: number;
}
export interface Stats {
  sessions: number;
  toolCalls: number;
  subagentCalls: number;
  tsJsSessions: number;
  grootShell: Record<string, Counter>;
  grootShellSessions: number;
  grootMcp: Record<string, number>;
  grootMcpSessions: number;
  grootAnySessions: number;
  searches: {
    shell: number;
    shellSymbol: number;
    shellBareFolder: number; // one bare identifier over a folder
    grepTool: number;
    grepToolSymbol: number;
  };
  wholeTsJsReads: number; // cat, nl, sed -n 1,Np, the Read tool without offset and limit
  reads: { shell: ReadStat; readTool: ReadStat; grootShell: ReadStat };
  renames: { total: number; multi: number };
  checks: Record<string, CheckStat>;
  nav: Record<string, NavCount>; // per UTC day
  follow: FollowStats;
  grootOnly: { callSecs: number[]; segSecs: number[] }; // Bash calls that hold only groot commands
}

const readStat = (): ReadStat => ({ calls: 0, chars: 0, whole: 0 });
export const newStats = (): Stats => ({
  sessions: 0,
  toolCalls: 0,
  subagentCalls: 0,
  tsJsSessions: 0,
  grootShell: {},
  grootShellSessions: 0,
  grootMcp: {},
  grootMcpSessions: 0,
  grootAnySessions: 0,
  searches: { shell: 0, shellSymbol: 0, shellBareFolder: 0, grepTool: 0, grepToolSymbol: 0 },
  wholeTsJsReads: 0,
  reads: { shell: readStat(), readTool: readStat(), grootShell: readStat() },
  renames: { total: 0, multi: 0 },
  checks: {},
  nav: {},
  follow: newFollowStats(),
  grootOnly: { callSecs: [], segSecs: [] },
});

const shellCounter = (m: Record<string, Counter>, k: string): Counter => {
  const c = m[k] ?? { main: 0, sub: 0, err: 0, piped: 0, devnull: 0 };
  m[k] = c;
  return c;
};

const add = (a: ReadStat, b: ReadStat) => {
  a.calls += b.calls;
  a.chars += b.chars;
  a.whole += b.whole;
};

export function mergeStats(into: Stats, s: Stats): void {
  into.sessions += s.sessions;
  into.toolCalls += s.toolCalls;
  into.subagentCalls += s.subagentCalls;
  into.tsJsSessions += s.tsJsSessions;
  into.grootShellSessions += s.grootShellSessions;
  into.grootMcpSessions += s.grootMcpSessions;
  into.grootAnySessions += s.grootAnySessions;
  for (const [k, v] of Object.entries(s.grootShell)) {
    const c = shellCounter(into.grootShell, k);
    c.main += v.main;
    c.sub += v.sub;
    c.err += v.err;
    c.piped += v.piped;
    c.devnull += v.devnull;
  }
  for (const [k, v] of Object.entries(s.grootMcp)) into.grootMcp[k] = (into.grootMcp[k] ?? 0) + v;
  for (const k of Object.keys(into.searches) as (keyof Stats["searches"])[])
    into.searches[k] += s.searches[k];
  add(into.reads.shell, s.reads.shell);
  add(into.reads.readTool, s.reads.readTool);
  add(into.reads.grootShell, s.reads.grootShell);
  into.renames.total += s.renames.total;
  into.renames.multi += s.renames.multi;
  for (const [k, v] of Object.entries(s.checks)) {
    const c = bump(into.checks, k);
    c.runs += v.runs;
    c.failed += v.failed;
    c.typeErrors += v.typeErrors;
  }
  for (const [day, n] of Object.entries(s.nav)) mergeNav(slot(into.nav, day, newNav), n);
  const l = into.follow.lists;
  l.total += s.follow.lists.total;
  l.ran += s.follow.lists.ran;
  l.byHand += s.follow.lists.byHand;
  l.none += s.follow.lists.none;
  into.follow.rangeAfterGroot += s.follow.rangeAfterGroot;
  into.wholeTsJsReads += s.wholeTsJsReads;
  for (const [k, v] of Object.entries(s.follow.sameFile)) {
    const c = slot(into.follow.sameFile, k, () => ({ calls: 0, known: 0, followed: 0 }));
    c.calls += v.calls;
    c.known += v.known;
    c.followed += v.followed;
  }
  into.grootOnly.callSecs.push(...s.grootOnly.callSecs);
  into.grootOnly.segSecs.push(...s.grootOnly.segSecs);
}

// ---------- transcript lines ----------

interface SessionFlags {
  active: boolean;
  tsJs: boolean;
  grootShell: boolean;
  grootMcp: boolean;
}
interface Pending {
  grootCmds: string[];
  read?: "shell" | "readTool" | "grootShell";
  whole: boolean;
  checks: CheckKind[];
  rec: CallRec;
  grootOnly: boolean; // a Bash call of groot commands only (`cd` and output filters aside)
}
export interface ScanState {
  stats: Stats;
  sessions: Map<string, SessionFlags>;
  pending: Map<string, Pending>;
  thread: CallRec[]; // the calls of the transcript file being read
  seen: Set<string>;
  since: number;
  until: number;
}
export const newScanState = (since = -Infinity, until = Infinity): ScanState => ({
  stats: newStats(),
  sessions: new Map(),
  pending: new Map(),
  thread: [],
  seen: new Set(),
  since,
  until,
});

const bump = (m: Record<string, CheckStat>, k: string): CheckStat => {
  const c = m[k] ?? { runs: 0, failed: 0, typeErrors: 0 };
  m[k] = c;
  return c;
};

interface Block {
  type?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

export function processLine(line: string, sessionId: string, st: ScanState): void {
  const isAssistant = line.includes('"type":"assistant"');
  const isUser = !isAssistant && line.includes('"type":"user"') && line.includes('"tool_result"');
  if (!isAssistant && !isUser) return;
  let e: {
    timestamp?: string;
    isSidechain?: boolean;
    message?: { content?: unknown };
  };
  try {
    e = JSON.parse(line);
  } catch {
    return;
  }
  const content = e.message?.content;
  if (!Array.isArray(content)) return;
  const blocks = content as Block[];
  const stats = st.stats;
  if (isUser) {
    for (const b of blocks) {
      if (b.type !== "tool_result" || !b.tool_use_id) continue;
      const p = st.pending.get(b.tool_use_id);
      if (!p) continue;
      st.pending.delete(b.tool_use_id);
      const text = resultText(b.content);
      const err = b.is_error === true;
      const rts = e.timestamp ? Date.parse(e.timestamp) : Number.NaN;
      if (!Number.isNaN(rts)) p.rec.rts = rts;
      if (p.grootCmds.length > 0) {
        p.rec.lists.push(...findLists(text));
        p.rec.answerFiles = answerFiles(text);
        for (const it of p.rec.items)
          if (it.k === "groot" && it.cmd === "def") it.files.push(...defResultFiles(text, it.args));
        if (p.grootOnly && p.rec.rts !== undefined && !Number.isNaN(p.rec.ts)) {
          const secs = (p.rec.rts - p.rec.ts) / 1000;
          stats.grootOnly.callSecs.push(secs);
          stats.grootOnly.segSecs.push(secs / p.grootCmds.length);
        }
      }
      if (p.read) {
        const r = stats.reads[p.read];
        r.chars += text.length;
      }
      if (err) {
        for (const c of p.grootCmds) {
          const g = stats.grootShell[c];
          if (g) g.err++;
        }
      }
      if (p.checks.length > 0) {
        const typeErr = /error TS\d+/.test(text);
        for (const k of p.checks) {
          const c = bump(stats.checks, k);
          if (err) c.failed++;
          if (typeErr) c.typeErrors++;
        }
      }
    }
    return;
  }
  const ts = e.timestamp ? Date.parse(e.timestamp) : Number.NaN;
  if (st.since > -Infinity || st.until < Infinity) {
    if (Number.isNaN(ts) || ts < st.since || ts > st.until) return;
  }
  const flags = st.sessions.get(sessionId) ?? {
    active: false,
    tsJs: false,
    grootShell: false,
    grootMcp: false,
  };
  st.sessions.set(sessionId, flags);
  flags.active = true;
  const sub = e.isSidechain === true;
  const day = typeof e.timestamp === "string" ? e.timestamp.slice(0, 10) : "unknown";
  const nav = slot(stats.nav, day, newNav);
  for (const b of blocks) {
    if (b.type !== "tool_use" || !b.id || !b.name) continue;
    if (st.seen.has(b.id)) continue;
    st.seen.add(b.id);
    stats.toolCalls++;
    if (sub) stats.subagentCalls++;
    const input = b.input ?? {};
    const rec: CallRec = { ts, items: [], lists: [] };
    st.thread.push(rec);
    const mcp = GROOT_MCP.exec(b.name);
    if (mcp) {
      const n = grootMcpKey(mcp[1] as string, input);
      stats.grootMcp[n] = (stats.grootMcp[n] ?? 0) + 1;
      flags.grootMcp = true;
      const kind = n.startsWith("groot ") ? navKind(n.slice(6)) : null;
      if (kind) nav[kind]++;
      continue;
    }
    const filePath = typeof input.file_path === "string" ? input.file_path : "";
    if (b.name === "Read") {
      if (isTsJsFile(filePath)) {
        flags.tsJs = true;
        nav.oldRead++;
        if (!input.offset && !input.limit) stats.wholeTsJsReads++;
      }
      if (filePath) rec.items.push({ k: "read", files: [filePath], range: Boolean(input.offset) });
      if (isCodeFile(filePath)) {
        stats.reads.readTool.calls++;
        if (!input.offset && !input.limit) stats.reads.readTool.whole++;
        st.pending.set(b.id, {
          grootCmds: [],
          read: "readTool",
          whole: false,
          checks: [],
          rec,
          grootOnly: false,
        });
      }
    } else if (["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(b.name)) {
      if (isTsJsFile(filePath)) flags.tsJs = true;
    } else if (b.name === "Grep") {
      stats.searches.grepTool++;
      if (typeof input.pattern === "string")
        rec.items.push({ k: "search", pattern: input.pattern });
      if (typeof input.pattern === "string" && isSymbolPattern(input.pattern))
        stats.searches.grepToolSymbol++;
    } else if (b.name === "Bash" && typeof input.command === "string") {
      const cmd = input.command;
      if (shellTouchesTsJs(cmd)) flags.tsJs = true;
      const p: Pending = { grootCmds: [], whole: false, checks: [], rec, grootOnly: false };
      const segs = grootSegments(cmd);
      const g = segs.map((x) => x.cmd);
      const items: { at: number; item: Item }[] = [];
      for (const x of segs) {
        items.push({
          at: x.at,
          item: { k: "groot", cmd: x.cmd, args: x.args, files: grootFiles(x.cmd, x.args) },
        });
        const c = shellCounter(stats.grootShell, x.cmd);
        if (x.piped) c.piped++;
        if (x.devnull) c.devnull++;
        const kind = navKind(x.cmd);
        if (kind) nav[kind]++;
      }
      for (const r of shellTsJsReads(cmd)) {
        items.push({ at: r.at, item: { k: "read", files: r.files, range: !r.whole } });
        nav.oldRead++;
        if (r.whole) stats.wholeTsJsReads += r.files.length;
      }
      rec.items.push(...items.sort((a, b) => a.at - b.at).map((x) => x.item));
      if (g.length > 0) {
        flags.grootShell = true;
        for (const c of g) {
          const x = shellCounter(stats.grootShell, c);
          if (sub) x.sub++;
          else x.main++;
        }
        p.grootCmds = g;
        if (g.includes("def") || g.includes("outline")) {
          p.read = "grootShell";
          stats.reads.grootShell.calls++;
        }
      }
      for (const x of shellSearches(cmd)) {
        stats.searches.shell++;
        if (isSymbolPattern(x.pattern)) stats.searches.shellSymbol++;
        if (x.bareFolder) stats.searches.shellBareFolder++;
        rec.items.push({ k: "search", pattern: x.pattern });
        if (!x.noncode) nav.oldSearch++;
      }
      const rd = shellCodeRead(cmd);
      if (rd && !p.read) {
        p.read = "shell";
        stats.reads.shell.calls++;
        if (rd.whole) stats.reads.shell.whole++;
      }
      const ren = shellRename(cmd);
      if (ren) {
        stats.renames.total++;
        if (ren.multi) stats.renames.multi++;
      }
      p.checks = checkKinds(cmd);
      for (const k of p.checks) {
        bump(stats.checks, k).runs++;
        if (k === "typecheck") nav.oldCheck++;
      }
      p.grootOnly =
        g.length > 0 &&
        splitCommand(cmd).every(
          (x, i) => x.sep === "|" || x.words[0] === "cd" || segs.some((y) => y.at === i),
        );
      if (p.grootCmds.length > 0 || p.read || p.checks.length > 0) st.pending.set(b.id, p);
    }
  }
}

// Ends one transcript file (the main thread or one subagent): counts what follows each call, then
// drops the call log.
export function endThread(st: ScanState): void {
  followUps(st.thread, st.stats.follow);
  st.thread = [];
}

// Sums the per-session flags into the stats once a project is done.
export function finishProject(st: ScanState): Stats {
  endThread(st);
  for (const f of st.sessions.values()) {
    if (!f.active) continue;
    st.stats.sessions++;
    if (f.tsJs) st.stats.tsJsSessions++;
    if (f.grootShell) st.stats.grootShellSessions++;
    if (f.grootMcp) st.stats.grootMcpSessions++;
    if (f.grootShell || f.grootMcp) st.stats.grootAnySessions++;
  }
  return st.stats;
}

// ---------- files ----------

function jsonlFiles(dir: string, out: string[] = []): string[] {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) jsonlFiles(p, out);
    else if (d.name.endsWith(".jsonl")) out.push(p);
  }
  return out;
}

// The session is the top-level file name, or the folder that holds the subagent transcripts.
const sessionOf = (projectDir: string, file: string): string =>
  file
    .slice(projectDir.length + 1)
    .split("/")[0]
    ?.replace(/\.jsonl$/, "") ?? file;

// A project folder is the path with `/` and `.` turned into `-`. `groot` and `groot-mcp` select
// the folders that end in `-groot` or `-groot-mcp` (the repository was renamed); any other text
// selects the folders whose name contains it. No filter selects all.
export function projectMatches(folder: string, filters: readonly string[]): boolean {
  if (filters.length === 0) return true;
  return filters.some((f) =>
    f === "groot" || f === "groot-mcp"
      ? folder.endsWith("-groot") || folder.endsWith("-groot-mcp")
      : folder.includes(f),
  );
}

export async function scanProject(
  projectDir: string,
  since: number,
  until: number,
): Promise<Stats> {
  const st = newScanState(since, until);
  for (const f of jsonlFiles(projectDir)) {
    if (since > -Infinity && statSync(f).mtimeMs < since) continue;
    const id = sessionOf(projectDir, f);
    const rl = createInterface({
      input: createReadStream(f, { encoding: "utf8" }),
      crlfDelay: Infinity,
    });
    for await (const line of rl) processLine(line, id, st);
    endThread(st);
  }
  return finishProject(st);
}

// ---------- report ----------

const tok = (chars: number) => Math.round(chars / 4);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)}%` : "-");

export function formatStats(label: string, s: Stats): string {
  const L: string[] = [];
  L.push(`== ${label}`);
  L.push(
    `sessions ${s.sessions}, tool calls ${s.toolCalls}, in subagents ${pct(s.subagentCalls, s.toolCalls)}`,
  );
  L.push(`sessions that touched TS/JS code ${s.tsJsSessions}`);
  const cmds = Object.entries(s.grootShell).sort(
    (a, b) => b[1].main + b[1].sub - (a[1].main + a[1].sub),
  );
  const gsh = cmds.reduce((n, [, c]) => n + c.main + c.sub, 0);
  const gerr = cmds.reduce((n, [, c]) => n + c.err, 0);
  L.push(
    `groot shell calls ${gsh} (errors ${gerr}) in ${s.grootShellSessions} sessions` +
      (cmds.length
        ? `: ${cmds.map(([k, c]) => `${k} ${c.main}+${c.sub}sub/${c.err}err`).join(", ")}`
        : ""),
  );
  const mcp = Object.entries(s.grootMcp).sort((a, b) => b[1] - a[1]);
  L.push(
    `groot MCP calls ${mcp.reduce((n, [, v]) => n + v, 0)} in ${s.grootMcpSessions} sessions` +
      (mcp.length ? `: ${mcp.map(([k, v]) => `${k} ${v}`).join(", ")}` : ""),
  );
  L.push(`sessions with any groot call ${s.grootAnySessions}`);
  L.push(
    `groot command habits: ${cmds.map(([k, c]) => `${k} ${c.main + c.sub} (piped ${c.piped}, 2>/dev/null ${c.devnull})`).join(", ") || "none"}`,
  );
  const sh = navShares(
    Object.values(s.nav).reduce((a, n) => {
      mergeNav(a, n);
      return a;
    }, newNav()),
  );
  const part = ([g, all]: [number, number]) => `${pct(g, all)} (${g} of ${all})`;
  L.push(
    `share of TS/JS navigation (groot against the old way): total ${part(sh.total)}; read-like ${part(sh.read)}; search-like ${part(sh.search)}; check-like ${part(sh.check)}`,
  );
  const days = Object.keys(s.nav).sort();
  if (days.length > 0)
    L.push(
      `share per UTC day: ${days.map((d) => `${d} ${part(navShares(s.nav[d] as NavCount).total)}`).join(", ")}`,
    );
  const li = s.follow.lists;
  L.push(
    `several-matches lists ${li.total}: next 1-3 calls ran a suggested command ${li.ran}, read or searched by hand ${li.byHand}, nothing related ${li.none}`,
  );
  const sf = Object.entries(s.follow.sameFile).filter(([, c]) => c.known > 0);
  L.push(
    `same-file read in the same call or the next 1-3 calls, after a groot call that names a file: ${sf.map(([k, c]) => `${k} ${c.followed} of ${c.known} (${pct(c.followed, c.known)})`).join(", ") || "none"}`,
  );
  const sec = (xs: readonly number[], p: number) => {
    const q = quantile(xs, p);
    return q === undefined ? "-" : `${q.toFixed(1)} s`;
  };
  const go = s.grootOnly;
  L.push(
    `groot-only Bash calls ${go.callSecs.length}, estimate (includes transcript delay): per call median ${sec(go.callSecs, 0.5)}, p90 ${sec(go.callSecs, 0.9)}; per groot command median ${sec(go.segSecs, 0.5)}, p90 ${sec(go.segSecs, 0.9)}`,
  );
  const se = s.searches;
  L.push(
    `searches: shell ${se.shell} (symbol-name only ${se.shellSymbol}, ${pct(se.shellSymbol, se.shell)}), Grep tool ${se.grepTool} (symbol-name only ${se.grepToolSymbol}, ${pct(se.grepToolSymbol, se.grepTool)})`,
  );
  L.push(
    `habits for the rescan: whole-file TS/JS reads ${s.wholeTsJsReads}; range reads after a groot answer that names the file ${s.follow.rangeAfterGroot}; rg/grep of one bare identifier over a folder ${se.shellBareFolder}`,
  );
  const r = (n: string, x: ReadStat, whole = true) =>
    `${n} ${x.calls} calls, ${tok(x.chars)} tokens${whole ? `, ${x.whole} whole files` : ""}`;
  L.push(
    `code reading: ${r("shell cat/sed/head/nl", s.reads.shell)}; ${r("Read tool", s.reads.readTool)}`,
  );
  L.push(`groot def/outline in shell: ${r("", s.reads.grootShell, false).trim()}`);
  L.push(
    `shell renames (sed -i/perl -pi, one identifier): ${s.renames.total}, over several files ${s.renames.multi}`,
  );
  const ch = Object.entries(s.checks);
  L.push(
    `checks: ${ch.length ? ch.map(([k, c]) => `${k} ${c.runs} (failed ${c.failed}, type errors ${c.typeErrors})`).join(", ") : "none"}`,
  );
  return L.join("\n");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      project: { type: "string", multiple: true },
      since: { type: "string" },
      until: { type: "string" },
      names: { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const root = values.root ?? join(homedir(), ".claude", "projects");
  const since = values.since ? Date.parse(values.since) : -Infinity;
  const until = values.until ? Date.parse(values.until) : Infinity;
  if (Number.isNaN(since) || Number.isNaN(until)) throw new Error("bad --since or --until date");
  const filters = values.project ?? [];
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("-"))
    .map((d) => d.name)
    .filter((n) => projectMatches(n, filters));
  const rows: { name: string; stats: Stats }[] = [];
  for (const name of folders)
    rows.push({ name, stats: await scanProject(join(root, name), since, until) });
  const live = rows
    .filter((r) => r.stats.sessions > 0)
    .sort((a, b) => b.stats.sessions - a.stats.sessions);
  const total = newStats();
  for (const r of live) mergeStats(total, r.stats);
  const label = (i: number, r: { name: string; stats: Stats }) =>
    values.names ? r.name : `project-${i + 1}`;
  if (values.json) {
    console.log(
      JSON.stringify({
        total,
        projects: live.map((r, i) => ({ project: label(i, r), ...r.stats })),
      }),
    );
    return;
  }
  const out = live.map((r, i) =>
    formatStats(`${label(i, r)} (${r.stats.sessions} sessions)`, r.stats),
  );
  out.push(formatStats(`TOTAL (${live.length} projects)`, total));
  console.log(out.join("\n\n"));
}

if (import.meta.main) await main();
