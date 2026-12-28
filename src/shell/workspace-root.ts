// Finds the folder that a command answers for.

import { dirname, isInside, join, relative } from "../core/paths";

export interface RootDeps {
  cwd: string;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string | undefined>;
  /** See `ShellDeps.home`. */
  home?: string;
}

const PNPM_FILE = "pnpm-workspace.yaml";
const PROJECT_FILES = ["package.json", "tsconfig.json", "jsconfig.json"];

/** The `workspaces` of a package.json (npm, yarn, bun); undefined without them. */
function npmPatterns(text: string | undefined): string[] | undefined {
  if (!text?.includes('"workspaces"')) return undefined;
  try {
    const field = (JSON.parse(text) as { workspaces?: unknown } | null)?.workspaces;
    const list = Array.isArray(field) ? field : (field as { packages?: unknown })?.packages;
    return Array.isArray(list) ? list.filter((p) => typeof p === "string") : undefined;
  } catch {
    return undefined;
  }
}

/** The `packages` of a pnpm-workspace.yaml: the items of that list, one on each line. */
function pnpmPatterns(text: string): string[] {
  const list = /^packages:[^\n]*\n((?:[ \t]*(?:-[^\n]*|#[^\n]*)?(?:\n|$))*)/m.exec(text)?.[1] ?? "";
  return [...list.matchAll(/^[ \t]*-[ \t]*(["']?)([^"'#\n]+?)\1[ \t]*(?:#.*)?$/gm)].map(
    (m) => m[2] as string,
  );
}

/**
 * True when a folder is a package of a workspace, or lies in one. Without patterns every folder is.
 * A pattern with more than `*` counts as a match: a wrong "no" would hide uses.
 */
export function isMember(folder: string, patterns: readonly string[]): boolean {
  const wanted = patterns.filter((p) => !p.startsWith("!"));
  return (
    wanted.length === 0 ||
    wanted.some((p) => {
      if (/[{}[\]()?]/.test(p)) return true;
      const body = p
        .replace(/^\.\//, "")
        .replace(/\/$/, "")
        .replace(/[.+^$|\\]/g, "\\$&")
        .replace(/\*\*\/|\*\*|\*/g, (s) => (s === "*" ? "[^/]*" : s === "**" ? ".*" : "(?:.*/)?"));
      return new RegExp(`^${body}(?:/.*)?$`).test(folder);
    })
  );
}

/**
 * The workspace root: the nearest folder with `.git` from `cwd` up, else the nearest one whose
 * workspace holds the package of `cwd`, else `cwd`. In the last case `project` is the nearest folder
 * above with a project file: the root is then only a part of that project.
 */
export async function findRoot(deps: RootDeps): Promise<{ root: string; project?: string }> {
  const { cwd, home } = deps;
  const above = (dir: string) => (dirname(dir) === dir ? undefined : dirname(dir));
  for (let dir: string | undefined = cwd; dir !== undefined; dir = above(dir))
    if (await deps.exists(join(dir, ".git"))) return { root: dir };
  let project: string | undefined;
  /** The nearest folder with a package.json below `dir`. */
  let own: string | undefined;
  for (let dir: string | undefined = cwd; dir !== undefined; dir = above(dir)) {
    // The home folder and those above it: a stray package.json is common there.
    if (dirname(dir) === dir || (home !== undefined && isInside(home, dir))) break;
    const pnpm = await deps.readText(join(dir, PNPM_FILE));
    const manifest = await deps.readText(join(dir, "package.json"));
    const patterns = pnpm === undefined ? npmPatterns(manifest) : pnpmPatterns(pnpm);
    if (patterns && (own === undefined || isMember(relative(dir, own), patterns)))
      return { root: dir };
    if (manifest !== undefined) own ??= dir;
    // A workspace without this package is another project.
    if (dir === cwd || project !== undefined || patterns) continue;
    for (const f of PROJECT_FILES) if (await deps.exists(join(dir, f))) project = dir;
  }
  return { root: cwd, ...(project === undefined ? {} : { project }) };
}
