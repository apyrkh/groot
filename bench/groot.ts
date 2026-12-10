// Runs the built `groot` command for the bench scripts. Not shipped.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const repoRoot = resolve(import.meta.dir, "..");
export const grootPath = join(repoRoot, "dist/groot.js");

export function copyFixture(name: "single" | "monorepo"): string {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `groot-bench-${name}-`)));
  cpSync(join(repoRoot, "test/fixtures", name), join(base, name), { recursive: true });
  return join(base, name);
}

export interface GrootRun {
  stdout: string;
  stderr: string;
  /** The exit code; null when the process was killed (timeout). */
  code: number | null;
}

/**
 * Runs one command line as an agent types it (`node dist/groot.js <command>` through `sh -c`, so
 * the shell splits and unquotes it). A leading `groot` word of a ready command is dropped.
 */
export function runGroot(cwd: string, command: string, timeoutMs = 120_000): Promise<GrootRun> {
  const line = command.replace(/^groot(?=\s|$)\s*/, "");
  return new Promise((res, rej) => {
    const proc = spawn("sh", ["-c", `node "${grootPath}" ${line}`], {
      cwd,
      env: { ...process.env, GROOT_LOG: "error" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.setEncoding("utf8").on("data", (c: string) => {
      stdout += c;
    });
    proc.stderr.setEncoding("utf8").on("data", (c: string) => {
      stderr += c;
    });
    const timer = setTimeout(() => proc.kill("SIGKILL"), timeoutMs);
    proc.on("error", (e) => {
      clearTimeout(timer);
      rej(e);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      res({ stdout, stderr, code });
    });
  });
}

/** The answer text of a command; throws on exit 1 or a "still loading" note, so a bench never counts or times a failure. */
export async function answerOf(cwd: string, command: string, timeoutMs?: number): Promise<string> {
  const r = await runGroot(cwd, command, timeoutMs);
  const text = r.stdout;
  if (r.code === null || r.code === 1 || text.includes("was still loading after"))
    throw new Error(
      `groot ${command} failed (exit ${r.code}): ${(text || r.stderr).slice(0, 300)}`,
    );
  return text;
}
