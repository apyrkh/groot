// A rename or a move that would be incomplete or change a meaning is refused, or says so.
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runShell } from "../../src/shell/shell";
import { TSCONFIG } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";
import { ENGINES, tempShell } from "./temp-shell";

const golden = (name: string, text: string) =>
  expectGoldenIn(join(import.meta.dir, "golden"), name, text);

/** Every file of the project, to compare before and after. */
const tree = (dir: string) =>
  Object.fromEntries(
    (readdirSync(dir, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[])
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .sort()
      .map((f) => [f.slice(dir.length + 1), readFileSync(f, "utf8")]),
  );

/** File, its text, the old and the new name; and a line the refusal names, or none: applied. */
const NAMES: [what: string, files: Record<string, string>, string, string, string | undefined][] = [
  [
    "a parameter hides the new name",
    {
      "limit.ts":
        "export const limit = 10;\nexport function clamp(max: number) {\n  return Math.min(max, limit);\n}\n",
    },
    "limit",
    "max",
    "src/limit.ts:3",
  ],
  [
    "a callback parameter hides it",
    {
      "cb.ts":
        "export const cb1 = 1;\nexport const cbs = [1].map((cb2) => {\n  const z = cb2;\n  return z + cb1;\n});\n",
    },
    "cb1",
    "cb2",
    "src/cb.ts:4",
  ],
  [
    "the new name takes over a global",
    {
      "glob.ts":
        "export const glob1 = 1;\nexport async function load() {\n  return fetch(`x${glob1}`);\n}\n",
    },
    "glob1",
    "fetch",
    "src/glob.ts:3",
  ],
  [
    "a constant of the scope",
    { "dup.ts": "const dup1 = 1;\nconst dup2 = 2;\nexport const s = dup1 + dup2;\n" },
    "dup1",
    "dup2",
    "src/dup.ts:3",
  ],
  [
    "a function of the scope",
    { "fn.ts": "function fn1() {}\nfunction fn2() {}\nexport const s = [fn1, fn2];\n" },
    "fn1",
    "fn2",
    "src/fn.ts:2",
  ],
  [
    "an import of an importer",
    {
      "imp1.ts": "export const imp1 = 1;\n",
      "imp2.ts": "export const imp2 = 2;\n",
      "imp3.ts":
        'import { imp1 } from "./imp1";\nimport { imp2 } from "./imp2";\nexport const s = imp1 + imp2;\n',
    },
    "imp1",
    "imp2",
    "src/imp3.ts:3",
  ],
  [
    "a property of the type",
    {
      "prop.ts":
        "export interface P {\n  prop1: number;\n  prop2: number;\n}\nexport const s = (p: P) => p.prop1 + p.prop2;\n",
    },
    "prop1",
    "prop2",
    "src/prop.ts:3",
  ],
  [
    "a method of the base class",
    {
      "base.ts": "export class Base {\n  meth2() { return 1; }\n}\n",
      "derived.ts":
        'import { Base } from "./base";\nexport class Derived extends Base {\n  meth1() { return 2; }\n}\n',
    },
    "meth1",
    "meth2",
    "src/base.ts:2",
  ],
  [
    "another scope, a property, a string and a comment",
    {
      "far.ts":
        'export const far1 = 1; // far2\nexport function g(far2: number) { return far2; }\nexport const o = { far2: 2 };\nexport const s = far1 + o.far2 + "far2".length;\n',
    },
    "far1",
    "far2",
    undefined,
  ],
  [
    "a shorthand property",
    {
      "short.ts":
        "export const short1 = 1; // short2\nexport const o = { short1 };\nexport const s = o.short1 + short1;\n",
    },
    "short1",
    "short2",
    undefined,
  ],
  [
    "overloads",
    {
      "ovl.ts":
        "export function ovl1(x: string): string;\nexport function ovl1(x: number): number;\nexport function ovl1(x: unknown): unknown { return x; }\nexport const s = ovl1(1); // ovl2\n",
    },
    "ovl1",
    "ovl2",
    undefined,
  ],
  [
    "a new name that starts the old one",
    {
      "pre.ts":
        "const userId = 1; // user\nexport const o = { userId };\nexport const { userId: other } = o;\n",
    },
    "userId",
    "user",
    undefined,
  ],
  [
    "a constant that nothing uses",
    { "lone.ts": "export const lone1 = 1;\nexport const lone2 = 2;\n" },
    "lone1",
    "lone2",
    "src/lone.ts:2",
  ],
  [
    "a local that nothing uses",
    {
      "loc.ts": "export function l() {\n  const loc1 = 1;\n  const loc2 = 2;\n  return loc1;\n}\n",
    },
    "loc1",
    "loc2",
    "src/loc.ts:3",
  ],
  [
    "an import that nothing uses",
    {
      "un1.ts": "export const un1 = 1;\n",
      "un2.ts": "export const un2 = 2;\n",
      "un3.ts":
        'import { un1 } from "./un1";\nimport { un2 } from "./un2";\nexport const s = un1;\n',
    },
    "un1",
    "un2",
    "src/un3.ts:2",
  ],
  [
    "the type of a value with the new name",
    { "ty.ts": "export type Ty1 = number;\nexport const Ty2 = 2;\nexport const s: Ty1 = Ty2;\n" },
    "Ty1",
    "Ty2",
    undefined,
  ],
  [
    "a file that had errors at the new name",
    {
      "err.ts":
        'export const err1 = 1;\nexport function f() {\n  const err3: number = "x";\n  return err3;\n}\n',
      "erruse.ts": 'import { err1 } from "./err"; // err3\nexport const s = err1;\n',
    },
    "err1",
    "err3",
    undefined,
  ],
  [
    "a re-export that keeps the old name",
    {
      "re1.ts": "export const re1 = 1; // re2\n",
      "re2.ts": 'export { re1 } from "./re1";\n',
      "re3.ts": 'import { re1 } from "./re2";\nexport const s = re1;\n',
    },
    "re1",
    "re2",
    undefined,
  ],
  [
    "a type and a value: the value half clashes",
    {
      "pair.ts":
        "export interface Pair1 { a: number }\nexport const Pair1 = { a: 1 };\nexport const Pair2 = { a: 2 };\nexport const s = Pair1.a + Pair2.a;\n",
    },
    "Pair1",
    "Pair2",
    "src/pair.ts:4",
  ],
];

for (const engine of ENGINES) {
  describe(`rename to a name in use (${engine})`, () => {
    const files = Object.assign({}, ...NAMES.map(([, f]) => f)) as Record<string, string>;
    const p = tempShell(
      engine,
      Object.fromEntries(Object.entries(files).map(([f, text]) => [`src/${f}`, text])),
    );
    afterAll(() => p.cleanup());

    test("a dry run shows the edits and the place", async () => {
      const out = await p.sh("rename", "limit", "max", "--dry-run");
      expect(out.code).toBe(0);
      golden("rename-in-use-dry", out.stdout);
    });

    for (const [what, own, from, to, line] of NAMES)
      test(`${what}: ${line ? "refused" : "applied"}`, async () => {
        const before = tree(p.dir);
        const at = `src/${Object.keys(own)[0]}`;
        const out = await p.sh("rename", from, to, ...(from === "meth1" ? [] : [at]));
        if (line === undefined) {
          expect(out).toMatchObject({ code: 0, stderr: "" });
          expect(out.stdout).not.toContain("already used");
          expect(readFileSync(p.path(at), "utf8")).toContain(to);
          return;
        }
        expect(out).toMatchObject({ code: 1, stdout: "" });
        expect(out.stderr).toStartWith(
          `rename not started, nothing written: "${to}" is already used here, and `,
        );
        expect(`${out.stderr} `).toMatch(new RegExp(`${line.replaceAll(".", "\\.")}[,. ]`));
        expect(tree(p.dir)).toEqual(before);
      });
  });
}

describe("files that groot does not read", () => {
  const open: { cleanup(): Promise<void> }[] = [];
  const closed: string[] = [];
  afterEach(async () => {
    for (const f of closed.splice(0)) chmodSync(f, 0o755);
    for (const p of open.splice(0)) await p.cleanup();
  });
  const shell = (files: Record<string, string>) => {
    const p = tempShell("tsgo", files);
    open.push(p);
    return p;
  };
  const padding = (bytes: number) => `// ${"x".repeat(96)}\n`.repeat(Math.ceil(bytes / 100));

  test("a use in a 1.1 MB file of another package is renamed too", async () => {
    const pkg = (name: string) =>
      `{"name":"@t/${name}","type":"module","exports":{".":"./src/index.ts"}}\n`;
    const p = shell({
      "tsconfig.json":
        '{"files":[],"compilerOptions":{"module":"esnext","moduleResolution":"bundler"}}\n',
      "packages/a/package.json": pkg("a"),
      "packages/a/tsconfig.json": TSCONFIG,
      "packages/a/src/index.ts": "export function oldName() {}\n",
      "packages/d/package.json": pkg("d"),
      "packages/d/tsconfig.json": TSCONFIG,
      "packages/d/src/big.ts": `import { oldName } from "../../a/src/index";\noldName();\n${padding(1_100_000)}`,
    });
    const out = await p.sh("rename", "oldName", "newName", "packages/a/src/index.ts:1");
    expect(out).toMatchObject({ code: 0, stderr: "" });
    const big = readFileSync(p.path("packages/d/src/big.ts"), "utf8");
    expect(big.slice(0, 70)).toContain("{ newName }");
  });

  // Root reads everything.
  const asUser = test.skipIf(process.getuid?.() === 0);
  const LOCKED = {
    "src/a.ts": "export const widget = 1;\n",
    "src/b.ts": 'import { widget } from "./a";\nexport const b = widget;\n',
    "src/closed.ts": "export const other = 1;\n",
    "src/sub/c.ts": "export const third = 1;\n",
  };
  const lock = (p: { path(rel: string): string }, rel: string) => {
    chmodSync(p.path(rel), 0);
    closed.push(p.path(rel));
  };

  asUser("no read permission on a file: rename and mv are refused, a dry run says it", async () => {
    const p = shell(LOCKED);
    lock(p, "src/closed.ts");
    const rename = await p.sh("rename", "widget", "gadget");
    expect(rename).toMatchObject({ code: 1, stdout: "" });
    golden("rename-unread", rename.stderr);
    const mv = await p.sh("mv", "src/a.ts", "src/lib/a2.ts");
    expect(mv).toMatchObject({ code: 1, stdout: "" });
    golden("mv-unread", mv.stderr);
    expect(existsSync(p.path("src/lib"))).toBe(false);
    expect(readFileSync(p.path("src/b.ts"), "utf8")).toBe(LOCKED["src/b.ts"]);
    const dry = await p.sh("rename", "widget", "gadget", "--dry-run");
    expect(dry.code).toBe(0);
    golden("rename-unread-dry", dry.stdout);
  });

  asUser("no read permission on a folder: refused", async () => {
    const p = shell(LOCKED);
    lock(p, "src/sub");
    const out = await p.sh("rename", "widget", "gadget");
    expect(out.code).toBe(1);
    expect(out.stderr).toContain('1 file could not be read and may use "widget": src/sub.');
  });
});

describe("mv lists relative paths in strings that the server does not update", () => {
  for (const engine of ENGINES)
    test(`mocks of the moved file, in it, of an index file, of a neighbour (${engine})`, async () => {
      const VI = "declare const vi: any, jest: any, require: any;\n";
      const p = tempShell(engine, {
        "src/util/math.ts": "export const add = 1;\n",
        "src/util/math.test.ts": `import { add } from "./math";\n${VI}vi.mock("./math");\njest.mock("./math.js");\nrequire.resolve("./math");\nexport const t = add;\n`,
        "src/other/math.ts": "export const other = 1;\n",
        "src/other/x.test.ts": `import { other } from "./math";\n${VI}vi.mock("./math");\nexport const x = other;\n`,
        "src/dep/dep.ts": "export const dep = 1;\n",
        "src/dep/own.test.ts": `import { dep } from "./dep";\n${VI}vi.mock("./dep");\nvi.mock("./gone");\nexport const o = dep;\n`,
        "src/idx/index.ts": "export const idx = 1;\n",
        "src/app.test.ts": `import { idx } from "./idx";\n${VI}vi.mock("./idx");\nexport const i = idx;\n`,
      });
      try {
        const math = await p.sh("mv", "src/util/math.ts", "src/lib/math.ts");
        expect(math.code).toBe(0);
        golden("mv-mocks", math.stdout);
        const own = await p.sh("mv", "src/dep/own.test.ts", "src/lib/own.test.ts");
        expect(own.code).toBe(0);
        golden("mv-own-mock", own.stdout);
        const index = await p.sh("mv", "src/idx/index.ts", "src/lib/index.ts");
        expect(index.code).toBe(0);
        golden("mv-index-mock", index.stdout);
      } finally {
        await p.cleanup();
      }
    });
});

describe("the lock of a write", () => {
  const start = () =>
    tempShell("tsgo", {
      "src/a.ts": "export const widget = 1;\n",
      "src/b.ts": 'import { widget } from "./a";\nexport const b = widget;\n',
    });

  test.skipIf(process.getuid?.() === 0)(
    "a read-only git folder: the rename applies, with a note",
    async () => {
      const p = start();
      chmodSync(p.path(".git"), 0o555);
      try {
        const out = await p.sh("rename", "widget", "gadget");
        expect(out).toMatchObject({ code: 0, stderr: "" });
        expect(out.stdout).toStartWith("Renamed widget → gadget: 3 edits in 2 files (applied)\n");
        expect(out.stdout).toEndWith(
          "\n(no lock: EACCES: permission denied; do not run another groot rename or mv here at the same time)\n",
        );
      } finally {
        chmodSync(p.path(".git"), 0o755);
        await p.cleanup();
      }
    },
  );

  test("a dry run and the reading commands neither wait nor lock", async () => {
    const p = start();
    try {
      // A live process holds the root.
      const held = JSON.stringify({ pid: process.ppid, id: "x" });
      writeFileSync(p.path(".git/groot.lock"), held);
      expect((await p.sh("rename", "widget", "gadget", "--dry-run")).code).toBe(0);
      expect((await p.sh("mv", "src/a.ts", "src/c.ts", "--dry-run")).code).toBe(0);
      expect((await p.sh("refs", "widget")).code).toBe(0);
      expect(readFileSync(p.path(".git/groot.lock"), "utf8")).toBe(held);
    } finally {
      await p.cleanup();
    }
  });

  test("another run holds the root for too long: exit 1, nothing written", async () => {
    const p = start();
    try {
      for (const [args, op] of [
        [["rename", "widget", "gadget"], "rename"],
        [["mv", "src/a.ts", "src/c.ts"], "move"],
      ] as const)
        expect(
          await runShell({ ...p.deps, writeLock: async () => ({ busy: 42 }) }, [...args]),
        ).toEqual({
          stdout: "",
          stderr: `${op} not started, nothing written: another groot rename or mv is running here (process 42); run the command again when it has ended`,
          code: 1,
        });
      expect(readFileSync(p.path("src/a.ts"), "utf8")).toContain("widget");
    } finally {
      await p.cleanup();
    }
  });
});
