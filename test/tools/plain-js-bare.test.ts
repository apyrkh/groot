// Plain JavaScript with no tsconfig.json and no jsconfig.json, on both TS engines: the server
// sees only open files (and what they import), so groot opens the files that use the name.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";

setDefaultTimeout(realProcessTimeoutMs);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterAll(async () => {
  for (const c of cleanups.reverse()) await c();
});

/** A fresh fixture copy and core per test: no file is open before the call. */
function setup(engine: "tsgo" | "ts-ls") {
  const fx = copyFixture("plain-js-bare", { git: true });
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
  const sh = (...argv: string[]) =>
    runShell(
      {
        core,
        cwd: fx.dir,
        version: "0.0.0",
        exists: (p) => runtime.exists(p),
        readText: (p) => runtime.readFile(p).catch(() => undefined),
        realpath: (p) => runtime.realpath(p).catch(() => p),
      },
      argv,
    );
  const read = (rel: string) => readFileSync(join(fx.dir, rel), "utf8");
  return { fx, call, sh, read };
}

const USERS = ["src/app.js", "src/other.mjs", "src/ui/link.jsx"];

for (const engine of ["tsgo", "ts-ls"] as const) {
  describe(`plain JS without a config (${engine})`, () => {
    test("references from the declaration find every importing file", async () => {
      const { fx, call } = setup(engine);
      const res = await call("lsp_references", {
        file: join(fx.dir, "src/path.js"),
        line: 1,
        symbol: "joinPath",
      });
      expect(res.isError).toBeFalsy();
      for (const f of USERS) expect(res.text).toContain(f);
      expect(res.text).not.toContain("not searched");
    });

    // From the `require` side: TypeScript itself (with a jsconfig.json too) does not follow
    // `module.exports = { addUp }` from the function to the destructured requires.
    test("references of a CommonJS export find the other require", async () => {
      const { fx, call } = setup(engine);
      const res = await call("lsp_references", {
        file: join(fx.dir, "src/cjs/total.cjs"),
        line: 1,
        symbol: "addUp",
      });
      expect(res.isError).toBeFalsy();
      expect(res.text).toContain("src/cjs/math.cjs");
      expect(res.text).toContain("src/cjs/report.cjs");
    });

    test("rename edits every importing file and leaves no mention", async () => {
      const { fx, call, read } = setup(engine);
      const res = await call("lsp_rename", {
        file: join(fx.dir, "src/path.js"),
        line: 1,
        symbol: "joinPath",
        newName: "joinParts",
      });
      expect(res.isError).toBeFalsy();
      for (const f of ["src/path.js", ...USERS]) {
        expect(read(f)).toContain("joinParts");
        expect(read(f)).not.toContain("joinPath");
      }
    });

    test("name-only lookup finds a declaration in a file nothing imports", async () => {
      const { sh } = setup(engine);
      const out = await sh("def", "lonelyName", "--no-body");
      expect(out.stderr).toBe("");
      expect(out.code).toBe(0);
      expect(out.stdout).toContain("src/lonely.js:1");
    });

    test("name-only refs and rename by the shell", async () => {
      const { sh, read } = setup(engine);
      const refs = await sh("refs", "joinPath");
      expect(refs.code).toBe(0);
      for (const f of USERS) expect(refs.stdout).toContain(f);
      const ren = await sh("rename", "joinPath", "joinParts");
      expect(ren.stderr).toBe("");
      expect(ren.code).toBe(0);
      for (const f of ["src/path.js", ...USERS]) expect(read(f)).not.toContain("joinPath");
    });
  });
}
