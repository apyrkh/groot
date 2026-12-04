import type { ArgSpec } from "../core/args";
import type { UnsearchedFile } from "../core/dependents";
import { ignoredSegment } from "../core/ignored";
import { dryRunWord, unsearchedNotes, unsearchedRefusal, warmingNote } from "../core/notes";
import { isInside } from "../core/paths";
import type { ToolContext, ToolResult, ToolSpec } from "../core/tool-core";
import {
  applyEdits,
  type FileEdits,
  type LspPos,
  locateEdits,
  parseWorkspaceEdit,
  splitWideEdits,
  type TextEdit,
} from "../core/workspace-edit";
import type { FileWrite } from "../core/write-files";
import { CancelledError, RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import { isResult, type Located, locate, positionArgs, toLocations } from "./common";
import { formatRename, type RenameFile } from "./format/rename";
import { displayPath, trailer } from "./format/shared";

const renameArgs: readonly ArgSpec[] = [
  { name: "newName", type: "string", required: true, description: "New name" },
  {
    name: "dryRun",
    type: "boolean",
    default: false,
    description: "Preview, write nothing",
  },
];

const CAPPED_NOTE =
  "(not every dependent project was loaded, uses there may be missed — check with lsp_references or lsp_diagnostics)";

/** Directories whose files are never edited, whatever the provider says. */
const ALWAYS_PROTECTED = [".git"];

const err = (text: string): ToolResult => ({ text, isError: true });

/**
 * Data of a rename refused because files that use the name are in projects left unloaded
 * (root-relative paths), so a one-shot front end can word its own way on.
 */
export interface RenameUnsearched {
  symbol: string;
  files: string[];
  /** More separate projects than can stay loaded at once: repeat calls do not help. */
  tooMany: boolean;
}
/** Error text without the JSON-RPC wrapper ("Request x failed with message: ..."). */
const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Request \S+ failed with message: /, "");

type LspRangeLike = { start: LspPos; end: LspPos };
type PrepareResult =
  | LspRangeLike
  | { range: LspRangeLike; placeholder?: string }
  | { defaultBehavior: boolean };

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
  name: "lsp_rename",
  description: "Rename a symbol everywhere and write it to disk.",
  alwaysLoad: true,
  args: [...positionArgs, ...renameArgs],
  async run(ctx, args) {
    const newName = args.newName as string;
    const dryRun = args.dryRun === true;
    if (newName === "" || /\s/.test(newName)) {
      return err(`bad argument "newName": must not be empty or contain whitespace`);
    }
    const found = await locate(ctx, args);
    if (isResult(found)) return found;
    const { handle } = found.server;

    let warmingMs = found.server.warmingMs;
    let unsearched: readonly UnsearchedFile[] = [];
    const notes = [...found.notes];
    if (warmingMs === undefined && found.symbol !== "") {
      const deps = await ctx.openDependents(handle, found.symbol);
      if (!deps.ready) warmingMs = deps.ms;
      // The walk limit leaves files unread: the unsearched list cannot name them.
      if (deps.walkCapped || (deps.capped && deps.unsearched.length === 0)) notes.push(CAPPED_NOTE);
      unsearched = deps.unsearched;
      if (unsearched.length > 0 && !dryRun) {
        const data: RenameUnsearched = {
          symbol: found.symbol,
          files: unsearched.map((f) => f.path),
          tooMany: deps.tooMany,
        };
        return {
          ...err(unsearchedRefusal(unsearched, found.symbol, deps.tooMany, ctx.oneShot)),
          data,
        };
      }
      notes.push(...unsearchedNotes(unsearched, found.symbol, deps.tooMany, ctx.oneShot));
    }
    if (found.server.importStuck && !dryRun) {
      // The core adds the stuck-import note to this answer.
      return err(
        `rename not started: the server has not finished importing the project, so the edit could be incomplete. Use ${dryRunWord(ctx.oneShot)} to see the edits known now, or retry after the import finishes (groot_status)`,
      );
    }
    if (warmingMs !== undefined && !dryRun) {
      return err(
        `rename not started: the server is still warming up, the edit could be incomplete. ${warmingNote(warmingMs)} (${dryRunWord(ctx.oneShot)} shows what is known now)`,
      );
    }

    const protectedDirs = [...ALWAYS_PROTECTED, ...handle.provider.ignoredDirs];
    const target = await declarationOf(ctx, found, protectedDirs);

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
    if (invalid) return err(`bad argument "newName": ${invalid}`);

    // A parallel call may sync an open file after the server computed the edit; the store
    // then holds newer text than the edit was made for, so the guard alone would not see it.
    const versions = handle.openVersions();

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
      protectedDirs,
      ...(handle.provider.ignoredBesideBuildFile
        ? { protectedBeside: handle.provider.ignoredBesideBuildFile }
        : {}),
      fromFileUri: (u) => ctx.fromFileUri(u),
      realpath: (p) => ctx.realpath(p),
      fileRenames: handle.fileRenames,
      pathKind: (p) => ctx.pathKind(p),
    });
    if (!parsed.ok) return err(parsed.error);
    if (parsed.files.length === 0)
      return err("the server returned an empty edit; nothing to rename");

    const planned = await plan(handle, parsed.files, oldName, newName, versions);
    if ("error" in planned) return err(planned.error);

    // On the text before the write, so the edit positions match.
    const mentions = await ctx.findMentions(
      handle,
      oldName,
      planned.writes.map((w, i) => ({
        path: w.path,
        before: w.oldText,
        ...(dryRun ? {} : { after: w.newText, ...(w.moveTo ? { moveTo: w.moveTo } : {}) }),
        positions: planned.files[i]?.positions ?? [],
      })),
    );

    let cancelNote: string | undefined;
    if (!dryRun) {
      // The write phase is never cut: a cancel waits for it, and the answer says what was written.
      const res = await ctx.uncancellable(async () => {
        const r = await ctx.writeFiles(planned.writes);
        if (r.ok) {
          for (const w of planned.writes) {
            // A moved file: the old path is gone (the sync closes it), the new one opens. A server
            // without its own file watcher also hears of the move as file events.
            if (w.moveTo !== undefined) {
              await handle.sync(w.path).catch(() => {});
              handle.notify("workspace/didChangeWatchedFiles", {
                changes: [
                  { uri: ctx.toFileUri(w.path), type: 3 },
                  { uri: ctx.toFileUri(w.moveTo), type: 1 },
                ],
              });
            } else {
              // As a client file watcher would: jdtls otherwise finds the file out of sync with
              // the disk in its next refactoring.
              handle.notify("workspace/didChangeWatchedFiles", {
                changes: [{ uri: ctx.toFileUri(w.path), type: 2 }],
              });
            }
            const path = w.moveTo ?? w.path;
            await handle.sync(path).catch((e: unknown) => {
              ctx.logger.warn(
                `lsp_rename: sync after the write failed for ${displayPath(handle.root, path)}: ${message(e)}`,
              );
            });
          }
        }
        return r;
      });
      if (!res.ok) return err(res.error.replaceAll(`${handle.root}/`, ""));
      if (ctx.signal.aborted) {
        const names = planned.files.map((f) => displayPath(handle.root, f.path));
        // The client may ignore the answer of a cancelled call, so log it too.
        ctx.logger.warn(
          `lsp_rename ${oldName} -> ${newName} was cancelled during the write and applied: ${names.join(", ")}`,
        );
        cancelNote = "(cancel arrived during the write; the rename was applied)";
      }
    }
    return {
      text: formatRename({
        root: handle.root,
        oldName,
        newName,
        files: planned.files,
        applied: !dryRun,
        mentions,
        notes: [...(cancelNote ? [cancelNote] : []), ...trailer(notes, warmingMs)],
      }),
    };
  },
};

interface RenameTarget {
  params: Located["params"];
  /** Text of the target file, as the server has it. */
  text: string;
}

/**
 * Where to start the rename: the declaration, when it is a workspace file and has the same
 * name. From a use site of an import, TS renames only the local binding (`a as b`).
 * An aliased import (`a as b`) keeps its own name, so `b` stays a local rename.
 */
async function declarationOf(
  ctx: ToolContext,
  found: Located,
  protectedDirs: readonly string[],
): Promise<RenameTarget> {
  const { handle } = found.server;
  const here: RenameTarget = { params: found.params, text: found.server.text };
  if (found.symbol === "") return here;
  let result: unknown;
  try {
    result = await handle.request("textDocument/definition", found.params, ctx.signal);
  } catch (e) {
    // A timed-out server would only time out again on the rename: stop with that error.
    if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
    return here;
  }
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
      (await ignoredSegment(
        handle.root,
        path,
        protectedDirs,
        handle.provider.ignoredBesideBuildFile,
        (p) => ctx.pathKind(p),
      )) !== undefined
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
    return { params: { textDocument: { uri: ctx.toFileUri(path) }, position: range.start }, text };
  }
  return here;
}

async function plan(
  handle: ServerHandle,
  files: readonly FileEdits[],
  oldName: string,
  newName: string,
  versions: ReadonlyMap<string, number>,
): Promise<{ writes: FileWrite[]; files: RenameFile[] } | { error: string }> {
  const writes: FileWrite[] = [];
  const listed: RenameFile[] = [];
  const rels = new Map(
    files.map((f) => [
      f.path,
      f.path.startsWith(`${handle.root}/`) ? f.path.slice(handle.root.length + 1) : f.path,
    ]),
  );
  // Snapshots of open files first: a later sync refreshes them, and a change on disk
  // after the server computed the edit must stay visible to the guard.
  const snaps = new Map(files.map((f) => [f.path, handle.snapshot(f.path)]));
  for (const f of files) {
    if (snaps.get(f.path)) continue;
    try {
      await handle.sync(f.path);
    } catch (e) {
      return { error: `rename aborted, nothing written: ${rels.get(f.path)}: ${message(e)}` };
    }
    snaps.set(f.path, handle.snapshot(f.path));
  }
  for (const f of files) {
    const rel = rels.get(f.path) as string;
    const snap = snaps.get(f.path);
    if (!snap) return { error: `rename aborted, nothing written: ${rel} could not be read` };
    const before = versions.get(f.path);
    if (before !== undefined && snap.version !== before) {
      return {
        error: `rename aborted, nothing written: ${rel} changed while the edit was computed (retry)`,
      };
    }
    // A wide edit that only renames uses inside it becomes one edit per use.
    const edits = splitWideEdits(snap.text, f.edits, oldName, newName);
    const located = locateEdits(snap.text, edits);
    if (!located) {
      return {
        error: `rename aborted, nothing written: the edit does not fit ${rel} (changed on disk? retry)`,
      };
    }
    // Every edit must replace exactly the symbol text. This also catches a file or string
    // rename that a server may offer for a module path, which would break the import.
    if (located.some((e) => snap.text.slice(e.start, e.end) !== oldName)) {
      return {
        error: `rename aborted, nothing written: ${rel} does not match "${oldName}" at the edit (changed on disk, or not a symbol rename; retry)`,
      };
    }
    writes.push({
      path: f.path,
      oldText: snap.text,
      newText: applyEdits(snap.text, located),
      bom: snap.bom,
      mtimeMs: snap.mtimeMs,
      size: snap.size,
      ...(f.moveTo !== undefined ? { moveTo: f.moveTo } : {}),
    });
    const at = (e: TextEdit) => ({
      line: e.range.start.line + 1,
      column: e.range.start.character + 1,
    });
    listed.push({
      path: f.path,
      positions: edits.map(at),
      kept: edits.filter((e) => e.newText !== newName).map(at),
      ...(f.moveTo !== undefined ? { moveTo: f.moveTo } : {}),
    });
  }
  return { writes, files: listed };
}
