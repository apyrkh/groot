// A rename that keeps the old name in a place: the new name stands on the right side, and the
// command that the answer gives goes on from there.
import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { expectGoldenIn } from "../tools/golden";
import { ENGINES, tempShell } from "./temp-shell";

/** A file that takes `Boom` from `./lib`, and a line of it after `Boom` is `Crash`. */
const USES: Record<string, [text: string, line: string]> = {
  dynamic: [
    'const { Boom } = await import("./lib");\nconsole.log(Boom);\nexport {};\n',
    'const { Crash: Boom } = await import("./lib");',
  ],
  then: [
    'export const p = import("./lib").then(({ Boom }) => new Boom());\n',
    "({ Crash: Boom }) => new Boom()",
  ],
  namespace: [
    'import * as lib from "./lib";\nconst { Boom } = lib;\nexport { Boom };\n',
    "const { Crash: Boom } = lib;",
  ],
  fallback: [
    'import * as lib from "./lib";\nconst { Boom = class {} } = lib;\nexport const b = Boom;\n',
    "const { Crash: Boom = class {} } = lib;",
  ],
  nested: [
    'import * as lib from "./lib";\nconst { a: { Boom }, ...rest } = { a: lib };\nexport const b = [Boom, rest];\n',
    "const { a: { Crash: Boom }, ...rest }",
  ],
  parameter: [
    'import type * as lib from "./lib";\nexport const f = ({ Boom }: typeof lib) => new Boom();\n',
    "({ Crash: Boom }: typeof lib) => new Boom()",
  ],
  loop: [
    'import * as lib from "./lib";\nfor (const { Boom } of [lib]) new Boom();\n',
    "for (const { Crash: Boom } of [lib]) new Boom();",
  ],
  assigned: [
    'import * as lib from "./lib";\nlet Boom: typeof lib.Boom;\n({ Boom } = lib);\nexport const b = Boom;\n',
    "({ Crash: Boom } = lib);",
  ],
  literal: [
    'import { Boom } from "./lib";\nexport const o = { Boom };\nexport const b = new o.Boom();\n',
    "const o = { Boom: Crash };",
  ],
  both: [
    'import * as lib from "./lib";\nexport function g() { const { Boom } = lib; return { Boom }; }\nexport const b = g().Boom;\n',
    "{ const { Crash: Boom } = lib; return { Boom }; }",
  ],
  exported: [
    'import { Boom } from "./lib";\nexport { Boom };\nexport default { Boom };\n',
    "export default { Boom: Crash };",
  ],
};

const LIBS: Record<string, string> = {
  "a class": "export class Boom extends Error {}\n",
  "an abstract class and its namespace":
    "export abstract class Boom { x = 1 }\nexport namespace Boom { export const z = 1 }\n",
  "a class with an interface":
    "export class Boom { x = 1 }\nexport interface Boom { y?: number }\n",
  "a class expression": "export const Boom = class { x = 1 };\n",
  "a default class": "export default class Boom { x = 1 }\nexport { Boom };\n",
};

const JS = {
  "tsconfig.json": '{"compilerOptions":{"allowJs":true,"checkJs":true,"noEmit":true}}\n',
};

for (const engine of ENGINES)
  describe(`the sides of a kept name (${engine})`, () => {
    for (const [what, lib] of Object.entries(LIBS))
      test(what, async () => {
        const files = Object.keys(USES).map((name) => `src/${name}.ts`);
        const p = tempShell(engine, {
          "src/lib.ts": lib,
          ...Object.fromEntries(Object.entries(USES).map(([n, [text]]) => [`src/${n}.ts`, text])),
        });
        afterAll(() => p.cleanup());
        // The columns move with the longer text.
        const errors = async () =>
          (await p.sh("check", "src/lib.ts", ...files)).stdout.replace(/:\d+ {2}/g, " ");
        const before = await errors();
        const out = await p.sh("rename", "Boom", "Crash", "src/lib.ts:1");
        expect(out).toMatchObject({ code: 0, stderr: "" });
        // An export list keeps the old name for all who import it.
        const alias = lib.includes("export { Boom }");
        for (const [name, [text, line]] of Object.entries(USES))
          expect(readFileSync(p.path(`src/${name}.ts`), "utf8")).toContain(alias ? text : line);
        expect(await errors()).toBe(before);
      });

    test("a class in JavaScript", async () => {
      const p = tempShell(engine, {
        ...JS,
        "src/lib.js": "class Boom { x = 1 }\nmodule.exports = { Boom };\n",
        "src/use.js": 'const { Boom } = require("./lib");\nexports.b = new Boom();\n',
      });
      afterAll(() => p.cleanup());
      const out = await p.sh("rename", "Boom", "Crash", "src/lib.js:1");
      expect(out).toMatchObject({ code: 0, stderr: "" });
      expect(readFileSync(p.path("src/lib.js"), "utf8")).toContain("{ Boom: Crash }");
      expect(readFileSync(p.path("src/use.js"), "utf8")).toContain("const { Boom } = require");
    });

    test("a name of a package is no place to go on", async () => {
      const p = tempShell(engine, {
        "node_modules/pkg/index.d.ts": "export declare const check: number;\n",
        "node_modules/pkg/package.json": '{"name":"pkg","types":"index.d.ts"}\n',
        "tsconfig.json": '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"}}\n',
        "src/a.ts": 'import { check } from "pkg";\nexport const c = check;\n',
      });
      afterAll(() => p.cleanup());
      const out = await p.sh("rename", "check", "verify", "src/a.ts:1");
      expect(out.stdout).toBe(
        "Renamed check → verify: 2 edits in 1 file (applied)\nsrc/a.ts: 1:10, 2:18\n",
      );
      expect(readFileSync(p.path("src/a.ts"), "utf8")).toContain("{ check as verify }");
    });

    test("both names of a shorthand are the class: one new name", async () => {
      const p = tempShell(engine, {
        "src/lib.ts": "export class Boom { x = 1 }\n",
        "src/mock.ts":
          'import type * as lib from "./lib";\nimport { Boom } from "./lib";\nexport const a: typeof lib = { Boom };\nexport const b = { Boom } satisfies Partial<typeof lib>;\nexport const c = { Boom };\n',
      });
      afterAll(() => p.cleanup());
      const out = await p.sh("rename", "Boom", "Crash", "src/lib.ts:1");
      expect(out).toMatchObject({ code: 0, stderr: "" });
      expect(readFileSync(p.path("src/mock.ts"), "utf8")).toBe(
        'import type * as lib from "./lib";\nimport { Crash } from "./lib";\nexport const a: typeof lib = { Crash };\nexport const b = { Crash } satisfies Partial<typeof lib>;\nexport const c = { Boom: Crash };\n',
      );
      expect((await p.sh("check", "src/mock.ts")).code).toBe(0);
    });

    test("one name starts with the other", async () => {
      for (const [from, to] of [
        ["BoomError", "Boom"],
        ["Boom", "BoomError"],
      ] as const) {
        const p = tempShell(engine, {
          "src/lib.ts": `export class ${from} { x = 1 }\n`,
          "src/use.ts": `const { ${from} } = await import("./lib");\nexport const o = { ${from} };\n`,
        });
        afterAll(() => p.cleanup());
        const out = await p.sh("rename", from, to, "src/lib.ts:1");
        expect(out).toMatchObject({ code: 0, stderr: "" });
        expect(readFileSync(p.path("src/use.ts"), "utf8")).toStartWith(
          `const { ${to}: ${from} } =`,
        );
      }
    });

    test("no side is right: refused", async () => {
      const text =
        'import type { T } from "./t";\nexport const f = ({ boom }: Pick<T, "boom">) => boom;\n';
      const p = tempShell(engine, {
        "src/t.ts": "export interface T { boom: number }\n",
        "src/a.ts": text,
      });
      afterAll(() => p.cleanup());
      expect(await p.sh("rename", "boom", "crash", "src/t.ts:1")).toEqual({
        stdout: "",
        stderr:
          'rename not started, nothing written: at src/a.ts:2 the language server does not take the new name for the renamed symbol (often a type there still asks for "boom"). Change these lines by hand first, then rename again',
        code: 1,
      });
      expect(readFileSync(p.path("src/a.ts"), "utf8")).toBe(text);
    });

    test("an exported alias and a local go on when the new name is there already", async () => {
      const p = tempShell(engine, {
        "src/lib.ts": "export class Boom { x = 1 }\n",
        "src/all.ts":
          'import { Boom } from "./lib";\nexport const b = new Boom();\nexport { Boom };\n',
        "src/use.ts": 'import { Boom } from "./all";\nexport const u = new Boom();\n',
        "src/t.ts": "export interface T { area: number }\nexport const t: T = { area: 1 };\n",
        "src/f.ts":
          'import type { T } from "./t";\nexport const f = ({ area }: T) => area + 1;\nexport const zone = 1;\n',
        "src/capture.ts":
          'import type { T } from "./t";\nexport const g = ({ area }: T) => [1].map((zone) => zone + area);\n',
      });
      afterAll(() => p.cleanup());
      expect((await p.sh("rename", "Boom", "Crash", "src/lib.ts:1")).stdout).toContain(
        "to go on: groot rename Boom Crash src/all.ts:3:19)",
      );
      const alias = await p.sh("rename", "Boom", "Crash", "src/all.ts:3:19");
      expect(alias).toMatchObject({ code: 0, stderr: "" });
      expect(readFileSync(p.path("src/use.ts"), "utf8")).toContain("new Crash()");
      // The property keeps its name; the variable gets the new one.
      const local = await p.sh("rename", "area", "zone2", "src/f.ts:2:36");
      expect(local).toMatchObject({ code: 0, stderr: "" });
      const again = await p.sh("rename", "area", "zone", "src/capture.ts:2:64");
      expect(again.stderr).toContain("1 place would change meaning: src/capture.ts:2");
    });

    test("a local that takes a name of another file", async () => {
      const p = tempShell(engine, {
        "src/t.ts": "export interface T { area: number }\n",
        "src/f.ts": 'import type { T } from "./t";\nexport const f = ({ area }: T) => area + 1;\n',
        "src/g.ts":
          'import type { T } from "./t";\nexport const g = (t: T, zone: number) => t.area + zone;\n',
      });
      afterAll(() => p.cleanup());
      const out = await p.sh("rename", "area", "zone", "src/f.ts:2:36");
      expect(out).toMatchObject({ code: 0, stderr: "" });
      expect(readFileSync(p.path("src/f.ts"), "utf8")).toContain("({ area: zone }: T) => zone + 1");
    });

    test("the commands for one line work one after the other", async () => {
      const p = tempShell(engine, {
        "src/a.ts":
          "export class Boom { x = 1 }\nexport const q = { a: { Boom }, l: [{ Boom }] };\n",
      });
      afterAll(() => p.cleanup());
      const { stdout } = await p.sh("rename", "Boom", "Crash", "src/a.ts:1");
      const next = [...stdout.matchAll(/^groot (rename .+)$/gm)].map((m) => m[1] as string);
      expect(next).toHaveLength(2);
      for (const c of next)
        expect(await p.sh(...c.split(" "))).toMatchObject({ code: 0, stderr: "" });
    });

    test("the command after a kept name runs, for one place and for several", async () => {
      const p = tempShell(engine, {
        "src/lib.ts": "export class Boom extends Error {}\nexport const wide = 1;\n",
        "src/one.ts": 'const { Boom } = await import("./lib");\nthrow new Boom();\nexport {};\n',
        "src/two.ts":
          'import * as lib from "./lib";\nexport const f = () => { const { wide } = lib; return wide; };\nexport const g = () => { const { wide } = lib; return wide; };\n',
      });
      afterAll(() => p.cleanup());
      const golden = (name: string, text: string) =>
        expectGoldenIn(`${import.meta.dir}/golden`, name, text);
      const commands = (text: string) =>
        [...text.matchAll(/groot (rename [^\n);]+)/g)].map((m) => (m[1] as string).split(" "));

      const dry = await p.sh("rename", "Boom", "Crash", "src/lib.ts:1", "--dry-run");
      golden("rename-kept-dry", dry.stdout);
      const one = await p.sh("rename", "Boom", "Crash", "src/lib.ts:1");
      golden("rename-kept-one", one.stdout);
      const several = await p.sh("rename", "wide", "narrow", "src/lib.ts:2");
      golden("rename-kept-several", several.stdout);
      const next = [...commands(one.stdout), ...commands(several.stdout)];
      expect(next).toHaveLength(3);
      for (const argv of next) expect(await p.sh(...argv)).toMatchObject({ code: 0, stderr: "" });
      for (const f of ["one", "two"])
        expect(readFileSync(p.path(`src/${f}.ts`), "utf8")).not.toMatch(/\b(Boom|wide)\b/);
      const check = await p.sh("check", "src/one.ts", "src/two.ts");
      expect(check.code).toBe(0);
    });
  });
