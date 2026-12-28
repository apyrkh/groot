// Another process edits a file while `rename` or `mv` runs: nothing is written, whoever read the
// file (groot early in the command, groot after the edit was computed, or the server itself).
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { writtenMeanwhile } from "../../src/tools/common";
import { copyFixture } from "../fixture-helpers";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** When the edit of the other process comes: before a request is sent, or at the nth stat of a file. */
type When = { sent: string } | { stat: string; nth: number };

const OPS = {
  rename: {
    request: "textDocument/rename",
    tool: "lsp_rename",
    single: { file: "src/math.ts", line: 1, symbol: "add", newName: "plus" },
    monorepo: {
      file: "packages/core/src/index.ts",
      line: 1,
      symbol: "computeTotal",
      newName: "sumAll",
    },
  },
  move: {
    request: "workspace/willRenameFiles",
    tool: "lsp_move_file",
    single: { file: "src/math.ts", newPath: "src/lib/math.ts" },
    monorepo: { file: "packages/core/src/index.ts", newPath: "packages/core/src/total.ts" },
  },
} as const;

async function race(
  engine: "tsgo" | "ts-ls",
  op: keyof typeof OPS,
  name: "single" | "monorepo",
  rel: string,
  when: When,
  edit: (path: string) => void,
) {
  const fx = copyFixture(name, { ts7: engine === "tsgo" });
  cleanups.push(() => fx.cleanup());
  const path = join(fx.dir, rel);
  const real = detectRuntime();
  let edited = false;
  const hook = () => {
    if (edited) return;
    edited = true;
    edit(path);
  };
  let stats = 0;
  const runtime: Runtime = {
    ...real,
    writeStderr: () => {},
    stat: (p) => {
      if ("stat" in when && p === path && ++stats === when.nth) hook();
      return real.stat(p);
    },
    spawn: (...a) => {
      const proc = real.spawn(...a);
      const write = proc.write.bind(proc);
      proc.write = (bytes) => {
        if ("sent" in when && new TextDecoder().decode(bytes).includes(`"${when.sent}"`)) hook();
        return write(bytes);
      };
      return proc;
    },
  };
  const logger = createLogger(runtime, "error");
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger, engine })],
    tools: allTools,
  });
  cleanups.push(() => core.dispose());
  const files = (
    name === "single"
      ? ["src/math.ts", "src/index.ts", "src/other.ts"]
      : ["core/src/index.ts", "app-a/src/index.ts", "app-b/src/index.ts"].map(
          (f) => `packages/${f}`,
        )
  ).filter((f) => f !== rel);
  const read = () => files.map((f) => readFileSync(join(fx.dir, f), "utf8"));
  const before = read();
  const result = await core.run(OPS[op].tool, OPS[op][name], { root: fx.dir });
  expect(edited).toBe(true);
  expect(read()).toEqual(before);
  const target = OPS[op][name];
  if ("newPath" in target) expect(existsSync(join(fx.dir, target.newPath))).toBe(false);
  return { result, now: readFileSync(path, "utf8") };
}

const addLine = (path: string) => writeFileSync(path, `// new\n${readFileSync(path, "utf8")}`);
const quietly = (path: string, change: (text: string) => string) => {
  const { atime, mtime } = statSync(path);
  writeFileSync(path, change(readFileSync(path, "utf8")));
  utimesSync(path, atime, mtime);
};
/** Same size and same mtime, as `cp -p` can leave it. */
const swapQuietly = (path: string) => quietly(path, (t) => t.replace("next = ", "neXt = "));
/** Also moves the import by one column. */
const shiftQuietly = (path: string) =>
  quietly(path, (t) => t.replace("import {", "import  {").replace(";\n", "\n"));

test("only a change time between the start of the server and now is a write meanwhile", () => {
  const startedAt = Date.now() - 1000;
  const at = (ms: number) => writtenMeanwhile({ startedAt }, startedAt + ms);
  expect([at(-1), at(0.9), at(1), at(500)]).toEqual([false, false, true, true]);
  // A disk with a clock of its own: a refusal would last until the time has passed.
  expect(at(3_600_000)).toBe(false);
});

for (const engine of ["tsgo", "ts-ls"] as const)
  for (const op of ["rename", "move"] as const)
    describe(`${op} (${engine}) and an edit of another process`, () => {
      test("a file that groot read early, edited before the server is asked", async () => {
        const rel = "packages/app-a/src/index.ts";
        const { result, now } = await race(
          engine,
          op,
          "monorepo",
          rel,
          { sent: OPS[op].request },
          addLine,
        );
        expect(result).toEqual({
          text: `${op} aborted, nothing written: ${rel} changed on disk after the edit was computed (run the command again)`,
          isError: true,
        });
        expect(now).toStartWith("// new\nimport { computeTotal }");
      });

      test("a file that the server read itself, edited before groot reads it", async () => {
        const rel = "src/other.ts";
        const { result, now } = await race(
          engine,
          op,
          "single",
          rel,
          { stat: rel, nth: 1 },
          addLine,
        );
        expect(result).toEqual({
          text: `${op} aborted, nothing written: ${rel} changed while the edit was computed (run the command again)`,
          isError: true,
        });
        expect(now).toStartWith("// new\nimport { add, ZERO }");
      });

      test("a file that the server read itself, edited before groot reads it, with its old time and size", async () => {
        const rel = "src/other.ts";
        const { result, now } = await race(
          engine,
          op,
          "single",
          rel,
          { stat: rel, nth: 1 },
          shiftQuietly,
        );
        expect(result).toEqual({
          text: `${op} aborted, nothing written: ${rel} changed while the edit was computed (run the command again)`,
          isError: true,
        });
        expect(now).toStartWith("import  { add, ZERO } from");
      });

      test("a file that the server read itself, edited after groot read it, with its old time and size", async () => {
        const rel = "src/other.ts";
        const { result, now } = await race(
          engine,
          op,
          "single",
          rel,
          { stat: rel, nth: 2 },
          swapQuietly,
        );
        expect(result).toEqual({
          text: `${op} aborted, nothing written: ${rel} changed on disk after the edit was computed (run the command again)`,
          isError: true,
        });
        expect(now).toContain("neXt = add(");
      });
    });
