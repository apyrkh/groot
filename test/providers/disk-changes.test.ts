import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createLogger } from "../../src/logger";
import { diskChangeNotifier } from "../../src/providers/disk-changes";
import { JAVA_SCAN } from "../../src/providers/java/engine";
import { TSGO_SCAN } from "../../src/providers/ts/engines";
import type { DiagnosticsPullInput, EngineContext } from "../../src/providers/types";
import { detectRuntime, type Runtime } from "../../src/runtime";

const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-disk-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let n = 0;

function put(path: string, text = "x"): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** Sets an mtime well before the first-scan window. */
function age(path: string): void {
  const old = new Date(Date.now() - 60_000);
  utimesSync(path, old, old);
}

function setup(over: Partial<Runtime> = {}) {
  const root = join(base, `r${n++}`);
  mkdirSync(root);
  const runtime: Runtime = { ...detectRuntime(), writeStderr: () => {}, ...over };
  const ctx: EngineContext = { root, runtime, logger: createLogger(runtime, "error") };
  const sent: { uri: string; type: number }[][] = [];
  const open = new Set<string>();
  const input: DiagnosticsPullInput = {
    request: async () => null,
    notify: (method, params) => {
      expect(method).toBe("workspace/didChangeWatchedFiles");
      sent.push((params as { changes: { uri: string; type: number }[] }).changes);
    },
    path: join(root, "a.ts"),
    uri: "",
    isOpen: (p) => open.has(p),
  };
  const check = diskChangeNotifier(ctx, TSGO_SCAN);
  const uri = (rel: string) => runtime.toFileUri(join(root, rel));
  return { root, ctx, input, check: () => check(input), sent, open, uri };
}

describe("disk change notifier", () => {
  test("first scan sends only recent files, not open ones, not ignored dirs or other types", async () => {
    const t = setup();
    put(join(t.root, "old.ts"));
    age(join(t.root, "old.ts"));
    put(join(t.root, "src/new.ts"));
    put(join(t.root, "open.ts"));
    put(join(t.root, "tsconfig.json"));
    put(join(t.root, "notes.md"));
    put(join(t.root, "node_modules/x/index.d.ts"));
    put(join(t.root, "dist/out.js"));
    put(join(t.root, ".cache/x.ts"));
    t.open.add(join(t.root, "open.ts"));
    expect(await t.check()).toBe(false);
    expect(t.sent).toHaveLength(1);
    const uris = (t.sent[0] ?? []).map((c) => c.uri).sort();
    expect(uris).toEqual([t.uri("src/new.ts"), t.uri("tsconfig.json")].sort());
    expect(t.sent[0]?.every((c) => c.type === 2)).toBe(true);
  });

  test("later scans send what changed, was created or deleted since the last one", async () => {
    const t = setup();
    for (const f of ["a.ts", "b.ts", "c.ts"]) {
      put(join(t.root, f));
      age(join(t.root, f));
    }
    expect(await t.check()).toBe(false);
    expect(t.sent).toHaveLength(0);
    expect(await t.check()).toBe(false);
    expect(t.sent).toHaveLength(0);

    put(join(t.root, "a.ts"), "y"); // same size, new mtime
    put(join(t.root, "d.ts"));
    unlinkSync(join(t.root, "c.ts"));
    expect(await t.check()).toBe(false);
    const got = (t.sent[0] ?? []).map((c) => `${c.type} ${c.uri}`).sort();
    expect(got).toEqual([`2 ${t.uri("a.ts")}`, `1 ${t.uri("d.ts")}`, `3 ${t.uri("c.ts")}`].sort());
  });

  test("overlapping calls share one scan", async () => {
    let reads = 0;
    const real = detectRuntime();
    const t = setup({
      readdir: (p) => {
        reads++;
        return real.readdir(p);
      },
    });
    put(join(t.root, "a.ts"));
    await Promise.all([t.check(), t.check(), t.check()]);
    expect(reads).toBe(1);
    expect(t.sent).toHaveLength(1);
  });

  test("a folder named build is skipped only beside a build file", async () => {
    const t = setup();
    const check = diskChangeNotifier(t.ctx, { ...JAVA_SCAN, minIntervalMs: 0 });
    put(join(t.root, "pom.xml"));
    put(join(t.root, "build/Gen.java"));
    put(join(t.root, "src/main/java/com/acme/build/Foo.java"));
    await check(t.input);
    const uris = (t.sent[0] ?? []).map((c) => c.uri);
    expect(uris).toContain(t.uri("src/main/java/com/acme/build/Foo.java"));
    expect(uris).not.toContain(t.uri("build/Gen.java"));
  });

  test("a folder named build is also skipped beside a src folder", async () => {
    const t = setup();
    const check = diskChangeNotifier(t.ctx, { ...JAVA_SCAN, minIntervalMs: 0 });
    put(join(t.root, "core/src/main/java/acme/build/Foo.java"));
    put(join(t.root, "core/build/generated/G.java"));
    await check(t.input);
    const uris = (t.sent[0] ?? []).map((c) => c.uri);
    expect(uris).toContain(t.uri("core/src/main/java/acme/build/Foo.java"));
    expect(uris).not.toContain(t.uri("core/build/generated/G.java"));
  });

  test("over the file cap: may lag, nothing sent", async () => {
    const many = Array.from({ length: TSGO_SCAN.maxFiles + 1 }, (_, i) => ({
      name: `f${i}.ts`,
      isFile: true,
      isDirectory: false,
    }));
    const t = setup({ readdir: async () => many });
    expect(await t.check()).toBe(true);
    expect(t.sent).toHaveLength(0);
  });

  test("minIntervalMs: a scan soon after the last one is skipped, a later one runs", async () => {
    let reads = 0;
    let time = 1000;
    const real = detectRuntime();
    const root = join(base, `r${n++}`);
    mkdirSync(root);
    const runtime: Runtime = {
      ...real,
      writeStderr: () => {},
      readdir: (p) => {
        reads++;
        return real.readdir(p);
      },
    };
    const check = diskChangeNotifier(
      { root, runtime, logger: createLogger(runtime, "error") },
      { ...TSGO_SCAN, minIntervalMs: 2000, now: () => time },
    );
    const sent: unknown[] = [];
    const input = { notify: (_m: string, p: unknown) => void sent.push(p), isOpen: () => false };
    await check(input);
    expect(reads).toBe(1);
    put(join(root, "a.ts"));
    time += 1999;
    await check(input);
    expect(reads).toBe(1);
    expect(sent).toHaveLength(0);
    time += 1;
    await check(input);
    expect(reads).toBe(2);
    expect(sent).toHaveLength(1);
  });
});
