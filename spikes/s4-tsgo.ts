// S4: TS 7 native server (tsgo) vs ts-ls. Usage: bun s4-tsgo.ts <bakeoff|readiness|config|ts7|all> [runs=5] [repo,repo]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, totalmem } from "node:os";
import { join } from "node:path";
import { CACHE, REPOS, repoDir } from "./repos.ts";
import { S4_ENGINES, SPIKES, type EngineId, dependents, diff, editKeys, locKeys, makeClient, redact, saveResult, sameFileLine, sleep, stableRefs, textOf, uriOf } from "./lib/engines.ts";
import { CAP_MS, parseCapabilities, wire } from "./lib/groot-ready.ts";
import { median, type LspClient } from "./lib/lsp.ts";
import type { SymbolTruth } from "./lib/groundtruth.ts";

const PHASE = process.argv[2] ?? "all";
const RUNS = Number(process.argv[3] ?? 5);
const repoIds = (process.argv[4] ?? "hono,tse").split(",");
const NM = join(SPIKES, "node_modules");
/** Result file prefix; S9 reruns these phases with S4_OUT=s9-<os> (default: s4). */
const OUT = process.env.S4_OUT ?? "s4";

const pkgVersion = (n: string) => JSON.parse(execFileSync("node", ["-p", `JSON.stringify(require("${NM}/${n}/package.json").version)`], { encoding: "utf8" }));
function header() {
  return {
    date: new Date().toISOString(),
    machine: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, cores: cpus().length, memGB: Math.round(totalmem() / 2 ** 30) },
    versions: { tsls: pkgVersion("typescript-language-server"), typescript6: pkgVersion("typescript"), typescript7: pkgVersion("typescript7"), node: execFileSync("node", ["-v"], { encoding: "utf8" }).trim(), bunNodeCompat: process.version, bun: Bun.version },
    runsPerEngine: RUNS,
  };
}
const loadTruth = async (repo: string): Promise<SymbolTruth[]> => JSON.parse(await Bun.file(join(SPIKES, "results", `groundtruth-${repo}.json`)).text()).symbols;

/** Process-tree command basenames (to confirm execve) and pids. */
function tree(rootPid: number): { pid: number; name: string }[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,comm="], { encoding: "utf8" }).trim().split("\n").map((l) => {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)!;
    return { pid: Number(m[1]), ppid: Number(m[2]), name: m[3]!.split("/").pop()! };
  });
  const out: { pid: number; name: string }[] = [];
  const stack = [rootPid];
  while (stack.length) {
    const p = stack.pop()!;
    const r = rows.find((x) => x.pid === p);
    if (r) out.push({ pid: r.pid, name: r.name });
    stack.push(...rows.filter((x) => x.ppid === p).map((x) => x.pid));
  }
  return out;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const isDoc = (root: string, k: string) => {
  const [f, l] = k.split(":");
  const line = textOf(root, f!).split("\n")[Number(l)] ?? "";
  return /^\s*(\*|\/\*|\/\/)/.test(line);
};
/** Diff against truth; doc-comment extras counted apart (as S1). */
function check(root: string, got: string[], truth: string[]) {
  const d = diff(got, truth);
  return { got: got.length, missing: d.missing.length, extra: d.extra.filter((k) => !isDoc(root, k)).length, docExtra: d.extra.filter((k) => isDoc(root, k)).length, missingSample: d.missing.slice(0, 5), extraSample: d.extra.filter((k) => !isDoc(root, k)).slice(0, 5) };
}
const classify = (c: { got: number; missing: number; extra: number }) => (c.got === 0 ? "empty" : c.missing > 0 ? "incomplete" : "correct");

async function coldStart(c: LspClient, root: string, truth: SymbolTruth[], open: (u: string, t: string) => void) {
  const first = truth[0]!;
  const u = first.usage;
  await c.initialize();
  const initMs = Math.round(c.now());
  open(uriOf(root, u.file), textOf(root, u.file));
  const deadline = c.now() + 120_000;
  while (c.now() < deadline) {
    const r = await c.def(uriOf(root, u.file), u.line, u.col).then((m) => m.result).catch(() => null);
    if (sameFileLine(locKeys(root, r), first.decl)) return { initMs, coldStartMs: Math.round(c.now()) };
    await sleep(50);
  }
  return { initMs, coldStartMs: null };
}

// ---------- phase: bakeoff ----------
async function bakeRun(engine: EngineId, repo: string, truth: SymbolTruth[]) {
  const root = repoDir(repo);
  const c = makeClient(engine, root);
  const w = wire(c);
  const run: any = { engine, symbols: [] };
  let pids: number[] = [];
  try {
    Object.assign(run, await coldStart(c, root, truth, w.open));
    run.rssAfterFirstMB = Math.round(c.rssKb() / 1024);
    const t = tree(c.proc.pid!);
    pids = t.map((x) => x.pid);
    run.processTree = t.map((x) => x.name);
    run.serverInfo = c.initializeResult?.serverInfo ?? null;
    run.tsVersionMsg = c.log.find((l) => l.method === "$/typescriptVersion")?.note ?? null;
    // A: references without dependents (decl file only), settled by stable count
    const noDeps: any[] = [];
    for (const s of truth) {
      const dUri = uriOf(root, s.decl.file);
      w.open(dUri, textOf(root, s.decl.file));
      const { keys } = await stableRefs(c, root, dUri, s);
      noDeps.push({ keys, ...check(root, keys, s.refs) });
    }
    // B: open dependents (A5 step 3), wait for the shipped rule, then refs / prepareRename / rename
    let i = 0;
    for (const s of truth) {
      const dUri = uriOf(root, s.decl.file);
      const deps = dependents(root, s.name);
      for (const f of deps) w.open(uriOf(root, f), textOf(root, f));
      const rd = await w.readiness.waitReady(CAP_MS);
      const { keys } = await stableRefs(c, root, dUri, s);
      const pr = await c.prepareRename(dUri, s.decl.line, s.decl.col);
      const rn = await c.rename(dUri, s.decl.line, s.decl.col, `${s.name}Renamed`);
      const edits = editKeys(root, rn.result);
      const n = noDeps[i++];
      run.symbols.push({
        name: s.name, truthRefs: s.refs.length, dependentsOpened: deps.length, readyMs: rd.ready ? Math.round(rd.ms) : "cap",
        noDeps: { ...n, keys: undefined },
        withDeps: check(root, keys, s.refs),
        prepareRenameOk: pr.result != null, prepareRenameError: pr.error?.message,
        rename: { edits: edits.length, ...check(root, edits, s.refs), error: rn.error?.message },
      });
    }
    run.rssAfterAllMB = Math.round(c.rssKb() / 1024);
  } finally {
    await c.shutdown();
    await sleep(3000);
    run.processesGone3sAfterShutdown = pids.every((p) => !alive(p));
    for (const p of pids) if (alive(p)) try { process.kill(p, "SIGKILL"); } catch {}
  }
  return run;
}

function sum(rs: any[]) {
  const syms = rs.flatMap((r) => r.symbols);
  const add = (f: (s: any) => number) => syms.reduce((a, s) => a + f(s), 0);
  return {
    runs: rs.length,
    coldStartMsMedian: median(rs.map((r) => r.coldStartMs).filter((x) => x != null)),
    coldStartMs: rs.map((r) => r.coldStartMs),
    rssAfterFirstMBMedian: median(rs.map((r) => r.rssAfterFirstMB)),
    rssAfterAllMBMedian: median(rs.map((r) => r.rssAfterAllMB)),
    refsMissingNoDeps: add((s) => s.noDeps.missing), refsExtraNoDeps: add((s) => s.noDeps.extra), docExtraNoDeps: add((s) => s.noDeps.docExtra),
    refsMissingWithDeps: add((s) => s.withDeps.missing), refsExtraWithDeps: add((s) => s.withDeps.extra), docExtraWithDeps: add((s) => s.withDeps.docExtra),
    prepareRenameOk: `${syms.filter((s) => s.prepareRenameOk).length}/${syms.length}`,
    renameMissing: add((s) => s.rename.missing), renameExtra: add((s) => s.rename.extra), renameDocExtra: add((s) => s.rename.docExtra),
    renameErrors: syms.filter((s) => s.rename.error).length,
    readyCaps: syms.filter((s) => s.readyMs === "cap").length,
    cleanExits: rs.filter((r) => r.processesGone3sAfterShutdown).length,
  };
}

async function bakeoff() {
  const out: any = { ...header(), phase: "bakeoff", repos: {} };
  for (const repo of repoIds) {
    const truth = await loadTruth(repo);
    const runs: any[] = [];
    for (let i = 0; i < RUNS; i++) {
      for (const e of S4_ENGINES) {
        const r = await bakeRun(e, repo, truth);
        runs.push(r);
        out.repos[repo] = { sha: REPOS[repo]!.sha, runs };
        saveResult(`${OUT}-bakeoff.json`, out);
        console.error("bakeoff", repo, i, e, r.coldStartMs, `${r.rssAfterFirstMB}/${r.rssAfterAllMB}MB`, r.symbols.map((s: any) => `${s.noDeps.missing}/${s.withDeps.missing}/${s.rename.missing}+${s.rename.extra}`).join(" "));
      }
    }
    out.repos[repo].summary = Object.fromEntries(S4_ENGINES.map((e) => [e, sum(runs.filter((r) => r.engine === e))]));
    saveResult(`${OUT}-bakeoff.json`, out);
  }
}

// ---------- phase: readiness ----------
type Variant = "ts-ls" | "tsgo" | "tsgo+pullcap" | "tsgo+pullrule";
async function readyRun(variant: Variant, repo: string, truth: SymbolTruth[]) {
  const root = repoDir(repo);
  const engine: EngineId = variant === "ts-ls" ? "ts-ls" : "tsgo";
  const pullRule = variant === "tsgo+pullrule"; // candidate rule: ready = pull diagnostics answered, no wait
  const c = makeClient(engine, root, { pullDiagnostics: variant === "tsgo+pullcap" });
  const w = wire(c);
  const r: any = { variant };
  try {
    await c.initialize();
    const caps = parseCapabilities(c.initializeResult);
    r.pullDiagnosticsAdvertised = caps.pullDiagnostics;
    const s = truth[0]!;
    const dUri = uriOf(root, s.decl.file);
    const t0 = c.now();
    w.open(dUri, textOf(root, s.decl.file));
    r.openedAtMs = Math.round(t0);
    const pull = async () => {
      const t = c.now();
      const m = await c.pullDiagnostics(dUri);
      return { ms: Math.round(c.now() - t), items: m.result?.items?.length ?? null, error: m.error?.message };
    };
    if (caps.pullDiagnostics) r.pullAfterOpen = await pull();
    if (pullRule && !caps.pullDiagnostics) throw new Error("tsgo+pullrule needs a server with diagnosticProvider");
    const rd = pullRule ? { ready: true, ms: r.pullAfterOpen.ms } : await w.readiness.waitReady(CAP_MS);
    r.readyAfterOpenMs = rd.ready ? Math.round(rd.ms) : "cap";
    r.refsAfterReady = classify(await refsOnce(c, root, dUri, s));
    if (caps.pullDiagnostics) r.pullAfterReady = await pull();
    for (const f of dependents(root, s.name)) w.open(uriOf(root, f), textOf(root, f));
    let rd2: { ready: boolean; ms: number };
    if (pullRule) {
      const t = c.now();
      await Promise.all(dependents(root, s.name).map((f) => c.pullDiagnostics(uriOf(root, f))));
      rd2 = { ready: true, ms: c.now() - t };
    } else rd2 = await w.readiness.waitReady(CAP_MS);
    r.readyAfterDependentsMs = rd2.ready ? Math.round(rd2.ms) : "cap";
    const after = await refsOnce(c, root, dUri, s);
    r.refsAfterDependents = { class: classify(after), got: after.got, missing: after.missing, truth: s.refs.length };
    const sig = w.sig;
    r.signals = {
      createRequests: sig.create.length,
      progressBegin: sig.progress.filter((p) => p.kind === "begin").length,
      progressEnd: sig.progress.filter((p) => p.kind === "end").length,
      firstProgressMs: sig.progress[0]?.t ?? null,
      lastProgressMs: sig.progress.at(-1)?.t ?? null,
      publishDiagnosticsOpened: sig.diagnostics.length,
      firstDiagnosticsMs: sig.diagnostics[0]?.t ?? null,
      logMessagesByType: sig.logMessages, showMessagesByType: sig.showMessages, tsconfigDiagnostics: sig.configDiagnostics.length, notable: sig.notable.map(redact),
    };
  } finally {
    await c.shutdown();
  }
  return r;
}
async function refsOnce(c: LspClient, root: string, uri: string, s: SymbolTruth) {
  const keys = locKeys(root, (await c.refs(uri, s.decl.line, s.decl.col)).result);
  return check(root, keys, s.refs);
}

async function readiness() {
  const out: any = { ...header(), phase: "readiness", rule: "src/lsp/readiness.ts, quiet 500 ms, cap 15 s", repos: {} };
  const variants: Variant[] = ["ts-ls", "tsgo", "tsgo+pullcap", "tsgo+pullrule"];
  for (const repo of repoIds) {
    const truth = await loadTruth(repo);
    const runs: any[] = [];
    for (let i = 0; i < RUNS; i++) {
      for (const v of variants) {
        const r = await readyRun(v, repo, truth);
        runs.push(r);
        out.repos[repo] = { sha: REPOS[repo]!.sha, runs };
        saveResult(`${OUT}-readiness.json`, out);
        console.error("readiness", repo, i, v, r.readyAfterOpenMs, r.refsAfterReady, r.readyAfterDependentsMs, r.refsAfterDependents.class, JSON.stringify(r.signals));
      }
    }
    const summary: any = {};
    for (const v of variants) {
      const rs = runs.filter((r) => r.variant === v);
      const nums = (k: string) => rs.map((r) => r[k]).filter((x) => typeof x === "number");
      summary[v] = {
        readyAfterOpenMsMedian: nums("readyAfterOpenMs").length ? median(nums("readyAfterOpenMs")) : null,
        readyAfterOpenCaps: rs.filter((r) => r.readyAfterOpenMs === "cap").length,
        readyAfterDependentsMsMedian: nums("readyAfterDependentsMs").length ? median(nums("readyAfterDependentsMs")) : null,
        readyAfterDependentsCaps: rs.filter((r) => r.readyAfterDependentsMs === "cap").length,
        refsAfterReadyClasses: count(rs.map((r) => r.refsAfterReady)),
        refsAfterDependentsClasses: count(rs.map((r) => r.refsAfterDependents.class)),
        runsWithProgress: rs.filter((r) => r.signals.progressBegin > 0).length,
        runsWithPushDiagnostics: rs.filter((r) => r.signals.publishDiagnosticsOpened > 0).length,
        pullAfterOpenMsMedian: nums2(rs.map((r) => r.pullAfterOpen?.ms)),
        pullAfterOpenItems: rs.map((r) => r.pullAfterOpen?.items),
        worksUnchanged: rs.every((r) => r.readyAfterOpenMs !== "cap" && r.readyAfterDependentsMs !== "cap" && r.refsAfterDependents.class === "correct"),
      };
    }
    out.repos[repo].summary = summary;
    saveResult(`${OUT}-readiness.json`, out);
  }
}
const count = (xs: string[]) => xs.reduce((a: Record<string, number>, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});
const nums2 = (xs: (number | undefined)[]) => { const f = xs.filter((x): x is number => typeof x === "number"); return f.length ? median(f) : null; };

// ---------- phase: config ----------
function tscRun(bin: string, cwd: string, tsconfig: string) {
  const t = performance.now();
  let text = "";
  try {
    text = execFileSync("node", [bin, "--noEmit", "--pretty", "false", "-p", tsconfig], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, timeout: 600_000 });
  } catch (e: any) {
    text = `${e.stdout ?? ""}${e.stderr ?? ""}`;
  }
  const lines = text.split("\n");
  const ts5 = lines.filter((l) => /error TS5\d{3}:/.test(l));
  const codes: Record<string, number> = {};
  for (const l of ts5) { const code = l.match(/(TS5\d{3})/)![1]!; codes[code] = (codes[code] ?? 0) + 1; }
  return {
    wallMs: Math.round(performance.now() - t),
    totalErrors: lines.filter((l) => /error TS\d+:/.test(l)).length,
    ts5Codes: codes,
    otherCodes: lines.filter((l) => /error TS\d+:/.test(l) && !/error TS5\d{3}:/.test(l)).reduce((a: Record<string, number>, l) => { const k = l.match(/(TS\d+):/)![1]!; a[k] = (a[k] ?? 0) + 1; return a; }, {}),
    otherSamples: lines.filter((l) => /error TS\d+:/.test(l) && !/error TS5\d{3}:/.test(l)).slice(0, 4).map((l) => redact(l.slice(0, 220))),
    ts5Messages: [...new Set(ts5.map((l) => redact(l.replace(/^.*?error /, "").slice(0, 200))))].slice(0, 8),
  };
}
async function config() {
  const out: any = { ...header(), phase: "config", note: "TS5xxx = option and config errors only; wall time is one run", repos: {} };
  const list: Record<string, string[]> = {
    hono: ["tsconfig.build.json", "tsconfig.spec.json"],
    tse: ["utils", "type-utils", "eslint-plugin"].flatMap((p) => [`packages/${p}/tsconfig.build.json`, `packages/${p}/tsconfig.spec.json`]),
  };
  for (const repo of repoIds) {
    const root = repoDir(repo);
    const rows: any[] = [];
    for (const tc of list[repo]!) {
      if (!existsSync(join(root, tc))) { rows.push({ tsconfig: tc, missing: true }); continue; }
      const ts6 = tscRun(join(NM, "typescript", "bin", "tsc"), root, tc);
      const ts7 = tscRun(join(NM, "typescript7", "bin", "tsc"), root, tc);
      rows.push({ tsconfig: tc, ts6: { version: out.versions.typescript6, ...ts6 }, ts7: { version: out.versions.typescript7, ...ts7 } });
      console.error("config", repo, tc, JSON.stringify(ts6.ts5Codes), JSON.stringify(ts7.ts5Codes), ts6.wallMs, ts7.wallMs);
      out.repos[repo] = { sha: REPOS[repo]!.sha, tsconfigs: rows };
      saveResult(`${OUT}-config.json`, out);
    }
    out.repos[repo] = { sha: REPOS[repo]!.sha, tsconfigs: rows };
  }
  saveResult(`${OUT}-config.json`, out);
}

// ---------- phase: ts7 ----------
const du = (p: string) => Number(execFileSync("du", ["-sk", p], { encoding: "utf8" }).split(/\s+/)[0]);
async function ts7() {
  const out: any = { ...header(), phase: "ts7", engines: {} };
  const ws = join(CACHE, "s4-ts7-ws");
  rmSync(ws, { recursive: true, force: true });
  cpSync(join(CACHE, "ts7-ws"), ws, { recursive: true });
  const u = 'import { hello } from "./a";\nconst label = "\u{1F600}é"; export const y = hello(3);\n';
  writeFileSync(join(ws, "src", "u.ts"), u);
  const uLine = 1;
  const uCol = u.split("\n")[uLine]!.indexOf("hello"); // UTF-16 index
  const utf8Col = Buffer.byteLength(u.split("\n")[uLine]!.slice(0, uCol));
  out.utf16Test = { uLine, utf16Col: uCol, utf8Col, note: "line has an astral character and a non-ASCII letter before the call" };
  const aUri = uriOf(ws, "src/a.ts");
  const open = (c: LspClient) => { for (const f of ["src/a.ts", "src/b.ts", "src/u.ts"]) c.didOpen(uriOf(ws, f), textOf(ws, f)); };
  for (const e of S4_ENGINES) {
    const c = makeClient(e, ws);
    const r: any = { engine: e };
    try {
      await c.initialize();
      r.rawCapabilities = c.initializeResult?.capabilities ?? null;
      r.serverInfo = c.initializeResult?.serverInfo ?? null;
      r.parsedCapabilities = parseCapabilities(c.initializeResult);
      open(c);
      const uUri = uriOf(ws, "src/u.ts");
      let defOk = false;
      for (const end = c.now() + 30_000; c.now() < end && !defOk;) {
        const res = await c.def(uUri, uLine, uCol).then((m) => m.result).catch(() => null);
        defOk = locKeys(ws, res).some((k) => k.startsWith("src/a.ts:0:"));
        if (!defOk) await sleep(100);
      }
      r.definitionFromUtf16Col = defOk;
      const defB = locKeys(ws, (await c.def(uriOf(ws, "src/b.ts"), 1, 18)).result);
      r.definitionFromB = defB;
      const refs = locKeys(ws, (await stableRefsAt(c, aUri, 0, 16)));
      r.references = refs;
      r.referencesIncludeU = refs.includes(`src/u.ts:${uLine}:${uCol}`);
      r.referencesUColumn = refs.filter((k) => k.startsWith("src/u.ts")).map((k) => Number(k.split(":")[2]));
      const pr = await c.prepareRename(aUri, 0, 16);
      r.prepareRename = pr.result ?? pr.error?.message ?? null;
      const rn = await c.rename(aUri, 0, 16, "hi");
      const edits = editKeys(ws, rn.result);
      r.renameEdits = edits;
      r.renameUColumnIsUtf16 = edits.includes(`src/u.ts:${uLine}:${uCol}`);
      r.renameUColumnIsUtf8 = utf8Col !== uCol && edits.includes(`src/u.ts:${uLine}:${utf8Col}`);
      const hv = await c.hover(aUri, 0, 16);
      const hc = hv.result?.contents;
      const htext = typeof hc === "string" ? hc : Array.isArray(hc) ? hc.map((x: any) => x.value ?? x).join("\n") : hc?.value ?? "";
      r.hover = { ok: /hello/.test(htext), kind: hc?.kind ?? (Array.isArray(hc) ? "array" : typeof hc), text: htext.slice(0, 120) };
      r.tsVersionMsg = c.log.find((l) => l.method === "$/typescriptVersion")?.note ?? null;
      r.versionLogs = c.versionLogs.filter((l) => !l.startsWith("Resolved client capabilities"));
    } catch (err) {
      r.error = String(err);
    } finally {
      await c.shutdown();
    }
    out.engines[e] = r;
    console.error("ts7", e, r.definitionFromUtf16Col, r.referencesIncludeU, r.renameUColumnIsUtf16, r.hover?.ok, r.error ?? "");
  }
  const a = out.engines["ts-ls"].rawCapabilities ?? {}, b = out.engines.tsgo.rawCapabilities ?? {};
  const pa = out.engines["ts-ls"].parsedCapabilities ?? {}, pb = out.engines.tsgo.parsedCapabilities ?? {};
  out.capabilityDiff = {
    parsedDifferences: Object.keys(pb).filter((k) => JSON.stringify(pa[k]) !== JSON.stringify(pb[k])).map((k) => ({ key: k, "ts-ls": pa[k], tsgo: pb[k] })),
    rawKeysOnlyInTsgo: Object.keys(b).filter((k) => !(k in a)),
    rawKeysOnlyInTsls: Object.keys(a).filter((k) => !(k in b)),
    shape: Object.fromEntries(["textDocumentSync", "positionEncoding", "diagnosticProvider", "renameProvider", "definitionProvider", "referencesProvider", "hoverProvider"].map((k) => [k, { "ts-ls": a[k] ?? null, tsgo: b[k] ?? null }])),
  };
  const tsDir = join(NM, "typescript7");
  // The installed platform package of the native binary, for example typescript-darwin-arm64.
  const plat = join(NM, "@typescript", `typescript-${platform()}-${arch()}`);
  out.sizesMB = {
    tsgo: { typescript7Pkg: Math.round(du(tsDir) / 1024), platformPkg: existsSync(plat) ? Math.round(du(plat) / 1024) : null, total: Math.round((du(tsDir) + (existsSync(plat) ? du(plat) : 0)) / 1024) },
    note: "ts-ls figures are the S1 installs (npm, prod deps): see ts-ls+typescript6 below",
  };
  for (const k of ["size-ts-ls-with-ts", "size-ts-ls-without-ts"]) {
    const p = join(CACHE, k, "node_modules");
    if (existsSync(p)) out.sizesMB[k] = Math.round(du(p) / 1024);
  }
  saveResult(`${OUT}-ts7.json`, out);
}
async function stableRefsAt(c: LspClient, uri: string, line: number, col: number) {
  let prev = -1;
  let res: any = [];
  for (let i = 0; i < 40; i++) {
    res = (await c.refs(uri, line, col)).result;
    const n = Array.isArray(res) ? res.length : 0;
    if (n > 0 && n === prev) break;
    prev = n;
    await sleep(300);
  }
  return res;
}

const phases: Record<string, () => Promise<void>> = { bakeoff, readiness, config, ts7 };
for (const p of PHASE === "all" ? ["bakeoff", "readiness", "config", "ts7"] : [PHASE]) {
  if (!phases[p]) throw new Error(`unknown phase ${p}`);
  console.error(`== phase ${p} ==`);
  await phases[p]!();
}
