import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

export type RuntimeCmd = "bun" | "node";

/** Runtimes under test. Set GROOT_E2E_RUNTIMES=node to run one. */
export function runtimesUnderTest(): RuntimeCmd[] {
  const raw = process.env.GROOT_E2E_RUNTIMES;
  if (!raw) return ["bun", "node"];
  return raw.split(",").filter((r): r is RuntimeCmd => r === "bun" || r === "node");
}

/** Builds without cleaning `dist`: test files run in parallel and share it. */
export function buildCli(): void {
  const res = spawnSync("bun", ["run", "build:js"], { cwd: root, encoding: "utf8" });
  if (res.status !== 0) throw new Error(`build failed: ${res.stderr}`);
}
