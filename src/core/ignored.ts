import { isInside, join, relative } from "./paths";

/**
 * Folders that are ignored only next to a build file (a Java package named `build` is source).
 * `dirs` are the folder names; `files` are the build files that make them build output.
 */
export interface BesideRule {
  readonly dirs: readonly string[];
  readonly files: readonly string[];
}

/** True when `name` is a build output folder of `rule`: one of `siblings` is a build file. */
export function ignoredBeside(
  rule: BesideRule | undefined,
  name: string,
  siblings: Iterable<string>,
): boolean {
  if (!rule?.dirs.includes(name)) return false;
  for (const s of siblings) if (rule.files.includes(s)) return true;
  return false;
}

/**
 * The first path segment below `root` that is ignored: one of `dirs`, or a folder of `rule`
 * with a build file in its parent (checked with `exists`). Undefined when none is.
 */
export async function ignoredSegment(
  root: string,
  path: string,
  dirs: readonly string[],
  rule: BesideRule | undefined,
  exists: (path: string) => Promise<boolean>,
): Promise<string | undefined> {
  // Outside the root, `relative` keeps the absolute path: its segments start at "/".
  const base = isInside(path, root) ? root : "/";
  const segments = relative(root, path).split("/");
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i] as string;
    if (dirs.includes(s)) return s;
    if (rule?.dirs.includes(s)) {
      const parent = join(base, ...segments.slice(0, i));
      for (const f of rule.files) if (await exists(join(parent, f))) return s;
    }
  }
  return undefined;
}
