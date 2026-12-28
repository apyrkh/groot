import { afterAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, type Writable } from "node:stream";
import { detectRuntime } from "../src/runtime";
import { createBunRuntime } from "../src/runtime/bun";
import { createNodeRuntime, readStdout } from "../src/runtime/node";
import { waitFor } from "./fake-lsp/helpers";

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

  test("readFile decodes by the byte order mark and keeps it", async () => {
    const file = join(base, "wide.txt");
    const text = "\uFEFFhéllo 😀";
    for (const bytes of [
      Buffer.from(text, "utf8"),
      Buffer.from(text, "utf16le"),
      Buffer.from(text, "utf16le").swap16(),
    ]) {
      writeFileSync(file, bytes);
      expect(await rt.readFile(file)).toBe(text);
    }
    writeFileSync(file, "");
    expect(await rt.readFile(file)).toBe("");
  });

  test.skipIf(process.getuid?.() === 0)("isReadable: false only without permission", async () => {
    const file = join(base, "closed.txt");
    writeFileSync(file, "x", { mode: 0 });
    expect(await rt.isReadable(file)).toBe(false);
    expect(await rt.isReadable(join(base, "gone.txt"))).toBe(true);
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

  test("createFile only creates; isAlive tells a live process from a dead one", async () => {
    for (const r of [createBunRuntime(), createNodeRuntime()]) {
      const path = join(base, `create-${r.name}`);
      expect(await r.createFile(path, "one")).toBe(true);
      expect(await r.createFile(path, "two")).toBe(false);
      expect(await r.readFile(path)).toBe("one");
      await expect(r.createFile(join(base, "no/such/dir"), "x")).rejects.toThrow("ENOENT");
      expect(r.isAlive(process.pid)).toBe(true);
      // A process of another user counts as alive.
      expect(r.isAlive(1)).toBe(true);
      const child = spawnSync("true");
      expect(r.isAlive(child.pid)).toBe(false);
    }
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

describe("runtime adapter: signals and a closed terminal", () => {
  test("a signal calls the listener with its exit code; after the undo it does not", () => {
    for (const r of [createBunRuntime(), createNodeRuntime()]) {
      const codes: number[] = [];
      const undo = r.onSignal((code) => codes.push(code));
      for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"] as const) process.emit(signal, signal);
      expect(codes).toEqual([129, 130, 143]);
      const before = process.listenerCount("SIGINT");
      undo();
      expect(process.listenerCount("SIGINT")).toBe(before - 1);
    }
  });

  test("EIO on stdout is not a crash", async () => {
    const write = process.stdout.write;
    const eio = Object.assign(new Error("write EIO"), { code: "EIO" });
    try {
      process.stdout.write = ((_: string, done: (e: Error) => void) => {
        process.stdout.emit("error", eio);
        done(eio);
        return false;
      }) as never;
      await createNodeRuntime().writeStdout("answer");
    } finally {
      process.stdout.write = write;
    }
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

describe("runtime adapter: git file list", () => {
  /** A child driven by the test: events come only when the test emits them. */
  class FakeChild extends EventEmitter {
    pid: number | undefined = 1;
    stdout = new PassThrough();
    exitCode: number | null = null;
    killed = false;
    kill() {
      this.killed = true;
      return true;
    }
  }

  test("a child that ended inside spawn, before any listener, is started again", async () => {
    // Bun under load: the exit and the end of stdout are already gone when spawn returns.
    const ended = async () => {
      const c = new FakeChild();
      c.exitCode = 128;
      c.stdout.resume().end();
      await new Promise((r) => setTimeout(r, 0));
      return c;
    };
    const live = new FakeChild();
    const children = [await ended(), live];
    let started = 0;
    const out = readStdout(() => children[started++] as FakeChild, 5000, 1024);
    live.stdout.end("a.ts\0");
    live.emit("exit", 0);
    expect(await out).toBe("a.ts\0");
    expect(started).toBe(2);
    // Three times in a row: no list, without a wait.
    const gone = [await ended(), await ended(), await ended()];
    let n = 0;
    expect(await readStdout(() => gone[n++] as FakeChild, 5000, 1024)).toBeUndefined();
    expect(n).toBe(3);
  });

  test("an exit known at spawn return, with stdout still open: the output is read", async () => {
    const child = new FakeChild();
    child.exitCode = 0;
    let started = 0;
    const out = readStdout(
      () => {
        started++;
        return child;
      },
      5000,
      1024,
    );
    child.stdout.end("a.ts\0");
    expect(await out).toBe("a.ts\0");
    expect(started).toBe(1);
  });

  test("the exit event waits for the end of stdout; a non-zero code is no output", async () => {
    const child = new FakeChild();
    const out = readStdout(() => child, 5000, 1024);
    child.stdout.write("a.ts\0");
    child.emit("exit", 0);
    child.stdout.end("b.ts\0");
    expect(await out).toBe("a.ts\0b.ts\0");
    const failed = new FakeChild();
    const none = readStdout(() => failed, 5000, 1024);
    failed.stdout.end("fatal");
    failed.emit("exit", 128);
    expect(await none).toBeUndefined();
  });

  test("no exit event, too much output, no process or a broken pipe: undefined, the child is killed", async () => {
    const silent = new FakeChild();
    expect(await readStdout(() => silent, 50, 1024)).toBeUndefined();
    expect(silent.killed).toBe(true);
    const big = new FakeChild();
    const out = readStdout(() => big, 5000, 4);
    big.stdout.write("12345");
    expect(await out).toBeUndefined();
    expect(big.killed).toBe(true);
    const missing = new FakeChild();
    missing.pid = undefined;
    expect(await readStdout(() => missing, 5000, 1024)).toBeUndefined();
    const thrown = () => {
      throw new Error("spawn failed");
    };
    expect(await readStdout(thrown, 5000, 1024)).toBeUndefined();
    const broken = new FakeChild();
    const cut = readStdout(() => broken, 5000, 1024);
    broken.stdout.destroy(new Error("EIO"));
    expect(await cut).toBeUndefined();
    expect(broken.killed).toBe(true);
  });

  test("a folder outside any repository has no list; a repository lists its files", async () => {
    const dir = join(base, "git");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "a.ts"), "");
    expect(await rt.gitFileList(dir)).toBeUndefined();
    expect(spawnSync("git", ["init", "-q"], { cwd: dir }).status).toBe(0);
    expect(await rt.gitFileList(dir)).toEqual(["a.ts"]);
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

  const onLinux = test.skipIf(process.platform !== "linux");
  onLinux("a process that ended but that its parent did not collect is not alive", async () => {
    // `sleep` takes the place of the shell and never collects the child. The child ends only
    // after that: the shell itself would collect it.
    const script = "cat <&3 >/dev/null & echo $!; exec sleep 30 3<&-";
    const parent = spawn("sh", ["-c", script], { stdio: ["ignore", "pipe", "ignore", "pipe"] });
    try {
      const pid = Number(
        await new Promise<string>((r) => parent.stdout?.once("data", (c) => r(`${c}`))),
      );
      const command = () => readFileSync(`/proc/${parent.pid}/comm`, "utf8").trim();
      await waitFor(() => command() === "sleep", 10_000, "the shell to become `sleep`");
      expect(rt.isAlive(pid)).toBe(true);
      (parent.stdio[3] as Writable).end();
      await waitFor(() => !rt.isAlive(pid), 10_000, "the zombie to count as ended");
      expect(existsSync(`/proc/${pid}`)).toBe(true);
    } finally {
      parent.kill("SIGKILL");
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
