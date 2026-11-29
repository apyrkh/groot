// Token benchmark: groot tool output vs a scripted `grep + read` baseline.
// Usage: bun run build && bun bench/tokens.ts   (writes bench/results/tokens.json)
// Tokenizer: gpt-tokenizer o200k_base. A proxy, not Claude's tokenizer.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "gpt-tokenizer";
import { copyFixture, repoRoot, startClient } from "./client";

const honoDir = join(repoRoot, "spikes/.cache/hono");
const clickDir = join(repoRoot, "spikes/.cache/click");
// Python tasks need a language server: the repo's dev dependency, unless GROOT_PY_SERVER_PATH is set.
const pyEnv = {
  GROOT_PY_SERVER_PATH:
    process.env.GROOT_PY_SERVER_PATH ?? join(repoRoot, "node_modules/.bin/basedpyright-langserver"),
};
const tok = (s: string) => encode(s).length;
const WHOLE_FILE_MAX = 200;
const WINDOW = 30;

function rg(cwd: string, pattern: string, path: string, extra: string[] = []): [string, string] {
  const args = ["-n", "-w", "--sort", "path", ...extra, pattern, path];
  let out = "";
  try {
    out = execFileSync("rg", args, { cwd, encoding: "utf8", maxBuffer: 1 << 26 });
  } catch (e) {
    out = (e as { stdout?: string }).stdout ?? "";
  }
  return [`rg ${args.join(" ")}`, out.trimEnd()];
}

/**
 * Read tool output: numbered lines. Whole file when small, else a 30-line window that starts at
 * the doc comment above the declaration on `line` (an agent reads from the grep hit with offset/limit).
 */
function read(cwd: string, file: string, line: number): [string, string] {
  const lines = readFileSync(join(cwd, file), "utf8").split("\n");
  let from = 1;
  let to = lines.length;
  if (lines.length > WHOLE_FILE_MAX) {
    from = line;
    while (from > 1 && /^\s*(\/\*\*|\*)/.test(lines[from - 2] ?? "")) from--;
    to = Math.min(lines.length, from + WINDOW - 1);
  }
  const body = lines
    .slice(from - 1, to)
    .map((l, i) => `${String(from + i).padStart(6)}\t${l}`)
    .join("\n");
  return [`Read ${file} (lines ${from}-${to})`, body];
}

/** Read tool output for the whole file, as an agent does to learn what a file holds. */
function readAll(cwd: string, file: string): [string, string] {
  const lines = readFileSync(join(cwd, file), "utf8").split("\n");
  const body = lines.map((l, i) => `${String(1 + i).padStart(6)}\t${l}`).join("\n");
  return [`Read ${file} (lines 1-${lines.length})`, body];
}

function lineOf(cwd: string, file: string, re: RegExp): number {
  const i = readFileSync(join(cwd, file), "utf8")
    .split("\n")
    .findIndex((l) => re.test(l));
  if (i < 0) throw new Error(`no line in ${file} for ${re}`);
  return i + 1;
}

interface Step {
  call: string;
  output: string;
}
interface Result {
  id: number;
  task: string;
  repo: string;
  groot: Step[];
  baseline: Step[];
  grootTokens: number;
  /** groot tokens with references in the v0.1 form (snippets on); equal to grootTokens when no references step. */
  grootSnippetsTokens: number;
  baselineTokens: number;
  ratio: number;
}
const sum = (steps: Step[]) => steps.reduce((n, s) => n + tok(s.call) + tok(s.output), 0);
const step = ([call, output]: [string, string]): Step => ({ call, output });
const gcall = async (c: Awaited<ReturnType<typeof startClient>>, name: string, args: object) => ({
  call: `${name} ${JSON.stringify(args)}`,
  output: await c.call(name, args),
});

// All references, paged with the default limit, as an agent does after "(showing 1-30)".
async function refsAll(c: Awaited<ReturnType<typeof startClient>>, args: object): Promise<Step[]> {
  const steps: Step[] = [await gcall(c, "lsp_references", args)];
  const total = Number(/: (\d+) refs? in/.exec(steps[0]?.output ?? "")?.[1] ?? 0);
  for (let offset = 30; offset < total; offset += 30)
    steps.push(await gcall(c, "lsp_references", { ...args, offset }));
  // Like for like with the v0.1 form: the same pages with snippets forced on.
  const snip: Step[] = [await gcall(c, "lsp_references", { ...args, snippets: true })];
  for (let offset = 30; offset < total; offset += 30)
    snip.push(await gcall(c, "lsp_references", { ...args, snippets: true, offset }));
  // Outputs only: v0.1 had snippets on by default, so its calls carried no `snippets` argument.
  const outs = (ss: Step[]) => ss.reduce((n, s) => n + tok(s.output), 0);
  pendingSnippets = outs(snip) - outs(steps);
  return steps;
}

const results: Result[] = [];
// Extra tokens of the snippets form for the references step of the task being recorded.
let pendingSnippets = 0;
function record(id: number, task: string, repo: string, groot: Step[], baseline: Step[]) {
  const grootTokens = sum(groot);
  const baselineTokens = sum(baseline);
  const extra = pendingSnippets;
  pendingSnippets = 0;
  results.push({
    id,
    task,
    repo,
    groot,
    baseline,
    grootTokens,
    grootSnippetsTokens: grootTokens + extra,
    baselineTokens,
    ratio: Number((baselineTokens / grootTokens).toFixed(2)),
  });
}

// One edit call per file with replace_all, the cheapest way an agent renames in a file.
const editCall = (file: string, from: string, to: string) =>
  `Edit ${file} old_string=${JSON.stringify(from)} new_string=${JSON.stringify(to)} replace_all=true`;

let schemaTokens = 0;
const SCHEMA_BUDGET = 1800;

async function fixtures() {
  const single = copyFixture("single");
  const mono = copyFixture("monorepo");
  const cs = await startClient(single);
  const cm = await startClient(mono).catch((e) => {
    cs.close();
    throw e;
  });
  try {
    schemaTokens = tok(JSON.stringify(await cs.listTools()));
    // 1. definition (single)
    record(
      1,
      "definition of `add` from a call site",
      "single",
      [await gcall(cs, "lsp_definition", { file: "src/index.ts", line: 3, symbol: "add" })],
      // The rg hit line already holds the declaration, which is all groot returns.
      [step(rg(single, "add", "src"))],
    );
    // 2. hover / type
    record(
      2,
      "type of `add` at a call site",
      "single",
      [await gcall(cs, "lsp_hover", { file: "src/index.ts", line: 3, symbol: "add" })],
      [step(rg(single, "add", "src")), step(read(single, "src/math.ts", 1))],
    );
    // 3. references, cross-package
    const defLine = lineOf(mono, "packages/core/src/index.ts", /computeTotal/);
    record(
      3,
      "all references of `computeTotal` across 3 packages",
      "monorepo",
      await refsAll(cm, {
        file: "packages/core/src/index.ts",
        line: defLine,
        symbol: "computeTotal",
      }),
      [step(rg(mono, "computeTotal", "packages"))],
    );
    // 4. diagnostics after an edit (the edit itself is not counted for either side)
    const mathPath = join(single, "src/math.ts");
    writeFileSync(mathPath, readFileSync(mathPath, "utf8").replace("): number {", "): string {"));
    const tsc = join(repoRoot, "node_modules/typescript-6/bin/tsc");
    let tscOut = "";
    try {
      execFileSync("node", [tsc, "--noEmit", "-p", "."], { cwd: single, encoding: "utf8" });
    } catch (e) {
      tscOut = ((e as { stdout?: string }).stdout ?? "").trimEnd();
    }
    record(
      4,
      "diagnostics after changing a return type (2 affected files)",
      "single",
      [
        await gcall(cs, "lsp_diagnostics", {
          files: ["src/math.ts", "src/index.ts", "src/other.ts"],
        }),
      ],
      [{ call: "tsc --noEmit -p .", output: tscOut }],
    );
    // 11. diagnostics in a noisier small project: 7 extra clean files (9 clean in all) and three files with 21 old errors,
    // plus the same return-type edit. The baseline counts calls the same way as task 4.
    const noisy = copyFixture("single");
    const writeSrc = (name: string, text: string) => writeFileSync(join(noisy, "src", name), text);
    const cleanNames = Array.from({ length: 7 }, (_, i) => `util${i + 1}.ts`);
    for (const [i, n] of cleanNames.entries())
      writeSrc(n, `export const value${i + 1} = ${i + 1};\n`);
    // Three old files with 7 type errors each (21 old errors in all).
    const legacyNames = ["legacy1.ts", "legacy2.ts", "legacy3.ts"];
    for (const n of legacyNames) {
      const lines = ['import { add } from "./math";'];
      for (let i = 0; i < 7; i++) {
        lines.push(
          [
            `export const s${i}: number = "text";`,
            `export const n${i}: string = ${i};`,
            `export const b${i}: boolean = ${i + 1};`,
            `export const c${i} = add("${i}", 2);`,
            `export const l${i}: string[] = [${i}];`,
            `export const u${i}: number = undefined;`,
            `export const o${i}: { a: number } = { a: "x" };`,
          ][i] as string,
        );
      }
      writeSrc(n, `${lines.join("\n")}\n`);
    }
    const noisyMath = join(noisy, "src/math.ts");
    writeFileSync(noisyMath, readFileSync(noisyMath, "utf8").replace("): number {", "): string {"));
    let noisyOut = "";
    try {
      execFileSync("node", [tsc, "--noEmit", "-p", "."], { cwd: noisy, encoding: "utf8" });
    } catch (e) {
      noisyOut = ((e as { stdout?: string }).stdout ?? "").trimEnd();
    }
    const cn = await startClient(noisy);
    try {
      record(
        11,
        "diagnostics in a noisier small project (21 old errors, 9 clean files)",
        "single+",
        [
          await gcall(cn, "lsp_diagnostics", {
            files: [
              "src/math.ts",
              "src/index.ts",
              "src/other.ts",
              ...legacyNames.map((n) => `src/${n}`),
              ...cleanNames.map((n) => `src/${n}`),
            ],
          }),
        ],
        [{ call: "tsc --noEmit -p .", output: noisyOut }],
      );
    } finally {
      cn.close();
    }
    // 5. rename across packages (applied). Baseline: rg + read each file + one edit per line.
    const [rgCall, rgOut] = rg(mono, "computeTotal", "packages");
    const files = [...new Set(rgOut.split("\n").map((l) => l.split(":")[0] as string))];
    const base: Step[] = [{ call: rgCall, output: rgOut }];
    for (const f of files) base.push(step(read(mono, f, 1)));
    for (const f of files)
      base.push({
        call: editCall(f, "computeTotal", "sumItems"),
        output: "The file has been updated.",
      });
    record(
      5,
      "rename `computeTotal` to `sumItems` across 3 packages",
      "monorepo",
      [
        await gcall(cm, "lsp_rename", {
          file: "packages/core/src/index.ts",
          line: defLine,
          symbol: "computeTotal",
          newName: "sumItems",
        }),
      ],
      base,
    );
  } finally {
    cs.close();
    cm.close();
  }
}

async function hono() {
  const c = await startClient(honoDir);
  try {
    const base = "src/hono-base.ts";
    const composeLine = lineOf(honoDir, base, /compose\(matchResult/);
    record(
      6,
      "definition of `compose` from a call site",
      "hono",
      [await gcall(c, "lsp_definition", { file: base, line: composeLine, symbol: "compose" })],
      [step(rg(honoDir, "compose", "src", ["--glob", "!*.test.*"]))],
    );
    const gpLine = lineOf(honoDir, base, /this\.getPath = /);
    // Occurrence 3 on the line is the imported `getPath` function, the one the baseline reads.
    record(
      7,
      "type of the imported `getPath` function at a use site",
      "hono",
      [await gcall(c, "lsp_hover", { file: base, line: gpLine, symbol: "getPath", occurrence: 3 })],
      [
        step(rg(honoDir, "getPath", base)),
        // The import points to utils/url.ts; find the declaration line there, then read it.
        step(rg(honoDir, "getPath", "src/utils/url.ts")),
        step(
          read(
            honoDir,
            "src/utils/url.ts",
            lineOf(honoDir, "src/utils/url.ts", /export const getPath =/),
          ),
        ),
      ],
    );
    const exLine = lineOf(honoDir, "src/http-exception.ts", /export class HTTPException/);
    record(
      8,
      "all references of class `HTTPException`",
      "hono",
      await refsAll(c, { file: "src/http-exception.ts", line: exLine, symbol: "HTTPException" }),
      [step(rg(honoDir, "HTTPException", "src"))],
    );
    const mpLine = lineOf(honoDir, "src/utils/url.ts", /export const mergePath/);
    record(
      9,
      "all references of `mergePath` (two functions share the name)",
      "hono",
      await refsAll(c, { file: "src/utils/url.ts", line: mpLine, symbol: "mergePath" }),
      [step(rg(honoDir, "mergePath", "src"))],
    );
    // 12-13. outline vs a Read of the whole file (what an agent does to learn the file's shape).
    record(
      12,
      "outline of a 564-line file (`hono-base.ts`) vs Read of the whole file",
      "hono",
      [await gcall(c, "outline", { file: base })],
      [step(readAll(honoDir, base))],
    );
    record(
      13,
      "outline of a 798-line file (`context.ts`) vs Read of the whole file",
      "hono",
      [await gcall(c, "outline", { file: "src/context.ts" })],
      [step(readAll(honoDir, "src/context.ts"))],
    );
    // 14-15. symbol_brief vs the three calls an agent makes to learn a symbol: definition, hover and
    // the first page of references (the count and some users).
    const threeCalls = async (args: { file: string; line: number; symbol: string }) => [
      await gcall(c, "lsp_definition", args),
      await gcall(c, "lsp_hover", args),
      await gcall(c, "lsp_references", args),
    ];
    const briefOf = async (
      id: number,
      task: string,
      args: { file: string; line: number; symbol: string },
    ) => record(id, task, "hono", [await gcall(c, "symbol_brief", args)], await threeCalls(args));
    // `compose` at its call site: the brief hovers at the declaration, the baseline at the call site.
    await briefOf(14, "symbol_brief of `compose` vs definition + hover + references", {
      file: base,
      line: composeLine,
      symbol: "compose",
    });
    await briefOf(15, "symbol_brief of class `HTTPException` vs definition + hover + references", {
      file: "src/http-exception.ts",
      line: exLine,
      symbol: "HTTPException",
    });
    // 16-17. lsp_workspace_symbol vs an rg for the declaration, when the agent has no file yet.
    // The baseline already knows it is a declaration, and which keywords can start one.
    const declRe = "(class|interface|type|enum|function|const|let|var|namespace) ";
    const symbolOf = async (id: number, name: string, desc: string) =>
      record(
        id,
        `find ${desc} \`${name}\` by name (no file known)`,
        "hono",
        [await gcall(c, "lsp_workspace_symbol", { query: name })],
        [step(rg(honoDir, `${declRe}${name}`, "src"))],
      );
    await symbolOf(16, "HTTPException", "class");
    await symbolOf(17, "mergePath", "function");
    // 10. diagnostics after an edit; the edit is reverted in finally.
    const urlPath = join(honoDir, "src/utils/url.ts");
    const orig = readFileSync(urlPath, "utf8");
    // The clone is shared with spikes/: restore the file on Ctrl-C too.
    const restore = () => {
      writeFileSync(urlPath, orig);
      process.exit(130);
    };
    process.once("SIGINT", restore);
    process.once("SIGTERM", restore);
    try {
      writeFileSync(
        urlPath,
        orig.replace(
          "export const getPath = (request: Request): string =>",
          "export const getPath = (request: Request): number =>",
        ),
      );
      let out = "";
      try {
        execFileSync(
          join(honoDir, "node_modules/.bin/tsc"),
          ["--noEmit", "-p", "tsconfig.build.json"],
          {
            cwd: honoDir,
            encoding: "utf8",
            maxBuffer: 1 << 26,
          },
        );
      } catch (e) {
        out = ((e as { stdout?: string }).stdout ?? "").trimEnd();
      }
      record(
        10,
        "diagnostics after changing `getPath` return type (1 changed file, 1 dependent)",
        "hono",
        [await gcall(c, "lsp_diagnostics", { files: ["src/utils/url.ts", base] })],
        [{ call: "tsc --noEmit -p tsconfig.build.json", output: out }],
      );
    } finally {
      writeFileSync(urlPath, orig);
      process.off("SIGINT", restore);
      process.off("SIGTERM", restore);
    }
  } finally {
    c.close();
  }
}

// Python tasks on the click repo (src/click, 17 files, 12.8k lines). Not installed: the server
// reads the source tree, and the baseline is rg and Read on the same tree.
async function click() {
  const c = await startClient(clickDir, "node", pyEnv);
  try {
    const core = "src/click/core.py";
    const useLine = lineOf(clickDir, core, /with augment_usage_errors\(self\)/);
    record(
      18,
      "definition of `augment_usage_errors` from a call site",
      "click",
      [
        await gcall(c, "lsp_definition", {
          file: core,
          line: useLine,
          symbol: "augment_usage_errors",
        }),
      ],
      [step(rg(clickDir, "augment_usage_errors", "src"))],
    );
    record(
      19,
      "type and docs of `augment_usage_errors` at a call site",
      "click",
      [await gcall(c, "lsp_hover", { file: core, line: useLine, symbol: "augment_usage_errors" })],
      [
        step(rg(clickDir, "augment_usage_errors", "src")),
        step(read(clickDir, core, lineOf(clickDir, core, /^def augment_usage_errors/))),
      ],
    );
    const exFile = "src/click/exceptions.py";
    const exLine = lineOf(clickDir, exFile, /^class ClickException/);
    record(
      20,
      "all references of class `ClickException`",
      "click",
      await refsAll(c, { file: exFile, line: exLine, symbol: "ClickException" }),
      [step(rg(clickDir, "ClickException", "src"))],
    );
    const ctxLine = lineOf(clickDir, core, /^class Context/);
    record(
      21,
      "all references of class `Context`",
      "click",
      await refsAll(c, { file: core, line: ctxLine, symbol: "Context" }),
      [step(rg(clickDir, "Context", "src"))],
    );
    for (const [id, file] of [
      [22, "src/click/parser.py"],
      [23, "src/click/types.py"],
    ] as const) {
      const lines = readFileSync(join(clickDir, file), "utf8").split("\n").length;
      record(
        id,
        `outline of a ${lines}-line file (\`${file.split("/").pop()}\`) vs Read of the whole file`,
        "click",
        [await gcall(c, "outline", { file })],
        [step(readAll(clickDir, file))],
      );
    }
    const threeCalls = async (args: { file: string; line: number; symbol: string }) => [
      await gcall(c, "lsp_definition", args),
      await gcall(c, "lsp_hover", args),
      await gcall(c, "lsp_references", args),
    ];
    const brief = { file: exFile, line: exLine, symbol: "ClickException" };
    record(
      24,
      "symbol_brief of class `ClickException` vs definition + hover + references",
      "click",
      [await gcall(c, "symbol_brief", brief)],
      await threeCalls(brief),
    );
    record(
      25,
      "find class `BadParameter` by name (no file known)",
      "click",
      [await gcall(c, "lsp_workspace_symbol", { query: "BadParameter" })],
      [step(rg(clickDir, "(class|def) BadParameter", "src"))],
    );
  } finally {
    c.close();
  }
}

/** Python rename on the small fixture; the baseline is the same rg + Read + Edit flow as task 5. */
async function pythonFixture() {
  const dir = copyFixture("python");
  const c = await startClient(dir, "node", pyEnv);
  try {
    const [rgCall, rgOut] = rg(dir, "apply_discount", ".", ["--glob", "*.py"]);
    const files = [...new Set(rgOut.split("\n").map((l) => l.split(":")[0] as string))];
    const base: Step[] = [{ call: rgCall, output: rgOut }];
    for (const f of files) base.push(step(read(dir, f, 1)));
    for (const f of files)
      base.push({
        call: editCall(f, "apply_discount", "discounted"),
        output: "The file has been updated.",
      });
    record(
      26,
      "rename `apply_discount` to `discounted` across 3 files",
      "python",
      [
        await gcall(c, "lsp_rename", {
          file: "shop/pricing.py",
          line: lineOf(dir, "shop/pricing.py", /^def apply_discount/),
          symbol: "apply_discount",
          newName: "discounted",
        }),
      ],
      base,
    );
  } finally {
    c.close();
  }
}

const HONO_SHA = "717dc17cb80bff270ddc557614fe3c3e1b916a1f";
const CLICK_SHA = "08b803cf32ceb2ae6a772c62d5da42757a897d44";
await fixtures();
if (existsSync(join(honoDir, "node_modules"))) {
  const head = execFileSync("git", ["-C", honoDir, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (head !== HONO_SHA) throw new Error(`hono clone is at ${head}, expected ${HONO_SHA}`);
  await hono();
} else console.error("hono clone missing: tasks 6-10 and 12-13 skipped (see spikes/README.md)");

if (existsSync(join(clickDir, "pyproject.toml"))) {
  const head = execFileSync("git", ["-C", clickDir, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (head !== CLICK_SHA) throw new Error(`click clone is at ${head}, expected ${CLICK_SHA}`);
  await click();
} else console.error("click clone missing: tasks 18-25 skipped (see spikes/README.md)");
await pythonFixture();

results.sort((a, b) => a.id - b.id);
function summarize() {
  const pick = (max: number) => results.filter((r) => r.id <= max);
  const f = (rs: Result[], key: "grootTokens" | "grootSnippetsTokens") => {
    const g = rs.reduce((n, r) => n + r[key], 0) + schemaTokens;
    const b = rs.reduce((n, r) => n + r.baselineTokens, 0);
    return { groot: g, baseline: b, ratio: Number((b / g).toFixed(2)) };
  };
  return {
    tasks1to11: f(pick(11), "grootTokens"),
    tasks1to11LikeForLike: f(pick(11), "grootSnippetsTokens"),
    all: f(results, "grootTokens"),
    allLikeForLike: f(results, "grootSnippetsTokens"),
  };
}

const out = {
  tokenizer: "gpt-tokenizer o200k_base (proxy, not Claude's tokenizer)",
  honoSha: HONO_SHA,
  clickSha: CLICK_SHA,
  // Paid once per session by groot, not per task. Not in the per-task counts.
  schemaTokens,
  schemaBudget: SCHEMA_BUDGET,
  totals: {
    groot: results.reduce((n, r) => n + r.grootTokens, 0),
    baseline: results.reduce((n, r) => n + r.baselineTokens, 0),
    grootSnippets: results.reduce((n, r) => n + r.grootSnippetsTokens, 0),
  },
  // C7 "overall ratio", with the schema paid once, in the current form and like for like (snippets form).
  summary: summarize(),
  results,
};
writeFileSync(join(repoRoot, "bench/results/tokens.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log("| # | task | repo | groot | baseline | ratio |\n|---|---|---|---|---|---|");
for (const r of results)
  console.log(
    `| ${r.id} | ${r.task} | ${r.repo} | ${r.grootTokens} | ${r.baselineTokens} | ${r.ratio}x |`,
  );
console.log(
  `totals: groot ${out.totals.groot}, baseline ${out.totals.baseline}; tool schema once per session: ${schemaTokens}`,
);
console.log("with the schema once (groot, baseline, ratio):", JSON.stringify(out.summary));
console.log(`tool schema: ${schemaTokens} / ${SCHEMA_BUDGET} tokens`);
if (schemaTokens > SCHEMA_BUDGET) {
  console.error("tool schema is over the budget");
  process.exit(1);
}
