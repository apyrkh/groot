import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanTree } from "../../src/core/dependents";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { configOwns } from "../../src/providers/ts/owners";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const p = createTsProvider({
  logger: createLogger({ ...runtime, writeStderr: () => {} }, "error"),
});
const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-tsown-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
/** Writes a tree (path -> text) and returns the TS file scope of each listed source file. */
async function scopes(tree: Record<string, string | object>): Promise<Record<string, string>> {
  const root = join(base, `r${n++}`);
  for (const [rel, text] of Object.entries(tree)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), typeof text === "string" ? text : JSON.stringify(text));
  }
  const scan = await scanTree(runtime, p, root);
  const scope = await p.fileScope?.(runtime, root, scan);
  const out: Record<string, string> = {};
  for (const rel of [...scan.candidates].sort()) out[rel] = scope?.(rel) ?? "-";
  return out;
}

describe("TS rule 2: files that no config owns are isolated", () => {
  test("a solution config with files: [] owns nothing; its references own their files", async () => {
    expect(
      await scopes({
        "package.json": "{}",
        "tsconfig.json": { files: [], references: [{ path: "packages/a" }] },
        "packages/a/package.json": "{}",
        "packages/a/tsconfig.json": { include: ["src"] },
        "packages/a/src/x.ts": "",
        "scripts/check.mjs": "",
        "tools/t.ts": "",
      }),
    ).toEqual({
      "packages/a/src/x.ts": "-",
      "scripts/check.mjs": "isolated",
      "tools/t.ts": "isolated",
    });
  });

  test("a referenced config file in the same folder", async () => {
    expect(
      await scopes({
        "tsconfig.json": { files: [], references: [{ path: "./tsconfig.build.json" }] },
        "tsconfig.build.json": { extends: "./tsconfig.base.json", include: ["src/**/*.ts"] },
        "src/a.ts": "",
        "src/deep/b.ts": "",
        "bench/x.ts": "",
      }),
    ).toEqual({ "bench/x.ts": "isolated", "src/a.ts": "-", "src/deep/b.ts": "-" });
  });

  test("an own include that misses the file, and an exclude that matches it", async () => {
    expect(
      await scopes({
        "tsconfig.json": { include: ["src"], exclude: ["src/gen", "**/*.skip.ts"] },
        "src/a.ts": "",
        "src/gen/g.ts": "",
        "src/b.skip.ts": "",
        "test/a.ts": "",
      }),
    ).toEqual({
      "src/a.ts": "-",
      "src/b.skip.ts": "isolated",
      "src/gen/g.ts": "isolated",
      "test/a.ts": "isolated",
    });
  });

  test("files plus include: a file in either list is owned", async () => {
    expect(
      await scopes({
        "tsconfig.json": { files: ["main.ts"], include: ["src"] },
        "main.ts": "",
        "src/a.ts": "",
        "other.ts": "",
      }),
    ).toEqual({ "main.ts": "-", "other.ts": "isolated", "src/a.ts": "-" });
  });

  test("JavaScript needs allowJs or checkJs in a tsconfig.json with no extends", async () => {
    expect(await scopes({ "tsconfig.json": {}, "a.js": "", "b.cjs": "", "c.ts": "" })).toEqual({
      "a.js": "isolated",
      "b.cjs": "isolated",
      "c.ts": "-",
    });
    const allow = { compilerOptions: { allowJs: true } };
    expect(await scopes({ "tsconfig.json": allow, "a.js": "" })).toEqual({ "a.js": "-" });
    const check = { compilerOptions: { checkJs: true } };
    expect(await scopes({ "tsconfig.json": check, "a.mjs": "" })).toEqual({ "a.mjs": "-" });
    // An extends may turn allowJs on: unclear, so owned.
    expect(await scopes({ "tsconfig.json": { extends: "./b.json" }, "a.js": "" })).toEqual({
      "a.js": "-",
    });
    // A jsconfig.json is for JavaScript.
    expect(await scopes({ "jsconfig.json": {}, "a.js": "" })).toEqual({ "a.js": "-" });
  });

  test("an extends with no local include owns its folder (unclear)", async () => {
    expect(
      await scopes({
        "tsconfig.json": { extends: "../../tsconfig.base.json" },
        "src/a.ts": "",
        "test/a.ts": "",
      }),
    ).toEqual({ "src/a.ts": "-", "test/a.ts": "-" });
    // files with an extends may inherit an include: unclear too.
    expect(
      await scopes({ "tsconfig.json": { extends: "./base.json", files: [] }, "a.ts": "" }),
    ).toEqual({ "a.ts": "-" });
  });

  test("an extended config that can be read counts, with paths of its own folder", async () => {
    const child = { extends: "../base" };
    expect(
      await scopes({
        "base.json": { include: ["a/src"], compilerOptions: { allowJs: true } },
        "a/tsconfig.json": child,
        "a/src/x.js": "",
        "a/test/x.ts": "",
        "b/tsconfig.json": { ...child, include: ["${configDir}/src"] },
        "b/src/x.ts": "",
        "b/test/x.ts": "",
      }),
    ).toEqual({
      "a/src/x.js": "-",
      "a/test/x.ts": "isolated",
      "b/src/x.ts": "-",
      "b/test/x.ts": "isolated",
    });
  });

  test("configs that extend each other are unclear, not endless", async () => {
    expect(
      await scopes({
        "tsconfig.json": { extends: "./a/tsconfig.json" },
        "a/tsconfig.json": { extends: "../tsconfig.json" },
        "x.ts": "",
        "a/y.ts": "",
      }),
    ).toEqual({ "a/y.ts": "-", "x.ts": "-" });
  });

  test("review: a file that only an ancestor config owns is isolated", async () => {
    // Opening another file of its group loads the nearest project, not the ancestor's.
    expect(
      await scopes({
        "tsconfig.json": {},
        "packages/a/tsconfig.json": { include: ["src"] },
        "packages/a/src/x.ts": "",
        "packages/a/scripts/y.ts": "",
      }),
    ).toEqual({ "packages/a/scripts/y.ts": "isolated", "packages/a/src/x.ts": "-" });
  });

  test("review: include `src/*` does not own the files of sub-folders", async () => {
    expect(
      await scopes({
        "tsconfig.json": { include: ["src/*"] },
        "src/a.ts": "",
        "src/util/x.ts": "",
      }),
    ).toEqual({ "src/a.ts": "-", "src/util/x.ts": "isolated" });
  });

  test("a file with no config above it is isolated; a broken config owns its folder", async () => {
    expect(
      await scopes({
        "package.json": "{}",
        "packages/a/tsconfig.json": "{ broken",
        "packages/a/x.ts": "",
        "scripts/x.js": "",
      }),
    ).toEqual({ "packages/a/x.ts": "-", "scripts/x.js": "isolated" });
  });

  test("a root with no tsconfig.json or jsconfig.json isolates every file", async () => {
    expect(
      await scopes({
        "package.json": "{}",
        "src/a.js": "",
        "packages/b/package.json": "{}",
        "packages/b/b.ts": "",
      }),
    ).toEqual({ "packages/b/b.ts": "isolated", "src/a.js": "isolated" });
  });

  test("an unreadable include entry (above the root) counts as owning", async () => {
    expect(await scopes({ "tsconfig.json": { include: ["../../x"] }, "a.ts": "" })).toEqual({
      "a.ts": "-",
    });
  });
});

describe("include entries, against the compiler", () => {
  const FILES = [
    "a.ts",
    ".rc.ts",
    "src/a.ts",
    "src/.hid.ts",
    "src/.dot/a.ts",
    "src/x.y/a.ts",
    "src/lib.js",
    "src/lib.min.js",
    "src/bower_components/a.ts",
    ".sb/a.ts",
    ".sb/.f.ts",
    ".sb/sub/a.ts",
    ".sb/.in/a.ts",
    "bower_components/a.ts",
    "p/.sb/a.ts",
    "x.y/a.ts",
  ];
  const root = join(base, "compiler");
  for (const rel of FILES) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), "export {};\n");
  }
  const packages = join(import.meta.dir, "../../node_modules");
  let cases = 0;
  /** The files that the project's own `tsc` loads, by the TypeScript of that major version. */
  const loaded = (major: number, dir: string, config: object) => {
    const file = join(root, dir, `tsconfig.${cases++}.json`);
    const compilerOptions = { allowJs: true, noEmit: true, types: [] };
    writeFileSync(file, JSON.stringify({ compilerOptions, ...config }));
    const tsc = join(packages, `typescript-${major}/bin/tsc`);
    const { stdout } = spawnSync("node", [tsc, "-p", file, "--listFilesOnly"], {
      encoding: "utf8",
    });
    const lines = stdout.split(/\r?\n/);
    return FILES.filter((rel) => lines.some((l) => l.endsWith(`/compiler/${rel}`)));
  };

  const LISTS: [string, object][] = [
    ["", {}],
    [".sb", {}],
    ["x.y", { include: ["."] }],
    ...[
      ["**/*"],
      ["*"],
      ["."],
      ["src"],
      ["src/"],
      ["src/*"],
      ["src/**"],
      ["src/x.y"],
      ["s*/*"],
      ["s*"],
      [".sb"],
      [".sb/*"],
      [".sb/**/*"],
      [".sb/a.ts"],
      [".*"],
      [".*/**/*"],
      ["**/.*/*"],
      ["**/.sb/*"],
      ["?sb/*"],
      ["bower_components"],
      ["src/*.min.js"],
    ].map((include): [string, object] => ["", { include }]),
    ["", { files: [".sb/a.ts"] }],
    ["", { files: [".sb/a.ts"], include: ["src"] }],
    ["", { include: ["src", ".sb/**/*"], exclude: [".sb/sub"] }],
    ["", { include: ["**/*", ".sb/*"], exclude: ["*/a.ts"] }],
  ];
  test.each(LISTS)("in %p: %j", async (dir, config) => {
    const expected = loaded(6, dir, config);
    expect(loaded(7, dir, config)).toEqual(expected);
    const name = join(dir, `tsconfig.${cases - 1}.json`);
    const owned = await Promise.all(FILES.map((rel) => configOwns(runtime, root, name, rel)));
    expect(FILES.filter((_, i) => owned[i])).toEqual(expected);
  });

  const ALL = ["ts", "tsx", "d.ts", "js", "jsx", "mts", "d.mts", "mjs", "cts", "d.cts", "cjs"];
  const off = { compilerOptions: { noEmit: true, types: [] } };
  const src = { include: ["src"] };
  // The files are `src/a.<extension>`.
  const SAME: [string[], object][] = [
    [ALL, src],
    [ALL, { ...src, ...off }],
    ...ALL.slice(0, 5).flatMap((high, i) =>
      ALL.slice(i + 1, 5).map((low): [string[], object] => [[high, low], src]),
    ),
    [["d.ts", "js", "jsx"], src],
    [["mts", "d.mts"], src],
    [["d.mts", "mjs"], src],
    [["cts", "d.cts"], src],
    [["d.cts", "cjs"], src],
    [["ts", "js"], { ...src, files: ["src/a.js"] }],
    [["ts", "js"], { files: ["src/a.js"] }],
    [["ts", "js"], { files: ["src/a.ts"], include: ["src/*.js"] }],
    [["ts", "js"], { include: ["src/*.js"] }],
    [["ts", "js"], { include: ["src/*.js", "src/*.ts"] }],
    [["ts", "js"], { ...src, exclude: ["src/*.ts"] }],
    [["d.ts", "js"], { include: ["src/*.js", "src"] }],
    [["d.ts", "js"], { include: ["src/*.ts", "src/*.js"] }],
    [["d.ts", "js"], { files: ["src/a.d.ts"], include: ["src/*.js"] }],
    [["d.ts", "js"], { files: ["src/a.d.ts"], include: ["src/*.js", "src"] }],
    [["mts", "d.mts"], { include: ["src/a.mts", "src"] }],
    [["cts", "d.cts"], { include: ["src/a.d.cts", "src"] }],
    [["d.mts", "mjs"], { files: ["src/a.d.mts"], include: ["src/*.mjs"] }],
  ];
  test.each(SAME)("files of one name %j: %j", async (extensions, config) => {
    const dir = join(base, `same${cases++}`);
    mkdirSync(join(dir, "src"), { recursive: true });
    const files = extensions.map((e) => `src/a.${e}`);
    for (const rel of files) writeFileSync(join(dir, rel), "export {};\n");
    const compilerOptions = { allowJs: true, noEmit: true, types: [] };
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions, ...config }));
    const [six, seven] = [6, 7].map((major) => {
      const tsc = join(packages, `typescript-${major}/bin/tsc`);
      const { stdout } = spawnSync("node", [tsc, "-p", dir, "--listFilesOnly"], {
        encoding: "utf8",
      });
      const lines = stdout.split(/\r?\n/);
      return files.filter((rel) => lines.some((l) => l.endsWith(`/${rel}`)));
    });
    expect(six).not.toEqual([]);
    expect(seven).toEqual(six);
    const owned = await Promise.all(
      files.map((rel) => configOwns(runtime, dir, "tsconfig.json", rel)),
    );
    expect(files.filter((_, i) => owned[i])).toEqual(six as string[]);
    const scan = await scanTree(runtime, p, dir);
    const scope = await p.fileScope?.(runtime, dir, scan);
    expect(files.filter((rel) => scope?.(rel) === undefined)).toEqual(six as string[]);
  });

  test("`.` is a folder only when the name of that folder has no dot", async () => {
    const config = { include: ["."], compilerOptions: { noEmit: true, types: [] } };
    for (const name of ["plain", "app.js"]) {
      const dir = join(base, name);
      mkdirSync(dir);
      writeFileSync(join(dir, "a.ts"), "export {};\n");
      writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config));
      const tsc = join(packages, "typescript-7/bin/tsc");
      const { stdout } = spawnSync("node", [tsc, "-p", dir, "--listFilesOnly"], {
        encoding: "utf8",
      });
      expect(stdout.includes(`/${name}/a.ts`)).toBe(name === "plain");
      expect(await configOwns(runtime, dir, "tsconfig.json", "a.ts")).toBe(name === "plain");
    }
  });

  test("a config that cannot be read in full does not own a dot folder", async () => {
    const tree = { "a.ts": "", ".sb/a.ts": "" };
    const known = { ".sb/a.ts": "isolated", "a.ts": "-" };
    expect(await scopes({ ...tree, "tsconfig.json": { extends: "@tsconfig/none" } })).toEqual(
      known,
    );
    expect(await scopes({ ...tree, "tsconfig.json": { include: ["../../x"] } })).toEqual(known);
  });
});

describe("files in build folders", () => {
  /** What the scan makes of each file under a build folder, in a git work tree. */
  async function built(tree: Record<string, string | object>) {
    const root = join(base, `r${n++}`);
    for (const [rel, text] of Object.entries(tree)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), typeof text === "string" ? text : JSON.stringify(text));
    }
    spawnSync("git", ["init", "-q"], { cwd: root });
    const scan = await scanTree(runtime, p, root);
    return {
      source: [...scan.buildSources].sort(),
      unknown: scan.unknown.map((f) => `${f.path} in ${f.dir}`).sort(),
      projects: [...scan.projectDirs].sort(),
    };
  }

  test("source by the nearest config, output by outDir, unknown in no config", async () => {
    expect(
      await built({
        "tsconfig.json": { include: ["src"], compilerOptions: { outDir: "dist" } },
        "src/build/plan.ts": "",
        "src/build/plan.d.ts": "",
        "dist/base.js": "",
        "dist/base.d.ts": "",
        "dist/package.json": "{}",
        "build/gen.js": "",
        "packages/build/tsconfig.json": {},
        "packages/build/x.ts": "",
        "node_modules/build/y.ts": "",
      }),
    ).toEqual({
      source: ["packages/build/x.ts", "src/build/plan.d.ts", "src/build/plan.ts"],
      unknown: ["build/gen.js in build"],
      projects: ["", "packages/build"],
    });
  });

  test("no include and no exclude: outDir and declarationDir are left out", async () => {
    expect(
      await built({
        "tsconfig.json": { compilerOptions: { outDir: "./dist", declarationDir: "build/types" } },
        "dist/a.d.ts": "",
        "build/types/a.d.ts": "",
        "build/tool.ts": "",
      }),
    ).toMatchObject({ source: ["build/tool.ts"], unknown: [] });
  });

  test("outDir of a build config of its own, and of an extended one", async () => {
    expect(
      await built({
        "tsconfig.json": {},
        "tsconfig.build.json": { extends: "./tsconfig.json", compilerOptions: { outDir: "dist" } },
        "dist/a.d.ts": "",
        "base.json": { compilerOptions: { outDir: "${configDir}/dist" } },
        "p/tsconfig.json": { extends: "../base.json" },
        "p/dist/a.d.ts": "",
      }),
    ).toMatchObject({ source: [], unknown: [] });
  });

  test("no config at all: unknown", async () => {
    expect(await built({ "a.js": "", "build/b.js": "" })).toMatchObject({
      source: [],
      unknown: ["build/b.js in build"],
    });
  });
});
