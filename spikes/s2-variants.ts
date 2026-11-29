// S2 follow-up: test the recommended A5 changes. Usage: bun s2-variants.ts [runs=10] [repo,repo]
//   quiet:             wait until all progress tokens ended + 500 ms quiet; refs repeated until stable
//   quiet+dependents:  same, plus open one file per referencing project (found by a text scan)
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPOS, repoDir } from "./repos.ts";
import { ENGINES, type EngineId, diff, locKeys, makeClient, sleep, textOf, uriOf } from "./lib/engines.ts";
import { median, type LspClient } from "./lib/lsp.ts";
import type { SymbolTruth } from "./lib/groundtruth.ts";

const RUNS = Number(process.argv[2] ?? 10);
const repoIds = (process.argv[3] ?? "hono,tse").split(",");
const CAP = 15_000;
const out: Record<string, any> = { date: new Date().toISOString(), runsPerCase: RUNS, repos: {} };
const save = () => writeFileSync(join(import.meta.dirname, "results", "s2-variants.json"), `${JSON.stringify(out, null, 1)}\n`);

async function waitQuiet(c: LspClient, from: number) {
  while (c.now() - from < CAP) {
    const prog = c.log.filter((l) => l.method === "$/progress");
    const b = prog.filter((l) => l.note === "begin").length;
    const e = prog.filter((l) => l.note === "end").length;
    const last = prog.length ? prog[prog.length - 1]!.t : 0;
    if (b > 0 && b === e && c.now() - last >= 500) return "quiet";
    await sleep(50);
  }
  return "cap";
}

async function stableRefs(c: LspClient, root: string, uri: string, s: SymbolTruth) {
  let prev = -1;
  let keys: string[] = [];
  for (let i = 0; i < 40; i++) {
    keys = locKeys(root, (await c.refs(uri, s.decl.line, s.decl.col)).result);
    if (keys.length > 0 && keys.length === prev) return { keys, polls: i + 1 };
    prev = keys.length;
    await sleep(300);
  }
  return { keys, polls: 40 };
}

/** One file per referencing project: package dir + (test|build). */
function dependents(root: string, name: string): string[] {
  const files = execFileSync("rg", ["-l", "-w", "--glob", "*.ts", "--glob", "!node_modules", "--glob", "!dist", name], { cwd: root, encoding: "utf8" }).trim().split("\n");
  const groups = new Map<string, string>();
  for (const f of files) {
    const pkg = f.startsWith("packages/") ? f.split("/").slice(0, 2).join("/") : "(root)";
    const kind = /\.test\.|\/tests?\//.test(f) ? "spec" : "build";
    if (!groups.has(`${pkg}:${kind}`)) groups.set(`${pkg}:${kind}`, f);
  }
  return [...groups.values()].slice(0, 12);
}

async function run(engine: EngineId, repo: string, truth: SymbolTruth[], withDeps: boolean) {
  const root = repoDir(repo);
  const c = makeClient(engine, root);
  const r: any = { engine, variant: withDeps ? "quiet+dependents" : "quiet", symbols: [] };
  try {
    await c.initialize();
    const t0 = c.now();
    const s0 = truth[0]!;
    c.didOpen(uriOf(root, s0.decl.file), textOf(root, s0.decl.file));
    r.signal = await waitQuiet(c, t0);
    r.quietAtMs = Math.round(c.now());
    for (const s of truth) {
      const dUri = uriOf(root, s.decl.file);
      c.didOpen(dUri, textOf(root, s.decl.file));
      const t = c.now();
      let opened = 0;
      if (withDeps) {
        for (const f of dependents(root, s.name)) { c.didOpen(uriOf(root, f), textOf(root, f)); opened++; }
        await waitQuiet(c, c.now());
      }
      const { keys, polls } = await stableRefs(c, root, dUri, s);
      const d = diff(keys, s.refs);
      r.symbols.push({ name: s.name, truth: s.refs.length, got: keys.length, missing: d.missing.length, opened, polls, ms: Math.round(c.now() - t) });
    }
  } finally {
    await c.shutdown();
  }
  return r;
}

for (const repo of repoIds) {
  const truth: SymbolTruth[] = JSON.parse(await Bun.file(join(import.meta.dirname, "results", `groundtruth-${repo}.json`)).text()).symbols;
  const runs: any[] = [];
  for (let i = 0; i < RUNS; i++) {
    for (const e of ENGINES) for (const deps of [false, true]) {
      const r = await run(e, repo, truth, deps);
      runs.push(r);
      out.repos[repo] = { sha: REPOS[repo]!.sha, runs };
      save();
      console.error(repo, i, e, r.variant, r.signal, r.quietAtMs, r.symbols.map((s: any) => `${s.got}/${s.truth}(+${s.opened}f,${s.ms}ms)`).join(" "));
    }
  }
  const sum: any = {};
  for (const e of ENGINES) for (const v of ["quiet", "quiet+dependents"]) {
    const rs = runs.filter((r) => r.engine === e && r.variant === v);
    sum[`${e}:${v}`] = {
      quietAtMsMedian: median(rs.map((r) => r.quietAtMs)),
      runsWithMissingRefs: rs.filter((r) => r.symbols.some((s: any) => s.missing > 0)).length,
      missingTotal: rs.flatMap((r) => r.symbols).reduce((a: number, s: any) => a + s.missing, 0),
      msPerSymbolMedian: median(rs.flatMap((r) => r.symbols).map((s: any) => s.ms)),
    };
  }
  out.repos[repo].summary = sum;
  save();
}
