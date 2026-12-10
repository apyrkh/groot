import { join } from "../../core/paths";
import type { Runtime } from "../../runtime";
import { caseInsensitivePlatform, configGlob, parseJsonc, stringList } from "../config-files";
import type { ScanView } from "../types";

const BATCH = 64;
const JS_FILE = /\.(?:js|jsx|mjs|cjs)$/i;
/** tsserver looks for these in each folder, in this order. */
const CONFIG_NAMES = ["tsconfig.json", "jsconfig.json"];

/** One config file, read once per step. */
interface Config {
  /** Folder of the config, relative to the root ("" is the root). */
  dir: string;
  /** True when the config clearly owns the root-relative path (a file under `dir`). */
  owns(relPath: string): boolean;
  /** Root-relative paths of the configs it links in `references`. */
  refs: string[];
}

const parentOf = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");
const holds = (dir: string, relPath: string) => dir === "" || relPath.startsWith(`${dir}/`);

/** Root-relative form of a path written in a config of `dir`, or undefined above the root. */
function resolve(dir: string, path: string): string | undefined {
  const parts = dir === "" ? [] : dir.split("/");
  for (const p of path.replace(/\\/g, "/").split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") {
      if (parts.pop() === undefined) return undefined;
    } else parts.push(p);
  }
  return parts.join("/");
}

/** The config file a `references` path names: the file itself, or the folder's tsconfig.json. */
function linkTarget(dir: string, link: string): string | undefined {
  const path = resolve(dir, link);
  if (path === undefined) return undefined;
  return /\.json$/i.test(path) ? path : path === "" ? "tsconfig.json" : `${path}/tsconfig.json`;
}

/**
 * Ownership rules of one config, for clear cases only: every unclear case (an unreadable config,
 * an `extends` with no local `include`, an entry that cannot be read) counts as owning the file,
 * so a wrong guess never isolates a whole package.
 */
function compile(path: string, data: unknown, ignoreCase: boolean): Config {
  const dir = parentOf(path);
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return { dir, owns: () => true, refs: [] };
  }
  const cfg = data as Record<string, unknown>;
  const refs: string[] = [];
  if (Array.isArray(cfg.references)) {
    for (const r of cfg.references) {
      const link = (r as { path?: unknown } | null)?.path;
      const target = typeof link === "string" ? linkTarget(dir, link) : undefined;
      if (target !== undefined) refs.push(target);
    }
  }
  const extended = cfg.extends !== undefined;
  const fold = (p: string) => (ignoreCase ? p.toLowerCase() : p);
  const files = Array.isArray(cfg.files)
    ? new Set(stringList(cfg.files).map((f) => fold(resolve(dir, f) ?? "")))
    : undefined;
  // In an `include`, a last part with a wildcard names files only (`src/*`: not `src/a/x.ts`).
  const include = Array.isArray(cfg.include)
    ? stringList(cfg.include).map((e) =>
        configGlob(dir, e, { wildcardLeafIsFile: true, ignoreCase }),
      )
    : undefined;
  // An entry that cannot be read makes the whole include unclear: it then owns every file.
  const known = include?.every((g) => g !== undefined) ? (include as RegExp[]) : undefined;
  const exclude = stringList(cfg.exclude)
    .map((e) => configGlob(dir, e, { ignoreCase }))
    .filter((g): g is RegExp => g !== undefined);
  const options = (cfg.compilerOptions ?? {}) as Record<string, unknown>;
  const noJs = !path.endsWith("jsconfig.json") && !extended && !options.allowJs && !options.checkJs;

  const owns = (rel: string): boolean => {
    if (files?.has(fold(rel))) return true;
    // A file list with nothing that adds files: a solution config (`files: []`) owns none.
    if (files !== undefined && include === undefined && !extended) return false;
    if (known && !known.some((g) => g.test(rel))) return false;
    if (exclude.some((g) => g.test(rel))) return false;
    if (noJs && JS_FILE.test(rel)) return false;
    return true;
  };
  return { dir, owns, refs };
}

/**
 * Rule 2 of the TS file scope: a test for files that their nearest config does not load. A file
 * is owned when its nearest config, or a config it links in `references` (followed further)
 * whose folder holds the file, owns it. Any other file is isolated: tsserver puts it in an
 * inferred project, or (TypeScript 5.6 and later) in the project of an ancestor config. Either
 * way, opening another file of its group does not load that project, so the file must be opened
 * itself. When the scan found no tsconfig.json or jsconfig.json at all (a plain JS repo), every
 * file is isolated: both engines then build one inferred project from the open files and what
 * they import, so a file that imports the name is seen only once it is open.
 */
export async function unownedTsFiles(
  runtime: Runtime,
  root: string,
  scan: ScanView,
): Promise<(relPath: string) => boolean> {
  // The config tsserver picks in each folder: tsconfig.json, else jsconfig.json.
  const primary = new Map<string, string>();
  for (const [dir, l] of scan.listings) {
    const name = CONFIG_NAMES.find((n) => l.files.includes(n));
    if (name) primary.set(dir, dir === "" ? name : `${dir}/${name}`);
  }
  if (primary.size === 0) return () => true;
  const ignoreCase = caseInsensitivePlatform(runtime.platform);

  // Read the folder configs, then the configs they link, level by level.
  const configs = new Map<string, Config>();
  let level = [...new Set(primary.values())];
  while (level.length > 0) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += BATCH) {
      await Promise.all(
        level.slice(i, i + BATCH).map(async (path) => {
          let data: unknown;
          try {
            data = parseJsonc(await runtime.readFile(join(root, path)));
          } catch {
            // Missing or broken: owns everything under its folder.
          }
          const cfg = compile(path, data, ignoreCase);
          configs.set(path, cfg);
          for (const r of cfg.refs) if (!configs.has(r) && !next.includes(r)) next.push(r);
        }),
      );
    }
    level = next.filter((p) => !configs.has(p));
  }

  // Per folder: the configs that may own its files (the nearest folder config, and the configs
  // it links whose folder holds it). Memoized: many files share a folder.
  const candidates = new Map<string, Config[]>();
  const configsFor = (dir: string): Config[] => {
    const known = candidates.get(dir);
    if (known) return known;
    const out: Config[] = [];
    const seen = new Set<string>();
    const add = (path: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      const cfg = configs.get(path);
      if (!cfg || !holds(cfg.dir, dir === "" ? "" : `${dir}/`)) return;
      out.push(cfg);
      for (const r of cfg.refs) add(r);
    };
    for (let d: string | undefined = dir; d !== undefined; d = d === "" ? undefined : parentOf(d)) {
      const path = primary.get(d);
      if (path) {
        add(path);
        break;
      }
    }
    candidates.set(dir, out);
    return out;
  };

  return (relPath) => !configsFor(parentOf(relPath)).some((c) => c.owns(relPath));
}

/**
 * True when the config at `configRel` (root-relative), or a config it links in `references`
 * (followed further) whose folder holds the file, owns `relPath`, by the clear-case rules of
 * `compile` (an unclear case owns it).
 */
export async function configOwns(
  runtime: Runtime,
  root: string,
  configRel: string,
  relPath: string,
): Promise<boolean> {
  const ignoreCase = caseInsensitivePlatform(runtime.platform);
  const seen = new Set<string>();
  const todo = [configRel];
  for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    let data: unknown;
    try {
      data = parseJsonc(await runtime.readFile(join(root, path)));
    } catch {
      // Missing or broken: owns everything under its folder.
    }
    const cfg = compile(path, data, ignoreCase);
    if (!holds(cfg.dir, relPath)) continue;
    if (cfg.owns(relPath)) return true;
    todo.push(...cfg.refs);
  }
  return false;
}
