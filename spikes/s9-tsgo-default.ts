// S9 (tsgo-default): can tsgo be the default engine on TS 6 workspaces?
// Usage: bun spikes/s9-tsgo-default.ts <parity|code-actions|config|diagnostics|cost> [runs=3] [repo,repo]
// tsgo is the repo's own TypeScript 7 (dev dependency), started through groot's override
// (GROOT_TS_ENGINE=tsgo + GROOT_TS_SERVER_PATH semantics). ts-ls uses the workspace TypeScript.
// Real repos are only read (dry runs); fixtures are throw-away copies in the OS temp dir.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, tmpdir, totalmem } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createToolCore } from "../src/core/tool-core.ts";
import { createLogger } from "../src/logger.ts";
import { createTsProvider } from "../src/providers/ts/index.ts";
import { detectRuntime, type Runtime } from "../src/runtime/index.ts";
import { allTools } from "../src/tools/index.ts";
import { REPOS, repoDir } from "./repos.ts";
import { redact, sleep } from "./lib/engines.ts";
import { CAPABILITIES, type Json, LspClient, median, processTreeRssKb } from "./lib/lsp.ts";

const PHASE = process.argv[2] ?? "";
const RUNS = Number(process.argv[3] ?? 3);
const repoIds = (process.argv[4] ?? "hono,tse").split(",");
const ROOT = join(import.meta.dirname, "..");
const TS7_PKG = join(ROOT, "node_modules", "typescript");
const TS7_TSC = join(TS7_PKG, "bin", "tsc");
const TS7_NATIVE = join(ROOT, "node_modules", "@typescript", `typescript-${platform()}-${arch()}`, "lib", "tsc");
const TS6_TSC = join(import.meta.dirname, "node_modules", "typescript", "bin", "tsc");
const TSLS = join(import.meta.dirname, "node_modules", ".bin", "typescript-language-server");
/** `default`: no engine option (phase 2: tsgo with a ts-ls diagnostics server on TS 6). */
type Engine = "ts-ls" | "tsgo" | "default";

const version = (dir: string) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version as string;
function header() {
  return {
    date: new Date().toISOString(),
    machine: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, cores: cpus().length, memGB: Math.round(totalmem() / 2 ** 30) },
    versions: { typescript7: version(TS7_PKG), typescript6Cli: version(join(import.meta.dirname, "node_modules", "typescript")), tsls: version(join(import.meta.dirname, "node_modules", "typescript-language-server")), bun: Bun.version },
    otherServersAtStart: otherServers(),
  };
}
/** Language servers running on this machine that this process did not start. */
function otherServers(): number {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" }).trim().split("\n");
  const mine = new Set<number>([process.pid]);
  const parsed = rows.map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)!).filter(Boolean).map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3]! }));
  for (let grew = true; grew;) {
    grew = false;
    for (const r of parsed) if (!mine.has(r.pid) && mine.has(r.ppid)) { mine.add(r.pid); grew = true; }
  }
  return parsed.filter((r) => !mine.has(r.pid) && /tsserver|typescript-language-server|tsc --lsp|lib\/tsc --lsp|basedpyright|jdtls/.test(r.cmd)).length;
}

/** Like saveResult, and temp dirs of the fixture copies become <tmp>/. */
function save(name: string, obj: unknown) {
  const text = redact(JSON.stringify(obj, null, 1)).replace(/(\/private)?\/var\/folders\/[^/"\\]+\/[^/"\\]+\/T\/|\/tmp\//g, "<tmp>/");
  writeFileSync(join(import.meta.dirname, "results", name), `${text}\n`);
}

const quiet: Runtime = { ...detectRuntime(), writeStderr: () => {} };
function core(engine: Engine, logs?: string[]) {
  const runtime: Runtime = logs ? { ...quiet, writeStderr: (t) => void logs.push(redact(t.trim())) } : quiet;
  const logger = createLogger(runtime, logs ? "info" : "error");
  const provider = createTsProvider(
    engine === "default" ? { logger } : engine === "tsgo" ? { logger, engine: "tsgo", serverPath: TS7_TSC } : { logger, engine: "ts-ls" },
  );
  return createToolCore({ runtime, logger, providers: [provider], tools: allTools, version: "s9" });
}
type Core = ReturnType<typeof core>;
const call = async (c: Core, root: string, tool: string, args: Record<string, unknown>) => {
  const t = performance.now();
  const r = await c.run(tool, args, { root });
  return { ms: Math.round(performance.now() - t), error: r.isError === true, text: redact(r.text) };
};
const selfRssKb = () => Number(execFileSync("ps", ["-o", "rss=", "-p", String(process.pid)], { encoding: "utf8" }).trim());
/** RSS of the server process trees this process started (its descendants). */
const serversRssMB = () => Math.round((processTreeRssKb(process.pid) - selfRssKb()) / 1024);
const truth = (repo: string): Json[] => JSON.parse(readFileSync(join(import.meta.dirname, "results", `groundtruth-${repo}.json`), "utf8")).symbols;

// ---------- Q3: rename and move on the real repos, both engines, dry runs ----------
const MOVES: Record<string, { file: string; newPath: string }> = {
  hono: { file: "src/utils/body.ts", newPath: "src/helper/body/parse.ts" },
  tse: { file: "packages/type-utils/src/predicates.ts", newPath: "packages/type-utils/src/predicates/index.ts" },
};
async function parity() {
  const out: Json = { ...header(), phase: "parity", note: "dry runs; output text compared", repos: {} };
  for (const repo of repoIds) {
    const root = repoDir(repo);
    const res: Json = {};
    for (const engine of ["ts-ls", "tsgo"] as Engine[]) {
      const c = core(engine);
      const r: Json = {};
      try {
        for (const s of truth(repo)) {
          r[`rename ${s.name}`] = await call(c, root, "lsp_rename", { file: s.decl.file, line: s.decl.line + 1, symbol: s.name, newName: `${s.name}Renamed`, dryRun: true });
          r[`references ${s.name}`] = await call(c, root, "lsp_references", { file: s.decl.file, line: s.decl.line + 1, symbol: s.name });
        }
        r.move = await call(c, root, "lsp_move_file", { ...MOVES[repo]!, dryRun: true });
      } finally {
        await c.dispose();
      }
      res[engine] = r;
      console.error("parity", repo, engine, Object.entries(r).map(([k, v]: [string, Json]) => `${k}:${v.error ? "ERR" : v.ms}`).join(" "));
    }
    const same: Json = {};
    for (const k of Object.keys(res["ts-ls"])) same[k] = res["ts-ls"][k].text === res.tsgo[k].text;
    out.repos[repo] = { sha: REPOS[repo]!.sha, same, results: res };
    save("s9-parity-repos.json", out);
  }
}

// ---------- Q3 for items 5 and 6: code actions on both engines (raw LSP) ----------
const PROBE = [
  'import { subtract } from "./math";',
  'import { add as plus } from "./math";',
  "",
  "export const three = plus(1, 2);",
  "export const four = add(2, 2);",
  "",
  "export function moveMe(x: number): number {",
  "  return plus(x, 1);",
  "}",
  "",
].join("\n");
const KIND_PROBES = ["source", "source.organizeImports", "source.organizeImports.ts", "source.addMissingImports", "source.addMissingImports.ts", "source.removeUnusedImports", "source.removeUnused", "source.removeUnused.ts", "source.fixAll", "source.fixAll.ts", "source.sortImports"];
function summarize(root: string, a: Json) {
  if (a?.command && typeof a.command === "string") return { title: a.title, command: a.command, args: redact(JSON.stringify(a.arguments ?? []).slice(0, 160)) };
  const edits: string[] = [];
  const e = a.edit;
  for (const [u, es] of Object.entries(e?.changes ?? {})) for (const x of es as Json[]) edits.push(`${relative(root, fileURLToPath(u))}:${x.range.start.line + 1}`);
  for (const dc of e?.documentChanges ?? []) {
    if (dc.edits) for (const x of dc.edits) edits.push(`${relative(root, fileURLToPath(dc.textDocument.uri))}:${x.range.start.line + 1}`);
    else edits.push(`${dc.kind ?? "?"} ${redact(dc.uri ?? dc.newUri ?? "")}`);
  }
  return { title: a.title, kind: a.kind, edits, newTexts: (Object.values(e?.changes ?? {}).flat() as Json[]).concat((e?.documentChanges ?? []).flatMap((d: Json) => d.edits ?? [])).map((x: Json) => x.newText.slice(0, 80)), command: a.command?.command, commandArgs: a.command ? redact(JSON.stringify(a.command.arguments ?? []).slice(0, 200)) : undefined, data: a.data !== undefined, disabled: a.disabled?.reason };
}
async function codeActions() {
  const out: Json = { ...header(), phase: "code-actions", fixture: "test/fixtures/single (TS 6, no workspace TypeScript) + src/probe.ts", engines: {} };
  CAPABILITIES.textDocument.codeAction = {
    codeActionLiteralSupport: { codeActionKind: { valueSet: ["", "quickfix", "refactor", "refactor.extract", "refactor.inline", "refactor.move", "refactor.rewrite", "source", "source.organizeImports", "source.fixAll"] } },
    isPreferredSupport: true, disabledSupport: true, dataSupport: true, resolveSupport: { properties: ["edit"] },
  };
  CAPABILITIES.textDocument.diagnostic = {};
  CAPABILITIES.workspace.workspaceEdit = { documentChanges: true, resourceOperations: ["create", "rename", "delete"] };
  for (const engine of ["ts-ls", "tsgo"] as Engine[]) {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "s9-ca-")));
    const root = join(base, "single");
    cpSync(join(ROOT, "test", "fixtures", "single"), root, { recursive: true });
    writeFileSync(join(root, "src", "probe.ts"), PROBE);
    const c = engine === "tsgo"
      ? new LspClient({ cmd: TS7_NATIVE, args: ["--lsp", "--stdio"], cwd: root, rootDir: root })
      : new LspClient({ cmd: TSLS, args: ["--stdio"], cwd: root, rootDir: root, initializationOptions: { hostInfo: "groot-mcp", tsserver: { path: join(import.meta.dirname, "node_modules", "typescript", "lib", "tsserver.js") } } });
    const pushed: Json[] = [];
    c.onNotification((m) => { if (m.method === "textDocument/publishDiagnostics" && m.params.uri.endsWith("probe.ts")) pushed.push(m.params.diagnostics); });
    const r: Json = {};
    try {
      await c.initialize();
      const caps = c.initializeResult.capabilities;
      r.codeActionProvider = caps.codeActionProvider ?? null;
      r.executeCommands = caps.executeCommandProvider?.commands ?? null;
      const uri = pathToFileURL(join(root, "src", "probe.ts")).href;
      for (const f of ["src/math.ts", "src/probe.ts"]) c.didOpen(pathToFileURL(join(root, f)).href, readFileSync(join(root, f), "utf8"));
      let diags: Json[] = [];
      for (const end = performance.now() + 20_000; performance.now() < end;) {
        if (engine === "tsgo") diags = (await c.pullDiagnostics(uri)).result?.items ?? [];
        else diags = pushed.at(-1) ?? [];
        if (diags.some((d: Json) => d.code === 2304)) break;
        await sleep(300);
      }
      r.diagnostics = diags.map((d: Json) => `${d.code} ${d.range.start.line + 1}`);
      const whole = { start: { line: 0, character: 0 }, end: { line: PROBE.split("\n").length - 1, character: 0 } };
      r.byKind = {};
      for (const k of KIND_PROBES) {
        const m = await c.request("textDocument/codeAction", { textDocument: { uri }, range: whole, context: { diagnostics: diags, only: [k], triggerKind: 1 } });
        r.byKind[k] = m.error ? { error: m.error.message } : (m.result ?? []).map((a: Json) => summarize(root, a));
      }
      const missing = diags.filter((d: Json) => d.code === 2304);
      if (missing[0]) {
        const m = await c.request("textDocument/codeAction", { textDocument: { uri }, range: missing[0].range, context: { diagnostics: missing, only: ["quickfix"], triggerKind: 1 } });
        r.quickfixMissingName = m.error ? { error: m.error.message } : (m.result ?? []).map((a: Json) => summarize(root, a));
      }
      // Move: cursor on the function name, then the whole declaration selected.
      const line = 6;
      for (const [label, range] of [["cursor", { start: { line, character: 18 }, end: { line, character: 18 } }], ["selection", { start: { line, character: 0 }, end: { line: line + 2, character: 1 } }]] as const) {
        const m = await c.request("textDocument/codeAction", { textDocument: { uri }, range, context: { diagnostics: [], triggerKind: 1 } });
        const acts = m.error ? [] : (m.result ?? []);
        r[`refactors ${label}`] = m.error ? { error: m.error.message } : acts.map((a: Json) => summarize(root, a));
        const resolvable = acts.filter((a: Json) => /move/i.test(`${a.kind} ${a.title}`) && a.data !== undefined && !a.edit);
        for (const a of resolvable) {
          const res = await c.request("codeAction/resolve", a);
          r[`resolve ${label} ${a.title}`] = res.error ? { error: res.error.message } : summarize(root, res.result);
        }
      }
    } catch (e) {
      r.error = String(e);
    } finally {
      await c.shutdown();
      rmSync(base, { recursive: true, force: true });
    }
    out.engines[engine] = r;
    console.error("code-actions", engine, JSON.stringify(Object.fromEntries(Object.entries(r.byKind ?? {}).map(([k, v]: [string, Json]) => [k, Array.isArray(v) ? v.length : "err"]))));
  }
  save("s9-code-actions.json", out);
}

// ---------- Q5: TS 6 configs that TS 7 does not accept ----------
const CONFIGS: Record<string, Json> = {
  "baseUrl-bare-imports": { compilerOptions: { baseUrl: "./src", strict: true, module: "esnext", moduleResolution: "bundler", target: "es2022" }, include: ["src"] },
  "baseUrl-paths": { compilerOptions: { baseUrl: ".", paths: { "@lib/*": ["src/lib/*"] }, strict: true, module: "esnext", moduleResolution: "bundler", target: "es2022" }, include: ["src"] },
  "node10": { compilerOptions: { moduleResolution: "node10", module: "commonjs", strict: true, target: "es2022" }, include: ["src"] },
  "target-es5": { compilerOptions: { target: "es5", lib: ["es2015", "dom"], strict: true, module: "commonjs", moduleResolution: "node10" }, include: ["src"] },
  "classic": { compilerOptions: { moduleResolution: "classic", module: "esnext", strict: true, target: "es2022" }, include: ["src"] },
};
// A TS 6 project that keeps these options must set ignoreDeprecations "6.0" (else tsc 6 fails too).
for (const c of Object.values(CONFIGS)) c.compilerOptions.ignoreDeprecations = "6.0";
function configFixture(name: string): { base: string; root: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "s9-cfg-")));
  const root = join(base, "ws");
  const spec = name === "baseUrl-bare-imports" ? "lib/util" : name === "baseUrl-paths" ? "@lib/util" : "./lib/util";
  const files: Record<string, string> = {
    "package.json": '{ "name": "s9-cfg", "private": true }\n',
    "tsconfig.json": `${JSON.stringify(CONFIGS[name], null, 2)}\n`,
    "src/lib/util.ts": "export function helper(n: number): number {\n  return n + 1;\n}\n",
    "src/a.ts": `import { helper } from "${spec}";\nexport const a = helper(1);\n`,
    "src/b.ts": `import { helper } from "${spec}";\nexport const b = helper(2);\n`,
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return { base, root };
}
function tscErrors(tsc: string, root: string): string[] {
  try {
    execFileSync("node", [tsc, "--noEmit", "--pretty", "false", "-p", "tsconfig.json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return [];
  } catch (e: Json) {
    return `${e.stdout ?? ""}`.split("\n").filter((l) => /error TS\d+/.test(l)).map((l) => redact(l.replace(root, "").slice(0, 200)));
  }
}
async function config() {
  const out: Json = { ...header(), phase: "config", note: "src/lib/util.ts helper: expected 2 uses (a.ts, b.ts)", configs: {} };
  for (const name of Object.keys(CONFIGS)) {
    const r: Json = {};
    {
      const { base, root } = configFixture(name);
      r.tsc6 = tscErrors(TS6_TSC, root);
      r.tsc7 = tscErrors(TS7_TSC, root);
      // Raw tsgo: which signals name the config problem?
      const c = new LspClient({ cmd: TS7_NATIVE, args: ["--lsp", "--stdio"], cwd: root, rootDir: root });
      const notes: Json[] = [];
      c.onNotification((m) => {
        if (m.method === "textDocument/publishDiagnostics") notes.push({ ms: Math.round(c.now()), push: fileURLToPath(m.params.uri).split("/ws/")[1], diags: m.params.diagnostics.map((d: Json) => `${d.code} ${d.message.slice(0, 120)}`) });
        else if (m.method === "window/logMessage" || m.method === "window/showMessage") if (m.params.type <= 2) notes.push({ [m.method]: redact(m.params.message.slice(0, 200)) });
      });
      try {
        await c.initialize();
        const a = pathToFileURL(join(root, "src", "a.ts")).href;
        c.didOpen(a, readFileSync(join(root, "src", "a.ts"), "utf8"));
        r.tsgoOpenedAtMs = Math.round(c.now());
        const pull = await c.pullDiagnostics(a);
        r.tsgoPullAnsweredAtMs = Math.round(c.now());
        r.tsgoPullA = (pull.result?.items ?? []).map((d: Json) => `${d.code} ${d.message.slice(0, 120)}`);
        await sleep(500);
        r.tsgoSignals = notes;
      } finally {
        await c.shutdown();
        rmSync(base, { recursive: true, force: true });
      }
    }
    for (const engine of ["ts-ls", "tsgo"] as Engine[]) {
      const { base, root } = configFixture(name);
      const logs: string[] = [];
      const c = core(engine, logs);
      try {
        const refs = await call(c, root, "lsp_references", { file: "src/lib/util.ts", line: 1, symbol: "helper" });
        const diag = await call(c, root, "lsp_diagnostics", { files: ["src/a.ts"] });
        r[engine] = { references: refs.text, diagnostics: diag.text, warnLogs: logs.filter((l) => /warn|error/i.test(l)).map((l) => l.replace(root, "<ws>")) };
      } finally {
        await c.dispose();
        rmSync(base, { recursive: true, force: true });
      }
    }
    out.configs[name] = r;
    console.error("config", name, "tsc6", r.tsc6.length, "tsc7", r.tsc7.length, "| ts-ls:", r["ts-ls"].references.split("\n")[0], "| tsgo:", r.tsgo.references.split("\n")[0]);
    save("s9-config.json", out);
  }
}

// ---------- Q4a: TS 7-only errors reach the agent through tsgo pull diagnostics ----------
const DIAG_CONFIGS: Record<string, string[]> = { hono: ["tsconfig.spec.json"], tse: ["packages/eslint-plugin/tsconfig.build.json"] };
const ERR = /^(.+?)\((\d+),(\d+)\): error (TS\d+):/;
function tscByFile(tsc: string, root: string, tsconfig: string) {
  let text = "";
  try {
    text = execFileSync("node", [tsc, "--noEmit", "--pretty", "false", "-p", tsconfig], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, timeout: 900_000 });
  } catch (e: Json) {
    text = `${e.stdout ?? ""}`;
  }
  const keys = new Set<string>();
  for (const l of text.split("\n")) {
    const m = l.match(ERR);
    if (m) keys.add(`${m[1]}:${m[2]} ${m[4]}`);
  }
  return keys;
}
async function diagnostics() {
  const out: Json = { ...header(), phase: "diagnostics", note: "keys are file:line code; TS 7-only = in tsc 7 but not tsc 6 (CLI); then tsgo pull for those files", repos: {} };
  for (const repo of repoIds) {
    const root = repoDir(repo);
    for (const tc of DIAG_CONFIGS[repo]!) {
      const t6 = tscByFile(TS6_TSC, root, tc);
      const t7 = tscByFile(TS7_TSC, root, tc);
      const only7 = [...t7].filter((k) => !t6.has(k));
      const only6 = [...t6].filter((k) => !t7.has(k));
      const files = [...new Set(only7.map((k) => k.slice(0, k.lastIndexOf(":"))))].slice(0, 20);
      // Through groot: lsp_diagnostics with tsgo and with ts-ls on those files.
      const seen: Json = {};
      for (const engine of ["tsgo", "ts-ls"] as Engine[]) {
        const c = core(engine);
        try {
          const r = files.length ? await call(c, root, "lsp_diagnostics", { files }) : { text: "" };
          seen[engine] = only7.filter((k) => {
            const [f, rest] = [k.slice(0, k.lastIndexOf(":")), k.slice(k.lastIndexOf(":") + 1)];
            const [line, code] = rest.split(" ");
            return r.text.includes(f) && new RegExp(`(^|\\n)\\s*${line}:\\d+ .*${code!.slice(2)}|${code}`).test(r.text.slice(r.text.indexOf(f)));
          }).length;
          seen[`${engine}Text`] = r.text.slice(0, 3000);
        } finally {
          await c.dispose();
        }
      }
      out.repos[`${repo} ${tc}`] = { tsc6Errors: t6.size, tsc7Errors: t7.size, ts7Only: only7.length, ts6Only: only6.length, ts7OnlySample: only7.slice(0, 12), ts6OnlySample: only6.slice(0, 12), files, ts7OnlySeenByAgent: { tsgo: seen.tsgo, "ts-ls": seen["ts-ls"] }, tsgoText: seen.tsgoText, tslsText: seen["ts-lsText"] };
      console.error("diagnostics", repo, tc, t6.size, t7.size, "ts7-only", only7.length, "seen", seen.tsgo, seen["ts-ls"]);
      save("s9-diagnostics.json", out);
    }
  }
}

// ---------- Q4b and measures: a normal session through groot, today vs the phase 2 split ----------
type Scenario = "ts-ls" | "tsgo+ts-ls-diag" | "tsgo" | "default";
async function session(repo: string, scenario: Scenario) {
  const root = repoDir(repo);
  const syms = truth(repo);
  const nav = core(scenario === "ts-ls" ? "ts-ls" : scenario === "default" ? "default" : "tsgo");
  const diagCore = scenario === "tsgo+ts-ls-diag" ? core("ts-ls") : nav;
  const r: Json = { scenario };
  try {
    const u = syms[0].usage;
    r.firstDefinitionMs = (await call(nav, root, "lsp_definition", { file: u.file, line: u.line + 1, symbol: syms[0].name })).ms;
    r.rssAfterFirstMB = serversRssMB();
    let refsMs = 0;
    for (const s of syms) {
      refsMs += (await call(nav, root, "lsp_references", { file: s.decl.file, line: s.decl.line + 1, symbol: s.name })).ms;
      refsMs += (await call(nav, root, "lsp_rename", { file: s.decl.file, line: s.decl.line + 1, symbol: s.name, newName: `${s.name}X`, dryRun: true })).ms;
    }
    r.refsAndRenameMs = refsMs;
    r.rssAfterNavMB = serversRssMB();
    const files = [...new Set(syms.map((s: Json) => s.decl.file))];
    const d1 = await call(diagCore, root, "lsp_diagnostics", { files: [files[0]] });
    r.firstDiagnosticsMs = d1.ms;
    r.firstDiagnosticsError = d1.error;
    r.allDiagnosticsMs = (await call(diagCore, root, "lsp_diagnostics", { files })).ms;
    r.rssEndMB = serversRssMB();
  } finally {
    await nav.dispose();
    if (diagCore !== nav) await diagCore.dispose();
    await sleep(2000);
  }
  return r;
}
async function waitQuiet() {
  for (let i = 0; i < 40; i++) {
    const n = otherServers();
    if (n === 0) return { othersAtStart: 0, waitedS: i * 30 };
    console.error(`cost: ${n} other servers running, waiting 30 s`);
    await sleep(30_000);
  }
  return { othersAtStart: otherServers(), waitedS: 1200 };
}
async function cost() {
  const out: Json = { ...header(), phase: "cost", runs: RUNS, note: "RSS = process trees of the servers this process started; tsgo from the repo's TS 7; ts-ls with the workspace TS 6", repos: {} };
  // S9_SCENARIOS=ts-ls,default measures the build after phase 2 (results: s9-cost-after.json).
  const scenarios = (process.env.S9_SCENARIOS ?? "ts-ls,tsgo+ts-ls-diag,tsgo").split(",") as Scenario[];
  const file = process.env.S9_SCENARIOS ? "s9-cost-after.json" : "s9-cost.json";
  for (const repo of repoIds) {
    const runs: Json[] = [];
    for (let i = 0; i < RUNS; i++) {
      for (const sc of scenarios) {
        const q = await waitQuiet();
        const r = { ...(await session(repo, sc)), ...q, othersAtEnd: otherServers() };
        runs.push(r);
        console.error("cost", repo, i, sc, JSON.stringify(r));
        out.repos[repo] = { sha: REPOS[repo]!.sha, runs };
        save(file, out);
      }
    }
    const med = (sc: Scenario, k: string) => median(runs.filter((r) => r.scenario === sc).map((r) => r[k]));
    out.repos[repo].summary = Object.fromEntries(scenarios.map((sc) => [sc, Object.fromEntries(["firstDefinitionMs", "rssAfterFirstMB", "refsAndRenameMs", "rssAfterNavMB", "firstDiagnosticsMs", "allDiagnosticsMs", "rssEndMB"].map((k) => [k, med(sc, k)]))]));
    save(file, out);
  }
}

const phases: Record<string, () => Promise<void>> = { parity, "code-actions": codeActions, config, diagnostics, cost };
if (!phases[PHASE]) throw new Error(`usage: bun spikes/s9-tsgo-default.ts <${Object.keys(phases).join("|")}> [runs] [repos]`);
await phases[PHASE]!();
