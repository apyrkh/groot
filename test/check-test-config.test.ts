// `groot check` on a test file that only a sibling test config owns: checked in that config's
// project, never with the false errors of a project without its types.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyFixture, realProcessTimeoutMs } from "./fixture-helpers";
import { buildCli, root } from "./helpers";

const groot = join(root, "dist/groot.js");

beforeAll(buildCli);

function runIn(cwd: string, ...args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GROOT_LOG;
  delete env.GROOT_TS_ENGINE;
  const res = spawnSync("node", [groot, ...args], {
    cwd,
    encoding: "utf8",
    timeout: realProcessTimeoutMs,
    env,
  });
  return { out: res.stdout, err: res.stderr, code: res.status };
}

describe("test file of a test config, below TypeScript 7 (typescript-language-server)", () => {
  const fx = copyFixture("test-config", { git: true });
  afterAll(() => fx.cleanup());
  const run = (...args: string[]) => runIn(fx.dir, ...args);

  test("no false errors: the runner types and the paths of the test config apply", () => {
    expect(run("check", "test/a.test.ts")).toEqual({
      out: "clean: test/a.test.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      err: "",
      code: 0,
    });
  });

  test("the source file next to it is checked as before", () => {
    expect(run("check", "src/lib.ts", "test/a.test.ts")).toEqual({
      out: "clean: src/lib.ts, test/a.test.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      err: "",
      code: 0,
    });
  });

  test("a real error is still reported, alone", () => {
    appendFileSync(join(fx.dir, "test/a.test.ts"), 'export const n: number = "x";\n');
    expect(run("check", "test/a.test.ts")).toEqual({
      out: "test/a.test.ts — 1 error\nE 9:14  TS2322 Type 'string' is not assignable to type 'number'.\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      err: "",
      code: 3,
    });
  });
});

describe("test config in a folder below the root (typescript-language-server)", () => {
  // Relative paths of the config (`typeRoots`, `paths`) are read from its folder, not the root.
  const fx = copyFixture("test-config");
  afterAll(() => fx.cleanup());

  test("no false errors", () => {
    mkdirSync(join(dirname(fx.dir), ".git"));
    expect(runIn(fx.dir, "check", "test/a.test.ts")).toEqual({
      out: "clean: test/a.test.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      err: "",
      code: 0,
    });
  });
});

describe("test file of a test config that tsc cannot read (typescript-language-server)", () => {
  const fx = copyFixture("test-config", { git: true });
  afterAll(() => fx.cleanup());

  test("not checked, never the false errors", () => {
    writeFileSync(
      join(fx.dir, "tsconfig.test.json"),
      '{ "extends": "./tsconfig.json", "compilerOptions": { "noSuchOption": true }, "include": ["src", "test"] }\n',
    );
    expect(runIn(fx.dir, "check", "test/a.test.ts")).toEqual({
      out: "test/a.test.ts — not checked\n(it belongs to tsconfig.test.json, which groot could not load; run the project's own check for that config)\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      err: "",
      code: 0,
    });
  });
});

describe("a tsconfig.json that groot cannot extend, on TypeScript 7 (tsgo)", () => {
  const fx = copyFixture("test-config", { git: true, ts7: true });
  afterAll(() => fx.cleanup());

  test("not checked, with the config named", () => {
    appendFileSync(join(fx.dir, "tsconfig.json"), "// end }\n");
    expect(runIn(fx.dir, "check", "src/lib.ts", "test/a.test.ts").out).toBe(
      "test/a.test.ts — not checked\n(it belongs to tsconfig.test.json, which groot could not load; run the project's own check for that config)\nclean: src/lib.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
    );
  });
});

describe("test file of a test config on TypeScript 7 (tsgo)", () => {
  const fx = copyFixture("test-config", { git: true, ts7: true });
  afterAll(() => fx.cleanup());

  test("no false errors, and the source file is checked", () => {
    expect(runIn(fx.dir, "check", "src/lib.ts", "test/a.test.ts")).toEqual({
      out: "clean: src/lib.ts, test/a.test.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      err: "",
      code: 0,
    });
  });
});
