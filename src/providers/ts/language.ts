export const LANGUAGE_IDS: Record<string, string> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescriptreact",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascriptreact",
};

export function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

/** LSP languageId of a TS or JS file, or undefined for other files. */
export const languageIdOf = (path: string): string | undefined => LANGUAGE_IDS[extensionOf(path)];

const SPEC_FILE = /\.(test|spec)\.[^/]+$/;
const SPEC_DIR = /(^|\/)(test|tests|__tests__)\//;
/** A test file by its path from the root: `*.test.*`, `*.spec.*`, or under a test folder. */
export const isTestPath = (relPath: string) => SPEC_FILE.test(relPath) || SPEC_DIR.test(relPath);
