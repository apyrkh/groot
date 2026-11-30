// S7b: classify jdtls reference misses on the Gradle repo. Reads results/s7b-mockito.json (run with S7_LISTS=1).
// A miss is "prose" when every hit of the word in the file is a comment, import, string or Javadoc line; else "real".
// Usage: bun spikes/s7b-classify.ts <repo>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const repo = process.argv[2]!;
const res = JSON.parse(readFileSync(join(import.meta.dirname, "results/s7b-mockito.json"), "utf8"));
const run = res.servers.jdtls.runs[0];
const area = (f: string) => (/\/src\/(test|testFixtures|[a-z]*Test)\//.test(f) ? "test" : /\/src\/main\//.test(f) ? "main" : "other");
const sub = (f: string) => f.split("/").slice(0, f.startsWith("mockito-extensions/") || f.startsWith("mockito-integration-tests/") ? 2 : 1).join("/");
const isProse = (line: string, word: string) => {
  const t = line.trim();
  if (/^(\*|\/\/|\/\*|import\s|package\s)/.test(t)) return true;
  const code = t.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, "");
  return !new RegExp(`\\b${word}\\b`).test(code);
};
const out: Record<string, unknown>[] = [];
for (const [i, s] of run.symbols.entries()) {
  const r = s.references;
  const got = new Set<string>(r.gotFiles);
  const miss = (r.looseFiles as string[]).filter((f) => !got.has(f));
  const word = res.symbols[i].name as string;
  const real: string[] = [];
  let prose = 0;
  for (const f of miss) {
    const lines = readFileSync(join(repo, f), "utf8").split("\n").filter((l) => new RegExp(`\\b${word}\\b`).test(l));
    if (lines.every((l) => isProse(l, word))) prose++;
    else real.push(f);
  }
  const by = (xs: string[]) => {
    const m: Record<string, number> = {};
    for (const f of xs) m[`${sub(f)} ${area(f)}`] = (m[`${sub(f)} ${area(f)}`] ?? 0) + 1;
    return m;
  };
  out.push({
    kind: s.kind,
    word,
    truthLoose: r.looseFiles.length,
    got: got.size,
    missing: miss.length,
    missingProse: prose,
    missingReal: real.length,
    realByAreaSub: by(real),
    gotBySub: Object.fromEntries(Object.entries(by([...got])).sort()),
    realSample: real.slice(0, 5),
  });
}
writeFileSync(join(import.meta.dirname, "results/s7b-classify.json"), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out.map((o: any) => ({ ...o, gotBySub: undefined, realSample: undefined })), null, 0));
