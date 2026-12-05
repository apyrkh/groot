// One API: every command line gives the same bytes through the shell front end and through
// the MCP `groot` tool. One core serves both, so both have the same load budget.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createServer } from "../../src/mcp/server";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { shellDeps } from "../../src/shell/deps";
import { COMMANDS, runShell, stderrText } from "../../src/shell/shell";
import { splitCommand } from "../../src/shell/split";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";

setDefaultTimeout(realProcessTimeoutMs);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");
const providers = [createTsProvider({ logger })];
const core = createToolCore({ runtime, logger, providers, tools: allTools });
const fx = copyFixture("shell", { git: true });

/** The working directory of the MCP client: a test may move it into a subfolder. */
let cwd = fx.dir;
const server = createServer({
  core,
  makeRoots: () => ({ resolve: async () => cwd }),
  shell: (dir) => shellDeps(runtime, core, providers, dir),
  realpath: (p) => runtime.realpath(p).catch(() => p),
});
const client = new Client({ name: "parity", version: "0" }, { capabilities: {} });

beforeAll(async () => {
  // A file with one type error, for the exit code 3 of check.
  writeFileSync(join(fx.dir, "src/broken.ts"), 'export const wrong: number = "text";\n');
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => {
  await client.close();
  await server.close();
  await core.dispose();
  fx.cleanup();
});

/** What the `groot` bin writes for a line, and its exit code. */
async function shell(line: string, dir = fx.dir) {
  const split = splitCommand(line);
  if ("error" in split) throw new Error(split.error);
  const out = await runShell(shellDeps(runtime, core, providers, dir), split.words);
  return { text: out.stdout + stderrText(out), code: out.code };
}

async function mcp(line: string) {
  const res = await client.callTool({ name: "groot", arguments: { command: line } });
  const text = (res.content as { text: string }[]).map((c) => c.text).join("");
  return { text, isError: res.isError === true };
}

/** Command lines with the exit code the shell gives: every command, and every code. */
const LINES: readonly [string, number][] = [
  ["--help", 0],
  ["--version", 0],
  ["instructions", 0],
  ["instructions --mcp", 0],
  ["def collect", 0],
  ["def collect Store.add --no-body", 0],
  ["def ROOTS src/store.ts --type", 0],
  ["impl Store", 0],
  ["at src/store.ts:10", 0],
  ["grep -F 'p.replace(/' src", 0],
  ["grep mergePath --files --tests", 0],
  ["grep noSuchWordAnywhere", 0],
  ["refs collect --snippets --declaration", 0],
  ["refs Store --no-snippets", 0],
  ["hover collect", 0],
  ["brief collect --body", 0],
  ["outline src/store.ts --depth 1", 0],
  ["symbols Store --limit 2", 0],
  ["check src/store.ts src/run.ts", 0],
  ["rename collect gather --dry-run", 0],
  ["check src/broken.ts", 3],
  ["check src/broken.ts --severity error", 3],
  ["mv src/store.ts src/store2.ts --dry-run", 0],
  // Exit 1: errors, one or two lines, and a call with several targets where one failed.
  ["outline nope.ts", 1],
  ["refs noSuchName", 1],
  ["refs collect src/store.ts:1", 1],
  ["refs -n collect", 1],
  ["rename collect gather --dryrun", 1],
  ["mv src/store.ts src/run.ts", 1],
  ["frobnicate", 1],
  ["def collect noSuchName", 1],
  ["at src/store.ts:19 nope.ts:1 src/store.ts:1 --no-body", 1],
  ["check src/broken.ts nope.ts", 1],
  // Exit 2: several matches, the list of ready commands.
  ["refs Context", 2],
  ["def collect Context --no-body", 2],
  ["rename Context Ctx", 2],
];

describe("the shell command and the MCP tool give the same answer", () => {
  test("the table has a line for every command", () => {
    const used = new Set(LINES.map(([l]) => l.split(" ")[0]));
    // `status` shows a session that changes between calls: it has its own test below.
    used.add("status");
    for (const c of Object.keys(COMMANDS)) expect(`${c}: ${used.has(c)}`).toBe(`${c}: true`);
  });

  for (const [line, code] of LINES)
    test(`${line} (exit ${code})`, async () => {
      const a = await shell(line);
      const b = await mcp(line);
      expect(a.code).toBe(code);
      expect(b.text).toBe(a.text);
      expect(b.isError).toBe(code === 1);
      expect(a.text).not.toBe("");
    });

  test("a ready command of a list runs as it is, the first word groot included", async () => {
    const list = (await mcp("refs Context")).text.split("\n");
    const ready = (list[1] as string).split("   # ")[0] as string;
    expect(ready).toStartWith("groot refs Context ");
    const a = await shell(ready);
    expect(a.code).toBe(0);
    expect((await mcp(ready)).text).toBe(a.text);
  });

  test("a client root inside the repo: paths are typed and printed from that folder", async () => {
    cwd = join(fx.dir, "src/lib");
    try {
      for (const line of ["refs greet", "outline greet.ts", "mv greet.ts ../body.ts"]) {
        const a = await shell(line, cwd);
        expect((await mcp(line)).text).toBe(a.text);
      }
      const refs = (await mcp("refs greet")).text;
      expect(refs).toContain("../app.ts");
      expect(refs).not.toContain("src/app.ts");
      expect((await mcp("mv greet.ts ../body.ts")).text).toBe(
        "groot: the target exists: ../body.ts\n",
      );
    } finally {
      cwd = fx.dir;
    }
  });

  test("a real rename through the tool edits the files; the dry run before it changed nothing", async () => {
    const store = join(fx.dir, "src/store.ts");
    const before = readFileSync(store, "utf8");
    const dry = await mcp("rename collect gather --dry-run");
    expect(dry.isError).toBe(false);
    expect(readFileSync(store, "utf8")).toBe(before);
    const typo = await mcp("rename collect gather --dryrun");
    expect(typo.isError).toBe(true);
    expect(readFileSync(store, "utf8")).toBe(before);
    const done = await mcp("rename collect gather");
    expect(done.isError).toBe(false);
    expect(readFileSync(store, "utf8")).toContain("export function gather(");
    expect(readFileSync(store, "utf8")).not.toContain("collect");
  });
});

describe("status", () => {
  /** The found block: the part that does not depend on the session. */
  const found = (text: string) => text.slice(text.indexOf("language servers for ")).trimEnd();

  test("`groot status` and `groot_status` show the same found engines, in a shell and over MCP", async () => {
    const viaShell = await shell("status");
    const viaCommand = await mcp("status");
    const viaTool = await client.callTool({ name: "groot_status", arguments: {} });
    const toolText = (viaTool.content as { text: string }[]).map((c) => c.text).join("");
    expect(viaShell.code).toBe(0);
    expect(found(viaShell.text)).toContain("TypeScript\n  tsgo  serves");
    expect(found(viaCommand.text)).toBe(found(viaShell.text));
    expect(found(toolText)).toBe(found(viaShell.text));
  });
});
