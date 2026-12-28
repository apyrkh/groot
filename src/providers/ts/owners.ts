import { basename } from "../../core/paths";
import type { Runtime } from "../../runtime";
import { caseInsensitivePlatform, configGlob, entryParts, globRegex } from "../config-files";
import type { BuildFile, ScanView } from "../types";
import {
  configFiles,
  configReader,
  holds,
  type ProjectConfig,
  parentOf,
  resolveIn,
} from "./project-configs";

const JS_FILE = /\.(?:js|jsx|mjs|cjs)$/i;
/** tsserver looks for these in each folder, in this order. */
const CONFIG_NAMES = ["tsconfig.json", "jsconfig.json"];

/** The ownership rule of one config. */
interface Config {
  /** Folder of the config, relative to the root ("" is the root). */
  dir: string;
  /** True when the config clearly owns the root-relative path (a file under `dir`). */
  owns(relPath: string): boolean;
  /** Root-relative paths of the configs it links in `references`. */
  refs: string[];
}

/** Folders that no wildcard of an `include` enters. */
const NO_PACKAGES = "(?!(?:node_modules|bower_components|jspm_packages)(?:/|$))";
/** `*` in an `include`: any characters, but not the end of a `.min.js` name. */
const STAR = "(?:[^./]|\\.(?!min\\.js$))*";

/**
 * Compiles one `include` entry into a test of root-relative file paths, by the rule of the compiler:
 * - a wildcard at the start of a name (`*`, `?`, `**`) does not match a dot: `.storybook` must be
 *   written, or start with one (`.*`);
 * - a last name with no dot and no wildcard is a folder with all its files; any other names files
 *   only, so `.storybook` alone holds nothing;
 * - an entry that ends in `**` holds nothing.
 * `root` is the absolute path of the root. Undefined when the entry cannot be read (see `entryParts`).
 */
export function includeGlob(
  root: string,
  base: string,
  entry: string,
  ignoreCase = false,
): RegExp | undefined {
  const parts = entryParts(base, entry);
  if (!parts) return undefined;
  // `.` in the root itself: the name of the root decides.
  const last = parts.at(-1) ?? basename(root);
  if (last === "**") return /(?!)/;
  if (!/[.*?]/.test(last)) parts.push("**", "*");
  const re = parts.map((part, i) => {
    if (part === "**") return `(?:${NO_PACKAGES}[^./][^/]*/)*`;
    const start = part.startsWith("*") ? `[^./]${STAR}` : part.startsWith("?") ? "[^./]" : "";
    const name = start + globRegex(start === "" ? part : part.slice(1), STAR);
    return (/[*?]/.test(part) ? NO_PACKAGES : "") + name + (i === parts.length - 1 ? "" : "/");
  });
  return new RegExp(`^${re.join("")}$`, ignoreCase ? "i" : "");
}

/**
 * Ownership rules of one config, for clear cases only: every unclear case (an unreadable config or
 * one it extends, an entry that cannot be read) counts as owning the file, so a wrong guess never
 * isolates a whole package.
 */
function compile(root: string, cfg: ProjectConfig, ignoreCase: boolean): Config {
  const { dir, refs, unclear } = cfg;
  const fold = (p: string) => (ignoreCase ? p.toLowerCase() : p);
  const files =
    cfg.files &&
    new Set(cfg.files.entries.map((f) => fold(resolveIn(cfg.files?.base ?? dir, f) ?? "")));
  // The default `include`. It also stands for one that cannot be read: a file that it leaves out
  // (a dot folder) is then opened itself, which is right in both cases.
  const all = includeGlob(root, dir, "**/*", ignoreCase) as RegExp;
  const include = cfg.include?.entries.map(
    (e) => includeGlob(root, cfg.include?.base ?? dir, e, ignoreCase) ?? all,
  ) ?? [all];
  // Without `exclude`, TypeScript leaves out what the compiler writes.
  const { base, entries } = cfg.exclude ?? { base: "", entries: cfg.outputs };
  const exclude = entries
    .map((e) => configGlob(base, e, ignoreCase))
    .filter((g): g is RegExp => g !== undefined);
  const noJs = !cfg.path.endsWith("jsconfig.json") && !unclear && !cfg.allowJs && !cfg.checkJs;

  const owns = (rel: string): boolean => {
    if (files?.has(fold(rel))) return true;
    // A file list with nothing that adds files: a solution config (`files: []`) owns none.
    if (files !== undefined && cfg.include === undefined && !unclear) return false;
    if (!include.some((g) => g.test(rel))) return false;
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
  readConfigs = configReader(runtime, root),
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
    const next = new Set<string>();
    for (const cfg of await readConfigs(level)) {
      configs.set(cfg.path, compile(root, cfg, ignoreCase));
      for (const r of cfg.refs) next.add(r);
    }
    level = [...next].filter((p) => !configs.has(p));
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
  readConfigs = configReader(runtime, root),
): Promise<boolean> {
  const ignoreCase = caseInsensitivePlatform(runtime.platform);
  const seen = new Set<string>();
  const todo = [configRel];
  for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    const [read] = await readConfigs([path]);
    if (!read) continue;
    const cfg = compile(root, read, ignoreCase);
    if (!holds(cfg.dir, relPath)) continue;
    if (cfg.owns(relPath)) return true;
    todo.push(...cfg.refs);
  }
  return false;
}

/** See `LanguageProvider.buildFiles`. */
export async function tsBuildFiles(
  runtime: Runtime,
  root: string,
  scan: ScanView,
): Promise<(relPath: string) => BuildFile> {
  const readConfigs = configReader(runtime, root);
  const unowned = await unownedTsFiles(runtime, root, scan, readConfigs);
  // Every config of a project folder counts here: the one for the build often has a name of its own.
  const configs = await readConfigs(configFiles(scan.listings));
  const outputs = configs.flatMap((c) => c.outputs);
  return (rel) =>
    outputs.some((dir) => holds(dir, rel)) ? "output" : unowned(rel) ? "unknown" : "source";
}
