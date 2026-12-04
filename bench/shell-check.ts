// Two measurements of the `groot` shell command, a new process per call:
//   1. Output size of `groot refs` and `groot def` against `rg -n` and `cat` on 5 hono symbols
//      (the S16 comparison), in o200k_base tokens (a proxy).
//   2. Cold time of `groot check` for 1 and 5 files: on this repo (TypeScript 7), on hono and on
//      typescript-eslint (both below TypeScript 7, so diagnostics come from a second server).
// Usage: bun run build && bun bench/shell-check.ts [runs=5]   (writes bench/results/shell-check.json)
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "gpt-tokenizer";
import { repoRoot } from "./client";

const runs = Number(process.argv[2] ?? 5);
const groot = join(repoRoot, "dist/groot.js");
const honoDir = join(repoRoot, "spikes/.cache/hono");
const tseDir = join(repoRoot, "spikes/.cache/tse");
const HONO_SHA = "717dc17cb80bff270ddc557614fe3c3e1b916a1f";
const TSE_SHA = "904973196321a8b480ae4da7414c7dfbd2dbc9ac";
const tok = (s: string) => encode(s).length;

function run(cwd: string, cmd: string, args: string[]) {
  const start = performance.now();
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 1 << 26,
    env: { ...process.env, GROOT_LOG: "" },
  });
  return { ms: performance.now() - start, code: res.status, out: res.stdout, err: res.stderr };
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};
const headOf = (dir: string) =>
  execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const tsVersion = (dir: string) => {
  const p = join(dir, "node_modules/typescript/package.json");
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as { version: string }).version : "";
};

// ---- 1. Output size ----
const SYMBOLS = [
  { name: "mergePath", file: "src/utils/url.ts" },
  { name: "compose", file: "src/compose.ts" },
  { name: "HonoRequest", file: "src/request.ts" },
  { name: "parseBody", file: "src/utils/body.ts" },
  { name: "getCookie", file: "src/helper/cookie/index.ts" },
];
interface SizeRow {
  name: string;
  file: string;
  grootRefs: number;
  rgN: number;
  rgNw: number;
  grootDef: number;
  catFile: number;
}
const sizes: SizeRow[] = [];
const hasHono = existsSync(join(honoDir, "node_modules"));
if (hasHono) {
  if (headOf(honoDir) !== HONO_SHA) throw new Error(`hono clone is not at ${HONO_SHA}`);
  for (const s of SYMBOLS) {
    const refs = run(honoDir, "node", [groot, "refs", s.name, s.file]);
    const def = run(honoDir, "node", [groot, "def", s.name, s.file]);
    if (refs.code !== 0 || def.code !== 0)
      throw new Error(`groot failed for ${s.name}: ${refs.err}${def.err}`);
    sizes.push({
      ...s,
      grootRefs: tok(refs.out),
      rgN: tok(run(honoDir, "rg", ["-n", s.name]).out),
      rgNw: tok(run(honoDir, "rg", ["-nw", s.name]).out),
      grootDef: tok(def.out),
      catFile: tok(readFileSync(join(honoDir, s.file), "utf8")),
    });
  }
} else console.error("hono clone missing: the size comparison is skipped (see spikes/README.md)");

// ---- 2. `groot check`, cold ----
interface CheckRow {
  repo: string;
  typescript: string;
  files: number;
  medianS: number;
  minS: number;
  maxS: number;
  exit: string;
  /** The first line of the last answer, to show that the check ran. */
  firstLine: string;
}
const checks: CheckRow[] = [];
function check(repo: string, dir: string, files: string[]) {
  const results = Array.from({ length: runs }, () => run(dir, "node", [groot, "check", ...files]));
  const s = results.map((r) => r.ms / 1000);
  checks.push({
    repo,
    typescript: tsVersion(dir),
    files: files.length,
    medianS: Number(median(s).toFixed(2)),
    minS: Number(Math.min(...s).toFixed(2)),
    maxS: Number(Math.max(...s).toFixed(2)),
    exit: [...new Set(results.map((r) => r.code))].join(","),
    firstLine: (results.at(-1)?.out || results.at(-1)?.err || "").split("\n")[0] ?? "",
  });
}
const own = [
  "src/shell/shell.ts",
  "src/core/tool-core.ts",
  "src/cli.ts",
  "src/groot.ts",
  "src/guide.ts",
];
check("groot-mcp", repoRoot, own.slice(0, 1));
check("groot-mcp", repoRoot, own);
if (hasHono) {
  const files = [
    "src/hono-base.ts",
    "src/context.ts",
    "src/request.ts",
    "src/compose.ts",
    "src/utils/url.ts",
  ];
  check("hono", honoDir, files.slice(0, 1));
  check("hono", honoDir, files);
}
if (existsSync(join(tseDir, "node_modules"))) {
  if (headOf(tseDir) !== TSE_SHA) throw new Error(`tse clone is not at ${TSE_SHA}`);
  const files = [
    "packages/utils/src/eslint-utils/getParserServices.ts",
    "packages/type-utils/src/predicates.ts",
    "packages/typescript-estree/src/parser.ts",
    "packages/eslint-plugin/src/rules/no-unsafe-call.ts",
    "packages/scope-manager/src/analyze.ts",
  ];
  check("typescript-eslint", tseDir, files.slice(0, 1));
  check("typescript-eslint", tseDir, files);
} else console.error("typescript-eslint clone missing: its check rows are skipped");

const sum = (k: keyof Omit<SizeRow, "name" | "file">) => sizes.reduce((n, r) => n + r[k], 0);
const out = {
  tokenizer: "gpt-tokenizer o200k_base (proxy, not Claude's tokenizer)",
  node: execFileSync("node", ["--version"], { encoding: "utf8" }).trim(),
  runs,
  sizes,
  sizeTotals:
    sizes.length === 0
      ? undefined
      : {
          grootRefs: sum("grootRefs"),
          rgN: sum("rgN"),
          rgNw: sum("rgNw"),
          grootDef: sum("grootDef"),
          catFile: sum("catFile"),
        },
  checks,
};
writeFileSync(
  join(repoRoot, "bench/results/shell-check.json"),
  `${JSON.stringify(out, null, 2)}\n`,
);
console.log(
  "| symbol | groot refs | rg -n | rg -nw | groot def | cat file |\n|---|---|---|---|---|---|",
);
for (const r of sizes)
  console.log(
    `| ${r.name} | ${r.grootRefs} | ${r.rgN} | ${r.rgNw} | ${r.grootDef} | ${r.catFile} |`,
  );
if (out.sizeTotals) console.log("totals:", JSON.stringify(out.sizeTotals));
console.log(
  "\n| repo | TypeScript | files | median s | min s | max s | exit |\n|---|---|---|---|---|---|---|",
);
for (const r of checks)
  console.log(
    `| ${r.repo} | ${r.typescript} | ${r.files} | ${r.medianS} | ${r.minS} | ${r.maxS} | ${r.exit} |`,
  );
for (const r of checks) console.log(`${r.repo} (${r.files}): ${r.firstLine}`);
