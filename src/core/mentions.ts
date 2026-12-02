import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { MAX_FILE_BYTES, scanTree, wordRegex } from "./dependents";
import { join, relative } from "./paths";
import { splitLines } from "./position";

const BATCH = 64;

/** A file the rename edits, with its text before the edit. */
export interface EditedText {
  /** Absolute path. */
  path: string;
  /** Absolute path the file moves to: listed lines are shown and sorted under it. */
  moveTo?: string;
  /** Text the edit positions refer to. */
  before: string;
  /** Text after the edit, when it is written: shown lines come from it. */
  after?: string;
  /** 1-based places the rename edits. */
  positions: readonly { line: number; column: number }[];
}

/** One line that still holds the name. */
export interface Mention {
  /** Absolute path. */
  path: string;
  /** 1-based line. */
  line: number;
  /** The whole source line, untrimmed. */
  text: string;
}

export interface MentionsResult {
  /** Lines in edited files first, then other files; each group by path, then line. */
  lines: readonly Mention[];
  /** True when the walk limit cut the scan: files past it were never read. */
  walkCapped: boolean;
}

/**
 * 1-based lines of `text` with a match of `word` at a place not in `skip` ("line:col",
 * 1-based UTF-16 columns). A line with several matches is listed once.
 */
export function mentionsInText(
  text: string,
  word: RegExp,
  skip: ReadonlySet<string> = new Set(),
): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  splitLines(text).forEach((line, i) => {
    for (const m of line.matchAll(word)) {
      if (!skip.has(`${i + 1}:${m.index + 1}`)) {
        out.push({ line: i + 1, text: line });
        return;
      }
    }
  });
  return out;
}

const byPathThenLine = (a: Mention, b: Mention) =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line;

/**
 * Lines under `root` that still use `identifier` as a whole word, outside the places the
 * rename edits. Files: what the provider claims (as the dependents step) plus the edited
 * ones. An unreadable or too large file is skipped; a cancelled call returns no lines.
 */
export async function findMentions(
  runtime: Runtime,
  provider: LanguageProvider,
  root: string,
  identifier: string,
  edited: readonly EditedText[],
  signal?: AbortSignal,
): Promise<MentionsResult> {
  const word = wordRegex(identifier);
  const first: Mention[] = [];
  for (const f of edited) {
    const skip = new Set(f.positions.map((p) => `${p.line}:${p.column}`));
    const found = mentionsInText(f.before, word, skip);
    const after = f.after === undefined ? undefined : splitLines(f.after);
    // An edit never adds or drops a line break, but fall back to the old text if one did.
    const shown = after && after.length === splitLines(f.before).length ? after : undefined;
    for (const m of found) {
      first.push({ path: f.moveTo ?? f.path, line: m.line, text: shown?.[m.line - 1] ?? m.text });
    }
  }

  const scan = await scanTree(runtime, provider, root);
  const skipped = new Set(edited.map((f) => relative(root, f.path)));
  const todo = scan.candidates.filter((rel) => !skipped.has(rel));
  const rest: Mention[] = [];
  for (let i = 0; i < todo.length; i += BATCH) {
    if (signal?.aborted) return { lines: [], walkCapped: scan.walkCapped };
    const found = await Promise.all(
      todo.slice(i, i + BATCH).map(async (rel) => {
        const path = join(root, rel);
        try {
          const st = await runtime.stat(path);
          if (!st || st.size > MAX_FILE_BYTES) return [];
          const text = await runtime.readFile(path);
          if (!text.includes(identifier)) return [];
          return mentionsInText(text, word).map((m) => ({ path, ...m }));
        } catch {
          return [];
        }
      }),
    );
    for (const ms of found) rest.push(...ms);
  }
  if (signal?.aborted) return { lines: [], walkCapped: scan.walkCapped };
  return {
    lines: [...first.sort(byPathThenLine), ...rest.sort(byPathThenLine)],
    walkCapped: scan.walkCapped,
  };
}
