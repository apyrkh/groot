import { ignoredSegment } from "./ignored";
import { isInside, relative } from "./paths";
import { isIdent } from "./position";

// Pure handling of an LSP WorkspaceEdit: parse, validate, apply to text. No I/O.

export interface LspPos {
  line: number;
  character: number;
}
export interface TextEdit {
  range: { start: LspPos; end: LspPos };
  newText: string;
}

export interface FileEdits {
  /** Absolute path. */
  path: string;
  edits: TextEdit[];
}

export type Parsed =
  | {
      ok: true;
      files: FileEdits[];
      /** Edits left out by `EditRules.dropEdit`, when any: how many, in how many files. */
      dropped?: { edits: number; files: number };
    }
  | { ok: false; error: string };

export interface EditRules {
  root: string;
  /** A path as it is printed; relative to the root when not given. */
  shown?(path: string): string;
  /** Path segments that may never be edited. */
  protectedDirs: readonly string[];
  fromFileUri(uri: string): string;
  /** Realpath of an existing file (symlinks resolved); identity when unknown. */
  realpath(path: string): Promise<string>;
  /**
   * The file move the client itself makes (the move operation): edits that name the new path
   * (which does not exist yet) apply to the old one. Absolute paths.
   */
  clientMove?: { from: string; to: string };
  /**
   * True for an edit to leave out (absolute real path). Asked before the path checks, so a
   * file whose edits are all left out is never refused or edited.
   */
  dropEdit?(path: string, edit: TextEdit): Promise<boolean>;
}

const shown = (rules: EditRules, path: string) =>
  rules.shown ? rules.shown(path) : relative(rules.root, path);

const key = (e: TextEdit) =>
  `${e.range.start.line}:${e.range.start.character}-${e.range.end.line}:${e.range.end.character}`;

/** Where a path may not be edited (outside the root, a protected dir), or undefined. */
function refusedPath(path: string, rules: EditRules): string | undefined {
  if (!isInside(path, rules.root)) {
    return `rename refused: edit outside the workspace root: ${path}`;
  }
  const bad = ignoredSegment(rules.root, path, rules.protectedDirs);
  if (bad !== undefined) {
    const what = rules.clientMove ? "the file is used in" : "the symbol is used in";
    return `rename refused: ${what} ${shown(rules, path)} (under ${bad}); groot does not edit that`;
  }
  return undefined;
}

/**
 * Groups the text edits of a WorkspaceEdit per file. Fails on resource operations, paths outside
 * the root or in a protected directory, and overlapping edits. `documentChanges`, when present, wins over `changes`.
 */
export async function parseWorkspaceEdit(edit: unknown, rules: EditRules): Promise<Parsed> {
  const raw = new Map<string, TextEdit[]>();
  const add = (uri: string, edits: TextEdit[]) => {
    const list = raw.get(uri) ?? [];
    list.push(...edits);
    raw.set(uri, list);
  };
  const we = (edit ?? {}) as {
    changes?: Record<string, TextEdit[]>;
    documentChanges?: Record<string, unknown>[];
  };
  if (!we.documentChanges?.length)
    for (const [uri, edits] of Object.entries(we.changes ?? {})) add(uri, edits);
  for (const dc of we.documentChanges ?? []) {
    if (typeof dc.kind === "string") {
      const what =
        dc.kind === "rename" ? `rename of ${dc.oldUri} to ${dc.newUri}` : `${dc.kind} of ${dc.uri}`;
      return {
        ok: false,
        error: `rename refused: the server wants a file operation (${what}); only text edits are supported`,
      };
    }
    const doc = dc.textDocument as { uri: string } | undefined;
    if (!doc) continue;
    add(
      doc.uri,
      // Raw JSON of the server: the protocol says these are text edits.
      ((dc.edits as Record<string, unknown>[]) ?? []).map((e) => e as unknown as TextEdit),
    );
  }

  const toPath = async (uri: string) => {
    try {
      return await rules.realpath(rules.fromFileUri(uri));
    } catch {
      return undefined;
    }
  };

  const byPath = new Map<string, TextEdit[]>();
  const droppedIn = new Set<string>();
  const droppedKeys = new Set<string>();
  let dropped = 0;
  for (const [uri, all] of raw) {
    const move = rules.clientMove;
    const path = move && rules.fromFileUri(uri) === move.to ? move.from : await toPath(uri);
    if (path === undefined) {
      return { ok: false, error: `rename refused: edit for a non-file target ${uri}` };
    }
    const edits: TextEdit[] = [];
    for (const e of all) {
      if (rules.dropEdit && (await rules.dropEdit(path, e))) {
        const k = `${path}\0${key(e)}=${e.newText}`;
        if (!droppedKeys.has(k)) dropped++;
        droppedKeys.add(k);
        droppedIn.add(path);
      } else edits.push(e);
    }
    if (edits.length === 0 && all.length > 0) continue;
    const refused = refusedPath(path, rules);
    if (refused) return { ok: false, error: refused };
    const list = byPath.get(path) ?? [];
    list.push(...edits);
    byPath.set(path, list);
  }

  const files: FileEdits[] = [];
  for (const path of [...byPath.keys()].sort()) {
    const seen = new Set<string>();
    const edits = (byPath.get(path) as TextEdit[]).filter((e) => {
      const k = `${key(e)}=${e.newText}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    edits.sort(
      (a, b) =>
        a.range.start.line - b.range.start.line ||
        a.range.start.character - b.range.start.character,
    );
    for (let i = 1; i < edits.length; i++) {
      const prev = (edits[i - 1] as TextEdit).range.end;
      const cur = (edits[i] as TextEdit).range.start;
      if (cur.line < prev.line || (cur.line === prev.line && cur.character < prev.character)) {
        return {
          ok: false,
          error: `rename refused: overlapping edits in ${shown(rules, path)} at line ${cur.line + 1}`,
        };
      }
    }
    files.push({ path, edits });
  }
  return dropped === 0
    ? { ok: true, files }
    : { ok: true, files, dropped: { edits: dropped, files: droppedIn.size } };
}

/** 0-based start offset of every line (LF, CRLF and CR end a line). */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
    if (c === 13 || c === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetOf(text: string, starts: readonly number[], p: LspPos): number | undefined {
  const start = starts[p.line];
  if (start === undefined) return undefined;
  const next = starts[p.line + 1] ?? text.length + 1;
  // The line end excludes the line break; a position past it is clamped by the LSP rules.
  let end = next === text.length + 1 ? text.length : next;
  while (end > start && (text.charCodeAt(end - 1) === 10 || text.charCodeAt(end - 1) === 13)) end--;
  return Math.min(start + p.character, end);
}

/** The line ending at the first line break of the text ("\n" when it has none). */
export function eolOf(text: string): string {
  const m = /\r\n|\r|\n/.exec(text);
  return m ? m[0] : "\n";
}

export interface Located {
  start: number;
  end: number;
  newText: string;
}

/**
 * Offsets of each edit in `text`; undefined when a range lies outside the text. A caller that
 * asks for one edit at a time passes the `lineStarts` of the text: finding them reads all of it.
 */
export function locateEdits(
  text: string,
  edits: readonly TextEdit[],
  starts: readonly number[] = lineStarts(text),
): Located[] | undefined {
  const out: Located[] = [];
  for (const e of edits) {
    const start = offsetOf(text, starts, e.range.start);
    const end = offsetOf(text, starts, e.range.end);
    if (start === undefined || end === undefined || end < start) return undefined;
    out.push({ start, end, newText: e.newText });
  }
  return out;
}

/** Applies sorted, non-overlapping edits; line breaks in new text follow the file. */
export function applyEdits(text: string, located: readonly Located[]): string {
  const eol = eolOf(text);
  const parts: string[] = [];
  let from = 0;
  for (const e of located) {
    parts.push(text.slice(from, e.start), e.newText.replace(/\r\n|\r|\n/g, eol));
    from = e.end;
  }
  parts.push(text.slice(from));
  return parts.join("");
}

/** The position of `offset`, from the `lineStarts` of its text. */
export function positionAt(starts: readonly number[], offset: number): LspPos {
  // The last line that starts at or before the offset.
  let line = 0;
  let end = starts.length;
  while (end - line > 1) {
    const mid = (line + end) >> 1;
    if ((starts[mid] as number) <= offset) line = mid;
    else end = mid;
  }
  return { line, character: offset - (starts[line] as number) };
}

/**
 * Splits an edit that covers several uses of `oldName` (some servers merge the edits of one file
 * into one wide edit) into one edit per use, when the only change in it is `oldName` to `newName`
 * at whole-identifier places. Other edits are kept as they are, so the caller's checks still see
 * them.
 */
export function splitWideEdits(
  text: string,
  edits: readonly TextEdit[],
  oldName: string,
  newName: string,
): TextEdit[] {
  const starts = lineStarts(text);
  const eol = eolOf(text);
  const out: TextEdit[] = [];
  for (const e of edits) {
    const at = locateEdits(text, [e], starts)?.[0];
    const old = at ? text.slice(at.start, at.end) : oldName;
    if (!at || old === oldName || oldName === "") {
      out.push(e);
      continue;
    }
    const uses: number[] = [];
    for (let i = old.indexOf(oldName); i >= 0; i = old.indexOf(oldName, i + oldName.length)) {
      const before = old[i - 1] ?? (at.start > 0 ? text[at.start - 1] : undefined);
      const after = old[i + oldName.length] ?? text[at.end];
      if ((before && isIdent(before)) || (after && isIdent(after))) continue;
      uses.push(i);
    }
    let renamed = "";
    let from = 0;
    for (const i of uses) {
      renamed += old.slice(from, i) + newName;
      from = i + oldName.length;
    }
    renamed += old.slice(from);
    if (uses.length === 0 || renamed !== e.newText.replace(/\r\n|\r|\n/g, eol)) {
      out.push(e);
      continue;
    }
    for (const i of uses) {
      const start = at.start + i;
      out.push({
        range: {
          start: positionAt(starts, start),
          end: positionAt(starts, start + oldName.length),
        },
        newText: newName,
      });
    }
  }
  return out;
}
