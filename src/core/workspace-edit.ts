import { isInside, relative } from "./paths";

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

export type Parsed = { ok: true; files: FileEdits[] } | { ok: false; error: string };

export interface EditRules {
  root: string;
  /** Path segments that may never be edited. */
  protectedDirs: readonly string[];
  fromFileUri(uri: string): string;
  /** Realpath of an existing file (symlinks resolved); identity when unknown. */
  realpath(path: string): Promise<string>;
  /** Accept file renames (the engine asked for them). */
  fileRenames?: boolean;
  /** What is at a path, for the file rename checks. */
  pathKind?(path: string): Promise<"file" | "dir" | undefined>;
}

/** The first path segment below `root` that is one of `dirs`, if any. */
export function protectedSegment(
  root: string,
  path: string,
  dirs: readonly string[],
): string | undefined {
  return relative(root, path)
    .split("/")
    .find((s) => dirs.includes(s));
}

const key = (e: TextEdit) =>
  `${e.range.start.line}:${e.range.start.character}-${e.range.end.line}:${e.range.end.character}`;

/** Where a path may not be edited (outside the root, a protected dir), or undefined. */
function refusedPath(path: string, rules: EditRules): string | undefined {
  if (!isInside(path, rules.root)) {
    return `rename refused: edit outside the workspace root: ${path}`;
  }
  const bad = protectedSegment(rules.root, path, rules.protectedDirs);
  if (bad !== undefined) {
    return `rename refused: the symbol is used in ${relative(rules.root, path)} (under ${bad}); groot does not edit that`;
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
  if (!we.documentChanges)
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
    const refused = refusedPath(from, rules) ?? refusedPath(to, rules);
    if (refused) return { ok: false, error: refused };
    const what = `the server wants to rename ${relative(rules.root, from)} to ${relative(rules.root, to)}`;
    if ((await rules.pathKind?.(from)) !== "file") {
      return {
        ok: false,
        error: `rename refused: ${what}, which is not an existing file (folder renames are not supported)`,
      };
    }
    if ((await rules.pathKind?.(to)) !== undefined) {
      return {
        ok: false,
        error: `rename refused: ${what}, but ${relative(rules.root, to)} exists`,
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
  for (const [uri, edits] of raw) {
    let path = await toPath(uri);
    if (path === undefined) {
      return { ok: false, error: `rename refused: edit for a non-file target ${uri}` };
    }
    path = movedFrom.get(path) ?? path;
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
          error: `rename refused: overlapping edits in ${relative(rules.root, path)} at line ${cur.line + 1}`,
        };
      }
    }
    const to = moveTo.get(path);
    files.push({ path, edits, ...(to !== undefined ? { moveTo: to } : {}) });
  }
  return { ok: true, files };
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
