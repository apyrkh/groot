// S2: readiness signals + A5 wait-and-retry test. Usage: bun s2-readiness.ts [runs=10] [repo,repo]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPOS, repoDir } from "./repos.ts";
import { ENGINES, type EngineId, diff, locKeys, makeClient, sameFileLine, sleep, textOf, uriOf } from "./lib/engines.ts";
import { median, type LspClient } from "./lib/lsp.ts";
import type { SymbolTruth } from "./lib/groundtruth.ts";

const RUNS = Number(process.argv[2] ?? 10);
const repoIds = (process.argv[3] ?? "hono,tse").split(",");
const SPIKES = import.meta.dirname;
const out: Record<string, any> = { date: new Date().toISOString(), runsPerCase: RUNS, repos: {} };
const save = () => writeFileSync(join(SPIKES, "results", "s2-results.json"), `${JSON.stringify(out, null, 1)}\n`);
const CAP_MS = 15_000;

const isDocLine = (root: string, k: string) => {
  const [f, l] = k.split(":");
  return /^\s*(\*|\/\*|\/\/)/.test(textOf(root, f!).split("\n")[Number(l)] ?? "");
};
/** Classify a references answer against ground truth. */
function classify(root: string, refs: string[], truth: string[]): "correct" | "empty" | "incomplete" {
  if (refs.length === 0) return "empty";
  const d = diff(refs, truth);
  void isDocLine;
  return d.missing.length === 0 ? "correct" : "incomplete";
}

function signalSummary(c: LspClient) {
  const first = (pred: (l: LspClient["log"][number]) => boolean) => {
    const l = c.log.find(pred);
    return l ? Math.round(l.t) : null;
  };
  const progress = c.log.filter((l) => l.method === "$/progress");
  return {
    typescriptVersionMs: first((l) => l.method === "$/typescriptVersion"),
    firstProgressMs: first((l) => l.method === "$/progress"),
    progressBegin: progress.filter((l) => l.note === "begin").length,
    progressEnd: progress.filter((l) => l.note === "end").length,
    lastProgressEndMs: progress.filter((l) => l.note === "end").map((l) => Math.round(l.t)).pop() ?? null,
    firstDiagnosticsMs: first((l) => l.method === "textDocument/publishDiagnostics"),
    diagnosticsCount: c.log.filter((l) => l.method === "textDocument/publishDiagnostics").length,
    workDoneProgressCreate: first((l) => l.method === "window/workDoneProgress/create"),
    logMessages: c.log.filter((l) => l.method === "window/logMessage").length,
    methods: [...new Set(c.log.filter((l) => l.dir === "in" && l.method).map((l) => l.method))],
  };
}

/** Poll case: when do definition / references first become correct, and what comes before. */
async function pollRun(engine: EngineId, repo: string, truth: SymbolTruth[]) {
  const root = repoDir(repo);
  const s = truth[0]!;
  const c = makeClient(engine, root);
  const r: any = { engine, kind: "poll" };
  try {
    await c.initialize();
    const uUri = uriOf(root, s.usage.file);
    const dUri = uriOf(root, s.decl.file);
    c.didOpen(uUri, textOf(root, s.usage.file));
    c.didOpen(dUri, textOf(root, s.decl.file));
    const wrong = { defEmpty: 0, defWrong: 0, refsEmpty: 0, refsIncomplete: 0 };
    let defMs: number | null = null;
    let refsMs: number | null = null; // first answer equal to ground truth
    let plateauMs: number | null = null; // first time the count stayed the same for 5 s
    let lastCount = -1;
    let lastChange = 0;
    let finalClass = "empty";
    while (c.now() < 90_000 && (defMs === null || (refsMs === null && plateauMs === null))) {
      if (defMs === null) {
        const k = locKeys(root, (await c.def(uUri, s.usage.line, s.usage.col)).result);
        if (sameFileLine(k, s.decl)) defMs = Math.round(c.now());
        else if (k.length === 0) wrong.defEmpty++;
        else wrong.defWrong++;
      }
      if (refsMs === null && plateauMs === null) {
        const k = locKeys(root, (await c.refs(dUri, s.decl.line, s.decl.col)).result);
        const cl = classify(root, k, s.refs);
        finalClass = cl;
        if (k.length !== lastCount) { lastCount = k.length; lastChange = c.now(); }
        if (cl === "correct") refsMs = Math.round(c.now());
        else if (cl === "empty") wrong.refsEmpty++;
        else {
          wrong.refsIncomplete++;
          if (c.now() - lastChange > 5000) plateauMs = Math.round(lastChange);
        }
      }
      await sleep(50);
    }
    r.refsPlateauMs = plateauMs;
    r.refsFinalClass = refsMs !== null ? "correct" : finalClass;
    r.firstCorrectDefinitionMs = defMs;
    r.firstCompleteReferencesMs = refsMs;
    r.wrongBeforeCorrect = wrong;
    // Second package opened later: how long until its first definition is right?
    const s2 = truth[1]!;
    const u2 = uriOf(root, s2.usage.file);
    const t = c.now();
    c.didOpen(u2, textOf(root, s2.usage.file));
    let ms: number | null = null;
    let wrong2 = 0;
    while (c.now() - t < 60_000) {
      const k = locKeys(root, (await c.def(u2, s2.usage.line, s2.usage.col)).result);
      if (sameFileLine(k, s2.decl)) { ms = Math.round(c.now() - t); break; }
      wrong2++;
      await sleep(50);
    }
    r.secondFileDefinitionMs = ms;
    r.secondFileWrongBefore = wrong2;
    Object.assign(r, signalSummary(c));
  } finally {
    await c.shutdown();
  }
  return r;
}

/** A5 algorithm: wait for first of diagnostics(URI) / progress end / 15 s cap, retry empty with backoff. */
async function algoQuery(c: LspClient, root: string, uri: string, s: SymbolTruth, kind: "refs" | "def", t0: number) {
  const deadline = t0 + CAP_MS;
  let delay = 100;
  let attempts = 0;
  for (;;) {
    attempts++;
    const keys = kind === "refs"
      ? locKeys(root, (await c.refs(uri, s.decl.line, s.decl.col)).result)
      : locKeys(root, (await c.def(uri, s.usage.line, s.usage.col)).result);
    if (keys.length > 0 || c.now() >= deadline) {
      return { keys, attempts, warmingNote: keys.length === 0 };
    }
    await sleep(delay);
    delay = Math.min(delay * 2, 2000);
  }
}

async function algoRun(engine: EngineId, repo: string, truth: SymbolTruth[]) {
  const root = repoDir(repo);
  const s = truth[0]!;
  const c = makeClient(engine, root);
  const r: any = { engine, kind: "algo", queries: [] };
  try {
    const dUri = uriOf(root, s.decl.file);
    const signal = Promise.race([
      c.onceMessage((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === dUri).then(() => "diagnostics"),
      c.onceMessage((m) => m.method === "$/progress" && m.params?.value?.kind === "end").then(() => "progressEnd"),
      sleep(CAP_MS).then(() => "cap"),
    ]);
    await c.initialize();
    const start = c.now();
    c.didOpen(dUri, textOf(root, s.decl.file));
    r.signal = await signal;
    r.waitMs = Math.round(c.now() - start);
    // references on the declaration, then definition from a usage opened second
    const t1 = c.now();
    const a = await algoQuery(c, root, dUri, s, "refs", start);
    const cl = a.warmingNote ? "warming-note" : classify(root, a.keys, s.refs);
    r.queries.push({ kind: "refs", class: cl, attempts: a.attempts, afterWaitMs: Math.round(c.now() - t1), silentWrong: cl === "incomplete" || (cl === "empty") });
    const uUri = uriOf(root, s.usage.file);
    c.didOpen(uUri, textOf(root, s.usage.file));
    const t2 = c.now();
    const b = await algoQuery(c, root, uUri, s, "def", c.now());
    const ok = sameFileLine(b.keys, s.decl);
    r.queries.push({ kind: "def", class: b.warmingNote ? "warming-note" : ok ? "correct" : "wrong", attempts: b.attempts, afterWaitMs: Math.round(c.now() - t2), silentWrong: !b.warmingNote && !ok });
    // second package, opened later
    const s2 = truth[1]!;
    const u2 = uriOf(root, s2.usage.file);
    c.didOpen(u2, textOf(root, s2.usage.file));
    const sig2 = await Promise.race([
      c.onceMessage((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === u2).then(() => "diagnostics"),
      c.onceMessage((m) => m.method === "$/progress" && m.params?.value?.kind === "end").then(() => "progressEnd"),
      sleep(CAP_MS).then(() => "cap"),
    ]);
    const t3 = c.now();
    const d = await algoQuery(c, root, u2, s2, "def", c.now());
    const ok2 = sameFileLine(d.keys, s2.decl);
    r.queries.push({ kind: "def-second-file", signal: sig2, class: d.warmingNote ? "warming-note" : ok2 ? "correct" : "wrong", attempts: d.attempts, afterWaitMs: Math.round(c.now() - t3), silentWrong: !d.warmingNote && !ok2 });
  } finally {
    await c.shutdown();
  }
  return r;
}

for (const repo of repoIds) {
  const truth: SymbolTruth[] = JSON.parse(await Bun.file(join(SPIKES, "results", `groundtruth-${repo}.json`)).text()).symbols;
  const runs: any[] = [];
  for (let i = 0; i < RUNS; i++) {
    for (const e of ENGINES) {
      const p = await pollRun(e, repo, truth);
      const a = await algoRun(e, repo, truth);
      runs.push(p, a);
      out.repos[repo] = { sha: REPOS[repo]!.sha, runs };
      save();
      console.error(repo, i, e, "def", p.firstCorrectDefinitionMs, "refs", p.firstCompleteReferencesMs, "diag", p.firstDiagnosticsMs, "progEnd", p.lastProgressEndMs, "| algo", a.signal, a.queries.map((q: any) => q.class).join(","));
    }
  }
  const sum: Record<string, any> = {};
  for (const e of ENGINES) {
    const ps = runs.filter((r) => r.engine === e && r.kind === "poll");
    const as = runs.filter((r) => r.engine === e && r.kind === "algo");
    const med = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? median(v) : null; };
    sum[e] = {
      firstCorrectDefinitionMsMedian: med(ps.map((r) => r.firstCorrectDefinitionMs)),
      firstCompleteReferencesMsMedian: med(ps.map((r) => r.firstCompleteReferencesMs)),
      refsPlateauMsMedian: med(ps.map((r) => r.refsPlateauMs)),
      refsFinalClasses: ps.reduce((m: Record<string, number>, r) => ((m[r.refsFinalClass] = (m[r.refsFinalClass] ?? 0) + 1), m), {}),
      firstDiagnosticsMsMedian: med(ps.map((r) => r.firstDiagnosticsMs)),
      lastProgressEndMsMedian: med(ps.map((r) => r.lastProgressEndMs)),
      runsWithProgress: ps.filter((r) => r.firstProgressMs != null).length,
      runsWithDiagnostics: ps.filter((r) => r.firstDiagnosticsMs != null).length,
      runsWithTypescriptVersion: ps.filter((r) => r.typescriptVersionMs != null).length,
      pollEmptyOrWrongBeforeCorrect: ps.reduce((a, r) => a + r.wrongBeforeCorrect.defEmpty + r.wrongBeforeCorrect.defWrong + r.wrongBeforeCorrect.refsEmpty + r.wrongBeforeCorrect.refsIncomplete, 0),
      secondFileDefinitionMsMedian: med(ps.map((r) => r.secondFileDefinitionMs)),
      secondFileWrongBeforeTotal: ps.reduce((a, r) => a + r.secondFileWrongBefore, 0),
      algoRuns: as.length,
      algoSilentWrongAnswers: as.flatMap((r) => r.queries).filter((q: any) => q.silentWrong).length,
      algoWarmingNotes: as.flatMap((r) => r.queries).filter((q: any) => q.class === "warming-note").length,
      algoSignalCounts: as.reduce((m: Record<string, number>, r) => ((m[r.signal] = (m[r.signal] ?? 0) + 1), m), {}),
      algoWaitMsMedian: med(as.map((r) => r.waitMs)),
      algoRetryExtraMsMedian: med(as.flatMap((r) => r.queries).map((q: any) => q.afterWaitMs)),
    };
  }
  out.repos[repo].summary = sum;
  save();
}
