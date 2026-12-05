import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyFixture, repoPyServer } from "./fixture-helpers";
import {
  buildCli,
  initialize,
  root,
  runtimesUnderTest,
  type Session,
  startServer,
} from "./helpers";

beforeAll(buildCli);

const grootBin = join(root, "dist/groot.js");
const mcpBlock = readFileSync(join(root, "skills/groot/mcp-instructions.md"), "utf8");

for (const runtime of runtimesUnderTest()) {
  describe(`e2e on ${runtime}`, () => {
    let session: Session | undefined;
    afterEach(() => session?.kill());

    test("the instructions are on initialize; there is no prompt and no resource", async () => {
      session = startServer(runtime);
      const init = await initialize(session);
      const result = init.result as { instructions?: string; capabilities: object };
      expect(result.instructions).toStartWith(mcpBlock);
      expect(result.instructions?.length).toBeLessThanOrEqual(3500);
      expect(Object.keys(result.capabilities)).toEqual(["tools"]);
      for (const method of ["prompts/list", "resources/list"]) {
        const res = await session.request(2, method);
        expect(res.error).toBeDefined();
      }
    });

    test("initialize and tools/list return the two tools", async () => {
      session = startServer(runtime);
      const init = await initialize(session);
      const result = init.result as {
        capabilities: { tools?: object };
        serverInfo: { name: string };
      };
      expect(result.serverInfo.name).toBe("groot-mcp");
      expect(result.capabilities.tools).toBeDefined();

      const list = await session.request(2, "tools/list");
      expect(list.error).toBeUndefined();
      const tools = (
        list.result as {
          tools: { name: string; inputSchema: object; annotations?: object }[];
        }
      ).tools;
      expect(tools.map((t) => t.name)).toEqual(["groot", "groot_status"]);
      expect(tools[0]?.inputSchema).toMatchObject({
        required: ["command"],
        properties: { command: { type: "string" } },
        additionalProperties: false,
      });
      expect(tools[0]?.annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
      expect(tools[1]?.inputSchema).toMatchObject({ properties: {} });
      expect(tools[1]?.annotations).toEqual({ readOnlyHint: true });
    });

    test("each command answers on the single fixture, the same through both bins", async () => {
      const fx = copyFixture("single", { git: true });
      try {
        session = startServer(runtime, {}, fx.dir);
        await initialize(session);
        let id = 10;
        const call = async (command: string) => {
          const res = await session?.request(
            id++,
            "tools/call",
            { name: "groot", arguments: { command } },
            30_000,
          );
          const r = res?.result as { isError?: boolean; content: { text: string }[] };
          return { text: r.content[0]?.text ?? "", isError: r.isError === true };
        };
        const ok = async (command: string) => {
          const r = await call(command);
          expect(`${command}: ${r.isError}`).toBe(`${command}: false`);
          return r.text;
        };
        expect(await ok("def add --no-body")).toBe(
          "add → src/math.ts:1:17\n  export function add(a: number, b: number): number {\n",
        );
        expect(await ok("hover add src/index.ts:3")).toContain("add(a: number, b: number): number");
        expect(await ok("refs add")).toContain("add: 4 refs in 2 files\n");
        // One file failed: exit 1 in the shell, so `isError`, as with several targets elsewhere.
        expect(await call("check src/index.ts src/nope.ts")).toEqual({
          text: "clean: src/index.ts\ngroot: src/nope.ts — file not found\n",
          isError: true,
        });
        expect(await ok("rename add plus --dry-run")).toBe(
          "Would rename add → plus: 5 edits in 3 files (dry run, nothing written)\nsrc/index.ts: 1:10, 3:22\nsrc/math.ts: 1:17\nsrc/other.ts: 1:10, 3:21\n",
        );
        expect(readFileSync(join(fx.dir, "src/math.ts"), "utf8")).toContain("function add(");
        expect(await call("outline nope.ts")).toEqual({
          text: "groot: file not found: nope.ts\n",
          isError: true,
        });
        expect(await call("refs add | head")).toMatchObject({ isError: true });
        // A structure-only file: the parser and the bundled grammar load in this runtime.
        expect(await ok("at tsconfig.json:5 --no-body")).toBe(
          'tsconfig.json:5 → compilerOptions.moduleResolution (lines 5-5)\n  "moduleResolution": "Bundler",\n',
        );

        // The same lines through the `groot` bin: the same bytes on stdout and stderr.
        for (const words of [
          ["def", "add", "--no-body"],
          ["refs", "add"],
          ["brief", "add"],
          ["outline", "src/math.ts"],
          ["at", "src/math.ts:2"],
          ["grep", "add", "src", "--limit", "3"],
          ["check", "src/index.ts"],
          ["rename", "add", "plus", "--dry-run"],
          ["outline", "nope.ts"],
          ["refs", "noSuchName"],
          ["outline", "tsconfig.json"],
          ["grep", "strict"],
          ["check", "tsconfig.json"],
        ]) {
          const bin = spawnSync(runtime, [grootBin, ...words], { cwd: fx.dir, encoding: "utf8" });
          const viaMcp = await call(words.join(" "));
          expect(viaMcp.text).toBe(bin.stdout + bin.stderr);
          expect(viaMcp.isError).toBe(bin.status === 1);
        }
        for (const line of session.stdoutLines) expect(JSON.parse(line).jsonrpc).toBe("2.0");
      } finally {
        fx.cleanup();
      }
    }, 120_000);

    test("TS 7 workspace: tsgo serves every TS command and groot_status names it", async () => {
      const fx = copyFixture("single", { ts7: true, git: true });
      try {
        session = startServer(runtime, {}, fx.dir);
        await initialize(session);
        let id = 10;
        const tool = async (name: string, args: object) => {
          const res = await session?.request(id++, "tools/call", { name, arguments: args }, 30_000);
          const r = res?.result as { isError?: boolean; content: { text: string }[] };
          expect(r.isError).toBeUndefined();
          return r.content[0]?.text ?? "";
        };
        const call = (command: string) => tool("groot", { command });
        expect(await call("def add src/index.ts:3 --no-body")).toBe(
          "add → src/math.ts:1:17\n  export function add(a: number, b: number): number {\n",
        );
        expect(await call("hover add src/index.ts:3")).toContain(
          "add(a: number, b: number): number",
        );
        expect(await call("refs add src/math.ts:1")).toContain("add: 4 refs in 2 files\n");
        expect(await call("check src/index.ts")).toBe("clean: src/index.ts\n");
        expect(await call("rename add plus src/math.ts:1 --dry-run")).toContain(
          "Would rename add → plus: 5 edits in 3 files",
        );
        const status = (await tool("groot_status", {})).split("\n");
        // A file opened by the last call may still have its readiness pull in flight.
        expect(status[1]).toMatch(
          / {2}tsgo · TS 7\.\d+\.\d+ \(workspace\) · (ready|warming 0s) · /,
        );
        for (const line of session.stdoutLines) expect(JSON.parse(line).jsonrpc).toBe("2.0");
        expect(session.stderr()).not.toMatch(/\] (warn|error):/);
      } finally {
        fx.cleanup();
      }
    }, 60_000);

    test("Python fixture: the commands answer through basedpyright", async () => {
      const fx = copyFixture("python", { git: true });
      try {
        session = startServer(runtime, { GROOT_PY_SERVER_PATH: repoPyServer }, fx.dir);
        await initialize(session);
        let id = 10;
        const tool = async (name: string, args: object) => {
          const res = await session?.request(id++, "tools/call", { name, arguments: args }, 60_000);
          const r = res?.result as { isError?: boolean; content: { text: string }[] };
          expect(r.isError).toBeUndefined();
          return r.content[0]?.text ?? "";
        };
        const call = (command: string) => tool("groot", { command });
        expect(await call("def apply_discount shop/cart.py:6 --no-body")).toBe(
          "apply_discount → shop/pricing.py:4:5\n  def apply_discount(price: float, rate: float) -> float:\n",
        );
        expect(await call("hover apply_discount shop/cart.py:6")).toContain(
          "Return the price after a discount.",
        );
        expect(await call("refs apply_discount shop/pricing.py:4")).toContain(
          "apply_discount: 4 refs in 2 files\n",
        );
        expect(await call("check shop/broken.py")).toContain("reportAssignmentType");
        expect(await call("outline shop/shapes.py")).toContain("class Square");
        expect(await call("impl area shop/shapes.py:4")).toContain("area: 3 implementations");
        expect(
          await call("rename apply_discount discounted shop/pricing.py:4 --dry-run"),
        ).toContain("Would rename apply_discount → discounted: 5 edits in 3 files");
        expect(await call("symbols Circle")).toContain("Circle  class  shop/shapes.py:16");
        const status = (await tool("groot_status", {})).split("\n");
        expect(status[1]).toMatch(/^py {2}\S+ {2}basedpyright · \d+\.\d+\.\d+ \(override\) · /);
        for (const line of session.stdoutLines) expect(JSON.parse(line).jsonrpc).toBe("2.0");
        expect(session.stderr()).not.toMatch(/\] (warn|error):/);
      } finally {
        fx.cleanup();
      }
    }, 90_000);

    test("tools/call with a tool of the old API gives isError and names the groot tool", async () => {
      session = startServer(runtime);
      await initialize(session);
      const res = await session.request(4, "tools/call", { name: "lsp_rename", arguments: {} });
      expect(res.error).toBeUndefined();
      const result = res.result as { isError?: boolean; content: { type: string; text: string }[] };
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toBe(
        'groot: unknown tool "lsp_rename"; send a groot command line to the groot tool (--help lists the commands)\n',
      );
    });

    test("ping gets an empty result", async () => {
      session = startServer(runtime);
      await initialize(session);
      const res = await session.request(3, "ping");
      expect(res.result).toEqual({});
    });

    test("stdout holds only JSON-RPC and the runtime is logged on stderr", async () => {
      session = startServer(runtime);
      await initialize(session);
      await session.request(2, "tools/list");
      await session.closeStdin();
      expect(session.stdoutLines.length).toBeGreaterThan(0);
      for (const line of session.stdoutLines) {
        const msg = JSON.parse(line) as { jsonrpc?: string };
        expect(msg.jsonrpc).toBe("2.0");
      }
      expect(session.stderr()).toContain(`started on ${runtime}`);
    });

    test("groot_status answers with the header and no server", async () => {
      session = startServer(runtime);
      await initialize(session);
      const res = await session.request(2, "tools/call", { name: "groot_status", arguments: {} });
      const r = res.result as { isError?: boolean; content: { text: string }[] };
      expect(r.isError).toBeUndefined();
      const lines = (r.content[0]?.text ?? "").split("\n");
      expect(lines[0]).toMatch(
        new RegExp(`^groot-mcp \\d+\\.\\d+\\.\\d+ · pid \\d+ · ${runtime} \\S+$`),
      );
      expect(lines[1]).toBe(
        "no language servers running (one starts on the first call for a file)",
      );
      expect(lines[2]).toStartWith("language servers for ");
    });

    test("stdin close exits with code 0", async () => {
      session = startServer(runtime);
      await initialize(session);
      expect(await session.closeStdin()).toBe(0);
    });

    test("SIGTERM exits with code 0", async () => {
      session = startServer(runtime);
      await initialize(session);
      const exited = new Promise<number | null>((r) => session?.proc.once("exit", (c) => r(c)));
      session.proc.kill("SIGTERM");
      expect(await exited).toBe(0);
    });
  });
}
