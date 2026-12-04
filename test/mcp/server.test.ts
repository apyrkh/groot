// The MCP front end on a fake core: the tool list, how a command line becomes a shell call,
// how the answer is mapped, and the working directory.
import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { encode } from "gpt-tokenizer";
import type { RunOptions, ToolResult } from "../../src/core/tool-core";
import { renderInstructions } from "../../src/guide";
import { createLogger } from "../../src/logger";
import { createRootResolver } from "../../src/mcp/roots";
import { createServer, TOOL_LIST } from "../../src/mcp/server";
import { detectRuntime } from "../../src/runtime";
import { HELP } from "../../src/shell/format";

/** Most tokens of the `tools/list` result (o200k_base as a proxy). */
const SCHEMA_BUDGET = 250;

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
});

const runtime = { ...detectRuntime(), cwd: () => "/the/cwd", writeStderr: () => {} };
const logger = createLogger(runtime, "error");

interface Call {
  tool: string;
  args: unknown;
  opts: RunOptions;
}

interface Setup {
  clientRoots?: () => { uri: string; name?: string }[];
  /** Existing paths; every working directory is its own workspace root when none has `.git`. */
  files?: readonly string[];
  answer?: (tool: string, args: unknown, opts: RunOptions) => Promise<ToolResult> | ToolResult;
}

async function connect(setup: Setup = {}) {
  const calls: Call[] = [];
  const core = {
    run: async (tool: string, args: unknown, opts: RunOptions): Promise<ToolResult> => {
      calls.push({ tool, args, opts });
      return (await setup.answer?.(tool, args, opts)) ?? { text: `${tool} answer` };
    },
  };
  const files = setup.files ?? [];
  const server = createServer({
    core,
    makeRoots: (s) => createRootResolver(s, runtime, logger),
    realpath: async (p) => p,
    shell: (cwd) => ({
      core,
      cwd,
      version: "9.9.9",
      exists: async (p) => files.includes(p),
      readText: async () => undefined,
      realpath: async (p) => p,
    }),
    active: [{ label: "TypeScript", engineLinks: [{ name: "tsgo", url: "https://example.test" }] }],
  });
  const client = new Client(
    { name: "test", version: "0" },
    { capabilities: setup.clientRoots ? { roots: { listChanged: true } } : {} },
  );
  let listCount = 0;
  if (setup.clientRoots) {
    const roots = setup.clientRoots;
    client.setRequestHandler(ListRootsRequestSchema, async () => {
      listCount++;
      return { roots: roots() };
    });
  }
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  const groot = (command: string) => client.callTool({ name: "groot", arguments: { command } });
  return { client, calls, groot, listCount: () => listCount };
}

const text = (res: object) =>
  (res as { content: { type: string; text: string }[] }).content.map((c) => c.text).join("");

describe("the tool list", () => {
  test("exactly two tools: groot with one string argument, and groot_status", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["groot", "groot_status"]);
    expect(tools[0]?.inputSchema).toEqual({
      type: "object",
      properties: { command: { type: "string", description: "A groot command line" } },
      required: ["command"],
      additionalProperties: false,
    });
    expect(tools[1]?.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
  });

  test("groot can write, so it is not marked read-only; groot_status is", async () => {
    const { client } = await connect();
    const [groot, status] = (await client.listTools()).tools;
    expect(groot?.annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
    expect(status?.annotations).toEqual({ readOnlyHint: true });
    expect(groot?._meta).toEqual({ "anthropic/alwaysLoad": true });
    expect(status?._meta).toBeUndefined();
  });

  test("the description: one command per call, examples, --help, not a shell, writes", () => {
    const d = TOOL_LIST[0]?.description ?? "";
    for (const part of ["One groot command per call", "`def <name>`", "`--help`", "Not a shell"])
      expect(d).toContain(part);
    expect(d).toContain("`rename` and `mv` write files unless `--dry-run` is given");
    expect(JSON.stringify(TOOL_LIST)).not.toMatch(/lsp_|symbol_brief|groot_write/);
  });

  test(`the tools/list result stays within ${SCHEMA_BUDGET} tokens`, () => {
    const tokens = encode(JSON.stringify(TOOL_LIST)).length;
    console.error(`tools/list: ${tokens} tokens (budget ${SCHEMA_BUDGET})`);
    expect(tokens).toBeLessThanOrEqual(SCHEMA_BUDGET);
  });

  test("only the tools capability: no prompt and no resource", async () => {
    const { client } = await connect();
    expect(client.getServerCapabilities()).toEqual({ tools: {} });
    await expect(client.listPrompts()).rejects.toThrow();
    await expect(client.listResources()).rejects.toThrow();
  });

  test("instructions: the MCP form of the block, then the language servers", async () => {
    const { client } = await connect();
    expect(client.getInstructions()).toBe(
      `${renderInstructions("mcp")}Language servers:\n- TypeScript: tsgo (https://example.test)`,
    );
  });
});

describe("tools/call", () => {
  test("an answer: the stdout of the command, no isError", async () => {
    const { groot, calls } = await connect({ files: ["/the/cwd/src/a.ts"] });
    const res = await groot("outline src/a.ts --depth 1");
    expect(text(res)).toBe("outline answer\n");
    expect(res.isError).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      tool: "outline",
      args: { file: "/the/cwd/src/a.ts", depth: 1 },
      opts: { root: "/the/cwd", cwd: "/the/cwd" },
    });
    expect(calls[0]?.opts.signal).toBeInstanceOf(AbortSignal);
  });

  test("a first word groot is dropped, so a ready command runs as it is", async () => {
    const { groot, calls } = await connect({ files: ["/the/cwd/my dir/a.ts"] });
    await groot("groot refs '$state' 'my dir/a.ts:12'");
    expect(calls[0]).toMatchObject({
      tool: "lsp_references",
      args: { file: "/the/cwd/my dir/a.ts", line: 12, symbol: "$state" },
    });
  });

  test("--help works through the tool", async () => {
    const { groot, calls } = await connect();
    expect(text(await groot("--help"))).toBe(`${HELP}\n`);
    expect(calls).toEqual([]);
  });

  test("an error: the stderr lines of the command, isError", async () => {
    const { groot, calls } = await connect();
    const res = await groot("outline nope.ts");
    expect(text(res)).toBe("groot: file not found: nope.ts\n");
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test("a two-line error keeps both lines", async () => {
    const { groot } = await connect({
      files: ["/the/cwd/a.ts"],
      answer: () => ({ text: "first\nsecond", isError: true }),
    });
    const res = await groot("refs x a.ts:3");
    expect(text(res)).toBe("groot: first\ngroot: second\n");
    expect(res.isError).toBe(true);
  });

  test("several matches (exit code 2): the list is an answer, not an error", async () => {
    const entry = (file: string, line: number) => ({
      name: "run",
      label: "function",
      path: file,
      line,
      file,
      lineText: "",
      tier: 1,
    });
    const exact = [entry("/the/cwd/a.ts", 2), entry("/the/cwd/b.ts", 3)];
    const { groot } = await connect({
      answer: () => ({ text: "", data: { entries: exact, total: 2, notes: [], exact } }),
    });
    const res = await groot("def run");
    expect(text(res)).toBe(
      '2 matches for "run"; run one:\ngroot def run a.ts:2   # run\ngroot def run b.ts:3   # run\n',
    );
    expect(res.isError).toBeUndefined();
  });

  test("a pipe is an error that names it, and nothing runs", async () => {
    const { groot, calls } = await connect();
    const res = await groot("refs mergePath | head -20");
    expect(text(res)).toBe(
      'groot: this tool runs one groot command, not a shell: remove "| head -20" (to see less, use --limit, --offset or --depth)\n',
    );
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test("a tool of the old API: one line that names the groot tool, nothing runs", async () => {
    const { client, calls } = await connect();
    const res = await client.callTool({ name: "lsp_references", arguments: { file: "a.ts" } });
    expect(text(res)).toBe(
      'groot: unknown tool "lsp_references"; send a groot command line to the groot tool (--help lists the commands)\n',
    );
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test("no command argument", async () => {
    const { client, calls } = await connect();
    const res = await client.callTool({ name: "groot", arguments: { file: "a.ts" } });
    expect(text(res)).toStartWith("groot: give one argument, command:");
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test("an argument beside command: one error line, nothing runs (no silent real write)", async () => {
    const { client, calls } = await connect();
    const res = await client.callTool({
      name: "groot",
      arguments: { command: "rename computeTotal sumItems", dryRun: true },
    });
    expect(text(res)).toBe(
      'groot: unknown argument "dryRun"; nothing ran. The tool takes only command: put flags such as --dry-run into the command line\n',
    );
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test("groot_status goes to the core", async () => {
    const { client, calls } = await connect();
    const res = await client.callTool({ name: "groot_status", arguments: {} });
    expect(text(res)).toBe("groot_status answer");
    expect(calls.map((c) => c.tool)).toEqual(["groot_status"]);
  });

  test("the request signal stops the command when the client cancels", async () => {
    let aborted = false;
    const ac = new AbortController();
    const { client } = await connect({
      files: ["/the/cwd/a.ts"],
      answer: async (_tool, _args, opts) => {
        await new Promise<void>((r) => opts.signal?.addEventListener("abort", () => r()));
        aborted = true;
        return { text: "cancelled", isError: true };
      },
    });
    const p = client.callTool(
      { name: "groot", arguments: { command: "outline a.ts" } },
      undefined,
      {
        signal: ac.signal,
      },
    );
    await new Promise((r) => setTimeout(r, 30));
    ac.abort();
    await p.catch(() => {});
    await new Promise((r) => setTimeout(r, 30));
    expect(aborted).toBe(true);
  });
});

describe("writes through the one tool", () => {
  const files = ["/the/cwd/src/a.ts"];

  test("rename and mv write; --dry-run previews", async () => {
    const { groot, calls } = await connect({ files });
    await groot("rename a b src/a.ts:1");
    await groot("rename a b src/a.ts:1 --dry-run");
    await groot("mv src/a.ts src/b.ts");
    await groot("mv src/a.ts src/b.ts --dry-run");
    expect(calls.map((c) => [c.tool, (c.args as { dryRun: boolean }).dryRun])).toEqual([
      ["lsp_rename", false],
      ["lsp_rename", true],
      ["lsp_move_file", false],
      ["lsp_move_file", true],
    ]);
  });

  test("a flag typo is an error and never a write", async () => {
    const { groot, calls } = await connect({ files });
    const res = await groot("rename a b src/a.ts:1 --dryrun");
    expect(text(res)).toBe('groot: unknown flag "--dryrun"; run groot --help\n');
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe("the working directory", () => {
  const outline = { name: "groot", arguments: { command: "outline a.ts" } };
  const cwds = (calls: Call[]) => calls.map((c) => c.opts.cwd);

  test("client without roots: the process working directory", async () => {
    const { client, calls } = await connect({ files: ["/the/cwd/a.ts"] });
    await client.callTool(outline);
    expect(cwds(calls)).toEqual(["/the/cwd"]);
  });

  test("client with roots: the first file:// root", async () => {
    const { client, calls } = await connect({
      files: ["/repo/a.ts"],
      clientRoots: () => [{ uri: "file:///repo" }, { uri: "file:///other" }],
    });
    await client.callTool(outline);
    expect(cwds(calls)).toEqual(["/repo"]);
  });

  test("a client root inside a repo: the workspace root is the folder with .git", async () => {
    const { client, calls } = await connect({
      files: ["/repo/.git", "/repo/packages/app/a.ts"],
      clientRoots: () => [{ uri: "file:///repo/packages/app" }],
    });
    await client.callTool(outline);
    expect(calls[0]?.opts).toMatchObject({ root: "/repo", cwd: "/repo/packages/app" });
    expect(calls[0]?.args).toEqual({ file: "/repo/packages/app/a.ts" });
  });

  test("roots are cached and refreshed on list_changed", async () => {
    let roots = [{ uri: "file:///one" }];
    const { client, calls, listCount } = await connect({
      files: ["/one/a.ts", "/two/a.ts"],
      clientRoots: () => roots,
    });
    await client.callTool(outline);
    await client.callTool(outline);
    expect(listCount()).toBe(1);
    roots = [{ uri: "file:///two" }];
    await client.sendRootsListChanged();
    await new Promise((r) => setTimeout(r, 30));
    await client.callTool(outline);
    expect(cwds(calls)).toEqual(["/one", "/one", "/two"]);
    expect(listCount()).toBe(2);
  });

  test("a failed roots/list is not cached: the next call asks again", async () => {
    let fail = true;
    const { client, calls, listCount } = await connect({
      files: ["/the/cwd/a.ts", "/repo/a.ts"],
      clientRoots: () => {
        if (fail) throw new Error("not yet");
        return [{ uri: "file:///repo" }];
      },
    });
    await client.callTool(outline);
    fail = false;
    await client.callTool(outline);
    expect(cwds(calls)).toEqual(["/the/cwd", "/repo"]);
    expect(listCount()).toBe(2);
  });

  test("roots with no file:// entry fall back to the working directory", async () => {
    const { client, calls } = await connect({ files: ["/the/cwd/a.ts"], clientRoots: () => [] });
    await client.callTool(outline);
    expect(cwds(calls)).toEqual(["/the/cwd"]);
  });
});
