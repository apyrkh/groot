import { dirname, join } from "../../core/paths";

/**
 * A string that starts with `./` or `../`, on one line, with any quotes; also `"."` and `".."`, but
 * only as the argument of a mock or `require` call: `split(".")` is no path. A query or a hash
 * (`./main.tsx?page=1`) is left out of the path.
 */
const RELATIVE_STRING =
  /(["'`])(\.\.?\/[^"'`\s?#]*|(?<=(?:[mM]ock|Actual|require|require\.resolve)\(\s*["'`])\.\.?)(?:[?#].*?)?\1/g;

/**
 * What a path without an extension may be, best first: as TS, then as the test runners do. Types
 * come last: at run time a path leads to the JavaScript next to them.
 */
const IMPLIED = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs", ".d.ts"];

/** The sources that a path with a JavaScript extension may name. */
const SOURCES_OF: Record<string, readonly string[]> = {
  js: [".ts", ".tsx"],
  jsx: [".tsx"],
  mjs: [".mts"],
  cjs: [".cts"],
};

/** The files that the relative module path `path` in `file` can lead to, best first. */
export function targetsOf(file: string, path: string): string[] {
  const at = join(dirname(file), path);
  const index = IMPLIED.map((ext) => `${at}/index${ext}`);
  // `./x/`, `..`, `./x/..`: a folder only.
  if (path.endsWith("/") || /(^|\/)\.\.?$/.test(path)) return index;
  const js = /^(.*)\.([cm]?js|jsx)$/.exec(at);
  const sources = (SOURCES_OF[js?.[2] ?? ""] ?? []).map((ext) => `${js?.[1]}${ext}`);
  const types = js ? [`${js[1]}.d.${js[2]?.replace(/js.?$/, "ts")}`] : [];
  return [...sources, at, ...types, ...IMPLIED.map((ext) => `${at}${ext}`), ...index];
}

/** See `LanguageProvider.relativePaths`. */
export const tsRelativePaths = (text: string, file: string) =>
  [...text.matchAll(RELATIVE_STRING)].map((m) => {
    const path = m[2] as string;
    const start = m.index + 1;
    return { start, end: start + path.length, targets: targetsOf(file, path) };
  });
