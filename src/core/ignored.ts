import type { LanguageProvider } from "../providers/types";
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

/** Says why groot leaves a file out: the name of a folder above it, or undefined for source. */
export type LeftOut = (path: string) => string | undefined;

/**
 * The one rule for a file under a folder that groot leaves out: `node_modules` and `.git` always,
 * a build folder unless the scan found that the file is source (`TreeScan.buildSources`).
 */
export function leftOutRule(
  root: string,
  provider: Pick<LanguageProvider, "ignoredDirs" | "buildDirs">,
  sources: ReadonlySet<string>,
): LeftOut {
  const build = provider.buildDirs ?? [];
  return (path) =>
    ignoredSegment(root, path, provider.ignoredDirs) ??
    (sources.has(relative(root, path)) ? undefined : ignoredSegment(root, path, build));
}
