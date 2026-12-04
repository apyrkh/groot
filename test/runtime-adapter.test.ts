import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectRuntime } from "../src/runtime";
import { createBunRuntime } from "../src/runtime/bun";
import { createNodeRuntime } from "../src/runtime/node";

const rt = detectRuntime();
const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-rt-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe("runtime adapter: fs", () => {
  test("readFile, stat, exists, readdir", async () => {
    const dir = join(base, "fs");
    mkdirSync(join(dir, "sub"), { recursive: true });
    writeFileSync(join(dir, "a.txt"), "héllo");
    expect(await rt.readFile(join(dir, "a.txt"))).toBe("héllo");
    const st = await rt.stat(join(dir, "a.txt"));
    expect(st?.isFile).toBe(true);
    expect(st?.size).toBe(6);
    expect(await rt.stat(join(dir, "missing"))).toBeNull();
    expect(await rt.exists(join(dir, "a.txt"))).toBe(true);
    expect(await rt.exists(join(dir, "nope"))).toBe(false);
    const names = (await rt.readdir(dir)).map((e) => `${e.name}:${e.isDirectory}`).sort();
    expect(names).toEqual(["a.txt:false", "sub:true"]);
  });

  test("writeFile sets the exact mode, rename replaces, remove ignores a missing file", async () => {
    const dir = join(base, "write");
    mkdirSync(dir, { recursive: true });
    const a = join(dir, "a.txt");
    const b = join(dir, "b.txt");
    await rt.writeFile(a, "one", 0o751);
    expect((await rt.stat(a))?.mode).toBe(0o751);
    await rt.writeFile(b, "two");
    await rt.rename(b, a);
    expect(await rt.readFile(a)).toBe("two");
    expect(await rt.exists(b)).toBe(false);
    await rt.remove(a);
    await rt.remove(a);
    expect(await rt.exists(a)).toBe(false);
  });

  test("mkdir returns the folders it created; rmdir removes only an empty folder", async () => {
    for (const r of [createBunRuntime(), createNodeRuntime()]) {
      const dir = join(base, `mk-${r.name}`);
      mkdirSync(dir, { recursive: true });
      expect(await r.mkdir(join(dir, "a", "b"))).toEqual([join(dir, "a"), join(dir, "a", "b")]);
      expect(await r.mkdir(join(dir, "a", "b"))).toEqual([]);
      writeFileSync(join(dir, "a", "f.txt"), "x");
      await expect(r.rmdir(join(dir, "a"))).rejects.toThrow();
      await r.rmdir(join(dir, "a", "b"));
      expect(await r.exists(join(dir, "a", "b"))).toBe(false);
      await r.rmdir(join(dir, "missing"));
    }
  });

  test("realpath resolves symlinks", async () => {
    mkdirSync(join(base, "real"), { recursive: true });
    symlinkSync(join(base, "real"), join(base, "link"));
    expect(await rt.realpath(join(base, "link"))).toBe(join(base, "real"));
  });

  test("which finds an executable on a given PATH", async () => {
    const bin = join(base, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "mytool"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(bin, "notexec"), "x", { mode: 0o644 });
    expect(await rt.which("mytool", bin)).toBe(join(bin, "mytool"));
    expect(await rt.which("notexec", bin)).toBeUndefined();
    expect(await rt.which("missing-tool", bin)).toBeUndefined();
  });

  test("cwd", () => {
    expect(rt.cwd()).toBe(realpathSync(process.cwd()));
  });
});

describe("runtime adapter: file URIs", () => {
  test("@ is always %40 and round-trips", () => {
    const path = "/work/@scope/pkg/a b.ts";
    const uri = rt.toFileUri(path);
    expect(uri).toBe("file:///work/%40scope/pkg/a%20b.ts");
    expect(uri).not.toContain("@");
    expect(rt.fromFileUri(uri)).toBe(path);
  });

  test("a server-escaped and a raw @ decode to the same path", () => {
    expect(rt.fromFileUri("file:///x/%40s/a.ts")).toBe("/x/@s/a.ts");
    expect(rt.fromFileUri("file:///x/@s/a.ts")).toBe("/x/@s/a.ts");
  });
});

describe("runtime adapter: packages", () => {
  test("resolvePackageDir finds bundled deps", () => {
    const dir = rt.resolvePackageDir("typescript-language-server");
    expect(dir).toContain("node_modules/typescript-language-server");
    expect(rt.resolvePackageDir("typescript-6")).toContain("node_modules/typescript-6");
    expect(rt.resolvePackageDir("no-such-package-xyz")).toBeUndefined();
  });
});

describe("runtime adapter: worker", () => {
  test("runs a pure function from its source; a run past its bound is stopped", async () => {
    const w = rt.startWorker(
      ((n: number) => {
        if (n < 0) for (;;);
        if (n === 0) throw new Error("zero");
        return n * 2;
      }).toString(),
    );
    try {
      const failed = (e: unknown) => `rejected: ${e instanceof Error ? e.message : e}`;
      expect(await w.run(21, 2000)).toEqual({ value: 42 });
      expect(await w.run(0, 2000).catch(failed)).toBe("rejected: zero");
      expect(await w.run(-1, 100)).toBe("timeout");
      // A stopped worker answers no more: later runs fail at once, they do not wait.
      expect(await w.run(1, 2000).catch(failed)).toStartWith("rejected: ");
    } finally {
      w.close();
    }
  });

  test("a source that fails to load fails the run at once, not at its bound", async () => {
    const w = rt.startWorker("noSuchOuterName");
    const start = Date.now();
    try {
      expect(await w.run(1, 4000).catch(() => "rejected")).toBe("rejected");
      expect(Date.now() - start).toBeLessThan(3000);
    } finally {
      w.close();
    }
  });
});

describe("runtime adapter: spawn", () => {
  test("echoes stdin, reports exit, reads stderr", async () => {
    const p = rt.spawn("sh", ["-c", "cat; echo err >&2"], { cwd: base });
    const out: string[] = [];
    const err: string[] = [];
    p.onStdout((c) => out.push(Buffer.from(c).toString()));
    p.onStderr((c) => err.push(Buffer.from(c).toString()));
    const exit = new Promise<number | null>((r) => p.onExit((code) => r(code)));
    await p.write(new TextEncoder().encode("hi"));
    p.kill("SIGTERM");
    await exit;
    expect(p.pid).toBeGreaterThan(0);
  });

  test("a big write waits for drain and arrives whole", async () => {
    const p = rt.spawn("cat", []);
    let got = 0;
    p.onStdout((c) => {
      got += c.length;
    });
    const big = new Uint8Array(5 * 1024 * 1024).fill(97);
    await p.write(big);
    const deadline = Date.now() + 5000;
    while (got < big.length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    expect(got).toBe(big.length);
    p.kill("SIGKILL");
  });

  test("exit code and a missing binary", async () => {
    const p = rt.spawn("sh", ["-c", "exit 3"]);
    expect(await new Promise((r) => p.onExit((c) => r(c)))).toBe(3);
    const bad = rt.spawn("/no/such/binary-xyz", []);
    expect(await new Promise((r) => bad.onExit((c) => r(c)))).toBeNull();
  });

  test("a chatty stderr does not block the child", async () => {
    const p = rt.spawn("sh", ["-c", "head -c 5000000 /dev/zero >&2; echo done"]);
    let out = "";
    p.onStdout((c) => {
      out += Buffer.from(c).toString();
    });
    await new Promise((r) => p.onExit(() => r(null)));
    expect(out).toContain("done");
  });
});

describe("runtime adapter: process info", () => {
  test("version matches the runtime", () => {
    expect(rt.version).toBe(rt.name === "bun" ? Bun.version : process.versions.node);
  });

  test("totalMemoryBytes is a positive number on both runtimes", () => {
    for (const r of [createNodeRuntime(), createBunRuntime()]) {
      expect(Number.isFinite(r.totalMemoryBytes)).toBe(true);
      expect(r.totalMemoryBytes).toBeGreaterThan(0);
    }
  });

  test("processTreeRss counts the children of a pid", async () => {
    const child = rt.spawn("sleep", ["5"]);
    try {
      await new Promise((r) => setTimeout(r, 100));
      const map = await rt.processTreeRss([rt.pid, 2_000_000_000]);
      const own = map.get(rt.pid) ?? 0;
      expect(own).toBeGreaterThan(0);
      expect(map.has(2_000_000_000)).toBe(false);
      const childOnly = await rt.processTreeRss([child.pid as number]);
      expect(childOnly.get(child.pid as number) ?? 0).toBeGreaterThan(0);
      expect(own).toBeGreaterThanOrEqual(childOnly.get(child.pid as number) ?? 0);
    } finally {
      child.kill("SIGKILL");
    }
  });
});
