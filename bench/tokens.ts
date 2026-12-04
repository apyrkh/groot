// Token benchmark: groot output vs a scripted `grep + read` baseline. A groot flow sends command
// lines to the MCP `groot` tool, by name, as the baseline starts from the name; a place is used
// only when the task gives one, or after groot listed several matches (the list is counted).
// Usage: bun run build && bun bench/tokens.ts   (writes bench/results/tokens.json)
// Tokenizer: gpt-tokenizer o200k_base. A proxy, not Claude's tokenizer.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { encode } from "gpt-tokenizer";
import { copyFixture, repoRoot, startClient } from "./client";
import {
  type Completeness,
  classify,
  escapeRe,
  followsNotes,
  nextStep,
  parseReferences,
  parseRename,
  renameFiles,
  rgFiles,
  type TaskNotes,
} from "./completeness";

const honoDir = join(repoRoot, "spikes/.cache/hono");
const clickDir = join(repoRoot, "spikes/.cache/click");
const tseDir = join(repoRoot, "spikes/.cache/tse");
const mockitoDir = join(repoRoot, "spikes/.cache/mockito");
// Python tasks need a language server: the repo's dev dependency, unless GROOT_PY_SERVER_PATH is set.
const pyEnv = {
  GROOT_PY_SERVER_PATH:
    process.env.GROOT_PY_SERVER_PATH ?? join(repoRoot, "node_modules/.bin/basedpyright-langserver"),
};
const tok = (s: string) => encode(s).length;
const WHOLE_FILE_MAX = 200;
const WINDOW = 30;

/** One `rg -n -w`. The pattern is a name (escaped, so it is matched as text) unless `regex`. */
function rg(
  cwd: string,
  pattern: string,
  path: string,
  extra: string[] = [],
  regex = false,
): [string, string] {
  const args = ["-n", "-w", "--sort", "path", ...extra, regex ? pattern : escapeRe(pattern), path];
  let out = "";
  try {
    out = execFileSync("rg", args, { cwd, encoding: "utf8", maxBuffer: 1 << 26 });
  } catch (e) {
    out = (e as { stdout?: string }).stdout ?? "";
  }
  return [`rg ${args.join(" ")}`, out.trimEnd()];
}

/**
 * Read tool output: numbered lines. Whole file when small, else a 30-line window that starts at
 * the doc comment above the declaration on `line` (an agent reads from the grep hit with offset/limit).
 */
function read(cwd: string, file: string, line: number): [string, string] {
  const lines = readFileSync(join(cwd, file), "utf8").split("\n");
  let from = 1;
  let to = lines.length;
  if (lines.length > WHOLE_FILE_MAX) {
    from = line;
    while (from > 1 && /^\s*(\/\*\*|\*)/.test(lines[from - 2] ?? "")) from--;
    to = Math.min(lines.length, from + WINDOW - 1);
  }
  const body = lines
    .slice(from - 1, to)
    .map((l, i) => `${String(from + i).padStart(6)}\t${l}`)
    .join("\n");
  return [`Read ${file} (lines ${from}-${to})`, body];
}

/** Read tool output for lines `from`-`to`, as an agent does with offset and limit. */
function readLines(cwd: string, file: string, from: number, to: number): [string, string] {
  const lines = readFileSync(join(cwd, file), "utf8").split("\n");
  const body = lines
    .slice(from - 1, to)
    .map((l, i) => `${String(from + i).padStart(6)}\t${l}`)
    .join("\n");
  return [`Read ${file} (lines ${from}-${to})`, body];
}

/** `git grep -n -p -w`: each hit with the line of its enclosing function above it. */
function gitGrep(cwd: string, name: string, path: string): [string, string] {
  const args = ["grep", "-n", "-p", "-w", name, "--", path];
  let out = "";
  try {
    out = execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 26 });
  } catch (e) {
    out = (e as { stdout?: string }).stdout ?? "";
  }
  return [`git ${args.join(" ")}`, out.trimEnd()];
}

/** The span an answer with a body prints: the file and lines of `(lines a-b)`. */
function bodySpan(output: string): { file: string; from: number; to: number } {
  const m =
    /(?:→|—) (?:\w+, )?(.+?):\d+:\d+(?: \(\+\d+ more definitions\))? \(lines (\d+)-(\d+)\)$/m.exec(
      output,
    );
  if (!m) throw new Error(`no body span in: ${output.split("\n")[0]}`);
  return { file: m[1] as string, from: Number(m[2]), to: Number(m[3]) };
}

/** Read tool output for the whole file, as an agent does to learn what a file holds. */
function readAll(cwd: string, file: string): [string, string] {
  const lines = readFileSync(join(cwd, file), "utf8").split("\n");
  const body = lines.map((l, i) => `${String(1 + i).padStart(6)}\t${l}`).join("\n");
  return [`Read ${file} (lines 1-${lines.length})`, body];
}

function lineOf(cwd: string, file: string, re: RegExp): number {
  const i = readFileSync(join(cwd, file), "utf8")
    .split("\n")
    .findIndex((l) => re.test(l));
  if (i < 0) throw new Error(`no line in ${file} for ${re}`);
  return i + 1;
}

/**
 * One tool call of a flow. `tool` is `groot` (the MCP tool), `rg`, `Read`, `Edit` or `tsc`. `turn`
 * is the round the call goes out in: a new turn only when the call needs an earlier output.
 */
interface Step {
  call: string;
  output: string;
  tool: string;
  turn: number;
  /** For a `groot` step: the command line that was sent. */
  command?: string;
}
interface Flow {
  tokens: number;
  /** Tool calls: every page, repeat call, `rg`, Read and Edit. */
  requests: number;
  /** The highest turn. */
  turns: number;
}
interface Result {
  id: number;
  task: string;
  repo: string;
  groot: Step[];
  baseline: Step[];
  grootTokens: number;
  /** groot tokens with references in the v0.1 form (snippets on); equal to grootTokens when no references step. */
  grootSnippetsTokens: number;
  baselineTokens: number;
  ratio: number;
  /** Today's groot path without the one-call options (tasks 33-35): the steps. */
  before?: Step[];
  /** Counts per flow. The steps of `groot`, `baseline` and `before` are the arrays above. */
  flows: { groot: Flow; baseline: Flow; before?: Flow };
  completeness?: TaskCompleteness;
}
type Client = Awaited<ReturnType<typeof startClient>>;
const sum = (steps: Step[]) => steps.reduce((n, s) => n + tok(s.call) + tok(s.output), 0);
const step = ([call, output]: [string, string], tool: string, turn = 1): Step => ({
  call,
  output,
  tool,
  turn,
});
const TOOL = "groot";
/** One command line through the `groot` tool. The call is counted as the client sends it. */
const gcmd = async (c: Client, command: string, turn = 1): Promise<Step> => ({
  call: `${TOOL} ${JSON.stringify({ command })}`,
  output: (await c.call(TOOL, { command })).trimEnd(),
  tool: TOOL,
  turn,
  command,
});

/** A word of a command line, quoted as groot quotes a word of a ready command. */
const q = (word: string) =>
  /^[\w./:@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

const LIST = /^(?:at least )?\d+ match(?:es)? for /;

/**
 * A command for a symbol by name. When groot lists several matches, the list is a step, and the
 * ready command of the match in `file` goes out in the next turn (with a file only, when the list
 * does not show that match). `base` is the command line that gave the answer, for paging.
 */
async function named(
  c: Client,
  /** The command line, by name only or with a place after the name. */
  line: (place?: string) => string,
  file: string,
  turn = 1,
): Promise<{ steps: Step[]; base: string; last: Step }> {
  const first = await gcmd(c, line(), turn);
  if (!LIST.test(first.output)) return { steps: [first], base: line(), last: first };
  const ready = first.output
    .split("\n")
    .map((l) => l.replace(/ {3}# .*$/, ""))
    .find((l) => l.startsWith("groot ") && l.includes(` ${q(file).replace(/'$/, "")}:`));
  const base = ready ?? line(q(file));
  const second = await gcmd(c, base, turn + 1);
  if (LIST.test(second.output)) throw new Error(`still a list for ${base}:\n${second.output}`);
  return { steps: [first, second], base, last: second };
}

/** A command with extra flags added to a resolved command line. */
const withFlags = (base: string, flags: string) => `${base} ${flags}`;
const flowOf = (steps: Step[]): Flow => ({
  tokens: sum(steps),
  requests: steps.length,
  turns: steps.reduce((n, s) => Math.max(n, s.turn), 0),
});

/** Where a task's completeness check runs: the workspace, the name and the oracle's globs. */
interface CheckCtx {
  cwd: string;
  name: string;
  globs: readonly string[];
  /** Check only this folder (relative to `cwd`): the oracle and the answer are cut to it. */
  under?: string;
}
const TS_GLOBS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"].map((e) => `*${e}`);
const tsGlobArgs = TS_GLOBS.flatMap((g) => ["--glob", g]);
const PY_GLOBS = ["*.py", "*.pyi"];
const JAVA_GLOBS = ["*.java"];
/** The final answer of a groot flow, for the completeness check. */
interface Answer {
  /** `rg -w` lines per file, taken before the first groot call (a rename changes the files). */
  oracle: Map<string, string[]>;
  found: Map<string, number>;
  named: Set<string>;
}

/**
 * The oracle of the completeness check: `rg -n -w` over the whole workspace with the task's
 * globs (ignored files skipped), as lines per file. It is not part of any flow.
 */
function oracleOf({ cwd, name, globs, under }: CheckCtx): Map<string, string[]> {
  const [, out] = rgMany(cwd, name, [under ? `./${under}` : "."], globs);
  const files = new Map<string, string[]>();
  for (const line of out.split("\n")) {
    const m = /^\.\/(.+?):\d+:/.exec(line);
    if (!m) continue;
    const f = m[1] as string;
    files.set(f, [...(files.get(f) ?? []), line.slice(2)]);
  }
  return files;
}

/** What a references or rename flow runs: the name, the file that holds it, and the flags. */
interface Target {
  cmd: "refs" | "rename";
  name: string;
  /** The file of the declaration: used only to pick a match from a list. */
  file: string;
  newName?: string;
  dryRun?: boolean;
}

/**
 * The groot flow of a references or rename task. It starts from the name; a list of several
 * matches is a step, and the ready command follows. Then it does what the answer says to reach
 * a full answer: pages to the end (page 1, then the other pages together), and follows a `not
 * searched` note: repeats the command up to the number it names (each answer in new turns), or
 * runs one `rg -w` over the named files (over the workspace when some are not named).
 */
async function follow(
  c: Client,
  t: Target,
  ctx: CheckCtx,
): Promise<{ steps: Step[]; answer: Answer; pages: Step[]; base: string }> {
  const oracle = oracleOf(ctx);
  const steps: Step[] = [];
  let turn = 1;
  const line = (place?: string) => {
    const at = place === undefined ? "" : ` ${place}`;
    return t.cmd === "refs"
      ? `refs ${q(t.name)}${at}`
      : `rename ${q(t.name)} ${q(t.newName as string)}${at}${t.dryRun ? " --dry-run" : ""}`;
  };
  let base: string | undefined;
  const callAll = async () => {
    let pages: Step[];
    if (base === undefined) {
      const first = await named(c, line, t.file, turn);
      base = first.base;
      steps.push(...first.steps.slice(0, -1));
      pages = [first.last];
    } else pages = [await gcmd(c, base, turn)];
    const at = pages[0]?.turn ?? turn;
    if (t.cmd === "refs") {
      const { total, size } = pageOf(pages[0]?.output ?? "");
      for (let offset = size; offset < total; offset += size)
        pages.push(await gcmd(c, withFlags(base, `--offset ${offset}`), at + 1));
    }
    steps.push(...pages);
    turn = pages.reduce((n, s) => Math.max(n, s.turn), 0) + 1;
    const outs = pages.map((p) => p.output);
    return {
      pages,
      parsed: t.cmd === "refs" ? parseReferences(outs) : parseRename(outs[0] as string),
    };
  };
  let last = await callAll();
  let repeats: number | undefined;
  const named_ = new Set<string>();
  while (followsNotes(t.cmd, t)) {
    const { files } = last.parsed.unsearched;
    const next = nextStep(last.parsed.unsearched, repeats);
    if (next.do === "stop") break;
    if (next.do === "repeat") {
      repeats = next.left;
      last = await callAll();
      continue;
    }
    for (const f of files) named_.add(f);
    const [call, out] = rgMany(ctx.cwd, ctx.name, next.paths, next.wide ? ctx.globs : []);
    steps.push({ call, output: out, tool: "rg", turn });
    for (const f of rgFiles(out)) named_.add(f.replace(/^\.\//, ""));
    break;
  }
  for (const f of last.parsed.unsearched.files) named_.add(f);
  const inside = (f: string) => ctx.under === undefined || f.startsWith(`${ctx.under}/`);
  const found = new Map([...last.parsed.files].filter(([f]) => inside(f)));
  const answer = { oracle, found, named: new Set([...named_].filter(inside)) };
  return { steps, answer, pages: last.pages, base: base as string };
}

/**
 * Total refs and page size of a first references page, read from its header: `(showing 1-100)`
 * gives the size; no range means the whole list is on the page.
 */
function pageOf(output: string): { total: number; size: number } {
  const head = output.split("\n")[0] ?? "";
  const total = Number(/(\d+) refs? in/.exec(head)?.[1] ?? 0);
  const range = /\(showing 1(?:-(\d+))?\)$/.exec(head);
  return { total, size: range ? Number(range[1] ?? 1) : Math.max(total, 1) };
}

/** A references command by name and the pages after it, by the header's range. */
async function refPages(c: Client, name: string, file: string): Promise<Step[]> {
  const first = await named(c, (place) => `refs ${q(name)}${place ? ` ${place}` : ""}`, file);
  const steps = [...first.steps];
  const { total, size } = pageOf(first.last.output);
  for (let offset = size; offset < total; offset += size)
    steps.push(await gcmd(c, withFlags(first.base, `--offset ${offset}`), first.last.turn + 1));
  return steps;
}

/** `rg -n -w` over several paths, with globs. */
function rgMany(
  cwd: string,
  pattern: string,
  paths: readonly string[],
  globs: readonly string[],
): [string, string] {
  const args = ["-n", "-H", "-w", "--sort", "path", ...globs.flatMap((g) => ["--glob", g])];
  args.push(escapeRe(pattern), ...paths);
  let out = "";
  try {
    out = execFileSync("rg", args, { cwd, encoding: "utf8", maxBuffer: 1 << 26 });
  } catch (e) {
    out = (e as { stdout?: string }).stdout ?? "";
  }
  return [`rg ${args.join(" ")}`, out.trimEnd()];
}

// All references, paged by the header's range, as an agent does after "(showing 1-100)".
async function refsAll(
  c: Client,
  t: Target,
  ctx: CheckCtx,
): Promise<{ steps: Step[]; answer: Answer; snippetsExtra: number }> {
  const { steps, answer, pages, base } = await follow(c, t, ctx);
  const { total, size } = pageOf(pages[0]?.output ?? "");
  // Like for like with the v0.1 form: the pages of the final answer with snippets forced on.
  const snip: Step[] = [await gcmd(c, withFlags(base, "--snippets"))];
  for (let offset = size; offset < total; offset += size)
    snip.push(await gcmd(c, withFlags(base, `--snippets --offset ${offset}`)));
  // Outputs only: v0.1 had snippets on by default, so its calls carried no snippets argument.
  const outs = (ss: Step[]) => ss.reduce((n, s) => n + tok(s.output), 0);
  return { steps, answer, snippetsExtra: outs(snip) - outs(pages) };
}

const results: Result[] = [];
function record(
  id: number,
  task: string,
  repo: string,
  groot: Step[],
  baseline: Step[],
  answer?: Answer,
  /** Extra tokens of the snippets form for the references step of this task. */
  snippetsExtra = 0,
  /** The `groot-before` flow (tasks 33-35). */
  before?: Step[],
) {
  const grootTokens = sum(groot);
  const baselineTokens = sum(baseline);
  results.push({
    id,
    task,
    repo,
    groot,
    baseline,
    grootTokens,
    grootSnippetsTokens: grootTokens + snippetsExtra,
    baselineTokens,
    ratio: Number((baselineTokens / grootTokens).toFixed(2)),
    ...(before ? { before } : {}),
    flows: {
      groot: flowOf(groot),
      baseline: flowOf(baseline),
      ...(before ? { before: flowOf(before) } : {}),
    },
    ...(answer === undefined ? {} : { completeness: check(id, answer, baseline) }),
  });
}

const notesPath = join(repoRoot, "bench/completeness-notes.json");
// Reviewed notes for `rg`-only files, by task id then file. A missing file means no notes.
const allNotes: Record<string, TaskNotes> = existsSync(notesPath)
  ? (JSON.parse(readFileSync(notesPath, "utf8")) as Record<string, TaskNotes>)
  : {};

interface TaskCompleteness extends Completeness {
  /** Found files where `rg -w` has more lines than groot has refs or edits: [rg lines, groot]. */
  lineGaps: Record<string, [number, number]>;
}
/** Up to 3 `rg` lines of each unexplained file, for the report. */
const unexplainedLines = new Map<number, Map<string, string>>();

/** The completeness check of one task: its oracle files sorted into classes (see `oracleOf`). */
function check(id: number, answer: Answer, baseline: Step[]): TaskCompleteness {
  const base = new Set<string>();
  for (const s of baseline) if (s.tool === "rg") for (const f of rgFiles(s.output)) base.add(f);
  const c = classify({
    oracle: [...answer.oracle.keys()],
    found: new Set(answer.found.keys()),
    named: answer.named,
    notes: allNotes[String(id)] ?? {},
    baseline: base,
  });
  const lineGaps: Record<string, [number, number]> = {};
  for (const f of c.found) {
    const g = answer.found.get(f) ?? 0;
    const r = answer.oracle.get(f)?.length ?? 0;
    if (r > g) lineGaps[f] = [r, g];
  }
  unexplainedLines.set(
    id,
    new Map(c.unexplained.map((f) => [f, (answer.oracle.get(f) ?? []).slice(0, 3).join("\n")])),
  );
  return { ...c, lineGaps };
}

// One edit call per file with replace_all, the cheapest way an agent renames in a file.
const editCall = (file: string, from: string, to: string) =>
  `Edit ${file} old_string=${JSON.stringify(from)} new_string=${JSON.stringify(to)} replace_all=true`;

/** Rename baseline: one `rg` (turn 1), a Read of each file (turn 2), one Edit per file (turn 3). */
function renameBaseline(cwd: string, from: string, to: string, [call, output]: [string, string]) {
  const files = renameFiles(output);
  const base: Step[] = [{ call, output, tool: "rg", turn: 1 }];
  for (const f of files) base.push(step(read(cwd, f, 1), "Read", 2));
  for (const f of files)
    base.push({
      call: editCall(f, from, to),
      output: "The file has been updated.",
      tool: "Edit",
      turn: 3,
    });
  return base;
}

/** A references task: the groot flow of `refsAll`, checked for completeness. */
async function refsTask(
  id: number,
  task: string,
  repo: string,
  c: Client,
  at: { name: string; file: string },
  where: { cwd: string; globs: readonly string[]; under?: string },
  baseline: Step[],
) {
  const { steps, answer, snippetsExtra } = await refsAll(
    c,
    { cmd: "refs", ...at },
    { ...where, name: at.name },
  );
  record(id, task, repo, steps, baseline, answer, snippetsExtra);
}

let schemaTokens = 0;
/** The server `instructions`: sent to the client once per session, like the tool list. */
let instructions = "";
const SCHEMA_BUDGET = 250;

async function fixtures() {
  const single = copyFixture("single");
  const mono = copyFixture("monorepo");
  const cs = await startClient(single);
  const cm = await startClient(mono).catch((e) => {
    cs.close();
    throw e;
  });
  try {
    schemaTokens = tok(JSON.stringify(await cs.listTools()));
    instructions = cs.instructions;
    // 1. definition (single)
    record(
      1,
      "definition of `add` from a call site",
      "single",
      // The task gives the call site, so the place is part of the first command.
      [await gcmd(cs, "def add src/index.ts:3 --no-body")],
      // The rg hit line already holds the declaration, which is all groot returns.
      [step(rg(single, "add", "src"), "rg")],
    );
    // 2. hover / type
    record(
      2,
      "type of `add` at a call site",
      "single",
      [await gcmd(cs, "hover add src/index.ts:3")],
      [step(rg(single, "add", "src"), "rg"), step(read(single, "src/math.ts", 1), "Read", 2)],
    );
    // 3. references, cross-package
    await refsTask(
      3,
      "all references of `computeTotal` across 3 packages",
      "monorepo",
      cm,
      { name: "computeTotal", file: "packages/core/src/index.ts" },
      { cwd: mono, globs: TS_GLOBS },
      [step(rg(mono, "computeTotal", "packages"), "rg")],
    );
    // 4. diagnostics after an edit (the edit itself is not counted for either side)
    const mathPath = join(single, "src/math.ts");
    writeFileSync(mathPath, readFileSync(mathPath, "utf8").replace("): number {", "): string {"));
    const tsc = join(repoRoot, "node_modules/typescript-6/bin/tsc");
    let tscOut = "";
    try {
      execFileSync("node", [tsc, "--noEmit", "-p", "."], { cwd: single, encoding: "utf8" });
    } catch (e) {
      tscOut = ((e as { stdout?: string }).stdout ?? "").trimEnd();
    }
    record(
      4,
      "diagnostics after changing a return type (2 affected files)",
      "single",
      [await gcmd(cs, "check src/math.ts src/index.ts src/other.ts")],
      [{ call: "tsc --noEmit -p .", output: tscOut, tool: "tsc", turn: 1 }],
    );
    // 11. diagnostics in a noisier small project: 7 extra clean files (9 clean in all) and three files with 21 old errors,
    // plus the same return-type edit. The baseline counts calls the same way as task 4.
    const noisy = copyFixture("single");
    const writeSrc = (name: string, text: string) => writeFileSync(join(noisy, "src", name), text);
    const cleanNames = Array.from({ length: 7 }, (_, i) => `util${i + 1}.ts`);
    for (const [i, n] of cleanNames.entries())
      writeSrc(n, `export const value${i + 1} = ${i + 1};\n`);
    // Three old files with 7 type errors each (21 old errors in all).
    const legacyNames = ["legacy1.ts", "legacy2.ts", "legacy3.ts"];
    for (const n of legacyNames) {
      const lines = ['import { add } from "./math";'];
      for (let i = 0; i < 7; i++) {
        lines.push(
          [
            `export const s${i}: number = "text";`,
            `export const n${i}: string = ${i};`,
            `export const b${i}: boolean = ${i + 1};`,
            `export const c${i} = add("${i}", 2);`,
            `export const l${i}: string[] = [${i}];`,
            `export const u${i}: number = undefined;`,
            `export const o${i}: { a: number } = { a: "x" };`,
          ][i] as string,
        );
      }
      writeSrc(n, `${lines.join("\n")}\n`);
    }
    const noisyMath = join(noisy, "src/math.ts");
    writeFileSync(noisyMath, readFileSync(noisyMath, "utf8").replace("): number {", "): string {"));
    let noisyOut = "";
    try {
      execFileSync("node", [tsc, "--noEmit", "-p", "."], { cwd: noisy, encoding: "utf8" });
    } catch (e) {
      noisyOut = ((e as { stdout?: string }).stdout ?? "").trimEnd();
    }
    const cn = await startClient(noisy);
    try {
      record(
        11,
        "diagnostics in a noisier small project (21 old errors, 9 clean files)",
        "single+",
        [
          await gcmd(
            cn,
            `check ${["math.ts", "index.ts", "other.ts", ...legacyNames, ...cleanNames].map((n) => `src/${n}`).join(" ")}`,
          ),
        ],
        [{ call: "tsc --noEmit -p .", output: noisyOut, tool: "tsc", turn: 1 }],
      );
    } finally {
      cn.close();
    }
    // 5. rename across packages (applied). Baseline: rg + read each file + one edit per line.
    const base = renameBaseline(
      mono,
      "computeTotal",
      "sumItems",
      rg(mono, "computeTotal", "packages"),
    );
    const ren = await follow(
      cm,
      {
        cmd: "rename",
        name: "computeTotal",
        file: "packages/core/src/index.ts",
        newName: "sumItems",
      },
      { cwd: mono, name: "computeTotal", globs: TS_GLOBS },
    );
    record(
      5,
      "rename `computeTotal` to `sumItems` across 3 packages",
      "monorepo",
      ren.steps,
      base,
      ren.answer,
    );
  } finally {
    cs.close();
    cm.close();
  }
}

async function hono() {
  const c = await startClient(honoDir);
  try {
    const base = "src/hono-base.ts";
    const composeLine = lineOf(honoDir, base, /compose\(matchResult/);
    record(
      6,
      "definition of `compose` from a call site",
      "hono",
      [await gcmd(c, `def compose ${base}:${composeLine} --no-body`)],
      [step(rg(honoDir, "compose", "src", ["--glob", "!*.test.*"]), "rg")],
    );
    const gpLine = lineOf(honoDir, base, /this\.getPath = /);
    // The line holds `getPath` three times. The first answer is for the first one and names the
    // columns of the others; the imported function (the one the baseline reads) is the last.
    const hover1 = await gcmd(c, `hover getPath ${base}:${gpLine}`);
    const cols = /\(\d+ more on line: cols ([\d, ]+)\)/.exec(hover1.output)?.[1]?.split(", ");
    if (!cols) throw new Error(`no "more on line" note in: ${hover1.output}`);
    record(
      7,
      "type of the imported `getPath` function at a use site",
      "hono",
      [hover1, await gcmd(c, `hover getPath ${base}:${gpLine}:${cols.at(-1)}`, 2)],
      [
        step(rg(honoDir, "getPath", base), "rg"),
        // The import points to utils/url.ts; find the declaration line there, then read it.
        step(rg(honoDir, "getPath", "src/utils/url.ts"), "rg", 2),
        step(
          read(
            honoDir,
            "src/utils/url.ts",
            lineOf(honoDir, "src/utils/url.ts", /export const getPath =/),
          ),
          "Read",
          3,
        ),
      ],
    );
    await refsTask(
      8,
      "all references of class `HTTPException`",
      "hono",
      c,
      { name: "HTTPException", file: "src/http-exception.ts" },
      { cwd: honoDir, globs: TS_GLOBS },
      [step(rg(honoDir, "HTTPException", "src"), "rg")],
    );
    const mpLine = lineOf(honoDir, "src/utils/url.ts", /export const mergePath/);
    await refsTask(
      9,
      "all references of `mergePath` (two functions share the name)",
      "hono",
      c,
      { name: "mergePath", file: "src/utils/url.ts" },
      { cwd: honoDir, globs: TS_GLOBS },
      [step(rg(honoDir, "mergePath", "src"), "rg")],
    );
    // 12-13. outline vs a Read of the whole file (what an agent does to learn the file's shape).
    record(
      12,
      "outline of a 564-line file (`hono-base.ts`) vs Read of the whole file",
      "hono",
      [await gcmd(c, `outline ${base}`)],
      [step(readAll(honoDir, base), "Read")],
    );
    record(
      13,
      "outline of a 798-line file (`context.ts`) vs Read of the whole file",
      "hono",
      [await gcmd(c, "outline src/context.ts")],
      [step(readAll(honoDir, "src/context.ts"), "Read")],
    );
    // 14-15. `brief` vs the three commands an agent runs to learn a symbol: definition, hover and
    // the first page of references (the count and some users). Both sides are groot flows.
    /** One command for a symbol, with the list and the ready command when the name has several matches. */
    const cmdFor = async (cmd: string, name: string, file: string, place?: string, flags = "") => {
      const tail = flags === "" ? "" : ` ${flags}`;
      if (place !== undefined) return [await gcmd(c, `${cmd} ${q(name)} ${place}${tail}`)];
      return (await named(c, (p) => `${cmd} ${q(name)}${p ? ` ${p}` : ""}${tail}`, file)).steps;
    };
    const briefOf = async (id: number, task: string, name: string, file: string, place?: string) =>
      record(id, task, "hono", await cmdFor("brief", name, file, place), [
        ...(await cmdFor("def", name, file, place, "--no-body")),
        ...(await cmdFor("hover", name, file, place)),
        ...(await cmdFor("refs", name, file, place)),
      ]);
    // `compose` at its call site: the brief hovers at the declaration, the baseline at the call site.
    await briefOf(
      14,
      "`brief` of `compose` vs definition + hover + references",
      "compose",
      base,
      `${base}:${composeLine}`,
    );
    await briefOf(
      15,
      "`brief` of class `HTTPException` vs definition + hover + references",
      "HTTPException",
      "src/http-exception.ts",
    );
    // 16-17. `symbols` vs an rg for the declaration, when the agent has no file yet.
    // The baseline already knows it is a declaration, and which keywords can start one.
    const declRe = "(class|interface|type|enum|function|const|let|var|namespace) ";
    const symbolOf = async (id: number, name: string, desc: string) =>
      record(
        id,
        `find ${desc} \`${name}\` by name (no file known)`,
        "hono",
        [await gcmd(c, `symbols ${q(name)}`)],
        [step(rg(honoDir, `${declRe}${escapeRe(name)}`, "src", [], true), "rg")],
      );
    await symbolOf(16, "HTTPException", "class");
    await symbolOf(17, "mergePath", "function");
    // 33-34, 37: the one-call options. `before` is the groot path without them: the same call,
    // then a Read of exactly the body's lines (optimistic for it).
    const composeAt = `def compose ${base}:${composeLine}`;
    const body33 = await gcmd(c, composeAt);
    const s33 = bodySpan(body33.output);
    record(
      33,
      "body of `compose` from its call site",
      "hono",
      [body33],
      [
        step(rg(honoDir, "compose", "src", ["--glob", "!*.test.*"]), "rg"),
        step(
          read(honoDir, s33.file, lineOf(honoDir, s33.file, /export const compose =/)),
          "Read",
          2,
        ),
      ],
      undefined,
      0,
      [
        await gcmd(c, `${composeAt} --no-body`),
        step(readLines(honoDir, s33.file, s33.from, s33.to), "Read", 2),
      ],
    );
    const url = "src/utils/url.ts";
    const brief34 = await cmdFor("brief", "mergePath", url, undefined, "--body");
    const s34 = bodySpan(brief34.at(-1)?.output ?? "");
    const before34 = await cmdFor("brief", "mergePath", url);
    record(
      34,
      "body and users of `mergePath`",
      "hono",
      brief34,
      [step(rg(honoDir, "mergePath", "src"), "rg"), step(read(honoDir, url, mpLine), "Read", 2)],
      undefined,
      0,
      [
        ...before34,
        step(
          readLines(honoDir, s34.file, s34.from, s34.to),
          "Read",
          (before34.at(-1)?.turn ?? 1) + 1,
        ),
      ],
    );
    record(37, "which functions use `mergePath`", "hono", await refPages(c, "mergePath", url), [
      step(gitGrep(honoDir, "mergePath", "src"), "git grep"),
    ]);
    // 10. diagnostics after an edit; the edit is reverted in finally.
    const urlPath = join(honoDir, "src/utils/url.ts");
    const orig = readFileSync(urlPath, "utf8");
    // The clone is shared with spikes/: restore the file on Ctrl-C too.
    const restore = () => {
      writeFileSync(urlPath, orig);
      process.exit(130);
    };
    process.once("SIGINT", restore);
    process.once("SIGTERM", restore);
    try {
      writeFileSync(
        urlPath,
        orig.replace(
          "export const getPath = (request: Request): string =>",
          "export const getPath = (request: Request): number =>",
        ),
      );
      let out = "";
      try {
        execFileSync(
          join(honoDir, "node_modules/.bin/tsc"),
          ["--noEmit", "-p", "tsconfig.build.json"],
          {
            cwd: honoDir,
            encoding: "utf8",
            maxBuffer: 1 << 26,
          },
        );
      } catch (e) {
        out = ((e as { stdout?: string }).stdout ?? "").trimEnd();
      }
      record(
        10,
        "diagnostics after changing `getPath` return type (1 changed file, 1 dependent)",
        "hono",
        [await gcmd(c, `check src/utils/url.ts ${base}`)],
        [{ call: "tsc --noEmit -p tsconfig.build.json", output: out, tool: "tsc", turn: 1 }],
      );
    } finally {
      writeFileSync(urlPath, orig);
      process.off("SIGINT", restore);
      process.off("SIGTERM", restore);
    }
  } finally {
    c.close();
  }
}

// Python tasks on the click repo (src/click, 17 files, 12.8k lines). Not installed: the server
// reads the source tree, and the baseline is rg and Read on the same tree.
async function click() {
  const c = await startClient(clickDir, "node", pyEnv);
  try {
    const core = "src/click/core.py";
    const useLine = lineOf(clickDir, core, /with augment_usage_errors\(self\)/);
    record(
      18,
      "definition of `augment_usage_errors` from a call site",
      "click",
      [await gcmd(c, `def augment_usage_errors ${core}:${useLine} --no-body`)],
      [step(rg(clickDir, "augment_usage_errors", "src"), "rg")],
    );
    record(
      19,
      "type and docs of `augment_usage_errors` at a call site",
      "click",
      [await gcmd(c, `hover augment_usage_errors ${core}:${useLine}`)],
      [
        step(rg(clickDir, "augment_usage_errors", "src"), "rg"),
        step(read(clickDir, core, lineOf(clickDir, core, /^def augment_usage_errors/)), "Read", 2),
      ],
    );
    const exFile = "src/click/exceptions.py";
    await refsTask(
      20,
      "all references of class `ClickException`",
      "click",
      c,
      { name: "ClickException", file: exFile },
      { cwd: clickDir, globs: PY_GLOBS },
      [step(rg(clickDir, "ClickException", "src"), "rg")],
    );
    await refsTask(
      21,
      "all references of class `Context`",
      "click",
      c,
      { name: "Context", file: core },
      { cwd: clickDir, globs: PY_GLOBS },
      [step(rg(clickDir, "Context", "src"), "rg")],
    );
    for (const [id, file] of [
      [22, "src/click/parser.py"],
      [23, "src/click/types.py"],
    ] as const) {
      const lines = readFileSync(join(clickDir, file), "utf8").split("\n").length;
      record(
        id,
        `outline of a ${lines}-line file (\`${file.split("/").pop()}\`) vs Read of the whole file`,
        "click",
        [await gcmd(c, `outline ${file}`)],
        [step(readAll(clickDir, file), "Read")],
      );
    }
    const byName = async (cmd: string, name: string, file: string, flags = "") =>
      (
        await named(
          c,
          (p) => `${cmd} ${q(name)}${p ? ` ${p}` : ""}${flags === "" ? "" : ` ${flags}`}`,
          file,
        )
      ).steps;
    record(
      24,
      "`brief` of class `ClickException` vs definition + hover + references",
      "click",
      await byName("brief", "ClickException", exFile),
      [
        ...(await byName("def", "ClickException", exFile, "--no-body")),
        ...(await byName("hover", "ClickException", exFile)),
        ...(await byName("refs", "ClickException", exFile)),
      ],
    );
    // 35, 38: the one-call options, as tasks 33 and 37.
    const augAt = `def augment_usage_errors ${core}:${useLine}`;
    const body35 = await gcmd(c, augAt);
    const s35 = bodySpan(body35.output);
    const augDef = lineOf(clickDir, core, /^def augment_usage_errors/);
    record(
      35,
      "body of `augment_usage_errors` from its call site",
      "click",
      [body35],
      [
        step(rg(clickDir, "augment_usage_errors", "src"), "rg"),
        step(read(clickDir, core, augDef), "Read", 2),
      ],
      undefined,
      0,
      [
        await gcmd(c, `${augAt} --no-body`),
        step(readLines(clickDir, s35.file, s35.from, s35.to), "Read", 2),
      ],
    );
    record(
      38,
      "which functions use `augment_usage_errors`",
      "click",
      await refPages(c, "augment_usage_errors", core),
      [step(gitGrep(clickDir, "augment_usage_errors", "src"), "git grep")],
    );
    record(
      25,
      "find class `BadParameter` by name (no file known)",
      "click",
      [await gcmd(c, "symbols BadParameter")],
      [step(rg(clickDir, "(class|def) BadParameter", "src", [], true), "rg")],
    );
  } finally {
    c.close();
  }
}

/** Python rename on the small fixture; the baseline is the same rg + Read + Edit flow as task 5. */
async function pythonFixture() {
  const dir = copyFixture("python");
  const c = await startClient(dir, "node", pyEnv);
  try {
    const base = renameBaseline(
      dir,
      "apply_discount",
      "discounted",
      rg(dir, "apply_discount", ".", ["--glob", "*.py"]),
    );
    const ren = await follow(
      c,
      { cmd: "rename", name: "apply_discount", file: "shop/pricing.py", newName: "discounted" },
      { cwd: dir, name: "apply_discount", globs: PY_GLOBS },
    );
    record(
      26,
      "rename `apply_discount` to `discounted` across 3 files",
      "python",
      ren.steps,
      base,
      ren.answer,
    );
  } finally {
    c.close();
  }
}

/**
 * Tasks 27-28: a copy of the monorepo fixture with tests in layouts that the TS provider does not
 * know by name, each using `computeTotal`. Made at run time, so the test fixtures stay as they are.
 */
async function testLayouts() {
  const dir = copyFixture("monorepo");
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  const json = (o: object) => `${JSON.stringify(o, null, 2)}\n`;
  const use = (from: string, name: string) =>
    `import { computeTotal } from "${from}";\n\nexport const ${name} = computeTotal([7]);\n`;
  // A test folder with a test config that nothing links.
  put(
    "packages/app-a/tsconfig.test.json",
    json({
      extends: "./tsconfig.json",
      compilerOptions: { noEmit: true },
      include: ["src", "test"],
    }),
  );
  put("packages/app-a/test/total.test.ts", use("../../core/src/index", "fromTest"));
  // A `__tests__` folder left out of tsconfig.json, with no test config (a vitest-style layout).
  const bConfig = join(dir, "packages/app-b/tsconfig.json");
  const b = JSON.parse(readFileSync(bConfig, "utf8")) as Record<string, unknown>;
  writeFileSync(bConfig, json({ ...b, exclude: ["src/__tests__"] }));
  put("packages/app-b/src/__tests__/total.test.ts", use("../../../core/src/index", "fromUnit"));
  // A root folder with its own tsconfig.json that nothing references.
  put(
    "e2e/tsconfig.json",
    json({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        types: [],
        noEmit: true,
      },
      include: ["."],
    }),
  );
  put("e2e/total.e2e.ts", use("../packages/core/src/index", "fromE2e"));
  // A plain script.
  put("scripts/check.mjs", use("../packages/core/src/index.js", "fromScript"));

  const c = await startClient(dir);
  try {
    const at = { name: "computeTotal", file: "packages/core/src/index.ts" };
    const where = { cwd: dir, globs: TS_GLOBS };
    // The baselines search the whole copy: the layouts are spread over the workspace.
    await refsTask(
      27,
      "all references of `computeTotal`, tests in 4 unknown layouts",
      "layouts",
      c,
      at,
      where,
      [step(rg(dir, "computeTotal", "."), "rg")],
    );
    // A dry run lists the edits; `rg` lists the same lines.
    const dry = await follow(
      c,
      { cmd: "rename", ...at, newName: "sumItems", dryRun: true },
      { ...where, name: "computeTotal" },
    );
    record(
      28,
      "rename `computeTotal` dry run, tests in 4 unknown layouts",
      "layouts",
      dry.steps,
      [step(rg(dir, "computeTotal", "."), "rg")],
      dry.answer,
    );
  } finally {
    c.close();
  }
}

/** Tasks 29-30 on typescript-eslint (about 19 packages), the large monorepo of S1 and S4. */
async function tse() {
  const c = await startClient(tseDir);
  try {
    const where = { cwd: tseDir, globs: TS_GLOBS };
    const gps = "packages/utils/src/eslint-utils/getParserServices.ts";
    await refsTask(
      29,
      "all references of `getParserServices` (barrel re-export, 3 packages)",
      "tse",
      c,
      { name: "getParserServices", file: gps },
      where,
      [step(rg(tseDir, "getParserServices", "packages", tsGlobArgs), "rg")],
    );
    const pred = "packages/type-utils/src/predicates.ts";
    await refsTask(
      30,
      "all references of `isTypeAnyType` (2 packages)",
      "tse",
      c,
      { name: "isTypeAnyType", file: pred },
      where,
      [step(rg(tseDir, "isTypeAnyType", "packages", tsGlobArgs), "rg")],
    );
  } finally {
    c.close();
  }
}

/**
 * Tasks 31-32 on mockito (Gradle, 24 subprojects), the repo of S7b. jdtls imports the build
 * first: a warm-up repeats a call until the answer is not "importing" (not counted).
 */
async function mockito() {
  const c = await startClient(mockitoDir, "node", {
    ...(process.env.GROOT_JAVA_HOME ? { GROOT_JAVA_HOME: process.env.GROOT_JAVA_HOME } : {}),
  });
  try {
    const mm = "mockito-core/src/main/java/org/mockito/plugins/MockMaker.java";
    const mmLine = lineOf(mockitoDir, mm, /^public interface MockMaker/);
    for (let i = 0; i < 40; i++) {
      const command = `refs MockMaker ${mm}:${mmLine} --limit 1`;
      const out = await c.call(TOOL, { command }, 120_000);
      if (!/is importing the project/.test(out)) break;
    }
    await refsTask(
      31,
      "all references of interface `MockMaker` (Gradle, 24 subprojects)",
      "mockito",
      c,
      { name: "MockMaker", file: mm },
      { cwd: mockitoDir, globs: JAVA_GLOBS },
      [step(rg(mockitoDir, "MockMaker", ".", ["--glob", "*.java"]), "rg")],
    );
    // About 650 files name `Mockito` only in imports, Javadoc or strings: the check is limited
    // to the subproject of the S7b misses.
    const under = "mockito-integration-tests/junit-jupiter-parallel-tests";
    const mo = "mockito-core/src/main/java/org/mockito/Mockito.java";
    await refsTask(
      32,
      "references of class `Mockito` (checked in junit-jupiter-parallel-tests)",
      "mockito",
      c,
      { name: "Mockito", file: mo },
      { cwd: mockitoDir, globs: JAVA_GLOBS, under },
      // The baseline searches the whole repo, as groot does; only the check is limited.
      [step(rg(mockitoDir, "Mockito", ".", ["--glob", "*.java"]), "rg")],
    );
  } finally {
    c.close();
  }
}

/** True when a jdtls launcher is configured or on PATH. */
function hasJdtls(): boolean {
  if (process.env.GROOT_JDTLS_PATH) return existsSync(process.env.GROOT_JDTLS_PATH);
  try {
    execFileSync("which", ["jdtls"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const HONO_SHA = "717dc17cb80bff270ddc557614fe3c3e1b916a1f";
const MOCKITO_SHA = "32938e6e79f1a650fff2ffe099a10b2c5cd7aee8";
const CLICK_SHA = "08b803cf32ceb2ae6a772c62d5da42757a897d44";
const TSE_SHA = "904973196321a8b480ae4da7414c7dfbd2dbc9ac";
const headOf = (dir: string) =>
  execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
await fixtures();
if (existsSync(join(honoDir, "node_modules"))) {
  const head = headOf(honoDir);
  if (head !== HONO_SHA) throw new Error(`hono clone is at ${head}, expected ${HONO_SHA}`);
  await hono();
} else console.error("hono clone missing: tasks 6-10 and 12-13 skipped (see spikes/README.md)");

if (existsSync(join(clickDir, "pyproject.toml"))) {
  const head = headOf(clickDir);
  if (head !== CLICK_SHA) throw new Error(`click clone is at ${head}, expected ${CLICK_SHA}`);
  await click();
} else console.error("click clone missing: tasks 18-25 skipped (see spikes/README.md)");
await pythonFixture();
await testLayouts();
if (existsSync(join(tseDir, "node_modules"))) {
  const head = headOf(tseDir);
  if (head !== TSE_SHA) throw new Error(`tse clone is at ${head}, expected ${TSE_SHA}`);
  await tse();
} else console.error("typescript-eslint clone missing: tasks 29-30 skipped (see spikes/README.md)");
const tokensPath = join(repoRoot, "bench/results/tokens.json");
// Java is frozen: its tasks run only when asked for (the import takes minutes). When they do
// not run, the results hold no Java rows: rows of the typed tools are never mixed in.
if (process.env.BENCH_JAVA !== "1") {
  console.error("tasks 31-32 (Java) skipped: set BENCH_JAVA=1 to run them");
} else if (!existsSync(join(mockitoDir, "settings.gradle.kts"))) {
  console.error("mockito clone missing: tasks 31-32 skipped (see spikes/README.md)");
} else if (!hasJdtls()) {
  console.error("jdtls not found (GROOT_JDTLS_PATH, PATH): tasks 31-32 skipped");
} else {
  const head = headOf(mockitoDir);
  if (head !== MOCKITO_SHA) throw new Error(`mockito clone is at ${head}, expected ${MOCKITO_SHA}`);
  await mockito();
}

results.sort((a, b) => a.id - b.id);
const fresh = results;
const instructionsTokens = tok(instructions);
// Paid once per session: the tool list and the server instructions.
const sessionTokens = schemaTokens + instructionsTokens;
// The C7 task set: its token numbers and summary keys stay comparable with earlier runs.
const C7_LAST = 26;
const c7 = fresh.filter((r) => r.id <= C7_LAST);
// The one-call tasks (D3 item 6) are summed in their own key only.
const ONE_CALL = new Set([33, 34, 35, 37, 38]);
const oneCall = fresh.filter((r) => ONE_CALL.has(r.id));
const main = fresh.filter((r) => !ONE_CALL.has(r.id));
function summarize() {
  const pick = (max: number) => fresh.filter((r) => r.id <= max);
  const f = (rs: Result[], key: "grootTokens" | "grootSnippetsTokens") => {
    const g = rs.reduce((n, r) => n + r[key], 0) + sessionTokens;
    const b = rs.reduce((n, r) => n + r.baselineTokens, 0);
    return { groot: g, baseline: b, ratio: Number((b / g).toFixed(2)) };
  };
  return {
    tasks1to11: f(pick(11), "grootTokens"),
    tasks1to11LikeForLike: f(pick(11), "grootSnippetsTokens"),
    all: f(c7, "grootTokens"),
    allLikeForLike: f(c7, "grootSnippetsTokens"),
  };
}

type Side = "groot" | "baseline";
const calls = (rs: Result[], side: Side) => ({
  requests: rs.reduce((n, r) => n + r.flows[side].requests, 0),
  turns: rs.reduce((n, r) => n + r.flows[side].turns, 0),
});
const checked = fresh.filter((r) => r.completeness !== undefined);
const count = (
  k: "found" | "named" | "explained" | "knownMiss" | "unexplained" | "grootOnly" | "stale",
) => checked.reduce((n, r) => n + (r.completeness?.[k].length ?? 0), 0);
// Notes of tasks that ran but have no completeness check are stale too.
const ran = new Set(fresh.map((r) => String(r.id)));
const orphanNotes = Object.keys(allNotes).filter(
  (id) => ran.has(id) && !checked.some((r) => String(r.id) === id),
);

const out = {
  api: "command API: every groot step is a command line sent to the MCP tool `groot`, by name",
  tokenizer: "gpt-tokenizer o200k_base (proxy, not Claude's tokenizer)",
  honoSha: HONO_SHA,
  clickSha: CLICK_SHA,
  tseSha: TSE_SHA,
  mockitoSha: MOCKITO_SHA,
  // Paid once per session by groot, not per task. Not in the per-task counts.
  schemaTokens,
  schemaBudget: SCHEMA_BUDGET,
  // The server `instructions` (the MCP form of the block and the language server lines).
  instructionsTokens,
  instructionsChars: instructions.length,
  // Tasks 1-26 (the C7 set).
  totals: {
    groot: c7.reduce((n, r) => n + r.grootTokens, 0),
    baseline: c7.reduce((n, r) => n + r.baselineTokens, 0),
    grootSnippets: c7.reduce((n, r) => n + r.grootSnippetsTokens, 0),
  },
  // C7 "overall ratio" over tasks 1-26, with the schema and the instructions paid once, in the current form and like for like (snippets form).
  summary: {
    ...summarize(),
    // Requests and turns per side, summed over tasks.
    requests: {
      tasks1to26: { groot: calls(c7, "groot"), baseline: calls(c7, "baseline") },
      all: { groot: calls(main, "groot"), baseline: calls(main, "baseline") },
    },
    // All tasks that ran but the one-call tasks; groot tokens with the schema and the instructions once.
    v2: (() => {
      const g = main.reduce((n, r) => n + r.grootTokens, 0) + sessionTokens;
      const b = main.reduce((n, r) => n + r.baselineTokens, 0);
      return {
        tasks: main.length,
        groot: { tokens: g, ...calls(main, "groot") },
        baseline: { tokens: b, ...calls(main, "baseline") },
        ratio: Number((b / g).toFixed(2)),
      };
    })(),
    // The one-call tasks (33-35, 37-38): groot, today's groot path (33-35) and the baseline,
    // without the schema.
    oneCall: (() => {
      const flow = (side: "groot" | "baseline" | "before") => {
        const rs = oneCall.filter((r) => r.flows[side] !== undefined);
        return {
          tasks: rs.length,
          tokens: rs.reduce((n, r) => n + (r.flows[side]?.tokens ?? 0), 0),
          requests: rs.reduce((n, r) => n + (r.flows[side]?.requests ?? 0), 0),
          turns: rs.reduce((n, r) => n + (r.flows[side]?.turns ?? 0), 0),
        };
      };
      return { groot: flow("groot"), before: flow("before"), baseline: flow("baseline") };
    })(),
    // The Java tasks (31-32, mockito with jdtls), when they ran; groot tokens without the schema.
    ...(() => {
      const rs = results.filter((r) => r.repo === "mockito");
      if (rs.length === 0) return {};
      const g = rs.reduce((n, r) => n + r.grootTokens, 0);
      const b = rs.reduce((n, r) => n + r.baselineTokens, 0);
      return {
        java: { tasks: rs.length, groot: g, baseline: b, ratio: Number((b / g).toFixed(2)) },
      };
    })(),
    // Files per class over the checked tasks.
    completeness: {
      tasks: checked.length,
      oracle: checked.reduce((n, r) => n + (r.completeness?.oracle ?? 0), 0),
      found: count("found"),
      named: count("named"),
      explained: count("explained"),
      knownMiss: count("knownMiss"),
      unexplained: count("unexplained"),
      grootOnly: count("grootOnly"),
      stale: count("stale"),
      baselineMisses: checked.reduce(
        (n, r) => n + (r.completeness?.baseline?.misses.length ?? 0),
        0,
      ),
      baselineFalseHits: checked.reduce(
        (n, r) => n + (r.completeness?.baseline?.falseHits.length ?? 0),
        0,
      ),
    },
  },
  // The steps of flows.groot and flows.baseline are the `groot` and `baseline` arrays of each result.
  results,
};
writeFileSync(tokensPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(
  "| # | task | repo | groot | baseline | ratio | groot req | groot turns | baseline req | baseline turns |",
);
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const r of results) {
  const { groot: g, baseline: b } = r.flows;
  console.log(
    `| ${r.id} | ${r.task} | ${r.repo} | ${r.grootTokens} | ${r.baselineTokens} | ${r.ratio}x | ${g.requests} | ${g.turns} | ${b.requests} | ${b.turns} |`,
  );
}
console.log(
  `totals (tasks 1-${C7_LAST}): groot ${out.totals.groot}, baseline ${out.totals.baseline}; once per session: tool schema ${schemaTokens}, instructions ${instructionsTokens}`,
);
console.log(
  "with the schema and the instructions once (groot, baseline, ratio):",
  JSON.stringify(summarize()),
);
console.log("requests and turns:", JSON.stringify(out.summary.requests));
console.log("all tasks (v2):", JSON.stringify(out.summary.v2));
console.log("one-call tasks:", JSON.stringify(out.summary.oneCall));
for (const r of oneCall) {
  const b = r.flows.before;
  if (b)
    console.log(`task ${r.id} before: ${b.tokens} tokens, ${b.requests} req, ${b.turns} turns`);
}
console.log(`tool schema: ${schemaTokens} / ${SCHEMA_BUDGET} tokens`);
console.log(`instructions: ${instructionsTokens} tokens, ${instructions.length} characters`);

// Completeness report.
console.log(
  "\n| # | oracle | found | named | explained | known miss | unexplained | groot-only | baseline misses | baseline false hits |",
);
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const r of checked) {
  const c = r.completeness as TaskCompleteness;
  console.log(
    `| ${r.id} | ${c.oracle} | ${c.found.length} | ${c.named.length} | ${c.explained.length} | ${c.knownMiss.length} | ${c.unexplained.length} | ${c.grootOnly.length} | ${c.baseline?.misses.length ?? 0} | ${c.baseline?.falseHits.length ?? 0} |`,
  );
}
let failed = false;
for (const r of checked) {
  const c = r.completeness as TaskCompleteness;
  const notes = allNotes[String(r.id)] ?? {};
  for (const f of c.knownMiss) console.log(`task ${r.id}: known miss ${f} (${notes[f]?.why})`);
  for (const f of c.grootOnly) console.log(`task ${r.id}: groot-only ${f}`);
  for (const [f, [rgN, g]] of Object.entries(c.lineGaps))
    console.log(`task ${r.id}: ${f}: ${rgN} rg lines, ${g} groot refs`);
  for (const f of c.unexplained) {
    failed = true;
    console.error(`task ${r.id}: unexplained ${f}`);
    for (const l of (unexplainedLines.get(r.id)?.get(f) ?? "").split("\n")) console.error(`  ${l}`);
  }
  for (const f of c.stale) {
    failed = true;
    console.error(`task ${r.id}: stale note ${f} (${notes[f]?.kind}: ${notes[f]?.why})`);
  }
}
for (const id of orphanNotes) {
  failed = true;
  console.error(`task ${id}: has notes but no completeness check`);
}
if (schemaTokens > SCHEMA_BUDGET) {
  console.error("tool schema is over the budget");
  failed = true;
}
if (failed) process.exit(1);
