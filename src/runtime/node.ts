import { spawn as cpSpawn } from "node:child_process";
import { Console } from "node:console";
import { constants, readFileSync, statSync } from "node:fs";
import {
  access,
  chmod,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { totalmem } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { parsePs, treeRss } from "./ps";
import type { PureWorker, Runtime, SpawnedProcess, StderrConsole } from "./types";

function startWorker(fnSource: string): PureWorker {
  const worker = new Worker(
    `const { parentPort } = require("node:worker_threads");
const fn = (${fnSource});
parentPort.on("message", (input) => {
  let out;
  try { out = { value: fn(input) }; } catch (e) { out = { error: String((e && e.message) || e) }; }
  parentPort.postMessage(out);
});`,
    { eval: true },
  );
  // The worker never keeps the process alive; a pending `run` does, through its timer.
  worker.unref();
  let settle: ((out: { value: unknown } | { error: string }) => void) | undefined;
  /** Why the worker is gone (a load error, an exit); every later run fails with it. */
  let dead: string | undefined;
  const done = (out: { value: unknown } | { error: string }) => {
    const s = settle;
    settle = undefined;
    s?.(out);
  };
  worker.on("message", done);
  worker.on("error", (e) => {
    dead ??= e.message;
    done({ error: e.message });
  });
  worker.on("exit", (code) => {
    dead ??= `the worker exited (code ${code})`;
    done({ error: dead });
  });
  return {
    run: (input, timeoutMs) =>
      new Promise((resolve, reject) => {
        if (dead !== undefined) return reject(new Error(dead));
        const timer = setTimeout(() => {
          settle = undefined;
          dead = "stopped after a timeout";
          void worker.terminate();
          resolve("timeout");
        }, timeoutMs);
        settle = (out) => {
          clearTimeout(timer);
          if ("error" in out) reject(new Error(out.error));
          else resolve(out);
        };
        worker.postMessage(input);
      }),
    close: () => void worker.terminate(),
  };
}

const STREAM_DRAIN_MS = 200;

function spawnProcess(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: Record<string, string> } = {},
): SpawnedProcess {
  const child = cpSpawn(cmd, args, {
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    env: { ...process.env, ...opts.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stdoutCbs: ((c: Uint8Array) => void)[] = [];
  const stderrCbs: ((c: Uint8Array) => void)[] = [];
  const exitCbs: ((code: number | null, signal: string | null) => void)[] = [];
  let exited = false;
  const done = (code: number | null, signal: string | null) => {
    if (exited) return;
    exited = true;
    for (const cb of exitCbs) cb(code, signal);
  };
  // Reading is always on, so a chatty child can never block on a full pipe.
  child.stdout.on("data", (c: Buffer) => {
    for (const cb of stdoutCbs) cb(c);
  });
  child.stderr.on("data", (c: Buffer) => {
    for (const cb of stderrCbs) cb(c);
  });
  child.stdin.on("error", () => {});
  child.on("error", () => done(null, null));
  // "exit" can fire before the pipes are drained, so the last stderr lines would be lost.
  // Wait for both streams to end, but not for long: a grandchild may hold them open.
  const ended = (s: NodeJS.ReadableStream) =>
    new Promise<void>((r) => {
      s.once("end", r);
      s.once("close", r);
    });
  const drained = Promise.all([ended(child.stdout), ended(child.stderr)]);
  child.on("exit", (code, signal) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((r) => {
      timer = setTimeout(r, STREAM_DRAIN_MS);
    });
    void Promise.race([drained, cap]).then(() => {
      clearTimeout(timer);
      done(code, signal);
    });
  });

  return {
    pid: child.pid,
    write: (bytes) =>
      new Promise<void>((resolve, reject) => {
        if (exited || child.stdin.destroyed) return reject(new Error("process is not writable"));
        const ok = child.stdin.write(bytes, (err) => {
          if (err) reject(err);
        });
        if (ok) resolve();
        else child.stdin.once("drain", () => resolve());
      }),
    onStdout: (cb) => void stdoutCbs.push(cb),
    onStderr: (cb) => void stderrCbs.push(cb),
    onExit: (cb) => {
      if (exited) queueMicrotask(() => cb(child.exitCode, child.signalCode));
      else exitCbs.push(cb);
    },
    kill: (signal = "SIGTERM") => {
      child.kill(signal);
    },
  };
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

const GIT_TIMEOUT_MS = 20_000;

function withoutGitRepoEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete out[k];
  return out;
}

/** The part of a child process that `readStdout` uses; a `ChildProcess` fits it. */
export interface StdoutChild {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly stdout: Readable | null;
  on(event: "exit", cb: (code: number | null) => void): unknown;
  on(event: "error", cb: (err: Error) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

/** Starts of a child whose output was gone when spawn() returned, before `readStdout` gives up. */
const READ_ATTEMPTS = 3;

/**
 * The stdout of a short child, or undefined: it failed, did not exit with code 0, wrote more
 * than `maxBytes`, or ran past `timeoutMs`.
 *
 * Bun can run a fast child to its end inside spawn() and emit "exit" and the end of stdout
 * before a listener is attached (seen under load): the output is lost and no event comes.
 * Such a child is started again, and the timeout ends the wait by itself.
 */
export async function readStdout(
  start: () => StdoutChild,
  timeoutMs: number,
  maxBytes: number,
): Promise<string | undefined> {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
    let child: StdoutChild;
    try {
      child = start();
    } catch {
      return undefined;
    }
    child.on("error", () => {});
    if (child.pid === undefined) return undefined;
    if (child.stdout?.readableEnded) {
      child.stdout.destroy();
      continue;
    }
    return collect(child, timeoutMs, maxBytes);
  }
  return undefined;
}

function collect(child: StdoutChild, timeoutMs: number, maxBytes: number) {
  return new Promise<string | undefined>((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    // undefined: still running; null: ended by a signal. An exit already known has no event.
    let code: number | null | undefined = child.exitCode ?? undefined;
    let ended = false;
    let settled = false;
    const finish = (out: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout?.destroy();
      resolve(out);
    };
    const fail = () => {
      if (code === undefined) child.kill();
      finish(undefined);
    };
    const settle = () => {
      if (ended && code !== undefined)
        finish(code === 0 ? Buffer.concat(chunks).toString("utf8") : undefined);
    };
    const timer = setTimeout(fail, timeoutMs);
    if (!child.stdout) return fail();
    child.on("error", fail);
    child.on("exit", (c) => {
      code = c;
      settle();
    });
    child.stdout.on("error", fail);
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) return fail();
      chunks.push(c);
    });
    child.stdout.on("end", () => {
      ended = true;
      settle();
    });
    // Closed without an end: the output is cut.
    child.stdout.on("close", () => {
      if (!ended) fail();
    });
  });
}

function pipeStdout(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv }) {
  return () => cpSpawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "ignore"] });
}

async function gitFileList(root: string): Promise<string[] | undefined> {
  const stdout = await readStdout(
    pipeStdout("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      // A repository named by the environment (a hook, a dotfiles setup) is not the root's own.
      env: withoutGitRepoEnv(process.env),
    }),
    GIT_TIMEOUT_MS,
    512 * 1024 * 1024,
  );
  const files = stdout?.split("\0").filter((p) => p !== "");
  return files && files.length > 0 ? files : undefined;
}

const PS_TIMEOUT_MS = 2000;

async function processTreeRss(pids: readonly number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (process.platform === "win32" || pids.length === 0) return out;
  const stdout = await readStdout(
    pipeStdout("ps", ["-A", "-o", "pid=,ppid=,rss="], {}),
    PS_TIMEOUT_MS,
    16 * 1024 * 1024,
  );
  if (stdout === undefined) return out;
  const rows = parsePs(stdout);
  for (const pid of pids) {
    const bytes = treeRss(rows, pid);
    if (bytes !== undefined) out.set(pid, bytes);
  }
  return out;
}

/** The signals that ask a command to stop, with the exit code of a process they end. */
const SIGNAL_EXITS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

/**
 * True for a process that ended but that its parent has not collected: it still takes signals.
 * Linux only, where a container without an init process keeps such ones for good.
 */
function isZombie(pid: number): boolean {
  if (process.platform !== "linux") return false;
  try {
    // `<pid> (<name>) <state> …`; the name may hold any character.
    return /^ Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\)/s, ""));
  } catch {
    return false; // ended meanwhile: the next look finds it gone
  }
}

/** The text of a file by its byte order mark, which stays its first character. */
function decodeText(bytes: Buffer): string {
  const mark = bytes.length < 2 ? 0 : bytes.readUInt16BE(0);
  if (mark !== 0xfffe && mark !== 0xfeff) return bytes.toString("utf8");
  const encoding = mark === 0xfffe ? "utf-16le" : "utf-16be";
  return new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes);
}

let stderrGuarded = false;

export function createNodeRuntime(): Runtime {
  // A closed stderr pipe (EPIPE) must not crash the server.
  if (!stderrGuarded) {
    stderrGuarded = true;
    process.stderr.on("error", () => {});
  }
  return {
    name: "node",
    version: process.versions.node,
    writeStderr: (text) => {
      process.stderr.write(text);
    },
    writeStdout: (text) =>
      new Promise<void>((resolve) => {
        // A reader that stops early (`groot refs x | head`) closes the pipe: not a crash.
        if (process.stdout.listenerCount("error") === 0)
          process.stdout.on("error", (e: NodeJS.ErrnoException) => {
            // EIO: the terminal is gone.
            if (e.code !== "EPIPE" && e.code !== "EIO") throw e;
          });
        process.stdout.write(text, () => resolve());
      }),
    argv: process.argv.slice(2),
    getEnv: (name) => process.env[name],
    // bun-types augments module "console" with its own Console, which breaks the
    // constructor return type. The runtime object is a full console.
    createStderrConsole: () =>
      new Console({
        stdout: process.stderr,
        stderr: process.stderr,
      }) as unknown as StderrConsole,
    exit: (code) => process.exit(code),
    onSignal: (cb) => {
      // Opens the terminal for the answer now: once the terminal is closed (SIGHUP), an open of
      // it never returns on macOS, and Node opens it at the first use.
      void process.stdout;
      const handlers = Object.entries(SIGNAL_EXITS).map(
        ([signal, code]) => [signal, () => cb(code)] as const,
      );
      for (const [signal, handler] of handlers) process.on(signal, handler);
      return () => {
        for (const [signal, handler] of handlers) process.off(signal, handler);
      };
    },

    spawn: spawnProcess,
    readFile: async (path) => decodeText(await readFile(path)),
    stat: async (path) => {
      try {
        const s = await stat(path);
        return {
          mtimeMs: s.mtimeMs,
          size: s.size,
          isDirectory: s.isDirectory(),
          isFile: s.isFile(),
          mode: s.mode & 0o7777,
          nlink: s.nlink,
        };
      } catch {
        return null;
      }
    },
    writeFile: async (path, text, mode) => {
      // A new file never has wider bits than `mode` (umask can only narrow them); chmod sets them exactly.
      await writeFile(path, text, mode === undefined ? "utf8" : { encoding: "utf8", mode });
      if (mode !== undefined) await chmod(path, mode);
    },
    createFile: async (path, text) => {
      try {
        await writeFile(path, text, { encoding: "utf8", flag: "wx" });
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw e;
      }
    },
    rename: (from, to) => rename(from, to),
    remove: (path) => rm(path, { force: true }),
    mkdir: async (path) => {
      const created: string[] = [];
      for (let dir = path; ; dir = dirname(dir)) {
        const st = await stat(dir).catch(() => null);
        if (st) break;
        created.unshift(dir);
        if (dirname(dir) === dir) break;
      }
      await mkdir(path, { recursive: true });
      return created;
    },
    rmdir: async (path) => {
      await rmdir(path).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT") throw e;
      });
    },
    readdir: async (path) => {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map((e) => ({
        name: e.name,
        isDirectory: e.isDirectory(),
        isFile: e.isFile(),
      }));
    },
    realpath: (path) => realpath(path),
    gitFileList,
    startWorker,
    exists: async (path) => {
      try {
        await access(path);
        return true;
      } catch {
        return false;
      }
    },
    isReadable: async (path) => {
      try {
        await access(path, constants.R_OK);
        return true;
      } catch (e) {
        const { code } = e as NodeJS.ErrnoException;
        return code !== "EACCES" && code !== "EPERM";
      }
    },
    which: async (bin, pathEnv = process.env.PATH ?? "") => {
      for (const dir of pathEnv.split(delimiter)) {
        if (!dir) continue;
        const candidate = join(dir, bin);
        if (await isExecutable(candidate)) return candidate;
      }
      return undefined;
    },
    cwd: () => process.cwd(),
    execPath: process.execPath,
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
    isAlive: (pid) => {
      try {
        process.kill(pid, 0);
        return !isZombie(pid);
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === "EPERM";
      }
    },
    // Bun leaves "@" raw, Node escapes it, servers answer with %40.
    toFileUri: (path) => pathToFileURL(path).href.replaceAll("@", "%40"),
    fromFileUri: (uri) => fileURLToPath(uri),
    processTreeRss: (pids) => processTreeRss(pids),
    totalMemoryBytes: totalmem(),
    resolvePackageDir: (name) => {
      // Walk up from this file: works in src/ (dev), dist/ and under npx.
      let dir = dirname(fileURLToPath(import.meta.url));
      for (;;) {
        const candidate = join(dir, "node_modules", name);
        if (existsSyncDir(candidate)) return candidate;
        const parent = dirname(dir);
        if (parent === dir) return undefined;
        dir = parent;
      }
    },
    packageFile: (rel) => {
      // Walk up from this file to the package root (`dist/..` or `src/runtime/../..`, the first
      // folder with a package.json), never past it.
      let dir = dirname(fileURLToPath(import.meta.url));
      for (;;) {
        const candidate = join(dir, rel);
        if (existsSyncFile(candidate)) return candidate;
        if (existsSyncFile(join(dir, "package.json"))) return undefined;
        const parent = dirname(dir);
        if (parent === dir) return undefined;
        dir = parent;
      }
    },
  };
}

function existsSyncFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function existsSyncDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
