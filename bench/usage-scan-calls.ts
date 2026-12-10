// The call log of one transcript thread and the counts that need the calls around a call: lists of
// several matches and what follows, same-file reads after a groot call, share of navigation,
// durations. Pure functions; usage-scan.ts feeds them. Keeps file names in memory only. Not shipped.

export type Item =
  | { k: "groot"; cmd: string; args: string[]; files: string[] }
  | { k: "read"; files: string[]; range?: boolean } // range: a part of the file, not from line 1
  | { k: "search"; pattern: string };

export interface GrootList {
  name: string;
  files: string[]; // files named by the suggested commands
}

// One tool call of a thread, in order.
export interface CallRec {
  ts: number;
  rts?: number | undefined; // time of the tool result
  items: Item[]; // the parts of the call, in order
  lists: GrootList[];
  answerFiles?: string[]; // TS/JS files named in the result text of a groot call
}

export interface ListStats {
  total: number;
  ran: number; // ran a command the list suggested
  byHand: number; // read a file of the list or searched for the name
  none: number;
}
export interface SameFileStat {
  calls: number;
  known: number; // calls with a file known from the arguments or the answer
  followed: number;
}
export interface FollowStats {
  lists: ListStats;
  sameFile: Record<string, SameFileStat>;
  rangeAfterGroot: number; // range reads of a file that a groot answer of the last 1-3 calls named
}
export const newFollowStats = (): FollowStats => ({
  lists: { total: 0, ran: 0, byHand: 0, none: 0 },
  sameFile: {},
  rangeAfterGroot: 0,
});

// The number of tool calls after a call that count as "the next calls".
export const WINDOW = 3;

// The value at a key; made and stored when missing.
export function slot<T>(m: Record<string, T>, k: string, make: () => T): T {
  let v = m[k];
  if (v === undefined) {
    v = make();
    m[k] = v;
  }
  return v;
}

// ---------- paths ----------

const normPath = (p: string): string => {
  let x = p.split(":")[0] as string;
  while (x.startsWith("./") || x.startsWith("../")) x = x.slice(x.indexOf("/") + 1);
  return x;
};

// Equal after dropping `./` and `../` prefixes, or one ends with the other.
export function samePath(a: string, b: string): boolean {
  const x = normPath(a);
  const y = normPath(b);
  if (!x || !y) return false;
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

// A place in a groot command: a path or `file:line`.
export const isPlace = (x: string): boolean => x.includes("/") || /:\d+/.test(x);

const hasExt = (x: string): boolean => /\.[A-Za-z0-9]+$/.test(x);

// Files a groot command names in its arguments.
export function grootFiles(cmd: string, args: string[]): string[] {
  const a = args.filter((x) => !x.startsWith("-"));
  const colon = (x: string) => x.split(":")[0] as string;
  let fs: string[] = [];
  if (cmd === "outline" || cmd === "check") fs = a.filter(hasExt);
  else if (cmd === "at") fs = a.map(colon);
  else if (cmd === "grep") fs = a.slice(1).filter(hasExt);
  else if (cmd === "refs") fs = a.slice(1).map(colon);
  else if (cmd === "def")
    fs = a.filter((x) => x.includes("/") || /\.\w+(:\d+)?$/.test(x)).map(colon);
  return fs.filter((f) => f !== "");
}

const ANSWER_FILE =
  /(?:^|[\s(])((?:\.{1,2}\/)*[\w@.-]+(?:\/[\w@.-]+)*\.(?:tsx?|jsx?|mjs|cjs|vue))(?=[:\s,)]|$)/gm;

// TS/JS files named in the text of a groot answer (`src/a.ts:40`, `src/a.ts — 9 symbols`).
export function answerFiles(text: string): string[] {
  return [...new Set([...text.matchAll(ANSWER_FILE)].map((m) => m[1] as string))];
}

const DEF_HEAD = /^(\S+) → (\S+?):\d+:\d+ \(lines? \d+/gm;

// Files in the answer of `groot def`, for the names the command asked for.
export function defResultFiles(text: string, args: string[]): string[] {
  const names = new Set(args.filter((x) => !x.startsWith("-")));
  const out: string[] = [];
  for (const m of text.matchAll(DEF_HEAD)) {
    const name = m[1] as string;
    if (names.has(name) || names.has(name.split(".").pop() as string)) out.push(m[2] as string);
  }
  return out;
}

// ---------- lists of several matches ----------

const LIST_HEAD =
  /^(?:at least )?\d+ match(?:es)? for "([^"]*)"; (?:the search was cut, so more may exist; )?run one:/;

// "Several matches" lists in the text of an answer, with the files their commands name.
export function findLists(text: string): GrootList[] {
  const out: GrootList[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = LIST_HEAD.exec(lines[i] as string);
    if (!m) continue;
    const files: string[] = [];
    for (let j = i + 1; j < lines.length && (lines[j] as string).startsWith("groot "); j++) {
      const words = (lines[j] as string).split("   #")[0]?.trim().split(/\s+/) ?? [];
      for (const w of words.slice(2)) if (isPlace(w)) files.push(w.split(":")[0] as string);
    }
    out.push({ name: m[1] as string, files });
  }
  return out;
}

// ---------- what follows a call ----------

// Walks one thread and adds the counts that need the next calls to `out`. Reads the log, keeps nothing.
export function followUps(recs: readonly CallRec[], out: FollowStats): void {
  for (let i = 0; i < recs.length; i++) {
    const rec = recs[i] as CallRec;
    const next = recs.slice(i + 1, i + 1 + WINDOW);
    for (const list of rec.lists) {
      out.lists.total++;
      const ran = next.some((r) =>
        r.items.some(
          (it) => it.k === "groot" && it.args.includes(list.name) && it.args.some(isPlace),
        ),
      );
      const byHand = next.some((r) =>
        r.items.some(
          (it) =>
            (it.k === "read" && it.files.some((f) => list.files.some((g) => samePath(f, g)))) ||
            (it.k === "search" && it.pattern.includes(list.name)),
        ),
      );
      if (ran) out.lists.ran++;
      else if (byHand) out.lists.byHand++;
      else out.lists.none++;
    }
    const before = recs.slice(Math.max(0, i - WINDOW), i);
    for (const it of rec.items) {
      if (it.k !== "read" || !it.range) continue;
      const named = before.some((r) =>
        (r.answerFiles ?? []).some((g) => it.files.some((f) => samePath(f, g))),
      );
      if (named) out.rangeAfterGroot++;
    }
    rec.items.forEach((it, j) => {
      if (it.k !== "groot") return;
      const s = slot(out.sameFile, it.cmd, () => ({ calls: 0, known: 0, followed: 0 }));
      s.calls++;
      if (it.files.length === 0) return;
      s.known++;
      const reads = (r: CallRec, from = 0) =>
        r.items
          .slice(from)
          .some((x) => x.k === "read" && x.files.some((f) => it.files.some((g) => samePath(f, g))));
      if (reads(rec, j + 1) || next.some((r) => reads(r))) s.followed++;
    });
  }
}

// ---------- share of navigation ----------

export interface NavCount {
  grootRead: number; // groot def, outline, at
  grootSearch: number; // groot grep, refs, symbols
  grootCheck: number; // groot check
  oldRead: number; // Read tool, cat, sed -n, head, tail on TS/JS files
  oldSearch: number; // rg and grep
  oldCheck: number; // tsc and typecheck scripts
}
export const newNav = (): NavCount => ({
  grootRead: 0,
  grootSearch: 0,
  grootCheck: 0,
  oldRead: 0,
  oldSearch: 0,
  oldCheck: 0,
});

export function mergeNav(into: NavCount, n: NavCount): void {
  for (const k of Object.keys(into) as (keyof NavCount)[]) into[k] += n[k];
}

// Which pair a groot command counts in, if any.
export function navKind(cmd: string): "grootRead" | "grootSearch" | "grootCheck" | null {
  if (cmd === "def" || cmd === "outline" || cmd === "at") return "grootRead";
  if (cmd === "grep" || cmd === "refs" || cmd === "symbols") return "grootSearch";
  if (cmd === "check") return "grootCheck";
  return null;
}

// [groot, groot + old way] for each pair and in total.
export function navShares(
  n: NavCount,
): Record<"read" | "search" | "check" | "total", [number, number]> {
  const read: [number, number] = [n.grootRead, n.grootRead + n.oldRead];
  const search: [number, number] = [n.grootSearch, n.grootSearch + n.oldSearch];
  const check: [number, number] = [n.grootCheck, n.grootCheck + n.oldCheck];
  return {
    read,
    search,
    check,
    total: [read[0] + search[0] + check[0], read[1] + search[1] + check[1]],
  };
}

// ---------- durations ----------

export function quantile(xs: readonly number[], p: number): number | undefined {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))];
}
