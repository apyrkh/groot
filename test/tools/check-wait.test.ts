// `groot check` when the type check of a file gives no answer within the wait.
import { afterEach, expect, test } from "bun:test";
import { createToolCore, ONE_SHOT_CHECK_MS } from "../../src/core/tool-core";
import { DIAGNOSTICS_CAP_MS } from "../../src/lsp/diagnostics";
import { allTools } from "../../src/tools";
import { makeEnv } from "../fake-lsp/helpers";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

test("no diagnostics within the wait: the file says the check did not finish, never clean", async () => {
  // The fake server publishes nothing for the file.
  const env = makeEnv({}, { quietMs: 50 });
  cleanups.push(() => env.cleanup());
  env.file("fake.root", "");
  env.file("a.fake", "ERR\n");
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: allTools,
    timeouts: { diagCapMs: 300 },
  });
  cleanups.push(() => core.dispose());
  const r = await core.run("lsp_diagnostics", { files: ["a.fake"] }, { root: env.root });
  expect(r.isError).toBeUndefined();
  expect(r.text).toStartWith(
    "a.fake — not finished\n(the type check did not finish in 0 s; errors may be missing)",
  );
  expect(r.text).not.toContain("clean");
});

test("a one-shot process waits longer for a check than the server that stays alive", () => {
  expect(ONE_SHOT_CHECK_MS).toBe(30_000);
  expect(DIAGNOSTICS_CAP_MS).toBe(5000);
});
