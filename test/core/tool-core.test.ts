import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { positionArgs } from "../../src/core/args";
import { warmingNote } from "../../src/core/notes";
import { createToolCore, type ToolCore, type ToolSpec } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { ServerHandle } from "../../src/lsp/server-handle";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { makeEnv, pidAlive, sleep, type TestEnv } from "../fake-lsp/helpers";
import type { FakeOptions } from "../fake-lsp/provider";
import type { Scenario } from "../fake-lsp/server";

let env: TestEnv;
const cores: ToolCore[] = [];
afterEach(async () => {
  await Promise.all(cores.splice(0).map((c) => c.dispose()));
  env?.cleanup();
});

const echo: ToolSpec = {
  name: "echo",
  description: "Echo",
  args: [{ name: "text", type: "string", required: true, description: "Text" }],
  run: async (_ctx, a) => ({ text: String(a.text) }),
};

const boom: ToolSpec = {
  name: "boom",
  description: "Throws",
  args: [],
  run: async () => {
    throw new Error("kaput");
  },
};

const probe: ToolSpec = {
  name: "probe",
  description: "Uses a server",
  args: [{ name: "file", type: "string", required: true, description: "File" }],
  run: async (ctx, a) => {
    const s = await ctx.server(String(a.file));
    const state = await s.handle.request<{ openDocs: string[] }>("fake/state");
    const note = s.warmingMs === undefined ? "" : ` ${warmingNote(s.warmingMs)}`;
    return { text: `docs=${state.openDocs.length}${note}` };
  },
};

const slow: ToolSpec = {
  name: "slow",
  description: "Slow request",
  args: [{ name: "file", type: "string", required: true, description: "File" }],
  run: async (ctx, a) => {
    const s = await ctx.server(String(a.file));
    await s.handle.request("fake/slow", { ms: 10_000 }, ctx.signal);
    return { text: "done" };
  },
};

const sawCancel: ToolSpec = {
  name: "sawCancel",
  description: "Did the server get $/cancelRequest",
  args: [{ name: "file", type: "string", required: true, description: "File" }],
  run: async (ctx, a) => {
    const s = await ctx.server(String(a.file));
    const st = await s.handle.request<{ received: string[] }>("fake/state");
    return { text: st.received.includes("$/cancelRequest") ? "yes" : "no" };
  },
};

const locate: ToolSpec = {
  name: "locate",
  description: "Resolve a position on the synced text",
  args: positionArgs,
  run: async (ctx, a) => {
    const s = await ctx.server(String(a.file));
    const r = s.locate({
      line: a.line as number,
      ...(a.symbol !== undefined ? { symbol: a.symbol as string } : {}),
      ...(a.column !== undefined ? { column: a.column as number } : {}),
      ...(a.occurrence !== undefined ? { occurrence: a.occurrence as number } : {}),
    });
    if (!r.ok) return { text: r.error, isError: true };
    return { text: `v${s.version} ${r.lspLine}:${r.character} ${r.notes.join(" ")}`.trim() };
  },
};

function make(tools: ToolSpec[], scenario: Scenario = {}, opts: FakeOptions = {}) {
  env = makeEnv(scenario, { quietMs: 50, ...opts });
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools,
  });
  cores.push(core);
  return core;
}

describe("ToolCore.run", () => {
  test("runs a tool", async () => {
    const core = make([echo]);
    expect(await core.run("echo", { text: "hi" }, { root: env.root })).toEqual({ text: "hi" });
  });

  test("unknown tool names it and lists the known ones", async () => {
    const core = make([echo, boom]);
    const r = await core.run("nope", {}, { root: env.root });
    expect(r.isError).toBe(true);
    expect(r.text).toBe('unknown tool "nope" (known: echo, boom)');
    const empty = make([]);
    const r2 = await empty.run("nope", {}, { root: env.root });
    expect(r2.isError).toBe(true);
    expect(r2.text).toContain("no tools are available");
  });

  test("invalid arguments: the tool does not run", async () => {
    let ran = false;
    const t: ToolSpec = {
      ...echo,
      run: async () => {
        ran = true;
        return { text: "x" };
      },
    };
    const core = make([t]);
    const r = await core.run("echo", { text: 5 }, { root: env.root });
    expect(r).toEqual({ text: 'bad argument "text": expected string', isError: true });
    expect(ran).toBe(false);
  });

  test("a throwing tool becomes an error result and is logged", async () => {
    const core = make([boom]);
    const r = await core.run("boom", {}, { root: env.root });
    expect(r).toEqual({ text: "kaput", isError: true });
    expect(env.logs.join("")).toContain("tool boom failed: kaput");
  });

  test("no server starts without a server call", async () => {
    const core = make([echo]);
    await core.run("echo", { text: "x" }, { root: env.root });
    await core.dispose();
    expect(env.logs.join("")).not.toContain("[lsp:");
  });

  test("a tool can use a server through ctx.server", async () => {
    const core = make([probe], { progress: [{ beginMs: 10, endMs: 50 }] });
    const f = env.file("a.fake");
    const r = await core.run("probe", { file: f }, { root: env.root });
    expect(r).toEqual({ text: "docs=1" });
  });

  test("a symlinked root: the real path is opened once, whichever root is used", async () => {
    const where: ToolSpec = {
      name: "where",
      description: "Path and open docs",
      args: [{ name: "file", type: "string", required: true, description: "File" }],
      run: async (ctx, a) => {
        const s = await ctx.server(String(a.file));
        const st = await s.handle.request<{ openDocs: string[] }>("fake/state");
        return { text: `${s.path} ${st.openDocs.length}` };
      },
    };
    const core = make([where], { progress: [{ beginMs: 10, endMs: 30 }] });
    const real = env.file("a.fake");
    const link = `${env.root}-link`;
    symlinkSync(env.root, link);
    try {
      expect(await core.run("where", { file: "a.fake" }, { root: link })).toEqual({
        text: `${real} 1`,
      });
      expect(await core.run("where", { file: real }, { root: env.root })).toEqual({
        text: `${real} 1`,
      });
    } finally {
      unlinkSync(link);
    }
  });

  test("unsupported file gives the provider error", async () => {
    const core = make([probe]);
    const r = await core.run("probe", { file: "x.py" }, { root: env.root });
    expect(r.isError).toBe(true);
    expect(r.text).toBe("no provider for .py (supported: .fake)");
  });

  test("warming note when readiness hits the cap", async () => {
    const core = make([probe], { progress: [{ beginMs: 10, endMs: null }] }, { capMs: 300 });
    const r = await core.run("probe", { file: env.file("a.fake") }, { root: env.root });
    expect(r.isError).toBeUndefined();
    expect(r.text).toBe("docs=1 (server warming up, 0.3s — retry)");
  });

  test("cancel: $/cancelRequest is sent and run resolves cancelled", async () => {
    const core = make([slow, sawCancel], { progress: [{ beginMs: 10, endMs: 30 }] });
    const f = env.file("a.fake");
    const ac = new AbortController();
    const p = core.run("slow", { file: f }, { root: env.root, signal: ac.signal });
    await sleep(600);
    ac.abort();
    expect(await p).toEqual({ text: "cancelled", isError: true });
    let seen = "no";
    for (let i = 0; i < 50 && seen !== "yes"; i++) {
      seen = (await core.run("sawCancel", { file: f }, { root: env.root })).text;
      await sleep(20);
    }
    expect(seen).toBe("yes");
  });

  test("an already aborted signal resolves cancelled without running", async () => {
    const core = make([echo]);
    const ac = new AbortController();
    ac.abort();
    const r = await core.run("echo", { text: "x" }, { root: env.root, signal: ac.signal });
    expect(r).toEqual({ text: "cancelled", isError: true });
  });

  describe("uncancellable phase", () => {
    const gate = () => {
      let open = () => {};
      const opened = new Promise<void>((r) => {
        open = r;
      });
      return { open, opened };
    };
    /** A tool whose steps (before, in and after the phase) the test drives. */
    function shielded(steps: {
      before?: Promise<void>;
      phase: (ctx: Parameters<ToolSpec["run"]>[0]) => Promise<string>;
      after?: Promise<void>;
    }): ToolSpec & { log: string[] } {
      const log: string[] = [];
      return {
        name: "shielded",
        description: "Uncancellable phase",
        args: [],
        log,
        run: async (ctx) => {
          await steps.before;
          const r = await ctx.uncancellable(async () => {
            log.push("phase");
            return steps.phase(ctx);
          });
          await steps.after;
          return { text: `${r} aborted=${ctx.signal.aborted}` };
        },
      };
    }

    test("a cancel during the phase waits for it and returns the tool's result", async () => {
      const g = gate();
      const t = shielded({ phase: () => g.opened.then(() => "wrote") });
      const core = make([t]);
      const ac = new AbortController();
      const p = core.run("shielded", {}, { root: env.root, signal: ac.signal });
      await sleep(20);
      ac.abort();
      await sleep(20);
      g.open();
      expect(await p).toEqual({ text: "wrote aborted=true" });
    });

    test("a cancel before the phase cancels, and the phase never runs", async () => {
      const g = gate();
      const t = shielded({ before: g.opened, phase: async () => "wrote" });
      const core = make([t]);
      const ac = new AbortController();
      const p = core.run("shielded", {}, { root: env.root, signal: ac.signal });
      ac.abort();
      expect(await p).toEqual({ text: "cancelled", isError: true });
      g.open();
      await sleep(20);
      expect(t.log).toEqual([]);
    });

    test("a cancel after the phase still cancels", async () => {
      const g = gate();
      const t = shielded({ phase: async () => "wrote", after: g.opened });
      const core = make([t]);
      const ac = new AbortController();
      const p = core.run("shielded", {}, { root: env.root, signal: ac.signal });
      await sleep(20);
      ac.abort();
      expect(await p).toEqual({ text: "cancelled", isError: true });
      expect(t.log).toEqual(["phase"]);
      g.open();
    });

    test("an error in the phase after a cancel is the answer", async () => {
      const g = gate();
      const t = shielded({
        phase: async () => {
          await g.opened;
          throw new Error("disk full");
        },
      });
      const core = make([t]);
      const ac = new AbortController();
      const p = core.run("shielded", {}, { root: env.root, signal: ac.signal });
      await sleep(20);
      ac.abort();
      g.open();
      expect(await p).toEqual({ text: "disk full", isError: true });
    });

    test("nested phases: the end of the inner one does not end the shield", async () => {
      const inner = gate();
      const outer = gate();
      const t = shielded({
        phase: async (ctx) => {
          await ctx.uncancellable(() => inner.opened);
          await outer.opened;
          return "wrote";
        },
      });
      const core = make([t]);
      const ac = new AbortController();
      const p = core.run("shielded", {}, { root: env.root, signal: ac.signal });
      await sleep(20);
      inner.open();
      await sleep(20);
      ac.abort();
      outer.open();
      expect(await p).toEqual({ text: "wrote aborted=true" });
    });

    test("the shield of one call does not cover another call", async () => {
      const g = gate();
      const t = shielded({ phase: () => g.opened.then(() => "wrote") });
      const core = make([t, slow]);
      const ac = new AbortController();
      const shieldedRun = core.run("shielded", {}, { root: env.root });
      await sleep(20);
      const p = core.run(
        "slow",
        { file: env.file("a.fake") },
        { root: env.root, signal: ac.signal },
      );
      await sleep(600);
      ac.abort();
      expect(await p).toEqual({ text: "cancelled", isError: true });
      g.open();
      expect(await shieldedRun).toEqual({ text: "wrote aborted=false" });
    });
  });

  test("calls after dispose return an error and never throw", async () => {
    const core = make([probe]);
    await core.dispose();
    const r = await core.run("probe", { file: env.file("a.fake") }, { root: env.root });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("shutting down");
  });
});

describe("two independent instances", () => {
  test("each has its own servers and logger", async () => {
    env = makeEnv({ diagnosticsMs: 20 }, { quietMs: 50 });
    const mk = (lines: string[]) => {
      const rt: Runtime = { ...detectRuntime(), writeStderr: (t) => void lines.push(t) };
      return createToolCore({
        runtime: rt,
        logger: createLogger(rt, "debug"),
        providers: [env.provider],
        tools: [probe, boom],
      });
    };
    const aLogs: string[] = [];
    const bLogs: string[] = [];
    const a = mk(aLogs);
    const b = mk(bLogs);
    cores.push(a, b);
    const f = env.file("a.fake");
    await Promise.all([
      a.run("probe", { file: f }, { root: env.root }),
      b.run("probe", { file: f }, { root: env.root }),
    ]);
    await a.run("boom", {}, { root: env.root });
    expect(aLogs.join("")).toContain("tool boom failed");
    expect(bLogs.join("")).not.toContain("tool boom failed");
    await a.dispose();
    // b's server is unaffected by a's dispose
    const r = await b.run("probe", { file: f }, { root: env.root });
    expect(r.text).toBe("docs=1");
  });
});

describe("ToolCore position and sync", () => {
  const age = (p: string, sec: number) => {
    const t = Date.now() / 1000 - sec;
    utimesSync(p, t, t);
  };

  test("a file edited outside groot is resolved on the new text in the same call", async () => {
    const core = make([locate], { progress: [{ beginMs: 10, endMs: 50 }] });
    const f = env.file("a.fake", "alpha\nbeta\n");
    age(f, 100);
    const root = { root: env.root };
    expect(await core.run("locate", { file: f, line: 2, symbol: "beta" }, root)).toEqual({
      text: "v1 1:0",
    });
    // Two lines are inserted above, and the symbol moves by one column and two lines.
    writeFileSync(f, "x\ny\nalpha\n  beta()\n");
    age(f, 50);
    expect(await core.run("locate", { file: f, line: 2, symbol: "beta" }, root)).toEqual({
      text: "v2 3:2 (resolved at line 4)",
    });
  });

  test("not found is an error result with the line text", async () => {
    const core = make([locate], { progress: [{ beginMs: 10, endMs: 50 }] });
    const f = env.file("a.fake", "const a = 1\n");
    const r = await core.run("locate", { file: f, line: 1, symbol: "zzz" }, { root: env.root });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("const a = 1");
  });

  test("a deleted file is a clear error result", async () => {
    const core = make([locate], { progress: [{ beginMs: 10, endMs: 50 }] });
    const r = await core.run(
      "locate",
      { file: "gone.fake", line: 1, symbol: "a" },
      { root: env.root },
    );
    expect(r).toEqual({ text: "file not found: gone.fake", isError: true });
  });
});

describe("tool context helpers", () => {
  test("readText, fromFileUri and toFileUri", async () => {
    env = makeEnv();
    const file = env.file("a.fake", "one\ntwo\n");
    const helper: ToolSpec = {
      name: "helper",
      description: "Uses the helpers",
      args: [],
      run: async (ctx) => {
        const text = await ctx.readText(file);
        const missing = await ctx.readText(`${env.root}/nope.fake`);
        const uri = ctx.toFileUri(file);
        return { text: `${text?.length}|${missing}|${ctx.fromFileUri(uri) === file}` };
      },
    };
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: [helper],
    });
    cores.push(core);
    expect(await core.run("helper", {}, { root: env.root })).toEqual({ text: "8|undefined|true" });
  });
});

describe("ToolCore status", () => {
  const stat: ToolSpec = {
    name: "stat",
    description: "Status as JSON",
    args: [],
    run: async (ctx) => ({ text: JSON.stringify(await ctx.status()) }),
  };
  const snap = async (core: ToolCore) =>
    JSON.parse((await core.run("stat", {}, { root: env.root })).text) as {
      version: string;
      pid: number;
      runtime: string;
      servers: { language: string; state: string; openDocs: number; idleMs?: number }[];
      stopped?: { language: string; root: string; ageMs: number; reason: { kind: string } }[];
    };

  test("a fresh core starts nothing", async () => {
    let spawns = 0;
    env = makeEnv();
    const runtime: Runtime = {
      ...env.runtime,
      spawn: (...a) => {
        spawns++;
        return env.runtime.spawn(...a);
      },
    };
    const core = createToolCore({
      runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: [stat],
      version: "9.9.9",
    });
    cores.push(core);
    const s = await snap(core);
    expect(s.servers).toEqual([]);
    expect(s.version).toBe("9.9.9");
    expect(s.pid).toBe(runtime.pid);
    expect(s.runtime).toBe(runtime.name);
    expect(spawns).toBe(0);
  });

  test("shows a used server, and a status call does not delay the idle shutdown", async () => {
    env = makeEnv({ diagnosticsMs: 20 }, { quietMs: 50 });
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: [stat, probe],
      idleMs: 500,
    });
    cores.push(core);
    await core.run("probe", { file: env.file("a.fake") }, { root: env.root });
    expect((await snap(core)).version).toBe("?");
    await sleep(300);
    const mid = await snap(core);
    expect(mid.servers).toHaveLength(1);
    expect(mid.servers[0]).toMatchObject({ language: "fake", openDocs: 1 });
    expect(mid.servers[0]?.idleMs).toBeGreaterThanOrEqual(250);
    await sleep(400); // 700 ms after the last use: gone, although status ran at 300 ms
    const after = await snap(core);
    expect(after.servers).toEqual([]);
    // The idle stop is listed.
    expect(after.stopped).toHaveLength(1);
    expect(after.stopped?.[0]).toMatchObject({
      language: "fake",
      root: env.root,
      reason: { kind: "idle" },
    });
    expect(after.stopped?.[0]?.ageMs).toBeLessThan(400);
  });
});

describe("importing answer", () => {
  /** Asks a request of the server and says whether the server saw it. */
  const refs: ToolSpec = {
    name: "refs",
    description: "References",
    args: [{ name: "file", type: "string", required: true, description: "File" }],
    run: async (ctx, a) => {
      const s = await ctx.server(String(a.file));
      const st = await s.handle.request<{ received: string[] }>("fake/state");
      return {
        text: `refs ok, requests before: ${st.received.filter((m) => m === "fake/state").length - 1}`,
      };
    },
  };
  const seen: ToolSpec = {
    name: "seen",
    description: "Requests the server got",
    args: [],
    run: async (ctx) => {
      const s = await ctx.status();
      return { text: JSON.stringify(s.servers.map((x) => x.state)) };
    },
  };
  const signalAt = (ms: number): Scenario => ({
    notifications: [{ method: "fake/ready", params: { ready: true }, ms }],
  });

  test("first call during the import: a normal answer, nothing sent; the repeat call works", async () => {
    const core = make([refs, seen], signalAt(450), { readySignal: "fake/ready", capMs: 300 });
    const f = env.file("a.fake");
    const t0 = Date.now();
    const r = await core.run("refs", { file: f }, { root: env.root });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(290);
    expect(r.isError).toBeUndefined();
    expect(r.text).toMatch(
      /^fake-engine is importing the project: 0 s so far\. A first import downloads dependencies and can take minutes\. Nothing was searched yet; repeat this call in 0 s\.$/,
    );
    expect(JSON.parse((await core.run("seen", {}, { root: env.root })).text)).toEqual([
      "importing",
    ]);
    // The signal comes during the repeat call's wait.
    const again = await core.run("refs", { file: f }, { root: env.root });
    expect(again).toEqual({ text: "refs ok, requests before: 0" });
  });

  test("a call past the import ceiling sends its request and adds the note", async () => {
    const core = make(
      [refs, seen],
      {},
      {
        readySignal: "fake/ready",
        capMs: 2000,
        importCeilingMs: 400,
      },
    );
    const f = env.file("a.fake");
    const t0 = Date.now();
    const r = await core.run("refs", { file: f }, { root: env.root });
    // Started below the ceiling: waited only up to it, not the whole cap.
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(r.isError).toBeUndefined();
    expect(r.text).toBe(
      "refs ok, requests before: 0\n(fake-engine has not finished importing after 0 min; results may be incomplete)",
    );
    const t1 = Date.now();
    const again = await core.run("refs", { file: f }, { root: env.root });
    expect(Date.now() - t1).toBeLessThan(300); // no wait past the ceiling
    expect(again.text).toStartWith("refs ok, requests before: 1\n(fake-engine has not finished");
    expect(JSON.parse((await core.run("seen", {}, { root: env.root })).text)).toEqual([
      "importing",
    ]);
  });
});

describe("call to a root stopped by the server budget", () => {
  const IMPORTING = /^fake-engine is importing the project: 0 s so far\./;
  /** Two roots: the env root and a git repo beside it, with one cap and a short idle minimum. */
  function budgetCore(scenario: Scenario, opts: FakeOptions) {
    env = makeEnv(scenario, { quietMs: 50, ...opts });
    const spawned: number[] = [];
    const runtime: Runtime = {
      ...env.runtime,
      spawn: (...a) => {
        const p = env.runtime.spawn(...a);
        spawned.push(p.pid ?? -1);
        return p;
      },
    };
    const core = createToolCore({
      runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: [probe],
      maxServers: 1,
      minEvictIdleMs: 100,
    });
    cores.push(core);
    // A git repo outside the root has its own server key.
    const repo = `${env.root}-other`;
    mkdirSync(join(repo, ".git"), { recursive: true });
    writeFileSync(join(repo, "x.fake"), "x\n");
    const cleanup = env.cleanup;
    env.cleanup = () => {
      cleanup();
      rmSync(repo, { recursive: true, force: true });
    };
    const other = join(repo, "x.fake");
    const a = env.file("a.fake");
    const call = (file: string) => core.run("probe", { file }, { root: env.root });
    /** Uses `other` after the idle minimum, so the `a` server is stopped. */
    const evictA = async () => {
      const first = spawned[0];
      await sleep(150);
      expect((await call(other)).isError).toBeUndefined();
      const end = Date.now() + 3000;
      while (pidAlive(first) && Date.now() < end) await sleep(10);
      expect(pidAlive(first)).toBe(false);
    };
    return { call, a, evictA, spawned };
  }

  test("a new server starts, waits for readiness and answers in the normal shape", async () => {
    const b = budgetCore({ progress: [{ beginMs: 10, endMs: 250 }] }, { capMs: 3000 });
    expect(await b.call(b.a)).toEqual({ text: "docs=1" });
    await b.evictA();
    const t0 = Date.now();
    expect(await b.call(b.a)).toEqual({ text: "docs=1" });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(200);
    expect(b.spawned).toHaveLength(3);
    expect(pidAlive(b.spawned[2])).toBe(true);
  });

  test("with a ready signal: the importing answer, as on a first start", async () => {
    const b = budgetCore(
      { notifications: [{ method: "fake/ready", params: { ready: true }, ms: 450 }] },
      { readySignal: "fake/ready", capMs: 300 },
    );
    expect((await b.call(b.a)).text).toMatch(IMPORTING);
    expect(await b.call(b.a)).toEqual({ text: "docs=1" });
    await b.evictA();
    expect((await b.call(b.a)).text).toMatch(IMPORTING);
    expect(b.spawned).toHaveLength(3);
  });
});

describe("readiness level", () => {
  /** Says how long after the open the server got the request, and the warming note. */
  const timed = (name: string, readiness: "file" | "project"): ToolSpec => ({
    name,
    description: name,
    readiness,
    args: [{ name: "file", type: "string", required: true, description: "File" }],
    run: async (ctx, a) => {
      const s = await ctx.server(String(a.file));
      const st = await s.handle.request<{ received: string[] }>("fake/state");
      const note = s.warmingMs === undefined ? "" : ` ${warmingNote(s.warmingMs)}`;
      return { text: `${st.received.filter((m) => m === "fake/state").length}${note}` };
    },
  });
  const outlineLike = timed("outlineLike", "file");
  const defLike = timed("defLike", "project");
  const loading: Scenario = { progress: [{ beginMs: 10, endMs: null }] };

  test("a file tool on a loading server: the request right after the open, no warming note", async () => {
    // No wall-time checks (slow CI): the readiness wait is never entered.
    const wait = spyOn(ServerHandle.prototype, "waitReady");
    try {
      const core = make([outlineLike], loading, { capMs: 1500 });
      const r = await core.run("outlineLike", { file: env.file("a.fake") }, { root: env.root });
      expect(r).toEqual({ text: "1" });
      // A new file on the started server: not even the open grace is waited.
      const again = await core.run("outlineLike", { file: env.file("b.fake") }, { root: env.root });
      expect(again).toEqual({ text: "2" });
      expect(wait).not.toHaveBeenCalled();
    } finally {
      wait.mockRestore();
    }
  });

  test("a project tool on the same server waits up to the cap", async () => {
    const core = make([outlineLike, defLike], loading, { capMs: 600 });
    const f = env.file("a.fake");
    expect(await core.run("outlineLike", { file: f }, { root: env.root })).toEqual({ text: "1" });
    const t0 = Date.now();
    const r = await core.run("defLike", { file: f }, { root: env.root });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(400);
    expect(r.text).toMatch(/^2 \(server warming up, /);
  });

  test("a file tool on an importing server: the importing answer, no request sent", async () => {
    const core = make([outlineLike, defLike], {}, { readySignal: "fake/ready", capMs: 300 });
    const f = env.file("a.fake");
    const t0 = Date.now();
    const r = await core.run("outlineLike", { file: f }, { root: env.root });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(290);
    expect(r.text).toMatch(/^fake-engine is importing the project: /);
    expect(r.isError).toBeUndefined();
  });
});

describe("engine step before a call", () => {
  test("its notification reaches the server before the didOpen of the call's file, once per call", async () => {
    let runs = 0;
    const listed: ToolSpec = {
      name: "listed",
      description: "Methods the server got",
      args: [{ name: "file", type: "string", required: true, description: "File" }],
      run: async (ctx, a) => {
        await ctx.server(String(a.file));
        const s = await ctx.server(String(a.file));
        const st = await s.handle.request<{ received: string[] }>("fake/state");
        return { text: st.received.filter((m) => m !== "fake/state").join(",") };
      },
    };
    const core = make(
      [listed],
      { diagnosticsMs: 0 },
      {
        wrapSetup: (setup) => ({
          ...setup,
          beforeCall: async (input) => {
            runs++;
            expect(input.isOpen("/nope")).toBe(false);
            input.notify("fake/before", {});
          },
        }),
      },
    );
    const r = await core.run("listed", { file: env.file("a.fake") }, { root: env.root });
    expect(r.text).toBe("initialize,initialized,fake/before,textDocument/didOpen");
    expect(runs).toBe(1);
  });

  test("a step that returns its file cap adds one untracked-files note, once per call", async () => {
    const listed: ToolSpec = {
      name: "listed",
      description: "Opens a file twice",
      args: [{ name: "file", type: "string", required: true, description: "File" }],
      run: async (ctx, a) => {
        await ctx.server(String(a.file));
        await ctx.server(String(a.file));
        return { text: "ok" };
      },
    };
    const core = make(
      [listed],
      { diagnosticsMs: 0 },
      { wrapSetup: (setup) => ({ ...setup, beforeCall: async () => 1234 }) },
    );
    const r = await core.run("listed", { file: env.file("a.fake") }, { root: env.root });
    expect(r.text.split("\n")[0]).toBe("ok");
    expect(
      r.text.match(/file changes are not tracked for this root: it has more than 1234 files/g),
    ).toHaveLength(1);
  });
});

describe("ctx.server for a capped step", () => {
  test("its own signal ends the readiness wait; a lease taken after the answer is let go", async () => {
    let late: Promise<string> | undefined;
    const capped: ToolSpec = {
      name: "capped",
      description: "Starts a server it does not wait for",
      args: [{ name: "file", type: "string", required: true, description: "File" }],
      run: async (ctx, a) => {
        const stop = new AbortController();
        setTimeout(() => stop.abort(), 100);
        const waited = await ctx.server(String(a.file), { signal: stop.signal }).then(
          () => "ready",
          (e: unknown) => (e as Error).constructor.name,
        );
        late = ctx.server(String(a.file)).then(
          () => "ready",
          (e: unknown) => (e as Error).constructor.name,
        );
        return { text: waited };
      },
    };
    const stat: ToolSpec = {
      name: "stat",
      description: "Status",
      args: [],
      run: async (ctx) => ({ text: JSON.stringify(await ctx.status()) }),
    };
    const core = make(
      [capped, stat],
      { progress: [{ beginMs: 10, endMs: null }] },
      { capMs: 5000 },
    );
    const r = await core.run("capped", { file: env.file("a.fake") }, { root: env.root });
    expect(r.text).toBe("CancelledError");
    expect(await late).toBe("CancelledError");
    const s = JSON.parse((await core.run("stat", {}, { root: env.root })).text) as {
      servers: { idleMs?: number }[];
    };
    // No call holds the server: it has an idle time.
    expect(s.servers[0]?.idleMs).toBeNumber();
  });
});
