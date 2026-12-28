import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import {
  type CallRuntime,
  type DependentsResult,
  scanSources,
  type TreeScan,
  type UnsearchedFile,
  wordRegex,
} from "./dependents";
import { join } from "./paths";
import { readSource } from "./source-text";

const BATCH = 64;

/** A request whose failure costs a part of an answer, as the note names it. */
export type LostRequest =
  | "the definition"
  | "the main checkout"
  | "the references"
  | "the implementations in another project";

/**
 * What an answer may miss, and why: the one record that every reading command fills and
 * `gapNotes` prints. Paths are relative to the server's root, or absolute.
 */
export interface Gaps {
  /** Files that use the name in projects that were not loaded. */
  unsearched: readonly UnsearchedFile[];
  /**
   * Files that use the name and import something in a way that only their config explains, which
   * the server did not load. Only those with a mention that the answer does not have.
   */
  partly?: DependentsResult["partly"];
  /** True when the walk limit cut the scan: files past it were never read. */
  walkCapped: boolean;
  /** Source files and folders that are there but cannot be read, by the server neither. */
  unread: readonly string[];
  /** Files in a build folder that hold `name` and were not searched, as nobody knows what they are. */
  unknown?: { name: string; files: readonly string[]; dirs: readonly string[] };
  lost: readonly LostRequest[];
  /** Set when readiness hit its cap: elapsed ms. */
  warmingMs?: number | undefined;
}

/**
 * The `partly` files with more mentions than `places` (paths relative to the root, one per place).
 * A file with 0 mentions was too large to count them.
 */
export function partlyLeft(
  partly: DependentsResult["partly"] | undefined,
  places: readonly string[],
): DependentsResult["partly"] {
  return (partly ?? []).filter(
    (f) => f.mentions === 0 || places.filter((p) => p === f.path).length < f.mentions,
  );
}

export type FileGaps = Pick<Gaps, "walkCapped" | "unread" | "unknown">;

const unreadIn = new WeakMap<TreeScan, Promise<string[]>>();

/** The files and folders of a scan that are there but cannot be read; looked up once per scan. */
export function unreadFiles(runtime: Runtime, root: string, scan: TreeScan): Promise<string[]> {
  let found = unreadIn.get(scan);
  if (!found) {
    found = findUnread(runtime, root, scan);
    unreadIn.set(scan, found);
  }
  return found;
}

async function findUnread(runtime: Runtime, root: string, scan: TreeScan): Promise<string[]> {
  const unread = [...scan.unread];
  for (let i = 0; i < scan.candidates.length; i += BATCH) {
    const batch = scan.candidates.slice(i, i + BATCH);
    const readable = await Promise.all(batch.map((rel) => runtime.isReadable(join(root, rel))));
    unread.push(...batch.filter((_, k) => !readable[k]));
  }
  return unread.sort();
}

/** The part of `Gaps` that the files of the root alone tell, for an answer about `name`. */
export async function fileGaps(
  runtime: CallRuntime,
  provider: LanguageProvider,
  root: string,
  name: string,
  signal?: AbortSignal,
): Promise<FileGaps> {
  const scan = await scanSources(runtime, provider, root);
  const holding: { path: string; dir: string }[] = [];
  const word = wordRegex(name);
  for (let i = 0; i < scan.unknown.length && !signal?.aborted; i += BATCH) {
    const batch = scan.unknown.slice(i, i + BATCH);
    const texts = await Promise.all(batch.map((f) => readSource(runtime, join(root, f.path))));
    holding.push(
      ...batch.filter((_, k) => {
        const read = texts[k];
        return read && "text" in read && read.text.includes(name) && read.text.search(word) >= 0;
      }),
    );
  }
  return {
    walkCapped: scan.walkCapped,
    unread: await unreadFiles(runtime, root, scan),
    ...(holding.length > 0
      ? {
          unknown: {
            name,
            files: holding.map((f) => f.path),
            dirs: [...new Set(holding.map((f) => f.dir))].sort(),
          },
        }
      : {}),
  };
}
