import { dirname, isInside, join, relative } from "../../core/paths";
import type { Runtime } from "../../runtime";
import { configGlob, parseJsonc, stringList } from "../config-files";
import type { DirListing } from "../types";
import { configOwns } from "./owners";
import { configReader, type ProjectConfig } from "./project-configs";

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

/** What the configs around one file say about it. */
export interface FileOwner {
  /** The nearest tsconfig.json or jsconfig.json (an absolute path), if any. */
  config?: string;
  /** True when that config, or one it references, owns the file. */
  owned: boolean;
  /** Absolute paths of the test configs that own a file which `config` leaves out, by name. */
  tests: string[];
  /** True when everything that says so in those test configs could be read. */
  sure?: boolean;
  /** True when no test config owns the file, and the config of a folder above does: the server loads that one. */
  above?: boolean;
}

/** False when only a wildcard could hold a file with a dot name in its path: TypeScript skips those. */
function namesHidden({ files, include }: ProjectConfig, rel: string): boolean {
  const written = [...(files?.entries ?? []), ...(include?.entries ?? [])].flatMap((e) =>
    e.split("/"),
  );
  const from = include?.base ?? files?.base ?? "";
  const inner = from === "" ? rel : rel.slice(from.length + 1);
  return inner.split("/").every((part) => !part.startsWith(".") || written.includes(part));
}

/**
 * Who owns a file, by the clear-case rules of `configOwns`. A test config is a sibling of the
 * nearest tsconfig.json whose name marks tests (`TEST_CONFIG`) and which that tsconfig.json does
 * not link by `references` or `extends`: the server does not load it. Each config is read once.
 */
export function fileOwners(runtime: Runtime, root: string): (file: string) => Promise<FileOwner> {
  const readConfigs = configReader(runtime, root);
  const configs = new Map<string, Promise<string | undefined>>();
  /** The config the servers pick for the files of a folder. */
  const configOf = (dir: string): Promise<string | undefined> => {
    let found = configs.get(dir);
    if (!found) {
      found = (async () => {
        for (const name of ["tsconfig.json", "jsconfig.json"])
          if (await runtime.exists(join(dir, name))) return join(dir, name);
        return dir === root ? undefined : configOf(dirname(dir));
      })();
      configs.set(dir, found);
    }
    return found;
  };

  const unlinkedTests = async (config: string): Promise<string[]> => {
    const dir = dirname(config);
    const names = (await runtime.readdir(dir))
      .filter((e) => !e.isDirectory && TEST_CONFIG.test(e.name))
      .map((e) => e.name)
      .sort();
    if (names.length === 0) return [];
    const main = parseJsonc(await runtime.readFile(config));
    if (main === null || typeof main !== "object" || Array.isArray(main)) return [];
    const linked = linkedConfigs(main as Record<string, unknown>);
    return names.filter((n) => !linked.has(n)).map((n) => join(dir, n));
  };

  return async (file) => {
    if (!isInside(file, root)) return { owned: true, tests: [] };
    const config = await configOf(dirname(file));
    if (!config) return { owned: false, tests: [] };
    const rel = relative(root, file);
    const owns = (path: string) =>
      configOwns(runtime, root, relative(root, path), rel, readConfigs);
    if (await owns(config)) return { config, owned: true, tests: [] };
    const tests: string[] = [];
    let sure = true;
    try {
      if (config.endsWith("tsconfig.json")) {
        for (const path of await unlinkedTests(config)) {
          // A config that names no files, and extends one that cannot be read, would claim
          // every file that tsconfig.json leaves out (an unclear case owns the file).
          const [cfg] = await readConfigs([relative(root, path)]);
          if (!cfg || (cfg.unclear && !cfg.include && !cfg.files)) continue;
          if (!(await owns(path)) || !namesHidden(cfg, rel)) continue;
          tests.push(path);
          const { base = "", entries = [] } = cfg.include ?? {};
          if (cfg.unclear || !entries.every((e) => configGlob(base, e))) sure = false;
        }
      }
    } catch {
      // An unreadable folder or config: the file is in no test config.
    }
    let above = false;
    for (let at = config; tests.length === 0 && !above;) {
      const dir = dirname(at);
      const next = dir === root ? undefined : await configOf(dirname(dir));
      if (!next) break;
      above = await owns(next);
      at = next;
    }
    return { config, owned: false, tests, sure, above };
  };
}
