import { describe, expect, test } from "bun:test";
import { tsOutlineExports } from "../../src/providers/ts/exports";

type Engine = "tsgo" | "ts-ls";
const LIST = /^export\s*(?:type\s*)?(?:[{*=]|default\s+[\w$]+;?$)/;

/** The export data of a file with these statements, from ranges as the engine gives them. */
function read(engine: Engine, statements: readonly string[]) {
  const text = statements.join("\n");
  const lines = text.split("\n");
  const place = (offset: number) => {
    const above = text.slice(0, offset).split("\n");
    return { line: above.length - 1, character: (above.at(-1) as string).length };
  };
  let start = 0;
  const all = statements.map((s) => {
    const from = start;
    start += s.length + 1;
    return { s, from };
  });
  const places = tsOutlineExports.find(lines).map((at) => {
    const offset = lines.slice(0, at.line).join("\n").length + (at.line > 0 ? 1 : 0) + at.character;
    const { s, from } = all.findLast((x) => x.from <= offset) as (typeof all)[number];
    const range = (a: number, b: number) => ({ start: place(a), end: place(b) });
    const own = offset === from + Math.max(0, s.search(/\bexport\b/));
    const code = /^(?:export|@)/.test(s);
    const modifiers = /^(?:@\w+\(.*?\)\s*)?export\s+(?:default|async)\b/.exec(s)?.[0].length ?? 0;
    const ranges = [
      ...(code && own && (engine === "ts-ls" || !LIST.test(s)) ? [range(offset, offset + 6)] : []),
      ...(code && engine === "ts-ls" && modifiers > 0 ? [range(from, from + modifiers)] : []),
      range(from, from + s.length),
      // The whole file starts where its first statement does.
      range(0, text.length),
    ];
    return { at, ranges };
  });
  return tsOutlineExports.read(lines, places);
}

const lineOf = (e: ReturnType<typeof read>) =>
  e.declared.map((d) => [d.range.start.line, d.range.end.line, d.isDefault]);

for (const engine of ["tsgo", "ts-ls"] as const)
  describe(`TS export statements, ranges of ${engine}`, () => {
    const exp = (...statements: string[]) => read(engine, statements);

    test("declarations, lists with aliases, default by name", () => {
      const e = exp(
        "export const a = 1;",
        "export default async function d() {\n}",
        "export declare abstract class K {}",
        "export type { T } from './t';",
        "const b = 2;",
        'export {\n  parse,\n  format as fmt, // why, }\n  b as default,\n  c as "c-d",\n};',
        "export default Store;",
        "export\nconst { x, y } = obj;",
        "@Tag({ a: 1 }) export class Tagged {}",
        "export type Id = string;",
      );
      expect(lineOf(e)).toEqual([
        [0, 0, false],
        [1, 2, true],
        [3, 3, false],
        [13, 14, false],
        [15, 15, false],
        [16, 16, false],
      ]);
      expect(e.named).toEqual([
        { name: "parse", line: 6 },
        { name: "format", alias: "fmt", line: 6 },
        { name: "b", isDefault: true, line: 6 },
        { name: "c", alias: '"c-d"', line: 6 },
        { name: "Store", isDefault: true, line: 12 },
      ]);
      expect(e.reexports).toEqual([{ line: 4, endLine: 4, text: "type { T } from './t'" }]);
      expect(e.statements.map((r) => [r.start.line, r.end.line])).toEqual([
        [4, 4],
        [6, 11],
        [12, 12],
      ]);
    });

    test("re-exports: star, star as, a list over lines, `from` on the next line", () => {
      const e = exp(
        'export * from "./a";',
        'export * as ns from "./b" with { type: "json" };',
        'export {\n  one, /* a, b */\n  two as three,\n} from "./c";',
        'export { four }\n  from "./d";',
      );
      expect(e.reexports.map((r) => [r.line, r.endLine, r.text])).toEqual([
        [0, 0, '* from "./a"'],
        [1, 1, '* as ns from "./b" with { type: "json" }'],
        [2, 5, '{ one, two as three } from "./c"'],
        [6, 7, '{ four } from "./d"'],
      ]);
      expect(e.named).toEqual([]);
    });

    test("a default without a name is `default`, with the text to show", () => {
      const e = exp(
        "export default function () {}",
        "export default class extends Base {}",
        "export default defineConfig({\n  a: 1,\n});",
        "export default class Named extends Base {}",
      );
      const named = (line: number, text: string) => ({
        name: "default",
        isDefault: true,
        line,
        text: `default ${text}`,
      });
      expect(e.named).toEqual([
        named(0, "function () {}"),
        named(1, "class extends Base {}"),
        named(2, "defineConfig({"),
      ]);
      expect(lineOf(e)).toEqual([[5, 5, true]]);
      // A name that starts with a keyword is a name.
      expect(exp("export default typeDefs;").named).toEqual([
        { name: "typeDefs", isDefault: true, line: 0 },
      ]);
    });

    test("`export =` and `export import` are entries", () => {
      expect(exp("export = lib;").named).toEqual([{ name: "export=", line: 0, text: "= lib" }]);
      expect(exp("export import w = N.q;").named).toEqual([
        { name: "import", line: 0, text: "import w = N.q" },
      ]);
    });

    test("text inside a comment, a template string or JSX is no statement", () => {
      const e = exp(
        "/*\nexport const inComment = 1;\n*/",
        "const src = `\nexport * from './x';\nexport { hidden };\n`;",
        "const j = <p>\nexport default nothing\n</p>;",
        "export const real = 1;",
      );
      expect(lineOf(e)).toEqual([[10, 10, false]]);
      expect(e.named.length + e.reexports.length).toBe(0);
    });
  });

test("an export in a module's body is not the file's", () => {
  const lines = ['declare module "*.css" {', "  export default classes;", "}"];
  const at = { line: 1, character: 2 };
  const own = { start: at, end: { line: 1, character: 25 } };
  const body = { start: { line: 0, character: 23 }, end: { line: 2, character: 1 } };
  expect(tsOutlineExports.read(lines, [{ at, ranges: [own] }]).named).toHaveLength(1);
  expect(tsOutlineExports.read(lines, [{ at, ranges: [own, body] }]).named).toEqual([]);
});

test("a file that starts with a block and ends with `}` keeps its exports", () => {
  for (const above of ["", "// first"]) {
    const lines = [above, "{ setup(); }", "export function a() { }"];
    const at = { line: 2, character: 0 };
    const end = { line: 2, character: 23 };
    const own = { start: at, end };
    const file = { start: { line: 1, character: 0 }, end };
    const e = tsOutlineExports.read(lines, [{ at, ranges: [own, file] }]);
    expect(e.declared).toEqual([{ range: own, isDefault: false }]);
  }
});

test("many decorators after `export` are read in one pass", () => {
  const line = `export ${"@D() ".repeat(40)}class A {}`;
  const at = { line: 0, character: 0 };
  const own = { start: at, end: { line: 0, character: line.length } };
  const word = { start: at, end: { line: 0, character: 6 } };
  const e = tsOutlineExports.read([line], [{ at, ranges: [word, own] }]);
  expect(e.declared).toEqual([{ range: own, isDefault: false }]);
});

test("JSX text that starts with `export`: the range of the text starts there", () => {
  const lines = ["const j = <p>", "export default nothing", "</p>;"];
  const at = { line: 1, character: 0 };
  const text = { start: at, end: { line: 1, character: 22 } };
  const tag = { start: { line: 0, character: 10 }, end: { line: 2, character: 4 } };
  const e = tsOutlineExports.read(lines, [{ at, ranges: [text, tag] }]);
  expect(e.named).toEqual([]);
});

test("places: only where a statement may start, and no ranges are no data", () => {
  const places = (text: string) => tsOutlineExports.find(text.split("\n")).map((p) => p.character);
  expect(places("const a = 1; export { a };")).toEqual([13]);
  expect(places("  /* x */ export const a = 1;")).toEqual([10]);
  expect(places("import { a as export } from 'x'; exports.x = 1;")).toEqual([]);
  expect(places("// how to export a name")).toEqual([]);
  expect(places("  export: 1,")).toEqual([]);
  const at = { line: 0, character: 0 };
  expect(tsOutlineExports.read(["export const a = 1;"], [{ at }]).declared).toEqual([]);
});

test("CommonJS is not export data; a file with only CommonJS exports says so", () => {
  expect(tsOutlineExports.read(["module.exports = { run };"], []).unread).toBe(
    "CommonJS exports are not read",
  );
  expect(read("tsgo", ["export const a = 1;", "exports.x = 1;"]).unread).toBeUndefined();
});
