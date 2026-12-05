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
 * A line longer than this makes a file "minified or bundled": groot asks no symbols for it.
 * Its symbols are short made-up names, and the server spends time and memory on them. Measured
 * with tsgo (macOS, arm64), a 2.9 MB one-line file: 2.3 s and 0.7 GB with symbols, 0.05 s
 * without; a 3.6 MB file whose longest line has 203k characters: 11 s and 0.9 GB, 0.05 s.
 */
export const LONG_LINE_CHARS = 50_000;

/**
 * No structure from groot's own parse (CSS, HTML, JSON) for a file over this size: a parse of
 * 8 MB costs about 1 s and 160 MB.
 */
export const STRUCTURE_MAX_BYTES = 2 * 1024 * 1024;

/** True when some line of `text` is longer than `LONG_LINE_CHARS`. Linear in the text length. */
export function hasLongLine(text: string): boolean {
  if (text.length <= LONG_LINE_CHARS) return false;
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    // A line ended by a lone `\r` is rare: look for one only in a long stretch.
    if (end - start > LONG_LINE_CHARS && !shortLinesByCr(text, start, end)) return true;
    start = end + 1;
  }
  return false;
}

/** True when `\r` cuts `text[start, end)` into lines of at most `LONG_LINE_CHARS`. */
function shortLinesByCr(text: string, start: number, end: number): boolean {
  let from = start;
  while (from < end) {
    let cr = text.indexOf("\r", from);
    if (cr < 0 || cr > end) cr = end;
    if (cr - from > LONG_LINE_CHARS) return false;
    from = cr + 1;
  }
  return true;
}
