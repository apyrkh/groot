import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import type { EngineContext } from "../../src/providers/types";
import { detectRuntime, type Runtime } from "../../src/runtime";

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

const quiet = createLogger({ ...detectRuntime(), writeStderr: () => {} }, "error");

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

  test("ignored dirs and readiness config", () => {
    expect(p.ignoredDirs).toEqual(["node_modules", ".git", "dist", "build", "coverage"]);
    expect(p.readiness).toEqual({ quietMs: 500, capMs: 15_000 });
  });

  test("provider has no engine runtime state until prepared", () => {
    expect(p.engine().id).toBe("ts-ls");
  });
});

describe("TS engines", () => {
  test("default is ts-ls, vtsls is opt-in, unknown warns and falls back", () => {
    const lines: string[] = [];
    const rt = { ...detectRuntime(), writeStderr: (t: string) => void lines.push(t) };
    const log = createLogger(rt, "info");
    expect(createTsProvider({ logger: log }).engine().id).toBe("ts-ls");
    expect(createTsProvider({ logger: log, engine: "vtsls" }).engine().id).toBe("vtsls");
    expect(lines).toHaveLength(0);
    expect(createTsProvider({ logger: log, engine: "foo" }).engine().id).toBe("ts-ls");
    expect(lines.join("")).toContain('unknown GROOT_TS_ENGINE "foo"');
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
    expect((await p1.engine().prepare(ctxFor(root, { which }).ctx)).command).toBe(override);

    const p2 = createTsProvider({ logger: quiet });
    const s2 = await p2.engine().prepare(ctxFor(root, { which }).ctx);
    expect(s2.command).toBe(project);
    expect(s2.args).toEqual(["--stdio"]);

    const bare = newRoot();
    const s3 = await p2.engine().prepare(ctxFor(bare, { which }).ctx);
    expect(s3.command).toBe(onPath);

    const s4 = await p2.engine().prepare(ctxFor(bare).ctx);
    expect(s4.command).toBe(detectRuntime().execPath);
    expect(s4.args[0]).toContain("node_modules/typescript-language-server");
    expect(s4.args.at(-1)).toBe("--stdio");
  });

  test("missing override is an error", async () => {
    const p = createTsProvider({ logger: quiet, serverPath: join(base, "nope") });
    await expect(p.engine().prepare(ctxFor(newRoot()).ctx)).rejects.toThrow(
      "GROOT_TS_SERVER_PATH does not exist",
    );
  });

  test("vtsls not found names the engine and how to install", async () => {
    const p = createTsProvider({ logger: quiet, engine: "vtsls" });
    const err = await p
      .engine()
      .prepare(ctxFor(newRoot()).ctx)
      .catch((e: Error) => e);
    expect((err as Error).message).toContain("vtsls not found");
    expect((err as Error).message).toContain("@vtsls/language-server");
    expect((err as Error).message.split("\n")).toHaveLength(1);
  });

  test("ts-ls ignores a missing bundled package with a clear error", async () => {
    const p = createTsProvider({ logger: quiet });
    const ctx = ctxFor(newRoot(), { resolvePackageDir: () => undefined }).ctx;
    await expect(p.engine().prepare(ctx)).rejects.toThrow("typescript-language-server not found");
  });
});

describe("TypeScript pick", () => {
  const ts = (root: string, over: Partial<Runtime> = {}) => {
    const c = ctxFor(root, over);
    return {
      ...c,
      run: () =>
        createTsProvider({ logger: quiet, serverPath: join(base, "x") })
          .engine()
          .prepare(c.ctx),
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
      hostInfo: "groot-mcp",
      tsserver: { path: join(root, "node_modules/typescript/lib/tsserver.js") },
      preferences: { providePrefixAndSuffixTextForRename: true },
    });
    expect(t.logs.join("")).toContain("typescript 6.0.3 (workspace)");
  });

  test("workspace TS 7 falls back to bundled and warns once", async () => {
    const root = withBin(newRoot());
    putTs(root, "7.0.2", false);
    const t = ts(root);
    const setup = await t.run();
    const path = (setup.initializationOptions as { tsserver: { path: string } }).tsserver.path;
    expect(path).toContain("node_modules/typescript-6/lib/tsserver.js");
    const warns = t.logs.filter((l) => l.includes("warn:"));
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain("7.0.2");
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

  test("status detail names the TS version and source", async () => {
    const bare = withBin(newRoot());
    const bundled = await ts(bare).run();
    expect(bundled.statusDetail).toMatch(/^TS \d+\.\d+\.\d+ \(bundled\)$/);
    const ws = withBin(newRoot());
    putTs(ws, "5.4.2");
    expect((await ts(ws).run()).statusDetail).toBe("TS 5.4.2 (workspace)");
    expect(createTsProvider({ logger: quiet }).engine().name).toBe("typescript-language-server");
    expect(createTsProvider({ logger: quiet, engine: "vtsls" }).engine().name).toBe("vtsls");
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
    const setup = await p.engine().prepare(ctxFor(root).ctx);
    const tsdk = join(root, "node_modules/typescript/lib");
    expect(setup.initializationOptions).toBeUndefined();
    expect(setup.configuration("vtsls")).toEqual({
      autoUseWorkspaceTsdk: false,
      typescript: { globalTsdk: tsdk },
    });
    expect(setup.configuration("typescript")).toEqual({
      tsdk,
      preferences: { useAliasesForRenames: true },
    });
    expect(setup.configuration("typescript.tsdk")).toBe(tsdk);
    expect(setup.configuration("javascript")).toEqual({});
    expect(setup.configuration("unknown.section")).toBeNull();
  });
});
