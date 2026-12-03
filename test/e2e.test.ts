import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyFixture, repoPyServer } from "./fixture-helpers";
import { buildCli, initialize, runtimesUnderTest, type Session, startServer } from "./helpers";

beforeAll(buildCli);

for (const runtime of runtimesUnderTest()) {
  describe(`e2e on ${runtime}`, () => {
    let session: Session | undefined;
    afterEach(() => session?.kill());

    test("the guide is on initialize, as a prompt and as a resource", async () => {
      session = startServer(runtime);
      const init = await initialize(session);
      const { instructions } = init.result as { instructions?: string };
      expect(instructions).toContain("lsp_rename");
      const prompts = await session.request(2, "prompts/list");
      expect((prompts.result as { prompts: { name: string }[] }).prompts[0]?.name).toBe(
        "groot_guide",
      );
      const prompt = await session.request(3, "prompts/get", { name: "groot_guide" });
      const messages = (prompt.result as { messages: { content: { text: string } }[] }).messages;
      expect(messages[0]?.content.text).toBe(instructions as string);
      const list = await session.request(4, "resources/list");
      expect((list.result as { resources: { uri: string }[] }).resources[0]?.uri).toBe(
        "groot://guide",
      );
      const read = await session.request(5, "resources/read", { uri: "groot://guide" });
      expect((read.result as { contents: { text: string }[] }).contents[0]?.text).toBe(
        instructions as string,
      );
    });

    test("initialize and tools/list return the eleven tools", async () => {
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
      const tools = (list.result as { tools: { name: string; inputSchema: object }[] }).tools;
      expect(tools.map((t) => t.name)).toEqual([
        "lsp_definition",
        "lsp_hover",
        "lsp_references",
        "lsp_diagnostics",
        "lsp_rename",
        "lsp_move_file",
        "lsp_fix_imports",
        "outline",
        "symbol_brief",
        "lsp_workspace_symbol",
        "groot_status",
      ]);
      const statusSchema = tools.find((t) => t.name === "groot_status")?.inputSchema as {
        properties?: object;
      };
      expect(Object.keys(statusSchema.properties ?? {})).toEqual([]);
      const renameSchema = tools[4]?.inputSchema as {
        required?: string[];
        properties: Record<string, { default?: unknown }>;
      };
      expect(renameSchema.required).toEqual(["file", "line", "newName"]);
      expect(renameSchema.properties.dryRun?.default).toBe(false);
      const diagSchema = tools[3]?.inputSchema as {
        required?: string[];
        properties: Record<string, { maxItems?: number; default?: unknown }>;
      };
      expect(diagSchema.required).toEqual(["files"]);
      expect(diagSchema.properties.files?.maxItems).toBe(20);
      expect(diagSchema.properties.severity?.default).toBe("warning");
      for (const t of tools.slice(0, 3)) {
        const schema = t.inputSchema as {
          required?: string[];
          properties: Record<string, unknown>;
        };
        expect(schema.required).toEqual(["file", "line"]);
        expect(Object.keys(schema.properties)).toEqual(
          expect.arrayContaining(["symbol", "column", "occurrence"]),
        );
      }
      const defn = tools[0]?.inputSchema as {
        properties: Record<string, { default?: unknown; enum?: string[] }>;
      };
      expect(defn.properties.kind?.enum).toEqual(["definition", "type", "implementation"]);
      expect(defn.properties.kind?.default).toBe("definition");
      expect(defn.properties.offset?.default).toBe(0);
      const refs = tools[2]?.inputSchema as { properties: Record<string, { default?: unknown }> };
      expect(refs.properties.limit?.default).toBe(100);
      // body: a boolean, off by default, on lsp_definition and symbol_brief.
      const brief = tools.find((t) => t.name === "symbol_brief")?.inputSchema as {
        properties: Record<string, { default?: unknown }>;
      };
      for (const p of [defn.properties.body, brief.properties.body])
        expect(p).toMatchObject({ type: "boolean", default: false });
      const snippets = refs.properties.snippets as { type?: string; default?: unknown };
      expect(snippets.type).toBe("boolean");
      expect("default" in snippets).toBe(false);
    });

    test("each tool answers on the single fixture", async () => {
      const fx = copyFixture("single");
      try {
        session = startServer(runtime, {}, fx.dir);
        await initialize(session);
        const call = async (id: number, name: string, args: object) => {
          const res = await session?.request(id, "tools/call", { name, arguments: args }, 30_000);
          const r = res?.result as { isError?: boolean; content: { text: string }[] };
          expect(r.isError).toBeUndefined();
          return r.content[0]?.text ?? "";
        };
        const def = await call(10, "lsp_definition", {
          file: "src/index.ts",
          line: 3,
          symbol: "add",
        });
        expect(def).toBe(
          "add → src/math.ts:1:17\n  export function add(a: number, b: number): number {",
        );
        expect(
          await call(11, "lsp_hover", { file: "src/index.ts", line: 3, symbol: "add" }),
        ).toContain("add(a: number, b: number): number");
        const refs = await call(12, "lsp_references", {
          file: "src/math.ts",
          line: 1,
          symbol: "add",
        });
        expect(refs).toContain("add: 4 refs in 2 files\n");
        expect(await call(13, "lsp_diagnostics", { files: ["src/index.ts", "src/nope.ts"] })).toBe(
          "src/nope.ts — file not found\nclean: src/index.ts",
        );
        const dry = await call(14, "lsp_rename", {
          file: "src/math.ts",
          line: 1,
          symbol: "add",
          newName: "plus",
          dryRun: true,
        });
        expect(dry).toBe(
          "Would rename add → plus: 5 edits in 3 files (dry run, nothing written)\nsrc/index.ts: 1:10, 3:22\nsrc/math.ts: 1:17\nsrc/other.ts: 1:10, 3:21",
        );
        expect(readFileSync(join(fx.dir, "src/math.ts"), "utf8")).toContain("function add(");
        for (const line of session.stdoutLines) expect(JSON.parse(line).jsonrpc).toBe("2.0");
      } finally {
        fx.cleanup();
      }
    }, 60_000);

    test("TS 7 workspace: tsgo serves every TS tool and groot_status names it", async () => {
      const fx = copyFixture("single", { ts7: true });
      try {
        session = startServer(runtime, {}, fx.dir);
        await initialize(session);
        const call = async (id: number, name: string, args: object) => {
          const res = await session?.request(id, "tools/call", { name, arguments: args }, 30_000);
          const r = res?.result as { isError?: boolean; content: { text: string }[] };
          expect(r.isError).toBeUndefined();
          return r.content[0]?.text ?? "";
        };
        const add = { file: "src/index.ts", line: 3, symbol: "add" };
        expect(await call(10, "lsp_definition", add)).toBe(
          "add → src/math.ts:1:17\n  export function add(a: number, b: number): number {",
        );
        expect(await call(11, "lsp_hover", add)).toContain("add(a: number, b: number): number");
        expect(
          await call(12, "lsp_references", { file: "src/math.ts", line: 1, symbol: "add" }),
        ).toContain("add: 4 refs in 2 files\n");
        expect(await call(13, "lsp_diagnostics", { files: ["src/index.ts"] })).toBe(
          "clean: src/index.ts",
        );
        expect(
          await call(14, "lsp_rename", {
            file: "src/math.ts",
            line: 1,
            symbol: "add",
            newName: "plus",
            dryRun: true,
          }),
        ).toContain("Would rename add → plus: 5 edits in 3 files");
        const status = (await call(15, "groot_status", {})).split("\n");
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

    test("Python fixture: the tools answer through basedpyright", async () => {
      const fx = copyFixture("python");
      try {
        session = startServer(runtime, { GROOT_PY_SERVER_PATH: repoPyServer }, fx.dir);
        await initialize(session);
        const call = async (id: number, name: string, args: object) => {
          const res = await session?.request(id, "tools/call", { name, arguments: args }, 60_000);
          const r = res?.result as { isError?: boolean; content: { text: string }[] };
          expect(r.isError).toBeUndefined();
          return r.content[0]?.text ?? "";
        };
        const use = { file: "shop/cart.py", line: 6, symbol: "apply_discount" };
        expect(await call(10, "lsp_definition", use)).toBe(
          "apply_discount → shop/pricing.py:4:5\n  def apply_discount(price: float, rate: float) -> float:",
        );
        expect(await call(11, "lsp_hover", use)).toContain("Return the price after a discount.");
        expect(
          await call(12, "lsp_references", {
            file: "shop/pricing.py",
            line: 4,
            symbol: "apply_discount",
          }),
        ).toContain("apply_discount: 4 refs in 2 files\n");
        expect(await call(13, "lsp_diagnostics", { files: ["shop/broken.py"] })).toContain(
          "reportAssignmentType",
        );
        expect(await call(14, "outline", { file: "shop/shapes.py" })).toContain("class Square");
        expect(
          await call(15, "lsp_definition", {
            file: "shop/shapes.py",
            line: 4,
            symbol: "area",
            kind: "implementation",
          }),
        ).toContain("area: 3 implementations");
        expect(
          await call(16, "lsp_rename", {
            file: "shop/pricing.py",
            line: 4,
            symbol: "apply_discount",
            newName: "discounted",
            dryRun: true,
          }),
        ).toContain("Would rename apply_discount → discounted: 5 edits in 3 files");
        expect(await call(17, "lsp_workspace_symbol", { query: "Circle" })).toContain(
          "Circle  class  shop/shapes.py:16",
        );
        const status = (await call(18, "groot_status", {})).split("\n");
        expect(status[1]).toMatch(/^py {2}\S+ {2}basedpyright · \d+\.\d+\.\d+ \(override\) · /);
        for (const line of session.stdoutLines) expect(JSON.parse(line).jsonrpc).toBe("2.0");
        expect(session.stderr()).not.toMatch(/\] (warn|error):/);
      } finally {
        fx.cleanup();
      }
    }, 90_000);

    test("tools/call with an unknown tool gives isError and names the tool", async () => {
      session = startServer(runtime);
      await initialize(session);
      const res = await session.request(4, "tools/call", { name: "lsp_nope", arguments: {} });
      expect(res.error).toBeUndefined();
      const result = res.result as { isError?: boolean; content: { type: string; text: string }[] };
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain("lsp_nope");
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
      expect(lines).toHaveLength(2);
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
