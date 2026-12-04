// S16 parts 1 and 2: latency of `groot <cmd>` (a new process per call, no daemon) against `rg`,
// and output tokens of `groot refs` / `groot def` against `rg -n` / `cat` of the defining file.
// Usage: bun run build && bun spikes/s16-measure.ts [runs=5]
// Works on copy-on-write copies of the pinned clones (spikes/.cache, see spikes/README.md).
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "gpt-tokenizer";
import { makeCopy, type Repo } from "../bench/ab/workspace.ts";

const RUNS = Number(process.argv[2] ?? 5);
const GROOT = join(import.meta.dirname, "..", "dist", "groot.js");
const OUT = join(import.meta.dirname, "results", "s16-measure.json");
const tokens = (s: string) => encode(s).length;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
};

function timed(dir: string, cmd: string, args: string[]) {
  const t = performance.now();
  const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ms: Math.round(performance.now() - t), code: r.status, out: r.stdout, err: r.stderr };
}

interface Case {
  label: string;
  cmd: string;
  args: string[];
}

const groot = (...a: string[]): Case => ({ label: `groot ${a.join(" ")}`, cmd: "node", args: [GROOT, ...a] });
const rg = (...a: string[]): Case => ({ label: `rg ${a.join(" ")}`, cmd: "rg", args: a });

const LATENCY: Record<"hono" | "tse", Case[]> = {
  hono: [
    groot("refs", "mergePath"),
    groot("refs", "mergePath", "src/utils/url.ts"),
    groot("refs", "compose"),
    groot("def", "compose"),
    groot("outline", "src/hono-base.ts"),
    groot("symbols", "Router"),
    groot("rename", "compose", "composeAll", "--dry-run"),
    rg("-n", "mergePath"),
    rg("-n", "compose"),
  ],
  tse: [
    groot("refs", "getParserServices"),
    groot("refs", "getParserServices", "packages/utils/src/eslint-utils/getParserServices.ts"),
    groot("def", "getParserServices", "packages/utils/src/eslint-utils/getParserServices.ts"),
    groot("refs", "isTypeAnyType"),
    groot("def", "isTypeAnyType"),
    groot("outline", "packages/utils/src/eslint-utils/getParserServices.ts"),
    groot("symbols", "getParserServices"),
    groot("rename", "isTypeAnyType", "isAnyType", "--dry-run"),
    rg("-n", "getParserServices"),
    rg("-n", "isTypeAnyType"),
  ],
};

/** 5 hono symbols, given the file when the name is ambiguous (as an agent would after one try). */
const TOKEN_SYMBOLS = [
  { name: "mergePath", file: "src/utils/url.ts" },
  { name: "compose", file: "src/compose.ts" },
  { name: "HonoRequest", file: "src/request.ts" },
  { name: "parseBody", file: "src/utils/body.ts" },
  { name: "getCookie", file: "src/helper/cookie/index.ts" },
];

const result: Record<string, unknown> = { date: new Date().toISOString(), runs: RUNS, tokenizer: "o200k_base (gpt-tokenizer), a proxy" };
const latency: Record<string, unknown>[] = [];
for (const repo of ["hono", "tse"] as const) {
  const ws = makeCopy(repo as Repo);
  try {
    for (const c of LATENCY[repo]) {
      const ms: number[] = [];
      let last = timed(ws.dir, c.cmd, c.args);
      const firstMs = last.ms;
      for (let i = 0; i < RUNS; i++) {
        last = timed(ws.dir, c.cmd, c.args);
        ms.push(last.ms);
      }
      const row = { repo, cmd: c.label, firstMs, medianMs: median(ms), ms, exit: last.code, outLines: last.out.split("\n").length - 1, firstLine: (last.out || last.err).split("\n")[0] };
      latency.push(row);
      console.error(JSON.stringify(row));
    }
  } finally {
    rmSync(ws.base, { recursive: true, force: true });
  }
}
result.latency = latency;

const sizes: Record<string, unknown>[] = [];
const ws = makeCopy("hono");
try {
  for (const s of TOKEN_SYMBOLS) {
    const refs = timed(ws.dir, "node", [GROOT, "refs", s.name, s.file]);
    const refsByName = timed(ws.dir, "node", [GROOT, "refs", s.name]);
    const rgOut = timed(ws.dir, "rg", ["-n", s.name]);
    const rgWord = timed(ws.dir, "rg", ["-nw", s.name]);
    const def = timed(ws.dir, "node", [GROOT, "def", s.name, s.file]);
    const cat = readFileSync(join(ws.dir, s.file), "utf8");
    const row = {
      symbol: s.name,
      file: s.file,
      grootRefs: tokens(refs.out),
      grootRefsHead: refs.out.split("\n")[0],
      grootRefsByNameExit: refsByName.code,
      rgN: tokens(rgOut.out),
      rgNLines: rgOut.out.split("\n").length - 1,
      rgNw: tokens(rgWord.out),
      grootDef: tokens(def.out),
      grootDefHead: def.out.split("\n")[0],
      catFile: tokens(cat),
      catLines: cat.split("\n").length,
    };
    sizes.push(row);
    console.error(JSON.stringify(row));
  }
} finally {
  rmSync(ws.base, { recursive: true, force: true });
}
result.sizes = sizes;
writeFileSync(OUT, `${JSON.stringify(result, null, 1)}\n`);
console.error(`wrote ${OUT}`);
