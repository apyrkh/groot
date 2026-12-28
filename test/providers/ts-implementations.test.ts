import { describe, expect, test } from "bun:test";
import { tsNamelessImplementations, tsOnlyHoldsType } from "../../src/providers/ts/implementations";

const { test: isNameless, needsRanges } = tsNamelessImplementations;

/** The target is the first `{` on the last line, or the `class` keyword when there is none. */
function nameless(src: string): boolean {
  const lines = src.split("\n");
  const index = lines.length - 1;
  const line = lines[index] as string;
  const column = line.includes("{") ? line.indexOf("{") : line.indexOf("class");
  return isNameless(lines, index, column);
}

describe("TS nameless implementations", () => {
  test("object literals without a name", () => {
    expect(nameless("  return {")).toBe(true);
    expect(nameless("  register({ get: () => 1 });")).toBe(true);
    expect(nameless("export function use(s: Store = { get() {} }) {}")).toBe(true);
    expect(nameless("const all: Store[] = [{ get() {} }];")).toBe(true);
    expect(nameless("  const s = cond ? { get() {} } : other;")).toBe(true);
    expect(nameless("  store: { get() {} },")).toBe(true);
    expect(nameless("  return (\n    {")).toBe(true);
    // Default values: in an open `(`, or a parameter on its own line.
    expect(nameless("export function make(\n  options: Opts = {")).toBe(true);
    expect(nameless("export function make(\n  a: number,\n  options: Opts = {")).toBe(true);
    expect(nameless("  create: (o: Opts = {")).toBe(true);
    expect(nameless("const f: Fn = (o: Opts = {")).toBe(true);
  });

  test("bound to a name", () => {
    expect(nameless("export const nullStore: Store = {")).toBe(false);
    expect(nameless("const other = {")).toBe(false);
    expect(nameless("  let s: Record<string, () => void> = {")).toBe(false);
    expect(nameless("export const nullStore: Store =\n  {")).toBe(false);
    expect(nameless("  private readonly store: Store = {")).toBe(false);
    expect(nameless("  #cache?: Store = {")).toBe(false);
    expect(nameless("export default {")).toBe(false);
    expect(nameless("class A {\n  store: Store = {")).toBe(false);
    expect(nameless("    this.store = {")).toBe(false);
    expect(nameless("    this.#store = {")).toBe(false);
    expect(nameless("module.exports = {")).toBe(false);
    expect(nameless("exports.nullStore = {")).toBe(false);
  });

  test("classes are never nameless", () => {
    expect(nameless("const StoreClass = class implements Store {".replace("{", ""))).toBe(false);
    expect(isNameless(["export class A implements S {"], 0, 13)).toBe(false);
  });

  test("members: nameless when their object literal is", () => {
    // The target is the first `get` of the source; `around`: the texts of the server's ranges
    // around it, the smallest first.
    const member = (src: string, ...around: string[]) => {
      const lines = src.split("\n");
      const place = (offset: number) => {
        const above = src.slice(0, offset).split("\n");
        return { line: above.length - 1, character: (above.at(-1) as string).length };
      };
      const at = src.indexOf("get");
      const ranges = around.map((text) => {
        // The last start at or before the target: a class can hold a class.
        const start = src.lastIndexOf(text, at);
        expect(start).toBeGreaterThanOrEqual(0);
        return { start: place(start), end: place(start + text.length) };
      });
      const { line, character } = place(at);
      expect(needsRanges(lines, line, character)).toBe(true);
      return isNameless(lines, line, character, ranges);
    };
    const literal = "{\n  get() {}\n}";
    expect(member(`function f() {\n  return ${literal}\n}`, "get", "get() {}", literal)).toBe(true);
    // typescript-language-server: also the text inside the brackets.
    expect(member(`const f = () => (${literal})`, "get() {}", "\n  get() {}\n", literal)).toBe(
      true,
    );
    expect(member("use({ async get() {} })", "get", "async get() {}", "{ async get() {} }")).toBe(
      true,
    );
    expect(member(`export const nullStore: Store = ${literal}`, "get() {}", literal)).toBe(false);
    expect(member(`module.exports = ${literal}`, "get() {}", literal)).toBe(false);
    expect(member(`    this.store = ${literal}`, "get() {}", literal)).toBe(false);
    // The body of a module, around a member of an interface.
    const inModule = `declare module "m" { interface S ${literal} }`;
    expect(
      member(inModule, "get() {}", `interface S ${literal}`, `{ interface S ${literal} }`),
    ).toBe(false);
    expect(member(`const A = mixin(Base) ${literal}`, "get() {}", literal)).toBe(false);
    // A class or a local of a function, inside a literal without a name.
    const inClass = "class A<T> { get() {} }";
    expect(member(`use({ A: ${inClass} })`, "get() {}", inClass, `{ A: ${inClass} }`)).toBe(false);
    for (const nameless of ["class { get() {} }", "class<T> { get() {} }"])
      expect(member(`use({ A: ${nameless} })`, "get() {}", nameless, `{ A: ${nameless} }`)).toBe(
        false,
      );
    const local = "{ m() { const get = 1; } }";
    expect(member(`use(${local})`, "get = 1", "const get = 1;", local)).toBe(false);
    // Without an answer of the server the target stays.
    expect(member(`return ${literal}`)).toBe(false);
  });

  test("a class inside an object literal is not a member", () => {
    expect(isNameless(["use({ A: class B implements S {} });"], 0, 9)).toBe(false);
    expect(isNameless(["use({ A: class B implements S {} });"], 0, 15)).toBe(false);
    expect(needsRanges(["use({ A: class B implements S {} });"], 0, 9)).toBe(false);
    // A member whose name starts with `class` is a member.
    expect(needsRanges(["use({ className() {} });"], 0, 6)).toBe(true);
  });
});

describe("TS values whose type only holds the name", () => {
  /** The target is at the mark `¦`. */
  const holds = (src: string, name = "Tool") => {
    const lines = src.split("\n");
    const index = lines.findIndex((l) => l.includes("¦"));
    const column = (lines[index] as string).indexOf("¦");
    return tsOnlyHoldsType(src.replace("¦", "").split("\n"), index, column, name);
  };

  test("lists, maps and functions of the type", () => {
    for (const src of [
      "const r: Tool[] = ¦[];",
      "const r: readonly Tool[] =\n  ¦[];",
      "const r: Array<Tool> = ¦[];",
      "function f(a: number, tools: Tool[] = ¦[]) {}",
      "  private tools: ns.Tool[] = ¦[];",
      "  return ¦[];",
      "function f(): Tool[] {\n  return ¦[];",
      "const r: (Tool)[] = ¦[];",
      "const r: keyof (Tool) = ¦{};",
      "const c = ¦[] as Tool[];",
      "const r: Record<string, Tool> = ¦{};",
      "const r: { a: Tool } = ¦{ a };",
      "const r: Partial<Tool> = ¦{};",
      "const r: (t: Tool) => void = ¦() => {};",
      "const r: () => Tool = ¦() => x;",
      'const s = ¦{\n  a: "}",\n} satisfies Record<string, Tool>;',
      "const k: keyof Tool = ¦{};",
    ])
      expect([src, holds(src)]).toEqual([src, true]);
  });

  test("values of the type", () => {
    for (const src of [
      "const r: Tool = ¦{",
      "const r: Tool<Tool[]> =\n  ¦{",
      "const r: Tool | null = ¦{ a: 1 };",
      "const r: ns.Tool & { b: Tool[] } = ¦{",
      "const r: Readonly<Tool> = ¦{",
      "const r: (Tool & { b: 1 }) | null = ¦{",
      "function f(a: Tool[]): Tool {\n  return ¦[];",
      "const f = (): Tool => ¦[];",
      "function f(a: Tool[], t: Tool = ¦{}) {}",
      "const s = ¦{ a: [] } satisfies Tool;",
      "const s: Sub = ¦{",
      "const s = ¦{ a: 1 };",
      "export class ¦A implements Tool {",
      "const f: Tool = ¦(a) => a;",
    ])
      expect([src, holds(src)]).toEqual([src, false]);
    expect(holds("const l: Tools = ¦[];", "Tools")).toBe(false);
  });
});
