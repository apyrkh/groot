// What `groot grep` gets from its host, and the types of one search.

import type { SourceText } from "../core/source-text";
import type { GrepHit } from "./grep-format";

/** The pattern, ready for `searchTexts`: plain data, so it can go to a worker. */
export interface Matcher {
  /** Source and flags of the regex matched against each line. */
  source: string;
  flags: string;
  /**
   * True when a whole-text test of the same regex with the `m` flag may skip a text with no
   * match; false for a pattern that looks around (a line edge may differ).
   */
  precheck: boolean;
}

/** Texts to search with one matcher. */
export interface SearchInput {
  matcher: Matcher;
  texts: readonly string[];
}

/** The hits of one text, in line order, or `binary` for a text with a NUL byte and a match. */
export type SearchResult = GrepHit[] | "binary";

/** Searches texts, see `searchTexts`; `timeout` when it ran past `timeoutMs` and was stopped. */
export interface Searcher {
  run(input: SearchInput, timeoutMs: number): Promise<SearchResult[] | "timeout">;
  close(): void;
}

/** What `groot grep` needs from the host: the files of the root, and how to read them. */
export interface GrepFiles {
  /** The files of the root (see `listTextFiles`), relative to the root. */
  list(root: string): Promise<{
    code: readonly string[];
    other: readonly string[];
    skipped?: readonly { path: string; dir: string }[];
    unread?: readonly string[];
    walkCapped: boolean;
  }>;
  /**
   * The files under a folder of the root that the listing of `list` leaves out (under
   * `node_modules`, a gitignored folder), walked on their own without skipping any folder:
   * relative to that folder.
   * Missing: such a folder has nothing to search.
   */
  listFolder?(dir: string): Promise<{
    code: readonly string[];
    other: readonly string[];
    unread?: readonly string[];
    walkCapped: boolean;
  }>;
  /** True for a file whose hits get symbols (the structure provider claims it). */
  isCode(path: string): boolean;
  /**
   * True for a file that is not code but has a structure from groot's own parse (CSS, HTML,
   * JSON): its hits get symbols too, outside the bound of code files. Missing: none.
   */
  isStructured?(path: string): boolean;
  /** True for a test file, by its path relative to the root. */
  isTest(relPath: string): boolean;
  /** See `readSource`. */
  read(path: string): Promise<SourceText>;
  /** The walk limit, for the note when it was reached. */
  walkLimit: number;
  /** The size bound of `read`, in MB, for the note. */
  maxMb: number;
  /** A searcher for one call, closed after it. Missing: `inProcessSearcher`. */
  searcher?(): Searcher;
}
