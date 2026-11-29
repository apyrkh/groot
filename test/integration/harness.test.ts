import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyFixture } from "../fixture-helpers";
import { root, runtimesUnderTest } from "../helpers";

const out = join(root, ".test-build", "harness.mjs");
const fx = copyFixture("single");
const fx7 = copyFixture("single", { ts7: true });

beforeAll(() => {
  const res = spawnSync(
    "bun",
    ["build", "test/integration/harness.ts", "--target", "node", "--outfile", out],
    { cwd: root, encoding: "utf8" },
  );
  if (res.status !== 0) throw new Error(`harness build failed: ${res.stderr}`);
  writeFileSync(join(fx.dir, "harness.fake"), "fake file\n");
});
afterAll(() => {
  fx.cleanup();
  fx7.cleanup();
});

const CASES = ["start", "readiness", "sync", "restart", "exit"].flatMap((c) => [
  `fake:${c}`,
  `ts-ls:${c}`,
  `tsgo:${c}`,
]);

for (const runtime of runtimesUnderTest()) {
  describe(`lifecycle harness on ${runtime}`, () => {
    test("start, readiness, sync, restart and exit pass against the fake server, ts-ls and tsgo", () => {
      const res = spawnSync(runtime, [out], {
        cwd: root,
        encoding: "utf8",
        timeout: 90_000,
        env: {
          ...process.env,
          GROOT_HARNESS_FAKE_SERVER: join(root, "test/fake-lsp/server.ts"),
          GROOT_HARNESS_FIXTURE: fx.dir,
          GROOT_HARNESS_FIXTURE_TS7: fx7.dir,
        },
      });
      const lines = res.stdout
        .trim()
        .split("\n")
        .filter(Boolean)
        .map(
          (l) => JSON.parse(l) as { runtime: string; case: string; ok: boolean; detail?: string },
        );
      const failed = lines.filter((l) => !l.ok);
      expect(failed).toEqual([]);
      expect(lines.map((l) => l.case).sort()).toEqual([...CASES].sort());
      expect(lines.every((l) => l.runtime === runtime)).toBe(true);
      expect(res.status).toBe(0);
    }, 100_000);
  });
}
