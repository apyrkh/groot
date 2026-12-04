import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundledTsc, copyFixture, realProcessTimeoutMs } from "./fixture-helpers";

setDefaultTimeout(realProcessTimeoutMs);

const copies: { cleanup(): void }[] = [];
afterAll(() => {
  for (const c of copies) c.cleanup();
});

describe("fixtures compile clean with the bundled TypeScript 6", () => {
  test("single package", () => {
    const fx = copyFixture("single");
    copies.push(fx);
    const res = spawnSync("node", [bundledTsc, "-p", "."], { cwd: fx.dir, encoding: "utf8" });
    expect(res.stdout + res.stderr).toBe("");
    expect(res.status).toBe(0);
  });

  test("shell command cases", () => {
    const fx = copyFixture("shell");
    copies.push(fx);
    const res = spawnSync("node", [bundledTsc, "-p", "."], { cwd: fx.dir, encoding: "utf8" });
    expect(res.stdout + res.stderr).toBe("");
    expect(res.status).toBe(0);
  });

  test("monorepo with project references", () => {
    const fx = copyFixture("monorepo");
    copies.push(fx);
    const res = spawnSync("node", [bundledTsc, "-b"], { cwd: fx.dir, encoding: "utf8" });
    expect(res.stdout + res.stderr).toBe("");
    expect(res.status).toBe(0);
  });
});

describe("TS 7 fixtures", () => {
  for (const name of ["single", "monorepo"] as const) {
    test(`${name}: links the repo's TypeScript 7 and compiles clean with it`, () => {
      const fx = copyFixture(name, { ts7: true });
      copies.push(fx);
      const pkg = JSON.parse(
        readFileSync(join(fx.dir, "node_modules/typescript/package.json"), "utf8"),
      ) as { version: string };
      expect(Number.parseInt(pkg.version, 10)).toBeGreaterThanOrEqual(7);
      const tsc = join(fx.dir, "node_modules/typescript/bin/tsc");
      const args = name === "single" ? ["-p", "."] : ["-b"];
      const res = spawnSync("node", [tsc, ...args], { cwd: fx.dir, encoding: "utf8" });
      expect(res.stdout + res.stderr).toBe("");
      expect(res.status).toBe(0);
    });
  }
});
