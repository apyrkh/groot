// Name resolution and the list of the shell command, in process, on a real TypeScript server.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOAD } from "../../src/core/budget";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";

const goldenDir = join(import.meta.dir, "golden");
const golden = (name: string, text: string) => expectGoldenIn(goldenDir, name, text);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterAll(async () => {
  for (const c of cleanups.reverse()) await c();
});

/** A fixture copy (a `.git` root) and a shell on one core, so the server stays warm. */
function shellOn(name: "shell" | "plain-js" | "plain-js-bare", sub = "") {
  const fx = copyFixture(name, { git: true });
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const sh = (...argv: string[]) =>
    runShell(
      {
        core,
        cwd: sub ? join(fx.dir, sub) : fx.dir,
        version: "0.0.0",
        exists: (p) => runtime.exists(p),
        readText: (p) => runtime.readFile(p).catch(() => undefined),
        realpath: (p) => runtime.realpath(p).catch(() => p),
      },
      argv,
    );
  return { fx, core, sh };
}

/** Runs a printed ready command (`groot <argv...>`) as it is. */
const argvOf = (line: string) => (line.split("   #")[0] as string).trim().split(/ +/).slice(1);

describe("shell fixture: several matches list, never a choice", () => {
  const { fx, core, sh } = shellOn("shell");

  test("one exported, one local: both listed, the exported one first", async () => {
    const out = await sh("refs", "HonoRequest");
    expect(out.code).toBe(2);
    expect(out.stderr).toBe("");
    golden("list-hono-request", out.stdout);
    expect(out.stdout.split("\n")[1]).toStartWith("groot refs HonoRequest src/request.ts:");
  });

  test("two exported: both listed", async () => {
    const out = await sh("def", "mergePath", "--no-body");
    expect(out.code).toBe(2);
    golden("list-merge-path", out.stdout);
  });

  test("many matches: non-test first, 5 lines, then the count line", async () => {
    const out = await sh("refs", "Context");
    expect(out.code).toBe(2);
    golden("list-context", out.stdout);
    expect(out.stdout).toContain(
      "+7 more (7 in tests): add a file, e.g. groot refs Context <file>",
    );
  });

  test("only in tests: listed", async () => {
    const out = await sh("def", "makeFixture");
    expect(out.code).toBe(2);
    golden("list-only-tests", out.stdout);
  });

  test("rename with one exported match and a test match: nothing written", async () => {
    const before = readFileSync(join(fx.dir, "src/body.ts"), "utf8");
    const out = await sh("rename", "parseBody", "readBody");
    expect(out.code).toBe(2);
    golden("list-rename-test-match", out.stdout);
    expect(out.stdout.split("\n")[1]).toStartWith("groot rename parseBody readBody src/body.ts:");
    expect(readFileSync(join(fx.dir, "src/body.ts"), "utf8")).toBe(before);
  });

  test("a printed command runs as it is", async () => {
    const list = await sh("refs", "HonoRequest");
    const out = await sh(...argvOf(list.stdout.split("\n")[1] as string));
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("HonoRequest: ");
  });

  test("a function and a method with one name: the function, with the member in a note; Container.member picks the member", async () => {
    const both = await sh("def", "run", "--no-body");
    expect(both.code).toBe(0);
    expect(both.stdout).toStartWith("run → src/run.ts:5:");
    expect(both.stdout).toEndWith(
      "also a member: Job.run → groot def run src/job.ts:5 --no-body\n",
    );
    const member = await sh("def", "Job.run", "--no-body");
    expect(member.code).toBe(0);
    expect(member.stdout).toStartWith("run → src/job.ts:5:");
  });

  test("one match by name: the answer", async () => {
    const out = await sh("refs", "greet");
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("greet: ");
  });

  test("unknown name: one error line naming groot symbols", async () => {
    const out = await sh("refs", "noSuchName");
    expect(out).toEqual({
      stdout: "",
      stderr: 'no symbol named "noSuchName"; try: groot symbols noSuchName',
      code: 1,
    });
  });

  test("file:line gives the tool text and a newline", async () => {
    const out = await sh("refs", "greet", "src/lib/greet.ts:1");
    const tool = await core.run(
      "refs",
      { file: join(fx.dir, "src/lib/greet.ts"), line: 1, symbol: "greet" },
      { root: fx.dir },
    );
    expect(out.stdout).toBe(`${tool.text}\n`);
  });

  test("the paging hint works as a flag", async () => {
    const first = await sh("refs", "greet", "--limit", "1");
    const hint = /--offset (\d+)/.exec(first.stdout);
    expect(hint).not.toBeNull();
    const next = await sh("refs", "greet", "--limit=1", `--offset=${hint?.[1]}`);
    expect(next.code).toBe(0);
    expect(next.stdout).not.toBe(first.stdout);
  });
});

describe("shell fixture: a file without a line", () => {
  const { sh } = shellOn("shell");

  test("comment before the declaration: the declaration", async () => {
    const out = await sh("def", "run", "src/run.ts", "--no-body");
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("run → src/run.ts:5:");
  });

  test("used, not declared: a comment mention is skipped, the import resolves", async () => {
    const out = await sh("refs", "mergePath", "src/page.ts");
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("mergePath: ");
    expect(out.stdout).toContain("src/page.ts");
    expect(out.stdout).not.toContain("src/router/path.ts");
  });

  test("a name the file does not use: one error line asking for file:line", async () => {
    const out = await sh("refs", "greet", "src/page.ts");
    expect(out.code).toBe(1);
    expect(out.stderr).toBe(
      'no declaration or use of "greet" in src/page.ts; give src/page.ts:<line>',
    );
  });
});

describe("plain JavaScript with a jsconfig.json", () => {
  const { sh } = shellOn("plain-js");

  test("used, not declared: the references of the imported name", async () => {
    const out = await sh("refs", "joinPath", "src/app.js");
    expect(out.code).toBe(0);
    golden("plain-js-refs", out.stdout);
    expect(out.stdout).toContain("src/other.js");
  });

  test("by name only", async () => {
    const out = await sh("refs", "joinPath");
    expect(out.code).toBe(0);
    expect(out.stdout).toContain("src/app.js");
    expect(out.stdout).toContain("src/other.js");
  });
});

describe("shell fixture: a common name keeps every exact match", () => {
  const { fx, sh } = shellOn("shell");
  mkdirSync(join(fx.dir, "src/gen"));
  for (let i = 0; i < 130; i++)
    writeFileSync(
      join(fx.dir, `src/gen/g${i}.ts`),
      `export function fetchOne() { return ${i}; }\n`,
    );

  test("130 declarations are 130 matches, not the first 100", async () => {
    const out = await sh("refs", "fetchOne");
    expect(out.code).toBe(2);
    expect(out.stdout.split("\n")[0]).toBe('130 matches for "fetchOne"; run one:');
  });

  test("rename lists them all and writes nothing", async () => {
    const before = readFileSync(join(fx.dir, "src/gen/g0.ts"), "utf8");
    const out = await sh("rename", "fetchOne", "fetchTwo");
    expect(out.code).toBe(2);
    expect(readFileSync(join(fx.dir, "src/gen/g0.ts"), "utf8")).toBe(before);
  });
});

describe("shell fixture: a server answer cut inside one name is listed, never run", () => {
  const { fx, sh } = shellOn("shell");
  // 300 merged declarations in one file fill the server's cap and hide the one in other.ts.
  const merged = Array.from({ length: 300 }, (_, i) => `export interface Cutoff { a${i}: 1 }\n`);
  writeFileSync(join(fx.dir, "src/merged.ts"), merged.join(""));
  writeFileSync(join(fx.dir, "src/other.ts"), "export function Cutoff() { return 1; }\n");

  test("rename lists with the cut header and writes nothing", async () => {
    const before = readFileSync(join(fx.dir, "src/merged.ts"), "utf8");
    const out = await sh("rename", "Cutoff", "Cut");
    expect(out.code).toBe(2);
    expect(out.stdout.split("\n")[0]).toBe(
      'at least 1 match for "Cutoff"; the search was cut, so more may exist; run one:',
    );
    expect(readFileSync(join(fx.dir, "src/merged.ts"), "utf8")).toBe(before);
  });
});

describe("shell fixture: a file without a line checks the whole file or says it did not", () => {
  const { fx, sh } = shellOn("shell");
  const mentions = (n: number) => "// greet\n".repeat(n);
  const use = 'import { greet } from "./lib/greet";\nexport const x = greet;\n';
  writeFileSync(join(fx.dir, "src/late.ts"), mentions(30) + use);
  writeFileSync(join(fx.dir, "src/later.ts"), mentions(205) + use);

  test("a use after 30 comment mentions is found", async () => {
    const out = await sh("refs", "greet", "src/late.ts");
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("greet: ");
  });

  test("past the bound: it says how many it checked and asks for file:line", async () => {
    const out = await sh("refs", "greet", "src/later.ts");
    expect(out.code).toBe(1);
    expect(out.stderr).toBe(
      'checked only the first 200 matches of "greet" in src/later.ts; give src/later.ts:<line>',
    );
  });
});

describe("shell fixture: flags and paths from a subfolder", () => {
  const { fx, sh } = shellOn("shell", "src/lib");
  mkdirSync(join(fx.dir, "src/with space"));
  writeFileSync(join(fx.dir, "src/with space/s.ts"), "export const s = 1;\n");

  test("a path with a space in a tool error stays one path", async () => {
    const out = await sh("mv", "greet.ts", "../with space/s.ts", "--dry-run");
    expect(out.stderr).toBe("the target exists: ../with space/s.ts");
  });

  test("--offset 0 is the first page", async () => {
    const plain = await sh("refs", "greet");
    expect(plain.code).toBe(0);
    const zero = await sh("refs", "greet", "--offset", "0");
    expect(zero).toEqual(plain);
  });

  test("answers name paths from the working directory, like the arguments", async () => {
    const refs = await sh("refs", "greet");
    expect(refs.code).toBe(0);
    expect(refs.stdout).toContain("\n../app.ts\n");
    expect(refs.stdout).not.toMatch(/^src\//m);
    const outline = await sh("outline", "greet.ts");
    expect(outline.stdout).toStartWith("greet.ts — 1 symbol\n");
    const dry = await sh("rename", "greet", "hello", "--dry-run");
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain("\ngreet.ts: 1:17");
    expect(dry.stdout).toMatch(/^\.\.\/app\.ts: /m);
    expect(dry.stdout).not.toMatch(/^src\//m);
    const def = await sh("def", "start", "--no-body");
    expect(def.stdout).toStartWith("start → ../app.ts:");
    // A ready command of a list carries a path that runs from this folder.
    const list = await sh("refs", "Context");
    expect(list.code).toBe(2);
    const ready = argvOf(list.stdout.split("\n")[1] as string);
    expect(ready[2]).toStartWith("../");
    expect((await sh(...ready)).code).toBe(0);
  });

  test("a bare file name after a name of refs is a second name; ./ makes it a place", async () => {
    const one = await sh("refs", "greet");
    const out = await sh("refs", "greet", "greet.ts");
    expect(out.code).toBe(1);
    expect(out.stdout).toBe(one.stdout);
    expect(out.stderr).toStartWith('no symbol named "greet.ts"');
    expect(out.stderr).toEndWith("; for the file, write ./greet.ts");
    const place = await sh("refs", "greet", "./greet.ts");
    expect(place.code).toBe(0);
    expect(place.stdout).toStartWith("greet");
    // rename is a one-name command: a bare file after the names is still its place.
    const rename = await sh("rename", "greet", "hello", "greet.ts", "--dry-run");
    expect(rename.code).toBe(0);
    expect(rename.stdout).toContain("\ngreet.ts: 1:17");
  });

  test("an error of a tool names paths from the working directory", async () => {
    const exists = await sh("mv", "greet.ts", "../body.ts");
    expect(exists.stderr).toBe("the target exists: ../body.ts");
    const hidden = await sh("mv", "greet.ts", ".git/x.ts");
    expect(hidden.stderr).toBe("groot does not move files under .git: .git/x.ts");
  });
});

describe("plain JavaScript without a config: query files left closed", () => {
  const { fx, sh } = shellOn("plain-js-bare");
  mkdirSync(join(fx.dir, "src/many"));
  for (let i = 0; i < LOAD.maxDocs + 10; i++)
    writeFileSync(
      join(fx.dir, `src/many/a${i}.js`),
      `// call runIt here\nexport const v${i} = 1;\n`,
    );
  mkdirSync(join(fx.dir, "src/zz"));
  writeFileSync(join(fx.dir, "src/zz/one.js"), "export function runIt() { return 1; }\n");
  writeFileSync(join(fx.dir, "src/zz/two.js"), "export function runIt() { return 2; }\n");

  test("a name lookup says the search was cut, never one match or no symbol", async () => {
    const out = await sh("refs", "runIt");
    expect(out.code).not.toBe(0);
    expect(out.stdout + out.stderr).toContain("the search was cut");
  });
});

describe("plain JavaScript without a config", () => {
  const { sh } = shellOn("plain-js-bare");

  test("symbols finds a name by a part of it", async () => {
    const out = await sh("symbols", "joinP");
    expect(out.code).toBe(0);
    expect(out.stdout).toContain("joinPath  function  src/path.js:1");
  });
});

describe("shell fixture: the commands that came from the MCP-only tools", () => {
  const { fx, sh } = shellOn("shell");
  writeFileSync(
    join(fx.dir, "src/shape.ts"),
    [
      "export interface Shape {",
      "  area(): number;",
      "}",
      "export class Square implements Shape {",
      "  area(): number {",
      "    const side = 2;",
      "    return side * side;",
      "  }",
      "}",
      "export class Circle implements Shape {",
      "  area(): number {",
      "    return 3;",
      "  }",
      "}",
      "export const unit: Shape = new Square();",
      "export const twice = (n: number) => n + n + unit.area();",
      "",
    ].join("\n"),
  );
  writeFileSync(join(fx.dir, "src/broken.ts"), 'export const wrong: number = "text";\n');
  writeFileSync(
    join(fx.dir, "src/many.ts"),
    `import { greet } from "./lib/greet";\n${Array.from({ length: 30 }, (_, i) => `export const g${i} = greet("${i}");`).join("\n")}\n`,
  );

  test("hover: one match by name, and a local at file:line", async () => {
    const byName = await sh("hover", "collect");
    expect(byName.code).toBe(0);
    expect(byName.stdout).toContain("function collect(paths: string[]): string[]");
    const local = await sh("hover", "side", "src/shape.ts:7");
    expect(local.code).toBe(0);
    expect(local.stdout).toContain("const side: 2");
  });

  test("hover and brief of a name with several matches: the list, exit 2", async () => {
    for (const cmd of ["hover", "brief"]) {
      const out = await sh(cmd, "Context");
      expect(out.code).toBe(2);
      expect(out.stdout.split("\n")[1]).toStartWith(`groot ${cmd} Context `);
    }
  });

  test("brief: header, signature and the refs line; --body adds the source", async () => {
    const out = await sh("brief", "collect");
    expect(out.code).toBe(0);
    expect(out.stdout).toBe(
      "collect — function, src/store.ts:16:17\n  function collect(paths: string[]): string[]\n1 ref in 1 file · callers: src/store.ts:24 (top level)\n",
    );
    const body = await sh("brief", "collect", "--body");
    expect(body.stdout).toContain("  const out: string[] = [];");
    expect(out.stdout).not.toContain("  const out: string[] = [];");
  });

  test("brief of several names: one answer each, in order, --body for all; a miss as def gives it", async () => {
    const one = await sh("brief", "collect");
    const two = await sh("brief", "collect", "twice");
    expect(two.code).toBe(0);
    expect(two.stdout).toStartWith(`${one.stdout}\ntwice — `);
    const body = await sh("brief", "collect", "twice", "--body");
    expect(body.stdout).toContain("  const out: string[] = [];");
    expect(body.stdout).toContain("n + n + unit.area()");
    const miss = await sh("brief", "collect", "nopeName");
    const missDef = await sh("def", "collect", "nopeName", "--no-body");
    expect(miss.stdout).toBe(one.stdout);
    expect(miss.stderr).toBe(missDef.stderr);
    expect(miss.code).toBe(missDef.code);
    expect(miss.code).toBe(1);
  });

  test("rename takes one name; a file name after the names is still a place", async () => {
    const out = await sh("rename", "collect", "gather", "twice", "--dry-run");
    expect(out.code).toBe(1);
    expect(out.stderr).toBe(
      "groot rename takes one name, and twice is no file or place; run groot rename once per name",
    );
    expect(out.stderr).not.toContain("file not found");
    const inFile = await sh("rename", "collect", "gather", "src/store.ts", "--dry-run");
    expect(inFile.code).toBe(0);
    for (const argv of [
      ["refs", "collect", "twice"],
      ["impl", "Shape", "collect"],
      ["hover", "collect", "twice"],
    ]) {
      const r = await sh(...argv);
      expect(r.stderr).not.toContain("takes one name");
    }
  });

  test("refs of several names: one answer each, in order, as one name gives it", async () => {
    const one = await sh("refs", "collect");
    const other = await sh("refs", "twice");
    const two = await sh("refs", "collect", "twice");
    expect(two.code).toBe(0);
    expect(two.stderr).toBe("");
    expect(two.stdout).toBe(`${one.stdout}\n${other.stdout}`);
    const snippets = await sh("refs", "collect", "twice", "--snippets");
    expect(snippets.stdout).toBe(
      `${(await sh("refs", "collect", "--snippets")).stdout}\n${(await sh("refs", "twice", "--snippets")).stdout}`,
    );
  });

  test("impl of several names: one answer each, in order", async () => {
    const one = await sh("impl", "Shape");
    const other = await sh("impl", "Shape.area");
    expect(other.code).toBe(0);
    const two = await sh("impl", "Shape", "Shape.area");
    expect(two.code).toBe(0);
    expect(two.stdout).toBe(`${one.stdout}\n${other.stdout}`);
  });

  test("hover of several names: by name with its place line, at a place the hover text alone", async () => {
    const byName = await sh("hover", "collect");
    const local = await sh("hover", "side", "src/shape.ts:7");
    expect(byName.stdout).toStartWith("collect → src/store.ts:");
    const two = await sh("hover", "collect", "side", "src/shape.ts:7");
    expect(two.code).toBe(0);
    expect(two.stdout).toBe(`${byName.stdout}\n${local.stdout}`);
  });

  test("an unknown name among others: the others are answered, its error on stderr, exit 1", async () => {
    const one = await sh("refs", "collect");
    const out = await sh("refs", "noSuchName", "collect");
    expect(out.code).toBe(1);
    expect(out.stdout).toBe(one.stdout);
    expect(out.stderr).toStartWith('no symbol named "noSuchName"');
  });

  test("--offset with several names: a usage error that names the command", async () => {
    for (const cmd of ["refs", "impl"]) {
      const out = await sh(cmd, "collect", "Store", "--offset", "5");
      expect(out.code).toBe(1);
      expect(out.stdout).toBe("");
      expect(out.stderr).toBe(
        `--offset pages the targets of one name; give one name: groot ${cmd} <name> --offset N`,
      );
    }
  });

  test("def --type: the declaration of the type of a value", async () => {
    const out = await sh("def", "unit", "src/shape.ts:15", "--type", "--no-body");
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("unit → src/shape.ts:1:18 (lines 1-3)\n");
    const plain = await sh("def", "unit", "src/shape.ts:15", "--no-body");
    expect(plain.stdout).toStartWith("unit → src/shape.ts:15:14 (lines 15-15)\n");
  });

  test("impl: two implementations of an interface", async () => {
    const out = await sh("impl", "Shape");
    expect(out.code).toBe(0);
    expect(out.stdout).toStartWith("Shape: 2 implementations\n");
    expect(out.stdout).toContain("src/shape.ts:4:14");
    expect(out.stdout).toContain("src/shape.ts:10:14");
  });

  test("a column from the more-on-line note picks that match, with no note", async () => {
    const first = await sh("refs", "n", "src/shape.ts:16");
    expect(first.code).toBe(0);
    const note = /\((\d+) more on line: cols ([\d, ]+)\)/.exec(first.stdout);
    expect(note?.[1]).toBe("2");
    const col = (note?.[2] ?? "").split(", ")[0] as string;
    const second = await sh("refs", "n", `src/shape.ts:16:${col}`);
    expect(second.code).toBe(0);
    expect(second.stdout).not.toContain("more on line");
    expect(second.stdout).toStartWith("n: ");
  });

  test("refs with 30 uses: compact by default, source lines with --snippets, the declaration with --declaration", async () => {
    const auto = await sh("refs", "greet");
    expect(auto.code).toBe(0);
    expect(auto.stdout.trimEnd().split("\n").at(-1)).toBe("--snippets for source lines");
    const lines = await sh("refs", "greet", "--snippets", "--declaration");
    expect(lines.stdout).toContain('in g29: export const g29 = greet("29");');
    expect(lines.stdout).toContain("export function greet(name: string): string {");
    expect(lines.stdout).not.toContain("--snippets for source lines");
    const compact = await sh("refs", "greet", "--no-snippets");
    expect(compact.stdout).not.toContain("--snippets");
    expect(auto.stdout).not.toContain("export function greet(");
  });

  test("the paging hint of impl and def works as the flag it prints", async () => {
    const page = await sh("refs", "greet", "--limit", "5");
    const hint = /→ (--offset \d+)/.exec(page.stdout)?.[1] as string;
    expect(hint).toBe("--offset 5");
    const next = await sh("refs", "greet", "--limit", "5", ...hint.split(" "));
    expect(next.code).toBe(0);
    expect(next.stdout).toContain("(showing 6-10)");
  });

  test("check: clean files in one line; errors are listed and the exit code is 3", async () => {
    expect(await sh("check", "src/store.ts", "src/run.ts")).toEqual({
      stdout:
        "clean: src/store.ts, src/run.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
      stderr: "",
      code: 0,
    });
    const broken = await sh("check", "src/broken.ts", "src/store.ts");
    expect(broken.code).toBe(3);
    expect(broken.stdout).toStartWith("src/broken.ts — 1 error\nE 1:14  TS2322 ");
    expect(broken.stdout).toEndWith(
      "clean: src/store.ts\n(files that import these were not checked: after a change of an export, run the project's type check)\n",
    );
    const errorsOnly = await sh("check", "src/broken.ts", "--severity", "error");
    expect(errorsOnly.stdout).toStartWith("src/broken.ts — 1 error\n");
    expect(errorsOnly.code).toBe(3);
    // A missing file next to others: listed with its reason, exit 1 as with several targets
    // elsewhere; 1 wins over 3.
    const mixed = await sh("check", "src/broken.ts", "src/nope.ts");
    expect(mixed.code).toBe(1);
    expect(mixed.stdout).toStartWith("src/broken.ts — 1 error\n");
    expect(mixed.stdout).not.toContain("nope");
    expect(mixed.stderr).toBe("src/nope.ts — file not found");
    expect((await sh("check", "src/store.ts", "src/nope.ts")).code).toBe(1);
    const missing = await sh("check", "src/nope.ts");
    expect(missing).toEqual({ stdout: "", stderr: "src/nope.ts — file not found", code: 1 });
  });

  test("check: a missing file is not found whatever its extension; an existing one is not", async () => {
    const missing = await sh("check", "nope.txt");
    expect(missing).toEqual({ stdout: "", stderr: "nope.txt — file not found", code: 1 });
    writeFileSync(join(fx.dir, "notes.txt"), "x\n");
    const there = await sh("check", "notes.txt");
    expect(there.stderr).toStartWith("notes.txt — no provider for .txt");
  });

  test("a flag out of range is named as typed, with the range", async () => {
    const depth = await sh("outline", "src/store.ts", "--depth", "9");
    expect(depth).toEqual({ stdout: "", stderr: "--depth: must be from 1 to 6", code: 1 });
    const limit = await sh("symbols", "x", "--limit", "500");
    expect(limit.stderr).toMatch(/^--limit: must be from 1 to \d+$/);
  });

  test("a place outside the workspace: rename and mv refuse, def still reads", async () => {
    const other = copyFixture("shell");
    cleanups.push(() => other.cleanup());
    const file = join(other.dir, "src/store.ts");
    const before = readFileSync(file, "utf8");
    for (const dry of [[], ["--dry-run"]]) {
      const r = await sh("rename", "Store", "Box", `${file}:6`, ...dry);
      expect(r).toEqual({
        stdout: "",
        stderr: `${file} is outside this workspace (${fx.dir}); run it there: cd ${other.dir} && groot rename Store Box src/store.ts:6${dry.map((d) => ` ${d}`).join("")}`,
        code: 1,
      });
    }
    const mv = await sh("mv", file, "src/moved.ts");
    expect(mv.stderr).toBe(
      `${file} is outside this workspace (${fx.dir}); mv moves a file inside one project`,
    );
    expect(readFileSync(file, "utf8")).toBe(before);
    expect((await sh("def", "Store", `${file}:6`, "--no-body")).code).toBe(0);
  });
});
