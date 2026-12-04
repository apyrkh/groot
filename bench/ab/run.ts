// Agent A/B test: runs Claude Code headless on fixed tasks in four arms (plain, plain+groot, rich,
// rich+groot) and checks each result. Not shipped; never part of `bun run verify`.
//
// Usage (from the repo root):
//   bun bench/ab/run.ts --self-test                 no model: every check fails, then passes on its reference
//   bun bench/ab/run.ts --probe                     no model: isolation probe against a local fake API
//   bun bench/ab/run.ts --dry-run --campaign pilot  no model: the plan, commands and estimate
//   bun bench/ab/run.ts --campaign pilot            real runs (spends money or plan usage)
//   bun bench/ab/run.ts --report --campaign pilot   rebuild bench/results/ab-pilot.json from the records
//   bun bench/ab/run.ts --supersede --campaign full --tasks a --arms b
//                                                   no model: mark the finished runs of these cells
//                                                   for a re-run (the ledger keeps their $)
// Options: --tasks a,b  --arms plain,rich  --repeats N  --model sonnet  --effort medium
//          --cap 5  --per-run-cap 1.5  --seed s  --confirm-spend (required for the full campaign)
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { cliPath, repoRoot } from "../client";
import { buildArm, cleanEnv, javaEnvOf, mcpConfig, SETTINGS, SHIM_SCRIPT } from "./arms";
import { appendLedger, doneIds, MARGIN_USD, nextRunCap, readLedger, spentUsd } from "./budget";
import { judgeProbe, probeEnv, runClaude, startFakeApi } from "./probe";
import {
  aggregate,
  baselineTable,
  median,
  privacyScan,
  type RunRecord,
  useRateTable,
} from "./report";
import { selfTest } from "./selftest";
import {
  ALL_ARMS,
  ARMS,
  type Arm,
  checkStart,
  hasGroot,
  hasInstr,
  hasMap,
  parseStream,
} from "./stream";
import { type Kind, TASKS, type Task, taskById } from "./tasks";
import {
  addInstructions,
  checkClone,
  cleanup,
  git,
  MAP_INSTRUCTION,
  makeCopy,
  type Repo,
  SHAS,
  TEMP_PREFIX,
  workDiff,
  writeInstructions,
} from "./workspace";

const abDir = import.meta.dir;
const guidancePath = join(abDir, "rich-guidance.md");
// groot's own dev dependency, as in bench/tokens.ts.
const pyServerPath = join(repoRoot, "node_modules/.bin/basedpyright-langserver");
const javaEnv = javaEnvOf(process.env);
// S13 (code-map-spike): the spike proxy that adds `code_map` to groot, for the map arm only.
const mapServerPath = join(repoRoot, "spikes/s13/server.ts");
const RUN_TIMEOUT_MS = 15 * 60_000;

interface Preset {
  tasks: string[];
  repeats: number;
  cap: number;
  perRunCap: number;
  /** Default arms; the default for other presets is `ARMS`. */
  arms?: Arm[];
}
// The five noisy tasks of bench-noisy-tasks, all kept. `noisy-pilot` is the plain-only pilot (results file).
const NOISY_TASKS = [
  "hono-get-callers",
  "click-invoke-callers",
  "mockito-mock-answer",
  "tse-typename-rename",
  "hono-static-callers",
];
const PRESETS: Record<string, Preset> = {
  pilot: { tasks: ["hono-callers", "hono-rename"], repeats: 1, cap: 5, perRunCap: 1.5 },
  "noisy-pilot": { tasks: NOISY_TASKS, repeats: 5, cap: 6, perRunCap: 1.5 },
  noisy: { tasks: NOISY_TASKS, repeats: 5, cap: 6, perRunCap: 1.5 },
  // Plain baselines are not re-run: they come from `ab-noisy-pilot.json` and `ab-full.json`.
  rerun: {
    tasks: [...NOISY_TASKS, "hono-rename", "click-rename", "hono-callers"],
    repeats: 5,
    cap: 3,
    perRunCap: 0.5,
    arms: ["plain+groot+instr"],
  },
  // file-rename (D6 item 2): one file move, with and without groot.
  move: {
    tasks: ["hono-move-url"],
    repeats: 5,
    cap: 1.5,
    perRunCap: 0.5,
    arms: ["plain", "plain+groot+instr"],
  },
  // code-actions (D7 item 5): fix imports after a code move, with and without groot.
  // Historical: the tool was removed in v0.7; the groot arm now has no such tool.
  imports: {
    tasks: ["vue-fix-imports"],
    repeats: 5,
    cap: 1.5,
    perRunCap: 0.5,
    arms: ["plain", "plain+groot+instr"],
  },
  // S13 code-map-spike (D8 item 4): exploration tasks; groot as shipped vs groot plus the map.
  codemap: {
    tasks: ["hono-request-flow", "tse-parser-option"],
    repeats: 5,
    cap: 3,
    perRunCap: 0.4,
    arms: ["plain", "plain+groot+instr", "plain+groot+instr+map"],
  },
  full: {
    tasks: TASKS.filter(
      (t) =>
        !NOISY_TASKS.includes(t.id) &&
        !["hono-move-url", "vue-fix-imports", "hono-request-flow", "tse-parser-option"].includes(
          t.id,
        ),
    ).map((t) => t.id),
    repeats: 5,
    cap: 100,
    perRunCap: 1.5,
  },
};

// Design Decision 11, used until a campaign has real costs: $ and minutes per run by task kind.
const DESIGN_ESTIMATE = { answer: { usd: 0.2, min: 3 }, code: { usd: 0.65, min: 4 } };
const kindGroup = (k: Kind) => (k === "find" || k === "explain" ? "answer" : "code");

const { values: opt } = parseArgs({
  options: {
    campaign: { type: "string", default: "pilot" },
    tasks: { type: "string" },
    arms: { type: "string" },
    repeats: { type: "string" },
    model: { type: "string", default: "sonnet" },
    effort: { type: "string", default: "medium" },
    cap: { type: "string" },
    "per-run-cap": { type: "string" },
    seed: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    "self-test": { type: "boolean", default: false },
    supersede: { type: "boolean", default: false },
    probe: { type: "boolean", default: false },
    report: { type: "boolean", default: false },
    "confirm-spend": { type: "boolean", default: false },
  },
});

const campaign = opt.campaign ?? "pilot";
const preset = PRESETS[campaign];
if (!preset) {
  throw new Error(`unknown campaign ${campaign}: use ${Object.keys(PRESETS).join(" or ")}`);
}
const taskIds = opt.tasks ? opt.tasks.split(",") : preset.tasks;
const tasks = taskIds.map(taskById);
const arms = (opt.arms ? opt.arms.split(",") : (preset.arms ?? [...ARMS])) as Arm[];
for (const a of arms) if (!ALL_ARMS.includes(a)) throw new Error(`unknown arm ${a}`);
const repeats = Number(opt.repeats ?? preset.repeats);
const capUsd = Number(opt.cap ?? preset.cap);
const perRunCapUsd = Number(opt["per-run-cap"] ?? preset.perRunCap);
const model = opt.model ?? "sonnet";
const effort = opt.effort ?? "medium";
const seed = opt.seed ?? campaign;
const runsDir = join(abDir, "runs", campaign);
const ledgerPath = join(runsDir, "ledger.jsonl");
const recordsPath = join(runsDir, "records.jsonl");
const resultsPath = join(repoRoot, "bench/results", `ab-${campaign}.json`);

// ---- helpers ----

function sh(cmd: string, args: string[], cwd = repoRoot): string {
  return execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

function claudeVersion(): string {
  return /^([\d.]+)/.exec(sh("claude", ["--version"]).trim())?.[1] ?? "unknown";
}

function buildGroot(): { version: string; commit: string } {
  const r = spawnSync("bun", ["run", "build"], { cwd: repoRoot, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`groot build failed:\n${r.stderr}`);
  const version = (
    JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      version: string;
    }
  ).version;
  const commit = git(repoRoot, ["rev-parse", "--short", "HEAD"]).trim();
  return { version, commit };
}

function makeShimDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ab-shim-")));
  for (const name of ["rg", "fd"]) {
    writeFileSync(join(dir, name), SHIM_SCRIPT(name));
    chmodSync(join(dir, name), 0o755);
  }
  return dir;
}

function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

interface PlanItem {
  id: string;
  task: Task;
  arm: Arm;
  repeat: number;
}

/** Per repeat, the task x arm list shuffled with a fixed seed. */
function plan(): PlanItem[] {
  const out: PlanItem[] = [];
  for (let r = 1; r <= repeats; r++) {
    const items = tasks.flatMap((task) =>
      arms.map((arm) => ({ id: `${task.id}.${arm}.r${r}`, task, arm, repeat: r })),
    );
    const rand = mulberry32(hash(`${seed}:${r}`));
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [items[i], items[j]] = [items[j] as PlanItem, items[i] as PlanItem];
    }
    out.push(...items);
  }
  return out;
}

function readRecords(path = recordsPath): RunRecord[] {
  if (!existsSync(path)) return [];
  const byId = new Map<string, RunRecord>();
  for (const l of readFileSync(path, "utf8").split("\n")) {
    if (l.trim()) {
      const r = JSON.parse(l) as RunRecord;
      byId.set(r.id, r);
    }
  }
  return [...byId.values()];
}

function armFiles(dir: string, arm: Arm): { settingsPath: string; mcpPath: string } {
  mkdirSync(dir, { recursive: true });
  const settingsPath = join(dir, "settings.json");
  const mcpPath = join(dir, "mcp.json");
  writeFileSync(settingsPath, JSON.stringify(SETTINGS));
  writeFileSync(
    mcpPath,
    JSON.stringify(mcpConfig(arm, cliPath, pyServerPath, javaEnv, mapServerPath)),
  );
  return { settingsPath, mcpPath };
}

/** Clean trees of the clones and the groot repo: a run must change neither. */
function outsideState(): string {
  const repos = [...new Set(tasks.map((t) => t.repo))];
  return [
    git(repoRoot, ["status", "--porcelain"]),
    ...repos.map((r) => git(join(repoRoot, "spikes/.cache", r), ["status", "--porcelain"])),
  ].join("\n");
}

// ---- estimate ----

function estimate(items: PlanItem[]): string {
  const pilot = readRecords(join(abDir, "runs/pilot/records.jsonl")).filter((r) => r.valid);
  const kindOf = (id: string) => kindGroup(taskById(id).kind);
  const per = (g: "answer" | "code") => {
    const rs = pilot.filter((r) => kindOf(r.task) === g);
    if (rs.length === 0) return { ...DESIGN_ESTIMATE[g], from: "design estimate" };
    return {
      usd: median(rs.map((r) => r.costUsd)),
      min: median(rs.map((r) => r.wallMs / 60_000)),
      from: `pilot median of ${rs.length} runs`,
    };
  };
  const a = per("answer");
  const c = per("code");
  let usd = 0;
  let min = 0;
  for (const it of items) {
    const e = kindOf(it.task.id) === "answer" ? a : c;
    usd += e.usd;
    min += e.min;
  }
  return [
    `estimate: $${usd.toFixed(2)} for ${items.length} runs, about ${(min / 60).toFixed(1)} h one at a time`,
    `  find/explain: $${a.usd.toFixed(2)} and ${a.min.toFixed(1)} min per run (${a.from})`,
    `  refactor/fix: $${c.usd.toFixed(2)} and ${c.min.toFixed(1)} min per run (${c.from})`,
    `  cap $${capUsd.toFixed(2)}, per-run cap $${perRunCapUsd.toFixed(2)}, margin $${MARGIN_USD.toFixed(2)}`,
  ].join("\n");
}

// ---- one real run ----

interface RunCtx {
  shimDir: string;
  guidance: string;
  version: string;
}

/** A run's record, and the $ to book in the ledger: the reported cost, or the run's cap when the
 *  run ended with no result event (killed or crashed), so the campaign cap still holds. */
async function runOne(
  it: PlanItem,
  maxBudgetUsd: number,
  ctx: RunCtx,
): Promise<{ rec: RunRecord; bookedUsd: number }> {
  const runDir = join(runsDir, it.id);
  rmSync(runDir, { recursive: true, force: true });
  const ws = makeCopy(it.task.repo);
  try {
    it.task.setup?.(ws.dir);
    if (hasInstr(it.arm)) addInstructions(ws.dir, hasMap(it.arm) ? MAP_INSTRUCTION : "");
    const files = armFiles(runDir, it.arm);
    const cmd = buildArm({
      arm: it.arm,
      prompt: it.task.prompt,
      model,
      effort,
      maxBudgetUsd,
      guidance: ctx.guidance,
      ...files,
      shimDir: ctx.shimDir,
      basePath: process.env.PATH ?? "",
    });
    const env = { ...cleanEnv(process.env), ...cmd.env };
    const t0 = performance.now();
    const out = await new Promise<{ stdout: string; invalid: string[]; timedOut: boolean }>(
      (resolve) => {
        const child = spawn("claude", cmd.args, {
          cwd: ws.dir,
          env,
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        let invalid: string[] = [];
        let checked = false;
        let timedOut = false;
        let settled = false;
        child.stdout.on("data", (c: Buffer) => {
          stdout += c.toString();
          if (!checked && stdout.includes("\n")) {
            const start = parseStream(stdout).start;
            if (start) {
              checked = true;
              invalid = checkStart(start, it.arm, model);
              if (invalid.length > 0) child.kill("SIGTERM");
            }
          }
        });
        child.stderr.on("data", (c: Buffer) => {
          stderr += c.toString();
        });
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGTERM");
        }, RUN_TIMEOUT_MS);
        child.on("error", (e) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ stdout, invalid: [`claude did not start: ${e.message}`], timedOut });
        });
        child.on("close", () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          writeFileSync(join(runDir, "stream.jsonl"), stdout);
          writeFileSync(join(runDir, "stderr.txt"), stderr);
          if (!checked) invalid = checkStart(parseStream(stdout).start, it.arm, model);
          resolve({ stdout, invalid, timedOut });
        });
      },
    );
    const wallMs = performance.now() - t0;
    const m = parseStream(out.stdout);
    const valid = out.invalid.length === 0;
    let check = { pass: false, reason: "invalid run: not checked" };
    if (valid && out.timedOut) check = { pass: false, reason: "timeout" };
    else if (valid) {
      try {
        check = it.task.check(ws.dir, m.finalText);
      } catch (e) {
        check = { pass: false, reason: `check error: ${(e as Error).message}` };
      }
    }
    writeFileSync(join(runDir, "diff.patch"), workDiff(ws.dir));
    const scrub = (s: string) => s.split(ws.base).join("<copy>");
    const record: RunRecord = {
      id: it.id,
      task: it.task.id,
      arm: it.arm,
      repeat: it.repeat,
      model,
      effort,
      version: ctx.version,
      valid,
      invalidReasons: out.invalid.map(scrub),
      pass: valid && check.pass,
      checkReason: scrub(check.reason.split("\n")[0] ?? ""),
      stop: out.timedOut ? "timeout" : m.stop,
      stopDetail: m.stopDetail,
      turns: m.turns,
      toolCalls: m.toolCalls,
      costUsd: m.costUsd,
      usage: m.usage,
      wallMs: Math.round(wallMs),
      calls: m.calls,
      subCalls: m.subCalls,
      permissionDenials: m.permissionDenials,
      traces: m.traces,
    };
    writeFileSync(
      join(runDir, "record.json"),
      JSON.stringify({ ...record, checkDetail: check.reason, finalText: m.finalText }, null, 2),
    );
    return { rec: record, bookedUsd: m.stop === "none" ? maxBudgetUsd : m.costUsd };
  } finally {
    const killed = await cleanup(ws);
    if (killed > 0) console.error(`  stopped ${killed} leftover process(es) of the copy`);
  }
}

// ---- report ----

function privacyNeedles(): string[] {
  const needles = [homedir(), userInfo().username, TEMP_PREFIX, "ab-shim-", "/var/folders/"];
  try {
    needles.push(git(repoRoot, ["config", "user.name"]).trim());
    needles.push(git(repoRoot, ["config", "user.email"]).trim());
  } catch {}
  needles.push(tmpdir(), realpathSync(tmpdir()));
  return needles.filter(Boolean);
}

/** The rerun report: groot use rate first, then the arm next to the stored plain baselines. */
function rerunTables(runs: RunRecord[]): string {
  const ids = new Set(runs.map((r) => r.task));
  const base = ["ab-noisy-pilot", "ab-full"].flatMap((f) => {
    const path = join(repoRoot, "bench/results", `${f}.json`);
    const j = existsSync(path)
      ? (JSON.parse(readFileSync(path, "utf8")) as { runs: RunRecord[] })
      : { runs: [] };
    return j.runs.filter((r) => r.arm === "plain" && ids.has(r.task));
  });
  return [
    "Groot use rate (runs with at least one groot call):",
    "",
    useRateTable(runs),
    "",
    "Against the stored plain baselines (pass is a guard only):",
    "",
    baselineTable(aggregate([...base, ...runs]), "plain"),
  ].join("\n");
}

function writeReport(meta: { groot: { version: string; commit: string } } | null): void {
  const runs = readRecords();
  if (runs.length === 0) throw new Error(`no records in ${recordsPath}`);
  const stats = aggregate(runs);
  const prev = existsSync(resultsPath)
    ? (JSON.parse(readFileSync(resultsPath, "utf8")) as { groot?: object; caveats?: string[] })
    : {};
  const repos = [...new Set(runs.map((r) => taskById(r.task).repo))] as Repo[];
  const out = {
    campaign,
    date: new Date().toISOString().slice(0, 10),
    agent: "Claude Code",
    versions: [...new Set(runs.map((r) => r.version))],
    models: [...new Set(runs.map((r) => r.model))],
    efforts: [...new Set(runs.map((r) => r.effort))],
    groot: meta?.groot ?? prev.groot ?? null,
    repos: Object.fromEntries(repos.map((r) => [r, SHAS[r]])),
    note: "Report by baseline: compare plain+groot only with plain, rich+groot only with rich.",
    // Written by hand after a campaign (for example, the machine ran on battery); kept on rebuild.
    caveats: prev.caveats ?? [],
    stats,
    runs,
  };
  const text = `${JSON.stringify(out, null, 2)}\n`;
  const found = privacyScan(text, privacyNeedles());
  if (found.length > 0)
    throw new Error(`privacy scan failed: ${found.length} private value(s) found`);
  mkdirSync(join(repoRoot, "bench/results"), { recursive: true });
  writeFileSync(resultsPath, text);
  const tables =
    campaign === "rerun"
      ? rerunTables(runs)
      : [
          "Plain baseline (`plain` vs `plain+groot`):",
          "",
          baselineTable(stats, "plain"),
          "",
          "Rich baseline (`rich` vs `rich+groot`):",
          "",
          baselineTable(stats, "rich"),
        ].join("\n");
  writeFileSync(join(runsDir, "report.md"), `${tables}\n`);
  console.log(tables);
  const invalid = runs.filter((r) => !r.valid);
  if (invalid.length > 0) console.log(`\ninvalid runs (not counted): ${invalid.length}`);
  console.error(`wrote ${resultsPath}`);
}

// ---- supersede ----

/**
 * Marks the finished runs of the selected cells for a re-run (for example after a harness fix):
 * appends a $0 `superseded` ledger entry per run (the old entry and its $ stay), moves its record
 * to `records-superseded.jsonl` and its raw folder to `superseded/`. The next real run of the same
 * selection runs these cells again; the report then holds only the new runs.
 */
function supersede(): void {
  const ledger = readLedger(ledgerPath);
  const done = doneIds(ledger);
  const ids = new Set(
    plan()
      .map((i) => i.id)
      .filter((id) => done.has(id)),
  );
  if (ids.size === 0) {
    console.error("supersede: no finished run in this selection");
    return;
  }
  const lines = readFileSync(recordsPath, "utf8")
    .split("\n")
    .filter((l) => l.trim());
  const isOld = (l: string) => ids.has((JSON.parse(l) as RunRecord).id);
  const at = new Date().toISOString();
  for (const id of ids) {
    const old = ledger.findLast((e) => e.id === id);
    if (!old) continue;
    appendLedger(ledgerPath, { ...old, costUsd: 0, status: "superseded", at });
    const raw = join(runsDir, id);
    if (existsSync(raw)) {
      mkdirSync(join(runsDir, "superseded"), { recursive: true });
      // A second supersede of the same cell must not hit the first one's folder.
      const dest = join(runsDir, "superseded", id);
      renameSync(raw, existsSync(dest) ? `${dest}.${at.replace(/[:.]/g, "-")}` : dest);
    }
  }
  const moved = lines.filter(isOld);
  writeFileSync(join(runsDir, "records-superseded.jsonl"), moved.map((l) => `${l}\n`).join(""), {
    flag: "a",
  });
  writeFileSync(
    recordsPath,
    lines
      .filter((l) => !isOld(l))
      .map((l) => `${l}\n`)
      .join(""),
  );
  console.error(`supersede: ${ids.size} runs marked for a re-run (${moved.length} records moved)`);
}

// ---- probe ----

async function probe(): Promise<boolean> {
  const g = buildGroot();
  console.error(`groot ${g.version} (${g.commit}) built`);
  checkClone("hono");
  const ws = makeCopy("hono");
  const shimDir = makeShimDir();
  const cfgDir = realpathSync(mkdtempSync(join(tmpdir(), "ab-probe-")));
  const api = startFakeApi();
  const guidance = readFileSync(guidancePath, "utf8");
  const marker = guidance.split("\n").find((l) => l.startsWith("- ")) ?? guidance;
  let ok = true;
  try {
    const cases: { arm: Arm; label: string; control: boolean }[] = [
      ...ALL_ARMS.map((arm) => ({ arm, label: arm, control: false })),
      { arm: "plain" as Arm, label: "control: plain without --setting-sources", control: true },
    ];
    for (const c of cases) {
      api.requests.length = 0;
      if (hasInstr(c.arm)) writeInstructions(ws.dir, hasMap(c.arm) ? MAP_INSTRUCTION : "");
      const files = armFiles(join(cfgDir, c.label.replace(/\W+/g, "-")), c.arm);
      const cmd = buildArm({
        arm: c.arm,
        prompt: "probe",
        model: "sonnet",
        effort: "medium",
        maxBudgetUsd: 0.01,
        guidance,
        ...files,
        shimDir,
        basePath: process.env.PATH ?? "",
      });
      let args = cmd.args;
      if (c.control) {
        const i = args.indexOf("--setting-sources");
        args = [...args.slice(0, i), ...args.slice(i + 2)];
      }
      const env = { ...cleanEnv(process.env), ...cmd.env, ...probeEnv(api.url) };
      const r = await runClaude(args, ws.dir, env, 180_000);
      const v = judgeProbe(c.arm, c.label, r.stdout, api.requests, marker);
      if (c.control) {
        const seen = v.problems.length > 0;
        if (!seen) ok = false;
        console.error(
          `${seen ? "ok  " : "FAIL"} ${c.label}: ${seen ? `leak seen (${v.problems.join("; ")})` : "no leak seen: the probe is blind"}`,
        );
      } else {
        if (v.problems.length > 0) ok = false;
        console.error(
          `${v.problems.length === 0 ? "ok  " : "FAIL"} ${c.label} (${v.requests} requests)${v.problems.length ? `: ${v.problems.join("; ")}` : ""}`,
        );
        if (hasGroot(c.arm) && r.timedOut) console.error("  timed out");
      }
      git(ws.dir, ["checkout", "-q", "."]);
      git(ws.dir, ["clean", "-fdq"]);
    }
  } finally {
    api.stop();
    const killed = await cleanup(ws);
    if (killed > 0) console.error(`stopped ${killed} leftover process(es)`);
    rmSync(shimDir, { recursive: true, force: true });
    rmSync(cfgDir, { recursive: true, force: true });
  }
  console.error(ok ? "probe: isolation ok" : "probe: FAILED");
  return ok;
}

/**
 * Stops before a Java run in a groot arm when no jdtls launcher is configured or on PATH. A dry
 * run only warns, so the plan and estimate still print.
 */
function checkJdtls(dry: boolean): void {
  if (!plan().some((i) => hasGroot(i.arm) && i.task.repo === "mockito")) return;
  const path = process.env.GROOT_JDTLS_PATH;
  if (path ? existsSync(path) : spawnSync("which", ["jdtls"]).status === 0) return;
  const msg = "jdtls not found (GROOT_JDTLS_PATH, PATH): cannot run Java tasks in groot arms";
  if (dry) console.error(`warning: ${msg}`);
  else throw new Error(msg);
}

// ---- main ----

async function main(): Promise<number> {
  if (opt["self-test"]) {
    for (const r of new Set(tasks.map((t) => t.repo))) checkClone(r);
    const rows = await selfTest(tasks);
    const bad = rows.filter((r) => !r.ok);
    console.error(
      bad.length === 0
        ? `self-test: ${rows.length} ok`
        : `self-test: FAILED ${bad.map((r) => r.task).join(", ")}`,
    );
    return bad.length === 0 ? 0 : 1;
  }
  if (opt.probe) return (await probe()) ? 0 : 1;
  if (opt.report) {
    writeReport(null);
    return 0;
  }
  if (opt.supersede) {
    supersede();
    return 0;
  }

  for (const r of new Set(tasks.map((t) => t.repo))) checkClone(r);
  if (!existsSync(pyServerPath))
    throw new Error("basedpyright-langserver missing: run bun install");
  checkJdtls(opt["dry-run"] === true);
  const groot = buildGroot();
  const version = claudeVersion();
  const ledger = readLedger(ledgerPath);
  const versions = new Set(ledger.map((e) => e.version));
  if (versions.size > 0 && !versions.has(version)) {
    throw new Error(
      `campaign ${campaign} ran on Claude Code ${[...versions].join(",")}, now ${version}: refusing to mix`,
    );
  }
  // Invalid runs count nowhere, so a resume runs them again.
  const done = doneIds(ledger);
  const items = plan();
  const todo = items.filter((i) => !done.has(i.id));
  const spent = spentUsd(ledger);
  console.error(
    `campaign ${campaign}: ${items.length} runs planned, ${todo.length} to do; spent $${spent.toFixed(2)} of $${capUsd.toFixed(2)}; Claude Code ${version}; groot ${groot.version} (${groot.commit}); ${model}, effort ${effort}`,
  );

  if (opt["dry-run"]) {
    const rows = await selfTest(tasks);
    if (rows.some((r) => !r.ok)) {
      console.error("self-test failed: fix the checks first");
      return 1;
    }
    const files = { settingsPath: "<run>/settings.json", mcpPath: "<run>/mcp.json" };
    let n = 0;
    for (const it of todo) {
      const cmd = buildArm({
        arm: it.arm,
        prompt: it.task.prompt,
        model,
        effort,
        maxBudgetUsd: Math.min(perRunCapUsd, nextRunCap(capUsd, spent, perRunCapUsd) ?? 0),
        guidance: "<bench/ab/rich-guidance.md>",
        ...files,
        shimDir: "<shim>",
        basePath: "$PATH",
      });
      const envText = Object.entries(cmd.env)
        .map(([k, v]) => `${k}=${v}`)
        .join(" ");
      console.log(
        `[${++n}] ${it.id}  (task ${it.task.id}, arm ${it.arm}, repeat ${it.repeat}, ${model}, ${effort})`,
      );
      console.log(
        `    cwd: fresh copy of ${it.task.repo} @ ${SHAS[it.task.repo].slice(0, 7)}${it.task.setup ? " + setup commit" : ""}${hasInstr(it.arm) ? " + CLAUDE.md (agent-instructions.md, committed)" : ""}`,
      );
      console.log(`    env: ${envText}`);
      if (hasGroot(it.arm)) {
        console.log(
          `    mcp: ${JSON.stringify(mcpConfig(it.arm, cliPath, pyServerPath, javaEnv, mapServerPath))}`,
        );
      }
      console.log(`    claude ${cmd.args.map(quote).join(" ")}`);
    }
    console.log(`\n${estimate(todo)}`);
    console.log("dry run: no claude session started");
    return 0;
  }

  if (campaign === "full" && !opt["confirm-spend"]) {
    console.error("the full campaign needs --confirm-spend (and the user's OK on spend)");
    return 1;
  }
  const self = await selfTest(tasks);
  if (self.some((r) => !r.ok)) return 1;
  console.error(estimate(todo));

  const shimDir = makeShimDir();
  const guidance = readFileSync(guidancePath, "utf8");
  const before = outsideState();
  let stopped = "";
  try {
    for (const it of todo) {
      const spentNow = spentUsd(readLedger(ledgerPath));
      const cap = nextRunCap(capUsd, spentNow, perRunCapUsd);
      if (cap === null) {
        stopped = `cap reached: $${spentNow.toFixed(2)} spent of $${capUsd.toFixed(2)} (margin $${MARGIN_USD.toFixed(2)})`;
        break;
      }
      console.error(`run ${it.id}: per-run cap $${cap.toFixed(2)}`);
      const { rec, bookedUsd } = await runOne(it, cap, { shimDir, guidance, version });
      if (bookedUsd !== rec.costUsd) {
        console.error(`  no result event: booked the run's cap $${bookedUsd.toFixed(2)}`);
      }
      appendLedger(ledgerPath, {
        id: it.id,
        task: it.task.id,
        arm: it.arm,
        repeat: it.repeat,
        costUsd: bookedUsd,
        status: rec.valid ? (rec.pass ? "pass" : "fail") : "invalid",
        version,
        at: new Date().toISOString(),
      });
      writeFileSync(recordsPath, `${JSON.stringify(rec)}\n`, { flag: "a" });
      console.error(
        `  ${rec.valid ? (rec.pass ? "PASS" : "fail") : "INVALID"} ${rec.checkReason}; ${rec.turns} turns, ${rec.toolCalls} tool calls, $${rec.costUsd.toFixed(3)}, ${(rec.wallMs / 1000).toFixed(0)} s, stop ${rec.stop}${rec.permissionDenials ? `, ${rec.permissionDenials} permission denials` : ""}`,
      );
      if (!rec.valid) console.error(`  invalid: ${rec.invalidReasons.join("; ")}`);
      if (outsideState() !== before) {
        stopped = "a run changed the groot repo or a pinned clone: stopping";
        break;
      }
    }
  } finally {
    rmSync(shimDir, { recursive: true, force: true });
  }
  if (stopped) console.error(stopped);
  console.error(`spent $${spentUsd(readLedger(ledgerPath)).toFixed(2)} of $${capUsd.toFixed(2)}`);
  if (readRecords().length > 0) writeReport({ groot });
  return stopped.startsWith("a run changed") ? 1 : 0;
}

process.exit(await main());
