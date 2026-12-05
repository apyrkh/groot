import { afterEach, expect, test } from "bun:test";
import { createToolCore } from "../../src/core/tool-core";
import { allTools } from "../../src/tools";
import { makeEnv } from "../fake-lsp/helpers";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const URI = "lib://contents/std/List.class?=abc";

test("a target that is not a file: URI is shown as the URI, with no source line", async () => {
  const env = makeEnv({ definitionUri: URI, diagnosticsMs: 0 }, { quietMs: 50 });
  cleanups.push(() => env.cleanup());
  env.file("a.fake", "List xs;\n");
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: allTools,
  });
  cleanups.push(() => core.dispose());
  const r = await core.run(
    "lsp_definition",
    { file: "a.fake", line: 1, symbol: "List" },
    { root: env.root },
  );
  expect(r.text).toBe(`List → ${URI}:4:5`);
}, 20_000);
