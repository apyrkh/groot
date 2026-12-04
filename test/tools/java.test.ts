// Real jdtls on the Maven fixture. Runs only with GROOT_TEST_JAVA=1 (needs jdtls, a JDK 25+ and
// python3); CI runs it in the `java` job. Every JVM it starts is stopped in afterAll.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createToolCore, type ToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createJavaProvider } from "../../src/providers/java";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

const enabled = process.env.GROOT_TEST_JAVA === "1";

const cache = enabled ? mkdtempSync(join(tmpdir(), "groot-jdtls-cache-")) : "";
const base = detectRuntime();
const runtime: Runtime = {
  ...base,
  writeStderr: () => {},
  getEnv: (name) => (name === "XDG_CACHE_HOME" ? cache : base.getEnv(name)),
};
const logger = createLogger(runtime, "error");

let fx: { dir: string; cleanup(): void };
let core: ToolCore;

const call = (tool: string, args: Record<string, unknown>) =>
  core.run(tool, args, { root: fx.dir });

async function golden(name: string, tool: string, args: Record<string, unknown>, isError = false) {
  const res = await call(tool, args);
  expect(Boolean(res.isError)).toBe(isError);
  // No absolute path in any answer (jdtls hovers link the source with one; the engine cleans it).
  expect(res.text).not.toContain(fx.dir);
  // The errors line of an edit depends on how fast jdtls publishes (the check has a time cap),
  // so it is checked apart from the golden.
  const lines = res.text.split("\n");
  const last = lines.at(-1) ?? "";
  if (/^(no new errors in|new errors not checked: )/.test(last)) lines.pop();
  expectGolden(`java-${name}`, lines.join("\n"));
  return res.text;
}

/** JVMs that use this test's cache folder (jdtls runs with `-data` under it). */
const jvms = () => spawnSync("pgrep", ["-f", cache], { encoding: "utf8" }).stdout.trim();

const MAIN = "app/src/main/java/demo/app/Main.java";

describe.skipIf(!enabled)("Java fixture (jdtls)", () => {
  beforeAll(async () => {
    fx = copyFixture("java");
    core = createToolCore({
      runtime,
      logger,
      providers: [
        createJavaProvider({
          logger,
          serverPath: runtime.getEnv("GROOT_JDTLS_PATH"),
          javaHome: runtime.getEnv("GROOT_JAVA_HOME"),
        }),
      ],
      tools: allTools,
    });
    // The first import: repeat until the answer is not "importing" (cold CI imports take long).
    for (let i = 0; i < 20; i++) {
      const r = await call("lsp_hover", { file: MAIN, line: 8, symbol: "total" });
      if (!/is importing the project/.test(r.text)) break;
    }
  }, 600_000);

  afterAll(async () => {
    await core?.dispose();
    const left = jvms();
    fx?.cleanup();
    rmSync(cache, { recursive: true, force: true });
    expect(left).toBe("");
  }, 60_000);

  test("status: a ready jdtls server", async () => {
    const res = await call("groot_status", {});
    const line = res.text.split("\n")[1] ?? "";
    expect(line).toMatch(
      /^java {2}\S+ {2}jdtls · (PATH|override) · ready · .* · \d+ open · idle \d+s$/,
    );
  });

  test("definition, type, implementation, hover", async () => {
    await golden("definition", "lsp_definition", { file: MAIN, line: 9, symbol: "Shape" });
    await golden("definition-type", "lsp_definition", {
      file: MAIN,
      line: 10,
      symbol: "s",
      kind: "type",
    });
    await golden("definition-impl", "lsp_definition", {
      file: "core/src/main/java/demo/core/Shape.java",
      line: 6,
      symbol: "area",
      kind: "implementation",
    });
    await golden("hover", "lsp_hover", { file: MAIN, line: 8, symbol: "total" });
  }, 120_000);

  test("library definition: label and source line", async () => {
    // No golden: the line depends on the JDK version.
    const { text } = await call("lsp_definition", { file: MAIN, line: 8, symbol: "List" });
    expect(text).toMatch(
      /^List → java\.base\/java\.util\/List\.(class|java):\d+:\d+\n {2}public interface List<E>/,
    );
  }, 120_000);

  test("references across modules, outline, symbol_brief, workspace symbol", async () => {
    await golden("references", "lsp_references", {
      file: "core/src/main/java/demo/core/Shape.java",
      line: 4,
      symbol: "Shape",
    });
    await golden("outline", "outline", { file: "core/src/main/java/demo/core/Base.java" });
    await golden("brief", "symbol_brief", {
      file: "core/src/main/java/demo/core/Base.java",
      line: 4,
      symbol: "Base",
    });
    await golden("workspace-symbol", "lsp_workspace_symbol", { query: "Circle" });
  }, 120_000);

  test("diagnostics", async () => {
    await golden("diagnostics", "lsp_diagnostics", {
      files: ["app/src/main/java/demo/app/Broken.java", MAIN],
    });
  }, 120_000);

  test("a new file written to disk is found by references", async () => {
    writeFileSync(
      join(fx.dir, "app/src/main/java/demo/app/Triangle.java"),
      "package demo.app;\n\nimport demo.core.Shape;\n\nclass Triangle {\n  Shape inner;\n}\n",
    );
    // The disk scan before a call is skipped within 2 s of the last one. jdtls applies file
    // events in a job of its own: a call right after the event may still miss the file.
    let text = "";
    for (let i = 0; i < 5 && !text.includes("Triangle.java"); i++) {
      await new Promise((r) => setTimeout(r, 2100));
      const res = await call("lsp_references", {
        file: "core/src/main/java/demo/core/Shape.java",
        line: 4,
        symbol: "Shape",
      });
      text = res.text;
    }
    expect(text).toContain("app/src/main/java/demo/app/Triangle.java");
  }, 120_000);

  test("lsp_move_file: dry run into a new folder refused; a move and a move back update package and imports", async () => {
    const from = "core/src/main/java/demo/core/Base.java";
    const newPath = "core/src/main/java/demo/core/model/Base.java";
    const touched = [MAIN, "app/src/main/java/demo/app/Circle.java", from];
    const before = touched.map((f) => readFileSync(join(fx.dir, f), "utf8"));
    await golden(
      "move-dry-new-folder",
      "lsp_move_file",
      { file: from, newPath, dryRun: true },
      true,
    );
    await golden("move-new-folder", "lsp_move_file", { file: from, newPath });
    expect(readFileSync(join(fx.dir, newPath), "utf8")).toContain("package demo.core.model;");
    expect(readFileSync(join(fx.dir, MAIN), "utf8")).toContain("import demo.core.model.Base;");
    // Back, so the later tests see the fixture as it was. If jdtls is still behind the first
    // move, groot refuses (no edit, but imports name the old path) and a retry works.
    let back = await call("lsp_move_file", { file: newPath, newPath: from });
    for (let i = 0; i < 20 && back.isError; i++) {
      expect(back.text).toStartWith("move not done, nothing written");
      await new Promise((r) => setTimeout(r, 500));
      back = await call("lsp_move_file", { file: newPath, newPath: from });
    }
    expect(back.text).toStartWith("Moved core/src/main/java/demo/core/model/Base.java");
    expect(readFileSync(join(fx.dir, MAIN), "utf8")).toContain("import demo.core.Base;");
    // jdtls places a moved import by its own order, so the bytes may differ: restore them.
    touched.forEach((f, i) => {
      if (readFileSync(join(fx.dir, f), "utf8") !== before[i]) {
        writeFileSync(join(fx.dir, f), before[i] as string);
      }
    });
    expect(readFileSync(join(fx.dir, MAIN), "utf8")).toContain("import demo.core.Base;");
  }, 120_000);

  test("public class rename moves the file and edits every use; no Eclipse files", async () => {
    const args = {
      file: "core/src/main/java/demo/core/Base.java",
      line: 4,
      symbol: "Base",
      newName: "Root",
    };
    await golden("rename-dry", "lsp_rename", { ...args, dryRun: true });
    await golden("rename", "lsp_rename", args);
    const core = join(fx.dir, "core/src/main/java/demo/core");
    expect(existsSync(join(core, "Base.java"))).toBe(false);
    expect(readFileSync(join(core, "Root.java"), "utf8")).toContain("public abstract class Root");
    expect(readFileSync(join(fx.dir, MAIN), "utf8")).toContain("instanceof Root");
    const refs = await call("lsp_references", {
      file: "core/src/main/java/demo/core/Root.java",
      line: 4,
      symbol: "Root",
    });
    expect(refs.text).toContain("app/src/main/java/demo/app/Circle.java");
    for (const dir of [".", "core", "app"]) {
      for (const f of [".project", ".classpath", ".settings"]) {
        expect(existsSync(join(fx.dir, dir, f))).toBe(false);
      }
    }
  }, 120_000);

  test("a bad new name is refused", async () => {
    const res = await call("lsp_rename", {
      file: "app/src/main/java/demo/app/Square.java",
      line: 5,
      symbol: "Square",
      newName: "class",
    });
    expect(res).toEqual({
      text: 'bad argument "newName": "class" is a reserved word',
      isError: true,
    });
  }, 60_000);

  test("lsp_fix_imports: not supported for Java, nothing written", async () => {
    const before = readFileSync(join(fx.dir, MAIN), "utf8");
    await golden("fix-imports", "lsp_fix_imports", { files: [MAIN] });
    expect(readFileSync(join(fx.dir, MAIN), "utf8")).toBe(before);
  }, 60_000);
});
