import { wordRegex } from "../core/dependents";
import { splitLines } from "../core/position";
import type { ToolContext } from "../core/tool-core";
import {
  applyEdits,
  type Located as Edit,
  type LspPos,
  lineStarts,
  positionAt,
} from "../core/workspace-edit";
import { CancelledError, RequestTimeoutError } from "../lsp/client";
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

type Maps = ReadonlyMap<string, ReturnType<typeof offsets>>;

/** Asks for the references of declarations, in the texts that the server has now. */
function asker(ctx: ToolContext, handle: ServerHandle) {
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
  return { references, pathOf };
}

/** The declarations at their places after the edit. */
const movedTo = (
  declarations: readonly Position[],
  maps: Maps,
  pathOf: (uri: string) => Promise<string>,
): Promise<Position[]> =>
  Promise.all(
    declarations.map(async (d) => ({
      ...d,
      position: maps.get(await pathOf(d.textDocument.uri))?.moved(d.position) ?? d.position,
    })),
  );

/** An edit that leaves the old name beside the new one. */
export const keepsName = (e: Pick<Edit, "newText">, newName: string) => e.newText !== newName;

/** The parts of an edit that keeps the old name: `new: old`, `old: new`, `new as old`. */
function pairOf(text: string, oldName: string, newName: string) {
  // One name can start with the other: `userId: user`.
  const newFirst = text.startsWith(newName) && text.endsWith(oldName);
  const [first, last] = newFirst ? [newName, oldName] : [oldName, newName];
  return { newFirst, between: text.slice(first.length, text.length - last.length) };
}

/** The place of the old name after the edit, for each edit that keeps it. */
export function keptPlaces(
  { after, edits }: Pick<EditedFile, "after" | "edits">,
  oldName: string,
  newName: string,
): Map<Edit, LspPos> {
  const out = new Map<Edit, LspPos>();
  const starts = lineStarts(after);
  let shift = 0;
  for (const e of edits) {
    const { newFirst } = pairOf(e.newText, oldName, newName);
    if (keepsName(e, newName))
      out.set(
        e,
        positionAt(starts, e.start + shift + (newFirst ? e.newText.length - oldName.length : 0)),
      );
    shift += e.newText.length - (e.end - e.start);
  }
  return out;
}

/**
 * The texts before the rename with each shorthand written out (`{ Boom }` as `{ Boom: Boom }`),
 * and where its two names stand. `declared`: the new place of a place of the old text.
 */
function writtenOut(
  { before, edits }: EditedFile,
  isKeyed: (between: string) => boolean,
  oldName: string,
  newName: string,
) {
  const pairs = edits.flatMap((edit) => {
    if (!keepsName(edit, newName)) return [];
    const { newFirst, between } = pairOf(edit.newText, oldName, newName);
    if (!isKeyed(between)) return [];
    return [{ edit, newFirst, between, both: { ...edit, newText: oldName + between + oldName } }];
  });
  const after = applyEdits(
    before,
    pairs.map((p) => p.both),
  );
  const oldLines = lineStarts(before);
  const lines = lineStarts(after);
  let shift = 0;
  const sides = pairs.map(({ edit, newFirst, between, both }) => {
    const key = edit.start + shift;
    const value = key + oldName.length + between.length;
    shift += both.newText.length - (edit.end - edit.start);
    return { edit, newFirst, between, key, value, shift };
  });
  const starts = pairs.map((p) => p.edit.start);
  return {
    after,
    sides: sides.map((s) => ({
      ...s,
      key: positionAt(lines, s.key),
      value: positionAt(lines, s.value),
    })),
    declared(p: LspPos): LspPos {
      const offset = (oldLines[p.line] ?? 0) + p.character;
      const side = sides[lastAt(starts, offset)];
      if (!side) return p;
      if (offset > side.edit.start) return positionAt(lines, offset + side.shift);
      // The shorthand declares the symbol: the server puts the new name on that side.
      return positionAt(lines, side.newFirst ? side.key : side.value);
    },
  };
}

/**
 * Puts the new name on the right side of each edit that keeps the old name (`new: old`): there it
 * is a use of the renamed symbol. TypeScript gives the wrong side for a class, and one side where
 * both are uses (`{ Boom }` typed by the module of `Boom`). The server gets the old texts with
 * each shorthand written out, without a write, and says which sides are uses. Then it gets the
 * edited texts. `wrong`: the places where the new name is no use there, or all of them when the
 * server gives no answer. `foreign`: edits whose old name is of a package
 * (`import { test as check } from "bun:test"`), so no rename goes on from there. No request without
 * an edit that keeps the name.
 */
export async function rightSides(
  ctx: ToolContext,
  handle: ServerHandle,
  declarations: readonly Position[],
  files: readonly EditedFile[],
  oldName: string,
  newName: string,
): Promise<{
  files: readonly EditedFile[];
  wrong: { path: string; line: number }[];
  foreign: ReadonlySet<Edit>;
}> {
  const placesOf = (edits: readonly { path: string; edit: Edit }[]) =>
    linesOf(
      edits.map(({ path, edit }) => {
        const before = files.find((f) => f.path === path)?.before ?? "";
        const start = positionAt(lineStarts(before), edit.start);
        return { path, start, end: start };
      }),
    );
  const kept = files.flatMap(({ path, edits }) =>
    edits.filter((e) => keepsName(e, newName)).map((edit) => ({ path, edit })),
  );
  if (kept.length === 0) return { files, wrong: [], foreign: new Set() };
  const { references, pathOf } = asker(ctx, handle);
  const isKeyed = (between: string) => handle.provider.isKeyed?.(between) ?? false;
  try {
    return await handle.withTexts(new Map(files.map((f) => [f.path, f.before])), async (show) => {
      const sided = async (): Promise<readonly EditedFile[]> => {
        const out = new Map(
          files.map((f) => [f.path, writtenOut(f, isKeyed, oldName, newName)] as const),
        );
        if ([...out.values()].every((o) => o.sides.length === 0)) return files;
        show(new Map([...out].map(([path, o]) => [path, o.after])));
        const at = await Promise.all(
          declarations.map(async (d) => ({
            ...d,
            position: out.get(await pathOf(d.textDocument.uri))?.declared(d.position) ?? d.position,
          })),
        );
        const uses = await references(at);
        return files.map((f) => {
          const texts = new Map(
            out.get(f.path)?.sides.flatMap(({ edit, between, key, value }) => {
              const [k, v] = [key, value].map((p) => uses.has(keyOf(f.path, p)));
              // Neither: the check of the edited text says so.
              if (!k && !v) return [];
              const text =
                k && v ? newName : k ? newName + between + oldName : oldName + between + newName;
              return [[edit, text] as const];
            }),
          );
          if (texts.size === 0) return f;
          const edits = f.edits.map((e) => ({ ...e, newText: texts.get(e) ?? e.newText }));
          return { ...f, edits, after: applyEdits(f.before, edits) };
        });
      };
      /** The edits whose new name is no use of the symbol. */
      const misses = async (now: readonly EditedFile[]) => {
        const maps = new Map(now.map((f) => [f.path, offsets(f, newName)]));
        const uses = await references(await movedTo(declarations, maps, pathOf));
        return now.flatMap(({ path, before, edits }) => {
          const lines = lineStarts(before);
          return edits.flatMap((edit) => {
            if (!keepsName(edit, newName)) return [];
            const at = maps.get(path)?.moved(positionAt(lines, edit.start));
            return at && uses.has(keyOf(path, at)) ? [] : [{ path, edit }];
          });
        });
      };
      /** Asked in the edited texts, where the command of the answer will run. */
      const foreignIn = async (now: readonly EditedFile[]) => {
        const out = new Set<Edit>();
        if (!handle.caps.prepareRename) return out;
        const places = now.flatMap((f) =>
          [...keptPlaces(f, oldName, newName)].map(([edit, position]) => ({
            edit,
            params: { textDocument: { uri: ctx.toFileUri(f.path) }, position },
          })),
        );
        await Promise.all(
          places.map(async ({ edit, params }) => {
            const can = await handle
              .request("textDocument/prepareRename", params, ctx.signal)
              .catch((e: unknown) => {
                if (ctx.signal.aborted || e instanceof RequestTimeoutError) throw e;
                return null; // the server says why it cannot rename there
              });
            if (!can) out.add(edit);
          }),
        );
        return out;
      };
      const now = await sided();
      show(new Map(now.map((f) => [f.path, f.after])));
      const wrong = placesOf(await misses(now));
      return { files: now, wrong, foreign: await foreignIn(now) };
    });
  } catch (e) {
    if (e instanceof CancelledError || ctx.signal.aborted) throw e;
    ctx.logger.warn(`rename: the check of the kept names failed: ${e}`);
    return { files, wrong: placesOf(kept), foreign: new Set() };
  }
}

/**
 * The places where an edited file has an error at the new name that it did not have before: two
 * declarations of one name in a scope, which share no use. `show` gives the server other texts.
 */
async function newErrors(
  ctx: ToolContext,
  handle: ServerHandle,
  files: readonly EditedFile[],
  maps: Maps,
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
  oldName: string,
  newName: string,
): Promise<{ path: string; line: number }[] | undefined> {
  const maps = new Map(files.map((f) => [f.path, offsets(f, newName)]));
  const { references, pathOf } = asker(ctx, handle);
  try {
    return await handle.withTexts(new Map(files.map((f) => [f.path, f.before])), async (show) => {
      /** The uses of what the declarations stand for, at their places after the edit. */
      const aliased = async () => {
        const targets: Position[] = [];
        for (const params of declarations)
          for (const loc of toLocations(
            await handle.request("textDocument/definition", params, ctx.signal),
          )) {
            const [uri, range] =
              "targetUri" in loc ? [loc.targetUri, loc.targetSelectionRange] : [loc.uri, loc.range];
            targets.push({ textDocument: { uri }, position: range.start });
          }
        const uses = await references(targets);
        return new Set(
          [...uses.values()].map((r) => keyOf(r.path, maps.get(r.path)?.moved(r.start) ?? r.start)),
        );
      };
      const expected = new Map<string, Ref>();
      for (const ref of (await references(declarations)).values()) {
        const start = maps.get(ref.path)?.moved(ref.start) ?? ref.start;
        expected.set(keyOf(ref.path, start), { ...ref, start });
      }
      const moved = await movedTo(declarations, maps, pathOf);
      show(new Map(files.map((f) => [f.path, f.after])));
      const now = await references(moved);
      const changed: Ref[] = [];
      for (const [key, ref] of expected) {
        if (now.has(key)) continue;
        // `{ old }` to `{ old: new }` parts the variable from the property: the uses of the
        // property keep the old name and their meaning.
        const map = maps.get(ref.path);
        const { line, character } = ref.start;
        const end = { line, character: character + oldName.length };
        const text = map ? map.textAt({ start: ref.start, end }) : await textIn(ctx, ref);
        if (text !== oldName) changed.push(ref);
      }
      const taken: Ref[] = [];
      for (const [key, ref] of now) {
        if (expected.has(key)) continue;
        const map = maps.get(ref.path);
        if (map?.written(ref.start)) continue;
        // Only a place that has the new name can be taken over. Others are uses that the
        // server knows only now (it loaded one more project for a file opened here).
        const text = map ? map.textAt(ref) : await textIn(ctx, ref);
        if (text.includes(newName)) taken.push(ref);
      }
      if (taken.length > 0) {
        // `export { New as Old }` to `New as New`: the server now also gives the uses of what
        // the alias stands for. They meant it before, so they do not change.
        show(new Map(files.map((f) => [f.path, f.before])));
        const same = await aliased();
        changed.push(...taken.filter((r) => !same.has(keyOf(r.path, r.start))));
        show(new Map(files.map((f) => [f.path, f.after])));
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
