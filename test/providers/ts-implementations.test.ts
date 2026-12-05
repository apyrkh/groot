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

  test("members: nameless when their object literal is", () => {
    // The target is the first `get` of the source.
    const member = (src: string) => {
      const lines = src.split("\n");
      const index = lines.findIndex((l) => l.includes("get"));
      return tsNamelessImplementation(lines, index, (lines[index] as string).indexOf("get"));
    };
    expect(member("function f() {\n  return {\n    get() {")).toBe(true);
    expect(member("use({ get: () => 1 });")).toBe(true);
    expect(member("const f = () => ({\n  get() {")).toBe(true);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source holds a template literal
    expect(member("const s = `${a}{`;\nreturn { /* { */ get() {")).toBe(true);
    expect(member("export const nullStore: Store = {\n  get() {")).toBe(false);
    expect(member("export const other = {\n  get: () => 1,")).toBe(false);
    expect(member("module.exports = {\n  get() {")).toBe(false);
    expect(member("    this.store = {\n      get() {")).toBe(false);
    expect(member("export class A implements Store {\n  get() {")).toBe(false);
    expect(member("function f() {\n  class A implements Store<T> {\n    get() {")).toBe(false);
    expect(member("const A = class {\n  get() {")).toBe(false);
    expect(member("const A = mixin(Base) {\n  get() {")).toBe(false);
    expect(member("get() {")).toBe(false);
    // An escaped brace or `/*` in a regex literal opens nothing.
    expect(
      member("const re = /\\{/;\nconst g = /src\\/*/;\nexport const a: S = {\n  get() {},"),
    ).toBe(false);
  });

  test("a class inside an object literal is not a member", () => {
    expect(tsNamelessImplementation(["use({ A: class B implements S {} });"], 0, 9)).toBe(false);
    expect(tsNamelessImplementation(["use({ A: class B implements S {} });"], 0, 15)).toBe(false);
    // A member whose name starts with `class` is a member.
    expect(tsNamelessImplementation(["use({ className() {} });"], 0, 6)).toBe(true);
  });
});
