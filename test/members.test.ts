// "Declaration first" through the bin, on both engines: a function and same-named members.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { copyFixture, realProcessTimeoutMs } from "./fixture-helpers";
import { buildCli, root } from "./helpers";

setDefaultTimeout(realProcessTimeoutMs);

const groot = join(root, "dist/groot.js");

beforeAll(buildCli);

for (const engine of ["tsgo", "ts-ls"]) {
  describe(`function and members (${engine})`, () => {
    const fx = copyFixture("members", { git: true });
    afterAll(() => fx.cleanup());
    const run = (...args: string[]) => {
      const env: NodeJS.ProcessEnv = { ...process.env, GROOT_TS_ENGINE: engine };
      delete env.GROOT_LOG;
      const res = spawnSync("node", [groot, ...args], {
        cwd: fx.dir,
        encoding: "utf8",
        timeout: realProcessTimeoutMs,
        env,
      });
      return { out: res.stdout, err: res.stderr, code: res.status };
    };

    test("def answers for the function, with the members note", () => {
      expect(run("def", "hiddenIds")).toEqual({
        out: [
          "hiddenIds → src/a.ts:3:17 (lines 3-5)",
          "  export function hiddenIds(filters: Filters): string[] {",
          "    return filters.hiddenIds;",
          "  }",
          "also members: Filters.hiddenIds → groot def hiddenIds src/b.ts:2; Prefs.hiddenIds → groot def hiddenIds src/b.ts:5; Store.hiddenIds → groot def hiddenIds src/b.ts:8; +2 more → groot symbols hiddenIds",
          "",
        ].join("\n"),
        err: "",
        code: 0,
      });
    });

    test("rename keeps the list", () => {
      const res = run("rename", "hiddenIds", "hiddenKeys", "--dry-run");
      expect(res.code).toBe(2);
      expect(res.out).toStartWith('6 matches for "hiddenIds"; run one:\n');
    });
  });
}
