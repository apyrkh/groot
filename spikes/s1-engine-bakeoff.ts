// S1: ts-ls vs vtsls on two pinned repos. Usage: bun s1-engine-bakeoff.ts [runs=5] [repo,repo]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { CACHE, REPOS, repoDir } from "./repos.ts";
import { SPIKES, ENGINES, type EngineId, diff, editKeys, locKeys, makeClient, sameFileLine, sleep, textOf, uriOf } from "./lib/engines.ts";
import { median } from "./lib/lsp.ts";
import type { SymbolTruth } from "./lib/groundtruth.ts";

const RUNS = Number(process.argv[2] ?? 5);
const repoIds = (process.argv[3] ?? "hono,tse").split(",");
const out: Record<string, any> = {
  date: new Date().toISOString(),
  machine: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, cores: cpus().length, memGB: Math.round(totalmem() / 2 ** 30) },
  versions: JSON.parse(execFileSync("node", ["-e", `const r=n=>require("${SPIKES}/node_modules/"+n+"/package.json").version;console.log(JSON.stringify({tsls:r("typescript-language-server"),vtsls:r("@vtsls/language-server"),typescript6:r("typescript"),typescript7:r("typescript7"),node:process.version}))`], { encoding: "utf8" })),
  bun: Bun.version,
  clientCapabilities: "see spikes/lib/lsp.ts CAPABILITIES; progress+configuration+workspaceFolders enabled",
  runsPerEngine: RUNS,
  vtstlsConfig: { vtsls: { autoUseWorkspaceTsdk: true } },
  repos: {},
};
// Server logs carry absolute paths; keep the local checkout path out of committed results.
const REPO_ROOT = `${dirname(SPIKES)}/`;
const save = () =>
  writeFileSync(join(SPIKES, "results", "s1-results.json"), `${JSON.stringify(out, null, 1).replaceAll(REPO_ROOT, "<repo>/")}\n`);

async function oneRun(engine: EngineId, repo: string, truth: SymbolTruth[]) {
  const root = repoDir(repo);
  const c = makeClient(engine, root);
  const run: any = { engine, symbols: [] };
  try {
    await c.initialize();
    run.initializedMs = Math.round(c.now());
    const first = truth[0]!;
    const u = first.usage;
    c.didOpen(uriOf(root, u.file), textOf(root, u.file));
    // cold start: spawn -> first correct definition (usage of symbol 0 resolves to its declaration)
    const deadline = c.now() + 120_000;
    let ok = false;
    while (c.now() < deadline) {
      const r = await c.def(uriOf(root, u.file), u.line, u.col).then((m) => m.result).catch(() => null);
      if (sameFileLine(locKeys(root, r), first.decl)) { ok = true; break; }
      await sleep(50);
    }
    run.coldStartMs = ok ? Math.round(c.now()) : null;
    run.rssAfterFirstMB = Math.round(c.rssKb() / 1024);
    for (const s of truth) {
      const dUri = uriOf(root, s.decl.file);
      c.didOpen(dUri, textOf(root, s.decl.file));
      const t = c.now();
      // references: first answer, then settle (re-ask until same count twice, 30 s cap)
      let refs = locKeys(root, (await c.refs(dUri, s.decl.line, s.decl.col)).result);
      const firstRefs = refs;
      const firstMs = Math.round(c.now() - t);
      for (let i = 0; i < 20; i++) {
        await sleep(500);
        const again = locKeys(root, (await c.refs(dUri, s.decl.line, s.decl.col)).result);
        const same = again.length === refs.length;
        refs = again;
        if (same) break;
      }
      const rn = await c.rename(dUri, s.decl.line, s.decl.col, `${s.name}Renamed`);
      const edits = editKeys(root, rn.result);
      const isDoc = (k: string) => {
        const [f, l] = k.split(":");
        const line = textOf(root, f!).split("\n")[Number(l)] ?? "";
        return /^\s*(\*|\/\*|\/\/)/.test(line);
      };
      const strip = (d: { missing: string[]; extra: string[] }) => ({
        missing: d.missing,
        extra: d.extra.filter((k) => !isDoc(k)),
        docExtra: d.extra.filter(isDoc).length,
      });
      const rd = strip(diff(refs, s.refs));
      const nd = strip(diff(edits, s.refs));
      run.symbols.push({
        name: s.name,
        truthRefs: s.refs.length,
        firstRefs: firstRefs.length,
        firstRefsMs: firstMs,
        refs: refs.length, refsDocExtra: rd.docExtra, renameDocExtra: nd.docExtra, refsMissing: rd.missing.length, refsExtra: rd.extra.length,
        refsMissingSample: rd.missing.slice(0, 5), refsExtraSample: rd.extra.slice(0, 5),
        renameEdits: edits.length, renameMissing: nd.missing.length, renameExtra: nd.extra.length,
        renameMissingSample: nd.missing.slice(0, 5), renameExtraSample: nd.extra.slice(0, 5),
        renameError: rn.error?.message,
      });
    }
    run.rssAfterAllMB = Math.round(c.rssKb() / 1024);
    run.tsVersionMsg = c.log.find((l) => l.method === "$/typescriptVersion")?.note ?? null;
    run.versionLogs = c.versionLogs;
  } finally {
    await c.shutdown();
  }
  return run;
}

for (const repo of repoIds) {
  const truth: SymbolTruth[] = JSON.parse(
    (await Bun.file(join(SPIKES, "results", `groundtruth-${repo}.json`)).text()),
  ).symbols;
  const runs: any[] = [];
  for (let i = 0; i < RUNS; i++) {
    for (const e of ENGINES) {
      const r = await oneRun(e, repo, truth);
      runs.push(r);
      console.error(repo, i, e, r.coldStartMs, `${r.rssAfterAllMB}MB`, r.symbols.map((s: any) => `${s.refsMissing}/${s.refsExtra}/${s.renameMissing}/${s.renameExtra}`).join(" "));
      out.repos[repo] = { sha: REPOS[repo]!.sha, runs };
      save();
    }
  }
  const summary: Record<string, any> = {};
  for (const e of ENGINES) {
    const rs = runs.filter((r) => r.engine === e);
    summary[e] = {
      coldStartMsMedian: median(rs.map((r) => r.coldStartMs).filter((x) => x != null)),
      coldStartMs: rs.map((r) => r.coldStartMs),
      rssAfterFirstMBMedian: median(rs.map((r) => r.rssAfterFirstMB)),
      rssAfterAllMBMedian: median(rs.map((r) => r.rssAfterAllMB)),
      refsMissingTotal: rs.flatMap((r) => r.symbols).reduce((a: number, s: any) => a + s.refsMissing, 0),
      refsExtraTotal: rs.flatMap((r) => r.symbols).reduce((a: number, s: any) => a + s.refsExtra, 0),
      renameMissingTotal: rs.flatMap((r) => r.symbols).reduce((a: number, s: any) => a + s.renameMissing, 0),
      renameExtraTotal: rs.flatMap((r) => r.symbols).reduce((a: number, s: any) => a + s.renameExtra, 0),
      failedColdStarts: rs.filter((r) => r.coldStartMs == null).length,
    };
  }
  out.repos[repo].summary = summary;
  save();
}

// Package size: install each engine with and without typescript@6 (npm, prod deps only).
out.size = {};
for (const e of ENGINES) {
  const pkg = e === "ts-ls" ? `typescript-language-server@${out.versions.tsls}` : `@vtsls/language-server@${out.versions.vtsls}`;
  for (const withTs of [false, true]) {
    const dir = join(CACHE, `size-${e}-${withTs ? "with" : "without"}-ts`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), "{\"name\":\"size\",\"private\":true}");
    execFileSync("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--ignore-scripts", ...(withTs ? [] : ["--legacy-peer-deps"]), pkg, ...(withTs ? [`typescript@${out.versions.typescript6}`] : [])], { cwd: dir, stdio: "ignore" });
    const kb = Number(execFileSync("du", ["-sk", join(dir, "node_modules")], { encoding: "utf8" }).split(/\s+/)[0]);
    const hasTs = existsSync(join(dir, "node_modules", "typescript"));
    out.size[`${e}${withTs ? "+typescript6" : "-only"}`] = { unpackedMB: Math.round(kb / 1024), typescriptInstalled: hasTs };
  }
}
save();

// TS 7 caveat: workspace has typescript@7 (no tsserver.js). Then point the server at TS 6.
const ws = join(CACHE, "ts7-ws");
rmSync(ws, { recursive: true, force: true });
mkdirSync(join(ws, "node_modules"), { recursive: true });
mkdirSync(join(ws, "src"), { recursive: true });
cpSync(join(SPIKES, "node_modules", "typescript7"), join(ws, "node_modules", "typescript"), { recursive: true });
writeFileSync(join(ws, "package.json"), "{\"name\":\"ts7ws\",\"private\":true}");
writeFileSync(join(ws, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler" }, include: ["src"] }));
writeFileSync(join(ws, "src", "a.ts"), "export function hello(n: number) { return n + 1; }\n");
writeFileSync(join(ws, "src", "b.ts"), "import { hello } from \"./a\";\nexport const x = hello(1);\n");
void symlinkSync;
out.ts7 = {};
for (const mode of ["workspaceTs7", "tsserverPathTs6"] as const) {
  for (const e of ENGINES) {
    const c = makeClient(e, ws, mode === "tsserverPathTs6" ? { tsserverPath: join(SPIKES, "node_modules", "typescript", "lib", "tsserver.js") } : {});
    const r: any = { engine: e, mode };
    try {
      await Promise.race([c.initialize(), sleep(20000).then(() => { throw new Error("init timeout"); })]);
      c.didOpen(uriOf(ws, "src/b.ts"), textOf(ws, "src/b.ts"));
      let ok = false;
      const end = c.now() + 30000;
      while (c.now() < end) {
        const res = await c.def(uriOf(ws, "src/b.ts"), 1, 18).then((m) => m.result).catch(() => null);
        if (locKeys(ws, res).some((k) => k.startsWith("src/a.ts:0"))) { ok = true; break; }
        await sleep(100);
      }
      r.definitionWorks = ok;
      r.ms = Math.round(c.now());
      r.tsVersionMsg = c.log.find((l) => l.method === "$/typescriptVersion")?.note ?? null;
      r.versionLogs = c.versionLogs;
    } catch (err) {
      r.error = String(err);
    } finally {
      r.stderrBytes = c.stderrBytes;
      await c.shutdown();
    }
    out.ts7[`${e}:${mode}`] = r;
    console.error("ts7", e, mode, r.definitionWorks, r.tsVersionMsg, r.error ?? "");
  }
}
save();
