import { join } from "../../core/paths";
import type { Runtime } from "../../runtime";

/** A sibling config that probably holds the tests: `tsconfig.test.json`, `tsconfig.spec.json`. */
const TEST_CONFIG = /^tsconfig\..*(?:test|spec|e2e).*\.json$/i;
const BATCH = 64;

/**
 * Package folders where `tsconfig.json` sits next to a test config that it does not mention
 * (no `references` entry, no other link). tsserver finds a file's project by the nearest
 * tsconfig.json only, so a test file that this config leaves out is an inferred project
 * of its own, and the other test files stay invisible until they are open too.
 */
export async function isolatedTsDirs(
  runtime: Runtime,
  root: string,
  projectDirs: ReadonlySet<string>,
): Promise<ReadonlySet<string>> {
  const dirs = [...projectDirs];
  const out = new Set<string>();
  for (let i = 0; i < dirs.length; i += BATCH) {
    await Promise.all(
      dirs.slice(i, i + BATCH).map(async (rel) => {
        const abs = rel === "" ? root : join(root, rel);
        try {
          const names = (await runtime.readdir(abs)).filter((e) => e.isFile).map((e) => e.name);
          const extra = names.filter((n) => TEST_CONFIG.test(n));
          if (extra.length === 0 || !names.includes("tsconfig.json")) return;
          const main = await runtime.readFile(join(abs, "tsconfig.json"));
          if (extra.some((n) => !main.includes(n))) out.add(rel);
        } catch {
          // An unreadable folder is treated as a plain package.
        }
      }),
    );
  }
  return out;
}
