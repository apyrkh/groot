import { afterEach, describe, expect, test } from "bun:test";
import { rmSync, utimesSync, writeFileSync } from "node:fs";
import { CancelledError, RequestTimeoutError } from "../../src/lsp/client";
import { PullReadiness } from "../../src/lsp/pull-readiness";
import { Readiness, systemClock } from "../../src/lsp/readiness";
import { ServerHandle } from "../../src/lsp/server-handle";
import type { Engine, EngineSetup } from "../../src/providers/types";
import { makeEnv, pidAlive, sleep, type TestEnv, waitFor } from "../fake-lsp/helpers";
import { createFakeProvider } from "../fake-lsp/provider";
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

describe("request timeout", () => {
  test("a hung method fails with a clear error, sends $/cancelRequest, later requests work", async () => {
    const h = await start({}, {}, { requestMs: 150 });
    const err = await h.request("fake/slow", { ms: 60_000 }).catch((e) => e);
    expect(err).toBeInstanceOf(RequestTimeoutError);
    expect(err).not.toBeInstanceOf(CancelledError);
    expect((err as Error).message).toBe(
      "fake/slow timed out after 150 ms; the server may be overloaded or stuck. Retry, or narrow the request.",
    );
    await sleep(100);
    expect((await state(h)).received).toContain("$/cancelRequest");
    expect(await h.request("fake/slow", { ms: 10 })).toBe("done");
  });

  test("a timed-out diagnostics pull is the answer, not hidden by a push wait", async () => {
    const h = await start({ diag: { mode: "pull" }, pullDelayMs: 60_000 }, {}, { requestMs: 150 });
    const file = env.file("a.fake");
    await h.open(file);
    const err = await h.diagnostics(file).catch((e) => e);
    expect(err).toBeInstanceOf(RequestTimeoutError);
    expect((err as Error).message).toStartWith("textDocument/diagnostic timed out after 150 ms");
  });

  test("0 turns the timeout off", async () => {
    const h = await start({}, {}, { requestMs: 0 });
    expect(await h.request("fake/slow", { ms: 50 })).toBe("done");
  });

  test("a caller abort stays a cancel, not a timeout", async () => {
    const h = await start({}, {}, { requestMs: 5000 });
    const ac = new AbortController();
    const p = h.request("fake/slow", { ms: 60_000 }, ac.signal);
    await sleep(30);
    ac.abort();
    expect(await p.catch((e) => e)).toBeInstanceOf(CancelledError);
  });
});

describe("stderr", () => {
  test("lines are logged with a prefix and kept for errors", async () => {
    const h = await start({ stderrLines: ["one", "two"] });
    await waitFor(() => env.logs.join("").includes("[lsp:fake] two"));
    expect(env.logs.join("")).toContain("[lsp:fake] one");
    expect(h.lastStderr()).toEqual(["one", "two"]);
  });

  test("the last line without a newline is kept, without its trailing CR", async () => {
    const h = await start({ stderrRaw: "last words\r" });
    await state(h);
    await h.shutdown();
    await waitFor(() => h.lastStderr().includes("last words"), 2000);
    expect(h.lastStderr()).toEqual(["last words"]);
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

  // Real timers, but `now()` can be moved: the crash-reset period is measured with it.
  async function startShifted(crashResetMs?: number) {
    env = makeEnv({ stderrLines: ["boom line"] });
    const shift = { ms: 0 };
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
      clock: { ...systemClock, now: () => Date.now() + shift.ms },
      timeouts: crashResetMs === undefined ? {} : { crashResetMs },
    });
    handles.push(h);
    return { h, shift };
  }
  async function crashAndRecover(h: ServerHandle) {
    const old = h.pid as number;
    process.kill(old, "SIGKILL");
    await waitFor(() => h.pid !== old && h.status === "running", 5000, "restart");
  }

  test("a crash after a healthy period restarts again", async () => {
    const { h, shift } = await startShifted();
    await crashAndRecover(h);
    shift.ms += 300_000; // healthy for the default reset period
    await crashAndRecover(h);
    shift.ms += 300_000;
    await crashAndRecover(h);
    expect(await state(h)).toBeDefined();
  });

  test("two quick crashes still fail, with the stderr lines", async () => {
    const { h, shift } = await startShifted();
    await crashAndRecover(h);
    shift.ms += 299_000; // just under the reset period
    process.kill(h.pid as number, "SIGKILL");
    await waitFor(() => h.status === "failed", 5000, "failed");
    expect(h.failureMessage).toContain("crashed twice");
    expect(h.failureMessage).toContain("boom line");
  });

  test("a timed-out request is not a crash: one crash after it still restarts", async () => {
    const h = await start({}, {}, { requestMs: 150 });
    const pid = h.pid as number;
    const err = await h.request("fake/slow", { ms: 60_000 }).catch((e) => e);
    expect(err).toBeInstanceOf(RequestTimeoutError);
    expect(h.pid).toBe(pid);
    expect(h.status).toBe("running");
    await crashAndRecover(h);
    expect(await state(h)).toBeDefined();
  });

  test("a second crash fails the pending request with the stderr lines", async () => {
    const { h } = await startShifted();
    await crashAndRecover(h);
    expect(h.failureReported).toBe(false);
    const p = h.request("fake/slow", { ms: 10_000 });
    await sleep(50);
    process.kill(h.pid as number, "SIGKILL");
    const err = (await p.catch((e) => e)) as Error;
    expect(err.message).toContain("crashed twice");
    expect(err.message).toContain("boom line");
    expect(h.failureReported).toBe(true);
  });

  test("crashResetMs 0 keeps the old rule", async () => {
    const { h, shift } = await startShifted(0);
    await crashAndRecover(h);
    shift.ms += 10_000_000;
    process.kill(h.pid as number, "SIGKILL");
    await waitFor(() => h.status === "failed", 5000, "failed");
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

describe("request progress", () => {
  test("a progress the engine ignores does not make the server busy", async () => {
    // t0 is the load; t1 begins later, never ends, and is one request's progress.
    const h = await start(
      {
        progress: [
          { beginMs: 0, endMs: 50 },
          { beginMs: 300, endMs: null },
        ],
      },
      { quietMs: 50, ignoreProgressTitles: ["t1"] },
    );
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ready).toBe(true);
    await sleep(500);
    expect(h.statusInfo().ready).toBe(true);
  });

  test("without the hook the same progress makes it busy", async () => {
    const h = await start(
      {
        progress: [
          { beginMs: 0, endMs: 50 },
          { beginMs: 300, endMs: null },
        ],
      },
      { quietMs: 50 },
    );
    await h.open(env.file("a.fake"));
    await waitFor(() => h.statusInfo().ready === true, 3000, "ready");
    await sleep(500);
    expect(h.statusInfo().ready).toBe(false);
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

describe("pull-diagnostics readiness strategy", () => {
  const pulls = (s: State) => s.received.filter((m) => m === "textDocument/diagnostic").length;

  test("ready on the pull answer for the opened file, without push or quiet time", async () => {
    const h = await start(
      { diag: { mode: "pull" }, pullDelayMs: 200 },
      { readiness: "pull-diagnostics", quietMs: 2000 },
    );
    expect(h.readiness).toBeInstanceOf(PullReadiness);
    await h.open(env.file("a.fake"));
    expect(h.readiness.isReady()).toBe(false);
    const r = await h.waitReady();
    expect(r.ready).toBe(true);
    expect(r.ms).toBeGreaterThanOrEqual(150);
    expect(r.ms).toBeLessThan(1500); // far below the 2 s quiet time of the A5 rule
    expect(pulls(await state(h))).toBe(1);
  });

  test("dependents: the next wait ends only when every new pull is answered", async () => {
    const h = await start(
      { diag: { mode: "pull" }, pullDelayMs: 150 },
      { readiness: "pull-diagnostics" },
    );
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ready).toBe(true);
    for (const f of ["b.fake", "c.fake", "d.fake"]) await h.open(env.file(f));
    expect(h.readiness.isReady()).toBe(false);
    const r = await h.waitReady();
    expect(r.ready).toBe(true);
    expect(pulls(await state(h))).toBe(4);
  });

  test("a server without the pull capability keeps the A5 rule", async () => {
    const h = await start(
      { diag: { mode: "push" } },
      { readiness: "pull-diagnostics", quietMs: 50 },
    );
    expect(h.readiness).toBeInstanceOf(Readiness);
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ready).toBe(true);
    expect(pulls(await state(h))).toBe(0);
  });

  test("a pull with no answer ends at the readiness cap, not later", async () => {
    const h = await start(
      { diag: { mode: "pull" }, pullDelayMs: 60_000 },
      { readiness: "pull-diagnostics", capMs: 300 },
    );
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ms).toBeLessThan(1000);
    await waitFor(() => h.readiness.isReady(), 2000, "unanswered pull ended by its timer");
    const r = await h.waitReady();
    expect(r.ready).toBe(true);
    expect(r.ms).toBeLessThan(100);
    // The unanswered pull is cancelled, not left pending.
    expect((await state(h)).received).toContain("$/cancelRequest");
  });

  test("a busy answer (ServerCancelled) is asked again, not counted as ready", async () => {
    const h = await start(
      { diag: { mode: "pull" }, pullBusyFirst: 2 },
      { readiness: "pull-diagnostics" },
    );
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ready).toBe(true);
    expect(pulls(await state(h))).toBe(3);
  });

  test("after a crash the reopened documents are pulled again", async () => {
    const h = await start({ diag: { mode: "pull" } }, { readiness: "pull-diagnostics" });
    await h.open(env.file("a.fake"));
    expect((await h.waitReady()).ready).toBe(true);
    const oldPid = h.pid;
    process.kill(oldPid as number, "SIGKILL");
    await waitFor(() => h.pid !== oldPid && h.status === "running", 5000, "restart");
    expect((await h.waitReady()).ready).toBe(true);
    expect(pulls(await state(h))).toBe(1);
  });
});

describe("engine fallback", () => {
  const broken: Engine = {
    id: "broken",
    name: "broken-engine",
    prepare: async () => ({
      command: "bun",
      args: ["-e", "console.error('tsc: bad option --lsp'); process.exit(3)"],
      configuration: () => null,
    }),
  };
  const warnLines = () => env.logs.filter((l) => l.includes("] warn:") || l.includes("] error:"));

  async function startWith(before: Engine[], timeouts = {}) {
    env = makeEnv({}, { before });
    const names: string[] = [];
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
      timeouts,
      onEngine: (n) => names.push(n),
    });
    handles.push(h);
    return { h, names };
  }

  test("a binary that exits at once: the next engine runs, one warning line", async () => {
    const { h, names } = await startWith([broken]);
    expect(names).toEqual(["broken-engine", "fake-engine"]);
    expect(h.statusInfo().engine).toBe("fake-engine");
    const lines = warnLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("broken-engine could not start");
    expect(lines[0]).toContain("tsc: bad option --lsp");
    expect(lines[0]).toContain("using fake-engine");
    expect((await state(h)).received[0]).toBe("initialize");
  });

  test("progress of the failed server does not hold up the next one", async () => {
    // Begins a progress token that never ends, then dies before answering initialize.
    const msg = JSON.stringify({
      jsonrpc: "2.0",
      method: "$/progress",
      params: { token: "stale", value: { kind: "begin", title: "loading" } },
    });
    const frame = `Content-Length: ${Buffer.byteLength(msg)}\r\n\r\n${msg}`;
    const noisy: Engine = {
      id: "noisy",
      prepare: async () => ({
        command: "bun",
        args: [
          "-e",
          `process.stdout.write(${JSON.stringify(frame)}); setTimeout(() => process.exit(3), 200)`,
        ],
        configuration: () => null,
      }),
    };
    env = makeEnv({ diag: { mode: "push" } }, { before: [noisy], quietMs: 50, capMs: 3000 });
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    handles.push(h);
    expect(h.statusInfo().engine).toBe("fake-engine");
    await h.open(env.file("a.fake"));
    const r = await h.waitReady();
    expect(r.ready).toBe(true);
    expect(r.ms).toBeLessThan(2000);
  });

  test("prepare fails (no binary): the next engine runs", async () => {
    const missing: Engine = {
      id: "missing",
      prepare: async () => {
        throw new Error("tsc of TypeScript 7 not found");
      },
    };
    const { h } = await startWith([missing]);
    expect(h.statusInfo().engine).toBe("fake-engine");
    expect(warnLines()).toEqual([
      expect.stringContaining("missing could not start: tsc of TypeScript 7 not found"),
    ]);
  });

  test("no initialize answer in time: that process is killed, the next engine runs", async () => {
    const hung: Engine = {
      id: "hung",
      prepare: async () => ({
        command: "bun",
        args: ["-e", "console.error('pid ' + process.pid); setInterval(() => {}, 1000)"],
        configuration: () => null,
      }),
    };
    const { h } = await startWith([hung], { initMs: 400 });
    const line = env.logs.find((l) => l.includes("pid "));
    const slowPid = Number(line?.match(/pid (\d+)/)?.[1]);
    expect(h.statusInfo().engine).toBe("fake-engine");
    expect(warnLines()).toHaveLength(1);
    await waitFor(() => !pidAlive(slowPid), 2000, "hung process gone");
  });

  test("the last engine fails: the start fails as before", async () => {
    env = makeEnv();
    const provider = { ...env.provider, engines: async () => [broken] };
    const err = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
    }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("tsc: bad option --lsp");
    expect(env.logs.join("")).toContain("exited unexpectedly");
  });
});

describe("shutdown message shape", () => {
  test("a strict server gets shutdown and exit without params", async () => {
    const h = await start({ strictParams: true });
    const pid = h.pid;
    await h.shutdown();
    expect(pidAlive(pid)).toBe(false);
    const logs = env.logs.join("");
    expect(logs).not.toContain("had params");
    expect(logs).not.toContain("did not exit in time");
  });
});

describe("ready signal", () => {
  const signalAt = (ms: number) => ({
    notifications: [{ method: "fake/ready", params: { ready: true }, ms }],
  });

  test("ready at the signal, not at the end of progress; later progress changes nothing", async () => {
    const h = await start(
      {
        progress: [
          { beginMs: 0, endMs: 50 },
          { beginMs: 600, endMs: null },
        ],
        ...signalAt(400),
      },
      { quietMs: 50, readySignal: "fake/ready" },
    );
    await h.open(env.file("a.fake"));
    const t0 = Date.now();
    expect((await h.waitReady()).ready).toBe(true);
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(250);
    await sleep(400); // the never-ending progress began
    expect(h.readiness.isReady()).toBe(true);
    expect(h.importingMs()).toBeUndefined();
  });

  test("a notification that fails the test does not count", async () => {
    const h = await start(
      { notifications: [{ method: "fake/ready", params: { ready: false }, ms: 0 }] },
      { readySignal: "fake/ready", capMs: 300 },
    );
    const r = await h.waitReady();
    expect(r).toEqual({ ready: false, ms: 300 });
    expect(h.importingMs()).toBeGreaterThanOrEqual(300);
  });

  test("a signal before the strategy is set up still counts", async () => {
    // Sent right after `initialized`, before `start` returns in most runs; counts either way.
    const h = await start(signalAt(0), { readySignal: "fake/ready" });
    await waitFor(() => h.readiness.isReady(), 2000, "ready");
  });

  test("after a restart: not ready until the new process sends the signal", async () => {
    const h = await start(signalAt(0), { readySignal: "fake/ready", capMs: 2000 });
    expect((await h.waitReady()).ready).toBe(true);
    const old = h.pid;
    process.kill(old as number, "SIGKILL");
    await waitFor(() => h.status === "restarting" || h.pid !== old, 2000, "restart begins");
    expect(h.readiness.isReady()).toBe(false);
    expect((await h.waitReady()).ready).toBe(true);
  });

  test("the wait stops at the import ceiling", async () => {
    const h = await start({}, { readySignal: "fake/ready", capMs: 2000, importCeilingMs: 300 });
    const t0 = Date.now();
    expect((await h.waitReady()).ready).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(h.importStuck).toBe(true);
    expect(h.statusInfo()).toMatchObject({ importStuck: true });
  });
});

describe("start cleanup", () => {
  test("a throwing readiness setup fails the start and stops the process", async () => {
    let pid: number | undefined;
    env = makeEnv(
      {},
      {
        wrapSetup: (setup) =>
          Object.defineProperty(setup, "readiness", {
            get() {
              throw new Error("bad readiness");
            },
          }),
      },
    );
    const runtime = {
      ...env.runtime,
      spawn: (...a: Parameters<typeof env.runtime.spawn>) => {
        const p = env.runtime.spawn(...a);
        pid = p.pid;
        return p;
      },
    };
    const err = await ServerHandle.start({
      runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    }).catch((e: Error) => e);
    expect((err as Error).message).toBe("bad readiness");
    expect(pid).toBeDefined();
    await waitFor(() => !pidAlive(pid), 3000, "process exit");
  });
});

describe("engine hooks (start check, switch, file style)", () => {
  /** A fake engine (same scenario) with extra setup fields, tried before the plain fake engine. */
  function guarded(extra: Partial<EngineSetup>, scenario: Scenario = {}): Engine {
    const plain = createFakeProvider(scenario);
    return {
      id: "guarded",
      name: "guarded-engine",
      prepare: async (ctx) => ({
        ...((await (await plain.engines(ctx))[0]?.prepare(ctx)) as EngineSetup),
        ...extra,
      }),
    };
  }
  const warnLines = () => env.logs.filter((l) => l.includes("] warn:") || l.includes("] error:"));

  test("a start check that refuses: the next engine runs, one warning line with the reason", async () => {
    const g = guarded({ checkStart: async () => "tsconfig.json: TS5102 Option removed" });
    env = makeEnv({}, { before: [g] });
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    handles.push(h);
    expect(h.statusInfo().engine).toBe("fake-engine");
    const lines = warnLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("guarded-engine could not start: tsconfig.json: TS5102");
    expect(lines[0]).toContain("using fake-engine");
  });

  test("withFileStyle: the style hook and its request run one at a time per server", async () => {
    const order: string[] = [];
    const g = guarded({
      beforeEdits: ({ text }) => void order.push(`style ${text.trim()}`),
    });
    env = makeEnv({}, { before: [g] });
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    handles.push(h);
    const a = env.file("a.fake", "A\n");
    const b = env.file("b.fake", "B\n");
    await h.open(a);
    await h.open(b);
    const ask = (name: string, ms: number) => async () => {
      order.push(`ask ${name}`);
      await sleep(ms);
      order.push(`done ${name}`);
      return name;
    };
    const got = await Promise.all([
      h.withFileStyle(a, ask("a", 100)),
      h.withFileStyle(b, ask("b", 10)),
    ]);
    expect(got).toEqual(["a", "b"]);
    expect(order).toEqual(["style A", "ask a", "done a", "style B", "ask b", "done b"]);
  });

  test("a crash during the start check: the next engine runs (no dead process marked running)", async () => {
    // The check swallows request errors and answers late; the exit must still fail the attempt.
    const g = guarded(
      { checkStart: () => new Promise((r) => setTimeout(() => r(undefined), 1000)) },
      { crashAfterInitMs: 50 },
    );
    env = makeEnv({}, { before: [g] });
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    handles.push(h);
    expect(h.statusInfo().engine).toBe("fake-engine");
    expect(h.status).toBe("running");
    expect(pidAlive(h.pid as number)).toBe(true);
    const lines = warnLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("guarded-engine could not start: fake server exited during start");
  });

  test("a notice with a reason later: the server switches to the next engine and reopens files", async () => {
    const scenario: Scenario = {
      diag: { mode: "push" },
      notifications: [{ method: "fake/refuse", params: {}, ms: 300 }],
    };
    const g = guarded(
      {
        onNotification: (method) =>
          method === "fake/refuse" ? "config removed an option" : undefined,
      },
      scenario,
    );
    env = makeEnv(scenario, { before: [g], quietMs: 50 });
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    handles.push(h);
    expect(h.statusInfo().engine).toBe("guarded-engine");
    await h.open(env.file("a.fake"));
    await waitFor(
      () => h.statusInfo().engine === "fake-engine" && h.status === "running",
      5000,
      "switch",
    );
    expect((await state(h)).received).toContain("textDocument/didOpen");
    expect((await h.waitReady()).ready).toBe(true);
    expect(env.logs.filter((l) => l.includes("cannot serve this root"))).toHaveLength(1);
    expect(warnLines()).toHaveLength(0);
  });
});
