import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const dir = join(import.meta.dir, "golden");

/** Compares text with test/tools/golden/<name>.txt. UPDATE_GOLDEN=1 rewrites the file. */
export function expectGolden(name: string, actual: string): void {
  expectGoldenIn(dir, name, actual);
}

/** Like `expectGolden`, with the golden files in `goldenDir`. */
export function expectGoldenIn(goldenDir: string, name: string, actual: string): void {
  const file = join(goldenDir, `${name}.txt`);
  if (process.env.UPDATE_GOLDEN === "1") {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${actual}\n`);
    return;
  }
  if (!existsSync(file))
    throw new Error(`missing golden file ${name}.txt (run with UPDATE_GOLDEN=1)`);
  expect(`${actual}\n`).toBe(readFileSync(file, "utf8"));
}
