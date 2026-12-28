import type { ArgSpec } from "../core/args";
import type { DependentsResult } from "../core/dependents";
import { partlyLeft } from "../core/gaps";
import type { LeftOut } from "../core/ignored";
import type { MentionsResult } from "../core/mentions";
import {
  besideRenameNote,
  gapNotes,
  filesUnreadRefusal,
  keptSideNote,
  keptSideRefusal,
  loadingRefusal,
  nameInUseNote,
  nameInUseRefusal,
  notScannedNote,
  partlyRefusal,
  unsearchedRefusal,
} from "../core/notes";
import { isInside, relative, resolve } from "../core/paths";
import type { ToolContext, ToolResult, ToolSpec } from "../core/tool-core";
import {
  applyEdits,
  type FileEdits,
  lineStarts,
  type LspPos,
  locateEdits,
  parseWorkspaceEdit,
  positionAt,
  splitWideEdits,
} from "../core/workspace-edit";
import type { FileWrite } from "../core/write-files";
import { CancelledError, RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import {
  isResult,
  type Located,
  locate,
  positionArgs,
  toLocations,
  writtenMeanwhile,
} from "./common";
import { fileLocal } from "./enclosing";
import { formatRename, type RenameFile } from "./format/rename";
import { type EditedFile, changedMeanings, keptPlaces, rightSides } from "./name-in-use";
import { displayPath, type PathBase, showPaths } from "./format/shared";

const renameArgs: readonly ArgSpec[] = [
  { name: "newName", type: "string", required: true },
  {
    name: "dryRun",
    type: "boolean",
    default: false,
  },
];

const err = (text: string): ToolResult => ({ text, isError: true });

/** Error text without the JSON-RPC wrapper ("Request x failed with message: ..."). */
const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Request \S+ failed with message: /, "");

type LspRangeLike = { start: LspPos; end: LspPos };
type PrepareResult =
  LspRangeLike | { range: LspRangeLike; placeholder?: string } | { defaultBehavior: boolean };

/**
 * The text `prepareRename` says will be renamed: the source text of its range (that is what
 * every edit replaces), else the placeholder (it can be a display name).
 */
function nameFromPrepare(prep: PrepareResult, text: string): string | undefined {
  const range = "range" in prep ? prep.range : "start" in prep ? prep : undefined;
  if (range && range.start.line === range.end.line) {
    const at = locateEdits(text, [{ range, newText: "" }])?.[0];
    const name = at && text.slice(at.start, at.end);
    if (name) return name;
  }
  if ("placeholder" in prep && typeof prep.placeholder === "string" && prep.placeholder !== "") {
    return prep.placeholder;
  }
  return undefined;
}

export const renameTool: ToolSpec = {
  name: "rename",
  args: [...positionArgs, ...renameArgs],
  async run(ctx, args) {
    const newName = args.newName as string;
    const dryRun = args.dryRun === true;
    if (newName === "" || /\s/.test(newName)) {
      return err("bad new name: must not be empty or contain whitespace");
    }
    // Real paths: a symlink to a file outside is outside, a symlinked spelling of the root is not.
    const realFile = await ctx.realpath(resolve(ctx.root, args.file as string));
    if (!isInside(realFile, await ctx.realpath(ctx.root))) {
      return err(`the file is outside the workspace root: ${ctx.shown(args.file as string)}`);
    }
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;
    const base = ctx.base(handle.root);

    let warmingMs = found.server.warmingMs;
    const notes = [...found.notes];
    let deps: DependentsResult | undefined;
    if (warmingMs === undefined && found.symbol !== "") {
      deps = await ctx.openDependents(handle, found.symbol);
      if (!deps.ready) warmingMs = deps.ms;
      if (deps.unsearched.length > 0 && !dryRun) {
        const files = deps.unsearched.map((f) => ({ ...f, path: displayPath(base, f.path) }));
        return err(unsearchedRefusal(files, found.symbol, deps.tooMany));
      }
    }
    if (warmingMs !== undefined && !dryRun) return err(loadingRefusal("rename", warmingMs));

    const leftOut = await ctx.leftOut(handle);
    const target = await declarationOf(ctx, found, leftOut);

    // The documents may have changed while the dependents loaded: ask on the newest state.
    let oldName = found.symbol;
    if (handle.caps.prepareRename) {
      let prep: PrepareResult | null;
      try {
        prep = await handle.request<PrepareResult | null>(
          "textDocument/prepareRename",
          target.params,
          ctx.signal,
        );
      } catch (e) {
        if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
        return err(`cannot rename here (${found.at.line}:${found.at.column}): ${message(e)}`);
      }
      if (prep === null || prep === undefined) {
        return err(
          `cannot rename here (${found.at.line}:${found.at.column}): not a renameable symbol`,
        );
      }
      oldName = nameFromPrepare(prep, target.text) ?? oldName;
    }
    if (oldName === newName)
      return err(`new name is the same as the old name (${oldName}); nothing to do`);
    const invalid = handle.provider.validateNewName?.(newName, oldName);
    if (invalid) return err(`bad new name: ${invalid}`);

    let edit: unknown;
    try {
      edit = await handle.request("textDocument/rename", { ...target.params, newName }, ctx.signal);
    } catch (e) {
      if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
      return err(`rename refused by the server: ${message(e)}`);
    }
    if (edit === null || edit === undefined) {
      return err(
        `cannot rename here (${found.at.line}:${found.at.column}): the server returned no edit`,
      );
    }

    const parsed = await parseWorkspaceEdit(edit, {
      root: handle.root,
      shown: (p) => displayPath(base, p),
      leftOut,
      fromFileUri: (u) => ctx.fromFileUri(u),
      realpath: (p) => ctx.realpath(p),
    });
    if (!parsed.ok) return err(parsed.error);
    if (parsed.files.length === 0)
      return err("the server returned an empty edit; nothing to rename");

    const read = await readEdited(handle, base, parsed.files, oldName, newName);
    if ("error" in read) return err(read.error);
    const sides = await rightSides(ctx, handle, target.declarations, read.edited, oldName, newName);
    const planned = plan(sides, read.snaps, oldName, newName, !dryRun);
    const partly = partlyLeft(
      deps?.partly,
      planned.files.flatMap((f) => f.positions.map(() => relative(handle.root, f.path))),
    );
    if (partly.length > 0 && !dryRun)
      return err(partlyRefusal("rename", partly, oldName, (p) => displayPath(base, p)));

    // On the text before the write, so the edit positions match.
    const mentions = await ctx.findMentions(
      handle,
      oldName,
      planned.writes.map((w, i) => ({
        path: w.path,
        before: w.oldText,
        ...(dryRun ? {} : { after: w.newText }),
        positions: planned.files[i]?.positions ?? [],
      })),
      { name: newName },
    );
    const shown = (paths: readonly string[]) => paths.map((p) => displayPath(base, p));
    if (mentions.failed.length > 0 && !dryRun)
      return err(filesUnreadRefusal("rename", shown(mentions.failed), oldName));
    if (mentions.tooLarge.length > 0) notes.push(notScannedNote(shown(mentions.tooLarge)));
    // A place can only change its meaning where the new name stands already.
    if (mentions.holdsName) {
      const changed = await changedMeanings(
        ctx,
        handle,
        target.declarations,
        sides.files,
        oldName,
        newName,
      );
      const places = changed?.map((p) => `${displayPath(base, p.path)}:${p.line}`);
      if (!places || places.length > 0) {
        if (!dryRun) return err(nameInUseRefusal(newName, places));
        notes.push(nameInUseNote(newName, places));
      }
    }
    if (sides.wrong.length > 0) {
      const places = sides.wrong.map((p) => `${displayPath(base, p.path)}:${p.line}`);
      if (!dryRun) return err(keptSideRefusal(oldName, places));
      notes.push(keptSideNote(oldName, places));
    }
    // A local cannot be used by a file no server reads: no note for it, judged at the
    // declaration the rename edits.
    const decl = target.params;
    if (
      mentions.unread &&
      decl !== found.params &&
      (await fileLocal(ctx, handle, oldName, {
        path: ctx.fromFileUri(decl.textDocument.uri),
        line: decl.position.line + 1,
        column: decl.position.character + 1,
      }))
    )
      delete mentions.unread;

    const files = await ctx.fileGaps(handle, oldName);
    notes.push(
      ...gapNotes(
        {
          ...files,
          unread: mentions.failed,
          unsearched: deps?.unsearched ?? [],
          partly,
          lost: [],
          warmingMs,
        },
        (p) => displayPath(base, p),
      ),
    );

    const targets = target.declarations.map((d) => ctx.fromFileUri(d.textDocument.uri));
    notes.push(...(await besideNotes(ctx, handle, targets, planned.files, mentions, oldName)));

    let cancelNote: string | undefined;
    if (!dryRun) {
      // The write phase is never cut: a cancel waits for it, and the answer says what was written.
      const res = await ctx.uncancellable(() => ctx.writeFiles(planned.writes));
      if (!res.ok)
        return err(
          showPaths(
            res.error,
            base,
            planned.writes.map((w) => w.path),
          ),
        );
      if (ctx.signal.aborted) {
        const names = planned.files.map((f) => displayPath(base, f.path));
        // The client may ignore the answer of a cancelled call, so log it too.
        ctx.logger.warn(
          `rename ${oldName} -> ${newName} was cancelled during the write and applied: ${names.join(", ")}`,
        );
        cancelNote = "(interrupted during the write; the rename was applied)";
      }
    }
    return {
      text: formatRename({
        root: base,
        oldName,
        newName,
        files: planned.files,
        applied: !dryRun,
        mentions,
        notes: [...(cancelNote ? [cancelNote] : []), ...notes],
      }),
    };
  },
};

/**
 * Uses in other files get the new name, but at run time their import may lead to another file of the
 * same name, which still has the old one.
 */
async function besideNotes(
  ctx: ToolContext,
  handle: ServerHandle,
  declarations: readonly string[],
  edited: readonly RenameFile[],
  mentions: MentionsResult,
  oldName: string,
): Promise<string[]> {
  const base = ctx.base(handle.root);
  const changed = new Set(edited.map((f) => f.path));
  const declared = new Set(declarations.filter((p) => changed.has(p)));
  if (changed.size === declared.size) return [];
  const named = new Set(mentions.lines.map((m) => m.path));
  const out: string[] = [];
  for (const path of declared) {
    const beside = (await ctx.sameModule(handle, path)).filter(
      (p) => named.has(p) && !changed.has(p),
    );
    const shown = beside.map((p) => displayPath(base, p));
    if (beside.length > 0) out.push(besideRenameNote(shown, displayPath(base, path), oldName));
  }
  return out;
}

interface RenameTarget {
  params: Located["params"];
  /** Text of the target file, as the server has it. */
  text: string;
  /** Every declaration of the name in the workspace (overloads, a type and a value), or `params`. */
  declarations: readonly Located["params"][];
}

/**
 * Where to start the rename: the declaration, when it is a workspace file and has the same
 * name. From a use site of an import, TS renames only the local binding (`a as b`).
 * An aliased import (`a as b`) keeps its own name, so `b` stays a local rename.
 */
async function declarationOf(
  ctx: ToolContext,
  found: Located,
  leftOut: LeftOut,
): Promise<RenameTarget> {
  const { handle } = found.server;
  const here: RenameTarget = {
    params: found.params,
    text: found.server.text,
    declarations: [found.params],
  };
  if (found.symbol === "") return here;
  let result: unknown;
  try {
    result = await handle.request("textDocument/definition", found.params, ctx.signal);
  } catch (e) {
    // A timed-out server would only time out again on the rename: stop with that error.
    if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
    return here;
  }
  const all: { params: Located["params"]; text: string }[] = [];
  for (const loc of toLocations(result)) {
    const link = "targetUri" in loc;
    const range = link ? loc.targetSelectionRange : loc.range;
    let path: string;
    try {
      path = await ctx.realpath(ctx.fromFileUri(link ? loc.targetUri : loc.uri));
    } catch {
      continue;
    }
    if (
      !isInside(path, handle.root) ||
      handle.provider.languageIdFor(path) === undefined ||
      leftOut(path) !== undefined
    ) {
      continue;
    }
    let text = found.server.text;
    if (path !== found.server.path) {
      try {
        text = (await handle.sync(path)).text;
      } catch {
        continue;
      }
    }
    const at = locateEdits(text, [{ range, newText: "" }])?.[0];
    if (!at || text.slice(at.start, at.end) !== found.symbol) continue;
    all.push({
      params: { textDocument: { uri: ctx.toFileUri(path) }, position: range.start },
      text,
    });
  }
  const [first] = all;
  return first ? { ...first, declarations: all.map((d) => d.params) } : here;
}

type Snap = NonNullable<ReturnType<ServerHandle["snapshot"]>>;

/** The files of the edit with the text that the server computed it on, or why nothing is written. */
async function readEdited(
  handle: ServerHandle,
  base: PathBase,
  files: readonly FileEdits[],
  oldName: string,
  newName: string,
): Promise<{ edited: EditedFile[]; snaps: ReadonlyMap<string, Snap> } | { error: string }> {
  const edited: EditedFile[] = [];
  const rels = new Map(files.map((f) => [f.path, displayPath(base, f.path)]));
  // Snapshots of open files first, before the other files are opened: the limit of open files may
  // close them.
  const snaps = new Map<string, Snap>();
  const keep = (path: string) => {
    const snap = handle.snapshot(path);
    if (snap) snaps.set(path, snap);
    return snap;
  };
  for (const f of files) keep(f.path);
  for (const f of files) {
    if (snaps.has(f.path)) continue;
    const rel = rels.get(f.path) as string;
    try {
      await handle.sync(f.path);
    } catch (e) {
      return { error: `rename aborted, nothing written: ${rel}: ${message(e)}` };
    }
    const snap = keep(f.path);
    if (snap && writtenMeanwhile(handle, snap.ctimeMs)) {
      return {
        error: `rename aborted, nothing written: ${rel} changed while the edit was computed (run the command again)`,
      };
    }
  }
  for (const f of files) {
    const rel = rels.get(f.path) as string;
    const snap = snaps.get(f.path);
    if (!snap) return { error: `rename aborted, nothing written: ${rel} could not be read` };
    // A wide edit that only renames uses inside it becomes one edit per use.
    const located = locateEdits(snap.text, splitWideEdits(snap.text, f.edits, oldName, newName));
    if (!located) {
      return {
        error: `rename aborted, nothing written: the edit does not fit ${rel} (changed on disk? run the command again)`,
      };
    }
    // Every edit must replace exactly the symbol text. This also catches a file or string
    // rename that a server may offer for a module path, which would break the import.
    if (located.some((e) => snap.text.slice(e.start, e.end) !== oldName)) {
      return {
        error: `rename aborted, nothing written: ${rel} does not match "${oldName}" at the edit (changed on disk, or not a symbol rename; run the command again)`,
      };
    }
    edited.push({
      path: f.path,
      before: snap.text,
      after: applyEdits(snap.text, located),
      edits: located,
    });
  }
  return { edited, snaps };
}

/** What to write and what to print. `written`: a kept name has its place in the new text. */
function plan(
  { files: edited, foreign }: Awaited<ReturnType<typeof rightSides>>,
  snaps: ReadonlyMap<string, Snap>,
  oldName: string,
  newName: string,
  written: boolean,
): { writes: FileWrite[]; files: RenameFile[] } {
  const writes: FileWrite[] = [];
  const files: RenameFile[] = [];
  const shown = ({ line, character }: LspPos) => ({ line: line + 1, column: character + 1 });
  for (const file of edited) {
    const { path, before, after, edits } = file;
    const { bom, mtimeMs, size } = snaps.get(path) as Snap;
    writes.push({ path, oldText: before, newText: after, bom, mtimeMs, size });
    const starts = lineStarts(before);
    const kept = [...keptPlaces(file, oldName, newName)].filter(([e]) => !foreign.has(e));
    files.push({
      path,
      positions: edits.map((e) => shown(positionAt(starts, e.start))),
      kept: kept.map(([e, place]) => shown(written ? place : positionAt(starts, e.start))),
    });
  }
  return { writes, files };
}
