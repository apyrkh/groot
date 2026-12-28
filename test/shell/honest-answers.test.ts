// A reading command gives the whole answer, or a note that says what is missing.
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runShell } from "../../src/shell/shell";
import { TSCONFIG, type TempOptions } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";
import { ALIAS_FILES, ALIAS_LINKS, PATHS_FILES, PLAIN_FILES } from "./alias-files";
import { ENGINES, tempShell } from "./temp-shell";

const golden = (name: string, text: string) =>
  expectGoldenIn(join(import.meta.dir, "golden"), name, text);

const open: { cleanup(): Promise<void> }[] = [];
const locked: string[] = [];
afterEach(async () => {
  for (const f of locked.splice(0)) chmodSync(f, 0o755);
  for (const p of open.splice(0)) await p.cleanup();
});
function shell(
  engine: (typeof ENGINES)[number],
  files: Record<string, string>,
  opts: TempOptions = {},
) {
  const p = tempShell(engine, files, opts);
  open.push(p);
  return p;
}
type Shell = ReturnType<typeof shell>;

/** The answer of a call that must work. */
async function answer(p: Shell, ...argv: string[]): Promise<string> {
  const out = await p.sh(...argv);
  expect(out).toMatchObject({ code: 0, stderr: "" });
  return out.stdout;
}
/** `path:line` of each reference of a `refs --snippets` answer. */
function places(text: string): string[] {
  let file = "";
  return text.split("\n").flatMap((l) => {
    if (/^\S+\.[cm]?[jt]s$/.test(l)) file = l;
    const m = /^ {2}(\d+):\d+ /.exec(l);
    return m ? [`${file}:${m[1]}`] : [];
  });
}
const refs = async (p: Shell, name: string) => {
  const text = await answer(p, "refs", name, "--snippets");
  return { text, places: [...new Set(places(text))] };
};
const B = "packages/b/src/index.ts";
const C = "packages/c/src/index.ts";
const A = "packages/a/src/index.ts";

for (const engine of ENGINES) {
  describe(`uses under another name (${engine})`, () => {
    test("renamed exports, default exports and what is exported again", async () => {
      const p = shell(engine, ALIAS_FILES, { links: ALIAS_LINKS });
      expect((await refs(p, "innerName")).places).toEqual([
        `${A}:2`,
        `${B}:1`,
        `${B}:2`,
        `${B}:5`,
        `${C}:1`,
        `${C}:2`,
        "packages/d/src/index.ts:2",
      ]);
      expect((await refs(p, "deep")).places).toEqual([`${A}:5`, `${A}:8`, `${B}:1`, `${B}:2`]);
      expect((await refs(p, "buttonImpl")).places).toEqual([`${A}:3`, `${B}:1`, `${B}:2`]);
      expect((await refs(p, "helperImpl")).places).toEqual([
        "packages/a/src/helper.ts:2",
        `${A}:4`,
        `${A}:7`,
        `${B}:1`,
        `${B}:2`,
      ]);
    });

    test("a default export: imports of any name, `ns.default` and `import()`", async () => {
      const p = shell(engine, ALIAS_FILES, { links: ALIAS_LINKS });
      const { text, places: found } = await refs(p, "makeWidget");
      const D = "packages/d/src/index.ts";
      const all = [`${B}:1`, `${B}:2`, `${B}:4`, `${C}:1`, `${C}:2`, `${D}:2`, `${D}:3`];
      expect(found).toEqual(all);
      expect(text).not.toContain("not searched");
      expect(await answer(p, "brief", "makeWidget")).toContain("8 refs in 3 files");
    });

    test("refs --tests finds tests that use another name, with the notes of refs", async () => {
      const p = shell(
        engine,
        {
          ...ALIAS_FILES,
          "packages/c/src/index.test.ts":
            'import build from "@m/a";\ntest("builds", () => {\n  build(1);\n});\n',
          "build/gen.js": "makeWidget();\n",
        },
        { links: ALIAS_LINKS, git: "init" },
      );
      const out = await answer(p, "refs", "makeWidget", "--tests");
      expect(out).toContain("builds");
      expect(out).toEndWith(
        '(1 file under build names "makeWidget" and was not searched: groot grep makeWidget build)\n',
      );
    });

    test("impl goes on from the types it finds", async () => {
      const p = shell(engine, ALIAS_FILES, { links: ALIAS_LINKS });
      const out = await answer(p, "impl", "Shape");
      expect(out).toContain(`${B}:3`);
      expect(out).toContain(`${C}:3`);
      expect(out).not.toContain("\n(");
    });

    test("impl in more projects than one answer of the server covers", async () => {
      const files: Record<string, string> = {
        "package.json": "{}",
        "p/base/tsconfig.json": TSCONFIG,
        "p/base/src/x.ts": "export interface Shape { area(): number }\n",
      };
      for (let i = 10; i < 22; i++) {
        files[`p/u${i}/tsconfig.json`] = TSCONFIG;
        files[`p/u${i}/src/x.ts`] =
          `import type { Shape } from "../../base/src/x";\nexport class C${i} implements Shape { area() { return 1; } }\n`;
      }
      expect(await answer(shell(engine, files), "impl", "Shape")).toStartWith(
        "Shape: 12 implementations",
      );
    });

    test("through a `paths` key, a pattern key and a folder import", async () => {
      const p = shell(engine, PATHS_FILES);
      expect((await refs(p, "kitMain")).places).toEqual([
        "apps/folder/src/main.ts:1",
        "apps/folder/src/main.ts:2",
        "apps/star/src/main.ts:1",
        "apps/star/src/main.ts:2",
        "apps/web/src/main.ts:1",
        "apps/web/src/main.ts:2",
      ]);
    });

    test("CommonJS with no project config", async () => {
      const p = shell(engine, PLAIN_FILES);
      expect((await refs(p, "makeWidget")).places).toEqual([
        "lib/use.js:1",
        "lib/use.js:2",
        "lib/widget.js:2",
        "test/w.test.js:1",
        "test/w.test.js:2",
      ]);
    });

    test("CommonJS through the folder of the package, with two exports at once", async () => {
      const p = shell(engine, {
        "package.json": '{"name":"plain","main":"lib/app.js"}\n',
        "lib/app.js": "function createApp() {}\nexports = module.exports = createApp;\n",
        "test/app.js": 'const make = require("..");\nmake();\n',
      });
      expect((await refs(p, "createApp")).places).toEqual([
        "lib/app.js:2",
        "test/app.js:1",
        "test/app.js:2",
      ]);
    });

    test("a default export through a key of `imports` and through a namespace", async () => {
      const p = shell(engine, {
        "package.json":
          '{"name":"r","type":"module","imports":{"#db":"./src/database/client.ts"}}\n',
        "src/tsconfig.json": TSCONFIG,
        "src/database/client.ts": "export default function connect() { return 1; }\n",
        "src/index.ts": 'export * as db from "./database/client";\n',
        "test/tsconfig.json": TSCONFIG,
        "test/src/a.ts": 'import open from "#db";\nexport const t = open();\n',
        "app/tsconfig.json": TSCONFIG,
        "app/src/a.ts":
          'import { db as d } from "../../src/index";\nexport const c = d.default();\n',
        "web/tsconfig.json": TSCONFIG,
        "web/src/a.ts": 'export { db as store } from "../../src/index";\n',
        "web2/tsconfig.json": TSCONFIG,
        "web2/src/a.ts":
          'import { store } from "../../web/src/a";\nexport const w = store.default();\n',
      });
      expect((await refs(p, "connect")).places).toEqual([
        "app/src/a.ts:2",
        "test/src/a.ts:1",
        "test/src/a.ts:2",
        "web2/src/a.ts:2",
      ]);
    });

    test("impl asks from a use in a file that was not open", async () => {
      const p = shell(engine, {
        "package.json": "{}",
        "a/tsconfig.json": TSCONFIG,
        "a/src/x.ts": "export class Base {}\n",
        "b/tsconfig.json": TSCONFIG,
        // The first file in the project that names it; the implementation is in the second.
        "b/src/a.ts": "// Base\nexport const n = 1;\n",
        "b/src/z.ts": 'import { Base } from "../../a/src/x";\nexport class Sub extends Base {}\n',
      });
      expect(await answer(p, "impl", "Base")).toContain("b/src/z.ts:2");
    });

    test("mv lists the lines of package.json and the project configs that name the file", async () => {
      const files = {
        "package.json": '{"private":true,"bin":{"x":"./packages/a/src/cli.ts"}}\n',
        "packages/a/package.json":
          '{\n  "name": "a",\n  "main": "./src/cli.ts",\n  "types": "src/cli",\n  "module": "./dist/cli.js"\n}\n',
        "packages/a/tsconfig.json": TSCONFIG,
        "packages/a/src/cli.ts": "export const one = 1;\n",
        "packages/a/src/other.ts": 'import { one } from "./cli";\nexport const s = one;\n',
        "packages/b/tsconfig.json":
          '{\n  "compilerOptions": { "strict": true,\n    "paths": { "@a": ["../a/src/cli.ts"] }\n  },\n  "files": ["../a/src/cli.ts"]\n}\n',
      };
      const p = shell(engine, files);
      const dry = await answer(
        p,
        "mv",
        "packages/a/src/cli.ts",
        "packages/a/src/main.ts",
        "--dry-run",
      );
      const out = await answer(p, "mv", "packages/a/src/cli.ts", "packages/a/src/main.ts");
      const list = out.slice(out.indexOf("text mentions"));
      // Only the import differs: it is shown as it is in the file.
      expect(dry.slice(dry.indexOf("text mentions")).split("\n").slice(0, 6)).toEqual(
        list.split("\n").slice(0, 6),
      );
      golden("mv-configs", list);
      expect(readFileSync(p.path("packages/a/package.json"), "utf8")).toBe(
        files["packages/a/package.json"],
      );
    });

    test("rename keeps the other name and leaves its uses alone", async () => {
      const p = shell(engine, ALIAS_FILES, { links: ALIAS_LINKS });
      const outs: string[] = [];
      for (const [from, to] of [
        ["innerName", "inner"],
        ["makeWidget", "make"],
        ["buttonImpl", "button"],
        ["helperImpl", "help"],
        ["deep", "deeper"],
      ] as const)
        outs.push(await answer(p, "rename", from, to));
      golden("rename-other-name", outs.join("---\n"));
      expect(readFileSync(p.path(B), "utf8")).toBe(ALIAS_FILES[B] as string);
      expect(readFileSync(p.path(C), "utf8")).toBe(ALIAS_FILES[C] as string);
      const check = await p.sh("check", A, B, C, "packages/d/src/index.ts");
      expect(check.stdout).toContain("clean");
      expect(check.code).toBe(0);
    });

    test("mv updates imports by a `paths` key, a package name and a folder", async () => {
      const p = shell(engine, PATHS_FILES);
      const out = await answer(
        p,
        "mv",
        "libs/ui/src/index.ts",
        "libs/ui/src/other.ts",
        "--dry-run",
      );
      expect(out).toContain("3 edits in 3 files");
      const q = shell(
        engine,
        {
          ...ALIAS_FILES,
          "packages/a/package.json":
            '{"name":"@m/a","type":"module","exports":{".":"./src/index.ts","./kit":"./src/button.ts"}}\n',
          "packages/d/src/index.ts": 'import b from "@m/a/kit";\nexport const d = b();\n',
        },
        { links: ALIAS_LINKS },
      );
      const entry = await answer(q, "mv", A, "packages/a/src/entry.ts", "--dry-run");
      expect(entry).toContain(`${B}: 1:`);
      const kit = await answer(
        q,
        "mv",
        "packages/a/src/button.ts",
        "packages/a/src/x.ts",
        "--dry-run",
      );
      expect(kit).toContain("packages/d/src/index.ts: 1:");
    });
  });

  const MIXED = {
    ...ALIAS_FILES,
    "packages/d/tsconfig.json":
      '{"compilerOptions":{"strict":true,"module":"commonjs","moduleResolution":"node10","ignoreDeprecations":"6.0","baseUrl":".","noEmit":true},"include":["src"]}\n',
    "packages/a/src/index.ts": 'export function namedThing(): string { return "x"; }\n',
    "packages/b/src/index.ts":
      'import { namedThing } from "@m/a";\nexport const b = namedThing();\n',
    "packages/c/src/index.ts":
      'import { namedThing } from "@m/a";\nexport const c = namedThing();\n',
    "packages/d/src/index.ts":
      'import { namedThing } from "@m/a";\nexport const d = namedThing();\n',
  };
  test(`TypeScript 6 and 7 configs in one repo: the first call answers (${engine})`, async () => {
    const outs: string[] = [];
    for (const argv of [
      ["refs", "namedThing"],
      ["def", "namedThing"],
      ["brief", "namedThing"],
      ["rename", "namedThing", "other"],
    ]) {
      // A new server for each command, as in a shell.
      const p = shell(engine, MIXED, { links: ALIAS_LINKS });
      outs.push(await answer(p, ...argv));
    }
    golden("mixed-configs", outs.join("---\n"));
  });

  describe(`folders named build and dist (${engine})`, () => {
    const files = (config: object): Record<string, string> => ({
      "package.json": '{"name":"bld"}\n',
      "tsconfig.json": JSON.stringify(config),
      "src/base.ts": "export function base() { return 1; }\nexport function both() {}\n",
      "src/main.ts": 'import { makePlan } from "./build/plan";\nmakePlan();\n',
      "src/build/plan.ts":
        'import { base } from "../base";\nexport function makePlan() { return base(); }\n',
      "packages/build/package.json": '{"name":"@x/build"}\n',
      "packages/build/tsconfig.json": TSCONFIG,
      "packages/build/src/index.ts":
        'import { base } from "../../../src/base";\nexport const pk = base();\n',
      "dist/base.js": "export function base() { return 1; }\nexport function both() {}\n",
      "dist/base.d.ts": "export declare function base(): number;\n",
      "dist/package.json": '{"type":"module"}\n',
      "build/gen.js": "export function onlyScript() { return 1; }\nexport function both() {}\n",
      "node_modules/dep/index.ts": "export function base() {}\n",
    });
    const compilerOptions = {
      strict: true,
      module: "esnext",
      moduleResolution: "bundler",
      target: "es2022",
      outDir: "dist",
    };
    for (const [what, config] of [
      ["with include", { compilerOptions, include: ["src"] }],
      ["without include", { compilerOptions }],
    ] as const)
      test(`source is found and edited, output is not, a script is named (${what})`, async () => {
        const p = shell(engine, files(config), { git: "init" });
        golden(
          "build-folders",
          [
            await answer(p, "def", "makePlan"),
            await answer(p, "def", "base"),
            await answer(p, "refs", "base"),
            await answer(p, "refs", "both"),
            await answer(p, "def", "both"),
            await answer(p, "mv", "src/base.ts", "src/lib/base.ts", "--dry-run"),
            await answer(p, "rename", "base", "root"),
          ].join("---\n"),
        );
        expect(readFileSync(p.path("dist/base.js"), "utf8")).toContain("base");
        const none = await p.sh("def", "onlyScript");
        expect(none).toMatchObject({ code: 1, stdout: "" });
        expect(none.stderr).toBe(
          'no symbol named "onlyScript"; try: groot symbols onlyScript\n(1 file under build names "onlyScript" and was not searched: groot grep onlyScript build)',
        );
        const to = await p.sh("mv", "src/main.ts", "src/build/main.ts");
        expect(to.stderr).toContain("groot does not move files under build");
        const grep = await answer(p, "grep", "makePlan");
        expect(grep).toContain("src/build/plan.ts");
        expect(grep).not.toContain("left out");
      });

    test("a component file of a source folder is counted, one of the output is not", async () => {
      const p = shell(
        engine,
        {
          ...files({ compilerOptions, include: ["src"] }),
          "packages/build/src/App.vue": "<script>base()</script>\n",
          "dist/App.vue": "<script>base()</script>\n",
        },
        { git: "init" },
      );
      const note = "(also 1 text mention in packages/build/src/App.vue, not checked";
      expect(await answer(p, "refs", "base")).toContain(`${note})`);
      expect(await answer(p, "rename", "base", "root")).toContain(`${note}, not renamed)`);
    });

    test("without git they are left out by name", async () => {
      const p = shell(engine, files({ compilerOptions, include: ["src"] }));
      expect((await p.sh("def", "makePlan")).code).toBe(1);
    });
  });

  test(`UTF-16 files are read (${engine})`, async () => {
    const p = shell(engine, {
      "src/a.ts": "export const widget = 1;\n",
      "src/b.ts": 'import { widget } from "./a";\nexport const w8 = widget;\n',
    });
    const text = '\uFEFFimport { widget } from "./a";\nexport const w16 = widget;\n';
    writeFileSync(p.path("src/le.ts"), Buffer.from(text, "utf16le"));
    writeFileSync(p.path("src/be.ts"), Buffer.from(text, "utf16le").swap16());
    const { text: out } = await refs(p, "widget");
    expect(out).toContain("widget: 6 refs in 3 files\n");
    expect(out).toContain("export const w16 = widget;");
    expect(await answer(p, "grep", "w16")).toStartWith("2 hits in 2 files\n");
    const rename = await p.sh("rename", "widget", "w");
    expect(rename).toMatchObject({ code: 1, stdout: "" });
    expect(rename.stderr).toContain("src/be.ts is not valid UTF-8 text");
    expect(readFileSync(p.path("src/a.ts"), "utf8")).toContain("widget");
  });
}

// Root reads everything.
describe.skipIf(process.getuid?.() === 0)("files that cannot be read", () => {
  const FILES = {
    "src/a.ts": "export interface Widget { a: number }\n",
    "src/b.ts": 'import type { Widget } from "./a";\nexport class W implements Widget { a = 1; }\n',
    "src/closed.ts": "export const other = 1;\n",
    "src/sub/c.ts": "export const third = 1;\n",
  };
  const start = (...rels: string[]) => {
    const p = shell("tsgo", FILES);
    for (const rel of rels) {
      chmodSync(p.path(rel), 0);
      locked.push(p.path(rel));
    }
    return p;
  };

  test("refs, brief, impl, def, hover and 'no symbol' name them", async () => {
    const p = start("src/closed.ts", "src/sub");
    const note = "(could not read src/closed.ts, src/sub; uses there may be missing)";
    for (const cmd of ["refs", "brief", "impl", "def", "hover"])
      expect((await answer(p, cmd, "Widget")).trimEnd().split("\n").at(-1)).toBe(note);
    expect((await p.sh("def", "gone")).stderr).toBe(
      `no symbol named "gone"; try: groot symbols gone\n${note}`,
    );
  });

  test("grep names them, also with no hits; a file given by name is an error", async () => {
    const p = start("src/closed.ts", "src/sub");
    golden(
      "grep-unread",
      `${await answer(p, "grep", "Widget")}---\n${await answer(p, "grep", "nothing")}---\n${await answer(p, "grep", "Widget", "src/b.ts")}`,
    );
    const named = await p.sh("grep", "x", "src/closed.ts");
    expect(named).toEqual({ stdout: "", stderr: "could not read src/closed.ts", code: 1 });
  });
});

describe("the root outside git", () => {
  const WORKSPACE = {
    "home/r/package.json": '{"private":true,"workspaces":["packages/*"]}\n',
    "home/r/packages/a/package.json": '{"name":"a"}\n',
    "home/r/packages/a/tsconfig.json": TSCONFIG,
    "home/r/packages/a/src/index.ts": "export const shared = 1;\n",
    "home/r/packages/b/package.json": '{"name":"b"}\n',
    "home/r/packages/b/tsconfig.json": TSCONFIG,
    "home/r/packages/b/src/index.ts":
      'import { shared } from "../../a/src/index";\nexport const z = shared;\n',
  };
  const at = (p: Shell, cwd: string, ...argv: string[]) =>
    runShell({ ...p.deps, cwd: p.path(cwd), home: p.path("home") }, argv);
  const outside = (files: Record<string, string>) =>
    shell("tsgo", { "package.json": "{}", ...files }, { git: "none" });

  test("the folder with `workspaces` or pnpm-workspace.yaml", async () => {
    const p = outside(WORKSPACE);
    const out = await at(p, "home/r/packages/a", "refs", "shared");
    expect(out.stdout).toBe(
      'shared: 2 refs in 1 file\n../b/src/index.ts\n  1:10  import { shared } from "../../a/src/index";\n  2:18  in z: export const z = shared;\n',
    );
    const { "home/r/package.json": _, ...rest } = WORKSPACE;
    const q = outside({ ...rest, "home/r/pnpm-workspace.yaml": "packages: []\n" });
    expect((await at(q, "home/r/packages/a", "refs", "shared")).stdout).toBe(out.stdout);
  });

  test("not the folder of a workspace that leaves the package out", async () => {
    const p = outside({
      "home/r/package.json": '{"workspaces":{"packages":["packages/*","!packages/no"]}}\n',
      "home/r/packages/a/x.ts": "export const shared = 1;\n",
      "home/r/old/mine/package.json": '{"name":"mine"}\n',
      "home/r/old/mine/src/a.ts": "export const shared = 1;\n",
      "home/r/scripts/b.ts": "export const other = 1;\n",
    });
    const mine = await at(p, "home/r/old/mine", "refs", "shared");
    expect(mine.stdout).toBe("no references found for shared at 1:14\n");
    // A folder with no package.json of its own belongs to the root package.
    expect((await at(p, "home/r/scripts", "def", "shared")).stdout).toContain("packages/a/x.ts");
  });

  test("a git repository first", async () => {
    const p = outside(WORKSPACE);
    mkdirSync(p.path("home/r/packages/a/.git"));
    const out = await at(p, "home/r/packages/a", "refs", "shared");
    expect(out.stdout).toBe("no references found for shared at 1:14\n");
  });

  const NOTE =
    "(no git or workspace root: only this folder was searched; run it in .. to search the whole project)";
  test("no workspace: a note when a project lies above", async () => {
    const p = outside({
      "home/r/package.json": "{}\n",
      "home/r/src/a.ts": "export interface Shared { a: number }\n",
    });
    for (const argv of [
      ["refs", "Shared"],
      ["brief", "Shared"],
      ["impl", "Shared"],
      ["rename", "Shared", "Other", "--dry-run"],
      ["mv", "a.ts", "b.ts", "--dry-run"],
    ])
      expect((await at(p, "home/r/src", ...argv)).stdout).toEndWith(`\n${NOTE}\n`);
    expect((await at(p, "home/r/src", "def", "Shared")).stdout).not.toContain(NOTE);
    expect((await at(p, "home/r/src", "refs", "gone")).stderr).toEndWith(`\n${NOTE}`);
  });

  test("a package.json in the home folder does not count", async () => {
    const p = outside({
      "home/package.json": '{"workspaces":["*"]}\n',
      "home/r/a.ts": "export const shared = 1;\n",
    });
    expect((await at(p, "home/r", "refs", "shared")).stdout).toBe(
      "no references found for shared at 1:14\n",
    );
    expect(dirname(p.path("home"))).toBe(p.dir);
  });
});
