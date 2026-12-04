// S17 part 1: what do agents read TS/JS code for? Classifies every shell or Read-tool read of a
// TS/JS file in the local Claude Code transcripts and prints COUNTS only (no paths, names, code).
// Local and read-only. Builds on bench/usage-scan.ts (shell splitting, read and check detection).
// Usage: bun spikes/s17-read-classify.ts [--root <dir>] [--until <ISO>] [--json <out>]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import { parseArgs } from "node:util";
import {
  checkKinds,
  isSymbolPattern,
  isTsJsFile,
  resultText,
  shellCodeRead,
  shellSearchPatterns,
  splitCommand,
} from "../bench/usage-scan";

// ---------- pure rules ----------

export type Shape = "whole" | "range" | "filtered";

export interface ReadTarget {
  file: string; // as written in the command
  shape: Shape;
  multi?: boolean | undefined; // one of several files read by the same command
  from?: number | undefined; // 1-based, inclusive; undefined when unknown (tail, regex ranges)
  to?: number | undefined;
  len?: number | undefined; // range length when known
}

const READERS = new Set(["cat", "nl", "head", "tail", "sed", "bat"]);
const stripEnv = (w: string[]): string[] => {
  let i = 0;
  while (i < w.length && /^[A-Za-z_]\w*=/.test(w[i] as string)) i++;
  return w.slice(i);
};

/** `-n 40`, `-n40`, `-40`, `--lines=40` of head/tail; 10 when absent. */
function countArg(w: string[]): number | undefined {
  for (let i = 1; i < w.length; i++) {
    const x = w[i] as string;
    if (x === "-n" || x === "--lines") return Number.parseInt(w[i + 1] ?? "", 10) || undefined;
    let m = /^-n(\d+)$/.exec(x) ?? /^--lines=(\d+)$/.exec(x) ?? /^-(\d+)$/.exec(x);
    if (m) return Number(m[1]);
    if (x === "-c") return undefined;
    m = /^\+?(\d+)$/.exec(x);
    if (m && /^-/.test(w[i - 1] ?? "")) return Number(m[1]);
  }
  return 10;
}

/** Line spans of a `sed -n` script: `10,20p`, `5p`, `10,+20p`, several joined by `;`. */
export function sedSpans(script: string): { from: number; to: number }[] | null {
  const out: { from: number; to: number }[] = [];
  for (const part of script.split(/[;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:,(\+?)(\d+|\$))?p$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[3] === undefined ? from : m[3] === "$" ? Number.NaN : m[2] ? from + Number(m[3]) : Number(m[3]);
    out.push({ from, to });
  }
  return out.length ? out : null;
}

/** Reads of TS/JS files in one shell command, with their shape. */
export function shellReadTargets(cmd: string): ReadTarget[] {
  const segs = splitCommand(cmd);
  const out: ReadTarget[] = [];
  let pipe: ReadTarget[] = [];
  const loop = /\bfor\s+\w+\s+in\b/.test(cmd);
  const flush = () => {
    out.push(...pipe);
    pipe = [];
  };
  for (const s of segs) {
    const w = stripEnv(s.words);
    const name = w[0] ?? "";
    if (s.sep === "|") {
      if (pipe.length === 0) continue;
      // Narrowing filters after a reader.
      if (name === "head" || name === "tail") {
        const n = countArg(w);
        for (const t of pipe)
          if (t.shape === "whole" || t.shape === "range") {
            const len = n !== undefined && t.len !== undefined ? Math.min(n, t.len) : n;
            Object.assign(t, { shape: "range", len, from: name === "head" ? (t.from ?? 1) : undefined });
            if (name === "head" && n !== undefined) t.to = (t.from ?? 1) + (len ?? n) - 1;
            else t.to = undefined;
          }
      } else if (name === "sed" && w.includes("-n")) {
        const sp = sedSpans(w.filter((x) => !x.startsWith("-"))[1] ?? "");
        for (const t of pipe)
          if (t.shape === "whole") {
            t.shape = "range";
            if (sp?.length === 1 && !Number.isNaN(sp[0]?.to)) {
              t.from = sp[0]?.from;
              t.to = sp[0]?.to;
              t.len = (t.to ?? 0) - (t.from ?? 0) + 1;
            }
          }
      } else if (["rg", "grep", "awk", "wc", "cut", "sort", "uniq", "jq", "fx", "tr"].includes(name)) {
        for (const t of pipe) t.shape = "filtered";
      }
      continue;
    }
    flush();
    if (!READERS.has(name)) continue;
    if (name === "sed" && !w.includes("-n")) continue;
    if (w.some((x) => /^(\d?>>?|<<)/.test(x))) continue;
    const args = w.slice(1);
    if (name === "sed") {
      const scripts: string[] = [];
      const files: string[] = [];
      let sawScript = false;
      for (let i = 0; i < args.length; i++) {
        const x = args[i] as string;
        if (x === "-e") {
          scripts.push(args[++i] ?? "");
          sawScript = true;
        } else if (x.startsWith("-")) continue;
        else if (!sawScript) {
          scripts.push(x);
          sawScript = true;
        } else files.push(x);
      }
      const spans = sedSpans(scripts.join(";"));
      for (const f of files.filter(isTsJsFile)) {
        const t: ReadTarget = { file: f, shape: "range" };
        if (spans?.length === 1 && !Number.isNaN(spans[0]?.to)) {
          t.from = spans[0]?.from;
          t.to = spans[0]?.to;
          t.len = (t.to ?? 0) - (t.from ?? 0) + 1;
        } else if (spans && spans.every((x) => !Number.isNaN(x.to)))
          t.len = spans.reduce((a, x) => a + x.to - x.from + 1, 0);
        pipe.push(t);
      }
      continue;
    }
    const files = args.filter((x) => !x.startsWith("-") && isTsJsFile(x));
    for (const f of files) {
      if (name === "cat" || name === "nl" || name === "bat") pipe.push({ file: f, shape: "whole" });
      else if (name === "head") {
        const n = countArg(w);
        pipe.push({ file: f, shape: "range", from: 1, to: n, len: n });
      } else pipe.push({ file: f, shape: "range", len: countArg(w) });
    }
  }
  flush();
  const distinct = new Set(out.map((t) => t.file));
  if (distinct.size > 1 || (loop && out.length > 0))
    for (const t of out) t.multi = true;
  return out;
}

/** TS/JS files a shell command writes: `sed -i`, `perl -pi`, `>`/`tee`, a script with a write call. */
export function shellEditTargets(cmd: string): string[] {
  const out = new Set<string>();
  const codeWords = (ws: string[]) => ws.filter((x) => isTsJsFile(x.replace(/^\d?>>?/, "")));
  for (const s of splitCommand(cmd)) {
    const w = stripEnv(s.words);
    const name = w[0] ?? "";
    const inPlace =
      (name === "sed" || name === "perl" || name === "gsed") && w.some((x) => /^-[A-Za-z]*i/.test(x));
    if (inPlace) for (const f of codeWords(w.slice(1))) out.add(f);
    if (name === "tee") for (const f of codeWords(w.slice(1))) out.add(f);
    for (let i = 0; i < w.length; i++) {
      const x = w[i] as string;
      if (/^\d?>>?$/.test(x) && isTsJsFile(w[i + 1] ?? "")) out.add(w[i + 1] as string);
      else if (/^\d?>>?\S/.test(x) && isTsJsFile(x.replace(/^\d?>>?/, ""))) out.add(x.replace(/^\d?>>?/, ""));
    }
  }
  // A script (python/node/bun heredoc or -e) that writes files and names code files.
  if (/\b(python3?|node|bun|ruby|perl)\b/.test(cmd) && /write|replace\(|\.sub\(|open\([^)]*['"]w/.test(cmd))
    for (const m of cmd.matchAll(/[\w./@-]+\.(?:tsx?|jsx?|mjs|cjs|vue)\b/g)) out.add(m[0]);
  return [...out];
}

const HIT = /^(?:\.\/)?([^\s:]+\.(?:tsx?|jsx?|mjs|cjs|vue)):(\d+)[:-]/;
const BARE_HIT = /^(\d+)[:-]/;

/** Hit lines per file in search output (`path:line:` or, for a one-file search, `line:`). */
export function searchHits(output: string, oneFile?: string): Map<string, number[]> {
  const hits = new Map<string, number[]>();
  for (const line of output.split("\n")) {
    let m = HIT.exec(line);
    let file: string | undefined;
    let n: number | undefined;
    if (m) {
      file = m[1];
      n = Number(m[2]);
    } else if (oneFile && (m = BARE_HIT.exec(line))) {
      file = oneFile;
      n = Number(m[1]);
    } else {
      // `rg -l` style: a bare path counts as a hit with no line.
      const p = /^(?:\.\/)?(\S+\.(?:tsx?|jsx?|mjs|cjs|vue))$/.exec(line.trim());
      if (p) {
        const a = hits.get(p[1] as string) ?? [];
        hits.set(p[1] as string, a);
      }
      continue;
    }
    const a = hits.get(file as string) ?? [];
    a.push(n as number);
    hits.set(file as string, a);
  }
  return hits;
}

const TRACE = /([\w./@-]+\.(?:tsx?|jsx?|mjs|cjs))(?::|\()(\d+)/g;

/** `file:line` or `file(line,col)` in error or test output: files and lines it names. */
export function traceLines(output: string): Map<string, number[]> {
  const m = new Map<string, number[]>();
  if (!/error|Error|FAIL|fail|✗|\bat\s/.test(output)) return m;
  for (const x of output.matchAll(TRACE)) {
    const a = m.get(x[1] as string) ?? [];
    a.push(Number(x[2]));
    m.set(x[1] as string, a);
  }
  return m;
}

export const isListing = (cmd: string): boolean =>
  splitCommand(cmd).some((s) => {
    if (s.sep === "|") return false;
    const w = stripEnv(s.words);
    return ["ls", "find", "fd", "tree", "eza"].includes(w[0] ?? "") ||
      (w[0] === "rg" && w.includes("--files")) || (w[0] === "git" && w[1] === "ls-files");
  });

export const isTestFile = (p: string): boolean =>
  /[._-](test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|e2e|__mocks__|fixtures?)\//.test(p);

/** Path key for matching across commands: absolute and normalized. */
export function fileKey(file: string, base: string): string {
  return normalize(isAbsolute(file) ? file : join(base, file));
}

/** Working folder of a command: the transcript cwd plus a leading `cd X &&`. */
export function cmdBase(cmd: string, cwd: string): string {
  let base = cwd;
  for (const s of splitCommand(cmd)) {
    const w = stripEnv(s.words);
    if (w[0] === "cd" && w[1] && s.sep !== "|") base = fileKey(w[1].replace(/^~/, homedir()), base);
    else break;
  }
  return base;
}

/** Same file when the keys are equal, or one ends with the other on a path boundary. */
export function sameFile(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return l.endsWith(`/${s.replace(/^\/+/, "")}`) && s.split("/").filter(Boolean).length >= 2;
}

// ---------- events ----------

export type Kind = "read" | "search" | "list" | "edit" | "check" | "other";

export interface Ev {
  kind: Kind;
  agent: string;
  ts: number;
  reads: (ReadTarget & { key: string })[];
  edits: string[]; // keys
  hits: Map<string, number[]>; // search hits per key
  symbolSearch: boolean;
  trace: Map<string, number[]>;
  chars: number;
  outLines: number;
  maxLineNo: number; // Read tool / nl output: the last line number shown
  inWindow: boolean;
  tool: "shell" | "Read";
}

const callIds = new WeakMap<Ev, number>();
let nextCall = 0;
const callId = (ev: Ev): number => {
  let n = callIds.get(ev);
  if (n === undefined) {
    n = nextCall++;
    callIds.set(ev, n);
  }
  return n;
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

function rekey(m: Map<string, number[]>, base: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [f, l] of m) out.set(fileKey(f, base), l);
  return out;
}

/** Tool-call events of one transcript file, in order, results attached. */
export function parseTranscript(text: string, agent: string, seen: Set<string>, until: number): Ev[] {
  const evs: Ev[] = [];
  const byId = new Map<string, { ev: Ev; base: string; oneFile: string | undefined }>();
  for (const line of text.split("\n")) {
    if (!line) continue;
    const isA = line.includes('"type":"assistant"');
    const isU = !isA && line.includes('"tool_result"');
    if (!isA && !isU) continue;
    let e: { timestamp?: string; cwd?: string; message?: { content?: unknown } };
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const content = e.message?.content;
    if (!Array.isArray(content)) continue;
    for (const b of content as Block[]) {
      if (isU) {
        if (b.type !== "tool_result" || !b.tool_use_id) continue;
        const p = byId.get(b.tool_use_id);
        if (!p) continue;
        const out = resultText(b.content);
        const ev = p.ev;
        ev.chars = out.length;
        ev.outLines = out.split("\n").length;
        let last = 0;
        for (const m of out.matchAll(/^\s*(\d+)(?:→|\t)/gm)) last = Number(m[1]);
        ev.maxLineNo = last;
        if (ev.kind === "search") ev.hits = rekey(searchHits(out, p.oneFile), p.base);
        else if (ev.kind !== "read" && ev.kind !== "list") ev.trace = rekey(traceLines(out), p.base);
        continue;
      }
      if (b.type !== "tool_use" || !b.id || !b.name || seen.has(b.id)) continue;
      seen.add(b.id);
      const ts = e.timestamp ? Date.parse(e.timestamp) : Number.NaN;
      const cwd = e.cwd ?? "/";
      const input = b.input ?? {};
      const ev: Ev = {
        kind: "other",
        agent,
        ts,
        reads: [],
        edits: [],
        hits: new Map(),
        symbolSearch: false,
        trace: new Map(),
        chars: 0,
        outLines: 0,
        maxLineNo: 0,
        inWindow: !Number.isNaN(ts) && ts <= until,
        tool: b.name === "Read" ? "Read" : "shell",
      };
      let base = cwd;
      let oneFile: string | undefined;
      const fp = typeof input.file_path === "string" ? input.file_path : "";
      if (b.name === "Read" && isTsJsFile(fp)) {
        ev.kind = "read";
        const off = typeof input.offset === "number" ? input.offset : undefined;
        const lim = typeof input.limit === "number" ? input.limit : undefined;
        const t: ReadTarget =
          off === undefined && lim === undefined
            ? { file: fp, shape: "whole" }
            : { file: fp, shape: "range", from: off ?? 1, to: (off ?? 1) + (lim ?? 2000) - 1, len: lim ?? undefined };
        ev.reads.push({ ...t, key: fileKey(fp, cwd) });
      } else if (["Edit", "MultiEdit", "Write"].includes(b.name) && isTsJsFile(fp)) {
        ev.kind = "edit";
        ev.edits.push(fileKey(fp, cwd));
      } else if (b.name === "Grep") {
        ev.kind = "search";
        ev.symbolSearch = typeof input.pattern === "string" && isSymbolPattern(input.pattern);
        if (typeof input.path === "string" && isTsJsFile(input.path)) oneFile = input.path;
      } else if (b.name === "Glob") ev.kind = "list";
      else if (b.name === "Bash" && typeof input.command === "string") {
        const cmd = input.command;
        base = cmdBase(cmd, cwd);
        const edits = shellEditTargets(cmd);
        const pats = shellSearchPatterns(cmd);
        const reads = shellCodeRead(cmd) ? shellReadTargets(cmd) : [];
        if (edits.length) {
          ev.kind = "edit";
          ev.edits = edits.map((f) => fileKey(f, base));
        } else if (reads.length) {
          ev.kind = "read";
          ev.reads = reads.map((t) => ({ ...t, key: fileKey(t.file, base) }));
        } else if (pats.length) {
          ev.kind = "search";
          ev.symbolSearch = pats.some(isSymbolPattern);
          const files = splitCommand(cmd)
            .flatMap((s) => s.words)
            .filter((x) => isTsJsFile(x));
          if (files.length === 1) oneFile = files[0];
        } else if (isListing(cmd)) ev.kind = "list";
        else if (checkKinds(cmd).length) ev.kind = "check";
      }
      evs.push(ev);
      byId.set(b.id, { ev, base, oneFile });
    }
  }
  return evs;
}

// ---------- classification ----------

export type Before = "search-hit" | "trace" | "same-file-read" | "listing" | "none";
export type After = "edit-same" | "check" | "read-other" | "none";
export type Candidate = "a-def" | "b-outline-range" | "c-at-line" | "d-multi-def" | "e-none";

export interface ReadRow {
  call: number; // index of the tool call, to count calls
  tool: "shell" | "Read";
  shape: Shape;
  multi: boolean;
  test: boolean;
  tokens: number;
  fileLines?: number | undefined;
  rangeLen?: number | undefined;
  before: Before;
  aroundHit: boolean; // range holds a hit or trace line of the lead
  symbolLead: boolean; // the lead search was for a symbol name
  after: After;
  editLater: boolean; // the same agent edits the file later at all
  repeatInSession: boolean;
  rereadAfterOwnEdit: boolean;
  candidate: Candidate;
}

export const SMALL_FILE = 100; // lines: a whole read this small is cheap; nothing to gain
export const BEFORE_WINDOW = 5;
export const AFTER_WINDOW = 3;

const hitIn = (m: Map<string, number[]>, key: string): number[] | undefined => {
  for (const [k, v] of m) if (sameFile(k, key)) return v;
  return undefined;
};

export function candidateOf(r: Omit<ReadRow, "candidate">): Candidate {
  if (r.after === "edit-same") return "e-none";
  if (r.shape === "filtered") return "e-none";
  if (r.fileLines !== undefined && r.fileLines <= SMALL_FILE) return "e-none";
  if (r.multi && r.symbolLead) return "d-multi-def";
  if (r.before === "search-hit" && r.symbolLead) return "a-def";
  if ((r.before === "search-hit" || r.before === "trace") && (r.aroundHit || r.shape === "whole"))
    return "c-at-line";
  if (r.shape === "whole") return "b-outline-range";
  return "e-none"; // a range read with no lead: already narrow
}

/** Classifies the reads of one session (all its agents), events sorted by agent then order. */
export function classifySession(
  agents: Ev[][],
  lineCount: (key: string) => number | undefined,
): ReadRow[] {
  const rows: ReadRow[] = [];
  // Session-wide order for repeat reads.
  const all = agents.flatMap((evs) => evs.map((ev) => ev)).filter((e) => e.kind === "read");
  all.sort((a, b) => a.ts - b.ts);
  const firstReadTs = new Map<string, number>();
  for (const ev of all) for (const t of ev.reads) if (!firstReadTs.has(t.key)) firstReadTs.set(t.key, ev.ts);
  const knownLines = new Map<string, number>();
  for (const evs of agents)
    for (const ev of evs)
      if (ev.kind === "read" && ev.reads.length === 1 && ev.reads[0]?.shape === "whole") {
        const n = ev.maxLineNo || ev.outLines;
        const k = ev.reads[0].key;
        knownLines.set(k, Math.max(knownLines.get(k) ?? 0, n));
      }
  for (const evs of agents) {
    const lastEdit = new Map<string, number>(); // key -> index of the agent's last edit
    const lastRead = new Map<string, number>();
    evs.forEach((ev, i) => {
      if (ev.kind === "read" && ev.inWindow) {
        const per = Math.round(ev.chars / 4 / Math.max(1, ev.reads.length));
        for (const t of ev.reads) {
          const prev = evs.slice(Math.max(0, i - BEFORE_WINDOW), i).reverse();
          let before: Before = "none";
          let aroundHit = false;
          let symbolLead = false;
          const inRange = (lines: number[]) =>
            t.from !== undefined && t.to !== undefined && lines.some((n) => n >= t.from! && n <= t.to!);
          for (const p of prev) {
            const h = p.kind === "search" ? hitIn(p.hits, t.key) : undefined;
            if (h) {
              before = "search-hit";
              aroundHit = inRange(h);
              symbolLead = p.symbolSearch;
              break;
            }
            const tr = hitIn(p.trace, t.key);
            if (tr && tr.length) {
              before = "trace";
              aroundHit = inRange(tr);
              break;
            }
          }
          if (before === "none") {
            if (prev.some((p) => p.kind === "read" && p.reads.some((x) => sameFile(x.key, t.key))))
              before = "same-file-read";
            else if (prev.some((p) => p.kind === "list")) before = "listing";
          }
          const next = evs.slice(i + 1, i + 1 + AFTER_WINDOW);
          let after: After = "none";
          if (next.some((n) => n.kind === "edit" && n.edits.some((k) => sameFile(k, t.key)))) after = "edit-same";
          else if (next.some((n) => n.kind === "check")) after = "check";
          else if (next.some((n) => n.kind === "read" && n.reads.some((x) => !sameFile(x.key, t.key))))
            after = "read-other";
          const editLater = evs
            .slice(i + 1)
            .some((n) => n.kind === "edit" && n.edits.some((k) => sameFile(k, t.key)));
          const fileLines =
            t.shape === "whole" && ev.reads.length === 1
              ? ev.maxLineNo || ev.outLines
              : (knownLines.get(t.key) ?? lineCount(t.key));
          const le = lastEdit.get(t.key);
          const lr = lastRead.get(t.key);
          const base = {
            call: callId(ev),
            tool: ev.tool,
            shape: t.shape,
            multi: t.multi === true,
            test: isTestFile(t.key),
            tokens: per,
            fileLines,
            rangeLen: t.shape === "range" ? t.len : undefined,
            before,
            aroundHit,
            symbolLead,
            after,
            editLater,
            repeatInSession: (firstReadTs.get(t.key) ?? ev.ts) < ev.ts || (lr !== undefined && lr < i),
            rereadAfterOwnEdit: le !== undefined && (lr === undefined || le > lr),
          };
          rows.push({ ...base, candidate: candidateOf(base) });
        }
      }
      if (ev.kind === "read") for (const t of ev.reads) lastRead.set(t.key, i);
      if (ev.kind === "edit") for (const k of ev.edits) lastEdit.set(k, i);
    });
  }
  return rows;
}

// ---------- summary ----------

export const sizeBucket = (n?: number): string =>
  n === undefined ? "unknown" : n <= 100 ? "<=100" : n <= 300 ? "101-300" : n <= 1000 ? "301-1000" : ">1000";
export const lenBucket = (n?: number): string =>
  n === undefined ? "unknown" : n <= 30 ? "<=30" : n <= 80 ? "31-80" : n <= 200 ? "81-200" : ">200";

/** Tokens a helper would print instead of the read (assumption, see the S17 notes). */
export const DEF_TOKENS = 270; // S16: mean `groot def` output on 5 hono symbols (1,340 / 5)
export interface Assumptions {
  defTokens: number;
  outlineShare: number; // outline tokens as a share of the whole file
  rangeShare: number; // the follow-up range read as a share of the whole file
}

/** Tokens a candidate saves on one read (never below 0). */
export function saved(r: ReadRow, a: Assumptions): number {
  switch (r.candidate) {
    case "a-def":
    case "c-at-line":
      return Math.max(0, r.tokens - a.defTokens);
    case "d-multi-def":
      return Math.max(0, r.tokens - a.defTokens);
    case "b-outline-range":
      return r.shape === "whole"
        ? Math.round(r.tokens * (1 - a.outlineShare - a.rangeShare))
        : 0;
    default:
      return 0;
  }
}

type Agg = Record<string, { n: number; tok: number }>;
const bump = (m: Agg, k: string, tok: number) => {
  const c = m[k] ?? { n: 0, tok: 0 };
  c.n++;
  c.tok += tok;
  m[k] = c;
};

export function summarize(rows: ReadRow[], a: Assumptions) {
  const by = (f: (r: ReadRow) => string): Agg => {
    const m: Agg = {};
    for (const r of rows) bump(m, f(r), r.tokens);
    return m;
  };
  const savedBy: Record<string, number> = {};
  for (const r of rows) savedBy[r.candidate] = (savedBy[r.candidate] ?? 0) + saved(r, a);
  // Upper bound for read-to-edit: the edited part fits a def body (whole or range, file > SMALL_FILE).
  const editDefBound = rows
    .filter((r) => r.after === "edit-same" && r.shape !== "filtered" && (r.fileLines ?? 0) > SMALL_FILE)
    .reduce((s, r) => s + Math.max(0, r.tokens - a.defTokens), 0);
  const calls: Agg = {};
  const seenCall = new Map<number, { k: string; tok: number }>();
  for (const r of rows) {
    const c = seenCall.get(r.call) ?? { k: `${r.tool} ${r.multi ? "several files" : r.shape}`, tok: 0 };
    c.tok += r.tokens;
    seenCall.set(r.call, c);
  }
  for (const c of seenCall.values()) bump(calls, c.k, c.tok);
  return {
    readCalls: seenCall.size,
    callShape: calls,
    reads: rows.length,
    tokens: rows.reduce((s, r) => s + r.tokens, 0),
    shape: by((r) => `${r.shape}${r.multi ? " (in a several-file command)" : ""}`),
    fileSize: by((r) => sizeBucket(r.fileLines)),
    rangeLen: by((r) => (r.shape === "range" ? lenBucket(r.rangeLen) : "n/a")),
    before: by((r) => (r.before === "search-hit" || r.before === "trace" ? `${r.before}${r.aroundHit ? " (range holds the line)" : ""}${r.symbolLead ? " [symbol search]" : ""}` : r.before)),
    after: by((r) => r.after),
    editLater: by((r) => (r.editLater ? "edited later by the same agent" : "not edited later")),
    repeat: by((r) => (r.rereadAfterOwnEdit ? "re-read after own edit" : r.repeatInSession ? "repeat in session" : "first read")),
    test: by((r) => (r.test ? "test file" : "source file")),
    candidate: by((r) => r.candidate),
    candidateByShape: by((r) => `${r.candidate} / ${r.shape}${r.multi ? " multi" : ""}`),
    beforeAfter: by((r) => `${r.before} -> ${r.after}`),
    savedTokens: savedBy,
    editDefUpperBound: editDefBound,
    assumptions: a,
  };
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

const lineCache = new Map<string, number | undefined>();
function diskLines(key: string): number | undefined {
  if (lineCache.has(key)) return lineCache.get(key);
  let n: number | undefined;
  try {
    if (existsSync(key) && statSync(key).size < 5_000_000) n = readFileSync(key, "utf8").split("\n").length;
  } catch {
    n = undefined;
  }
  lineCache.set(key, n);
  return n;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      until: { type: "string" },
      json: { type: "string" },
      outlineShare: { type: "string" },
      rangeShare: { type: "string" },
    },
  });
  const root = values.root ?? join(homedir(), ".claude", "projects");
  const until = values.until ? Date.parse(values.until) : Infinity;
  const a: Assumptions = {
    defTokens: DEF_TOKENS,
    outlineShare: Number(values.outlineShare ?? 0.1),
    rangeShare: Number(values.rangeShare ?? 0.3),
  };
  const rows: ReadRow[] = [];
  let sessions = 0;
  for (const proj of readdirSync(root, { withFileTypes: true })) {
    if (!proj.isDirectory() || !proj.name.startsWith("-")) continue;
    const dir = join(root, proj.name);
    const seen = new Set<string>();
    const bySession = new Map<string, string[]>();
    for (const f of jsonlFiles(dir)) {
      const s = f.slice(dir.length + 1).split("/")[0]?.replace(/\.jsonl$/, "") ?? f;
      const l = bySession.get(s) ?? [];
      l.push(f);
      bySession.set(s, l);
    }
    for (const files of bySession.values()) {
      const agents = files.map((f) => parseTranscript(readFileSync(f, "utf8"), f, seen, until));
      const r = classifySession(agents, diskLines);
      if (r.length) sessions++;
      rows.push(...r);
    }
  }
  const out = { date: new Date().toISOString(), until: values.until ?? null, sessionsWithReads: sessions, ...summarize(rows, a) };
  const text = JSON.stringify(out, null, 1);
  if (values.json) writeFileSync(values.json, `${text}\n`);
  process.stdout.write(`${text}\n`);
}

if (import.meta.main) await main();
