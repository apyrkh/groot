// Forms of TypeScript that a text search reads wrong (a quote in a regex literal or in JSX
// text, a comment in a list), on the real engines.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore, type ToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import type { OutlineData } from "../../src/tools/outline";
import { copyFixture } from "../fixture-helpers";
import { root } from "../helpers";
import { parsedExports, shownExports } from "./export-truth";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const EXPORTS = `const tick = /[\`]/;
export const one = 1;
export function Note() {
  return <p>don't</p>;
}
export const Tick = () => (
  <p>
    a \` tick
    export default nothing
    export * from here
  </p>
);
export
const two = 2;
const left = 1; export const right = 2; export { left };
/* before */ export /* why */ const three = 3;
// export const no = 1;
const text = \`
export default tick
export { one as no };
\`;
export { tick as Zed, /* note, more, } */ text as W };
@Tag({ a: 1 })
export class Tagged {}
@Tag({ a: 1 }) export class SameLine {}
namespace Inner { const a = 1; export const hidden = 2; }
declare function Tag(x: object): (c: unknown, d: unknown) => void;
export default class extends Tagged {}
export type Last = typeof Inner;
`;

const SIGNATURES = `export default function parse(re = /[(]/, n = 1) {
  if (n > 1) return re;
  const x = n;
  return x;
}
export const after = (sep = /['"]/, b = 2) => {
  return [sep, b];
};
export const half = (a = 4 / 2, c = a / 4) => {
  return a + c;
};
export interface Bar<T> {
  b: T;
}
export interface Foo<T = "{">
  extends Bar<{ a: T }> {
  x: number;
}
export const foo = (f: Foo) => f.x;
`;

const SHAPES = `export interface Shape {
  area(): number;
}
export const Tick = () => <p>a \` tick</p>;
export const make = (): Shape => {
  return { area() { return 1; } };
};
export const named: Shape = {
  area: () => 2,
};
export class Box implements Shape {
  area() {
    return 3;
  }
}
export const holder = { Inner: class implements Shape { area() { return 4; } } };
`;

const BLOCKS = `{ console.log("setup"); }
/** Foo's options */ export interface Foo {
  a: { x: 1 };
  b: string;
}
/*
*/ export function run(foo: Foo) {
  return foo;
}`;

const AMBIENT = `declare module "lib" {
  interface Options {
    size?: number;
  }
  function open(o: Options): void;
}
`;

for (const engine of ["tsgo", "ts-ls"] as const)
  describe(`source forms on ${engine}`, () => {
    let fx: ReturnType<typeof copyFixture>;
    let core: ToolCore;
    const call = async (tool: string, args: Record<string, unknown>, dir = fx.dir) => {
      const res = await core.run(tool, args, { root: dir });
      expect(res.isError).toBeUndefined();
      return res;
    };

    beforeAll(() => {
      fx = copyFixture("single");
      writeFileSync(join(fx.dir, "src/exports.tsx"), EXPORTS);
      writeFileSync(join(fx.dir, "src/signatures.ts"), SIGNATURES);
      writeFileSync(join(fx.dir, "src/shapes.tsx"), SHAPES);
      writeFileSync(join(fx.dir, "src/blocks.ts"), BLOCKS);
      writeFileSync(join(fx.dir, "src/ambient.d.ts"), AMBIENT);
      core = createToolCore({
        runtime,
        logger,
        providers: [createTsProvider({ logger, engine })],
        tools: allTools,
      });
    });
    afterAll(async () => {
      await core.dispose();
      fx.cleanup();
    });

    test("--exports: regex, JSX text, comments, `export` anywhere in a line", async () => {
      const res = await call("outline", { file: "src/exports.tsx", exports: true });
      expect(res.text.split("\n")).toEqual([
        "src/exports.tsx — 13 exports",
        "  1  export const tick as Zed",
        "  2  export const one",
        "  3-5  export function Note",
        "  6-12  export function Tick",
        "  14  export const two",
        "  15  export const left, right",
        "  16  export const three",
        "  18-21  export const text as W",
        "  24  export class Tagged",
        "  25  export class SameLine",
        "  28  export default class extends Tagged {}",
        "  29  export type Last",
      ]);
    });

    test("def --no-body, labels and an interface head: brackets in literals do not count", async () => {
      const file = "src/signatures.ts";
      const def = await call("lsp_definition", { file, line: 1, symbol: "parse" });
      expect(def.text).toContain("export default function parse(re = /[(]/, n = 1) {");
      expect(def.text).not.toContain("return re");
      const { text } = await call("outline", { file });
      expect(text).toContain("export function after");
      expect(text).toContain("export function half");
      expect((await call("outline", { file, depth: 3 })).text).toContain(
        "15-18  export interface Foo\n    17  property x\n",
      );
      const hover = await call("lsp_hover", { file, line: 19, symbol: "f" });
      expect(hover.text).toContain('Foo<T = "{"> extends Bar<{ a: T }>');
      expect(hover.text).toContain("src/signatures.ts:15\n  17  x: number;\n");
    });

    test("impl of a member below JSX text", async () => {
      const { text } = await call("lsp_definition", {
        file: "src/shapes.tsx",
        line: 2,
        symbol: "area",
        kind: "implementation",
      });
      expect(text).toContain("src/shapes.tsx:9:");
      expect(text).toContain("src/shapes.tsx:12:");
      expect(text).toContain("src/shapes.tsx:16:");
      expect(text).not.toContain("src/shapes.tsx:6:");
      expect(text).toContain("(1 object literal without a name left out)");
    });

    test("a file that starts with a block; comments on the line of a declaration", async () => {
      const file = "src/blocks.ts";
      const { text } = await call("outline", { file, depth: 3 });
      expect(text.split("\n").slice(1)).toEqual([
        "  2-5  export interface Foo",
        "    3  property a",
        "    4  property b",
        "  7-9  export function run",
      ]);
      const def = await call("lsp_definition", { file, line: 7, symbol: "run" });
      expect(def.text).toContain("export function run(foo: Foo) {");
      expect(def.text).not.toContain("return foo");
    });

    test("impl of a member of an interface in an ambient module", async () => {
      const { text } = await call("lsp_definition", {
        file: "src/ambient.d.ts",
        line: 3,
        symbol: "size",
        kind: "implementation",
      });
      expect(text).toContain("src/ambient.d.ts:3:5");
    });

    test("the exports of src/ are those of the TypeScript parser", async () => {
      const src = join(root, "src");
      const files = (readdirSync(src, { recursive: true }) as string[]).filter(
        // lint-rules.test.ts writes short-lived probe folders into src/ at the same time.
        (f) => f.endsWith(".ts") && !f.includes("__probe_"),
      );
      for (const f of files) {
        const file = join(src, f);
        const { data } = await call("outline", { file }, root);
        expect({ f, exports: shownExports(data as OutlineData) }).toEqual({
          f,
          exports: parsedExports(file, readFileSync(file, "utf8")),
        });
      }
    });
  });
