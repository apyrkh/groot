import { basename, join } from "../../core/paths";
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

/** Extensions of files that may have one name, highest priority first. */
const SAME_NAME = [
  [".ts", ".tsx", ".d.ts", ".js", ".jsx"],
  [".mts", ".d.mts", ".mjs"],
  [".cts", ".d.cts", ".cjs"],
];
/**
 * Of these pairs (higher, lower) the compiler loads both, unless the lower one comes first: by the
 * order of the `include` entries, then by name. That is a quirk of its code, the same in 6 and 7.
 */
const BOTH_LOADED = new Set([".d.ts .js", ".d.ts .jsx", ".mts .d.mts", ".cts .d.cts"]);

/** `ext` with `.d`; `group`: its list in `SAME_NAME`, empty for another extension. */
function nameParts(relPath: string) {
  const ext = /(?:\.d)?\.[^./]+$/.exec(relPath)?.[0] ?? "";
  const group = SAME_NAME.find((g) => g.includes(ext)) ?? [];
  return { stem: relPath.slice(0, relPath.length - ext.length), ext, group };
}

/** A file next to another one, with the same name and an extension of higher priority. */
interface Rival {
  path: string;
  /** Its extension. */
  ext: string;
  /** The extension of the other file. */
  over: string;
}

/** The paths that may hide a file from an `include`; the caller keeps those that exist. */
function rivalsOf(relPath: string): Rival[] {
  const { stem, ext: over, group } = nameParts(relPath);
  return group.slice(0, group.indexOf(over)).map((ext) => ({ path: stem + ext, ext, over }));
}

/** See `LanguageProvider.sameModule`. */
export function tsSameModule(relPath: string): string[] {
  const { stem, ext, group } = nameParts(relPath);
  return group.filter((e) => e !== ext).map((e) => stem + e);
}

/** The ownership rule of one config. */
interface Config {
  /** Folder of the config, relative to the root ("" is the root). */
  dir: string;
  /**
   * True when the config owns the root-relative path (a file under `dir`). `rivals`: the files on
   * disk that may hide it (see `rivalsOf`).
   */
  owns(relPath: string, rivals: readonly Rival[]): boolean;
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

  /** The first `include` entry that loads the file, -1 for none. */
  const entryOf = (rel: string) =>
    exclude.some((g) => g.test(rel)) ? -1 : include.findIndex((g) => g.test(rel));
  const hides = ({ path, ext, over }: Rival, entry: number): boolean => {
    const at = entryOf(path);
    if (!BOTH_LOADED.has(`${ext} ${over}`)) return at >= 0 || files?.has(fold(path)) === true;
    return at > entry || (at === entry && ext > over);
  };

  const owns = (rel: string, rivals: readonly Rival[]): boolean => {
    if (files?.has(fold(rel))) return true;
    // A file list with nothing that adds files: a solution config (`files: []`) owns none.
    if (files !== undefined && cfg.include === undefined && !unclear) return false;
    if (noJs && JS_FILE.test(rel)) return false;
    const entry = entryOf(rel);
    return entry >= 0 && !rivals.some((r) => hides(r, entry));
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
 *
 * With `hidden: "owned"`, a file that another one of its name hides from the `include` counts as owned.
 */
export async function unownedTsFiles(
  runtime: Runtime,
  root: string,
  scan: ScanView,
  readConfigs = configReader(runtime, root),
  hidden: "owned" | "unowned" = "unowned",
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

  const fold = (p: string) => (ignoreCase ? p.toLowerCase() : p);
  const names = new Map<string, Set<string>>();
  /** A link counts as a file: where it leads is not known. */
  const onDisk = ({ path }: Rival): boolean => {
    const dir = parentOf(path);
    let known = names.get(dir);
    if (!known) {
      const entries = scan.entries.get(dir) ?? [];
      known = new Set(entries.filter((e) => !e.isDirectory).map((e) => fold(e.name)));
      names.set(dir, known);
    }
    return known.has(fold(basename(path)));
  };
  return (relPath) => {
    const owners = configsFor(parentOf(relPath));
    if (owners.length === 0) return true;
    const rivals = hidden === "owned" ? [] : rivalsOf(relPath).filter(onDisk);
    return !owners.some((c) => c.owns(relPath, rivals));
  };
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
  const rivals: Rival[] = [];
  for (const r of rivalsOf(relPath)) if (await runtime.exists(join(root, r.path))) rivals.push(r);
  const seen = new Set<string>();
  const todo = [configRel];
  for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    const [read] = await readConfigs([path]);
    if (!read) continue;
    const cfg = compile(root, read, ignoreCase);
    if (!holds(cfg.dir, relPath)) continue;
    if (cfg.owns(relPath, rivals)) return true;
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
  // A hidden file is a source like the one that hides it.
  const unowned = await unownedTsFiles(runtime, root, scan, readConfigs, "owned");
  // Every config of a project folder counts here: the one for the build often has a name of its own.
  const configs = await readConfigs(configFiles(scan.listings));
  const outputs = configs.flatMap((c) => c.outputs);
  return (rel) =>
    outputs.some((dir) => holds(dir, rel)) ? "output" : unowned(rel) ? "unknown" : "source";
}
