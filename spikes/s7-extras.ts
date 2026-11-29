// S7 extras: provider-interface gaps for Java (readiness timeline, file watching, server requests, jdt:// URIs,
// rename resource ops, roots, dependents). Throwaway. Usage: bun spikes/s7-extras.ts <jdtls|oracle|all> <timeline|edit|rename|roots|all>
// No repo argument and no --anon mode: the phases use the public log4j clone and the fixture only, so no private paths or names are written.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { redact, sleep } from "./lib/engines.ts";
import { CAP_MS, wire } from "./lib/groot-ready.ts";
import { CAPABILITIES, LspClient, type Json } from "./lib/lsp.ts";
import { javaFiles, moduleOf, usageSite, wordFiles } from "./lib/java-pick.ts";
import { execFileSync } from "node:child_process";

const SPIKES = import.meta.dirname;
const WHICH = process.argv[2] ?? "all";
const PHASE = process.argv[3] ?? "all";
const JDK = process.env.S7_JAVA_HOME ?? "/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home";
const JDTLS = process.env.S7_JDTLS ?? "jdtls";
const NBCODE = process.env.S7_NBCODE ?? join(SPIKES, ".cache/oracle-java/x/extension/nbcode/bin/nbcode.sh");
const SERVERS = (WHICH === "all" ? ["jdtls", "oracle"] : [WHICH]) as ("jdtls" | "oracle")[];
const LOG4J = join(SPIKES, ".cache/log4j");
const FIX = join(SPIKES, "fixtures/java25");
const WORK = join(SPIKES, ".cache/s7-extras");
const DATA = join(SPIKES, ".cache/s7-data-extras");
const A = "src/main/java/app/";

type Srv = "jdtls" | "oracle";
function launch(server: Srv, root: string, opts: { resourceOps?: boolean; classFileContents?: boolean } = {}) {
  const data = join(DATA, `${server}-${Math.random().toString(36).slice(2, 8)}`);
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const runtimes = [{ name: "JavaSE-25", path: JDK, default: true }];
  const we = opts.resourceOps ? { documentChanges: true, resourceOperations: ["create", "rename", "delete"], failureHandling: "textOnlyTransactional" } : { documentChanges: true };
  CAPABILITIES.workspace = { ...CAPABILITIES.workspace, workspaceEdit: we };
  CAPABILITIES.workspace.didChangeWatchedFiles = { dynamicRegistration: true };
  CAPABILITIES.textDocument = { ...CAPABILITIES.textDocument, codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ["quickfix", "refactor", "source", "source.organizeImports"] } }, resolveSupport: { properties: ["edit"] } }, documentSymbol: { hierarchicalDocumentSymbolSupport: true } };
  const c =
    server === "jdtls"
      ? new LspClient({ cmd: JDTLS, args: ["-data", data], cwd: root, rootDir: root, env: { JAVA_HOME: JDK }, initializationOptions: { settings: { java: { configuration: { runtimes } } }, ...(opts.classFileContents ? { extendedClientCapabilities: { classFileContentsSupport: true } } : {}) }, configuration: { java: { configuration: { runtimes } } } })
      : new LspClient({ cmd: NBCODE, args: ["--jdkhome", JDK, "--userdir", data, "--start-java-language-server=stdio"], cwd: root, rootDir: root, env: { JAVA_HOME: JDK }, configuration: {} });
  const serverRequests: { t: number; method: string; extra?: string }[] = [];
  c.onNotification((m, t) => {
    if (m.method === "textDocument/publishDiagnostics") lastDiags.set(m.params.uri, m.params.diagnostics ?? []);
    if (m.id !== undefined && m.method) {
      const e: { t: number; method: string; extra?: string } = { t: Math.round(t), method: m.method };
      if (m.method === "client/registerCapability") e.extra = (m.params?.registrations ?? []).map((r: Json) => `${r.method}${r.registerOptions?.watchers ? `[${r.registerOptions.watchers.length} watchers]` : ""}`).join(",");
      serverRequests.push(e);
    }
  });
  return { c, data, serverRequests };
}
const lastDiags = new Map<string, Json[]>();
const T = Symbol("t");
async function req(c: LspClient, method: string, params: Json, ms = 90_000) {
  const t = performance.now();
  const r = await Promise.race([c.request(method, params), sleep(ms).then(() => T)]);
  if (r === T) return { ms: Math.round(performance.now() - t), status: "timeout", result: null as Json };
  if (r.error) return { ms: Math.round(performance.now() - t), status: "error", result: null as Json, error: String(r.error.message).slice(0, 80) };
  const empty = r.result == null || (Array.isArray(r.result) && r.result.length === 0);
  return { ms: Math.round(performance.now() - t), status: empty ? "empty" : "ok", result: r.result as Json };
}
const uri = (root: string, rel: string) => pathToFileURL(join(root, rel)).href;
const text = (root: string, rel: string) => execFileSync("cat", [join(root, rel)], { encoding: "utf8" });
const at = (root: string, rel: string, line: number, col: number) => ({ textDocument: { uri: uri(root, rel) }, position: { line, character: col } });
const relOf = (root: string, u: string) => (u.startsWith("file:") ? relative(root, fileURLToPath(u)) : `${u.split(":")[0]}:`);
const filesOf = (root: string, res: Json) => (Array.isArray(res) ? res : res ? [res] : []).map((l: Json) => relOf(root, l.uri ?? l.targetUri));
function posOf(root: string, rel: string, needle: string, nth = 0) {
  const lines = text(root, rel).split("\n");
  let k = 0;
  for (let i = 0; i < lines.length; i++) {
    let f = -1;
    while ((f = lines[i]!.indexOf(needle, f + 1)) >= 0) if (k++ === nth) return { line: i, col: f };
  }
  throw new Error(`no ${needle}`);
}
const open = (c: LspClient, root: string, rel: string) => c.notify("textDocument/didOpen", { textDocument: { uri: uri(root, rel), languageId: "java", version: 1, text: text(root, rel) } });
function freshCopy(name: string) {
  const d = join(WORK, name);
  rmSync(d, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  cpSync(FIX, d, { recursive: true, filter: (s) => !/\/(\.classpath|\.project|\.settings|target)(\/|$)/.test(s) });
  return d;
}
const dirSize = (d: string) => Math.round(Number(execFileSync("du", ["-sk", d], { encoding: "utf8" }).split("\t")[0]) / 1024);

/** (1, 2, 3, 9) log4j: signal timeline, ready moments, answers at those moments, dependents. */
async function timeline(server: Srv, warm: boolean) {
  const root = LOG4J;
  const L = "log4j-api/src/main/java/org/apache/logging/log4j";
  const decl = `${L}/message/MessageFactory.java`;
  const name = "MessageFactory";
  const first = launch(server, root);
  const { c, data } = first;
  if (warm) {
    // Warm data dir: run once, shut down, then start again on the same data dir.
    await c.initialize();
    open(c, root, decl);
    await sleep(1000);
    await req(c, "textDocument/references", { ...at(root, decl, 24, 17), context: { includeDeclaration: false } }, 300_000);
    await c.shutdown();
  }
  const w2 = warm ? launchSame(server, root, data) : { c, serverRequests: first.serverRequests as Json[], data };
  const cc = w2.c;
  const w = wire(cc);
  const events: { t: number; k: string }[] = [];
  let serviceReady = -1;
  cc.onNotification((m, t) => {
    const ms = Math.round(t);
    if (m.method === "language/status") {
      const ty = String(m.params?.type);
      if (ty !== "Starting") events.push({ t: ms, k: `status:${ty}` });
      if (ty === "ServiceReady") serviceReady = ms;
    } else if (m.method === "$/progress") {
      const v = m.params?.value;
      if (v?.kind === "begin") events.push({ t: ms, k: `begin:${String(v.title).replace(/https?:\S+|\/\S+/g, "").slice(0, 40)}` });
      if (v?.kind === "end") events.push({ t: ms, k: "end" });
    } else if (m.method === "window/showMessage" && /index/i.test(String(m.params?.message))) events.push({ t: ms, k: "show:indexing" });
  });
  const t0 = performance.now();
  await cc.initialize();
  open(cc, root, decl);
  w.open(uri(root, decl), text(root, decl));
  const ready = await w.readiness.waitReady(300_000);
  const readyAt = Math.round(cc.now());
  const loose = wordFiles(root, name, false).filter((f) => f !== decl);
  const refs = async () => {
    const r = await req(cc, "textDocument/references", { ...at(root, decl, 24, 17), context: { includeDeclaration: false } }, 300_000);
    const fs = new Set(filesOf(root, r.result).filter((f: string) => f !== decl));
    return { ms: r.ms, files: fs.size, missingVsLoose: loose.filter((f) => !fs.has(f)).length };
  };
  const atReady = await refs();
  await sleep(8000);
  const later = await refs(); // after more settle time
  // 9: open one file per referencing module, then ask again
  const mods = new Map<string, string>();
  for (const f of wordFiles(root, name)) if (!mods.has(moduleOf(root, f)) && f !== decl) mods.set(moduleOf(root, f), f);
  for (const f of [...mods.values()].slice(0, 12)) open(cc, root, f);
  await sleep(2000);
  const afterDependents = await refs();
  const out = {
    server,
    warmDataDir: warm,
    readyBy300sCap: ready.ready,
    readyAtMs: readyAt,
    serviceReadyMs: serviceReady,
    readinessFiredBeforeServiceReady: serviceReady > 0 ? readyAt < serviceReady : null,
    gapFromReadyToServiceReadyMs: serviceReady > 0 ? serviceReady - readyAt : null,
    referencesWhenRuleSaidReady: atReady,
    referencesAfter8sMore: later,
    referencesAfterOpeningDependents: afterDependents,
    openedDependents: Math.min(12, mods.size),
    dataDirMB: dirSize(w2.data),
    dataDirTopLevel: (() => {
      try {
        return execFileSync("ls", ["-A", join(w2.data, "")], { encoding: "utf8" }).trim().split("\n").slice(0, 8);
      } catch {
        return [];
      }
    })(),
    rssMB: Math.round(cc.rssKb() / 1024),
    registerCapability: [...new Set(w2.serverRequests.filter((r: Json) => r.method === "client/registerCapability").map((r: Json) => r.extra))],
    // The first 40 signal events, then counts by kind.
    firstEvents: events.slice(0, 40),
    eventCounts: Object.fromEntries([...events.reduce((m, e) => m.set(e.k.split(":")[0]!, (m.get(e.k.split(":")[0]!) ?? 0) + 1), new Map<string, number>())]),
    longestQuietGapBeforeServiceReadyMs: (() => {
      let g = 0;
      const ts = events.filter((e) => serviceReady < 0 || e.t <= serviceReady).map((e) => e.t);
      for (let i = 1; i < ts.length; i++) g = Math.max(g, ts[i]! - ts[i - 1]!);
      return g;
    })(),
    wallMsTotal: Math.round(performance.now() - t0),
  };
  await cc.shutdown();
  return out;
}
// Re-start a server on an existing data dir.
function launchSame(server: Srv, root: string, data: string) {
  const runtimes = [{ name: "JavaSE-25", path: JDK, default: true }];
  const c =
    server === "jdtls"
      ? new LspClient({ cmd: JDTLS, args: ["-data", data], cwd: root, rootDir: root, env: { JAVA_HOME: JDK }, initializationOptions: { settings: { java: { configuration: { runtimes } } } }, configuration: { java: { configuration: { runtimes } } } })
      : new LspClient({ cmd: NBCODE, args: ["--jdkhome", JDK, "--userdir", data, "--start-java-language-server=stdio"], cwd: root, rootDir: root, env: { JAVA_HOME: JDK }, configuration: {} });
  const serverRequests: Json[] = [];
  c.onNotification((m) => {
    if (m.id !== undefined && m.method) serverRequests.push({ method: m.method, extra: m.method === "client/registerCapability" ? (m.params?.registrations ?? []).map((r: Json) => `${r.method}${r.registerOptions?.watchers ? `[${r.registerOptions.watchers.length} watchers]` : ""}`).join(",") : undefined });
  });
  return { c, serverRequests, data };
}

/** (4, 5, 6) fixture copy: watchers, stale answers after disk edits, server requests, jdt:// URIs. */
async function edit(server: Srv) {
  const root = freshCopy(`edit-${server}`);
  const { c, serverRequests } = launch(server, root);
  await c.initialize();
  const files = javaFiles(root);
  for (const f of files) open(c, root, f);
  // wait until references of Circle work
  const circle = posOf(root, `${A}Circle.java`, "Circle");
  const refsOf = async () => {
    const r = await req(c, "textDocument/references", { ...at(root, `${A}Circle.java`, circle.line, circle.col), context: { includeDeclaration: false } }, 120_000);
    return new Set(filesOf(root, r.result));
  };
  let n0 = new Set<string>();
  for (let i = 0; i < 120 && n0.size === 0; i++) {
    n0 = await refsOf();
    if (!n0.size) await sleep(500);
  }
  await sleep(2000);
  // 4. On-disk edits, nothing sent
  writeFileSync(join(root, `${A}Extra.java`), "package app;\n\npublic class Extra {\n    Circle c = new Circle(1);\n}\n");
  await sleep(4000);
  const n1 = await refsOf();
  const wsSym1 = await req(c, "workspace/symbol", { query: "Extra" });
  // same file edited on disk and NOT opened: Square gets a new method; hover/definition on it from a new user file
  c.notify("workspace/didChangeWatchedFiles", { changes: [{ uri: uri(root, `${A}Extra.java`), type: 1 }] });
  await sleep(4000);
  const n2 = await refsOf();
  const wsSym2 = await req(c, "workspace/symbol", { query: "Extra" });
  const watchRegs = serverRequests.filter((r) => r.method === "client/registerCapability").map((r) => r.extra);
  const outWatch = {
    registerCapability: [...new Set(watchRegs)],
    referencesToCircle: { before: n0.size, afterDiskCreateNoNotify: n1.size, afterDidChangeWatchedFiles: n2.size },
    newFileSeenWithoutNotify: n1.has(`${A}Extra.java`),
    newFileSeenAfterNotify: n2.has(`${A}Extra.java`),
    workspaceSymbolExtra: { withoutNotify: wsSym1.result?.length ?? 0, afterNotify: wsSym2.result?.length ?? 0 },
  };
  // 5. Server requests during rename and code actions
  const mark = serverRequests.length;
  const d = posOf(root, `${A}Derived.java`, "doubled");
  const ren = await req(c, "textDocument/rename", { ...at(root, `${A}Derived.java`, d.line, d.col), newName: "twice" });
  const markRename = serverRequests.length;
  // Code actions: break Spare.java with an unused import and a type error, then ask for fixes and run their commands.
  c.notify("textDocument/didChange", { textDocument: { uri: uri(root, `${A}Spare.java`), version: 2 }, contentChanges: [{ text: 'package app;\nimport java.util.List;\nimport java.util.Map;\npublic class Spare { int value = "text"; }\n' }] });
  await sleep(5000);
  const markCa0 = serverRequests.length;
  const range = { start: { line: 3, character: 30 }, end: { line: 3, character: 30 } };
  const caRes = await req(c, "textDocument/codeAction", { textDocument: { uri: uri(root, `${A}Spare.java`) }, range, context: { diagnostics: lastDiags.get(uri(root, `${A}Spare.java`)) ?? [] } });
  const org = await req(c, "textDocument/codeAction", { textDocument: { uri: uri(root, `${A}Spare.java`) }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [], only: ["source.organizeImports"] } });
  const actions: Json[] = [...(caRes.result ?? []), ...(org.result ?? [])];
  let resolved = 0;
  for (const a of actions.filter((x: Json) => !x.edit && !x.command).slice(0, 3)) {
    const rr = await req(c, "codeAction/resolve", a);
    if (rr.status === "ok" && rr.result?.edit) resolved++;
  }
  const markCa = serverRequests.length;
  const cmds = actions.filter((a: Json) => a.command?.command || (typeof a.command === "string")).slice(0, 4);
  const execs: Json[] = [];
  for (const a of cmds) {
    const cm = typeof a.command === "string" ? { command: a.command, arguments: a.arguments } : a.command;
    const before = serverRequests.length;
    const r = await req(c, "workspace/executeCommand", { command: cm.command, arguments: cm.arguments });
    await sleep(500);
    execs.push({ command: cm.command, status: r.status, resultHasEdit: !!(r.result?.changes || r.result?.documentChanges), serverRequests: serverRequests.slice(before).map((x) => x.method) });
  }
  const outReq = {
    duringRename: serverRequests.slice(mark, markRename).map((r) => r.method),
    renameShape: { status: ren.status, hasChanges: !!ren.result?.changes, hasDocumentChanges: !!ren.result?.documentChanges },
    duringCodeActionRequests: serverRequests.slice(markCa0, markCa).map((r) => r.method),
    codeActions: actions.map((a: Json) => ({ kind: a.kind, hasEdit: !!a.edit, command: a.command?.command ?? (typeof a.command === "string" ? a.command : null) })).slice(0, 10),
    resolvedWithEdit: resolved,
    executedCommands: execs,
    allServerRequestMethods: [...new Set(serverRequests.map((r) => r.method))],
  };
  // 6. definition of JDK and library classes
  const jdt = async (cl: LspClient, r: string) => {
    const m = posOf(r, `${A}Circle.java`, "Math");
    let def: Awaited<ReturnType<typeof req>> = { ms: 0, status: "empty", result: null };
    for (let i = 0; i < 40 && def.status !== "ok"; i++) {
      def = await req(cl, "textDocument/definition", at(r, `${A}Circle.java`, m.line, m.col));
      if (def.status !== "ok") await sleep(500);
    }
    const first = (Array.isArray(def.result) ? def.result[0] : def.result) ?? {};
    const u: string = first.uri ?? first.targetUri ?? "";
    const scheme = u.split(":")[0] ?? "";
    let contents: Json = null;
    if (u && scheme !== "file") contents = await req(cl, "java/classFileContents", { uri: u });
    let jarText: Json = null;
    const jm = /^jar:file:(.*?)!\/(.*)$/.exec(decodeURIComponent(u));
    if (jm) {
      try {
        const txt = execFileSync("unzip", ["-p", jm[1]!, jm[2]!], { encoding: "utf8", maxBuffer: 1 << 28 });
        jarText = { chars: txt.length, looksLikeSource: /class Math/.test(txt) };
      } catch {
        jarText = { chars: 0, looksLikeSource: false };
      }
    }
    const hv = await req(cl, "textDocument/hover", at(r, `${A}Circle.java`, m.line, m.col));
    return {
      definitionStatus: def.status,
      definitionMs: def.ms,
      uriScheme: scheme,
      uriLooksLike: u.replace(/[^/:]+(?=\/|$)/g, "x").slice(0, 40),
      classFileContents: contents ? { status: contents.status, chars: typeof contents.result === "string" ? contents.result.length : 0, looksLikeSource: typeof contents.result === "string" && /class Math/.test(contents.result) } : null,
      readableFromJarUri: jarText,
      fileExistsOnDisk: scheme === "file" ? existsSync(fileURLToPath(u)) : null,
      hoverStatus: hv.status,
    };
  };
  const outJdt: Json = { withoutClassFileContentsCap: await jdt(c, root) };
  await c.shutdown();
  if (server === "jdtls") {
    const root2 = freshCopy(`edit2-${server}`);
    const l2 = launch(server, root2, { classFileContents: true });
    await l2.c.initialize();
    for (const f of javaFiles(root2)) open(l2.c, root2, f);
    await sleep(8000);
    outJdt.withClassFileContentsCap = await jdt(l2.c, root2);
    await l2.c.shutdown();
  }
  return { server, watch: outWatch, serverRequests: outReq, jdtUri: outJdt };
}

/** (7) rename of a public class: resource operations, with and without the client capability. */
async function renameClass(server: Srv) {
  const out: Json = { server };
  for (const resourceOps of [false, true]) {
    const root = freshCopy(`rename-${server}-${resourceOps}`);
    const { c } = launch(server, root, { resourceOps });
    await c.initialize();
    for (const f of javaFiles(root)) open(c, root, f);
    for (const [cls, to] of [["Base", "Root"], ["Circle", "Round"]] as const) {
      const p = posOf(root, `${A}${cls}.java`, cls, 0);
      let r: Awaited<ReturnType<typeof req>> = { ms: 0, status: "empty", result: null };
      const t0 = performance.now();
      while (performance.now() - t0 < 60_000) {
        r = await req(c, "textDocument/rename", { ...at(root, `${A}${cls}.java`, p.line, p.col), newName: to }, 120_000);
        if (JSON.stringify(r.result ?? "").includes("newText")) break;
        await sleep(500);
      }
      const dc: Json[] = r.result?.documentChanges ?? [];
      const cm = Object.values(r.result?.changes ?? {}).flat().length;
      out[`${cls === "Base" ? "class" : "record"}_${resourceOps ? "declaringResourceOperations" : "notDeclaring"}`] = {
        status: r.status,
        ms: r.ms,
        textEdits: dc.reduce((n, x) => n + (x.edits?.length ?? 0), 0) + cm,
        resourceOps: dc.filter((x) => x.kind).map((x) => x.kind),
        shape: r.result?.changes ? "changes" : r.result?.documentChanges ? "documentChanges" : "none",
      };
    }
    await c.shutdown();
  }
  return out;
}

/** (8) roots: parent with two Maven projects, a source folder below the pom, and the pom folder itself. */
async function roots(server: Srv) {
  const parent = join(WORK, `roots-${server}`);
  rmSync(parent, { recursive: true, force: true });
  mkdirSync(parent, { recursive: true });
  const cp = (name: string) => cpSync(FIX, join(parent, name), { recursive: true, filter: (s) => !/\/(\.classpath|\.project|\.settings|target)(\/|$)/.test(s) });
  cp("svc-a");
  cp("svc-b");
  execFileSync("sed", ["-i", "", "s/java25-fixture/other/", join(parent, "svc-b/pom.xml")]);
  const cases: { name: string; root: string; probes: string[] }[] = [
    { name: "pomFolder", root: join(parent, "svc-a"), probes: ["svc-a"] },
    { name: "parentWithTwoMavenRoots", root: parent, probes: ["svc-a", "svc-b"] },
    { name: "sourceFolderBelowPom", root: join(parent, "svc-a/src/main/java"), probes: ["svc-a"] },
  ];
  const out: Json = { server };
  for (const k of cases) {
    const { c } = launch(server, k.root);
    const t0 = performance.now();
    await c.initialize();
    const res: Json = {};
    for (const p of k.probes) {
      const rel = relative(k.root, join(parent, p, "src/main/java/Compact.java"));
      open(c, k.root, rel);
      const pos = posOf(k.root, rel, "Describe.describe");
      let ok = false;
      const tp = performance.now();
      while (performance.now() - tp < 90_000 && !ok) {
        const r = await req(c, "textDocument/definition", at(k.root, rel, pos.line, pos.col), 60_000);
        ok = filesOf(k.root, r.result).some((f: string) => f.endsWith("app/Describe.java"));
        if (!ok) await sleep(500);
      }
      const impl = ok ? await req(c, "textDocument/implementation", at(k.root, relative(k.root, join(parent, p, `${A}Shape.java`)), 2, 24)) : null;
      res[p] = { definitionOk: ok, msToFirstOk: ok ? Math.round(performance.now() - tp) : -1, implementations: impl ? filesOf(k.root, impl.result).length : null };
    }
    res.totalMs = Math.round(performance.now() - t0);
    out[k.name] = res;
    await c.shutdown();
  }
  return out;
}

async function main() {
  mkdirSync(WORK, { recursive: true });
  const out: Json = { date: new Date().toISOString(), phase: PHASE, servers: {} };
  for (const s of SERVERS) {
    const o: Json = {};
    if (PHASE === "timeline" || PHASE === "all") {
      console.error(`${s} timeline cold`);
      o.timelineCold = await timeline(s, false);
      console.error(`${s} timeline warm`);
      o.timelineWarm = await timeline(s, true);
    }
    if (PHASE === "edit" || PHASE === "all") (console.error(`${s} edit`), (o.edit = await edit(s)));
    if (PHASE === "rename" || PHASE === "all") (console.error(`${s} rename`), (o.renameClass = await renameClass(s)));
    if (PHASE === "roots" || PHASE === "all") (console.error(`${s} roots`), (o.roots = await roots(s)));
    out.servers[s] = o;
  }
  const f = `s7-extras-${PHASE}${WHICH === "all" ? "" : `-${WHICH}`}.json`;
  writeFileSync(join(SPIKES, "results", f), `${redact(JSON.stringify(out, null, 1))}\n`);
  console.log(redact(JSON.stringify(out, null, 1)).slice(0, 6000));
}
await main();
process.exit(0);
