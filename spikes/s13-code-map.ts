// S13 (code-map-spike): print a tree-sitter map of a folder inside a token budget. No language server.
// Throwaway. Usage: bun spikes/s13-code-map.ts <repo root> [folder] [--budget N]   (also runs under node)
// Output: plain text, files grouped by folder, top-level symbols with one-line signatures and lines.
// See spikes/s13/map.ts for the degrade order when the budget is too small.
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { mapFolder, render, timings } from "./s13/map.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { budget: { type: "string", default: "4000" }, stats: { type: "boolean", default: false } },
});
const root = resolve(positionals[0] ?? ".");
const dir = positionals[1] ?? "";
const t0 = performance.now();
const files = await mapFolder(root, dir);
const t1 = performance.now();
const r = render(files, Number(values.budget), `map of ${dir || relative(resolve(root, ".."), root)}`);
const t2 = performance.now();
process.stdout.write(`${r.text}\n`);
if (values.stats) {
  const ms = (n: number) => Math.round(n);
  process.stderr.write(
    `${JSON.stringify({ files: files.length, parseMs: ms(t1 - t0), renderMs: ms(t2 - t1), initMs: ms(timings.initMs), grammarMs: timings.grammarMs, level: r.level, tokens: r.tokens, fullTokens: r.fullTokens })}\n`,
  );
}
