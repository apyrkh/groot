import { isInside, join, relative } from "./paths";

/**
 * Folders that are ignored only next to a build file (a Java package named `build` is source).
 * `dirs` are the folder names; `files` are the build files, and `besideDirs` the sibling folders
 * (a Gradle subproject has a `src` and no build file), that make them build output.
 */
export interface BesideRule {
  readonly dirs: readonly string[];
  readonly files: readonly string[];
  readonly besideDirs?: readonly string[];
}

/** True when `name` is a build output folder of `rule`: a sibling is a build file or a marker folder. */
export function ignoredBeside(
  rule: BesideRule | undefined,
  name: string,
  siblings: Iterable<string>,
): boolean {
  if (!rule?.dirs.includes(name)) return false;
  for (const s of siblings) if (rule.files.includes(s) || rule.besideDirs?.includes(s)) return true;
  return false;
}

/**
 * The first path segment below `root` that is ignored: one of `dirs`, or a folder of `rule`
 * with a build file or marker folder in its parent (checked with `kindOf`). Undefined when none is.
 */
export async function ignoredSegment(
  root: string,
  path: string,
  dirs: readonly string[],
  rule: BesideRule | undefined,
  kindOf: (path: string) => Promise<"file" | "dir" | undefined>,
): Promise<string | undefined> {
  // Outside the root, `relative` keeps the absolute path: its segments start at "/".
  const base = isInside(path, root) ? root : "/";
  const segments = relative(root, path).split("/");
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i] as string;
    if (dirs.includes(s)) return s;
    if (rule?.dirs.includes(s)) {
      const parent = join(base, ...segments.slice(0, i));
      for (const f of rule.files) if ((await kindOf(join(parent, f))) === "file") return s;
      for (const d of rule.besideDirs ?? [])
        if ((await kindOf(join(parent, d))) === "dir") return s;
    }
  }
  return undefined;
}
