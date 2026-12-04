import type { MentionsResult } from "../../core/mentions";
import { type EditErrors, editErrorLines } from "./edit-errors";
import { fileLines, mentionLines, plural, type RenameFile } from "./rename";
import { displayPath, joinLines } from "./shared";

export interface MoveInput {
  root: string;
  /** Absolute old and new path of the moved file. */
  from: string;
  to: string;
  /** Edited files, sorted by path; the moved file under its old path. */
  files: readonly RenameFile[];
  applied: boolean;
  /** Lines that still name the old module path, in the order to show. */
  mentions?: MentionsResult;
  /** Text every mention holds: the cut of a long line keeps it in view. */
  mentionText: string;
  /** New errors in the written files (applied only). */
  errors?: EditErrors;
  notes?: readonly string[];
}

export function formatMove(input: MoveInput): string {
  const { root } = input;
  const files = input.files.filter((f) => f.positions.length > 0);
  const edits = files.reduce((n, f) => n + f.positions.length, 0);
  const verb = input.applied ? "Moved" : "Would move";
  const state = input.applied ? "applied" : "dry run, nothing written";
  const where = files.length > 0 ? ` in ${plural(files.length, "file")}` : "";
  const out = [
    `${verb} ${displayPath(root, input.from)} → ${displayPath(root, input.to)}: ${plural(edits, "edit")}${where} (${state})`,
    ...fileLines(root, files),
  ];
  if (input.mentions) {
    out.push(...mentionLines(root, input.mentionText, input.mentions, "text mentions not updated"));
  }
  if (input.errors) out.push(...editErrorLines(input.errors, "new"));
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
