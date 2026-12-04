// S13: quality counts of the map on whole repos: files with parse errors, skipped files, biggest
// files, symbol counts, and how long signatures are. Usage: bun spikes/s13/quality.ts <root>...
import { basename } from "node:path";
import { isTest, mapFolder } from "./map.ts";

for (const root of process.argv.slice(2)) {
  const files = await mapFolder(root, "");
  const src = files.filter((f) => !isTest(f.path));
  const sigs = src.flatMap((f) => f.syms.flatMap((s) => [s, ...s.members]));
  const cut = sigs.filter((s) => s.sig.endsWith("…")).length;
  const empty = src.filter((f) => f.syms.length === 0 && !f.reexports && !f.skipped).length;
  const big = [...src].sort((a, b) => b.lines - a.lines).slice(0, 3).map((f) => ({ lines: f.lines, syms: f.syms.length, methods: f.syms.reduce((n, s) => n + s.members.length, 0) }));
  console.log(JSON.stringify({
    repo: basename(root),
    files: files.length,
    sourceFiles: src.length,
    parseErrorFiles: src.filter((f) => f.parseErrors).length,
    skipped: src.filter((f) => f.skipped).map((f) => f.skipped),
    noSymbolFiles: empty,
    symbols: sigs.length,
    signaturesCutAt110Chars: cut,
    biggestFiles: big,
  }));
}
