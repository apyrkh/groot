// tsgo as the default on TS 6 workspaces (the fixtures have no TypeScript of their own, so tsgo
// runs from the bundled TypeScript 7): navigation through tsgo, diagnostics through a second
// ts-ls server, the config guard, and `GROOT_TS_ENGINE=ts-ls` as the way back.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(engine?: string) {
  const fx = copyFixture("single");
  const logs: string[] = [];
  const runtime: Runtime = {
    ...detectRuntime(),
    writeStderr: (t) => void logs.push(t),
    // `bun run` puts the repo's own TS 7 `tsc` on PATH; the bundled one is under test here.
    which: async () => undefined,
  };
  const logger = createLogger(runtime, "info");
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger, engine })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: fx.dir });
  /** The server lines of `groot_status`, without the root (a temp dir). */
  const servers = async () =>
    (await call("groot_status", {})).text
      .split("\n")
      .filter((l) => l.startsWith("ts  "))
      .map(
        (l) =>
          l
            .replace(/^ts {2}\S+ {2}/, "")
            .replace(/ · \d+(\.\d)? (MB|GB)/, "")
            .split(" · idle")[0],
      );
  const warnings = () => logs.filter((l) => l.includes("] warn:") || l.includes("] error:"));
  return { fx, call, servers, logs, warnings };
}

const BAD = `export const n: number = "x";\nexport function f() {\n  const unused = 1;\n  return missing;\n}\n`;

describe("tsgo by default on a TS 6 workspace", () => {
  test("navigation through tsgo; diagnostics through a ts-ls server started on the first call", async () => {
    const { fx, call, servers, warnings } = setup();
    const refs = await call("lsp_references", { file: "src/math.ts", line: 1, symbol: "add" });
    expect(refs.isError).toBeUndefined();
    expectGolden("tsgo-single-references", refs.text);
    expect(await servers()).toEqual([
      expect.stringMatching(/^tsgo · TS 7\.\d+\.\d+ \(bundled\) · ready · \d+ open$/),
    ]);
    writeFileSync(join(fx.dir, "src/bad.ts"), BAD);
    const diag = await call("lsp_diagnostics", { files: ["src/bad.ts"] });
    // The ts-ls answer, byte for byte: TS 6 decides what is an error.
    expectGolden("diag-single-errors", diag.text);
    expect(await servers()).toEqual([
      expect.stringMatching(/^tsgo · TS 7\.\d+\.\d+ \(bundled\) · ready/),
      expect.stringMatching(
        /^typescript-language-server · diagnostics · TS 6\.\d+\.\d+ \(bundled\) · ready · 1 open$/,
      ),
    ]);
    expect(warnings()).toEqual([]);
  }, 60_000);

  test("the new errors of a rename come from the ts-ls server, as with GROOT_TS_ENGINE=ts-ls", async () => {
    const { call, servers, warnings } = setup();
    const r = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "ZERO",
    });
    const block = (t: string) => t.slice(t.indexOf("new errors in the changed files"));
    const tsLs = readFileSync(join(import.meta.dir, "golden/rename-new-errors.txt"), "utf8");
    expect(`${block(r.text)}\n`).toBe(block(tsLs));
    expect(await servers()).toEqual([
      expect.stringMatching(/^tsgo · TS 7\.\d+\.\d+ \(bundled\) · ready/),
      expect.stringMatching(
        /^typescript-language-server · diagnostics · TS 6\.\d+\.\d+ \(bundled\) · \w+/,
      ),
    ]);
    expect(warnings()).toEqual([]);
  }, 60_000);

  test("GROOT_TS_ENGINE=ts-ls: one ts-ls server answers everything", async () => {
    const { fx, call, servers } = setup("ts-ls");
    writeFileSync(join(fx.dir, "src/bad.ts"), BAD);
    await call("lsp_references", { file: "src/math.ts", line: 1, symbol: "add" });
    expectGolden(
      "diag-single-errors",
      (await call("lsp_diagnostics", { files: ["src/bad.ts"] })).text,
    );
    const lines = await servers();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith("typescript-language-server · TS 6.");
  }, 60_000);
});

describe("config guard", () => {
  test("a TS 6 config with baseUrl (removed in TS 7): ts-ls serves the root from the first call", async () => {
    const { fx, call, servers, warnings } = setup();
    writeFileSync(
      join(fx.dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: "./src",
          ignoreDeprecations: "6.0",
          strict: true,
          module: "esnext",
          moduleResolution: "bundler",
          target: "es2022",
          types: [],
        },
        include: ["src"],
      }),
    );
    writeFileSync(
      join(fx.dir, "src/a.ts"),
      `import { add } from "math";\nexport const a = add(1, 2);\n`,
    );
    const refs = await call("lsp_references", { file: "src/math.ts", line: 1, symbol: "add" });
    // The bare import through baseUrl counts (tsgo found no use there in S9).
    expect(refs.text).toContain("src/a.ts");
    const lines = await servers();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith("typescript-language-server · ");
    const w = warnings();
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("tsgo could not start: tsconfig.json: TS5102");
    expect(w[0]).toContain("using typescript-language-server");
  }, 60_000);
});
