import { afterEach, expect, test } from "bun:test";
import { createToolCore } from "../../src/core/tool-core";
import type { EngineSetup } from "../../src/providers/types";
import { allTools } from "../../src/tools";
import { makeEnv } from "../fake-lsp/helpers";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const URI = "lib://contents/java.base/java.util/List.class?=abc";

function setup(hook: EngineSetup["externalSource"] | undefined) {
  const env = makeEnv(
    { definitionUri: URI, diagnosticsMs: 0 },
    { quietMs: 50, wrapSetup: (s) => (hook ? { ...s, externalSource: hook } : s) },
  );
  cleanups.push(() => env.cleanup());
  env.file("a.fake", "List xs;\n");
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: allTools,
  });
  cleanups.push(() => core.dispose());
  return (tool: string, args: Record<string, unknown>) => core.run(tool, args, { root: env.root });
}

const at = { file: "a.fake", line: 1, symbol: "List" };

test("a library target is shown with the engine's label and source line", async () => {
  const asked: string[] = [];
  const run = setup(async (uri, request) => {
    asked.push(uri);
    expect(typeof request).toBe("function");
    return {
      label: "java.base/java.util/List.class",
      text: "package java.util;\n\nimport x;\npublic interface List<E> {\n}\n",
    };
  });
  const r = await run("lsp_definition", at);
  expect(r.text).toBe("List → java.base/java.util/List.class:4:5\n  public interface List<E> {");
  expect(asked).toEqual([URI]);
  const brief = await run("symbol_brief", at);
  expect(brief.text).toContain("java.base/java.util/List.class:4:5");
}, 20_000);

test("without the hook the URI is shown as is, with no source line", async () => {
  const r = await setup(undefined)("lsp_definition", at);
  expect(r.text).toBe(`List → ${URI}:4:5`);
}, 20_000);

test("a failing hook falls back to the URI", async () => {
  const r = await setup(async () => {
    throw new Error("no class file");
  })("lsp_definition", at);
  expect(r.text).toBe(`List → ${URI}:4:5`);
}, 20_000);
