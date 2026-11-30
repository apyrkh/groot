// S7: which Java language server? jdtls vs Oracle's NetBeans-based server. Throwaway spike.
// Usage: bun spikes/s7-java.ts <jdtls|oracle|all> --repo <dir> [--sym kind:file:line:col ...] [--runs N] [--anon] [--fixture] [--warm] [--out name]
//   --repo     any Maven or Gradle repo (default: the pinned log4j clone). Symbols are picked automatically unless --sym is given
//              (--sym interface:path/File.java:12:20 = 0-based line and column of the name in its declaration).
//   --fixture  run the Java 25 language-level checks on spikes/fixtures/java25 instead of a repo.
//   --anon     print and save numbers and counts only: no paths, names, modules, packages or server text.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, totalmem } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { redact, sleep } from "./lib/engines.ts";
import { CAP_MS, parseCapabilities, wire } from "./lib/groot-ready.ts";
import { LspClient, median, type Json } from "./lib/lsp.ts";
import { type JSym, autoPick, implementorFiles, javaFiles, moduleOf, usageSite, wordFiles } from "./lib/java-pick.ts";

const SPIKES = import.meta.dirname;
const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(`--${n}`);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const multi = (n: string) => argv.flatMap((a, i) => (a === `--${n}` ? [argv[i + 1]!] : []));
const WHICH = argv[0] && !argv[0].startsWith("--") ? argv[0] : "all";
const RUNS = Number(opt("runs") ?? 3);
const ANON = flag("anon");
const FIXTURE = flag("fixture");
const REPO = resolve(opt("repo") ?? (FIXTURE ? join(SPIKES, "fixtures/java25") : join(SPIKES, ".cache/log4j")));
const JDK = process.env.S7_JAVA_HOME ?? "/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home";
const JDTLS = process.env.S7_JDTLS ?? "jdtls";
const NBCODE = process.env.S7_NBCODE ?? join(SPIKES, ".cache/oracle-java/x/extension/nbcode/bin/nbcode.sh");
const DATA = join(SPIKES, ".cache/s7-data");
const SERVERS = (WHICH === "all" ? ["jdtls", "oracle"] : [WHICH]) as ("jdtls" | "oracle")[];
const LONG = Number(process.env.S7_LONG_MS ?? 600_000); // cap for "first correct answer"

const sh = (cmd: string, args: string[], env?: Record<string, string>) => {
  try {
    const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, ...env } });
    return `${r.stdout}${r.stderr}`.trim();
  } catch (e: any) {
    return String(e.stderr ?? e.message ?? "").trim();
  }
};
const mb = (kb: number) => Math.round(kb / 1024);
const uriOf = (rel: string) => pathToFileURL(join(REPO, rel)).href;
const relOf = (uri: string) => (uri.startsWith("file:") ? relative(REPO, fileURLToPath(uri)) : `${uri.split(":")[0]}:`); // non-file URIs (jar, jrt, jdt) keep only the scheme
const textOf = (rel: string) => readFileSync(join(REPO, rel), "utf8");

function launch(server: "jdtls" | "oracle", cold: boolean) {
  const key = createHash("sha1").update(REPO).digest("hex").slice(0, 8);
  const data = join(DATA, `${server}-${key}`);
  if (cold) rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const runtimes = [{ name: "JavaSE-25", path: JDK, default: true }];
  if (server === "jdtls") {
    return new LspClient({
      cmd: JDTLS,
      args: ["-data", data],
      cwd: REPO,
      rootDir: REPO,
      env: { JAVA_HOME: JDK },
      initializationOptions: { settings: { java: { configuration: { runtimes } } } },
      configuration: { java: { configuration: { runtimes } } },
    });
  }
  return new LspClient({
    cmd: NBCODE,
    args: ["--jdkhome", JDK, "--userdir", data, "--start-java-language-server=stdio"],
    cwd: REPO,
    rootDir: REPO,
    env: { JAVA_HOME: JDK },
    configuration: {},
  });
}

const TIMEOUT = Symbol("timeout");
async function req(c: LspClient, method: string, params: Json, ms = 120_000) {
  const t = performance.now();
  const r = await Promise.race([c.request(method, params), sleep(ms).then(() => TIMEOUT)]);
  const took = Math.round(performance.now() - t);
  if (r === TIMEOUT) return { ms: took, status: "timeout" as const, result: null as Json };
  if (r.error) return { ms: took, status: "error" as const, code: r.error.code as number, result: null as Json };
  const empty = r.result == null || (Array.isArray(r.result) && r.result.length === 0);
  return { ms: took, status: empty ? ("empty" as const) : ("ok" as const), result: r.result as Json };
}
const at = (rel: string, line: number, col: number) => ({ textDocument: { uri: uriOf(rel) }, position: { line, character: col } });
const locFiles = (res: Json): string[] => {
  const arr: Json[] = !res ? [] : Array.isArray(res) ? res : [res];
  return arr.map((l) => relOf(l.uri ?? l.targetUri)).sort();
};
const editFiles = (e: Json): string[] => {
  const out: string[] = [];
  for (const [u, es] of Object.entries(e?.changes ?? {})) for (let i = 0; i < (es as Json[]).length; i++) out.push(relOf(u));
  for (const dc of e?.documentChanges ?? []) for (let i = 0; i < (dc.edits?.length ?? 0); i++) out.push(relOf(dc.textDocument.uri));
  return out;
};

/** References until the count is stable twice in a row. */
async function stableRefs(c: LspClient, s: JSym, capMs = 180_000) {
  const t0 = performance.now();
  let prev = -1;
  let keys: string[] = [];
  let polls = 0;
  while (performance.now() - t0 < capMs) {
    polls++;
    const r = await req(c, "textDocument/references", { ...at(s.file, s.line, s.col), context: { includeDeclaration: false } }, 120_000);
    keys = locFiles(r.result);
    if (keys.length > 0 && keys.length === prev) break;
    prev = keys.length;
    await sleep(300);
  }
  return { files: [...new Set(keys)], count: keys.length, polls, ms: Math.round(performance.now() - t0) };
}

const setDiff = (a: string[], b: string[]) => {
  const sb = new Set(b);
  return a.filter((x) => !sb.has(x));
};
const cmp = (got: string[], truth: string[]) => {
  const missing = setDiff(truth, got);
  const extra = setDiff(got, truth);
  return { got: got.length, truth: truth.length, missing: missing.length, extra: extra.length, missingSample: missing.slice(0, 4), extraSample: extra.slice(0, 4) };
};

async function runOnce(server: "jdtls" | "oracle", syms: JSym[], cold: boolean) {
  const c = launch(server, cold);
  const w = wire(c);
  const sig = { statusTypes: {} as Record<string, number>, serviceReadyMs: -1, progressBegin: 0, progressEnd: 0, firstProgressMs: -1, lastProgressEndMs: -1, firstPushMs: -1, pushedFor: new Set<string>(), indexedMsg: -1, logErr: 0 };
  const diagByFile = new Map<string, { t: number; errors: number; total: number }>();
  c.onNotification((m, t) => {
    const ms = Math.round(t);
    if (m.method === "language/status") {
      const ty = String(m.params?.type);
      sig.statusTypes[ty] = (sig.statusTypes[ty] ?? 0) + 1;
      if (ty === "ServiceReady" && sig.serviceReadyMs < 0) sig.serviceReadyMs = ms;
    } else if (m.method === "$/progress") {
      const k = m.params?.value?.kind;
      if (k === "begin") (sig.progressBegin++, sig.firstProgressMs < 0 && (sig.firstProgressMs = ms));
      if (k === "end") (sig.progressEnd++, (sig.lastProgressEndMs = ms));
    } else if (m.method === "window/showMessage" && /index/i.test(String(m.params?.message))) sig.indexedMsg = ms;
    else if (m.method === "window/logMessage" && m.params?.type === 1) sig.logErr++;
    else if (m.method === "textDocument/publishDiagnostics") {
      const ds: Json[] = m.params.diagnostics ?? [];
      diagByFile.set(relOf(m.params.uri), { t: ms, errors: ds.filter((d) => d.severity === 1).length, total: ds.length });
      if (sig.firstPushMs < 0) sig.firstPushMs = ms;
    }
  });
  const run: Json = { server, cold };
  const tInit = await c.initialize();
  run.initializeMs = Math.round(tInit);
  const caps = parseCapabilities(c.initializeResult?.capabilities ?? {});
  run.serverInfo = c.initializeResult?.serverInfo ?? null;
  const rawCaps = c.initializeResult?.capabilities ?? {};
  run.capabilities = Object.fromEntries(["definitionProvider", "typeDefinitionProvider", "implementationProvider", "referencesProvider", "renameProvider", "hoverProvider", "documentSymbolProvider", "workspaceSymbolProvider", "callHierarchyProvider", "diagnosticProvider"].map((k) => [k, rawCaps[k] ? (rawCaps[k] === true ? true : "options") : false]));
  run.parsedPullDiagnostics = !!(caps as Json).pullDiagnostics;
  run.renamePrepare = !!rawCaps.renameProvider?.prepareProvider;

  const first = syms[0]!;
  const use = usageSite(REPO, first);
  w.open(uriOf(first.file), textOf(first.file));
  const readyP = w.readiness.waitReady(CAP_MS).then((r) => ({ ...r, at: Math.round(c.now()) }));

  // Cold start: poll definition at a usage site until it points at the declaration file.
  const firstAnswer = (async () => {
    const f = use ?? { file: first.file, line: first.line, col: first.col };
    if (use) w.open(uriOf(use.file), textOf(use.file));
    const t0 = performance.now();
    let polls = 0;
    while (performance.now() - t0 < LONG) {
      polls++;
      const r = await req(c, "textDocument/definition", at(f.file, f.line, f.col), 60_000);
      if (r.status === "ok" && locFiles(r.result).includes(first.file)) return { ms: Math.round(c.now()), polls };
      await sleep(250);
    }
    return { ms: -1, polls };
  })();

  const ready = await readyP;
  run.readiness = { ready: ready.ready, waitedMs: Math.round(ready.ms), atMs: ready.at, capMs: CAP_MS };
  // What groot does after the ready wait: one references call, no polling.
  const refsAtReady = await req(c, "textDocument/references", { ...at(first.file, first.line, first.col), context: { includeDeclaration: false } }, 120_000);
  const truthRefs = wordFiles(REPO, first.name, false).filter((f) => f !== first.file);
  const g = locFiles(refsAtReady.result).filter((f) => f !== first.file);
  run.referencesAtReady = { ms: refsAtReady.ms, status: refsAtReady.status, ...cmp([...new Set(g)], truthRefs) };
  const fa = await firstAnswer;
  run.coldStartToFirstCorrectMs = fa.ms;
  run.firstAnswerPolls = fa.polls;
  run.rssAfterFirstAnswerMB = mb(c.rssKb());

  // Per symbol: references (stable), implementation, rename, with ground truth.
  run.symbols = [];
  for (const s of syms) {
    const out: Json = { kind: s.kind };
    if (s.kind !== "interface" || true) {
      const refs = await stableRefs(c, s);
      // loose truth = every textual hit (Javadoc, strings); strict truth = code lines only. A real miss is absent from loose.
      const loose = wordFiles(REPO, s.name, false).filter((f) => f !== s.file);
      const truth = wordFiles(REPO, s.name).filter((f) => f !== s.file);
      const files = refs.files.filter((f) => f !== s.file);
      out.references = { ms: refs.ms, polls: refs.polls, locations: refs.count, vsLoose: cmp(files, loose), vsStrict: cmp(files, truth), ...(process.env.S7_LISTS ? { gotFiles: files, looseFiles: loose, strictFiles: truth } : {}) };
      const modsT = new Set(truth.map((f) => moduleOf(REPO, f)));
      const modsG = new Set(files.map((f) => moduleOf(REPO, f)));
      out.modules = { truth: modsT.size, got: modsG.size };
    }
    const pos = at(s.file, s.line, s.col);
    const prep = await req(c, "textDocument/prepareRename", pos);
    out.prepareRename = { ms: prep.ms, status: prep.status };
    const ren = await req(c, "textDocument/rename", { ...pos, newName: `${s.name}Renamed` });
    const ef = editFiles(ren.result);
    out.rename = { ms: ren.ms, status: ren.status, edits: ef.length, files: new Set(ef).size, modules: new Set(ef.map((f) => moduleOf(REPO, f))).size };
    const td = await req(c, "textDocument/typeDefinition", use && s.kind !== "interface" ? at(use.file, use.line, use.col) : pos);
    out.typeDefinition = { ms: td.ms, status: td.status, count: locFiles(td.result).length };
    const hv = await req(c, "textDocument/hover", pos);
    out.hover = { ms: hv.ms, status: hv.status, chars: JSON.stringify(hv.result?.contents ?? "").length };
    if (s.kind !== "class") {
      const im = await req(c, "textDocument/implementation", pos, 180_000);
      const got = [...new Set(locFiles(im.result))].filter((f) => f !== s.file);
      const truth = s.kind === "interface" ? implementorFiles(REPO, s.name).filter((f) => f !== s.file) : [];
      out.implementation = { ms: im.ms, status: im.status, locations: locFiles(im.result).length, ...(s.kind === "interface" ? cmp(got, truth) : { files: got.length }), modules: new Set(got.map((f) => moduleOf(REPO, f))).size };
    }
    const ch = await req(c, "textDocument/prepareCallHierarchy", pos);
    let inc = -1;
    if (ch.status === "ok") inc = (await req(c, "callHierarchy/incomingCalls", { item: ch.result[0] })).result?.length ?? 0;
    out.callHierarchy = { ms: ch.ms, status: ch.status, incoming: inc };
    run.symbols.push(out);
  }
  const ds = await req(c, "textDocument/documentSymbol", { textDocument: { uri: uriOf(first.file) } });
  const countSyms = (a: Json[]): number => a.reduce((n, x) => n + 1 + countSyms(x.children ?? []), 0);
  run.documentSymbol = { ms: ds.ms, status: ds.status, symbols: Array.isArray(ds.result) ? countSyms(ds.result) : 0, hierarchical: !!ds.result?.[0]?.children || ds.result?.[0]?.selectionRange !== undefined };
  const ws = await req(c, "workspace/symbol", { query: first.name });
  run.workspaceSymbol = { ms: ws.ms, status: ws.status, results: ws.result?.length ?? 0, foundDecl: (ws.result ?? []).some((x: Json) => relOf(x.location.uri) === first.file) };
  // Diagnostics: push for the opened file, or pull
  const dg: Json = { push: false, pull: false };
  const t0 = performance.now();
  while (performance.now() - t0 < 20_000 && !diagByFile.has(first.file)) await sleep(200);
  const pushed = diagByFile.get(first.file);
  if (pushed) Object.assign(dg, { push: true, pushAtMs: pushed.t, errors: pushed.errors, total: pushed.total });
  if (rawCaps.diagnosticProvider) {
    const pr = await req(c, "textDocument/diagnostic", { textDocument: { uri: uriOf(first.file) } });
    Object.assign(dg, { pull: pr.status !== "error", pullMs: pr.ms, pullItems: pr.result?.items?.length ?? 0 });
  }
  run.diagnostics = dg;
  // Silence check: is the server still busy?
  const idleBefore = sig.lastProgressEndMs;
  run.rssAfterAllMB = mb(c.rssKb());
  run.signals = { statusTypes: sig.statusTypes, serviceReadyMs: sig.serviceReadyMs, firstProgressMs: sig.firstProgressMs, progressBegin: sig.progressBegin, progressEnd: sig.progressEnd, lastProgressEndMs: idleBefore, indexedMessageMs: sig.indexedMsg, firstPushMs: sig.firstPushMs, errorLogs: sig.logErr, pushedFiles: diagByFile.size };
  const pid = c.proc.pid!;
  await c.shutdown();
  await sleep(3000);
  run.processGone3sAfterShutdown = !alive(pid) && sh("ps", ["-axo", "pid=,ppid="]).split("\n").every((l) => !l.trim().endsWith(` ${pid}`));
  return run;
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Java 25 language-level checks on the fixture. */
async function fixtureRun(server: "jdtls" | "oracle") {
  const files = javaFiles(REPO).sort();
  const c = launch(server, true);
  const diag = new Map<string, { errors: number; total: number; msgs: string[] }>();
  c.onNotification((m) => {
    if (m.method === "textDocument/publishDiagnostics") {
      const ds: Json[] = m.params.diagnostics ?? [];
      diag.set(relOf(m.params.uri), { errors: ds.filter((d) => d.severity === 1).length, total: ds.length, msgs: ds.filter((d) => d.severity === 1).map((d) => String(d.message).slice(0, 120)) });
    }
  });
  await c.initialize();
  for (const f of files) c.notify("textDocument/didOpen", { textDocument: { uri: uriOf(f), languageId: "java", version: 1, text: textOf(f) } });
  const pos = (f: string, needle: string, nth = 0) => {
    const lines = textOf(f).split("\n");
    let k = 0;
    for (let i = 0; i < lines.length; i++) {
      let from = -1;
      while ((from = lines[i]!.indexOf(needle, from + 1)) >= 0) if (k++ === nth) return { line: i, col: from };
    }
    throw new Error(`no ${needle} in ${f}`);
  };
  const q = async (name: string, method: string, f: string, needle: string, expect: (r: Json) => boolean, nth = 0, extra: Json = {}) => {
    const p = pos(f, needle, nth);
    const t0 = performance.now();
    let last: any;
    // Poll: the project may still be loading.
    while (performance.now() - t0 < 60_000) {
      last = await req(c, method, { ...at(f, p.line, p.col), ...extra }, 60_000);
      if (last.status !== "timeout" && expect(last.result)) return { name, pass: true, ms: Math.round(performance.now() - t0), status: last.status };
      await sleep(500);
    }
    return { name, pass: false, ms: -1, status: last?.status, got: JSON.stringify(last?.result)?.slice(0, 160) };
  };
  const has = (rel: string) => (r: Json) => locFiles(r).includes(rel) || JSON.stringify(r ?? "").includes(rel);
  const checks: Json[] = [];
  const A = "src/main/java/app/";
  checks.push(await q("definition Describe.describe from compact file (JEP 512)", "textDocument/definition", "src/main/java/Compact.java", "Describe.describe", has(`${A}Describe.java`), 0));
  checks.push(await q("definition of unnamed-class method greet", "textDocument/definition", "src/main/java/Compact.java", "greet(new", (r) => locFiles(r).includes("src/main/java/Compact.java")));
  checks.push(await q("definition of Base ctor via super(...) after statements (JEP 513)", "textDocument/definition", `${A}Derived.java`, "super(fixed)", has(`${A}Base.java`)));
  checks.push(await q("definition of List from `import module java.base` (JEP 511)", "textDocument/definition", `${A}Describe.java`, "List<String>", (r) => JSON.stringify(r ?? "").includes("List")));
  checks.push(await q("hover on List from `import module java.base` (JEP 511)", "textDocument/hover", `${A}Describe.java`, "List<String>", (r) => JSON.stringify(r ?? "").includes("List")));
  checks.push(await q("hover on ScopedValue (final in 25)", "textDocument/hover", `${A}Describe.java`, "ScopedValue<String>", (r) => JSON.stringify(r ?? "").includes("ScopedValue")));
  checks.push(await q("implementation of sealed Shape", "textDocument/implementation", `${A}Shape.java`, "Shape", (r) => ["Circle", "Square"].every((n) => locFiles(r).includes(`${A}${n}.java`)), 0));
  checks.push(await q("references of record Circle (switch pattern)", "textDocument/references", `${A}Circle.java`, "Circle", (r) => locFiles(r).includes(`${A}Describe.java`), 0, { context: { includeDeclaration: false } }));
  checks.push(await q("rename of Derived.doubled", "textDocument/rename", `${A}Derived.java`, "doubled", (r) => editFiles(r).includes("src/main/java/Compact.java"), 0, { newName: "twice" }));
  await sleep(4000);
  const errors = files.map((f) => ({ file: f, ...(diag.get(f) ?? { errors: -1, total: -1, msgs: [] }) }));
  // Control: break Spare.java in memory; diagnostics must report an error.
  const bad = "src/main/java/app/Spare.java";
  const before = diag.get(bad)?.errors ?? -1;
  c.notify("textDocument/didChange", { textDocument: { uri: uriOf(bad), version: 2 }, contentChanges: [{ text: 'package app;\npublic class Spare { int value = "text"; }\n' }] });
  const tc = performance.now();
  while (performance.now() - tc < 20_000 && (diag.get(bad)?.errors ?? 0) < 1) await sleep(200);
  const control = { errorsBefore: before, errorsAfter: diag.get(bad)?.errors ?? -1, ms: Math.round(performance.now() - tc) };
    const out = {
    server,
    checks,
    diagnostics: { files: errors.length, withErrors: errors.filter((e) => e.errors > 0).length, noPush: errors.filter((e) => e.errors < 0).length, falseErrors: errors.flatMap((e) => e.msgs).slice(0, 6), perFile: errors.filter((e) => e.file !== bad).map((e) => ({ file: e.file, errors: e.errors, total: e.total })), control },
    javacReference: "javac --release 25 compiles all 8 files with 0 errors (checked by hand)",
  };
  await c.shutdown();
  return out;
}

function header() {
  return {
    date: new Date().toISOString(),
    machine: { platform: platform(), arch: arch(), cpu: ANON ? undefined : cpus()[0]?.model, cores: cpus().length, memGB: Math.round(totalmem() / 2 ** 30) },
    versions: {
      projectJdk: sh(join(JDK, "bin/java"), ["-version"]).split("\n")[0],
      jdtls: sh("brew", ["list", "--versions", "jdtls"]),
      oracleExtension: (() => {
        try {
          return JSON.parse(readFileSync(join(SPIKES, ".cache/oracle-java/x/extension/package.json"), "utf8")).version;
        } catch {
          return "missing";
        }
      })(),
      bun: Bun.version,
    },
    runsPerServer: RUNS,
  };
}

function summarize(runs: Json[]) {
  const m = (f: (r: Json) => number) => {
    const xs = runs.map(f).filter((x) => x >= 0);
    return xs.length ? Math.round(median(xs)) : -1;
  };
  return {
    runs: runs.length,
    initializeMsMedian: m((r) => r.initializeMs),
    coldStartToFirstCorrectMsMedian: m((r) => r.coldStartToFirstCorrectMs),
    readyWithinCap: runs.filter((r) => r.readiness.ready).length,
    readyAtMsMedian: m((r) => r.readiness.atMs),
    referencesAtReady: { correct: runs.filter((r) => r.referencesAtReady.status === "ok" && r.referencesAtReady.missing <= 1).length, of: runs.length },
    rssAfterFirstAnswerMBMedian: m((r) => r.rssAfterFirstAnswerMB),
    rssAfterAllMBMedian: m((r) => r.rssAfterAllMB),
    processGoneRuns: runs.filter((r) => r.processGone3sAfterShutdown).length,
  };
}

function anonymize(o: Json): Json {
  // Keep numbers, booleans and fixed vocabulary only.
  const drop = new Set(["missingSample", "extraSample", "serverInfo", "files", "file", "name", "got", "msgs", "falseErrors"]);
  const walk = (v: Json): Json => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !drop.has(k) || typeof (v as Json)[k] === "number").map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(o);
}

const stamp = new Date().toISOString().slice(0, 10);
async function main() {
  if (!existsSync(REPO)) throw new Error("repo path not found");
  if (FIXTURE) {
    const out: Json = { ...header(), phase: "fixture", servers: {} };
    for (const s of SERVERS) {
      console.error(`fixture: ${s}`);
      out.servers[s] = await fixtureRun(s);
    }
    const body = ANON ? anonymize(out) : out;
    writeFileSync(join(SPIKES, "results", `s7-fixture${ANON ? "-anon" : ""}.json`), `${redact(JSON.stringify(body, null, 1))}\n`);
    console.log(redact(JSON.stringify(body, null, 1)));
    return;
  }
  const given = multi("sym").map((s) => {
    const [kind, file, line, col] = s.split(":");
    const sym = { kind: kind as JSym["kind"], file: file!, line: Number(line), col: Number(col), name: "" };
    sym.name = /\w+/.exec(textOf(file!).split("\n")[sym.line]!.slice(sym.col))![0];
    return sym;
  });
  const syms = given.length ? given : autoPick(REPO);
  if (!syms.length) throw new Error("no symbols found; pass --sym");
  const files = javaFiles(REPO);
  const mods = new Set(files.map((f) => moduleOf(REPO, f)));
  const out: Json = {
    ...header(),
    phase: "repo",
    repo: { id: ANON ? "anon" : opt("repo") ? relative(SPIKES, REPO) : "log4j", javaFilesMain: files.length, modulesWithMainJava: mods.size, build: existsSync(join(REPO, "pom.xml")) ? "maven" : "gradle" },
    symbols: syms.map((s) => ({ kind: s.kind, ...(ANON ? {} : { name: s.name, file: s.file }), truthReferenceFiles: wordFiles(REPO, s.name, false).length, truthModules: new Set(wordFiles(REPO, s.name, false).map((f) => moduleOf(REPO, f))).size })),
    servers: {},
  };
  for (const s of SERVERS) {
    const runs: Json[] = [];
    for (let i = 0; i < RUNS; i++) {
      console.error(`${s} run ${i + 1}/${RUNS}`);
      runs.push(await runOnce(s, syms, true));
    }
    if (flag("warm")) runs.push({ ...(await runOnce(s, syms, false)), warm: true });
    out.servers[s] = { summary: summarize(runs.filter((r) => !r.warm)), runs };
    writeFileSync(join(SPIKES, "results", `${opt("out") ?? "s7-partial"}.partial.json`), `${redact(JSON.stringify(ANON ? anonymize(out) : out, null, 1))}\n`);
  }
  const body = ANON ? anonymize(out) : out;
  const name = opt("out") ?? (ANON ? `s7-anon-${stamp}.json` : "s7-repo.json");
  writeFileSync(join(SPIKES, "results", name), `${redact(JSON.stringify(body, null, 1))}\n`);
  console.log(redact(JSON.stringify(body.servers && Object.fromEntries(Object.entries(body.servers).map(([k, v]: [string, any]) => [k, v.summary])), null, 1)));
  console.error(`saved results/${name}`);
}
await main();
process.exit(0);
