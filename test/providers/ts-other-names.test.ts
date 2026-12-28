// The names under which other files can use a symbol: what an export calls it, and the module.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanTree } from "../../src/core/dependents";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { tsExportedAs, tsModuleUses } from "../../src/providers/ts/other-names";
import { detectRuntime } from "../../src/runtime";

/** `|` marks the place of the name; one export comes without its list. */
function exportedAs(marked: string) {
  const offset = marked.indexOf("|");
  const before = marked.slice(0, offset).split("\n");
  const all = tsExportedAs(marked.replace("|", ""))?.(
    before.length - 1,
    (before.at(-1) as string).length,
  );
  return all === undefined || all.length > 1 ? all : all[0];
}

describe("what a file exports a name as", () => {
  for (const [text, name] of [
    ["export { |a };", "a"],
    ["export { |a as b };", "b"],
    ["export { a as |b };", "b"],
    ['export { |a as b } from "./x";', "b"],
    ["export type { |A as B };", "B"],
    ["export { type |A as B };", "B"],
    ["export { default as |X } from './x';", "X"],
    ["export { |default as X } from './x';", "X"],
    ['export { |a as "a b" };', "a b"],
    ["export {\n  x, // no end }\n  /* { */ |a /* as c */ as\n    b,\n};", "b"],
    ["export { exported, |a as b };", "b"],
    ["exports.b = |a;", "b"],
    ["module.exports.b = |a;", "b"],
    ["exports.b = function |a() {};", "b"],
    ["exports.|b = a;", "b"],
  ] as const)
    test(`${JSON.stringify(text)}: ${name}`, () => {
      expect(exportedAs(text)).toEqual({ name });
    });

  for (const text of [
    "export default |a;",
    "export default |a",
    "export default function |a() {}",
    "export default async function* |a() {}",
    "export default abstract class |A {}",
    "export default interface |A {}",
    "export default\n  |a;",
    "export { |a as default };",
    "export { |default } from './x';",
    "module.exports = |a;",
    "module.exports = class |A {};",
    "exports.default = |a;",
    "module.exports.default = |a;",
    "exports.|default = a;",
    "module.exports = exports = |a;",
    "exports = module.exports = function |a() {};",
    "export = |a;",
  ])
    test(`${JSON.stringify(text)}: the module`, () => {
      expect(exportedAs(text)).toBe("module");
    });

  for (const text of [
    "const x = |a;",
    "export const x = |a;",
    "export default |a();",
    "export default |a.b;",
    "export default { |a };",
    "export default memo(|a);",
    "export { x };\nconst y = { |a };",
    "export function f() { return { |a }; }",
    "module.exports = { run: |a };",
    "my.exports.x = |a;",
    "exports.x = |a.b;",
    "exports = |a;",
  ])
    test(`${JSON.stringify(text)}: no export`, () => {
      expect(exportedAs(text)).toBeUndefined();
    });
});

test("an assignment to several exports has all of them", () => {
  const names = [{ name: "b" }, { name: "a" }];
  expect(exportedAs("exports.a = exports.b = |c;")).toEqual(names);
  expect(exportedAs("module.exports = exports.b =\n  |c;")).toEqual([{ name: "b" }, "module"]);
});

const runtime = detectRuntime();
const provider = createTsProvider({
  logger: createLogger({ ...runtime, writeStderr: () => {} }, "error"),
});
const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-names-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
async function modules(files: Record<string, string | object>) {
  const root = join(base, `r${n++}`);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), typeof text === "string" ? text : JSON.stringify(text));
  }
  const scan = await scanTree(runtime, provider, root);
  /** Which of the specifiers, written in `from`, can name the module `rel`. */
  return async (rel: string, from: string, specifiers: string[]) => {
    const count = await tsModuleUses(runtime, root, scan, rel);
    return specifiers.filter((s) => count(`import x from "${s}";`, join(root, from)) > 0);
  };
}

describe("the strings that can name a module", () => {
  test("relative paths are resolved; other paths count by their end", async () => {
    const named = await modules({
      "src/ui/button.ts": "",
      "src/other/button.ts": "",
      "src/ui/index.ts": "",
      "src/app.ts": "",
    });
    expect(
      await named("src/ui/button.ts", "src/app.ts", [
        "./ui/button",
        "./ui/button.js",
        "./ui/button.ts",
        "./other/button",
        "@/ui/button",
        "~/x/button.js",
        "#button",
        "./ui/buttons",
        "@/ui/my-button",
      ]),
    ).toEqual([
      "./ui/button",
      "./ui/button.js",
      "./ui/button.ts",
      "@/ui/button",
      "~/x/button.js",
      "#button",
    ]);
    expect(
      await named("src/ui/index.ts", "src/app.ts", [
        "./ui",
        "./ui/",
        "./ui/index.js",
        "@/ui",
        "./other",
      ]),
    ).toEqual(["./ui", "./ui/", "./ui/index.js", "@/ui"]);
    expect(await named("src/ui/index.ts", "src/ui/x/deep.ts", ["..", "../", ".", "../.."])).toEqual(
      ["..", "../"],
    );
  });

  test("by package name: the entry, a subpath, a pattern, a built file", async () => {
    const files = { "src/index.ts": "", "src/kit.ts": "", "src/deep/one.ts": "", "src/x.ts": "" };
    const ask = ["@m/a", "@m/a/kit", "@m/a/d/one", "@m/a/x", "@m/ab"];
    const exact = await modules({
      ...files,
      "package.json": {
        name: "@m/a",
        exports: {
          ".": { types: "./src/index.ts", default: "./src/index.ts" },
          "./kit": "./src/kit.ts",
          "./d/*": "./src/deep/*.ts",
        },
      },
    });
    expect(await exact("src/index.ts", "a.ts", ask)).toEqual(["@m/a"]);
    expect(await exact("src/kit.ts", "a.ts", ask)).toEqual(["@m/a/kit"]);
    expect(await exact("src/deep/one.ts", "a.ts", ask)).toEqual(["@m/a/d/one"]);
    expect(await exact("src/x.ts", "a.ts", ask)).toEqual(["@m/a/x"]);

    const built = await modules({
      ...files,
      "package.json": { name: "@m/a", main: "dist/index.js" },
    });
    expect(await built("src/index.ts", "a.ts", ask)).toEqual(["@m/a"]);
    expect(await built("src/kit.ts", "a.ts", ["@m/a"])).toEqual([]);
    // A bundle with a name of its own: any source can be in it.
    const bundle = await modules({
      ...files,
      "package.json": { name: "@m/a", main: "out/all.js" },
    });
    expect(await bundle("src/kit.ts", "a.ts", ["@m/a"])).toEqual(["@m/a"]);
    const none = await modules({ "index.ts": "", "package.json": { name: "@m/a" } });
    expect(await none("index.ts", "a.ts", ["@m/a"])).toEqual(["@m/a"]);
  });

  test("not by a path into another package, nor by the bare file name", async () => {
    const files = {
      "a/package.json": { name: "@m/a", dependencies: { lib: "^1.0.0", al: "workspace:@m/a@*" } },
      "a/src/utils.ts": "",
      "b/package.json": { name: "@m/b" },
    };
    const ask = ["@m/b/utils", "lib/utils", "utils", "@m/a/utils", "al/utils", "@/utils"];
    const named = await modules(files);
    expect(await named("a/src/utils.ts", "b/x.ts", ask)).toEqual([
      "@m/a/utils",
      "al/utils",
      "@/utils",
    ]);
    const based = await modules({
      ...files,
      "a/tsconfig.json": { compilerOptions: { baseUrl: "src" } },
    });
    expect(await based("a/src/utils.ts", "a/x.ts", ["utils", "src/utils"])).toEqual([
      "utils",
      "src/utils",
    ]);
  });

  test("by the folder of a package, and by a key of `imports`", async () => {
    const named = await modules({
      "package.json": {
        main: "lib/widget.js",
        imports: { "#db": { default: "./src/client.ts" }, "#in/*": "./src/*.ts" },
      },
      "lib/widget.js": "",
      "src/client.ts": "",
      "packages/b/package.json": { name: "b", main: "./src/b.js" },
      "packages/b/src/b.js": "",
    });
    const up = ["..", "../", ".", "../lib", "../.."];
    expect(await named("lib/widget.js", "test/w.js", up)).toEqual(["..", "../"]);
    expect(await named("packages/b/src/b.js", "packages/c/x.js", ["../b", "../c", "b"])).toEqual([
      "../b",
      "b",
    ]);
    expect(await named("src/client.ts", "a.ts", ["#db", "#in/client", "#x"])).toEqual([
      "#db",
      "#in/client",
    ]);
  });

  test("by a `paths` key, also of an extended config", async () => {
    const named = await modules({
      "config/base.json": {
        compilerOptions: { baseUrl: "..", paths: { "@org/kit": ["libs/ui/src/index.ts"] } },
      },
      "tsconfig.json": { extends: "./config/base.json" },
      "app/tsconfig.json": {
        compilerOptions: { paths: { "@lib/*": ["../libs/*/src/index.ts"], "@x": ["./x"] } },
      },
      "app/x/index.ts": "",
      "libs/ui/src/index.ts": "",
    });
    const ask = ["@org/kit", "@lib/ui", "@lib/other", "@x"];
    expect(await named("libs/ui/src/index.ts", "a.ts", ask)).toEqual(["@org/kit", "@lib/ui"]);
    expect(await named("app/x/index.ts", "a.ts", ask)).toEqual(["@x"]);
  });
});
