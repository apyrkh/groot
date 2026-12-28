import { type ShownMentions, unreadNote } from "../../core/mentions";
import { q } from "../../core/notes";
import { displayPath, joinLines, type PathBase } from "./shared";

export const MAX_FILES = 30;
export const MAX_POSITIONS = 8;
export const MAX_MENTIONS = 10;
export const MAX_MENTION_CHARS = 100;

export interface RenameFile {
  /** Absolute path. */
  path: string;
  /** 1-based positions in the text before the rename, in order. */
  positions: readonly { line: number; column: number }[];
  /**
   * Where the old name stays (`new as old`, `old: new`), so code that uses that name is not
   * renamed: in the text after the rename when it is applied, else before.
   */
  kept?: readonly { line: number; column: number }[];
}

export interface RenameInput {
  root: PathBase;
  oldName: string;
  newName: string;
  /** Sorted by path. */
  files: readonly RenameFile[];
  applied: boolean;
  /** Lines that still use the old name, outside the edits, in the order to show. */
  mentions?: ShownMentions;
  notes?: readonly string[];
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One line per file with its edit positions, in the given order, with the caps. */
export function fileLines(root: PathBase, files: readonly RenameFile[]): string[] {
  const out: string[] = [];
  for (const f of files.slice(0, MAX_FILES)) {
    const shown = f.positions.slice(0, MAX_POSITIONS).map((p) => `${p.line}:${p.column}`);
    const more = f.positions.length - shown.length;
    out.push(
      `${displayPath(root, f.path)}: ${shown.join(", ")}${more > 0 ? ` +${more} more` : ""}`,
    );
  }
  if (files.length > MAX_FILES) {
    const rest = files.slice(MAX_FILES);
    const n = rest.reduce((s, f) => s + f.positions.length, 0);
    out.push(`+${plural(rest.length, "more file")} (${plural(n, "edit")}) not listed`);
  }
  return out;
}

export function formatRename(input: RenameInput): string {
  const { root, files } = input;
  const edits = files.reduce((n, f) => n + f.positions.length, 0);
  const verb = input.applied ? "Renamed" : "Would rename";
  const state = input.applied ? "applied" : "dry run, nothing written";
  const out = [
    `${verb} ${input.oldName} → ${input.newName}: ${plural(edits, "edit")} in ${plural(files.length, "file")} (${state})`,
  ];
  out.push(...fileLines(root, files));
  // The last one of a line first: a rename there does not move the columns before it.
  const kept = files.flatMap((f) =>
    [...(f.kept ?? [])]
      .sort((a, b) => a.line - b.line || b.column - a.column)
      .map((p) => `${displayPath(root, f.path)}:${p.line}:${p.column}`),
  );
  if (kept.length > 0) out.push(...keptLines(input, kept));
  if (input.mentions) {
    out.push(...mentionLines(root, input.oldName, input.mentions, "text mentions not renamed"));
  }
  if (input.mentions?.unread)
    out.push(unreadNote(input.mentions.unread, (p) => displayPath(root, p), "not renamed"));
  out.push(...(input.notes ?? []));
  return joinLines(out);
}

/** The note for the places that keep the old name, with the commands that go on from there. */
function keptLines({ oldName, newName, applied }: RenameInput, kept: readonly string[]): string[] {
  const shown = kept.slice(0, MAX_POSITIONS);
  const more = kept.length > shown.length ? `+${kept.length - shown.length} more` : "";
  const rest = "code that uses it there is not renamed";
  if (!applied)
    return [`(old name would be kept at ${shown.join(", ")}${more && ` ${more}`}; ${rest})`];
  const command = (place: string) => `groot rename ${[oldName, newName, place].map(q).join(" ")}`;
  const [only] = kept;
  if (kept.length === 1 && only !== undefined)
    return [`(old name kept at ${only}; ${rest}; to go on: ${command(only)})`];
  return [
    `(old name kept at ${kept.length} places; ${rest}; to go on, run one:)`,
    ...shown.map(command),
    ...(more ? [more] : []),
  ];
}

const fileCount = (lines: readonly { path: string }[]) => new Set(lines.map((m) => m.path)).size;

/** Cuts a long line to MAX_MENTION_CHARS, moving the window so the first `name` stays visible. */
function cutLine(text: string, name: string): string {
  if (text.length <= MAX_MENTION_CHARS) return text;
  const at = text.indexOf(name);
  const start =
    at + name.length <= MAX_MENTION_CHARS
      ? 0
      : Math.min(Math.max(0, at - 20), text.length - MAX_MENTION_CHARS);
  const end = start + MAX_MENTION_CHARS;
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

/** The mentions block: `header (N lines in M files):`, the lines, and the cut. */
export function mentionLines(
  root: PathBase,
  name: string,
  { lines, walkCapped }: ShownMentions,
  header: string,
): string[] {
  if (lines.length === 0) return [];
  const out = [
    `${header} (${plural(lines.length, "line")} in ${plural(fileCount(lines), "file")}):`,
  ];
  for (const m of lines.slice(0, MAX_MENTIONS)) {
    out.push(`${displayPath(root, m.path)}:${m.line}: ${cutLine(m.text.trim(), name)}`);
  }
  const rest = lines.slice(MAX_MENTIONS);
  if (rest.length > 0) out.push(`+${rest.length} more in ${plural(fileCount(rest), "file")}`);
  if (walkCapped) out.push("(text search stopped at the walk limit; more mentions may exist)");
  return out;
}
