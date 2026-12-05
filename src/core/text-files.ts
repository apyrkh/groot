import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { scanTree } from "./dependents";

/** The files of a root that a text search reads, relative to the root, `/` separators. */
export interface TextFiles {
  /** Files the provider claims: their hits get the enclosing symbol. */
  code: readonly string[];
  /** Every other kept file (JSON, Markdown, CSS…): their hits are plain text. */
  other: readonly string[];
  /**
   * Files git keeps under a folder the provider skips (`dist`, `build`…), with that folder:
   * searched only to say what was left out, unless a path argument names the folder.
   */
  skipped: readonly { path: string; dir: string }[];
  /** True when the walk limit cut the listing. */
  walkCapped: boolean;
}

/**
 * The files of `root` as the tree scan keeps them: in a git work tree the tracked and the
 * untracked files that git does not ignore, without the provider's ignored folders.
 */
export async function listTextFiles(
  runtime: Runtime,
  provider: LanguageProvider,
  root: string,
): Promise<TextFiles> {
  const scan = await scanTree(runtime, provider, root, { others: true });
  return {
    code: scan.candidates,
    other: scan.others,
    skipped: scan.skipped,
    walkCapped: scan.walkCapped,
  };
}

/** Files larger than this are not read by a text search. */
export const MAX_TEXT_FILE_BYTES = 8 * 1024 * 1024;

/**
 * The text of a file for a text search: `large` when it is over `maxBytes`, undefined when it
 * cannot be read (gone, a folder, no permission).
 */
export async function readTextFile(
  runtime: Runtime,
  path: string,
  maxBytes = MAX_TEXT_FILE_BYTES,
): Promise<string | "large" | undefined> {
  try {
    const st = await runtime.stat(path);
    if (!st?.isFile) return undefined;
    if (st.size > maxBytes) return "large";
    return await runtime.readFile(path);
  } catch {
    return undefined;
  }
}

/**
 * A line longer than this makes a file "minified or bundled" for symbols. The server answers
 * for such a file, but the labels of its symbols cost time in proportion to node count times
 * line length. Measured with tsgo (macOS, arm64) on `groot grep function <file>`:
 * - 3.6 MB, 900 lines, longest 203k characters: 21 s, 0.9 GB;
 * - 2.9 MB, one line: 124 s (`groot at`), 138 s (`grep`);
 * - 6.2 MB normal source (longest line 10k): 1.9 s; the same joined to 20k-character lines: 6 s;
 * - 1.1 to 1.8 MB minified with few symbols (longest 8k to 1.7M characters): 1 to 3 s.
 * So: no symbols above 50k characters on a line, whatever the file size.
 */
export const LONG_LINE_CHARS = 50_000;

const LONG_LINE = new RegExp(`[^\\r\\n]{${LONG_LINE_CHARS + 1}}`);

/** True when some line of `text` is longer than `LONG_LINE_CHARS`. */
export function hasLongLine(text: string): boolean {
  return text.length > LONG_LINE_CHARS && LONG_LINE.test(text);
}
