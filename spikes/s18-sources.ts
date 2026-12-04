// S18 part 2: the two map sources side by side. New process per run (cold language server).
// Usage: bun spikes/s18-sources.ts [runs=3]   Needs the pinned clones under spikes/.cache.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE } from "./repos.ts";

const RUNS = Number(process.argv[2] ?? 3);
const MAP = join(import.meta.dirname, "s18-map.ts");
const targets = [
  { repo: "hono", dir: "src" },
  { repo: "tse", dir: "packages/typescript-estree/src" },
];
const rows: Record<string, unknown>[] = [];
for (const t of targets)
  for (const source of ["tree-sitter", "lsp"])
    for (const budget of [4000, 100000]) {
      const ms: number[] = [];
      let stats: Record<string, unknown> = {};
      let text = "";
      for (let i = 0; i < (budget === 4000 ? RUNS : 1); i++) {
        const t0 = performance.now();
        const r = spawnSync("bun", [MAP, t.dir, "--budget", String(budget), "--source", source, "--stats"], { cwd: join(CACHE, t.repo), encoding: "utf8", maxBuffer: 64 << 20 });
        ms.push(Math.round(performance.now() - t0));
        stats = JSON.parse(r.stderr.trim().split("\n").at(-1) ?? "{}");
        text = r.stdout;
      }
      const head = text.split("\n")[0] ?? "";
      const sigLines = text.split("\n").filter((l) => /^ {4,}\d+ /.test(l));
      rows.push({
        repo: t.repo,
        source,
        budget,
        wallMs: ms,
        ...stats,
        symbols: Number(/(\d+) top-level symbols/.exec(head)?.[1] ?? 0),
        exported: Number(/\((\d+) exported\)/.exec(head)?.[1] ?? 0),
        methods: Number(/(\d+) methods$/.exec(head)?.[1] ?? 0),
        cutSignatures: sigLines.length ? Math.round((100 * sigLines.filter((l) => l.includes("…")).length) / sigLines.length) : null,
        lastLine: text.trim().split("\n").at(-1)?.replace(/\d+ tokens/, "N tokens"),
      });
      console.error(JSON.stringify(rows.at(-1)));
    }
writeFileSync(join(import.meta.dirname, "results", "s18-sources.json"), `${JSON.stringify({ date: new Date().toISOString(), runs: RUNS, rows }, null, 1)}\n`);
