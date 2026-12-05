import { relative } from "./paths";

/** The first path segment below `root` that is one of `dirs`. Undefined when none is. */
export function ignoredSegment(
  root: string,
  path: string,
  dirs: readonly string[],
): string | undefined {
  // Outside the root, `relative` keeps the absolute path: its segments start at "/".
  return relative(root, path)
    .split("/")
    .find((s) => dirs.includes(s));
}
