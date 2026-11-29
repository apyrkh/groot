// S1 extra: why cross-package references are incomplete, and does opening a dependent file fix it?
// Usage: bun s1-crosspackage.ts [runs=3]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { repoDir } from "./repos.ts";
import { ENGINES, diff, locKeys, makeClient, sleep, textOf, uriOf } from "./lib/engines.ts";
import type { SymbolTruth } from "./lib/groundtruth.ts";

const RUNS = Number(process.argv[2] ?? 3);
const repo = "tse";
const root = repoDir(repo);
const truth: SymbolTruth[] = JSON.parse(await Bun.file(join(import.meta.dirname, "results", `groundtruth-${repo}.json`)).text()).symbols;
const out: any[] = [];
for (let i = 0; i < RUNS; i++) {
  for (const e of ENGINES) {
    for (const s of truth) {
      const c = makeClient(e, root);
      try {
        await c.initialize();
        const dUri = uriOf(root, s.decl.file);
        c.didOpen(dUri, textOf(root, s.decl.file));
        await sleep(3000); // let the first project load fully
        const before = locKeys(root, (await c.refs(dUri, s.decl.line, s.decl.col)).result);
        // mitigation A: open one dependent file in the other package, wait, ask again
        const uUri = uriOf(root, s.usage.file);
        c.didOpen(uUri, textOf(root, s.usage.file));
        await sleep(3000);
        const afterOne = locKeys(root, (await c.refs(dUri, s.decl.line, s.decl.col)).result);
        // mitigation B: open one referencing file per missing package
        const pkgs = new Set(diff(afterOne, s.refs).missing.map((k) => k.split("/").slice(0, 2).join("/")));
        for (const p of pkgs) {
          const f = diff(afterOne, s.refs).missing.find((k) => k.startsWith(p))!.split(":")[0]!;
          c.didOpen(uriOf(root, f), textOf(root, f));
        }
        await sleep(3000);
        const afterPkgs = locKeys(root, (await c.refs(dUri, s.decl.line, s.decl.col)).result);
        const r = {
          engine: e, symbol: s.name, truth: s.refs.length,
          missingBefore: diff(before, s.refs).missing.length,
          missingAfterOpeningUsageFile: diff(afterOne, s.refs).missing.length,
          missingAfterOpeningOneFilePerMissingPackage: diff(afterPkgs, s.refs).missing.length,
          extraAfter: diff(afterPkgs, s.refs).extra.length,
        };
        out.push(r);
        console.error(JSON.stringify(r));
      } finally {
        await c.shutdown();
      }
    }
  }
}
writeFileSync(join(import.meta.dirname, "results", "s1-crosspackage.json"), `${JSON.stringify({ date: new Date().toISOString(), repo, runs: out }, null, 1)}\n`);
