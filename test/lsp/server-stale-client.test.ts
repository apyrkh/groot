import { describe, expect, test } from "bun:test";
import type { LspClient } from "../../src/lsp/client";
import { ServerDiagnostics } from "../../src/lsp/server-diagnostics";
import { ServerReadiness } from "../../src/lsp/server-readiness";
import type { EngineSetup } from "../../src/providers/types";
import { FakeClock } from "./fake-clock";

/** A client that only records its notification handlers. */
function stubClient() {
  const handlers = new Map<string, (p: unknown) => void>();
  const client = {
    onNotification: (m: string, h: (p: unknown) => void) => handlers.set(m, h),
  } as unknown as LspClient;
  return { client, send: (m: string, p: unknown) => handlers.get(m)?.(p) };
}

describe("messages of a dead client", () => {
  test("a stale $/progress begin does not keep readiness busy", async () => {
    const clock = new FakeClock();
    const server = { client: undefined as LspClient | undefined, launchedAt: 0 };
    const ready = new ServerReadiness({
      clock,
      quietMs: 50,
      capMs: 1000,
      toFileUri: (p) => `file://${p}`,
      server,
    });
    const oldC = stubClient();
    const newC = stubClient();
    server.client = oldC.client;
    ready.attach(oldC.client, {} as EngineSetup);
    server.client = newC.client;
    ready.attach(newC.client, {} as EngineSetup);
    oldC.send("$/progress", { token: "t", value: { kind: "begin" } });
    ready.onDiagnostics();
    await clock.advance(60);
    expect(ready.tracker.isReady()).toBe(true);
    newC.send("$/progress", { token: "n", value: { kind: "begin" } });
    expect(ready.tracker.isReady()).toBe(false);
  });

  test("a stale publish does not reach the cache", () => {
    const clock = new FakeClock();
    const server = { client: undefined as LspClient | undefined, launchedAt: 0 };
    let published = 0;
    const diags = new ServerDiagnostics({
      clock,
      logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
      providerId: "fake",
      runtime: { fromFileUri: (u: string) => u.slice(7) } as never,
      timeouts: { diagQuietMs: 10, diagCapMs: 100, diagSettleMs: 0 },
      server: server as never,
      docs: { has: () => true, version: () => 1 },
      onOpenDocPublish: () => {
        published++;
      },
    });
    const oldC = stubClient();
    const newC = stubClient();
    server.client = newC.client;
    diags.attach(oldC.client);
    diags.attach(newC.client);
    const msg = { uri: "file:///a.fake", diagnostics: [] };
    oldC.send("textDocument/publishDiagnostics", msg);
    expect(published).toBe(0);
    newC.send("textDocument/publishDiagnostics", msg);
    expect(published).toBe(1);
  });
});
