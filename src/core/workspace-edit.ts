import { type BesideRule, ignoredSegment } from "./ignored";
import { basename, extname, isInside, relative } from "./paths";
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
  /** Set when the server also renames this file: the new absolute path. */
  moveTo?: string;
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
  /** Folders protected only next to a build file (needs `pathKind`). */
  protectedBeside?: BesideRule;
  fromFileUri(uri: string): string;
  /** Realpath of an existing file (symlinks resolved); identity when unknown. */
  realpath(path: string): Promise<string>;
  /** Accept file renames (the engine asked for them). */
  fileRenames?: boolean;
  /** What is at a path, for the file rename checks. */
  pathKind?(path: string): Promise<"file" | "dir" | undefined>;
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
async function refusedPath(path: string, rules: EditRules): Promise<string | undefined> {
  if (!isInside(path, rules.root)) {
    return `rename refused: edit outside the workspace root: ${path}`;
  }
  const bad = await ignoredSegment(
    rules.root,
    path,
    rules.protectedDirs,
    rules.pathKind ? rules.protectedBeside : undefined,
    async (p) => rules.pathKind?.(p) ?? Promise.resolve(undefined),
  );
  if (bad !== undefined) {
    const what = rules.clientMove ? "the file is used in" : "the symbol is used in";
    return `rename refused: ${what} ${shown(rules, path)} (under ${bad}); groot does not edit that`;
  }
  return undefined;
}

/**
 * Groups the text edits of a WorkspaceEdit per file. Fails on resource operations (a file
 * rename is accepted under `rules.fileRenames`), paths outside the root or in a protected
 * directory, and overlapping edits. `documentChanges`, when present, wins over `changes`.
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
  const renames: { oldUri: string; newUri: string }[] = [];
  if (!we.documentChanges?.length)
    for (const [uri, edits] of Object.entries(we.changes ?? {})) add(uri, edits);
  for (const dc of we.documentChanges ?? []) {
    if (dc.kind === "rename" && rules.fileRenames) {
      renames.push({ oldUri: String(dc.oldUri), newUri: String(dc.newUri) });
      continue;
    }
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

  // File renames: new path -> old path, so edits that name either path meet in one file.
  const movedFrom = new Map<string, string>();
  const moveTo = new Map<string, string>();
  for (const r of renames) {
    const from = await toPath(r.oldUri);
    const to = await toPath(r.newUri);
    if (from === undefined || to === undefined) {
      return { ok: false, error: `rename refused: file rename of a non-file target ${r.oldUri}` };
    }
    const refused = (await refusedPath(from, rules)) ?? (await refusedPath(to, rules));
    if (refused) return { ok: false, error: refused };
    const what = `the server wants to rename ${shown(rules, from)} to ${shown(rules, to)}`;
    if ((await rules.pathKind?.(from)) !== "file") {
      return {
        ok: false,
        error: `rename refused: ${what}, which is not an existing file (folder renames are not supported)`,
      };
    }
    const toKind = await rules.pathKind?.(to);
    if (toKind !== undefined) {
      // The same file on a case-insensitive file system (macOS, Windows): Foo to FOO.
      const caseOnly = toKind === "file" && from !== to && from.toLowerCase() === to.toLowerCase();
      const name = basename(to);
      const stem = name.slice(0, name.length - extname(name).length);
      return {
        ok: false,
        error: caseOnly
          ? `rename refused: ${what}, which changes only the letter case, and ${name} exists. On a case-insensitive file system (macOS, Windows) that is the same file. Nothing was written. Rename in two steps instead: first to a temporary name (for example ${stem}Tmp), then to the final name`
          : `rename refused: ${what}, but ${shown(rules, to)} exists`,
      };
    }
    if (moveTo.has(from) || movedFrom.has(to)) {
      return { ok: false, error: `rename refused: ${what} more than once` };
    }
    moveTo.set(from, to);
    movedFrom.set(to, from);
  }

  const byPath = new Map<string, TextEdit[]>();
  for (const from of moveTo.keys()) byPath.set(from, []);
  const droppedIn = new Set<string>();
  const droppedKeys = new Set<string>();
  let dropped = 0;
  for (const [uri, all] of raw) {
    const move = rules.clientMove;
    let path = move && rules.fromFileUri(uri) === move.to ? move.from : await toPath(uri);
    if (path === undefined) {
      return { ok: false, error: `rename refused: edit for a non-file target ${uri}` };
    }
    path = movedFrom.get(path) ?? path;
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
    const refused = await refusedPath(path, rules);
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
    const to = moveTo.get(path);
    files.push({ path, edits, ...(to !== undefined ? { moveTo: to } : {}) });
  }
  return dropped === 0
    ? { ok: true, files }
    : { ok: true, files, dropped: { edits: dropped, files: droppedIn.size } };
}

/** 0-based start offset of every line (LF, CRLF and CR end a line). */
function lineStarts(text: string): number[] {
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

/** Offsets of each edit in `text`; undefined when a range lies outside the text. */
export function locateEdits(text: string, edits: readonly TextEdit[]): Located[] | undefined {
  const starts = lineStarts(text);
  const out: Located[] = [];
  for (const e of edits) {
    const start = offsetOf(text, starts, e.range.start);
    const end = offsetOf(text, starts, e.range.end);
    if (start === undefined || end === undefined || end < start) return undefined;
    out.push({ start, end, newText: e.newText });
  }
  return out;
}

/** Applies sorted, non-overlapping edits from the end; line breaks in new text follow the file. */
export function applyEdits(text: string, located: readonly Located[]): string {
  const eol = eolOf(text);
  let out = text;
  for (const e of [...located].reverse()) {
    out = out.slice(0, e.start) + e.newText.replace(/\r\n|\r|\n/g, eol) + out.slice(e.end);
  }
  return out;
}

function positionAt(starts: readonly number[], offset: number): LspPos {
  let line = 0;
  while (line + 1 < starts.length && (starts[line + 1] as number) <= offset) line++;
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
    const at = locateEdits(text, [e])?.[0];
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
