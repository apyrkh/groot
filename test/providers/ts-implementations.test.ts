import { describe, expect, test } from "bun:test";
import { tsNamelessImplementation } from "../../src/providers/ts/implementations";

/** The target is the first `{` on the last line, or the `class` keyword when there is none. */
function nameless(src: string): boolean {
  const lines = src.split("\n");
  const index = lines.length - 1;
  const line = lines[index] as string;
  const column = line.includes("{") ? line.indexOf("{") : line.indexOf("class");
  return tsNamelessImplementation(lines, index, column);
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
    expect(tsNamelessImplementation(["export class A implements S {"], 0, 13)).toBe(false);
  });
});
