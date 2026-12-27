import { dirname, join } from "../../core/paths";

/** A string that starts with `./` or `../`, on one line, with any quotes. */
const RELATIVE_STRING = /(["'`])(\.\.?\/[^"'`\s]*)\1/g;

/** What a path without an extension may be, best first: as TS, then as the test runners do. */
const IMPLIED = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"];

/** The sources that a path with a JavaScript extension may name. */
const SOURCES_OF: Record<string, readonly string[]> = {
  js: [".ts", ".tsx", ".d.ts"],
  jsx: [".tsx", ".d.ts"],
  mjs: [".mts", ".d.mts"],
  cjs: [".cts", ".d.cts"],
};

/** The files that the relative module path `path` in `file` can lead to, best first. */
function targetsOf(file: string, path: string): string[] {
  const at = join(dirname(file), path);
  const index = IMPLIED.map((ext) => `${at}/index${ext}`);
  // `./x/`, `..`, `./x/..`: a folder only.
  if (path.endsWith("/") || /(^|\/)\.\.?$/.test(path)) return index;
  const js = /^(.*)\.([cm]?js|jsx)$/.exec(at);
  const sources = (SOURCES_OF[js?.[2] ?? ""] ?? []).map((ext) => `${js?.[1]}${ext}`);
  return [...sources, at, ...IMPLIED.map((ext) => `${at}${ext}`), ...index];
}

/** See `LanguageProvider.relativePaths`. */
export const tsRelativePaths = (line: string, file: string) =>
  [...line.matchAll(RELATIVE_STRING)].map((m) => {
    const path = m[2] as string;
    const start = m.index + 1;
    return { start, end: start + path.length, targets: targetsOf(file, path) };
  });
