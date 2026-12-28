import { afterEach, describe, expect, test } from "bun:test";
import { openDependents } from "../../src/core/dependents";
import { MAX_TEXT_FILE_BYTES } from "../../src/core/source-text";
import { ServerHandle } from "../../src/lsp/server-handle";
import type { LanguageProvider } from "../../src/providers/types";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";

/** Limits of these tests, small enough to reach. */
const MAX_FILES = 12;
const MAX_DOCS = 50;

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
    maxDocs: MAX_DOCS,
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
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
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
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(1);
    expect(await openDocs(h)).toEqual(["b.fake"]);
  });

  test("groups that already have an open document are skipped, with no extra wait", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(2);
    const h = await boot();
    await h.open(`${env.root}/packages/p1/a.fake`);
    await h.open(`${env.root}/packages/p2/a.fake`);
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r).toEqual({
      opened: 0,
      allLoaded: true,
      capped: false,
      walkCapped: false,
      unsearched: [],
      partly: [],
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
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(1);
    expect(await openDocs(h)).toContain("packages/p2/a.fake");
  });

  test("cap: 12 files opened and reported", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(15);
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(12);
    expect(r.capped).toBe(true);
    expect(await openDocs(h)).toHaveLength(12);
  });

  test("waits for readiness again after opening", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(1);
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(1);
    expect(r.ms).toBeGreaterThan(0);
  });

  test("a file over the size limit counts as a use, so its project is loaded", async () => {
    await start();
    monorepo(1);
    env.file("packages/p2/proj.json", "{}");
    env.file("packages/p2/big.fake", "x".repeat(MAX_TEXT_FILE_BYTES + 1));
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.unsearched).toEqual([]);
    expect((await openDocs(h)).sort()).toEqual(["packages/p1/a.fake", "packages/p2/big.fake"]);
    // Past the cap it is named with no count.
    env.file("packages/p3/proj.json", "{}");
    env.file("packages/p3/big.fake", "x".repeat(MAX_TEXT_FILE_BYTES + 1));
    const capped = await openDependents(env.runtime, h, "Widget", 0);
    expect(capped.unsearched).toEqual([{ path: "packages/p3/big.fake", mentions: 0 }]);
  });

  test("no match: nothing opened", async () => {
    await start();
    monorepo(2);
    const h = await boot();
    expect((await openDependents(env.runtime, h, "Nope", MAX_FILES)).opened).toBe(0);
  });
});

describe("openDependents: files that stay unsearched", () => {
  test("past the cap, the files of the unloaded projects come back with their mention counts", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    monorepo(14);
    env.file("packages/p9/a.fake", "Widget Widget // Widget");
    const h = await boot();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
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
    expect((await openDependents(env.runtime, h, "Widget", MAX_FILES)).unsearched).toEqual([]);
  });

  test("an isolated project opens every file that uses the name, not one", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    env.file("proj.json", "{}");
    env.file("a.fake", "Widget");
    env.file("t/b.fake", "Widget");
    env.file("t/c.fake", "Widget");
    env.file("t/d.fake", "nothing");
    const base = env.provider;
    const provider: LanguageProvider = {
      ...base,
      fileScope: async () => (rel) => (rel.startsWith("t/") ? "isolated" : undefined),
    };
    handle = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
      maxDocs: MAX_DOCS,
    });
    const r = await openDependents(env.runtime, handle, "Widget", MAX_FILES);
    expect(r.opened).toBe(3);
    expect((await openDocs(handle)).sort()).toEqual(["a.fake", "t/b.fake", "t/c.fake"]);
  });
});

describe("openDependents: isolated files and the open-file limit", () => {
  /** Files under `t/` are isolated: each is a group of its own. */
  async function bootIsolated() {
    const base = env.provider;
    const provider: LanguageProvider = {
      ...base,
      fileScope: async () => (rel) => (rel.startsWith("t/") ? "isolated" : undefined),
    };
    handle = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
      maxDocs: MAX_DOCS,
    });
    return handle;
  }
  const many = (count: number, dir = "t") => {
    for (let i = 0; i < count; i++)
      env.file(`${dir}/f${String(i).padStart(2, "0")}.fake`, "use Widget");
  };

  test("project groups come before isolated files at the cap", async () => {
    await start();
    env.file("proj.json", "{}");
    many(15);
    env.file("z/proj.json", "{}");
    env.file("z/a.fake", "Widget");
    const h = await bootIsolated();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(12);
    expect(await openDocs(h)).toContain("z/a.fake");
    expect(r.unsearched.map((f) => f.path)).toEqual([
      "t/f11.fake",
      "t/f12.fake",
      "t/f13.fake",
      "t/f14.fake",
    ]);
    expect(r.tooMany).toBe(false);
  });

  test("open isolated files that use the name are kept open over other documents", async () => {
    await start();
    env.file("proj.json", "{}");
    for (let i = 0; i < 8; i++) env.file(`o${i}.fake`, "unrelated");
    many(44);
    const h = await bootIsolated();
    for (let i = 0; i < 8; i++) await h.open(`${env.root}/o${i}.fake`);
    for (let i = 0; i < 40; i++) await h.open(`${env.root}/t/f${String(i).padStart(2, "0")}.fake`);
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(4);
    expect(r.unsearched).toEqual([]);
    expect(r.tooMany).toBe(false);
    expect((await openDocs(h)).filter((p) => p.startsWith("t/"))).toHaveLength(44);
  });

  test("more isolated files than can stay open: new opens stop at the limit, and tooMany", async () => {
    await start();
    env.file("proj.json", "{}");
    many(55);
    const h = await bootIsolated();
    for (let i = 0; i < 45; i++) await h.open(`${env.root}/t/f${String(i).padStart(2, "0")}.fake`);
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    // 45 kept + 2 for the call's own files leave room for 3 new files.
    expect(r.opened).toBe(3);
    expect(r.tooMany).toBe(true);
    expect(r.unsearched.map((f) => f.path)).toEqual([
      "t/f48.fake",
      "t/f49.fake",
      "t/f50.fake",
      "t/f51.fake",
      "t/f52.fake",
      "t/f53.fake",
      "t/f54.fake",
    ]);
    // No kept file was closed.
    expect((await openDocs(h)).filter((p) => p.startsWith("t/"))).toHaveLength(48);
  });

  test("every file isolated (no project config): the open-file limit bounds the step, not the cap", async () => {
    await start();
    many(30);
    env.file("t/other.fake", "nothing");
    const h = await bootIsolated();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(30);
    expect(r.unsearched).toEqual([]);
    expect(r.capped).toBe(false);
  });

  test("every file isolated: a later step has the places that are free, not fewer", async () => {
    await start();
    many(26);
    for (let i = 0; i < 20; i++) env.file(`t/o${i}.fake`, "use Other");
    const h = await bootIsolated();
    const first = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(first.opened).toBe(26);
    const uses = { names: ["Widget", "Other"] };
    const next = await openDependents(env.runtime, h, uses, MAX_FILES, undefined, first.opened);
    expect(next.opened).toBe(20);
    expect(next.unsearched).toEqual([]);
    expect(await openDocs(h)).toHaveLength(46);
  });

  test("every file isolated, more users than can stay open: the rest is named, and tooMany", async () => {
    await start();
    many(55);
    const h = await bootIsolated();
    const r = await openDependents(env.runtime, h, "Widget", MAX_FILES);
    expect(r.opened).toBe(48);
    expect(r.tooMany).toBe(true);
    expect(r.unsearched.map((f) => f.path)).toEqual([
      "t/f48.fake",
      "t/f49.fake",
      "t/f50.fake",
      "t/f51.fake",
      "t/f52.fake",
      "t/f53.fake",
      "t/f54.fake",
    ]);
  });
});

describe("openDependents: a one-group provider with isolated files", () => {
  test("isolated files that use the name open although the group has an open document", async () => {
    await start({ progress: [{ beginMs: 10, endMs: 50 }] });
    env.file("a.fake", "Widget");
    env.file("t/b.fake", "Widget");
    env.file("t/c.fake", "use Widget");
    env.file("t/d.fake", "nothing");
    // Every file is in one group (one project); `t/` files are isolated.
    const provider: LanguageProvider = {
      ...env.provider,
      projectKey: () => "",
      fileScope: async () => (rel) => (rel.startsWith("t/") ? "isolated" : undefined),
    };
    handle = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider,
      root: env.root,
      maxDocs: MAX_DOCS,
    });
    await handle.open(`${env.root}/a.fake`);
    const r = await openDependents(env.runtime, handle, "Widget", MAX_FILES);
    expect(r.opened).toBe(2);
    expect((await openDocs(handle)).sort()).toEqual(["a.fake", "t/b.fake", "t/c.fake"]);
    expect(r.unsearched).toEqual([]);
  });
});
