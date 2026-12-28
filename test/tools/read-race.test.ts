// Another process edits or deletes a file while a reading command runs: the answer never lists the
// uses of another symbol, and one deleted file does not cost the whole answer.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Runs a tool on a fixture; `edit` runs once, right before the first `method` request is sent. */
async function race(
  engine: "tsgo" | "ts-ls",
  fixture: "single" | "monorepo",
  method: string,
  edit: (dir: string) => void,
  tool: string,
  args: Record<string, unknown>,
  /** Put before the text of the asked file. */
  mark = "",
) {
  const fx = copyFixture(fixture, { ts7: engine === "tsgo" });
  if (mark) prepend(String(args.file), mark)(fx.dir);
  cleanups.push(() => fx.cleanup());
  const real = detectRuntime();
  let edited = false;
  /** Requests of that method. */
  let asked = 0;
  const runtime: Runtime = {
    ...real,
    writeStderr: () => {},
    spawn: (...a) => {
      const proc = real.spawn(...a);
      const write = proc.write.bind(proc);
      proc.write = (bytes) => {
        if (new TextDecoder().decode(bytes).includes(`"${method}"`)) {
          asked++;
          if (!edited) edit(fx.dir);
          edited = true;
        }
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
  const result = await core.run(tool, args, { root: fx.dir });
  expect(edited).toBe(true);
  return { ...result, asked };
}

const REFERENCES = "textDocument/references";
const prepend = (rel: string, lines: string) => (dir: string) => {
  const path = join(dir, rel);
  writeFileSync(path, lines + readFileSync(path, "utf8"));
};
const TOTAL = { file: "packages/core/src/index.ts", line: 1, symbol: "computeTotal" };

for (const engine of ["tsgo", "ts-ls"] as const)
  describe(`a read (${engine}) and a change by another process`, () => {
    for (const [tool, method] of [
      ["lsp_references", REFERENCES],
      ["symbol_brief", REFERENCES],
    ] as const)
      test(`${tool}: the asked file gets a line at the top`, async () => {
        const result = await race(
          engine,
          "single",
          method,
          prepend("src/index.ts", "// new\n"),
          tool,
          { file: "src/index.ts", line: 3, symbol: "add" },
        );
        expect(result).toMatchObject({
          text: "src/index.ts changed while the command ran (run the command again)",
          isError: true,
        });
      });

    test("the asked file changes below the asked line: still an answer", async () => {
      const edit = (dir: string) => writeFileSync(join(dir, "src/index.ts"), "\n", { flag: "a" });
      const result = await race(engine, "single", REFERENCES, edit, "lsp_references", {
        file: "src/index.ts",
        line: 3,
        symbol: "add",
      });
      expect(result.text).toStartWith("add: 4 refs in 2 files\n");
    });

    test("a byte order mark in an open file is no change", async () => {
      const args = { file: "src/index.ts", line: 3, symbol: "add" };
      const plain = await race(engine, "single", REFERENCES, () => {}, "lsp_references", args);
      const marked = await race(
        engine,
        "single",
        REFERENCES,
        () => {},
        "lsp_references",
        args,
        "\uFEFF",
      );
      expect(marked).toEqual(plain);
    });

    test("a file that groot opened is deleted: the other files are listed", async () => {
      const gone = "packages/app-a/src/index.ts";
      const remove = (dir: string) => rmSync(join(dir, gone));
      const result = await race(engine, "monorepo", REFERENCES, remove, "lsp_references", TOTAL);
      expect(result.isError).toBeUndefined();
      expect(result.text).toContain("packages/app-b/src/index.ts");
    });

    test("refs --tests: an open test file gets lines at the top", async () => {
      const rel = "packages/app-b/src/index.test.ts";
      const args = { ...TOTAL, tests: true };
      const before = await race(engine, "monorepo", REFERENCES, () => {}, "lsp_references", args);
      const after = await race(
        engine,
        "monorepo",
        REFERENCES,
        prepend(rel, "// new\n".repeat(20)),
        "lsp_references",
        args,
      );
      const shifted = before.text.replace(/\b(\d+)(?=[-:]\d)|(?<=\d-)(\d+)/g, (n) => `${+n + 20}`);
      expect(before.text).toContain(rel);
      expect(after.text).toBe(shifted);
    });
  });
