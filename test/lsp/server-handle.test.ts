import { afterEach, describe, expect, test } from "bun:test";
import { rmSync, utimesSync, writeFileSync } from "node:fs";
import { CancelledError } from "../../src/lsp/client";
import { ServerHandle } from "../../src/lsp/server-handle";
import { makeEnv, pidAlive, sleep, type TestEnv, waitFor } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";

interface State {
  received: string[];
  openDocs: string[];
  docs: Record<string, { version: number; text: string }>;
  configReply: unknown;
  pid: number;
}

let env: TestEnv;
const handles: ServerHandle[] = [];
afterEach(async () => {
  await Promise.all(handles.splice(0).map((h) => h.shutdown().catch(() => {})));
  env.cleanup();
});

async function start(scenario: Scenario = {}, opts = {}, timeouts = {}) {
  env = makeEnv(scenario, opts);
  const h = await ServerHandle.start({
    runtime: env.runtime,
    logger: env.logger,
    provider: env.provider,
    root: env.root,
    timeouts,
  });
  handles.push(h);
  return h;
}

const state = (h: ServerHandle) => h.request<State>("fake/state");

describe("fake server smoke", () => {
  test("initialize, request and shutdown", async () => {
    const h = await start();
    expect(h.caps.syncKind).toBe(1);
    expect(h.caps.definition).toBe(true);
    const s = await state(h);
    expect(s.received).toEqual(["initialize", "initialized", "fake/state"]);
    const pid = h.pid;
    await h.shutdown();
    expect(pidAlive(pid)).toBe(false);
    await h.shutdown(); // idempotent
  });
});

describe("handshake", () => {
  test("object-form textDocumentSync", async () => {
    const h = await start({ sync: "object" });
    expect(h.caps.syncKind).toBe(2);
    expect(h.caps.openClose).toBe(true);
  });

  test("workspace/configuration is answered per item, in order", async () => {
    const h = await start({ configRequest: [{ section: "a" }, { section: "b.c" }] });
    let s = await state(h);
    for (let i = 0; i < 50 && s.configReply === undefined; i++) {
      await sleep(20);
      s = await state(h);
    }
    expect(s.configReply).toEqual([{ section: "a" }, { section: "b.c" }]);
  });

  test("progress create requests are answered (no -32601)", async () => {
    const h = await start({ progress: [{ beginMs: 10, endMs: 50 }] }, { quietMs: 50 });
    await h.open(env.file("a.fake"));
    const r = await h.waitReady();
    expect(r.ready).toBe(true);
    expect(env.logs.join("")).not.toContain("protocol error");
  });
});

describe("documents and uris", () => {
  test("didOpen once per path, languageId from the provider", async () => {
    const h = await start();
    const f = env.file("a.fake");
    await h.open(f);
    await h.open(f);
    const s = await state(h);
    expect(s.received.filter((m) => m === "textDocument/didOpen")).toHaveLength(1);
    expect(s.openDocs).toHaveLength(1);
    expect(h.isOpen(f)).toBe(true);
    expect(h.openPaths()).toEqual([f]);
  });

  test("a path with @ is sent as %40 and matches the diagnostics URI", async () => {
    const h = await start({ diagnosticsMs: 50 }, { quietMs: 50 });
    const f = env.file("@scope/pkg/a.fake");
    await h.open(f);
    const s = await state(h);
    expect(s.openDocs[0]).toContain("%40scope");
    expect(s.openDocs[0]).not.toContain("@");
    // Readiness fallback fires only if the diagnostics URI matched the opened path.
    expect((await h.waitReady()).ready).toBe(true);
  });
});

describe("readiness over the handle", () => {
  test("three tokens end at 100/200/400 ms: ready after the last end plus quiet", async () => {
    const h = await start(
      {
        progress: [
          { beginMs: 10, endMs: 100 },
          { beginMs: 10, endMs: 200 },
          { beginMs: 10, endMs: 400 },
        ],
      },
      { quietMs: 100 },
    );
    await h.open(env.file("a.fake"));
    const t = Date.now();
    const r = await h.waitReady();
    expect(r.ready).toBe(true);
    expect(Date.now() - t).toBeGreaterThanOrEqual(450);
  });

  test("a token that never ends hits the cap", async () => {
    const h = await start(
      { progress: [{ beginMs: 10, endMs: null }] },
      { quietMs: 50, capMs: 300 },
    );
    await h.open(env.file("a.fake"));
    const r = await h.waitReady();
    expect(r.ready).toBe(false);
    expect(r.ms).toBe(300);
  });

  test("no progress: diagnostics plus quiet", async () => {
    const h = await start({ diagnosticsMs: 100 }, { quietMs: 100 });
    await h.open(env.file("a.fake"));
    const t = Date.now();
    expect((await h.waitReady()).ready).toBe(true);
    expect(Date.now() - t).toBeGreaterThanOrEqual(180);
  });

  test("waitReady rejects on abort", async () => {
    const h = await start({ progress: [{ beginMs: 10, endMs: null }] }, { capMs: 5000 });
    await h.open(env.file("a.fake"));
    const ac = new AbortController();
    const p = h.waitReady(ac.signal);
    ac.abort();
    expect(await p.catch((e) => e)).toBeInstanceOf(CancelledError);
  });
});

describe("cancel", () => {
  test("abort sends $/cancelRequest and the server stops", async () => {
    const h = await start();
    const ac = new AbortController();
    const p = h.request("fake/slow", { ms: 10_000 }, ac.signal);
    await sleep(50);
    ac.abort();
    expect(await p.catch((e) => e)).toBeInstanceOf(CancelledError);
    expect((await state(h)).received).toContain("$/cancelRequest");
  });
});

describe("stderr", () => {
  test("lines are logged with a prefix and kept for errors", async () => {
    const h = await start({ stderrLines: ["one", "two"] });
    await waitFor(() => env.logs.join("").includes("[lsp:fake] two"));
    expect(env.logs.join("")).toContain("[lsp:fake] one");
    expect(h.lastStderr()).toEqual(["one", "two"]);
  });

  test("a stderr flood does not block, keeps 50 lines and shows 10", async () => {
    const h = await start({ stderrFloodBytes: 3_000_000 });
    expect(await state(h)).toBeDefined();
    await waitFor(() => env.logs.filter((l) => l.includes("[lsp:fake]")).length >= 30_000, 10_000);
    expect(h.lastStderr(100)).toHaveLength(50);
    expect(h.lastStderr()).toHaveLength(10);
  });

  test("nothing from a server reaches groot's stdout", async () => {
    // Server stdout is consumed as JSON-RPC only; groot logs go through runtime.writeStderr.
    const h = await start({ stderrLines: ["noise"] });
    await state(h);
    expect(env.logs.every((l) => l.startsWith("[groot-mcp]"))).toBe(true);
  });
});

describe("replies in tiny chunks", () => {
  test("framing survives 3-byte chunks", async () => {
    const h = await start({ chunkBytes: 3 });
    const s = await state(h);
    expect(s.received[0]).toBe("initialize");
  });
});

describe("shutdown", () => {
  test("clean shutdown sends shutdown then exit", async () => {
    const h = await start();
    const pid = h.pid;
    await h.shutdown();
    expect(pidAlive(pid)).toBe(false);
    expect(h.status).toBe("stopped");
    await expect(h.request("fake/state")).rejects.toThrow("shut down");
  });

  test("a hung shutdown is killed after the exit wait", async () => {
    const h = await start(
      { ignoreShutdown: true, ignoreExit: true },
      {},
      { shutdownMs: 200, exitMs: 600 },
    );
    const pid = h.pid;
    const t = Date.now();
    await h.shutdown();
    const took = Date.now() - t;
    expect(pidAlive(pid)).toBe(false);
    expect(took).toBeGreaterThanOrEqual(550);
    expect(took).toBeLessThan(2500);
  });
});

describe("crash and restart", () => {
  test("first crash: restart, re-open documents, next call works", async () => {
    const h = await start();
    const f = env.file("a.fake");
    await h.open(f);
    const oldPid = h.pid;
    process.kill(oldPid as number, "SIGKILL");
    await waitFor(() => h.pid !== oldPid && h.status === "running", 5000, "restart");
    const s = await state(h);
    expect(s.pid).not.toBe(oldPid);
    expect(s.openDocs).toHaveLength(1);
    expect(s.received).toContain("textDocument/didOpen");
  });

  test("requests in flight fail with a restart error", async () => {
    const h = await start();
    const p = h.request("fake/slow", { ms: 10_000 });
    await sleep(50);
    process.kill(h.pid as number, "SIGKILL");
    const err = (await p.catch((e) => e)) as Error;
    expect(err.message).toContain("crashed and was restarted — retry");
    expect(await state(h)).toBeDefined();
  });

  test("readiness resets on restart", async () => {
    const h = await start({ progress: [{ beginMs: 10, endMs: 50 }] }, { quietMs: 50 });
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ready).toBe(true);
    process.kill(h.pid as number, "SIGKILL");
    await waitFor(() => h.status === "restarting", 2000).catch(() => {});
    await h.request("fake/state");
    expect((await h.waitReady()).ready).toBe(true);
  });

  test("second crash: key stays failed with the last stderr lines, no new process", async () => {
    const h = await start({ stderrLines: ["boom line"] });
    process.kill(h.pid as number, "SIGKILL");
    await waitFor(
      () =>
        h.pid !== undefined && h.status === "running" && env.logs.join("").includes("restarting"),
      5000,
    );
    const second = h.pid as number;
    process.kill(second, "SIGKILL");
    await waitFor(() => h.status === "failed", 5000, "failed");
    const err = (await h.request("fake/state").catch((e) => e)) as Error;
    expect(err.message).toContain("fake server crashed twice:");
    expect(err.message).toContain("boom line");
    expect(err.message.split("\n").length).toBeLessThanOrEqual(11);
    await sleep(200);
    expect(h.pid).toBe(second);
  });

  test("a restart that hangs in initialize fails and its process is killed", async () => {
    env = makeEnv();
    const pids: number[] = [];
    const runtime = {
      ...env.runtime,
      spawn: (cmd: string, args: string[], o?: { cwd?: string; env?: Record<string, string> }) => {
        // The second process (the restart) never answers initialize.
        const env2 =
          pids.length === 0 ? o?.env : { FAKE_LSP: JSON.stringify({ initDelayMs: 60_000 }) };
        const proc = env.runtime.spawn(cmd, args, { ...o, ...(env2 ? { env: env2 } : {}) });
        if (proc.pid !== undefined) pids.push(proc.pid);
        return proc;
      },
    };
    const h = await ServerHandle.start({
      runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
      timeouts: { initMs: 300 },
    });
    handles.push(h);
    process.kill(h.pid as number, "SIGKILL");
    await waitFor(() => h.status === "failed", 5000, "failed");
    expect(pids).toHaveLength(2);
    await waitFor(() => !pidAlive(pids[1]), 2000, "restarted process gone");
    const err = (await h.request("x").catch((e) => e)) as Error;
    expect(err.message).toContain("could not restart");
  });

  test("a server that dies right after init ends up failed with its stderr", async () => {
    env = makeEnv({ crashAfterInitMs: 0, stderrLines: ["early death"] });
    // Exit right after initialize: start succeeds; the restart then crashes too.
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    handles.push(h);
    await waitFor(() => h.status === "failed", 5000, "failed");
    const err = (await h.request("x").catch((e) => e)) as Error;
    expect(err.message).toContain("crashed twice");
    expect(err.message).toContain("early death");
  });
});

describe("document sync", () => {
  const age = (p: string, sec: number) => {
    const t = Date.now() / 1000 - sec;
    utimesSync(p, t, t);
  };
  const count = (s: State, m: string) => s.received.filter((x) => x === m).length;
  const docOf = (s: State) => Object.values(s.docs)[0];

  test("an outside edit becomes a full-text didChange with version 2", async () => {
    const h = await start();
    const f = env.file("a.fake", "one\n");
    age(f, 100);
    expect((await h.sync(f)).version).toBe(1);
    writeFileSync(f, "two lines\nhere\n");
    age(f, 50);
    const d = await h.sync(f);
    expect(d).toMatchObject({ version: 2, text: "two lines\nhere\n" });
    const s = await state(h);
    expect(count(s, "textDocument/didOpen")).toBe(1);
    expect(count(s, "textDocument/didChange")).toBe(1);
    expect(docOf(s)).toEqual({ version: 2, text: "two lines\nhere\n" });
  });

  test("an unchanged file sends nothing more", async () => {
    const h = await start();
    const f = env.file("a.fake");
    age(f, 100);
    await h.sync(f);
    await h.sync(f);
    const s = await state(h);
    expect(count(s, "textDocument/didChange")).toBe(0);
    expect(count(s, "textDocument/didOpen")).toBe(1);
  });

  test("a deleted file is closed and the call fails with a clear error", async () => {
    const h = await start();
    const f = env.file("a.fake");
    await h.sync(f);
    rmSync(f);
    await expect(h.sync(f)).rejects.toThrow(`file not found: ${f}`);
    const s = await state(h);
    expect(s.openDocs).toEqual([]);
    expect(h.isOpen(f)).toBe(false);
  });

  test("the 51st file closes the least recently used one", async () => {
    const h = await start();
    const files = Array.from({ length: 51 }, (_, i) => env.file(`m${i}.fake`, `${i}\n`));
    for (const f of files) await h.sync(f);
    const s = await state(h);
    expect(s.openDocs).toHaveLength(50);
    expect(count(s, "textDocument/didClose")).toBe(1);
    expect(h.isOpen(files[0] as string)).toBe(false);
    expect(h.isOpen(files[50] as string)).toBe(true);
  });

  test("concurrent syncs of an edited file send one didChange", async () => {
    const h = await start();
    const f = env.file("a.fake", "v1\n");
    age(f, 100);
    await h.sync(f);
    writeFileSync(f, "version two\n");
    age(f, 40);
    await Promise.all([h.sync(f), h.sync(f), h.sync(f)]);
    expect(count(await state(h), "textDocument/didChange")).toBe(1);
  });

  test("after a crash restart the document comes back with its latest text and version", async () => {
    const h = await start();
    const f = env.file("a.fake", "v1\n");
    age(f, 100);
    await h.sync(f);
    writeFileSync(f, "second\n");
    age(f, 40);
    await h.sync(f);
    const oldPid = h.pid;
    process.kill(oldPid as number, "SIGKILL");
    await waitFor(() => h.pid !== oldPid && h.status === "running", 5000, "restart");
    const s = await state(h);
    expect(docOf(s)).toEqual({ version: 2, text: "second\n" });
    // A sync after the restart finds the disk unchanged: nothing more is sent.
    await h.sync(f);
    expect(count(await state(h), "textDocument/didChange")).toBe(0);
  });
});

describe("statusInfo", () => {
  test("running and ready, then a progress begin makes it not ready", async () => {
    const h = await start({ progress: [{ beginMs: 0, endMs: 50 }] }, { quietMs: 50 });
    expect(h.statusInfo()).toMatchObject({
      state: "running",
      openDocs: 0,
      engine: "fake-engine",
    });
    expect(h.statusInfo().pid).toBe(h.pid);
    expect(h.statusInfo().detail).toBeUndefined();
    const f = env.file("a.fake");
    await h.open(f);
    expect((await h.waitReady()).ready).toBe(true);
    const info = h.statusInfo();
    expect(info.ready).toBe(true);
    expect(info.openDocs).toBe(1);
    h.readiness.onProgress("late", "begin");
    const busy = h.statusInfo();
    expect(busy.ready).toBe(false);
    expect(busy.busySince).toBeGreaterThanOrEqual(info.busySince);
  });
});
