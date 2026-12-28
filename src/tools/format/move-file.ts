import { type ShownMentions, unreadNote } from "../../core/mentions";
import { fileLines, mentionLines, plural, type RenameFile } from "./rename";
import { displayPath, joinLines, type PathBase } from "./shared";

export interface MoveInput {
  root: PathBase;
  /** Absolute old and new path of the moved file. */
  from: string;
  to: string;
  /** Edited files, sorted by path; the moved file under its old path. */
  files: readonly RenameFile[];
  applied: boolean;
  /** Lines that still name the old module path, in the order to show. */
  mentions?: ShownMentions;
  /** Text every mention holds: the cut of a long line keeps it in view. */
  mentionText: string;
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
  if (input.mentions?.unread)
    out.push(unreadNote(input.mentions.unread, (p) => displayPath(root, p), "not updated"));
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
