import { afterEach, describe, expect, test } from "bun:test";
import { openDependents } from "../../src/core/dependents";
import { ServerHandle } from "../../src/lsp/server-handle";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";

let env: TestEnv;
let handle: ServerHandle | undefined;

afterEach(async () => {
  await handle?.shutdown();
  handle = undefined;
  env.cleanup();
});

async function start(scenario: Scenario = {}) {
  env = makeEnv(scenario, { quietMs: 50, capMs: 2000 });
  return env;
}

async function boot() {
  handle = await ServerHandle.start({
    runtime: env.runtime,
    logger: env.logger,
    provider: env.provider,
    root: env.root,
  });
  return handle;
}

const openDocs = async (h: ServerHandle) =>
  (await h.request<{ openDocs: string[] }>("fake/state")).openDocs.map((u) =>
    env.runtime.fromFileUri(u).slice(env.root.length + 1),
  );

function monorepo(n: number) {
  for (let i = 1; i <= n; i++) {
    env.file(`packages/p${i}/proj.json`, "{}");
    env.file(`packages/p${i}/a.fake`, "use Widget here");
  }
}

describe("openDependents", () => {
  test("opens one file per project that uses the identifier", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(3);
    env.file("packages/p1/b.fake", "Widget again");
    env.file("packages/p9/proj.json", "{}");
    env.file("packages/p9/a.fake", "nothing relevant");
    env.file("node_modules/x/a.fake", "Widget in ignored dir");
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r.opened).toBe(3);
    expect(r.capped).toBe(false);
    expect((await openDocs(h)).sort()).toEqual([
      "packages/p1/a.fake",
      "packages/p2/a.fake",
      "packages/p3/a.fake",
    ]);
  });

  test("whole word only", async () => {
    await start();
    env.file("proj.json", "{}");
    env.file("a.fake", "WidgetFactory and MyWidget and Widgets");
    env.file("b.fake", "new Widget()");
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r.opened).toBe(1);
    expect(await openDocs(h)).toEqual(["b.fake"]);
  });

  test("groups that already have an open document are skipped, with no extra wait", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(2);
    const h = await boot();
    await h.open(`${env.root}/packages/p1/a.fake`);
    await h.open(`${env.root}/packages/p2/a.fake`);
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r).toEqual({
      opened: 0,
      capped: false,
      walkCapped: false,
      unsearched: [],
      tooMany: false,
      ms: 0,
      ready: true,
    });
  });

  test("an open file in a project covers all of its files", async () => {
    await start();
    monorepo(2);
    env.file("packages/p1/c.fake", "Widget");
    const h = await boot();
    await h.open(`${env.root}/packages/p1/c.fake`);
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r.opened).toBe(1);
    expect(await openDocs(h)).toContain("packages/p2/a.fake");
  });

  test("cap: 12 files opened and reported", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(15);
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r.opened).toBe(12);
    expect(r.capped).toBe(true);
    expect(await openDocs(h)).toHaveLength(12);
  });

  test("waits for readiness again after opening", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(1);
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r.opened).toBe(1);
    expect(r.ms).toBeGreaterThan(0);
  });

  test("no match: nothing opened", async () => {
    await start();
    monorepo(2);
    const h = await boot();
    expect((await openDependents(env.runtime, h, "Nope")).opened).toBe(0);
  });
});

describe("openDependents: files that stay unsearched", () => {
  test("past the cap, the files of the unloaded projects come back with their mention counts", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(14);
    env.file("packages/p9/a.fake", "Widget Widget // Widget");
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget");
    expect(r.opened).toBe(12);
    expect(r.unsearched).toEqual([
      // Sorted by path as text: p8 and p9 come after p1, p10-p14 and p2-p7.
      { path: "packages/p8/a.fake", mentions: 1 },
      { path: "packages/p9/a.fake", mentions: 3 },
    ]);
  });

  test("nothing is unsearched under the cap", async () => {
    await start();
    monorepo(3);
    const h = await boot();
    expect((await openDependents(env.runtime, h, "Widget")).unsearched).toEqual([]);
  });

  test("an isolated project opens every file that uses the name, not one", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    env.file("proj.json", "{}");
    env.file("a.fake", "Widget");
    env.file("t/b.fake", "Widget");
    env.file("t/c.fake", "Widget");
    env.file("t/d.fake", "nothing");
    const base = env.provider;
    const provider = {
      ...base,
      isolatedDirs: async () => new Set([""]),
      projectKey: (
        rel: string,
        isProject: (d: string) => boolean,
        isolated?: (d: string) => boolean,
      ) => (isolated?.("") && rel.startsWith("t/") ? `:${rel}` : base.projectKey(rel, isProject)),
    };
    handle = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
    });
    const r = await openDependents(env.runtime, handle, "Widget");
    expect(r.opened).toBe(3);
    expect((await openDocs(handle)).sort()).toEqual(["a.fake", "t/b.fake", "t/c.fake"]);
  });
});
