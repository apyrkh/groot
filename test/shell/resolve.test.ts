// Name resolution and the list of the shell command, in process, on a real TypeScript server.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";

setDefaultTimeout(realProcessTimeoutMs);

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

  test("a method and a function with one name list; Container.member picks the member", async () => {
    const both = await sh("def", "run");
    expect(both.code).toBe(2);
    expect(both.stdout).toContain("# Job.run");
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
      "lsp_references",
      { file: join(fx.dir, "src/lib/greet.ts"), line: 1, symbol: "greet" },
      { root: fx.dir },
    );
    expect(out.stdout).toBe(`${tool.text}\n`);
  });

  test("the paging hint works as a flag", async () => {
    const first = await sh("refs", "greet", "--limit", "1");
    const hint = /offset=(\d+)/.exec(first.stdout);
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
      'at least 1 matches for "Cutoff"; the search was cut, so more may exist; run one:',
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
    expect(out.stderr).toBe("newPath exists: ../with space/s.ts");
  });

  test("--offset 0 is the first page", async () => {
    const plain = await sh("refs", "greet");
    expect(plain.code).toBe(0);
    const zero = await sh("refs", "greet", "--offset", "0");
    expect(zero).toEqual(plain);
  });

  test("an error of a tool names paths from the working directory", async () => {
    const exists = await sh("mv", "greet.ts", "../body.ts");
    expect(exists.stderr).toBe("newPath exists: ../body.ts");
    const hidden = await sh("mv", "greet.ts", ".git/x.ts");
    expect(hidden.stderr).toBe("groot does not move files under .git: .git/x.ts");
  });
});

describe("plain JavaScript without a config: query files left closed", () => {
  const { fx, sh } = shellOn("plain-js-bare");
  mkdirSync(join(fx.dir, "src/many"));
  for (let i = 10; i < 70; i++)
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
