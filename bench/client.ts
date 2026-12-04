// Minimal MCP stdio client for the bench scripts. Not shipped.
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const repoRoot = resolve(import.meta.dir, "..");
export const cliPath = join(repoRoot, "dist/cli.js");

export function copyFixture(name: "single" | "monorepo" | "python"): string {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `groot-bench-${name}-`)));
  cpSync(join(repoRoot, "test/fixtures", name), join(base, name), { recursive: true });
  return join(base, name);
}

export interface Client {
  /**
   * Calls a tool of the server: `groot` with `{ command }` (a groot command line), or
   * `groot_status` with no arguments. Returns the answer text.
   */
  call(name: "groot" | "groot_status", args: object, timeoutMs?: number): Promise<string>;
  /** The server `instructions` of `initialize`: put into the model's context once per session. */
  instructions: string;
  /** Raw `tools/list` result: what the client puts into the model's context once per session. */
  listTools(): Promise<unknown>;
  close(): void;
}

export async function startClient(
  cwd: string,
  runtime = "node",
  env: Record<string, string> = {},
): Promise<Client> {
  const proc: ChildProcess = spawn(runtime, [cliPath], {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, GROOT_LOG: "error", ...env },
  });
  let buf = "";
  const pending = new Map<number, (m: Record<string, unknown>) => void>();
  proc.stdout?.setEncoding("utf8");
  const failAll = new Set<(e: Error) => void>();
  let dead: Error | undefined;
  const die = (e: Error) => {
    dead ??= e;
    for (const f of failAll) f(dead);
  };
  proc.on("exit", (code) => die(new Error(`server exited, code ${code}`)));
  proc.on("error", die);
  proc.stdin?.on("error", die);
  proc.stdout?.on("data", (c: string) => {
    buf += c;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(line) as Record<string, unknown>;
      } catch {
        die(new Error(`non-JSON line on stdout: ${line.slice(0, 200)}`));
        continue;
      }
      if (typeof m.id === "number") pending.get(m.id)?.(m);
    }
  });
  let nextId = 1;
  const rpc = (method: string, params: object, timeoutMs: number) =>
    new Promise<Record<string, unknown>>((res, rej) => {
      if (dead) return rej(dead);
      const id = nextId++;
      const fail = (e: Error) => {
        clearTimeout(t);
        pending.delete(id);
        failAll.delete(fail);
        rej(e);
      };
      const t = setTimeout(() => fail(new Error(`timeout: ${method}`)), timeoutMs);
      failAll.add(fail);
      pending.set(id, (m) => {
        clearTimeout(t);
        pending.delete(id);
        failAll.delete(fail);
        res(m);
      });
      proc.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  let init: Record<string, unknown>;
  try {
    init = await rpc(
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "bench", version: "0" },
      },
      10_000,
    );
  } catch (e) {
    proc.kill();
    throw e;
  }
  proc.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  return {
    instructions: String(
      (init.result as { instructions?: string } | undefined)?.instructions ?? "",
    ),
    // Throws on a tool error or a "still loading" reply, so a benchmark never counts or times a failure.
    async call(name, args, timeoutMs = 120_000) {
      const m = await rpc("tools/call", { name, arguments: args }, timeoutMs);
      const r = m.result as { content?: { text: string }[]; isError?: boolean } | undefined;
      const text = r?.content?.[0]?.text;
      if (text === undefined || r?.isError || text.includes("was still loading after"))
        throw new Error(`${name} failed: ${(text ?? JSON.stringify(m.error ?? m)).slice(0, 300)}`);
      return text;
    },
    async listTools() {
      return (await rpc("tools/list", {}, 10_000)).result;
    },
    close: () => {
      proc.kill();
    },
  };
}
