import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { bundledTsc, copyFixture } from "./fixture-helpers";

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

  test("monorepo with project references", () => {
    const fx = copyFixture("monorepo");
    copies.push(fx);
    const res = spawnSync("node", [bundledTsc, "-b"], { cwd: fx.dir, encoding: "utf8" });
    expect(res.stdout + res.stderr).toBe("");
    expect(res.status).toBe(0);
  });
});
