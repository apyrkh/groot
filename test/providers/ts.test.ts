import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanTree } from "../../src/core/dependents";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { CONFIG_WAIT_MS, configGuard } from "../../src/providers/ts/config-guard";
import type { EngineContext, LanguageProvider } from "../../src/providers/types";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { waitFor } from "../fake-lsp/helpers";

const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-ts-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
function newRoot(): string {
  const root = join(base, `r${n++}`);
  mkdirSync(root, { recursive: true });
  return root;
}

function put(path: string, content = "", mode = 0o644): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode });
}

function putTs(root: string, version: string, withServer = true): void {
  const dir = join(root, "node_modules/typescript");
  put(join(dir, "package.json"), JSON.stringify({ version }));
  if (withServer) put(join(dir, "lib/tsserver.js"), "");
}

function ctxFor(root: string, over: Partial<Runtime> = {}): { ctx: EngineContext; logs: string[] } {
  const logs: string[] = [];
  const runtime: Runtime = {
    ...detectRuntime(),
    writeStderr: (t) => void logs.push(t),
    which: async () => undefined,
    ...over,
  };
  return { ctx: { root, runtime, logger: createLogger(runtime, "debug") }, logs };
}

/** The last TypeScript an engine chose, from its log line: `<version> (<source>)`. */
function pickedTs(logs: readonly string[]): string | undefined {
  const lines = logs.flatMap(
    (l) => /typescript (\S+ \([^)]*\))(?: for tsgo)?$/.exec(l.trimEnd()) ?? [],
  );
  return lines.at(-1);
}

const quiet = createLogger({ ...detectRuntime(), writeStderr: () => {} }, "error");

/** The engines the provider gives for a root. */
async function enginesFor(p: LanguageProvider, root: string, over: Partial<Runtime> = {}) {
  return p.engines(ctxFor(root, over).ctx);
}

/** The first engine for a root, prepared. */
async function prepareFirst(p: LanguageProvider, root: string, over: Partial<Runtime> = {}) {
  const c = ctxFor(root, over);
  const [engine] = await p.engines(c.ctx);
  if (!engine) throw new Error("no engine");
  return engine.prepare(c.ctx);
}

describe("TS provider: files", () => {
  const p = createTsProvider({ logger: quiet });

  test("extensions and language ids", () => {
    expect([...p.extensions].sort()).toEqual(
      [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"].sort(),
    );
    expect(p.languageIdFor("/a/b.ts")).toBe("typescript");
    expect(p.languageIdFor("/a/b.mts")).toBe("typescript");
    expect(p.languageIdFor("/a/b.tsx")).toBe("typescriptreact");
    expect(p.languageIdFor("/a/b.js")).toBe("javascript");
    expect(p.languageIdFor("/a/b.cjs")).toBe("javascript");
    expect(p.languageIdFor("/a/b.JSX")).toBe("javascriptreact");
    expect(p.languageIdFor("/a/b.py")).toBeUndefined();
    expect(p.languageIdFor("/a/.ts")).toBeUndefined();
  });

  test("project key: package dir plus spec or build", () => {
    const dirs = new Set(["packages/a", "packages/b"]);
    const has = (d: string) => dirs.has(d);
    expect(p.projectKey("packages/a/src/x.ts", has)).toBe("packages/a:build");
    expect(p.projectKey("packages/a/src/x.test.ts", has)).toBe("packages/a:spec");
    expect(p.projectKey("packages/a/src/x.spec.tsx", has)).toBe("packages/a:spec");
    expect(p.projectKey("packages/b/tests/y.ts", has)).toBe("packages/b:spec");
    expect(p.projectKey("packages/b/__tests__/y.ts", has)).toBe("packages/b:spec");
    expect(p.projectKey("packages/b/src/deep/y.ts", has)).toBe("packages/b:build");
    expect(p.projectKey("src/root.ts", has)).toBe(":build");
    expect(p.projectKey("test/root.ts", has)).toBe(":spec");
  });

  test("project key: a folder with only a tsconfig.json or jsconfig.json is its own group", async () => {
    expect(p.projectMarkers).toEqual(["package.json", "tsconfig.json", "jsconfig.json"]);
    const root = newRoot();
    put(join(root, "package.json"), "{}");
    put(join(root, "tsconfig.json"), "{}");
    put(join(root, "src/a.ts"));
    put(join(root, "e2e/tsconfig.json"), "{}");
    put(join(root, "e2e/total.e2e.ts"));
    put(join(root, "site/jsconfig.json"), "{}");
    put(join(root, "site/app.js"));
    const scan = await scanTree(detectRuntime(), p, root);
    const key = (rel: string) => p.projectKey(rel, (d) => scan.projectDirs.has(d));
    expect(key("src/a.ts")).toBe(":build");
    expect(key("e2e/total.e2e.ts")).toBe("e2e:build");
    expect(key("site/app.js")).toBe("site:build");
  });

  test("symbol tier: tests 3, exported top level 1, the rest 2", () => {
    const tier = (relPath: string, lineText: string, inContainer = false) =>
      p.symbolTier?.({ relPath, inContainer, lineText });
    expect(tier("src/a.ts", "export class A {")).toBe(1);
    expect(tier("src/a.ts", "export default function a() {")).toBe(1);
    expect(tier("src/a.ts", "class A {")).toBe(2);
    expect(tier("src/a.ts", "type A = string;")).toBe(2);
    // A member line may start with `export` text only by chance; members are tier 2.
    expect(tier("src/a.ts", "  run() {", true)).toBe(2);
    expect(tier("src/a.test.ts", "export class A {")).toBe(3);
    expect(tier("src/a.spec.tsx", "class A {")).toBe(3);
    expect(tier("packages/x/test/a.ts", "export const a = 1;")).toBe(3);
    expect(tier("__tests__/a.ts", "export const a = 1;")).toBe(3);
  });

  test("ignored dirs and readiness config", () => {
    expect(p.ignoredDirs).toEqual(["node_modules", ".git"]);
    expect(p.buildDirs).toEqual(["dist", "build", "coverage"]);
    expect(p.readiness).toEqual({ quietMs: 500, capMs: 15_000 });
  });

  test("provider has no engine runtime state until prepared", async () => {
    expect((await enginesFor(p, newRoot())).map((e) => e.id)).toEqual(["tsgo", "ts-ls"]);
  });
});

describe("TS engines: locate", () => {
  /** The `locate` answer of each engine the provider lists for a root. */
  async function locateAll(
    opts: { engine?: string; serverPath?: string },
    root: string,
    over: Partial<Runtime> = {},
  ) {
    const p = createTsProvider({ logger: quiet, ...opts });
    const c = ctxFor(root, over);
    const out: Record<string, unknown> = {};
    for (const e of await p.engines(c.ctx)) out[e.id] = await e.locate?.(c.ctx);
    return out;
  }

  test("project TypeScript 7 and project ts-ls: where from, which TypeScript", async () => {
    const root = newRoot();
    putTs(root, "7.0.2", false);
    put(join(root, "node_modules/typescript/bin/tsc"), "");
    const bin = join(root, "node_modules/.bin/typescript-language-server");
    put(bin, "", 0o755);
    const got = await locateAll({}, root);
    expect(got.tsgo).toMatchObject({ found: true, source: "project", detail: "TS 7.0.2" });
    // No platform package in the fixture: the script runs under groot's own runtime.
    expect((got.tsgo as { path: string }).path).toBe(join(root, "node_modules/typescript/bin/tsc"));
    expect(got["ts-ls"]).toEqual({
      found: true,
      source: "project",
      path: bin,
      detail: expect.stringMatching(/^TS 6\.\d+\.\d+ \(bundled\)$/),
    });
  });

  test("PATH and bundled", async () => {
    const onPath = join(base, "ls-on-path");
    const root = newRoot();
    expect(
      (await locateAll({ engine: "ts-ls" }, root, { which: async () => onPath }))["ts-ls"],
    ).toMatchObject({ found: true, source: "PATH", path: onPath });
    const bundled = (await locateAll({ engine: "ts-ls" }, root))["ts-ls"] as {
      source: string;
      path: string;
    };
    expect(bundled.source).toBe("bundled");
    // The script, not the runtime that starts it.
    expect(bundled.path).toContain("node_modules/typescript-language-server");
    const tsgo = (await locateAll({}, root)).tsgo as { source: string; detail: string };
    expect(tsgo).toMatchObject({ source: "bundled", detail: expect.stringMatching(/^TS 7\./) });
  });

  test("an override variable is the source, and a wrong one is not found without an install hint", async () => {
    const override = join(base, "ls-override");
    put(override, "", 0o755);
    expect((await locateAll({ serverPath: override }, newRoot()))["ts-ls"]).toMatchObject({
      found: true,
      source: "env",
      path: override,
    });
    const wrong = join(base, "no-such-server");
    expect((await locateAll({ serverPath: wrong }, newRoot()))["ts-ls"]).toEqual({
      found: false,
      checked: [`GROOT_TS_SERVER_PATH=${wrong} (does not exist)`],
    });
  });

  test("not found: the places checked and how to get it", async () => {
    const root = newRoot();
    expect((await locateAll({ engine: "vtsls" }, root)).vtsls).toEqual({
      found: false,
      checked: ["GROOT_TS_SERVER_PATH (unset)", `${root}/node_modules/.bin`, "PATH"],
      install: "npm i -D @vtsls/language-server",
    });
    const none = { resolvePackageDir: () => undefined };
    expect((await locateAll({}, root, none)).tsgo).toEqual({
      found: false,
      checked: [`node_modules/typescript in and under ${root}`, "PATH", "bundled typescript-7"],
      install: "npm i -D typescript@7",
    });
  });

  test("environment settings are listed, and only the set ones", () => {
    expect(createTsProvider({ logger: quiet }).envSettings).toEqual([]);
    expect(
      createTsProvider({ logger: quiet, engine: "vtsls", serverPath: "/x/y" }).envSettings,
    ).toEqual(["GROOT_TS_ENGINE=vtsls", "GROOT_TS_SERVER_PATH=/x/y"]);
  });
});

describe("TS engines", () => {
  test("default is tsgo with the ts-ls fallback, vtsls is opt-in, unknown warns and uses the default", async () => {
    const lines: string[] = [];
    const rt = { ...detectRuntime(), writeStderr: (t: string) => void lines.push(t) };
    const log = createLogger(rt, "info");
    const ids = async (engine?: string, root = newRoot()) =>
      (await enginesFor(createTsProvider({ logger: log, engine }), root)).map((e) => e.id);
    expect(await ids()).toEqual(["tsgo", "ts-ls"]);
    expect(await ids("vtsls")).toEqual(["vtsls"]);
    expect(await ids("ts-ls")).toEqual(["ts-ls"]);
    expect(lines).toHaveLength(0);
    expect(await ids("foo")).toEqual(["tsgo", "ts-ls"]);
    expect(lines.join("")).toContain('unknown GROOT_TS_ENGINE "foo", using the default');
  });

  test("choice per root: tsgo with ts-ls fallback on TS 7 and TS 6, ts-ls as the way back", async () => {
    const ids = async (opts: { engine?: string; serverPath?: string }, root: string) =>
      (await enginesFor(createTsProvider({ logger: quiet, ...opts }), root)).map((e) => e.id);
    const ts7 = newRoot();
    putTs(ts7, "7.0.2", false);
    const ts6 = newRoot();
    putTs(ts6, "6.0.3");
    expect(await ids({}, ts7)).toEqual(["tsgo", "ts-ls"]);
    expect(await ids({}, ts6)).toEqual(["tsgo", "ts-ls"]);
    expect(await ids({ engine: "ts-ls" }, ts6)).toEqual(["ts-ls"]);
    expect(await ids({ engine: "tsgo" }, ts6)).toEqual(["tsgo", "ts-ls"]);
    expect(await ids({ engine: "ts-ls" }, ts7)).toEqual(["ts-ls"]);
    expect(await ids({ engine: "vtsls" }, ts7)).toEqual(["vtsls"]);
    // The override has meant the ts-ls binary since v0.1.
    expect(await ids({ serverPath: "/x/ts-ls" }, ts7)).toEqual(["ts-ls"]);
  });

  test("the ts-ls fallback of tsgo does not use the override", async () => {
    const root = newRoot();
    const override = join(base, "tsc7-override");
    put(override, "", 0o755);
    const project = join(root, "node_modules/.bin/typescript-language-server");
    put(project, "", 0o755);
    const p = createTsProvider({ logger: quiet, engine: "tsgo", serverPath: override });
    const c = ctxFor(root);
    const [tsgo, tsLs] = await p.engines(c.ctx);
    expect((await tsgo?.prepare(c.ctx))?.command).toBe(override);
    expect((await tsLs?.prepare(c.ctx))?.command).toBe(project);
  });

  test("binary order: override, project, PATH, bundled", async () => {
    const root = newRoot();
    const override = join(base, "override-bin");
    put(override, "", 0o755);
    const project = join(root, "node_modules/.bin/typescript-language-server");
    put(project, "", 0o755);
    const onPath = join(base, "path-bin");
    const which = async () => onPath;

    const p1 = createTsProvider({ logger: quiet, serverPath: override });
    expect((await prepareFirst(p1, root, { which })).command).toBe(override);

    const p2 = createTsProvider({ logger: quiet, engine: "ts-ls" });
    const s2 = await prepareFirst(p2, root, { which });
    expect(s2.command).toBe(project);
    expect(s2.args).toEqual(["--stdio"]);

    const bare = newRoot();
    const s3 = await prepareFirst(p2, bare, { which });
    expect(s3.command).toBe(onPath);

    const s4 = await prepareFirst(p2, bare);
    expect(s4.command).toBe(detectRuntime().execPath);
    expect(s4.args[0]).toContain("node_modules/typescript-language-server");
    expect(s4.args.at(-1)).toBe("--stdio");
  });

  test("missing override is an error", async () => {
    const p = createTsProvider({ logger: quiet, serverPath: join(base, "nope") });
    await expect(prepareFirst(p, newRoot())).rejects.toThrow("GROOT_TS_SERVER_PATH does not exist");
  });

  test("vtsls not found names the engine and how to install", async () => {
    const p = createTsProvider({ logger: quiet, engine: "vtsls" });
    const err = await prepareFirst(p, newRoot()).catch((e: Error) => e);
    expect((err as Error).message).toContain("vtsls not found");
    expect((err as Error).message).toContain("@vtsls/language-server");
    expect((err as Error).message.split("\n")).toHaveLength(1);
  });

  test("ts-ls ignores a missing bundled package with a clear error", async () => {
    const p = createTsProvider({ logger: quiet, engine: "ts-ls" });
    await expect(
      prepareFirst(p, newRoot(), { resolvePackageDir: () => undefined }),
    ).rejects.toThrow("typescript-language-server not found");
  });
});

describe("TypeScript pick", () => {
  const ts = (root: string, over: Partial<Runtime> = {}) => {
    const c = ctxFor(root, over);
    return {
      ...c,
      run: async () => {
        const p = createTsProvider({ logger: quiet, serverPath: join(base, "x") });
        const [engine] = await p.engines(c.ctx);
        if (!engine) throw new Error("no engine");
        return engine.prepare(c.ctx);
      },
    };
  };
  const withBin = (root: string) => {
    put(join(base, "x"), "", 0o755);
    return root;
  };

  test("workspace TS 6 with tsserver.js is used", async () => {
    const root = withBin(newRoot());
    putTs(root, "6.0.3");
    const t = ts(root);
    const setup = await t.run();
    expect(setup.initializationOptions).toEqual({
      hostInfo: "groot",
      disableAutomaticTypingAcquisition: true,
      tsserver: { path: join(root, "node_modules/typescript/lib/tsserver.js") },
      preferences: { providePrefixAndSuffixTextForRename: true },
    });
    expect(t.logs.join("")).toContain("typescript 6.0.3 (workspace)");
  });

  test("workspace TS 7 with ts-ls uses bundled, one info line and no warning", async () => {
    const root = withBin(newRoot());
    putTs(root, "7.0.2", false);
    const t = ts(root);
    const setup = await t.run();
    const path = (setup.initializationOptions as { tsserver: { path: string } }).tsserver.path;
    expect(path).toContain("node_modules/typescript-6/lib/tsserver.js");
    expect(t.logs.filter((l) => l.includes("warn:"))).toHaveLength(0);
    expect(t.logs.join("")).toContain("typescript 7.0.2 (workspace) has no tsserver");
    expect(t.logs.join("")).toContain("(bundled)");
  });

  test("workspace TS 6 without tsserver.js falls back to bundled, no warning", async () => {
    const root = withBin(newRoot());
    putTs(root, "6.0.2", false);
    const t = ts(root);
    await t.run();
    expect(t.logs.filter((l) => l.includes("warn:"))).toHaveLength(0);
    expect(t.logs.join("")).toContain("(bundled)");
  });

  test("the TypeScript of a root, and the names of the engines", async () => {
    const bare = withBin(newRoot());
    const bundled = ts(bare);
    await bundled.run();
    expect(pickedTs(bundled.logs)).toMatch(/^\d+\.\d+\.\d+ \(bundled\)$/);
    const ws = withBin(newRoot());
    putTs(ws, "5.4.2");
    const own = ts(ws);
    await own.run();
    expect(pickedTs(own.logs)).toBe("5.4.2 (workspace)");
    const names = async (engine?: string) =>
      (await enginesFor(createTsProvider({ logger: quiet, engine }), newRoot())).map((e) => e.name);
    expect(await names()).toEqual(["tsgo", "typescript-language-server"]);
    expect(await names("ts-ls")).toEqual(["typescript-language-server"]);
    expect(await names("vtsls")).toEqual(["vtsls"]);
    expect(await names("tsgo")).toEqual(["tsgo", "typescript-language-server"]);
  });

  test("nested TS: found from the start file up to the root, source is the relative path", async () => {
    const root = withBin(newRoot());
    putTs(join(root, "app"), "6.0.1");
    put(join(root, "app/src/a.ts"));
    const c = ctxFor(root);
    const startFile = join(root, "app/src/a.ts");
    const p = createTsProvider({ logger: quiet, serverPath: join(base, "x") });
    const [engine] = await p.engines({ ...c.ctx, startFile });
    await engine?.prepare({ ...c.ctx, startFile });
    expect(pickedTs(c.logs)).toBe("6.0.1 (workspace app/node_modules/typescript)");
  });

  test("nested TS: a start file outside every package uses the only nested TS", async () => {
    const root = withBin(newRoot());
    putTs(join(root, "packages/app"), "6.0.1");
    const detail = async (startFile?: string) => {
      const c = ctxFor(root);
      const ctx = startFile ? { ...c.ctx, startFile } : c.ctx;
      const p = createTsProvider({ logger: quiet, serverPath: join(base, "x") });
      const [engine] = await p.engines(ctx);
      await engine?.prepare(ctx);
      return pickedTs(c.logs);
    };
    const nested = "6.0.1 (workspace packages/app/node_modules/typescript)";
    expect(await detail(join(root, "scripts/build.ts"))).toBe(nested);
    expect(await detail()).toBe(nested);
    // A start file outside the root: only the root and the folders below it are checked.
    const outside = join(newRoot(), "lib");
    putTs(outside, "4.9.5");
    expect(await detail(join(outside, "a.ts"))).toBe(nested);
    // Two nested installs and a start file in neither: no guess.
    putTs(join(root, "web"), "5.9.3");
    expect(await detail(join(root, "scripts/build.ts"))).toMatch(/\(bundled\)$/);
    expect(await detail(join(root, "web/a.ts"))).toBe(
      "5.9.3 (workspace web/node_modules/typescript)",
    );
  });

  test("nested TS: the closest one wins; a root TS is used for files outside the package", async () => {
    const root = withBin(newRoot());
    putTs(root, "5.4.2");
    putTs(join(root, "app"), "6.0.1");
    const detail = async (startFile: string) => {
      const c = ctxFor(root);
      const p = createTsProvider({ logger: quiet, serverPath: join(base, "x") });
      const [engine] = await p.engines({ ...c.ctx, startFile });
      await engine?.prepare({ ...c.ctx, startFile });
      return pickedTs(c.logs);
    };
    expect(await detail(join(root, "app/src/a.ts"))).toBe(
      "6.0.1 (workspace app/node_modules/typescript)",
    );
    expect(await detail(join(root, "other/b.ts"))).toBe("5.4.2 (workspace)");
  });

  test("nested TS 7 without tsserver: info line, bundled with ts-ls", async () => {
    const root = withBin(newRoot());
    putTs(join(root, "app"), "7.0.2", false);
    const c = ctxFor(root);
    const startFile = join(root, "app/a.ts");
    const p = createTsProvider({ logger: quiet, serverPath: join(base, "x") });
    const [engine] = await p.engines({ ...c.ctx, startFile });
    await engine?.prepare({ ...c.ctx, startFile });
    expect(pickedTs(c.logs)).toMatch(/\(bundled\)$/);
    expect(c.logs.join("")).toContain(
      "typescript 7.0.2 (workspace app/node_modules/typescript) has no tsserver",
    );
  });

  test("no workspace TS uses bundled", async () => {
    const root = withBin(newRoot());
    const setup = await ts(root).run();
    expect(JSON.stringify(setup.initializationOptions)).toContain("typescript-6/lib/tsserver.js");
  });

  test("ts-ls logs $/typescriptVersion and nothing else", async () => {
    const root = withBin(newRoot());
    const t = ts(root);
    const setup = await t.run();
    setup.onNotification?.("$/typescriptVersion", { version: "6.0.3", source: "bundled" });
    expect(t.logs.join("")).toContain("ts-ls reports typescript 6.0.3 (bundled)");
  });

  test("vtsls answers configuration with the chosen TypeScript", async () => {
    const root = newRoot();
    put(join(base, "vt"), "", 0o755);
    putTs(root, "6.0.3");
    const p = createTsProvider({ logger: quiet, engine: "vtsls", serverPath: join(base, "vt") });
    const setup = await prepareFirst(p, root);
    const tsdk = join(root, "node_modules/typescript/lib");
    expect(setup.initializationOptions).toBeUndefined();
    expect(setup.configuration("vtsls")).toEqual({
      autoUseWorkspaceTsdk: false,
      typescript: { globalTsdk: tsdk },
    });
    expect(setup.configuration("typescript")).toEqual({
      tsdk,
      preferences: { useAliasesForRenames: true },
      disableAutomaticTypeAcquisition: true,
    });
    expect(setup.configuration("typescript.tsdk")).toBe(tsdk);
    // The one request of vtsls, at its start.
    expect(setup.configuration("")).toMatchObject({
      typescript: { tsdk, disableAutomaticTypeAcquisition: true },
    });
    expect(setup.configuration("javascript")).toEqual({});
    expect(setup.configuration("unknown.section")).toBeNull();
  });
});

describe("tsgo engine", () => {
  /** A fake `typescript` package with `bin/tsc`, at `dir`. */
  function putTsPkg(dir: string, version: string): string {
    put(join(dir, "package.json"), JSON.stringify({ name: "typescript", version }));
    const bin = join(dir, "bin/tsc");
    put(bin, "", 0o755);
    return bin;
  }

  const prepareTsgo = async (root: string, over: Partial<Runtime> = {}, serverPath?: string) => {
    const c = ctxFor(root, over);
    const p = createTsProvider({ logger: quiet, engine: "tsgo", serverPath });
    const [engine] = await p.engines(c.ctx);
    if (!engine) throw new Error("no engine");
    return { setup: await engine.prepare(c.ctx), logs: c.logs };
  };

  test("nested TS 7 picks tsgo from that node_modules", async () => {
    const root = newRoot();
    const script = putTsPkg(join(root, "app/node_modules/typescript"), "7.0.2");
    const c = ctxFor(root);
    const ctx = { ...c.ctx, startFile: join(root, "app/src/a.ts") };
    const p = createTsProvider({ logger: quiet });
    const engines = await p.engines(ctx);
    expect(engines.map((e) => e.name)).toEqual(["tsgo", "typescript-language-server"]);
    const setup = await engines[0]?.prepare(ctx);
    expect(setup?.args).toEqual([script, "--lsp", "--stdio"]);
    expect(pickedTs(c.logs)).toBe("7.0.2 (workspace app/node_modules/typescript)");
    // Without the start file it is still the only TypeScript under the root.
    expect((await enginesFor(p, root)).map((e) => e.name)).toEqual([
      "tsgo",
      "typescript-language-server",
    ]);
  });

  test("workspace TS 7: tsc --lsp --stdio under the runtime, pull readiness", async () => {
    const root = newRoot();
    const script = putTsPkg(join(root, "node_modules/typescript"), "7.0.2");
    const { setup, logs } = await prepareTsgo(root);
    expect(setup.command).toBe(detectRuntime().execPath);
    expect(setup.args).toEqual([script, "--lsp", "--stdio"]);
    expect(setup.readiness).toBe("pull-diagnostics");
    expect(pickedTs(logs)).toBe("7.0.2 (workspace)");
    expect(setup.configuration("typescript")).toBeNull();
    expect(setup.pullDiagnostics).toBeUndefined();
  });

  test("native binary of the platform package is started directly (pnpm layout)", async () => {
    const root = newRoot();
    // node_modules/.pnpm/typescript@7.0.2/node_modules/{typescript, @typescript/typescript-<os>-<cpu>}
    const store = join(root, "node_modules/.pnpm/typescript@7.0.2/node_modules");
    putTsPkg(join(store, "typescript"), "7.0.2");
    const { platform, arch } = detectRuntime();
    const native = join(store, `@typescript/typescript-${platform}-${arch}/lib/tsc`);
    put(native, "", 0o755);
    symlinkSync(join(store, "typescript"), join(root, "node_modules/typescript"));
    const { setup, logs } = await prepareTsgo(root);
    expect(setup.command).toBe(native);
    expect(setup.args).toEqual(["--lsp", "--stdio"]);
    expect(pickedTs(logs)).toBe("7.0.2 (workspace)");
  });

  test("PATH tsc of TS 7 is used, through its realpath package", async () => {
    const root = newRoot();
    putTs(root, "6.0.3");
    const bin = putTsPkg(join(base, "global7/typescript"), "7.1.0");
    const { setup, logs } = await prepareTsgo(root, { which: async () => bin });
    // No platform package next to it: the script runs under groot's runtime (no `node` needed).
    expect(setup.command).toBe(detectRuntime().execPath);
    expect(setup.args).toEqual([bin, "--lsp", "--stdio"]);
    expect(pickedTs(logs)).toBe("7.1.0 (PATH)");
  });

  test("PATH tsc of TS 6 is skipped: the bundled TypeScript 7 runs", async () => {
    const root = newRoot();
    putTs(root, "6.0.3");
    const bin = putTsPkg(join(base, "global6/typescript"), "6.0.3");
    const { setup, logs } = await prepareTsgo(root, { which: async () => bin });
    const { platform, arch } = detectRuntime();
    expect(setup.command).toContain(`@typescript/typescript-${platform}-${arch}/lib/tsc`);
    expect(setup.args).toEqual(["--lsp", "--stdio"]);
    expect(pickedTs(logs)).toMatch(/^7\.\d+\.\d+ \(bundled\)$/);
  });

  test("no TypeScript 7 anywhere: not found, one line", async () => {
    const root = newRoot();
    putTs(root, "6.0.3");
    const bin = putTsPkg(join(base, "global6b/typescript"), "6.0.3");
    const err = await prepareTsgo(root, {
      which: async () => bin,
      resolvePackageDir: () => undefined,
    }).catch((e: Error) => e);
    expect((err as Error).message).toContain("tsc of TypeScript 7 not found");
    expect((err as Error).message.split("\n")).toHaveLength(1);
  });

  test("override wins; unknown version shows ?", async () => {
    const root = newRoot();
    putTsPkg(join(root, "node_modules/typescript"), "7.0.2");
    const override = join(base, "some-tsc");
    put(override, "", 0o755);
    const { setup, logs } = await prepareTsgo(root, {}, override);
    expect(setup.command).toBe(override);
    expect(pickedTs(logs)).toBe("? (override)");
  });
});

describe("TS diagnostics engines (tsgo on a TS 6 workspace)", () => {
  const p = createTsProvider({ logger: quiet });
  const ids = async (root: string, serving: string) =>
    (await p.diagnosticsEngines?.(ctxFor(root).ctx, serving))?.map((e) => e.id);

  test("ts-ls answers diagnostics when tsgo serves a root below TS 7 or with no TypeScript", async () => {
    const ts6 = newRoot();
    putTs(ts6, "6.0.3");
    expect(await ids(ts6, "tsgo")).toEqual(["ts-ls"]);
    expect(await ids(newRoot(), "tsgo")).toEqual(["ts-ls"]);
  });

  test("no second server on a TS 7 root or when ts-ls serves", async () => {
    const ts7 = newRoot();
    putTs(ts7, "7.0.2", false);
    expect(await ids(ts7, "tsgo")).toBeUndefined();
    const ts6 = newRoot();
    putTs(ts6, "6.0.3");
    expect(await ids(ts6, "ts-ls")).toBeUndefined();
  });
});

describe("tsgo config guard", () => {
  const push = (uri: string, codes: number[]) => ({
    uri,
    diagnostics: codes.map((code) => ({ code, message: `Option removed (${code}).\n  more` })),
  });

  test("a removed option in a project config is a reason; others are not", () => {
    const g = configGuard(ctxFor(newRoot()).ctx);
    const pd = "textDocument/publishDiagnostics";
    expect(g.notice(pd, push("file:///r/tsconfig.json", []))).toBeUndefined();
    expect(g.notice(pd, push("file:///r/src/a.ts", [5102]))).toBeUndefined();
    expect(g.notice("$/progress", push("file:///r/tsconfig.json", [5102]))).toBeUndefined();
    expect(g.notice(pd, push("file:///r/tsconfig.json", [2307]))).toBeUndefined();
    expect(g.notice(pd, push("file:///r/pkg/tsconfig.build.json", [5108]))).toBe(
      "tsconfig.build.json: TS5108 Option removed (5108).",
    );
  });

  const startCheck = async (codes: number[] | undefined) => {
    const root = newRoot();
    const file = join(root, "src/a.ts");
    put(file, "export const a = 1;\n");
    const g = configGuard(ctxFor(root).ctx);
    const sent: string[] = [];
    const t0 = performance.now();
    const reason = await g.checkStart({
      startFile: file,
      signal: new AbortController().signal,
      notify: (m) => void sent.push(m),
      request: async (m) => {
        sent.push(m);
        if (codes) {
          setTimeout(
            () =>
              g.notice(
                "textDocument/publishDiagnostics",
                push(`file://${root}/tsconfig.json`, codes),
              ),
            20,
          );
        }
        return { items: [] };
      },
    });
    return { reason, sent, ms: performance.now() - t0 };
  };

  test("start check: opens the start file, waits for the config push, closes it", async () => {
    const ok = await startCheck([]);
    expect(ok.reason).toBeUndefined();
    expect(ok.sent).toEqual([
      "textDocument/didOpen",
      "textDocument/diagnostic",
      "textDocument/didClose",
    ]);
    expect(ok.ms).toBeLessThan(CONFIG_WAIT_MS);
    const bad = await startCheck([5102]);
    expect(bad.reason).toBe("tsconfig.json: TS5102 Option removed (5102).");
  });

  test("start check: no config push ends after the short wait", async () => {
    const none = await startCheck(undefined);
    expect(none.reason).toBeUndefined();
    expect(none.ms).toBeGreaterThanOrEqual(CONFIG_WAIT_MS - 5);
  });

  test("start check: an abort (the start went on) closes the file at once, never later", async () => {
    const root = newRoot();
    const file = join(root, "src/a.ts");
    put(file, "export const a = 1;\n");
    const g = configGuard(ctxFor(root).ctx);
    const sent: string[] = [];
    let answer: (v: unknown) => void = () => {};
    const done = new AbortController();
    const check = g.checkStart({
      startFile: file,
      signal: done.signal,
      notify: (m) => void sent.push(m),
      request: (m) => {
        sent.push(m);
        return new Promise((r) => {
          answer = r;
        });
      },
    });
    await waitFor(() => sent.length === 2, 3000, "the pull");
    done.abort();
    expect(sent).toEqual([
      "textDocument/didOpen",
      "textDocument/diagnostic",
      "textDocument/didClose",
    ]);
    // The pull answers late: no second close (groot may have opened the file by now).
    answer({ items: [] });
    await check;
    expect(sent.filter((m) => m === "textDocument/didClose")).toHaveLength(1);
  });
});
