import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyFixture, realProcessTimeoutMs } from "./fixture-helpers";
import { buildCli, root } from "./helpers";

setDefaultTimeout(realProcessTimeoutMs);

const groot = join(root, "dist/groot.js");
const fx = copyFixture("monorepo");

beforeAll(buildCli);
afterAll(() => fx.cleanup());

function run(...args: string[]) {
  const res = spawnSync("node", [groot, ...args], {
    cwd: fx.dir,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { out: res.stdout, err: res.stderr, code: res.status };
}

describe("groot shell command", () => {
  test("--help is short and has one example per command", () => {
    const { out, code } = run("--help");
    expect(code).toBe(0);
    expect(out.trim().split("\n").length).toBeLessThan(25);
    for (const c of ["refs", "def", "outline", "symbols", "rename"])
      expect(out).toContain(`    groot ${c} `);
  });

  test("refs by name only: resolved through the workspace symbol search", () => {
    const { out, code } = run("refs", "sumAll");
    expect(code).toBe(0);
    expect(out).toContain("sumAll: 7 refs in 2 files");
    expect(out).toContain("in totalB2:");
  });

  test("def prints the body; --no-body only the place", () => {
    const body = run("def", "sumAll");
    expect(body.code).toBe(0);
    expect(body.out).toContain("packages/core/src/stats.ts:2");
    expect(body.out).toContain("return values.reduce");
    const place = run("def", "sumAll", "packages/core/src/stats.ts", "--no-body");
    expect(place.code).toBe(0);
    expect(place.out).not.toContain("return values.reduce");
  });

  test("an ambiguous name lists ready commands and exits 2", () => {
    const { out, code } = run("refs", "area");
    expect(code).toBe(2);
    expect(out).toContain('3 symbols named "area"');
    expect(out).toContain("groot refs area packages/app-a/src/shape.ts:4");
    expect(out).toContain("groot refs area packages/core/src/shape.ts:2");
    const picked = run("refs", "area", "packages/core/src/shape.ts:2");
    expect(picked.code).toBe(0);
  });

  test("outline with --depth", () => {
    const { out, code } = run("outline", "packages/core/src/lookup.ts", "--depth", "1");
    expect(code).toBe(0);
    expect(out).toContain("7  class TokenCache");
    expect(out).not.toContain("get");
  });

  test("symbols", () => {
    const { out, code } = run("symbols", "Token");
    expect(code).toBe(0);
    expect(out).toContain("TokenCache  class  packages/core/src/lookup.ts:7");
  });

  test("rename --dry-run writes nothing; rename writes", () => {
    const stats = join(fx.dir, "packages/core/src/stats.ts");
    const dry = run("rename", "lookupToken", "findToken", "--dry-run");
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("dry run");
    expect(readFileSync(join(fx.dir, "packages/core/src/lookup.ts"), "utf8")).toContain(
      "lookupToken",
    );
    const real = run("rename", "lookupToken", "findToken");
    expect(real.code).toBe(0);
    expect(readFileSync(join(fx.dir, "packages/core/src/lookup.ts"), "utf8")).toContain(
      "function findToken",
    );
    expect(readFileSync(stats, "utf8")).toContain("sumAll");
  });

  test("errors are one line on stderr with a non-zero exit", () => {
    const missing = run("refs", "noSuchName");
    expect(missing.code).toBe(1);
    expect(missing.out).toBe("");
    expect(missing.err.trim().split("\n")).toHaveLength(1);
    expect(run("frobnicate").code).toBe(1);
    // A typo in --dry-run must not write.
    const typo = run("rename", "lookupToken", "findToken", "--dryrun");
    expect(typo.code).toBe(1);
    expect(typo.err).toContain('unknown flag "--dryrun"');
  });
});
