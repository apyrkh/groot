import { describe, expect, test } from "bun:test";
import { CancelledError, LspClient, LspError } from "../../src/lsp/client";
import { createPipe } from "./pipe";

function pair() {
  const { a, b } = createPipe();
  return { client: new LspClient(a), server: new LspClient(b) };
}

describe("LspClient", () => {
  test("request and response", async () => {
    const { client, server } = pair();
    server.onRequest("echo", (p) => ({ got: p }));
    expect(await client.request("echo", { x: 1 })).toEqual({ got: { x: 1 } });
  });

  test("responses are matched by id when they arrive out of order", async () => {
    const { client, server } = pair();
    server.onRequest("slow", () => new Promise((r) => setTimeout(() => r("slow"), 30)));
    server.onRequest("fast", () => "fast");
    const [s, f] = await Promise.all([client.request("slow"), client.request("fast")]);
    expect([s, f]).toEqual(["slow", "fast"]);
  });

  test("error response rejects with LspError", async () => {
    const { client, server } = pair();
    server.onRequest("bad", () => {
      throw new Error("boom");
    });
    const err = await client.request("bad").catch((e) => e);
    expect(err).toBeInstanceOf(LspError);
    expect((err as LspError).message).toBe("boom");
  });

  test("unknown server request gets -32601", async () => {
    const { client, server } = pair();
    const err = await server.request("nope").catch((e) => e);
    expect((err as LspError).code).toBe(-32601);
    expect(client.pendingCount).toBe(0);
  });

  test("a throwing notification handler is reported and the client keeps working", async () => {
    const { a, b } = createPipe();
    const errors: string[] = [];
    const client = new LspClient(a, (e) => errors.push(e.message));
    const server = new LspClient(b);
    client.onNotification("bad", () => {
      throw new Error("handler broke");
    });
    server.onRequest("ping", () => "pong");
    server.notify("bad", {});
    await Bun.sleep(5);
    expect(errors).toEqual(["handler broke"]);
    expect(await client.request("ping")).toBe("pong");
  });

  test("notifications reach their handler", async () => {
    const { client, server } = pair();
    const seen: unknown[] = [];
    server.onNotification("n", (p) => seen.push(p));
    client.notify("n", { a: 1 });
    await Bun.sleep(5);
    expect(seen).toEqual([{ a: 1 }]);
  });

  test("abort sends $/cancelRequest and rejects with CancelledError", async () => {
    const { client, server } = pair();
    server.onRequest("hang", () => new Promise(() => {}));
    const cancels: unknown[] = [];
    server.onNotification("$/cancelRequest", (p) => cancels.push(p));
    const ac = new AbortController();
    const p = client.request("hang", null, ac.signal);
    await Bun.sleep(5);
    ac.abort();
    expect(await p.catch((e) => e)).toBeInstanceOf(CancelledError);
    await Bun.sleep(5);
    expect(cancels).toEqual([{ id: 1 }]);
    expect(client.pendingCount).toBe(0);
  });

  test("an already aborted signal sends nothing", async () => {
    const { client, server } = pair();
    const seen: string[] = [];
    server.onRequest("x", () => {
      seen.push("x");
    });
    const ac = new AbortController();
    ac.abort();
    expect(await client.request("x", null, ac.signal).catch((e) => e)).toBeInstanceOf(
      CancelledError,
    );
    await Bun.sleep(5);
    expect(seen).toEqual([]);
  });

  test("failPending rejects requests in flight", async () => {
    const { client, server } = pair();
    server.onRequest("hang", () => new Promise(() => {}));
    const p = client.request("hang");
    client.failPending(new Error("crashed"));
    expect(((await p.catch((e) => e)) as Error).message).toBe("crashed");
  });

  test("requests after close fail", async () => {
    const { client } = pair();
    client.close();
    expect(((await client.request("x").catch((e) => e)) as Error).message).toBe(
      "connection closed",
    );
  });
});
