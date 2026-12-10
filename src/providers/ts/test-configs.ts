import { dirname, isInside, join, relative } from "../../core/paths";
import type { Runtime } from "../../runtime";
import { parseJsonc, stringList } from "../config-files";
import type { DirListing } from "../types";
import { configOwns } from "./owners";

/**
 * A sibling config that holds the tests: `tsconfig.test.json`, `tsconfig.lib.node.spec.json`,
 * `tsconfig.vitest.json`. A dot or dash must sit around the word, so `tsconfig.latest.json`
 * is not one.
 */
const TEST_CONFIG =
  /^tsconfig\.(?:[\w-]+?[.-])*?(?:tests?|specs?|e2e|vitest|jest|unittest|testing)(?:[.-][\w-]+)*\.json$/i;
/** A path or glob that names tests: `test`, `src/**\/*.spec.ts`, `__tests__`. */
const TEST_WORD = /(?:^|[^a-z0-9])(?:tests?|specs?|e2e|__tests__)(?:[^a-z0-9]|$)/i;
const TEST_DIR = /^(?:tests?|specs?|e2e|__tests__)$/i;
const BATCH = 64;

/** Sibling config names that `references` or `extends` link to (`./x.json`, `x.json`). */
function linkedConfigs(cfg: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  const add = (p: string) => {
    const b = p.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
    if (b === "" || b.includes("/")) return;
    out.add(b);
    out.add(`${b}.json`);
  };
  if (Array.isArray(cfg.references)) {
    for (const r of cfg.references) {
      const path = (r as { path?: unknown } | null)?.path;
      if (typeof path === "string") add(path);
    }
  }
  if (typeof cfg.extends === "string") add(cfg.extends);
  for (const e of stringList(cfg.extends)) add(e);
  return out;
}

/**
 * True when tsconfig.json leaves (some) tests out: it excludes them, it lists `files` only,
 * it may inherit an `include` (`extends`, not read here), or its `include` misses a test
 * folder of the package. With no `include`, `files` or `extends` it owns every file under it.
 */
function leavesTestsOut(cfg: Record<string, unknown>, dirs: readonly string[]): boolean {
  if (stringList(cfg.exclude).some((e) => TEST_WORD.test(e))) return true;
  if (!Array.isArray(cfg.include)) return Array.isArray(cfg.files) || cfg.extends !== undefined;
  const roots = stringList(cfg.include).map((p) => p.replace(/^\.\//, "").split("/")[0] ?? "");
  if (roots.some((r) => r === "" || r === "." || r.includes("*"))) return false;
  return dirs.some((d) => TEST_DIR.test(d) && !roots.includes(d));
}

/**
 * Package folders where tsconfig.json leaves the tests out and does not link the test config
 * that holds them (no `references` or `extends` entry). tsserver finds a file's project by the
 * nearest tsconfig.json only, so such a test file is an inferred project of its own, and the
 * other test files stay invisible until they are open too. Only folders with a test config
 * are read, so the cost is one small file per such folder.
 */
export async function isolatedTsDirs(
  runtime: Runtime,
  root: string,
  listings: ReadonlyMap<string, DirListing>,
): Promise<ReadonlySet<string>> {
  const out = new Set<string>();
  const todo = [...listings].filter(
    ([, l]) => l.files.includes("tsconfig.json") && l.files.some((n) => TEST_CONFIG.test(n)),
  );
  for (let i = 0; i < todo.length; i += BATCH) {
    await Promise.all(
      todo.slice(i, i + BATCH).map(async ([rel, l]) => {
        try {
          const dir = rel === "" ? root : join(root, rel);
          const cfg = parseJsonc(await runtime.readFile(join(dir, "tsconfig.json")));
          if (cfg === null || typeof cfg !== "object" || Array.isArray(cfg)) return;
          const main = cfg as Record<string, unknown>;
          const linked = linkedConfigs(main);
          const unlinked = l.files.filter((n) => TEST_CONFIG.test(n) && !linked.has(n));
          if (unlinked.length > 0 && leavesTestsOut(main, l.dirs)) out.add(rel);
        } catch {
          // An unreadable or broken tsconfig.json: a plain package.
        }
      }),
    );
  }
  return out;
}

/**
 * The test configs that own a file which its nearest tsconfig.json leaves out: sibling configs
 * whose name marks tests (`TEST_CONFIG`), not linked by `references` or `extends` of that
 * tsconfig.json, that list their own `include` or `files` and own the file by the clear-case
 * rules (absolute paths, by name). Empty for every other file. tsserver loads only
 * `tsconfig.json` and `jsconfig.json`, so such a file is checked in an inferred project, with
 * false errors. Reads the folders up to the nearest tsconfig.json and, only when that folder
 * has a test config, the configs.
 */
export async function testConfigsOf(
  runtime: Runtime,
  root: string,
  file: string,
): Promise<string[]> {
  if (!isInside(file, root)) return [];
  let dir = dirname(file);
  while (!(await runtime.exists(join(dir, "tsconfig.json")))) {
    // A nearer jsconfig.json is the file's project, as tsserver picks it.
    if (dir === root || (await runtime.exists(join(dir, "jsconfig.json")))) return [];
    dir = dirname(dir);
  }
  try {
    const names = (await runtime.readdir(dir))
      .filter((e) => !e.isDirectory && TEST_CONFIG.test(e.name))
      .map((e) => e.name)
      .sort();
    if (names.length === 0) return [];
    const main = parseJsonc(await runtime.readFile(join(dir, "tsconfig.json")));
    if (main === null || typeof main !== "object" || Array.isArray(main)) return [];
    const linked = linkedConfigs(main as Record<string, unknown>);
    const unlinked = names.filter((n) => !linked.has(n));
    if (unlinked.length === 0) return [];
    const rel = relative(root, file);
    const configRel = (name: string) => relative(root, join(dir, name));
    if (await configOwns(runtime, root, configRel("tsconfig.json"), rel)) return [];
    const out: string[] = [];
    for (const n of unlinked) {
      // Only a config that names its own files: one with `extends` and no `include` would
      // claim every file that tsconfig.json leaves out (an unclear case owns the file).
      const cfg = parseJsonc(await runtime.readFile(join(dir, n))) as Record<
        string,
        unknown
      > | null;
      if (!Array.isArray(cfg?.include) && !Array.isArray(cfg?.files)) continue;
      if (await configOwns(runtime, root, configRel(n), rel)) out.push(join(dir, n));
    }
    return out;
  } catch {
    // An unreadable folder or config: checked as before.
    return [];
  }
}
