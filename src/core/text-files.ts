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
