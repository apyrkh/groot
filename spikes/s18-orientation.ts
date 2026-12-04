// S18 part 1: how much "orientation work" is in the local Claude Code sessions?
// An orientation run is 3+ calls in a row by one agent that list or skim without a symbol in mind:
// ls/find/fd/tree/eza, Glob, `wc -l`, `rg --files`, `git ls-files`, `head` of several files, and
// whole-file reads (Read with no range, cat/nl) of files that the session does not edit later.
// Local and read-only. Prints and writes COUNTS only (anonymous project-N labels).
// Usage: bun spikes/s18-orientation.ts [--until ISO] [--out file]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isTsJsFile, resultText, shellTouchesTsJs, splitCommand } from "../bench/usage-scan.ts";

// ---------- pure classifiers ----------

const NEUTRAL = new Set(["cd", "echo", "printf", "true", "done", "pwd", "sleep"]);
const LIST = new Set(["ls", "find", "fd", "tree", "eza", "exa"]);

export type Kind = "list" | "skim" | "read" | "search" | "edit" | "other";

export interface Classified {
  kind: Kind;
  /** Folders a listing names (relative as written). */
  targets: string[];
  /** Files a whole-file read names. */
  files: string[];
}

const strip = (w: string[]): string[] => {
  let i = 0;
  while (i < w.length && (/^[A-Za-z_]\w*=/.test(w[i] as string) || w[i] === "do" || w[i] === "then"))
    i++;
  return w.slice(i);
};

/** Classifies one shell command. `list`/`skim`/`read` only when every segment before a pipe is one. */
export function classifyShell(cmd: string): Classified {
  const targets: string[] = [];
  const files: string[] = [];
  let orient = 0;
  let list = false;
  let skim = false;
  let search = false;
  for (const s of splitCommand(cmd)) {
    const w = strip(s.words);
    const a = w[0] ?? "";
    if (s.sep === "|") {
      // `find . | grep auth`, `| xargs rg x`: a name in mind.
      if (a === "grep" || a === "rg" || (a === "xargs" && /^(rg|grep)$/.test(w[1] ?? ""))) search = true;
      continue;
    }
    if (a === "" || NEUTRAL.has(a) || a === "for" || a === "if" || a === "fi") continue;
    const args = w.slice(1).filter((x) => !x.startsWith("-") && !/^\d+$/.test(x));
    if (LIST.has(a)) {
      list = true;
      orient++;
      const dirs = a === "find" ? args.slice(0, 1) : a === "fd" ? args.slice(1, 2) : args;
      targets.push(...(dirs.length ? dirs : ["."]));
    } else if (a === "rg" && w.includes("--files")) {
      list = true;
      orient++;
      targets.push(...(args.length ? args : ["."]));
    } else if (a === "git" && w[1] === "ls-files") {
      list = true;
      orient++;
      targets.push(...(args.slice(1).length ? args.slice(1) : ["."]));
    } else if (a === "wc" && w.includes("-l")) {
      list = true;
      orient++;
    } else if (a === "head" && (args.length >= 2 || args.some((x) => /[*$]/.test(x)))) {
      skim = true;
      orient++;
    } else if ((a === "cat" || a === "nl") && args.length > 0 && !w.some((x) => /^(\d?>>?|<<)/.test(x))) {
      orient++;
      files.push(...args);
    } else if (a === "rg" || a === "grep" || (a === "git" && w[1] === "grep")) {
      search = true;
    } else return { kind: "other", targets: [], files: [] };
  }
  if (search && orient === 0) return { kind: "search", targets: [], files: [] };
  if (search || orient === 0) return { kind: "other", targets: [], files: [] };
  return { kind: list ? "list" : skim ? "skim" : "read", targets, files };
}

/** Path key for matching reads to later edits and listings across agents: last two segments. */
export function pathKey(p: string, cwd = ""): string {
  let x = p.replace(/^['"]|['"]$/g, "");
  if (cwd && x.startsWith(`${cwd}/`)) x = x.slice(cwd.length + 1);
  x = x.replace(/^\.\//, "").replace(/\/+$/, "");
  return x === "" ? "." : x;
}
const tail2 = (p: string) => p.split("/").slice(-2).join("/");

export function failedSearch(text: string, isError: boolean): boolean {
  const t = text.trim();
  return t === "" || /^\(Bash completed with no output\)$/.test(t) || /^No (matches|files) found/i.test(t) || (isError && t.length < 200);
}

// ---------- per agent ----------

export interface Call {
  ts: number;
  kind: Kind;
  orient: boolean; // decided after the session's edits are known
  files: string[];
  targets: string[];
  chars: number;
  failed: boolean;
}
export interface Agent {
  sub: boolean;
  start: number;
  calls: Call[];
}

interface Block {
  type?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

export function parseAgent(lines: string[], sub: boolean, until: number, edited: Set<string>, flags: { tsJs: boolean; active: boolean }): Agent {
  const calls: Call[] = [];
  const byId = new Map<string, Call>();
  let start = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const isA = line.includes('"type":"assistant"');
    if (!isA && !line.includes('"tool_result"')) continue;
    let e: { timestamp?: string; cwd?: string; message?: { content?: unknown } };
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const content = e.message?.content;
    if (!Array.isArray(content)) continue;
    const ts = e.timestamp ? Date.parse(e.timestamp) : Number.NaN;
    const cwd = e.cwd ?? "";
    for (const b of content as Block[]) {
      if (isA && b.type === "tool_use" && b.id && b.name) {
        if (Number.isNaN(ts) || ts > until || byId.has(b.id)) continue;
        flags.active = true;
        start = Math.min(start, ts);
        const input = b.input ?? {};
        const fp = typeof input.file_path === "string" ? input.file_path : "";
        let c: Call = { ts, kind: "other", orient: false, files: [], targets: [], chars: 0, failed: false };
        if (b.name === "Glob" || b.name === "LS") {
          const p = typeof input.path === "string" ? input.path : ".";
          const pat = typeof input.pattern === "string" ? input.pattern : "";
          const dir = pat.split("/").filter((s) => !/[*?{[]/.test(s));
          c.kind = "list";
          c.targets = [pathKey(p, cwd) === "." && dir.length ? dir.join("/") : pathKey(p, cwd)];
        } else if (b.name === "Read") {
          if (isTsJsFile(fp)) flags.tsJs = true;
          if (!input.offset && !input.limit) {
            c.kind = "read";
            c.files = [pathKey(fp, cwd)];
          }
        } else if (b.name === "Grep") c.kind = "search";
        else if (["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(b.name)) {
          if (isTsJsFile(fp)) flags.tsJs = true;
          c.kind = "edit";
          edited.add(tail2(pathKey(fp, cwd)));
        } else if (b.name === "Bash" && typeof input.command === "string") {
          const cmd = input.command;
          if (shellTouchesTsJs(cmd)) flags.tsJs = true;
          const k = classifyShell(cmd);
          c = { ...c, kind: k.kind, targets: k.targets.map((t) => pathKey(t, cwd)), files: k.files.map((f) => pathKey(f, cwd)) };
          // `sed -i`, `>` into a file: edits by shell.
          for (const m of cmd.matchAll(/(?:sed -i(?:\s+'')?\s+\S+|>)\s*([\w./@-]+\.\w{1,5})\b/g))
            edited.add(tail2(pathKey(m[1] as string, cwd)));
        }
        byId.set(b.id, c);
        calls.push(c);
      } else if (!isA && b.type === "tool_result" && b.tool_use_id) {
        const c = byId.get(b.tool_use_id);
        if (!c) continue;
        const t = resultText(b.content);
        c.chars = t.length;
        if (c.kind === "search") c.failed = failedSearch(t, b.is_error === true);
      }
    }
  }
  return { sub, start, calls };
}

/** Marks orientation calls once the whole session's edits are known. */
export function markOrient(a: Agent, edited: Set<string>): void {
  for (const c of a.calls) {
    if (c.kind === "list" || c.kind === "skim") c.orient = true;
    else if (c.kind === "read") c.orient = c.files.length > 0 && c.files.every((f) => !edited.has(tail2(f)));
  }
}

export type Where = "mainStart" | "subStart" | "afterFailedSearch" | "other";
export interface Run {
  at: number;
  where: Where;
  calls: number;
  chars: number;
  hasList: boolean;
  allList: boolean;
  targets: string[];
}

export function findRuns(a: Agent, min = 3): Run[] {
  const runs: Run[] = [];
  let i = 0;
  while (i < a.calls.length) {
    if (!a.calls[i]?.orient) {
      i++;
      continue;
    }
    let j = i;
    while (j < a.calls.length && a.calls[j]?.orient) j++;
    if (j - i >= min) {
      const seg = a.calls.slice(i, j);
      // Start: at most one other call (e.g. a tool-schema load) before the run.
      const before = a.calls.slice(0, i).filter((c) => !c.orient).length;
      const prev = a.calls[i - 1];
      const where: Where = before <= 1 && i <= 1 ? (a.sub ? "subStart" : "mainStart") : prev?.kind === "search" && prev.failed ? "afterFailedSearch" : "other";
      runs.push({
        at: a.calls[i]?.ts ?? 0,
        where,
        calls: seg.length,
        chars: seg.reduce((n, c) => n + c.chars, 0),
        hasList: seg.some((c) => c.kind === "list"),
        allList: seg.every((c) => c.kind === "list"),
        targets: seg.flatMap((c) => c.targets),
      });
    }
    i = j;
  }
  return runs;
}

// ---------- scan ----------

interface Tally {
  sessions: number;
  agents: number;
  subAgents: number;
  toolCalls: number;
  outputChars: number;
  runs: number;
  runCalls: number;
  runChars: number;
  runsWithList: number;
  runsAllList: number;
  where: Record<Where, { runs: number; calls: number; chars: number }>;
  subStartRuns: number;
  subStartRepeatParent: number;
  subStartRepeatAnyEarlier: number;
  orientCallsAll: number;
  orientCharsAll: number;
  listCalls: number;
  listChars: number;
  skimCalls: number;
  readOrientCalls: number;
  failedSearches: number;
  searches: number;
  subFirstList: number;
  subFirstOrient: number;
}
const newTally = (): Tally => ({
  sessions: 0,
  agents: 0,
  subAgents: 0,
  toolCalls: 0,
  outputChars: 0,
  runs: 0,
  runCalls: 0,
  runChars: 0,
  runsWithList: 0,
  runsAllList: 0,
  where: { mainStart: { runs: 0, calls: 0, chars: 0 }, subStart: { runs: 0, calls: 0, chars: 0 }, afterFailedSearch: { runs: 0, calls: 0, chars: 0 }, other: { runs: 0, calls: 0, chars: 0 } },
  subStartRuns: 0,
  subStartRepeatParent: 0,
  subStartRepeatAnyEarlier: 0,
  orientCallsAll: 0,
  orientCharsAll: 0,
  listCalls: 0,
  listChars: 0,
  skimCalls: 0,
  readOrientCalls: 0,
  failedSearches: 0,
  searches: 0,
  subFirstList: 0,
  subFirstOrient: 0,
});

function addTally(t: Tally, s: Tally): void {
  for (const k of Object.keys(t) as (keyof Tally)[]) {
    if (k === "where") {
      for (const w of Object.keys(t.where) as Where[]) {
        t.where[w].runs += s.where[w].runs;
        t.where[w].calls += s.where[w].calls;
        t.where[w].chars += s.where[w].chars;
      }
    } else (t[k] as number) += s[k] as number;
  }
}

function scanSession(mainFile: string | null, subFiles: string[], until: number, t: Tally): void {
  const edited = new Set<string>();
  const flags = { tsJs: false, active: false };
  const agents: Agent[] = [];
  const read = (f: string) => readFileSync(f, "utf8").split("\n");
  if (mainFile) agents.push(parseAgent(read(mainFile), false, until, edited, flags));
  for (const f of subFiles) agents.push(parseAgent(read(f), true, until, edited, flags));
  if (!flags.active || !flags.tsJs) return;
  t.sessions++;
  const listed: { ts: number; sub: boolean; targets: string[] }[] = [];
  for (const a of agents) {
    if (a.calls.length === 0) continue;
    markOrient(a, edited);
    t.agents++;
    if (a.sub) {
      t.subAgents++;
      // First move of a fresh subagent: a listing, or any orientation call.
      const first = a.calls[0];
      if (first?.kind === "list") t.subFirstList++;
      if (first?.orient) t.subFirstOrient++;
    }
    for (const c of a.calls) {
      t.toolCalls++;
      t.outputChars += c.chars;
      if (c.orient) {
        t.orientCallsAll++;
        t.orientCharsAll += c.chars;
        if (c.kind === "list") {
          t.listCalls++;
          t.listChars += c.chars;
        } else if (c.kind === "skim") t.skimCalls++;
        else t.readOrientCalls++;
      }
      if (c.kind === "search") {
        t.searches++;
        if (c.failed) t.failedSearches++;
      }
      if (c.kind === "list") listed.push({ ts: c.ts, sub: a.sub, targets: c.targets });
    }
  }
  for (const a of agents) {
    for (const r of findRuns(a)) {
      t.runs++;
      t.runCalls += r.calls;
      t.runChars += r.chars;
      if (r.hasList) t.runsWithList++;
      if (r.allList) t.runsAllList++;
      t.where[r.where].runs++;
      t.where[r.where].calls += r.calls;
      t.where[r.where].chars += r.chars;
      if (r.where !== "subStart") continue;
      t.subStartRuns++;
      const mine = new Set(r.targets);
      const hit = (sub: boolean | null) => listed.some((l) => l.ts < a.start && (sub === null || l.sub === sub) && l.targets.some((x) => mine.has(x)));
      if (hit(false)) t.subStartRepeatParent++;
      if (hit(null)) t.subStartRepeatAnyEarlier++;
    }
  }
}

function scanProject(dir: string, until: number): Tally {
  const t = newTally();
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (!d.name.endsWith(".jsonl") || !d.isFile()) continue;
    const id = d.name.replace(/\.jsonl$/, "");
    const subDir = join(dir, id, "subagents");
    let subs: string[] = [];
    try {
      subs = readdirSync(subDir).filter((f) => f.endsWith(".jsonl")).map((f) => join(subDir, f));
    } catch {}
    scanSession(join(dir, d.name), subs, until, t);
  }
  return t;
}

const tok = (c: number) => Math.round(c / 4);
const pct = (a: number, b: number) => (b > 0 ? Math.round((1000 * a) / b) / 10 : 0);

function summary(t: Tally) {
  return {
    sessions: t.sessions,
    agents: t.agents,
    subAgents: t.subAgents,
    toolCalls: t.toolCalls,
    outputTokens: tok(t.outputChars),
    runs: t.runs,
    runCalls: t.runCalls,
    runTokens: tok(t.runChars),
    runCallShare: pct(t.runCalls, t.toolCalls),
    runOutputShare: pct(t.runChars, t.outputChars),
    runsWithList: t.runsWithList,
    runsAllList: t.runsAllList,
    where: Object.fromEntries(Object.entries(t.where).map(([k, v]) => [k, { runs: v.runs, calls: v.calls, tokens: tok(v.chars) }])),
    subStartRuns: t.subStartRuns,
    subStartRepeatParent: t.subStartRepeatParent,
    subStartRepeatAnyEarlier: t.subStartRepeatAnyEarlier,
    orientCallsAll: t.orientCallsAll,
    orientTokensAll: tok(t.orientCharsAll),
    orientOutputShareAll: pct(t.orientCharsAll, t.outputChars),
    listCalls: t.listCalls,
    listTokens: tok(t.listChars),
    listOutputShare: pct(t.listChars, t.outputChars),
    skimCalls: t.skimCalls,
    unEditedWholeReads: t.readOrientCalls,
    searches: t.searches,
    failedSearches: t.failedSearches,
    subFirstList: t.subFirstList,
    subFirstOrient: t.subFirstOrient,
  };
}

async function main() {
  const { values } = parseArgs({ options: { until: { type: "string" }, out: { type: "string" }, root: { type: "string" } } });
  const root = values.root ?? join(homedir(), ".claude", "projects");
  const until = values.until ? Date.parse(values.until) : Number.POSITIVE_INFINITY;
  const rows: { t: Tally }[] = [];
  for (const d of readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || !d.name.startsWith("-")) continue;
    const t = scanProject(join(root, d.name), until);
    if (t.sessions > 0) rows.push({ t });
  }
  rows.sort((a, b) => b.t.sessions - a.t.sessions);
  const total = newTally();
  for (const r of rows) addTally(total, r.t);
  const out = {
    date: new Date().toISOString(),
    until: values.until ?? null,
    rule: "runs of 3+ consecutive orientation calls by one agent; tokens = chars/4",
    total: summary(total),
    projects: rows.map((r, i) => ({ project: `project-${i + 1}`, ...summary(r.t) })),
  };
  const text = JSON.stringify(out, null, 1);
  if (values.out) writeFileSync(values.out, `${text}\n`);
  console.log(text);
}

if (import.meta.main) await main();
