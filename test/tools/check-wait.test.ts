// `groot check` when the type check of a file gives no answer within the wait.
import { afterEach, expect, test } from "bun:test";
import { createToolCore } from "../../src/core/tool-core";
import { allTools } from "../../src/tools";
import { makeEnv, waitFor } from "../fake-lsp/helpers";
import { WatchedClock } from "../lsp/fake-clock";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

test("no diagnostics within 30 s: the file says the check did not finish, never clean", async () => {
  // The fake server publishes nothing for the file. The wait is held until the test ends it.
  const env = makeEnv({}, { quietMs: 50, capMs: 300 });
  cleanups.push(() => env.cleanup());
  env.file("fake.root", "");
  env.file("a.fake", "ERR\n");
  const clock = new WatchedClock(30_000, true);
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: allTools,
    clock,
  });
  cleanups.push(() => core.dispose());
  const answer = core.run("lsp_diagnostics", { files: ["a.fake"] }, { root: env.root });
  // The start of the server has a limit of 30 s too, cleared when it answered.
  await waitFor(() => clock.started === 2 && clock.pending === 1, 30_000, "the wait for the check");
  clock.fire();
  const r = await answer;
  expect(r.isError).toBeUndefined();
  expect(r.text).toMatch(
    /^a\.fake — not finished\n\(the type check did not finish in \d+ s; errors may be missing\)/,
  );
  expect(r.text).not.toContain("clean");
});
