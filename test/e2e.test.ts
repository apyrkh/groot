import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { buildCli, initialize, runtimesUnderTest, type Session, startServer } from "./helpers";

beforeAll(buildCli);

for (const runtime of runtimesUnderTest()) {
  describe(`e2e on ${runtime}`, () => {
    let session: Session | undefined;
    afterEach(() => session?.kill());

    test("initialize and tools/list return zero tools", async () => {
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
      expect(list.result).toEqual({ tools: [] });
    });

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
