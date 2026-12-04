// S18 prototype of `groot map [folder] [--budget N]`: files of a folder with their top-level
// symbols and one-line signatures, inside a token budget (per-folder degrade, tests only counted).
// Usage: bun spikes/s18-map.ts [folder] [--budget N] [--source lsp|tree-sitter] [--stats]
// Root: the nearest folder with `.git` above the working directory, else the working directory.
// Throwaway; the probe reaches it through spikes/s18/groot (map here, everything else to dist/groot.js).
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { mapFolder } from "./s13/map.ts";
import { mapFolderLsp } from "./s18/map-lsp.ts";
import { render } from "./s18/render.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    budget: { type: "string", default: "4000" },
    source: { type: "string", default: process.env.S18_MAP_SOURCE ?? "lsp" },
    stats: { type: "boolean", default: false },
  },
});
const cwd = process.cwd();
let root = cwd;
for (let d = cwd; ; d = dirname(d)) {
  if (existsSync(join(d, ".git"))) {
    root = d;
    break;
  }
  if (dirname(d) === d) break;
}
const target = resolve(cwd, positionals[0] ?? ".");
if (!existsSync(target)) {
  process.stderr.write(`groot: no such folder: ${positionals[0]}\n`);
  process.exit(1);
}
const dir = relative(root, target);
if (dir.startsWith("..")) {
  process.stderr.write(`groot: ${positionals[0]} is outside the project root\n`);
  process.exit(1);
}
const budget = Number(values.budget);
if (!Number.isFinite(budget) || budget < 200) {
  process.stderr.write("groot: --budget must be a number of tokens, 200 or more\n");
  process.exit(1);
}
const t0 = performance.now();
let files: Awaited<ReturnType<typeof mapFolder>>;
let dispose = async () => {};
if (values.source === "tree-sitter") files = await mapFolder(root, dir);
else {
  const r = await mapFolderLsp(root, dir);
  files = r.files;
  dispose = r.dispose;
}
const t1 = performance.now();
// Paths are shown relative to the mapped folder's parent view: relative to the working directory.
const shown = files.map((f) => ({ ...f, path: relative(cwd, join(root, f.path)) }));
const out = render(shown, budget, `map of ${relative(cwd, target) || "."}`);
process.stdout.write(`${out.text}\n`);
if (values.stats)
  process.stderr.write(`${JSON.stringify({ source: values.source, files: files.length, mapMs: Math.round(t1 - t0), tokens: out.tokens, fullTokens: out.fullTokens, levels: out.levels })}\n`);
await Promise.race([dispose().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
process.exit(0);
