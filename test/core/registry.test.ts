import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOAD } from "../../src/core/budget";
import { ProviderRegistry } from "../../src/core/registry";
import { resolveKeyRoot } from "../../src/core/root-key";
import type { Engine, EngineSetup, LanguageProvider } from "../../src/providers/types";
import type { Runtime } from "../../src/runtime";
import { makeEnv, pidAlive, type TestEnv, waitFor } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";

let env: TestEnv;
let reg: ProviderRegistry | undefined;
const extraDirs: string[] = [];

afterEach(async () => {
  await reg?.dispose();
  reg = undefined;
  env.cleanup();
  for (const d of extraDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(scenario: Scenario = {}) {
  env = makeEnv(scenario);
  let spawns = 0;
  const pids: number[] = [];
  const runtime: Runtime = {
    ...env.runtime,
    spawn: (...a) => {
      spawns++;
      const proc = env.runtime.spawn(...a);
      if (proc.pid !== undefined) pids.push(proc.pid);
      return proc;
    },
  };
  reg = new ProviderRegistry({
    runtime,
    logger: env.logger,
    providers: [env.provider],
    maxDocs: LOAD.maxDocs,
  });
  return { reg, spawns: () => spawns, pids: () => pids };
}

const tmp = () => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "groot-reg-")));
  extraDirs.push(d);
  return d;
};

describe("registry", () => {
  test("no server starts at creation", () => {
    const s = setup();
    expect(s.spawns()).toBe(0);
  });

  test("lazy start on the first call", async () => {
    const s = setup();
    const handle = await s.reg.acquire(env.root, env.file("a.fake"));
    expect(s.spawns()).toBe(1);
    expect(handle.root).toBe(env.root);
  });

  test("concurrent first calls share one spawn", async () => {
    const s = setup();
    const f = env.file("a.fake");
    const [a, b] = await Promise.all([s.reg.acquire(env.root, f), s.reg.acquire(env.root, f)]);
    expect(s.spawns()).toBe(1);
    expect(a).toBe(b);
  });

  test("a symlinked root uses the same server", async () => {
    const s = setup();
    const f = env.file("a.fake");
    const link = `${env.root}-link`;
    symlinkSync(env.root, link);
    extraDirs.push(link);
    const a = await s.reg.acquire(env.root, f);
    const b = await s.reg.acquire(link, `${link}/a.fake`);
    expect(s.spawns()).toBe(1);
    expect(a).toBe(b);
  });

  test("relative file paths resolve against the root", async () => {
    const s = setup();
    env.file("sub/a.fake");
    const handle = await s.reg.acquire(env.root, "sub/a.fake");
    expect(handle.root).toBe(env.root);
  });

  test("a file in another git repo gets its own server rooted at that repo", async () => {
    const s = setup();
    const other = tmp();
    mkdirSync(join(other, ".git"));
    mkdirSync(join(other, "src"));
    const f = join(other, "src", "x.fake");
    await Bun.write(f, "x");
    const inside = await s.reg.acquire(env.root, env.file("a.fake"));
    const outside = await s.reg.acquire(env.root, f);
    expect(s.spawns()).toBe(2);
    expect(outside.root).toBe(other);
    expect(outside).not.toBe(inside);
  });

  test("outside root without git: nearest provider root marker", async () => {
    setup();
    const other = tmp();
    mkdirSync(join(other, "pkg", "src"), { recursive: true });
    await Bun.write(join(other, "pkg", "fake.root"), "");
    const f = join(other, "pkg", "src", "x.fake");
    await Bun.write(f, "x");
    const key = await resolveKeyRoot(env.runtime, env.provider, env.root, f);
    expect(key).toBe(join(other, "pkg"));
  });

  test("unsupported extension: clear error and no spawn", async () => {
    const s = setup();
    const err = (await s.reg.acquire(env.root, "main.py").catch((e) => e)) as Error;
    expect(err.message).toBe("no provider for .py (supported: .fake)");
    expect(s.spawns()).toBe(0);
  });

  test("dispose shuts everything down, is idempotent and refuses new calls", async () => {
    const s = setup();
    const a = await s.reg.acquire(env.root, env.file("a.fake"));
    const other = tmp();
    mkdirSync(join(other, ".git"));
    await Bun.write(join(other, "b.fake"), "x");
    const b = await s.reg.acquire(env.root, join(other, "b.fake"));
    const pids = [a.pid, b.pid];
    await s.reg.dispose();
    await s.reg.dispose();
    for (const p of pids) expect(pidAlive(p)).toBe(false);
    expect(await s.reg.acquire(env.root, "a.fake").catch((e: Error) => e.message)).toContain(
      "shutting down",
    );
  });

  test("dispose while a server is still starting kills it at once", async () => {
    const s = setup({ initDelayMs: 10_000 });
    const p = s.reg.acquire(env.root, env.file("a.fake")).catch((e: Error) => e);
    await waitFor(() => s.pids().length === 1, 3000, "spawn");
    const t = Date.now();
    await s.reg.dispose();
    expect(Date.now() - t).toBeLessThan(8000); // `initialize` is answered after 10 s
    expect(await p).toBeInstanceOf(Error);
    expect(s.spawns()).toBe(1);
    await waitFor(() => !pidAlive(s.pids()[0]), 2000, "process gone");
  });

  test("a failed start stays failed: the same error for each later call, one start", async () => {
    const s = setup();
    let prepared = 0;
    env.provider.engines = async () => [
      {
        id: "bad",
        prepare: async () => {
          prepared++;
          throw new Error("no binary");
        },
      },
    ];
    const error = () => s.reg.acquire(env.root, env.file("a.fake")).catch((e: Error) => e.message);
    expect(await Promise.all([error(), error()])).toEqual(["no binary", "no binary"]);
    expect(await error()).toBe("no binary");
    expect(prepared).toBe(1);
  });

  test("a server that crashed twice stays failed: the same error for each later call", async () => {
    const s = setup({ stderrLines: ["boom line"] });
    const handle = await s.reg.acquire(env.root, env.file("a.fake"));
    for (let i = 0; i < 2; i++) {
      const pid = handle.pid as number;
      process.kill(pid, "SIGKILL");
      await waitFor(
        () =>
          i === 0 ? handle.pid !== pid && handle.status === "running" : handle.status === "failed",
        5000,
        "crash",
      );
    }
    for (let i = 0; i < 2; i++) {
      const again = await s.reg.acquire(env.root, env.file("a.fake"));
      const err = (await again.sync(env.file("a.fake")).catch((e) => e)) as Error;
      expect(err.message).toBe("fake server crashed twice:\nboom line");
    }
    expect(s.spawns()).toBe(2);
  });

  test("kill forgets the server: the next call starts a new one, and an old handle kills nothing", async () => {
    const s = setup();
    const old = await s.reg.acquireFor(env.provider, env.root, env.file("a.fake"));
    s.reg.kill(env.provider, env.root, old);
    await waitFor(() => !pidAlive(s.pids()[0]), 5000, "process gone");
    const fresh = await s.reg.acquireFor(env.provider, env.root, env.file("a.fake"));
    s.reg.kill(env.provider, env.root, old);
    expect(fresh).not.toBe(old);
    expect(await fresh.request("fake/state")).toBeDefined();
    expect(s.spawns()).toBe(2);
  });
});

describe("diagnostics server (provider purpose)", () => {
  /** The fake provider with a diagnostics server: a second fake engine named `diag-engine`. */
  function withDiagnostics(answer: boolean) {
    env = makeEnv({});
    const fake = env.provider;
    const diag: Engine = {
      id: "diag",
      name: "diag-engine",
      prepare: async (ctx) => (await fake.engines(ctx))[0]?.prepare(ctx) as Promise<EngineSetup>,
    };
    const served: string[] = [];
    const provider: LanguageProvider = {
      ...fake,
      diagnosticsEngines: async (_ctx, serving) => {
        served.push(serving);
        return answer ? [diag] : undefined;
      },
    };
    let spawns = 0;
    const runtime: Runtime = {
      ...env.runtime,
      spawn: (...a) => {
        spawns++;
        return env.runtime.spawn(...a);
      },
    };
    reg = new ProviderRegistry({
      runtime,
      logger: env.logger,
      providers: [provider],
      maxDocs: LOAD.maxDocs,
    });
    return { reg, served, spawns: () => spawns };
  }

  test("a second server starts only for the purpose, named by the serving engine", async () => {
    const s = withDiagnostics(true);
    const f = env.file("a.fake");
    const main = await s.reg.acquire(env.root, f);
    expect(s.spawns()).toBe(1);
    const d = await s.reg.acquire(env.root, f, "diagnostics");
    expect(s.served).toEqual(["fake-engine"]);
    expect(s.spawns()).toBe(2);
    expect(d).not.toBe(main);
    expect(d.engineName).toBe("diag-engine");
    const again = await s.reg.acquire(env.root, f, "diagnostics");
    expect(again).toBe(d);
    expect(s.spawns()).toBe(2);
  });

  test("no purpose server when the provider says the root's server answers", async () => {
    const s = withDiagnostics(false);
    const f = env.file("a.fake");
    const d = await s.reg.acquire(env.root, f, "diagnostics");
    expect(d.engineName).toBe("fake-engine");
    expect(s.spawns()).toBe(1);
  });
});
