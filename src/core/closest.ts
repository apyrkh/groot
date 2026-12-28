import type { LanguageProvider } from "../providers/types";
import { type CallRuntime, scanSources } from "./dependents";
import { join } from "./paths";
import { readSource } from "./source-text";

const BATCH = 64;
/** Shorter names have too many neighbours. */
const MIN_LENGTH = 4;
/** From this length on, two changes still leave most of the name. */
const LONG_NAME = 6;

/** Letters added, left out, changed or exchanged with the next one; `max + 1` when more than `max`. */
export function changesBetween(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let n = Math.min(
        (last[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (last[j - 1] as number) + same,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        n = Math.min(n, (before[j - 2] as number) + 1);
      row.push(n);
    }
    if (Math.min(...row) > max) return max + 1;
    before = last;
    last = row;
  }
  return last[b.length] as number;
}

/**
 * The words of the source files that are close to `name`, the nearest first: the same with another
 * letter case, or a few changes away. A word may be no symbol: it can stand in a comment.
 */
export async function closestWords(
  runtime: CallRuntime,
  provider: LanguageProvider,
  root: string,
  name: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const max = name.length < MIN_LENGTH ? 0 : name.length < LONG_NAME ? 1 : 2;
  const chars = provider.identifierChars ?? "\\w";
  const word = new RegExp(
    `(?<![${chars}])[${chars}]{${Math.max(1, name.length - max)},${name.length + max}}(?![${chars}])`,
    "g",
  );
  const { candidates } = await scanSources(runtime, provider, root);
  const words = new Set<string>();
  for (let i = 0; i < candidates.length && !signal?.aborted; i += BATCH)
    await Promise.all(
      candidates.slice(i, i + BATCH).map(async (rel) => {
        const read = await readSource(runtime, join(root, rel));
        if ("text" in read) for (const w of read.text.match(word) ?? []) words.add(w);
      }),
    );
  words.delete(name);
  const lower = name.toLowerCase();
  return [...words]
    .map((w) => ({ w, n: changesBetween(lower, w.toLowerCase(), max) }))
    .filter(({ n }) => n <= max)
    .sort((a, b) => a.n - b.n || (a.w < b.w ? -1 : 1))
    .map(({ w }) => w);
}
