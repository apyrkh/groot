import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
export const cliPath = resolve(root, "dist/cli.js");

export type RuntimeCmd = "bun" | "node";

/** Runtimes under test. Set GROOT_E2E_RUNTIMES=node to run one. */
export function runtimesUnderTest(): RuntimeCmd[] {
  const raw = process.env.GROOT_E2E_RUNTIMES;
  if (!raw) return ["bun", "node"];
  return raw.split(",").filter((r): r is RuntimeCmd => r === "bun" || r === "node");
}

export function buildCli(): void {
  const res = spawnSync("bun", ["run", "build"], { cwd: root, encoding: "utf8" });
  if (res.status !== 0) throw new Error(`build failed: ${res.stderr}`);
}

export interface Session {
  proc: ChildProcess;
  stdoutLines: string[];
  stderr: () => string;
  send(msg: object): void;
  /** Resolves with the response that has this id. */
  request(
    id: number,
    method: string,
    params?: object,
    timeoutMs?: number,
  ): Promise<Record<string, unknown>>;
  closeStdin(): Promise<number | null>;
  kill(): void;
}

export function startServer(
  runtime: RuntimeCmd,
  env: Record<string, string> = {},
  cwd?: string,
): Session {
  const proc = spawn(runtime, [cliPath], {
    ...(cwd ? { cwd } : {}),
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...env },
  });
  const stdoutLines: string[] = [];
  const waiters: (() => void)[] = [];
  let errText = "";
  let buf = "";
  proc.stdout?.setEncoding("utf8");
  proc.stdout?.on("data", (chunk: string) => {
    buf += chunk;
    let i = buf.indexOf("\n");
    while (i >= 0) {
      stdoutLines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
      i = buf.indexOf("\n");
    }
    for (const w of waiters.splice(0)) w();
  });
  proc.stderr?.setEncoding("utf8");
  proc.stderr?.on("data", (c: string) => {
    errText += c;
  });

  const find = (id: number) =>
    stdoutLines.map((l) => JSON.parse(l) as Record<string, unknown>).find((m) => m.id === id);

  const send = (msg: object) => {
    proc.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
  };

  return {
    proc,
    stdoutLines,
    stderr: () => errText,
    send,
    async request(id, method, params, timeoutMs = 4_000) {
      send({ id, method, params });
      // Below the 5 s bun test timeout, so this clear error wins.
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const hit = find(id);
        if (hit) return hit;
        if (Date.now() > deadline) throw new Error(`timeout waiting for ${method}`);
        await new Promise<void>((r) => {
          waiters.push(r);
          setTimeout(r, 100);
        });
      }
    },
    closeStdin() {
      return new Promise((r) => {
        proc.once("exit", (code) => r(code));
        proc.stdin?.end();
      });
    },
    kill: () => {
      proc.kill();
    },
  };
}

export async function initialize(s: Session): Promise<Record<string, unknown>> {
  const res = await s.request(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "0" },
  });
  s.send({ method: "notifications/initialized" });
  return res;
}
