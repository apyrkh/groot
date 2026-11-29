import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { ToolSpec } from "../../src/core/tool-core";
import { GUIDE } from "../../src/guide";
import { createLogger } from "../../src/logger";
import { createRootResolver } from "../../src/mcp/roots";
import { createServer, type McpCore } from "../../src/mcp/server";
import { detectRuntime } from "../../src/runtime";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
});

const runtime = { ...detectRuntime(), cwd: () => "/the/cwd", writeStderr: () => {} };
const logger = createLogger(runtime, "error");

interface Call {
  name: string;
  args: unknown;
  root: string;
  signal: AbortSignal;
}

const tool: ToolSpec = {
  name: "demo",
  description: "A demo tool",
  args: [
    { name: "file", type: "string", required: true, description: "File" },
    { name: "limit", type: "number", default: 30, description: "Limit" },
  ],
  run: async () => ({ text: "unused" }),
};

async function connect(tools: ToolSpec[], clientRoots?: () => { uri: string; name?: string }[]) {
  const calls: Call[] = [];
  let aborted = false;
  const core: McpCore = {
    tools,
    run: async (name, args, opts) => {
      calls.push({ name, args, root: opts.root, signal: opts.signal as AbortSignal });
      if (name === "hang") {
        await new Promise<void>((r) => opts.signal?.addEventListener("abort", () => r()));
        aborted = true;
        return { text: "cancelled", isError: true };
      }
      return name === "demo"
        ? { text: "result text" }
        : { text: `unknown tool "${name}"`, isError: true };
    },
  };
  const server = createServer(core, (s) => createRootResolver(s, runtime, logger));
  const client = new Client(
    { name: "test", version: "0" },
    { capabilities: clientRoots ? { roots: { listChanged: true } } : {} },
  );
  let listCount = 0;
  if (clientRoots) {
    client.setRequestHandler(ListRootsRequestSchema, async () => {
      listCount++;
      return { roots: clientRoots() };
    });
  }
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  return { client, server, calls, listCount: () => listCount, aborted: () => aborted };
}

describe("MCP front-end", () => {
  test("empty table gives an empty tools/list", async () => {
    const { client } = await connect([]);
    expect((await client.listTools()).tools).toEqual([]);
  });

  test("a one-tool table drives tools/list with the derived schema", async () => {
    const { client } = await connect([tool]);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({
      name: "demo",
      description: "A demo tool",
      inputSchema: {
        type: "object",
        required: ["file"],
        properties: { file: { type: "string" }, limit: { type: "number", default: 30 } },
      },
    });
  });

  test("tools/call goes through core.run and maps the result", async () => {
    const { client, calls } = await connect([tool]);
    const res = await client.callTool({ name: "demo", arguments: { file: "a.ts" } });
    expect(res.content).toEqual([{ type: "text", text: "result text" }]);
    expect(res.isError).toBeUndefined();
    expect(calls[0]).toMatchObject({ name: "demo", args: { file: "a.ts" } });
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  test("unknown tool: successful response with isError and the name", async () => {
    const { client } = await connect([]);
    const res = await client.callTool({ name: "nope", arguments: {} });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toContain("nope");
  });

  test("the request signal aborts when the client cancels", async () => {
    const { client, aborted } = await connect([tool]);
    const ac = new AbortController();
    const p = client.callTool({ name: "hang", arguments: {} }, undefined, { signal: ac.signal });
    await new Promise((r) => setTimeout(r, 30));
    ac.abort();
    await p.catch(() => {});
    await new Promise((r) => setTimeout(r, 30));
    expect(aborted()).toBe(true);
  });
});

describe("routing guide", () => {
  test("instructions, prompt and resource carry the same text", async () => {
    const { client } = await connect([]);
    expect(client.getInstructions()).toBe(GUIDE);
    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((p) => p.name)).toEqual(["groot_guide"]);
    const prompt = await client.getPrompt({ name: "groot_guide" });
    expect(prompt.messages[0]?.content).toEqual({ type: "text", text: GUIDE });
    const resources = await client.listResources();
    expect(resources.resources.map((r) => r.uri)).toEqual(["groot://guide"]);
    const res = await client.readResource({ uri: "groot://guide" });
    expect(res.contents[0]).toMatchObject({ uri: "groot://guide", text: GUIDE });
    await expect(client.getPrompt({ name: "nope" })).rejects.toThrow(/unknown prompt/);
    await expect(client.readResource({ uri: "groot://nope" })).rejects.toThrow(/unknown resource/);
  });
});

describe("root resolution", () => {
  test("client without roots: the working directory", async () => {
    const { client, calls } = await connect([tool]);
    await client.callTool({ name: "demo", arguments: {} });
    expect(calls[0]?.root).toBe("/the/cwd");
  });

  test("client with roots: the first file:// root", async () => {
    const { client, calls } = await connect([tool], () => [
      { uri: "file:///repo" },
      { uri: "file:///other" },
    ]);
    await client.callTool({ name: "demo", arguments: {} });
    expect(calls[0]?.root).toBe("/repo");
  });

  test("roots are cached and refreshed on list_changed", async () => {
    let roots = [{ uri: "file:///one" }];
    const { client, calls, listCount } = await connect([tool], () => roots);
    await client.callTool({ name: "demo", arguments: {} });
    await client.callTool({ name: "demo", arguments: {} });
    expect(listCount()).toBe(1);
    roots = [{ uri: "file:///two" }];
    await client.sendRootsListChanged();
    await new Promise((r) => setTimeout(r, 30));
    await client.callTool({ name: "demo", arguments: {} });
    expect(calls.map((c) => c.root)).toEqual(["/one", "/one", "/two"]);
    expect(listCount()).toBe(2);
  });

  test("a failed roots/list is not cached: the next call asks again", async () => {
    let fail = true;
    const { client, calls, listCount } = await connect([tool], () => {
      if (fail) throw new Error("not yet");
      return [{ uri: "file:///repo" }];
    });
    await client.callTool({ name: "demo", arguments: {} });
    fail = false;
    await client.callTool({ name: "demo", arguments: {} });
    expect(calls.map((c) => c.root)).toEqual(["/the/cwd", "/repo"]);
    expect(listCount()).toBe(2);
  });

  test("roots with no file:// entry fall back to the working directory", async () => {
    const { client, calls } = await connect([tool], () => []);
    await client.callTool({ name: "demo", arguments: {} });
    expect(calls[0]?.root).toBe("/the/cwd");
  });
});
