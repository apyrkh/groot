import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { LOAD } from "../../src/core/budget";
import { CancelledError } from "../../src/lsp/client";
import { DiagnosticsCache, type LspDiagnostic } from "../../src/lsp/diagnostics";
import { ServerHandle } from "../../src/lsp/server-handle";
import type { DiagnosticsPullInput, LanguageProvider } from "../../src/providers/types";
import { makeEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";
import { FakeClock } from "./fake-clock";

const diag = (message: string): LspDiagnostic => ({
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
  message,
});

describe("DiagnosticsCache.wait", () => {
  function setup() {
    const clock = new FakeClock();
    return { clock, cache: new DiagnosticsCache(clock, 300, 5000) };
  }

  test("returns after the quiet period once the wanted version is published", async () => {
    const { clock, cache } = setup();
    let done: unknown;
    cache.wait("/a", 2).then((r) => {
      done = r;
    });
    cache.publish("/a", 1, [diag("old")]);
    await clock.advance(1000);
    expect(done).toBeUndefined(); // version 1 is stale
    cache.publish("/a", 2, [diag("new")]);
    await clock.advance(299);
    expect(done).toBeUndefined();
    await clock.advance(2);
    expect(done).toMatchObject({ fresh: true, items: [{ message: "new" }] });
  });

  test("a later publish restarts the quiet period", async () => {
    const { clock, cache } = setup();
    let done = false;
    cache.wait("/a", 1).then(() => {
      done = true;
    });
    cache.publish("/a", 1, []);
    await clock.advance(200);
    cache.publish("/a", 1, [diag("semantic")]);
    await clock.advance(200);
    expect(done).toBe(false);
    await clock.advance(101);
    expect(done).toBe(true);
  });

  test("an old publish returns at once; a late older version never replaces a newer one", async () => {
    const { clock, cache } = setup();
    cache.publish("/a", 3, [diag("v3")]);
    await clock.advance(1000);
    cache.publish("/a", 2, [diag("v2")]);
    const p = cache.wait("/a", 3);
    await clock.advance(1);
    expect(await p).toMatchObject({ fresh: true, items: [{ message: "v3" }] });
  });

  test("the cap gives a stale result with the old items", async () => {
    const { clock, cache } = setup();
    cache.publish("/a", 1, [diag("old")]);
    let done: unknown;
    cache.wait("/a", 2).then((r) => {
      done = r;
    });
    await clock.advance(5001);
    expect(done).toMatchObject({ fresh: false, items: [{ message: "old" }] });
  });

  test("a publish without a version counts only after the last change", async () => {
    const { clock, cache } = setup();
    cache.publish("/a", undefined, [diag("before")]);
    await clock.advance(10);
    cache.noteChange("/a");
    let done: unknown;
    cache.wait("/a", 2).then((r) => {
      done = r;
    });
    await clock.advance(1000);
    expect(done).toBeUndefined();
    cache.publish("/a", undefined, [diag("after")]);
    await clock.advance(301);
    expect(done).toMatchObject({ fresh: true, items: [{ message: "after" }] });
  });

  test("without a version: a change of another file keeps a publish fresh", async () => {
    const { clock, cache } = setup();
    cache.noteChange("/a");
    cache.publish("/a", undefined, [diag("a")]);
    cache.noteChange("/b");
    let done: unknown;
    cache.wait("/a", 1).then((r) => {
      done = r;
    });
    await clock.advance(301);
    expect(done).toMatchObject({ fresh: true, items: [{ message: "a" }] });
  });

  test("without a version: a publish in the same millisecond before the change is stale", async () => {
    const { clock, cache } = setup();
    cache.publish("/a", undefined, [diag("old")]);
    cache.noteChange("/a"); // same clock time as the publish
    let done: unknown;
    cache.wait("/a", 1).then((r) => {
      done = r;
    });
    await clock.advance(1000);
    expect(done).toBeUndefined();
  });

  test("drop removes the entry, so a reopened version 1 is not matched by an old one", async () => {
    const { clock, cache } = setup();
    cache.publish("/a", 1, [diag("stale")]);
    cache.drop("/a");
    let done: unknown;
    cache.wait("/a", 1).then((r) => {
      done = r;
    });
    await clock.advance(1000);
    expect(done).toBeUndefined();
  });

  test("abort rejects with CancelledError", async () => {
    const { cache } = setup();
    const ac = new AbortController();
    const p = cache.wait("/a", 1, ac.signal);
    ac.abort();
    await expect(p).rejects.toBeInstanceOf(CancelledError);
  });
});

describe("ServerHandle.diagnostics with the fake server", () => {
  async function start(scenario: Scenario, timeouts = {}) {
    const env = makeEnv(scenario);
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
      maxDocs: LOAD.maxDocs,
      timeouts: { diagQuietMs: 50, diagCapMs: 1500, diagSettleMs: 0, ...timeouts },
    });
    const run = async (file: string, text: string) => {
      const path = env.file(file, text);
      await h.sync(path);
      return { path, result: await h.diagnostics(path) };
    };
    const stop = async () => {
      await h.shutdown();
      env.cleanup();
    };
    return { env, h, run, stop };
  }

  const messages = (r: { items: LspDiagnostic[] }) => r.items.map((i) => i.range.start.line);

  test("push with versions: edit, same-call result, late stale publish is ignored", async () => {
    const t = await start({ diag: { mode: "push", delayMs: 20, staleLateMs: 40 } });
    try {
      const a = await t.run("a.fake", "ok\nERR\n");
      expect(messages(a.result)).toEqual([1]);
      expect(a.result.fresh).toBe(true);
      writeFileSync(a.path, "ERR\nok\nERR\n");
      await t.h.sync(a.path);
      const b = await t.h.diagnostics(a.path);
      expect(messages(b)).toEqual([0, 2]);
      // The stale publish for the older version arrives: it is sent before this answer.
      const stale = async () =>
        (await t.h.request<{ stalePublishes: number }>("fake/state")).stalePublishes;
      while ((await stale()) === 0) await Bun.sleep(10);
      writeFileSync(a.path, "ok\n");
      await t.h.sync(a.path);
      expect(messages(await t.h.diagnostics(a.path))).toEqual([]);
    } finally {
      await t.stop();
    }
  });

  test("push without versions: fresh after the change", async () => {
    const t = await start({ diag: { mode: "push", delayMs: 20, noVersion: true } });
    try {
      const a = await t.run("a.fake", "ERR\n");
      expect(messages(a.result)).toEqual([0]);
      writeFileSync(a.path, "ERR\nERR\n");
      await t.h.sync(a.path);
      expect(messages(await t.h.diagnostics(a.path))).toEqual([0, 1]);
    } finally {
      await t.stop();
    }
  });

  test("pull diagnostics are used when the server supports them", async () => {
    const t = await start({ diag: { mode: "pull" } });
    try {
      expect(t.h.caps.pullDiagnostics).toBe(true);
      const a = await t.run("a.fake", "ok\nERR\n");
      expect(messages(a.result)).toEqual([1]);
      writeFileSync(a.path, "ok\n");
      await t.h.sync(a.path);
      expect(messages(await t.h.diagnostics(a.path))).toEqual([]);
    } finally {
      await t.stop();
    }
  });

  test("a publish for a version newer than the document is ignored", async () => {
    const t = await start({ diag: { mode: "push", versionOffset: 5 } }, { diagCapMs: 300 });
    try {
      const a = await t.run("a.fake", "ERR\n");
      expect(a.result.fresh).toBe(false);
      expect(a.result.items).toEqual([]);
    } finally {
      await t.stop();
    }
  });

  test("no publish for the version: the cap gives a stale flag, not a hang", async () => {
    const t = await start({}, { diagCapMs: 300 });
    try {
      const a = await t.run("a.fake", "ERR\n");
      expect(a.result.fresh).toBe(false);
      expect(a.result.items).toEqual([]);
    } finally {
      await t.stop();
    }
  });
});

describe("ServerHandle.diagnostics: standard pull and the engine's lag check", () => {
  async function start(
    mayLag: boolean | undefined,
    check?: (input: DiagnosticsPullInput) => Promise<boolean>,
  ) {
    const env = makeEnv({ diag: { mode: "pull" } });
    const [base] = await env.provider.engines({} as never);
    if (!base) throw new Error("no engine");
    const provider: LanguageProvider = {
      ...env.provider,
      engines: async () => [
        {
          id: "fake-lag",
          prepare: async (ctx) => ({
            ...(await base.prepare(ctx)),
            ...(mayLag === undefined ? {} : { diagnosticsMayLag: async () => mayLag }),
            ...(check ? { diagnosticsMayLag: check } : {}),
          }),
        },
      ],
    };
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
      maxDocs: LOAD.maxDocs,
      timeouts: { diagQuietMs: 50, diagCapMs: 1500, diagSettleMs: 40 },
    });
    const path = env.file("a.fake", "ok\nERR\n");
    await h.sync(path);
    const pulls = async () =>
      (await h.request<{ received: string[] }>("fake/state")).received.filter(
        (m) => m === "textDocument/diagnostic",
      ).length;
    return {
      h,
      path,
      pulls,
      stop: async () => {
        await h.shutdown();
        env.cleanup();
      },
    };
  }

  test("no lag check from the engine: one standard pull, as before", async () => {
    const t = await start(undefined);
    try {
      const r = await t.h.diagnostics(t.path);
      expect(r.items.map((i) => i.range.start.line)).toEqual([1]);
      expect(r.fresh).toBe(true);
      expect(await t.pulls()).toBe(1);
    } finally {
      await t.stop();
    }
  });

  test("the engine says it may lag: pulls again until two answers match", async () => {
    const t = await start(true);
    try {
      const r = await t.h.diagnostics(t.path);
      expect(r.items.map((i) => i.range.start.line)).toEqual([1]);
      expect(r.fresh).toBe(true);
      expect(await t.pulls()).toBe(2);
    } finally {
      await t.stop();
    }
  });

  test("the lag check runs before the pull and can notify the server first", async () => {
    const t = await start(undefined, async (input) => {
      input.notify("workspace/didChangeWatchedFiles", { changes: [] });
      return false;
    });
    try {
      await t.h.diagnostics(t.path);
      const got = (await t.h.request<{ received: string[] }>("fake/state")).received;
      const notified = got.indexOf("workspace/didChangeWatchedFiles");
      expect(notified).toBeGreaterThanOrEqual(0);
      expect(notified).toBeLessThan(got.indexOf("textDocument/diagnostic"));
      expect(await t.pulls()).toBe(1);
    } finally {
      await t.stop();
    }
  });

  test("the engine says no lag: one pull", async () => {
    const t = await start(false);
    try {
      await t.h.diagnostics(t.path);
      expect(await t.pulls()).toBe(1);
    } finally {
      await t.stop();
    }
  });
});

describe("ServerHandle.diagnostics with an engine pull", () => {
  /** The fake provider with an engine pull (through `textDocument/diagnostic`) that counts calls. */
  type Pull = (input: DiagnosticsPullInput, n: number) => Promise<LspDiagnostic[]>;
  const standardPull: Pull = async (input) => {
    const r = (await input.request("textDocument/diagnostic", {
      textDocument: { uri: input.uri },
    })) as { items: LspDiagnostic[] };
    return r.items;
  };

  async function start(
    mayLag: ((input: DiagnosticsPullInput) => Promise<boolean>) | undefined,
    pullFn: Pull = standardPull,
  ) {
    const env = makeEnv({ diag: { mode: "push" } }, { capMs: 300 });
    const [base] = await env.provider.engines({} as never);
    if (!base) throw new Error("no engine");
    let pulls = 0;
    const lagChecks: string[] = [];
    const provider: LanguageProvider = {
      ...env.provider,
      engines: async () => [
        {
          id: "fake-pull",
          prepare: async (ctx) => ({
            ...(await base.prepare(ctx)),
            pullDiagnostics: (input) => pullFn(input, ++pulls),
            ...(mayLag
              ? {
                  diagnosticsMayLag(input: DiagnosticsPullInput) {
                    lagChecks.push(input.isOpen(input.path) ? "open" : "closed");
                    return mayLag(input);
                  },
                }
              : {}),
          }),
        },
      ],
    };
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
      maxDocs: LOAD.maxDocs,
      timeouts: { diagQuietMs: 50, diagCapMs: 1500, diagSettleMs: 40 },
    });
    const path = env.file("a.fake", "ok\nERR\n");
    await h.sync(path);
    return {
      h,
      path,
      pulls: () => pulls,
      lagChecks,
      stop: async () => {
        await h.shutdown();
        env.cleanup();
      },
    };
  }

  test("no lag: one pull, no settle wait", async () => {
    const t = await start(async () => false);
    try {
      const r = await t.h.diagnostics(t.path);
      expect(r.items.map((i) => i.range.start.line)).toEqual([1]);
      expect(r.fresh).toBe(true);
      expect(t.pulls()).toBe(1);
      expect(t.lagChecks).toEqual(["open"]);
    } finally {
      await t.stop();
    }
  });

  test("lag: pulls again until two answers match", async () => {
    const t = await start(async () => true);
    try {
      const r = await t.h.diagnostics(t.path);
      expect(r.items.map((i) => i.range.start.line)).toEqual([1]);
      expect(t.pulls()).toBe(2);
      expect(r.ms).toBeGreaterThanOrEqual(35);
    } finally {
      await t.stop();
    }
  });

  test("an engine without a lag check, or a failing check, always settles", async () => {
    for (const mayLag of [undefined, async () => Promise.reject(new Error("boom"))]) {
      const t = await start(mayLag);
      try {
        await t.h.diagnostics(t.path);
        expect(t.pulls()).toBe(2);
      } finally {
        await t.stop();
      }
    }
  });

  test("still moving after the last round: the answer is marked not fresh", async () => {
    const t = await start(
      async () => true,
      async (_input, n) => [{ ...diag(`round ${n}`) }],
    );
    try {
      const r = await t.h.diagnostics(t.path);
      expect(t.pulls()).toBe(4);
      expect(r.fresh).toBe(false);
      expect(r.items).toMatchObject([{ message: "round 4" }]);
    } finally {
      await t.stop();
    }
  });

  test("a crash during the engine pull is an error, not a push fallback", async () => {
    const t = await start(
      async () => false,
      async (input) => {
        await input.request("fake/crash", {});
        return [];
      },
    );
    try {
      await expect(t.h.diagnostics(t.path)).rejects.toThrow(/crashed/);
    } finally {
      await t.stop();
    }
  });

  test("an engine pull error from a live server falls back to push", async () => {
    const t = await start(
      async () => false,
      async () => {
        throw new Error("unknown command");
      },
    );
    try {
      const r = await t.h.diagnostics(t.path);
      expect(r.fresh).toBe(true);
      expect(r.items.map((i) => i.range.start.line)).toEqual([1]);
    } finally {
      await t.stop();
    }
  });
});
