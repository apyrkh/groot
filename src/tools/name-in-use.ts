import { wordRegex } from "../core/dependents";
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import { type Located as Edit, type LspPos, lineStarts, positionAt } from "../core/workspace-edit";
import { CancelledError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import { type Located, type LspLocation, toLocations } from "./common";

/** A file that a rename edits. */
export interface EditedFile {
  path: string;
  before: string;
  after: string;
  /** In order, as offsets in `before`. */
  edits: readonly Edit[];
}

type Position = Located["params"];
interface Ref {
  path: string;
  start: LspPos;
  end: LspPos;
}

const keyOf = (path: string, p: LspPos) => `${path}\0${p.line}:${p.character}`;

/** Index of the last item that starts at or before `offset`, or -1. */
function lastAt(starts: readonly number[], offset: number): number {
  let low = -1;
  let high = starts.length;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if ((starts[mid] as number) <= offset) low = mid;
    else high = mid;
  }
  return low;
}

/** Offsets of one edited file, before and after the edit. */
function offsets(file: EditedFile, newName: string) {
  const oldLines = lineStarts(file.before);
  const newLines = lineStarts(file.after);
  // The new name can be a part of the old one: `userId: user`.
  const nameWord = wordRegex(newName);
  const starts = file.edits.map((e) => e.start);
  const newStarts: number[] = [];
  let shift = 0;
  for (const e of file.edits) {
    newStarts.push(e.start + shift);
    shift += e.newText.length - (e.end - e.start);
  }
  const offsetIn = (lines: readonly number[], p: LspPos) => (lines[p.line] ?? 0) + p.character;
  const textAt = (range: Pick<Ref, "start" | "end">) =>
    file.after.slice(offsetIn(newLines, range.start), offsetIn(newLines, range.end));
  return {
    /** Where a place of the old text is in the new one; an edited place: its new name. */
    moved(p: LspPos): LspPos {
      const offset = offsetIn(oldLines, p);
      const i = lastAt(starts, offset);
      const edit = file.edits[i];
      if (!edit) return p;
      const from = newStarts[i] as number;
      // `new as old` starts with the new name, `old: new` ends with it.
      const inEdit = edit.newText.search(nameWord);
      return positionAt(
        newLines,
        offset === edit.start
          ? from + Math.max(0, inEdit)
          : offset - edit.end + from + edit.newText.length,
      );
    },
    /** True when the file had the new name before the edit. */
    hadName: file.before.search(nameWord) >= 0,
    /** True for a place that the edit itself wrote (also the old name in `new as old`). */
    written(p: LspPos): boolean {
      const offset = offsetIn(newLines, p);
      const i = lastAt(newStarts, offset);
      const edit = file.edits[i];
      return edit !== undefined && offset < (newStarts[i] as number) + edit.newText.length;
    },
    textAt,
    /** True for a range of the new text that is the new name. */
    isName: (range: Pick<Ref, "start" | "end">) => textAt(range) === newName,
  };
}

/** The text of a place in a file that the rename does not edit; names stand on one line. */
async function textIn(ctx: ToolContext, { path, start, end }: Ref): Promise<string> {
  const line = splitLines((await ctx.readText(path)) ?? "")[start.line] ?? "";
  return line.slice(start.character, end.line === start.line ? end.character : undefined);
}

/** One entry per line, by path and line. An edit adds no line break: the lines are the user's. */
function linesOf(refs: readonly Ref[]): { path: string; line: number }[] {
  const lines = new Map(
    refs.map(({ path, start }) => [`${path}:${start.line}`, { path, line: start.line + 1 }]),
  );
  return [...lines.values()].sort((a, b) =>
    a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1,
  );
}

/**
 * The places where an edited file has an error at the new name that it did not have before: two
 * declarations of one name in a scope, which share no use. `show` gives the server other texts.
 */
async function newErrors(
  ctx: ToolContext,
  handle: ServerHandle,
  files: readonly EditedFile[],
  maps: ReadonlyMap<string, ReturnType<typeof offsets>>,
  show: (texts: ReadonlyMap<string, string>) => void,
): Promise<Ref[]> {
  const errorsIn = async (path: string) =>
    (await handle.diagnostics(path, ctx.signal)).items.filter((d) => (d.severity ?? 1) === 1);
  const found: { ref: Ref; key: string }[] = [];
  for (const { path } of files) {
    const map = maps.get(path);
    if (!map?.hadName) continue;
    for (const { range, code } of await errorsIn(path))
      if (map.isName(range))
        found.push({ ref: { path, ...range }, key: `${keyOf(path, range.start)} ${code}` });
  }
  if (found.length === 0) return [];
  // All texts at once: a file must not be checked against the other half of the rename.
  show(new Map(files.map((f) => [f.path, f.before])));
  const old = new Set<string>();
  for (const path of new Set(found.map((f) => f.ref.path)))
    for (const { range, code } of await errorsIn(path))
      old.add(`${keyOf(path, maps.get(path)?.moved(range.start) ?? range.start)} ${code}`);
  return found.flatMap(({ ref, key }) => (old.has(key) ? [] : [ref]));
}

/**
 * The places whose meaning a rename would change, by path and line: a renamed place that no
 * longer means the renamed symbol, or another use of the new name that starts to mean it. The
 * server gets the edited texts without a write, and its references before and after must be the
 * same places. Then it must see no new error at the new name (two declarations that clash, but
 * share no use). Undefined when the server gives no answer to compare.
 *
 * `declarations`: every place where the symbol is declared (a type and a value of one name have
 * references of their own).
 */
export async function changedMeanings(
  ctx: ToolContext,
  handle: ServerHandle,
  declarations: readonly Position[],
  files: readonly EditedFile[],
  newName: string,
): Promise<{ path: string; line: number }[] | undefined> {
  const maps = new Map(files.map((f) => [f.path, offsets(f, newName)]));
  const paths = new Map<string, string>();
  const pathOf = async (uri: string) => {
    let path = paths.get(uri);
    if (path === undefined) {
      path = await ctx.realpath(ctx.fromFileUri(uri));
      paths.set(uri, path);
    }
    return path;
  };
  const references = async (at: readonly Position[]) => {
    const refs = new Map<string, Ref>();
    for (const params of at) {
      const raw = await handle.request<LspLocation[] | null>(
        "textDocument/references",
        { ...params, context: { includeDeclaration: true } },
        ctx.signal,
      );
      const found = toLocations(raw) as LspLocation[];
      if (found.length === 0) throw new Error("no references at the declaration");
      for (const { uri, range } of found) {
        const path = await pathOf(uri);
        refs.set(keyOf(path, range.start), { path, ...range });
      }
    }
    return refs;
  };
  try {
    return await handle.withTexts(new Map(files.map((f) => [f.path, f.before])), async (show) => {
      const expected = new Map<string, Ref>();
      for (const ref of (await references(declarations)).values()) {
        const start = maps.get(ref.path)?.moved(ref.start) ?? ref.start;
        expected.set(keyOf(ref.path, start), { ...ref, start });
      }
      const moved = await Promise.all(
        declarations.map(async (d) => ({
          ...d,
          position: maps.get(await pathOf(d.textDocument.uri))?.moved(d.position) ?? d.position,
        })),
      );
      show(new Map(files.map((f) => [f.path, f.after])));
      const now = await references(moved);
      const changed = [...expected].flatMap(([key, ref]) => (now.has(key) ? [] : [ref]));
      for (const [key, ref] of now) {
        if (expected.has(key)) continue;
        const map = maps.get(ref.path);
        if (map?.written(ref.start)) continue;
        // Only a place that has the new name can be taken over. Others are uses that the
        // server knows only now (it loaded one more project for a file opened here).
        const text = map ? map.textAt(ref) : await textIn(ctx, ref);
        if (text.includes(newName)) changed.push(ref);
      }
      if (changed.length === 0) changed.push(...(await newErrors(ctx, handle, files, maps, show)));
      return linesOf(changed);
    });
  } catch (e) {
    if (e instanceof CancelledError || ctx.signal.aborted) throw e;
    ctx.logger.warn(`rename: the check of the new name failed: ${e}`);
    return undefined;
  }
}
