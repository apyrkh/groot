import { cpSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "./helpers";

export const bundledTsc = join(root, "node_modules/typescript-6/bin/tsc");

/** Copies a fixture to a fresh temp dir (so builds and servers leave no files in the repo). */
export function copyFixture(name: "single" | "monorepo"): { dir: string; cleanup(): void } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `groot-fx-${name}-`)));
  cpSync(join(root, "test/fixtures", name), join(base, name), { recursive: true });
  return { dir: join(base, name), cleanup: () => rmSync(base, { recursive: true, force: true }) };
}
