// Files that no loaded config owns: they get the types of their own test config, or the installed
// types of the runner, so the names inside `expect(…)` are references. No engine installs types.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { realProcessTimeoutMs, type TempOptions, tempProject } from "../fixture-helpers";
import { buildCli, root } from "../helpers";
import { ENGINES, tempShell } from "./temp-shell";

const RUNNER = `
  interface Matchers<T> { toBe(value: T): void; toEqual(value: T): void }
  interface Test {
    (name: string, body: () => void): void;
    each<T extends readonly unknown[]>(rows: readonly T[]): (name: string, body: (...row: T) => void) => void;
  }
`;
/** The types of a runner that is imported as a module. */
const BUN_TYPES = `declare module "bun:test" {${RUNNER}
  export const test: Test;
  export function expect<T>(value: T): Matchers<T>;
}
`;
/** The types of a runner whose names are global. */
const JEST_TYPES = `declare namespace jest {${RUNNER}}
declare const test: jest.Test;
declare function expect<T>(value: T): jest.Matchers<T>;
`;

const typesPackage = (dir: string, name: string, text: string) => ({
  [`${dir}/package.json`]: `{"name":"@types/${name}","version":"1.0.0","types":"index.d.ts"}\n`,
  [`${dir}/index.d.ts`]: text,
});

const MODEL = `export interface Item { state: string; name: string }
export const make = (patch: Partial<Item>): Item => ({ state: "new", name: "", ...patch });
`;
/** Uses of `state`: three that need the types of the runner (`*`), two that do not. */
const suite = (
  runner: string,
  model: string,
) => `${runner}import { type Item, make } from "${model}";

test("direct", () => {
  expect(make({ state: "a" }).state).toBe("a");
});
test.each<[string, Partial<Item>]>([
  ["one", { state: "b" }],
  ["two", { state: "c" }],
])("%s", (_name, patch) => {
  expect(make(patch)).toEqual({ name: "", state: "b" });
});
`;
const BUN = 'import { expect, test } from "bun:test";\n';
const USES_PER_SUITE = 5;
/** The declaration and the default in `make`. */
const USES_IN_MODEL = 2;
/** A source file that no test imports: seen only while the project of tsconfig.json is loaded. */
const OTHER = 'import { make } from "./model";\n\nexport const other = make({ state: "other" });\n';

const OPTIONS = '"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true';
const MAIN = `{"compilerOptions":{${OPTIONS},"types":[]},"include":["src"],"exclude":["src/**/*.test.ts"]}\n`;
const testConfig = (types: string, include = '["src/**/*.test.ts","tests"]') =>
  `{"extends":"./tsconfig.json","compilerOptions":{"types":["${types}"]},"include":${include},"exclude":[]}\n`;

const SINGLE = {
  "package.json": '{"name":"app","type":"module"}\n',
  "tsconfig.json": MAIN,
  "src/model.ts": MODEL,
  "src/other.ts": OTHER,
  "src/model.test.ts": suite(BUN, "./model"),
  "tests/model.test.ts": suite(BUN, "../src/model"),
};
const TWO_SUITES = USES_IN_MODEL + 1 + 2 * USES_PER_SUITE;

const LAYOUTS: Record<
  string,
  { files: Record<string, string>; opts?: TempOptions; at: string; tests: string[]; uses: number }
> = {
  "an unlinked test config": {
    files: {
      ...SINGLE,
      "tsconfig.test.json": testConfig("bun"),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES,
  },
  "a test config that takes over its include": {
    files: {
      ...SINGLE,
      "tsconfig.json": `{"compilerOptions":{${OPTIONS},"types":[]},"include":["src","tests"],"exclude":["**/*.test.ts"]}\n`,
      "tsconfig.test.json":
        '{"extends":"./tsconfig.json","compilerOptions":{"types":["bun"]},"exclude":[]}\n',
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES,
  },
  "a test config that links back, with composite": {
    files: {
      ...SINGLE,
      "tsconfig.json": MAIN.replace('"noEmit":true', '"composite":true,"outDir":"out"'),
      "tsconfig.test.json": testConfig("bun").replace(
        '"exclude":[]',
        '"exclude":[],"references":[{"path":"./tsconfig.json"}]',
      ),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES,
  },
  "a tsconfig.json with references of its own": {
    files: {
      ...SINGLE,
      "tsconfig.json": MAIN.replace("}\n", ',"references":[{"path":"./lib"}]}\n'),
      "lib/tsconfig.json": `{"compilerOptions":{${OPTIONS},"types":[]}}\n`,
      "lib/use.ts": 'import { make } from "../src/model";\nmake({ state: "lib" });\n',
      "tsconfig.test.json": testConfig("bun"),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES + 1,
  },
  "typeRoots of the test config": {
    files: {
      ...SINGLE,
      "tsconfig.test.json": testConfig("bun").replace(
        '"types":["bun"]',
        '"types":["bun"],"typeRoots":["./types"]',
      ),
      ...typesPackage("types/bun", "bun", BUN_TYPES),
    },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES,
  },
  "one test config per package": {
    files: {
      "package.json": '{"name":"mono","private":true,"workspaces":["packages/*"]}\n',
      "packages/a/package.json": '{"name":"@m/a","type":"module","exports":"./src/model.ts"}\n',
      "packages/a/tsconfig.json": MAIN,
      "packages/a/tsconfig.test.json": testConfig("bun"),
      "packages/a/src/model.ts": MODEL,
      "packages/a/src/other.ts": OTHER,
      "packages/a/tests/a.test.ts": suite(BUN, "../src/model"),
      ...typesPackage("packages/a/node_modules/@types/bun", "bun", BUN_TYPES),
      "packages/b/package.json": '{"name":"@m/b","type":"module"}\n',
      "packages/b/tsconfig.json": MAIN,
      "packages/b/tsconfig.spec.json": testConfig("jest"),
      "packages/b/src/b.ts":
        'import { make } from "@m/a";\nexport const b = make({ state: "x" });\n',
      "packages/b/tests/b.test.ts": suite("", "@m/a"),
      ...typesPackage("packages/b/node_modules/@types/jest", "jest", JEST_TYPES),
    },
    opts: { links: { "@m/a": "packages/a" } },
    at: "packages/a/src/model.ts:1:25",
    tests: ["packages/a/tests/a.test.ts", "packages/b/tests/b.test.ts"],
    uses: TWO_SUITES + 1,
  },
  "no test config": {
    files: { ...SINGLE, ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES) },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES,
  },
  "no test config, types in the package only": {
    files: {
      "package.json": '{"name":"mono","private":true,"workspaces":["packages/*"]}\n',
      "packages/a/package.json": '{"name":"@m/a","type":"module"}\n',
      "packages/a/tsconfig.json": MAIN,
      "packages/a/src/model.ts": MODEL,
      "packages/a/src/other.ts": OTHER,
      "packages/a/tests/a.test.ts": suite("", "../src/model"),
      ...typesPackage("packages/a/node_modules/@types/jest", "jest", JEST_TYPES),
    },
    at: "packages/a/src/model.ts:1:25",
    tests: ["packages/a/tests/a.test.ts"],
    uses: USES_IN_MODEL + 1 + USES_PER_SUITE,
  },
  "no test config, hoisted types": {
    files: {
      "package.json": '{"name":"mono","private":true,"workspaces":["packages/*"]}\n',
      "packages/a/package.json": '{"name":"@m/a","type":"module"}\n',
      "packages/a/tsconfig.json": MAIN,
      "packages/a/src/model.ts": MODEL,
      "packages/a/src/other.ts": OTHER,
      "packages/a/tests/a.test.ts": suite("", "../src/model"),
      ...typesPackage("node_modules/@types/jest", "jest", JEST_TYPES),
    },
    at: "packages/a/src/model.ts:1:25",
    tests: ["packages/a/tests/a.test.ts"],
    uses: USES_IN_MODEL + 1 + USES_PER_SUITE,
  },
  "no test config, pnpm layout": {
    files: {
      ...SINGLE,
      ...typesPackage(
        "node_modules/.pnpm/@types+bun@1.0.0/node_modules/@types/bun",
        "bun",
        '/// <reference types="bun-types" />\n',
      ),
      "node_modules/.pnpm/@types+bun@1.0.0/node_modules/bun-types/package.json":
        '{"name":"bun-types","version":"1.0.0","types":"index.d.ts"}\n',
      "node_modules/.pnpm/@types+bun@1.0.0/node_modules/bun-types/index.d.ts": BUN_TYPES,
    },
    opts: {
      links: { "@types/bun": "node_modules/.pnpm/@types+bun@1.0.0/node_modules/@types/bun" },
    },
    at: "src/model.ts:1:25",
    tests: ["src/model.test.ts", "tests/model.test.ts"],
    uses: TWO_SUITES,
  },
};

/** How many places of `state` the text of the answer names in its head line. */
const count = (out: string) => Number(/(\d+) (?:refs?|references?|edits?|places?)/.exec(out)?.[1]);

describe.each([...ENGINES])("%s", (engine) => {
  describe.each(Object.entries(LAYOUTS))("%s", (_name, layout) => {
    const shell = tempShell(engine, layout.files, layout.opts);
    afterAll(() => shell.cleanup());

    test("refs, rename and check know the types", async () => {
      const refs = await shell.sh("refs", "state", layout.at);
      // `refs` does not count the declaration.
      expect([refs.stderr, count(refs.stdout)]).toEqual(["", layout.uses - 1]);
      const dry = await shell.sh("rename", "state", "status", layout.at, "--dry-run");
      expect([dry.stderr, count(dry.stdout)]).toEqual(["", layout.uses]);
      const check = await shell.sh("check", ...layout.tests);
      expect(check.stdout.split("\n")[0]).toBe(`clean: ${layout.tests.join(", ")}`);
    });

    test("nothing is written", () => {
      expect(existsSync(join(shell.dir, "node_modules/.groot"))).toBe(false);
      for (const [rel, text] of Object.entries(layout.files))
        expect(readFileSync(shell.path(rel), "utf8")).toBe(text);
    });
  });

  describe("a move that the server also answers with an edit of tsconfig.json", () => {
    const main = `{\n  // main\n  "compilerOptions": {${OPTIONS}},\n  "files": [\n    "src/a.ts",\n    "src/model.ts"\n  ]\n}\n`;
    const shell = tempShell(engine, {
      ...SINGLE,
      "tsconfig.json": main,
      "tsconfig.test.json": testConfig("bun"),
      "src/a.ts": 'import { make } from "./model";\nmake({ state: "a" });\n',
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    });
    afterAll(() => shell.cleanup());

    test("the text of the config on the disk is not broken", async () => {
      const res = await shell.sh("mv", "src/model.ts", "src/core/model.ts");
      expect(res.code).toBe(0);
      const now = readFileSync(shell.path("tsconfig.json"), "utf8");
      const moved = main.replace("src/model.ts", "src/core/model.ts");
      expect(now).toBe(moved);
      for (const f of ["src/a.ts", "src/model.test.ts", "tests/model.test.ts"])
        expect(readFileSync(shell.path(f), "utf8")).toContain("core/model");
    });
  });

  describe("paths that only the test config has", () => {
    const shell = tempShell(engine, {
      ...SINGLE,
      "tests/model.test.ts": suite(BUN, "#app/model"),
      "tests/plain.test.ts":
        'import { make } from "../src/model";\nimport { other } from "#app/other";\nexport const o = [other, make({})];\n',
      "tsconfig.test.json": testConfig("bun").replace(
        '"types":["bun"]',
        '"types":["bun"],"paths":{"#app/*":["./src/*"]}',
      ),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    });
    afterAll(() => shell.cleanup());
    const NOTE =
      "(the language server did not load tsconfig.test.json, whose `paths` or `baseUrl` are used in tests/model.test.ts; uses there may be missing)";

    test("complete, or one line says what is missing", async () => {
      const at = "src/model.ts:1:25";
      for (const argv of [
        ["refs", "state", at],
        ["rename", "state", "status", at, "--dry-run"],
      ]) {
        const { stdout } = await shell.sh(...argv);
        const all = argv[0] === "refs" ? TWO_SUITES - 1 : TWO_SUITES;
        if (engine === "tsgo") {
          expect(count(stdout)).toBe(all);
          expect(stdout).not.toContain("did not load");
        } else {
          expect(count(stdout)).toBeLessThan(all);
          expect(stdout).toContain(NOTE);
        }
      }
    });

    test("a real rename or move that would miss them writes nothing", async () => {
      if (engine === "tsgo") return;
      const files = ["src/model.ts", "src/model.test.ts", "tests/model.test.ts"];
      const texts = () => files.map((f) => readFileSync(shell.path(f), "utf8"));
      const before = texts();
      const rename = await shell.sh("rename", "state", "status", "src/model.ts:1:25");
      expect(rename).toMatchObject({ code: 1, stdout: "" });
      expect(rename.stderr).toBe(
        'rename not started, nothing written: the language server did not load tsconfig.test.json, whose `paths` or `baseUrl` are used in tests/model.test.ts, so uses of "state" there may be missed. Use --dry-run for the edits known now and change the rest by hand',
      );
      const mv = await shell.sh("mv", "src/model.ts", "src/core/model.ts");
      expect(mv).toMatchObject({ code: 1, stdout: "" });
      expect(mv.stderr).toStartWith(
        "move not started, nothing written: the language server did not load tsconfig.test.json,",
      );
      expect(existsSync(shell.path("src/core"))).toBe(false);
      expect(texts()).toEqual(before);
    });

    test("a file whose uses are all found is not named", async () => {
      const { stdout } = await shell.sh("refs", "make", "src/model.ts");
      expect(stdout).toContain("tests/plain.test.ts");
      expect(stdout.includes(NOTE)).toBe(engine === "ts-ls");
    });
  });

  // tsgo cannot serve these configs, so the call ends on typescript-language-server.
  describe("a test config with an option that TypeScript 7 removed", () => {
    const project = (text: string) => ({
      ...SINGLE,
      "tests/model.test.ts": text,
      "tsconfig.test.json": testConfig("bun").replace(
        '"types":["bun"]',
        '"types":["bun"],"baseUrl":".","ignoreDeprecations":"6.0"',
      ),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    });
    const plain = tempShell(engine, project(suite(BUN, "../src/model")));
    const byBase = tempShell(engine, project(suite(BUN, "src/model")));
    afterAll(async () => {
      await plain.cleanup();
      await byBase.cleanup();
    });
    const at = "src/model.ts:1:25";

    test("a real rename writes every place", async () => {
      const { stdout } = await plain.sh("rename", "state", "status", at);
      expect(count(stdout)).toBe(TWO_SUITES);
      expect(stdout).toContain("(applied)");
    });

    test("an import through its `baseUrl`: a note, and no write", async () => {
      const refs = await byBase.sh("refs", "state", at);
      expect(count(refs.stdout)).toBe(TWO_SUITES - 1 - USES_PER_SUITE);
      expect(refs.stdout).toContain("did not load tsconfig.test.json");
      const { code, stderr } = await byBase.sh("rename", "state", "status", at);
      expect([code, stderr]).toEqual([1, expect.stringContaining("nothing written")]);
      expect(readFileSync(byBase.path("src/model.ts"), "utf8")).toBe(MODEL);
    });
  });

  describe("two test configs of one name in one package", () => {
    const app = (name: string, types: string, runner: string) => ({
      [`${name}/tsconfig.json`]: MAIN,
      [`${name}/tsconfig.test.json`]: testConfig(types),
      [`${name}/src/use.ts`]: 'import { make } from "../../src/model";\nmake({ state: "u" });\n',
      [`${name}/tests/x.test.ts`]: suite(runner, "../../src/model"),
    });
    const shell = tempShell(engine, {
      ...SINGLE,
      "tsconfig.test.json": testConfig("bun"),
      ...app("one", "jest", ""),
      ...app("two", "bun", BUN),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
      ...typesPackage("node_modules/@types/jest", "jest", JEST_TYPES),
    });
    afterAll(() => shell.cleanup());

    test("each test has the types of its own config", async () => {
      const { stdout } = await shell.sh("rename", "state", "status", "src/model.ts:1:25");
      expect(count(stdout)).toBe(TWO_SUITES + 2 * (1 + USES_PER_SUITE));
    });
  });

  describe("a test in a folder that starts with a dot", () => {
    const shell = tempShell(engine, {
      ...SINGLE,
      "tsconfig.test.json": testConfig("bun", '["**/*.test.ts"]'),
      ".book/x.test.ts": suite(BUN, "../src/model"),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    });
    afterAll(() => shell.cleanup());

    test("a wildcard does not hold it, so it is opened itself", async () => {
      const { stdout } = await shell.sh("rename", "state", "status", "src/model.ts:1:25");
      expect(count(stdout)).toBe(TWO_SUITES + USES_PER_SUITE);
    });
  });

  describe("a config above that holds the test", () => {
    const shell = tempShell(engine, {
      "package.json": '{"name":"mono","private":true}\n',
      "tsconfig.json": `{"compilerOptions":{${OPTIONS},"types":["bun"],"paths":{"@app/*":["./a/src/*"]}}}\n`,
      "a/tsconfig.json": '{"extends":"../tsconfig.json","include":["src"]}\n',
      "a/src/model.ts": MODEL,
      "a/tests/x.test.ts": `${suite(BUN, "@app/model")}// state\n`,
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    });
    afterAll(() => shell.cleanup());

    test("a comment with the name does not refuse a complete rename", async () => {
      const res = await shell.sh("rename", "state", "status", "a/src/model.ts:1:25");
      expect([res.stderr, count(res.stdout)]).toEqual(["", USES_IN_MODEL + USES_PER_SUITE]);
    });
  });

  describe("moves and imports through `paths` in other forms", () => {
    const shell = tempShell(engine, {
      ...SINGLE,
      "package.json": '{"name":"app","type":"module","main":"./src/model.ts"}\n',
      "src/more.mts": "export const more = { amount: 1 };\n",
      "tests/model.test.ts": suite(BUN, "#app/model"),
      "tests/more.test.ts":
        'import { more } from "#app/more.mjs";\nexport const s = more.amount;\n',
      // Its import by a path is updated; the path of a mock is only listed.
      "tests/mock.test.ts":
        'import { make } from "../src/other2";\nimport { more } from "#app/more.mjs";\nmock("../src/other2");\nexport const o = [make, more];\n',
      "src/other2.ts": "export const make = 1;\n",
      "tsconfig.test.json": testConfig("bun").replace(
        '"types":["bun"]',
        '"types":["bun"],"paths":{"#app/*":["./src/*"]}',
      ),
      ...typesPackage("node_modules/@types/bun", "bun", BUN_TYPES),
    });
    afterAll(() => shell.cleanup());

    test("complete, or refused with the file named", async () => {
      const mjs = await shell.sh("rename", "amount", "total", "src/more.mts:1:23");
      const mv = await shell.sh("mv", "src/model.ts", "src/core/model.ts");
      if (engine === "tsgo") {
        expect([mjs.code, count(mjs.stdout), mv.code]).toEqual([0, 2, 0]);
        expect(readFileSync(shell.path("tests/model.test.ts"), "utf8")).toContain("core/model");
      } else {
        expect([mjs.code, mjs.stderr]).toEqual([1, expect.stringContaining("tests/more.test.ts")]);
        expect([mv.code, mv.stderr]).toEqual([1, expect.stringContaining("tests/model.test.ts")]);
      }
    });

    test("a path of a mock does not refuse the move", async () => {
      const mv = await shell.sh("mv", "src/other2.ts", "src/core/other2.ts");
      expect([mv.code, mv.stderr]).toEqual([0, ""]);
    });
  });

  describe("a plain JS project", () => {
    const shell = tempShell(engine, {
      "package.json": '{"name":"js","type":"module"}\n',
      "src/model.js":
        '/** @typedef {{ state: string }} Item */\n/** @param {Item} i */\nexport const make = (i) => ({ state: i.state });\nmake({ state: "a" });\n',
      "tests/model.test.js":
        'import { make } from "../src/model.js";\ntest("x", () => {\n  expect(make({ state: "a" })).toEqual({ state: "a" });\n});\n',
      ...typesPackage("node_modules/@types/jest", "jest", JEST_TYPES),
    });
    afterAll(() => shell.cleanup());

    test("the place inside toEqual is found", async () => {
      const refs = await shell.sh("refs", "state", "src/model.js:3:31");
      expect(refs.stderr).toBe("");
      expect(refs.stdout).toContain("toEqual({ state");
    });
  });
});

describe("no engine installs types", () => {
  const fx = tempProject({ ...SINGLE });
  const home = tempProject({ "package.json": "{}\n" }, { git: "none" });
  const log = join(home.dir, "npm.log");
  const bin = join(home.dir, "bin");
  beforeAll(() => {
    buildCli();
    mkdirSync(bin);
    writeFileSync(join(bin, "npm"), `#!/bin/sh\necho "$@" >> "${log}"\nexit 1\n`);
    chmodSync(join(bin, "npm"), 0o755);
  });
  afterAll(() => {
    fx.cleanup();
    home.cleanup();
  });

  test.each(
    ENGINES.flatMap((engine) =>
      [
        ["refs", "state", "src/model.ts:1:25"],
        ["rename", "state", "status", "src/model.ts:1:25", "--dry-run"],
        ["check", "src/model.test.ts"],
        ["outline", "src/model.test.ts"],
        ["def", "make"],
      ].map((argv) => [engine, argv] as const),
    ),
  )("%s: %j", (engine, argv) => {
    const res = spawnSync("node", [join(root, "dist/groot.js"), ...argv], {
      cwd: fx.dir,
      encoding: "utf8",
      timeout: realProcessTimeoutMs,
      env: {
        ...process.env,
        GROOT_TS_ENGINE: engine,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        // The cache of the installer lies under one of these. tsserver may take the npm next to
        // node and not the one on PATH: then the cache folder shows the install.
        HOME: home.dir,
        XDG_CACHE_HOME: join(home.dir, ".cache"),
      },
    });
    expect(res.stdout).not.toBe("");
    expect(existsSync(log) ? readFileSync(log, "utf8") : "").toBe("");
    expect(existsSync(join(home.dir, "Library/Caches/typescript"))).toBe(false);
    expect(existsSync(join(home.dir, ".cache/typescript"))).toBe(false);
  });
});
