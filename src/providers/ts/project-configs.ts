import { dirname, join } from "../../core/paths";
import type { Runtime } from "../../runtime";
import { parseJsonc, stringList } from "../config-files";
import type { ScanView } from "../types";

/** Entries of a config list and the folder they are relative to. Paths are root-relative. */
export interface ConfigList {
  base: string;
  entries: string[];
}

/** One tsconfig or jsconfig with what it takes over through `extends`. Paths are root-relative. */
export interface ProjectConfig {
  path: string;
  /** Folder of the config ("" is the root). */
  dir: string;
  files?: ConfigList;
  include?: ConfigList;
  exclude?: ConfigList;
  /** Undefined: not set. */
  allowJs?: boolean;
  checkJs?: boolean;
  /** Folders the compiler writes to, without one that holds the config itself. */
  outputs: string[];
  /** `compilerOptions.paths`: each key with its targets as root-relative paths. */
  paths: { key: string; target: string }[];
  /** Root-relative paths of the configs it links in `references`. */
  refs: string[];
  /** True when the file, or one it extends, could not be read: a missing setting is then not known. */
  unclear: boolean;
}

export const parentOf = (rel: string) =>
  rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
export const holds = (dir: string, relPath: string) => dir === "" || relPath.startsWith(`${dir}/`);

/** Root-relative form of a path written in a config of `dir`, or undefined above the root. */
export function resolveIn(dir: string, path: string): string | undefined {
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
  const path = resolveIn(dir, link);
  if (path === undefined) return undefined;
  return /\.json$/i.test(path) ? path : path === "" ? "tsconfig.json" : `${path}/tsconfig.json`;
}

/** The settings of one file and of those it extends, with the folder that each was written in. */
interface Settings {
  files?: ConfigList;
  include?: ConfigList;
  exclude?: ConfigList;
  options: Map<string, { value: unknown; dir: string }>;
  refs: string[];
  unclear: boolean;
}

/** `${configDir}` in a base config stands for the folder of the config that extends it. */
const CONFIG_DIR = /^\$\{configDir\}(?:\/|$)/;

/** Configs read at once: many open files at a time can hit the limit of the system. */
const BATCH = 64;

/** Reads the project configs of one root, each file once. */
export function configReader(runtime: Runtime, root: string) {
  const files = new Map<string, Promise<unknown>>();
  const parsed = (path: string): Promise<unknown> => {
    let data = files.get(path);
    if (!data) {
      // Missing or broken: nothing is known about it.
      data = runtime
        .readFile(join(root, path))
        .then(parseJsonc)
        .catch(() => undefined);
      files.set(path, data);
    }
    return data;
  };

  async function read(path: string, seen: readonly string[]): Promise<Settings> {
    const out: Settings = { options: new Map(), refs: [], unclear: false };
    const data = await parsed(path);
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ...out, unclear: true };
    const cfg = data as Record<string, unknown>;
    const dir = parentOf(path);
    for (const base of [cfg.extends].flat()) {
      if (base === undefined) continue;
      // A package's config (`@tsconfig/node20`) is not looked up.
      const local = typeof base === "string" && /^\.\.?\//.test(base) ? base : undefined;
      const target = local === undefined ? undefined : resolveIn(dir, local);
      const file = target && (/\.json$/i.test(target) ? target : `${target}.json`);
      if (!file || file === path || seen.includes(file)) {
        out.unclear = true;
        continue;
      }
      const from = await read(file, [...seen, path]);
      for (const k of ["files", "include", "exclude"] as const) if (from[k]) out[k] = from[k];
      for (const [k, v] of from.options) out.options.set(k, v);
      if (from.unclear) out.unclear = true;
    }
    for (const k of ["files", "include", "exclude"] as const)
      if (Array.isArray(cfg[k])) out[k] = { base: dir, entries: stringList(cfg[k]) };
    for (const [k, value] of Object.entries((cfg.compilerOptions ?? {}) as object))
      out.options.set(k, { value, dir });
    for (const r of Array.isArray(cfg.references) ? cfg.references : []) {
      const link = (r as { path?: unknown } | null)?.path;
      const target = typeof link === "string" ? linkTarget(dir, link) : undefined;
      if (target !== undefined) out.refs.push(target);
    }
    return out;
  }

  const one = async (path: string): Promise<ProjectConfig> => {
    const { options, refs, unclear, ...lists } = await read(path, []);
    const dir = parentOf(path);
    const place = (name: string) => {
      const o = options.get(name);
      if (typeof o?.value !== "string") return undefined;
      return CONFIG_DIR.test(o.value)
        ? resolveIn(dir, o.value.replace(CONFIG_DIR, ""))
        : resolveIn(o.dir, o.value);
    };
    const own = (list: ConfigList | undefined): ConfigList | undefined =>
      list && list.entries.some((e) => CONFIG_DIR.test(e))
        ? { base: dir, entries: list.entries.map((e) => e.replace(CONFIG_DIR, "")) }
        : list;
    const flag = (name: string) => {
      const v = options.get(name)?.value;
      return typeof v === "boolean" ? { [name]: v } : {};
    };
    const paths: ProjectConfig["paths"] = [];
    const map = options.get("paths");
    const base = place("baseUrl") ?? map?.dir ?? "";
    for (const [key, targets] of Object.entries((map?.value ?? {}) as object))
      for (const t of stringList(targets)) {
        const target = CONFIG_DIR.test(t)
          ? resolveIn(dir, t.replace(CONFIG_DIR, ""))
          : resolveIn(base, t);
        if (target !== undefined) paths.push({ key, target });
      }
    const found: ProjectConfig = {
      path,
      dir,
      ...flag("allowJs"),
      ...flag("checkJs"),
      outputs: [place("outDir"), place("declarationDir")].filter(
        (o): o is string => o !== undefined && o !== "" && !holds(o, `${dir}/`),
      ),
      paths,
      refs,
      unclear,
    };
    for (const k of ["files", "include", "exclude"] as const) {
      const list = own(lists[k]);
      if (list) found[k] = list;
    }
    return found;
  };

  /** The configs at root-relative paths; one that cannot be read is `unclear`. */
  return async (paths: readonly string[]): Promise<ProjectConfig[]> => {
    const out: ProjectConfig[] = [];
    for (let i = 0; i < paths.length; i += BATCH)
      out.push(...(await Promise.all(paths.slice(i, i + BATCH).map(one))));
    return out;
  };
}

/** The config files of the project folders: `tsconfig.json`, and those with a name of their own. */
export const configFiles = (listings: ScanView["listings"]): string[] =>
  [...listings].flatMap(([dir, l]) =>
    l.files
      .filter((f) => /^[jt]sconfig[^/]*\.json$/i.test(f))
      .map((f) => (dir === "" ? f : `${dir}/${f}`)),
  );

/** The nearest package.json of a file that has a name, up to the root, with its root-relative folder. */
export async function packageOf(
  runtime: Runtime,
  root: string,
  relPath: string,
): Promise<{ dir: string; name: string; data: Record<string, unknown> } | undefined> {
  for (let file = relPath; file !== "";) {
    file = dirname(file) === "." ? "" : dirname(file);
    const text = await runtime.readFile(join(root, file, "package.json")).catch(() => undefined);
    if (text === undefined) continue;
    try {
      const data = parseJsonc(text) as Record<string, unknown> | null;
      if (typeof data?.name === "string") return { dir: file, name: data.name, data };
    } catch {
      // Not JSON: as if it were not there.
    }
  }
  return undefined;
}
