// Several declarations of one name in one file: one symbol, a type and a value, or a list.
import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ENGINES, tempShell } from "./temp-shell";

const FILES = {
  "src/two.test.ts": `declare function describe(n: string, f: () => void): void;
describe("A", () => {
  function setup() { return 1; }
  setup();
});
describe("B", () => {
  function setup() { return 2; }
  setup();
});
`,
  "src/one.ts": `export function over(x: string): string;
export function over(x: number): number;
export function over(x: unknown): unknown { return x; }
export interface Merged { a: number }
export interface Merged { b: number }
export class Acc {
  get prop() { return 1; }
  set prop(v: number) {}
}
export class Pair {
  static make() { return 1; }
  make() { return 2; }
}
export const uses = [over(1), (m: Merged) => m.a, new Acc().prop, Pair.make(), new Pair().make()];
`,
  "src/user.ts": `const z = { object: (x: { name: string }) => x };
export const User = z.object({ name: "a" });
export type User = typeof User;
export interface Dual {
  a: number;
}
export const Dual = { a: 1 };
export const Alone = "x";
export type Alone = string;
export const alone: Alone = "y";
`,
  "src/twice.ts": `export type Twice = { t: number };
export const Twice = { t: 1 };
`,
  "src/cjs.js": `exports.save = save;
function save() { return load(1); }
function load() { return 1; }
module.exports.load = load;
`,
  "src/other.ts": `export const Twice = 3;
`,
  "src/page.ts": `import { Dual, User } from "./user";
export function show(u: User): string {
  return u.name + User.name;
}
export function sum(d: Dual): number {
  return d.a + Dual.a;
}
export class Impl implements Dual {
  a = 2;
}
`,
};

for (const engine of ENGINES) {
  describe(`one name, several declarations in a file (${engine})`, () => {
    const p = tempShell(engine, FILES);
    afterAll(() => p.cleanup());

    test("two locals: a list for every command, and a rename writes nothing", async () => {
      const before = readFileSync(p.path("src/two.test.ts"), "utf8");
      for (const args of [["def"], ["refs"], ["brief"], ["hover"], ["rename"]] as const) {
        const [cmd] = args;
        const more = cmd === "rename" ? ["init"] : [];
        const out = await p.sh(cmd, "setup", ...more);
        const tail = more.map((m) => ` ${m}`).join("");
        expect(out.code).toBe(2);
        expect(out.stdout).toContain(`groot ${cmd} setup${tail} src/two.test.ts:3`);
        expect(out.stdout).toContain(`groot ${cmd} setup${tail} src/two.test.ts:7`);
      }
      expect((await p.sh("refs", "setup", "src/two.test.ts")).code).toBe(2);
      expect(readFileSync(p.path("src/two.test.ts"), "utf8")).toBe(before);
    });

    test("static and instance member: a list", async () => {
      const out = await p.sh("refs", "make");
      expect(out.code).toBe(2);
      expect(out.stdout).toContain("src/one.ts:11");
      expect(out.stdout).toContain("src/one.ts:12");
    });

    test("overloads, merged interfaces, getter and setter: one symbol, one answer", async () => {
      for (const name of ["over", "Merged", "prop"]) {
        const out = await p.sh("refs", name);
        expect(out).toMatchObject({ code: 0, stderr: "" });
        // ts-ls counts the overload signatures as uses.
        expect(out.stdout).toMatch(new RegExp(`^${name}: \\d refs? in 1 file\n(?!.*→)`));
      }
    });

    test("a type and a value: refs answers for both, each with its place", async () => {
      const both = await p.sh("refs", "User");
      expect(both.code).toBe(0);
      expect(both.stdout).toBe(
        `User → src/user.ts:2:14
User: 3 refs in 2 files
src/page.ts
  1:16  import { Dual, User } from "./user";
  3:19  in show: return u.name + User.name;
src/user.ts
  3:27  in User: export type User = typeof User;

User → src/user.ts:3:13
User: 2 refs in 1 file
src/page.ts
  1:16  import { Dual, User } from "./user";
  2:25  in show: export function show(u: User): string {
`,
      );
      expect(await p.sh("refs", "User", "src/user.ts")).toEqual(both);
    });

    test("a pair beside another match: its ready command names the file, so it covers both", async () => {
      const list = await p.sh("refs", "Twice");
      expect(list.code).toBe(2);
      expect(list.stdout).toContain("\ngroot refs Twice src/twice.ts   #");
      expect(list.stdout).toContain("\ngroot refs Twice src/other.ts:1   #");
      const out = await p.sh("refs", "Twice", "src/twice.ts");
      expect(out.code).toBe(0);
      expect(out.stdout.match(/^Twice → /gm)).toHaveLength(2);
      const def = await p.sh("def", "Twice");
      expect(def.stdout).toContain("\ngroot def Twice src/twice.ts:1   #");
    });

    test("one half without uses still says so", async () => {
      const out = await p.sh("refs", "Alone");
      expect(out.code).toBe(0);
      expect(out.stdout).toStartWith(
        "Alone → src/user.ts:8:14\nno references found for Alone at 8:14\n\nAlone → src/user.ts:9:13\nAlone: 1 ref in 1 file\n",
      );
    });

    test("a type and a value: brief, hover and impl answer for both", async () => {
      const brief = await p.sh("brief", "Dual");
      expect(brief.code).toBe(0);
      expect(brief.stdout).toMatch(/^Dual — interface, src\/user\.ts:4:18\n/);
      expect(brief.stdout).toMatch(/\n\nDual — const, src\/user\.ts:7:14\n/);
      const hover = await p.sh("hover", "Dual");
      expect(hover.code).toBe(0);
      expect(hover.stdout).toStartWith("Dual → src/user.ts:4:18\ninterface Dual\n");
      expect(hover.stdout).toContain("\n\nDual → src/user.ts:7:14\nconst Dual: {");
      const impl = await p.sh("impl", "Dual");
      expect(impl.code).toBe(0);
      expect(impl.stdout).toStartWith("Dual → src/user.ts:4:18\nDual: 1 implementation\n");
      expect(impl.stdout).toContain("\n\nDual → src/user.ts:7:14\nDual: 1 implementation\n");
    });

    test("a CommonJS export of a function by its name: one match, in any order", async () => {
      for (const [name, edits] of [
        ["save", 2],
        ["load", 3],
      ] as const) {
        const def = await p.sh("def", name, "--no-body");
        expect(def).toMatchObject({ code: 0, stderr: "" });
        expect(def.stdout).toContain(`function ${name}()`);
        const refs = await p.sh("refs", name);
        expect(refs.code).toBe(0);
        expect(refs.stdout.match(new RegExp(`^${name} → `, "gm"))).toHaveLength(2);
        const dry = await p.sh("rename", name, `${name}All`, "--dry-run");
        expect(dry.stdout).toStartWith(
          `Would rename ${name} → ${name}All: ${edits} edits in 1 file`,
        );
      }
    });

    test("a type and a value: def prints both, rename renames both with all uses", async () => {
      const def = await p.sh("def", "Dual", "--no-body");
      expect(def.code).toBe(0);
      expect(def.stdout).toContain("Dual → src/user.ts:4:18");
      expect(def.stdout).toContain("Dual → src/user.ts:7:14");
      const out = await p.sh("rename", "Dual", "Duo");
      expect(out).toMatchObject({ code: 0, stderr: "" });
      for (const f of ["src/user.ts", "src/page.ts"])
        expect(readFileSync(p.path(f), "utf8")).not.toContain("Dual");
    });
  });
}
