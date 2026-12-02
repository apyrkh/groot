import { displayPath, joinLines } from "./shared";

export const MAX_FILES = 30;
export const MAX_POSITIONS = 8;

export interface RenameFile {
  /** Absolute path. */
  path: string;
  /** 1-based positions in the text before the rename, in order. */
  positions: readonly { line: number; column: number }[];
  /**
   * Edits whose text is more than the new name (`new as old`, `old: new`): the old name
   * stays there, so code that uses that name is not renamed.
   */
  kept?: readonly { line: number; column: number }[];
  /** Absolute new path when the rename also renames this file. */
  moveTo?: string;
}

export interface RenameInput {
  root: string;
  oldName: string;
  newName: string;
  /** Sorted by path. */
  files: readonly RenameFile[];
  applied: boolean;
  notes?: readonly string[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function formatRename(input: RenameInput): string {
  const { root, files } = input;
  const edits = files.reduce((n, f) => n + f.positions.length, 0);
  const verb = input.applied ? "Renamed" : "Would rename";
  const state = input.applied ? "applied" : "dry run, nothing written";
  const out = [
    `${verb} ${input.oldName} → ${input.newName}: ${plural(edits, "edit")} in ${plural(files.length, "file")} (${state})`,
  ];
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
  for (const f of files) {
    if (f.moveTo !== undefined) {
      out.push(`file ${displayPath(root, f.path)} → ${displayPath(root, f.moveTo)}`);
    }
  }
  const kept = files.flatMap((f) =>
    (f.kept ?? []).map((p) => `${displayPath(root, f.path)}:${p.line}:${p.column}`),
  );
  if (kept.length > 0) {
    const shown = kept.slice(0, MAX_POSITIONS);
    const more = kept.length - shown.length;
    out.push(
      `(old name kept at ${shown.join(", ")}${more > 0 ? ` +${more} more` : ""}; code that uses it there is not renamed — rename at that place to go on)`,
    );
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
