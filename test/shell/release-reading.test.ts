// Reading commands: what counts as an implementation, who uses a function, and what a wrong name
// or a path of another project gives.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, symlinkSync } from "node:fs";
import { dirname } from "node:path";
import { runShell } from "../../src/shell/shell";
import { ENGINES, tempShell } from "./temp-shell";

const open: { cleanup(): Promise<void> }[] = [];
afterEach(async () => {
  for (const p of open.splice(0)) await p.cleanup();
});
const shell = (engine: (typeof ENGINES)[number], files: Record<string, string>) => {
  const p = tempShell(engine, files);
  open.push(p);
  return p;
};

for (const engine of ENGINES)
  describe(`reading commands (${engine})`, () => {
    test("impl leaves out values whose type only holds the type", async () => {
      const p = shell(engine, {
        "src/tool.ts":
          "export interface Tool { run(): void }\nexport class Real implements Tool { run() {} }\nexport const lone: Tool = { run() {} };\nexport const all: Tool[] = [];\nexport const byName: Record<string, Tool> = {};\nexport function use(tools: Tool[] = []) { return tools; }\n",
      });
      expect((await p.sh("impl", "Tool")).stdout).toBe(
        "Tool: 2 implementations\nTool → src/tool.ts:2:14\n  export class Real implements Tool { run() {} }\nTool → src/tool.ts:3:27\n  export const lone: Tool = { run() {} };\n",
      );
    });

    test("brief names the test around a call, and the uses that are no calls", async () => {
      const p = shell(engine, {
        "src/lib.ts":
          "export function pick(x: number): number;\nexport function pick(x: string): string;\nexport function pick(x: unknown) { return x; }\n",
        "src/lib.test.ts":
          'import { pick } from "./lib";\ndeclare const test: (n: string, f: () => void) => void;\ntest("one", () => { pick(1); pick(2); });\ntest("two", () => { pick(1); });\npick(3);\n',
        "src/use.ts":
          'import { pick } from "./lib";\nexport const l = ["a"].map((x) => x).map(pick);\nexport function c() { return pick(1); }\n',
      });
      const out = await p.sh("brief", "pick", "src/lib.ts:1");
      expect(out.stdout).toEndWith(
        engine === "tsgo"
          ? ' · callers: src/lib.test.ts:3 test("one") +1 test, src/use.ts:3 c · other uses: src/use.ts:2\n'
          : // Its call hierarchy sees one project, and the test file is another: no callers.
            ' · uses: src/lib.test.ts:3 test("one"), src/lib.ts:1 pick, src/use.ts:2 l\n',
      );
    });

    test("brief counts tests with one title", async () => {
      const group = (name: string) =>
        `group("${name}", () => { test("works", () => { pick(); }); });\n`;
      const p = shell(engine, {
        "src/lib.ts": "export function pick() {}\n",
        "src/lib.test.ts": `import { pick } from "./lib";\ndeclare const test: (n: string, f: () => void) => void;\ndeclare const group: typeof test;\n${group("a")}${group("b")}${group("c")}`,
      });
      const out = await p.sh("brief", "pick", "src/lib.ts:1");
      expect(out.stdout).toContain('src/lib.test.ts:4 test("works")');
      if (engine === "tsgo") expect(out.stdout).toContain('test("works") +2 tests');
    });

    test("a name that is no symbol of the workspace, with a file: no look for others", async () => {
      const p = shell(engine, {
        "src/a.ts":
          "export const f = (someParam: number) => someParam;\nexport const someParams = 1;\n",
      });
      const { run } = p.deps.core;
      const asked: unknown[] = [];
      p.deps.core.run = (tool, args, opts) => {
        const { closest, query } = args as { closest?: boolean; query?: string };
        if (closest) asked.push(query);
        return run(tool, args, opts);
      };
      expect((await p.sh("refs", "someParam", "src/a.ts")).code).toBe(0);
      expect(asked).toEqual([]);
      expect((await p.sh("refs", "someParam")).stderr).toContain("closest: someParams");
      expect(asked).toEqual(["someParam"]);
    });

    test("a wrong name gives the closest symbols", async () => {
      const p = shell(engine, {
        "src/a.ts":
          "export function createMainScene() {}\nexport const createMainScenes = 1;\nexport const abc = 1;\n// createMianScene\n",
      });
      const none = (name: string, rest: string) => ({
        stdout: "",
        stderr: `no symbol named "${name}"; ${rest}`,
        code: 1,
      });
      expect(await p.sh("def", "creatMainScene")).toEqual(
        none("creatMainScene", "closest: createMainScene, createMainScenes"),
      );
      expect(await p.sh("refs", "CreateMainScene")).toEqual(
        none("CreateMainScene", "closest: createMainScene, createMainScenes"),
      );
      expect(await p.sh("rename", "creteMianScene", "x")).toEqual(
        none("creteMianScene", "closest: createMainScene"),
      );
      expect(await p.sh("def", "abd")).toEqual(none("abd", "try: groot symbols abd"));
      expect(await p.sh("def", "somethingElse")).toEqual(
        none("somethingElse", "try: groot symbols somethingElse"),
      );
    });
  });

test("mv out of the project, and to a new path through a link", async () => {
  const outer = shell("tsgo", {
    "in/package.json": "{}",
    "in/src/a.ts": "export const one = 1;\n",
    "in/.git/HEAD": "ref: refs/heads/main\n",
  });
  const deps = { ...outer.deps, cwd: outer.path("in") };
  const mv = (...argv: string[]) => runShell(deps, ["mv", ...argv]);
  expect((await mv("src/a.ts", "../a.ts")).stderr).toBe(
    `../a.ts is outside this workspace (${outer.path("in")}); mv moves a file inside one project`,
  );
  symlinkSync(outer.path("in"), outer.path("link"));
  expect((await mv("src/a.ts", outer.path("link/src/lib/a.ts"))).stdout).toStartWith(
    "Moved src/a.ts → src/lib/a.ts",
  );
});

test("a path in another project: rename, mv and grep say what to run where", async () => {
  const files = {
    "src/a.ts": "export const one = 1;\n",
    "src/b.ts": 'import { one } from "./a";\nexport const b = one;\n',
  };
  const here = shell("tsgo", files);
  const there = shell("tsgo", files);
  const cd = `run it there: cd ${there.dir} && groot`;
  const oneProject = "mv moves a file inside one project";
  const a = there.path("src/a.ts");
  const cases: [argv: string[], path: string, rest: string][] = [
    [
      ["rename", "one", "two", `${a}:1`, "--dry-run"],
      a,
      `${cd} rename one two src/a.ts:1 --dry-run`,
    ],
    [["mv", a, there.path("src/lib/a.ts")], a, `${cd} mv src/a.ts src/lib/a.ts`],
    [["mv", a, "src/c.ts"], a, oneProject],
    [["mv", "src/a.ts", there.path("src/c.ts")], there.path("src/c.ts"), oneProject],
    [["grep", "one", there.path("src"), "-w"], there.path("src"), `${cd} grep one src --word`],
  ];
  for (const [argv, path, rest] of cases)
    expect(await here.sh(...argv)).toEqual({
      stdout: "",
      stderr: `${path} is outside this workspace (${here.dir}); ${rest}`,
      code: 1,
    });
  expect(readFileSync(a, "utf8")).toBe(files["src/a.ts"]);
  expect((await there.sh("rename", "one", "two", "src/a.ts:1")).code).toBe(0);
  // A file of another project is searched.
  expect((await here.sh("grep", "one", there.path("src/b.ts"))).code).toBe(0);
  expect((await here.sh("grep", "one", dirname(here.path("src/a.ts")))).code).toBe(0);
});
