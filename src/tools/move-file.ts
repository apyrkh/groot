import type { ArgSpec } from "../core/args";
import { fileArg } from "../core/args";
import { type DependentsResult, escapeRegExp, wordRegex } from "../core/dependents";
import type { EditRange, Mention, MentionPattern } from "../core/mentions";
import {
  gapNotes,
  filesUnreadRefusal,
  loadingRefusal,
  notScannedNote,
  unsearchedRefusal,
} from "../core/notes";
import { basename, dirname, extname, isInside, resolve } from "../core/paths";
import type { ServerAccess, ToolContext, ToolResult, ToolSpec } from "../core/tool-core";
import {
  applyEdits,
  type FileEdits,
  lineStarts,
  locateEdits,
  parseWorkspaceEdit,
  type TextEdit,
} from "../core/workspace-edit";
import type { FileWrite } from "../core/write-files";
import { CancelledError, RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import { formatMove } from "./format/move-file";
import { plural, type RenameFile } from "./format/rename";
import { displayPath, showPaths } from "./format/shared";

const moveArgs: readonly ArgSpec[] = [
  fileArg,
  {
    name: "newPath",
    type: "string",
    required: true,
  },
  { name: "dryRun", type: "boolean", default: false },
];

const SYNC_NOTE = "(the server was not told of every change; run groot check on the changed files)";

const droppedNote = (edits: number, files: number) =>
  `(${plural(edits, "edit")} in ${plural(files, "file")} not applied: the server also rewrote paths that do not name the moved file)`;

const err = (text: string): ToolResult => ({ text, isError: true });
const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Request \S+ failed with message: /, "");
/** `writeFiles` and the shared notes speak of a rename. */
const asMove = (text: string) => text.replace(/^rename\b/, "move");

const stem = (path: string) => {
  const name = basename(path);
  return name.slice(0, name.length - extname(name).length);
};

/**
 * What still names the old module after the edit: `<parent>/<stem>` or `<parent>.<stem>` on a
 * pure move (`util/math`, `app.util.MathX`); the old name alone when the name changes or the
 * file sits at the root. `/` and `.` are the module path separators of every language here.
 */
export function mentionPattern(root: string, from: string, to: string): MentionPattern {
  const name = stem(from);
  const parent = dirname(from);
  const word = (body: string) => new RegExp(`(?<![\\w$])${body}(?![\\w$])`, "g");
  if (!isPureMove(root, from, to)) return { regex: word(escapeRegExp(name)), contains: name };
  return {
    regex: word(`${escapeRegExp(basename(parent))}[./]${escapeRegExp(name)}`),
    contains: name,
  };
}

const isPureMove = (root: string, from: string, to: string) =>
  stem(from) === stem(to) && dirname(from) !== root && isInside(dirname(from), root);

/**
 * When the server returned no edit on a pure move: what to search, and which lines count. An
 * import can skip the old folder name only from inside that folder (`./math`, `../math`,
 * `from . import math`, a same-package class), so there the old name alone counts; elsewhere
 * the `mentionPattern` form. Undefined when `mentionPattern` already searches the name alone.
 */
export function noEditSearch(
  root: string,
  from: string,
  to: string,
): { pattern: MentionPattern; keep: (m: Mention) => boolean } | undefined {
  if (!isPureMove(root, from, to)) return undefined;
  const name = stem(from);
  const dir = dirname(from);
  const named = new RegExp(mentionPattern(root, from, to).regex.source);
  return {
    pattern: { regex: wordRegex(name), contains: name },
    keep: (m) => (m.path !== from && isInside(m.path, dir)) || named.test(m.text),
  };
}

/** The real absolute path of a path that may not exist: the realpath of its deepest existing folder. */
async function realTarget(ctx: ToolContext, path: string): Promise<string> {
  const rest: string[] = [];
  let dir = path;
  while ((await ctx.pathKind(dir)) === undefined && dirname(dir) !== dir) {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  const real = await ctx.realpath(dir);
  return rest.length > 0 ? `${real}/${rest.join("/")}` : real;
}

export const moveFileTool: ToolSpec = {
  name: "lsp_move_file",
  args: moveArgs,
  async run(ctx, args) {
    const dryRun = args.dryRun === true;
    const newPath = args.newPath as string;
    if (newPath.trim() === "") return err("bad target: must not be empty");
    const fileAbs = resolve(ctx.root, args.file as string);
    const kind = await ctx.pathKind(fileAbs);
    if (kind === "dir") {
      return err(
        `mv moves one file; ${ctx.shown(args.file as string)} is a folder (folder moves are not supported)`,
      );
    }
    if (kind === undefined) return err(`file not found: ${ctx.shown(args.file as string)}`);

    // Real paths on both sides: a path typed through a symlinked folder is still inside.
    const realFile = `${await ctx.realpath(dirname(fileAbs))}/${basename(fileAbs)}`;
    if (!isInside(realFile, await ctx.realpath(ctx.root))) {
      return err(`the source is outside the workspace root: ${ctx.shown(args.file as string)}`);
    }

    const server = await ctx.server(args.file as string);
    const { handle } = server;
    const from = server.path;
    const asked = resolve(ctx.root, newPath);
    // Before realpath: on a case-insensitive disk it returns the old name for the new one.
    if (asked !== fileAbs && asked.toLowerCase() === fileAbs.toLowerCase()) {
      return err(caseOnly(asked));
    }
    // A symlink: the write would move its target and leave the link broken.
    if (`${await ctx.realpath(dirname(fileAbs))}/${basename(fileAbs)}` !== from) {
      return err(`mv does not move a symbolic link: ${ctx.shown(args.file as string)}`);
    }
    const to = await realTarget(ctx, asked);

    const input = await checkInput(ctx, server, from, to, ctx.shown(newPath));
    if (input) return err(input);
    if (!handle.caps.willRenameFiles) {
      return err(
        `${handle.engineName} cannot update imports for a file move (no workspace/willRenameFiles). Move the file by hand, then run groot check on the importers`,
      );
    }

    const oneShot = ctx.oneShot;
    let warmingMs = server.warmingMs;
    let deps: DependentsResult | undefined;
    const name = stem(from);
    if (warmingMs === undefined) {
      const module = await ctx.moduleUses(handle, from);
      const uses = { names: [name], modules: module ? [module] : [] };
      // One step opens at most 12 projects; a move must not stop for that, so go on while
      // each round opens files. The open-file limit ends it (a round then opens nothing); a round
      // that is not ready ends it too, and the call then says the server is still warming.
      deps = await ctx.openDependents(handle, uses);
      let waited = deps.ms;
      while (deps.unsearched.length > 0 && !deps.tooMany && deps.opened > 0 && deps.ready) {
        deps = await ctx.openDependents(handle, uses);
        waited += deps.ms;
      }
      if (!deps.ready) warmingMs = waited;
      if (deps.unsearched.length > 0 && !dryRun) {
        const base = ctx.base(handle.root);
        const files = deps.unsearched.map((f) => ({ ...f, path: displayPath(base, f.path) }));
        return err(unsearchedRefusal(files, name, deps.tooMany, oneShot, "move"));
      }
    }
    if (warmingMs !== undefined && !dryRun) return err(loadingRefusal("move", warmingMs, oneShot));

    // A real move makes the target folder first and announces it: some servers compute the
    // edit only for a folder they know. A failure later removes it again.
    const made = dryRun ? [] : await ctx.makeDirs(dirname(to));
    const undoDirs = async () => {
      for (const d of [...made].reverse()) await ctx.removeDir(d).catch(() => {});
      if (made.length > 0) {
        handle.notify("workspace/didChangeWatchedFiles", {
          changes: made.map((d) => ({ uri: ctx.toFileUri(d), type: 3 })),
        });
      }
    };
    if (made.length > 0) {
      handle.notify("workspace/didChangeWatchedFiles", {
        changes: made.map((d) => ({ uri: ctx.toFileUri(d), type: 1 })),
      });
    }
    try {
      const result = await planAndWrite(ctx, handle, { from, to, dryRun, deps, warmingMs });
      if (result.isError) await undoDirs();
      return result;
    } catch (e) {
      await undoDirs();
      throw e;
    }
  },
};

/** Input checks before anything is sent to the server: a reason, or undefined. */
async function checkInput(
  ctx: ToolContext,
  server: ServerAccess,
  from: string,
  to: string,
  given: string,
): Promise<string | undefined> {
  const { handle } = server;
  const root = handle.root;
  const base = ctx.base(root);
  if (to === from)
    return `the target is the file itself (${displayPath(base, from)}); nothing to do`;
  if (!isInside(to, root)) return `the target is outside the workspace root: ${given}`;
  const leftOut = await ctx.leftOut(handle);
  for (const p of [from, to]) {
    const bad = leftOut(p);
    if (bad !== undefined) return `groot does not move files under ${bad}: ${displayPath(base, p)}`;
  }
  if (handle.provider.languageIdFor(to) === undefined) {
    return `bad target: ${basename(to)} is not a ${handle.provider.label} source file name (the file must stay in the same language)`;
  }
  const toKind = await ctx.pathKind(to);
  if (toKind !== undefined) {
    if (toKind === "file" && from.toLowerCase() === to.toLowerCase()) return caseOnly(to);
    return `the target exists: ${displayPath(base, to)}`;
  }
  // A file where a folder of newPath should be.
  for (let dir = dirname(to); dir !== root && isInside(dir, root); dir = dirname(dir)) {
    const k = await ctx.pathKind(dir);
    if (k === "file") return `the target is under a file, not a folder: ${displayPath(base, dir)}`;
    if (k === "dir") break;
  }
  return undefined;
}

const caseOnly = (to: string) =>
  `${basename(to)} differs only in letter case, and on a case-insensitive file system (macOS, Windows) that is the same file. Nothing was written. Move in two steps instead: first to a temporary name (for example ${stem(to)}Tmp${extname(to)}), then to the final name`;

interface MoveRun {
  from: string;
  to: string;
  dryRun: boolean;
  deps: DependentsResult | undefined;
  warmingMs: number | undefined;
}

async function planAndWrite(
  ctx: ToolContext,
  handle: ServerHandle,
  run: MoveRun,
): Promise<ToolResult> {
  const { from, to, dryRun } = run;
  const root = handle.root;
  const base = ctx.base(root);
  const versions = handle.openVersions();

  /**
   * The text the server computed the edit on: its open copy, else the disk without a BOM (server
   * positions never count it). Not opened here: most such files are dependency types.
   */
  const askedOn = new Map<string, { text: string; starts: readonly number[] } | undefined>();
  const textOf = async (path: string) => {
    if (!askedOn.has(path)) {
      const text =
        handle.snapshot(path)?.text ?? (await ctx.readText(path))?.replace(/^\uFEFF/, "");
      askedOn.set(path, text === undefined ? undefined : { text, starts: lineStarts(text) });
    }
    return askedOn.get(path);
  };

  let edit: unknown;
  try {
    edit = await handle.request(
      "workspace/willRenameFiles",
      { files: [{ oldUri: ctx.toFileUri(from), newUri: ctx.toFileUri(to) }] },
      ctx.signal,
    );
  } catch (e) {
    if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
    return err(`move refused by the server: ${message(e)}`);
  }

  const parsed = await parseWorkspaceEdit(edit ?? {}, {
    root,
    shown: (p) => displayPath(base, p),
    leftOut: await ctx.leftOut(handle),
    fromFileUri: (u) => ctx.fromFileUri(u),
    realpath: (p) => ctx.realpath(p),
    clientMove: { from, to },
    ...(handle.hasUnrelatedMoveEdit
      ? {
          dropEdit: async (path: string, e: TextEdit) => {
            if (path === from) return false;
            const doc = await textOf(path);
            const at = doc && locateEdits(doc.text, [e], doc.starts)?.[0];
            if (!at) return false;
            const oldText = doc.text.slice(at.start, at.end);
            return handle.unrelatedMoveEdit({ path, oldText, newText: e.newText });
          },
        }
      : {}),
  });
  if (!parsed.ok) return err(asMove(parsed.error));
  const { dropped } = parsed;
  const notes: string[] = [];
  if (dropped) notes.push(droppedNote(dropped.edits, dropped.files));

  // The moved file is always written (at its new path), with or without edits.
  const files: FileEdits[] = parsed.files.some((f) => f.path === from)
    ? parsed.files
    : [...parsed.files, { path: from, edits: [] }].sort((a, b) => (a.path < b.path ? -1 : 1));

  const writes: FileWrite[] = [];
  const listed: RenameFile[] = [];
  const ranges = new Map<string, EditRange[]>();
  for (const f of files) {
    const rel = displayPath(base, f.path);
    let snap = handle.snapshot(f.path);
    if (!snap) {
      try {
        await handle.sync(f.path);
      } catch (e) {
        return err(`move aborted, nothing written: ${rel}: ${message(e)}`);
      }
      snap = handle.snapshot(f.path);
    }
    if (!snap) return err(`move aborted, nothing written: ${rel} could not be read`);
    const before = versions.get(f.path);
    if (before !== undefined && snap.version !== before) {
      return err(
        `move aborted, nothing written: ${rel} changed while the edit was computed (run the command again)`,
      );
    }
    const located = locateEdits(snap.text, f.edits);
    if (!located) {
      return err(
        `move aborted, nothing written: the edit does not fit ${rel} (changed on disk? run the command again)`,
      );
    }
    writes.push({
      path: f.path,
      oldText: snap.text,
      newText: applyEdits(snap.text, located),
      bom: snap.bom,
      mtimeMs: snap.mtimeMs,
      size: snap.size,
      ...(f.path === from ? { moveTo: to } : {}),
    });
    const at = (p: { line: number; character: number }) => ({
      line: p.line + 1,
      column: p.character + 1,
    });
    listed.push({ path: f.path, positions: f.edits.map((e) => at(e.range.start)) });
    ranges.set(
      f.path,
      f.edits.map((e) => ({ start: at(e.range.start), end: at(e.range.end) })),
    );
  }

  const noEdits = listed.every((f) => f.positions.length === 0);
  const pattern = mentionPattern(root, from, to);
  // On a pure move no server edits the files it does not read, so their imports from inside the
  // old folder (`./math`) count too: those files are searched as `near` searches.
  const wide = noEditSearch(root, from, to);
  const near = noEdits ? wide : undefined;
  const wanted = near?.pattern ?? pattern;
  const { relativePaths } = handle.provider;
  // Strings that the server does not take for a path (`vi.mock("./math")`): those that lead to
  // the moved file, and in the moved file those that led to any source file from the old folder.
  const also: MentionPattern["also"] =
    relativePaths &&
    ((text, file, isSource) =>
      relativePaths(text, file).filter(({ targets }) => {
        const target = targets.find((p) => p === from || isSource(p));
        const leaves = file === from && dirname(from) !== dirname(to);
        return target === from || (leaves && target !== undefined);
      }));
  const found = await ctx.findMentions(
    handle,
    also ? { ...wanted, also } : wanted,
    writes.map((w, i) => ({
      path: w.path,
      before: w.oldText,
      ...(dryRun ? {} : { after: w.newText, ...(w.moveTo ? { moveTo: w.moveTo } : {}) }),
      positions: listed[i]?.positions ?? [],
      ranges: ranges.get(w.path) ?? [],
    })),
    wide ? { unread: wide } : {},
  );
  const mentions = near
    ? { ...found, lines: found.lines.filter((m) => m.also || near.keep(m)) }
    : found;
  // First in the list: a package or a project that loses a file fails as a whole.
  const inConfigs = (await ctx.configLines(handle, from))
    .map((l) => ({ ...l, path: `${root}/${l.path}` }))
    .filter((l) => !ranges.get(l.path)?.some((r) => r.start.line === l.line));
  const shown = (paths: readonly string[]) => paths.map((p) => displayPath(base, p));
  if (found.failed.length > 0 && !dryRun)
    return err(filesUnreadRefusal("move", shown(found.failed), stem(from)));
  if (found.tooLarge.length > 0) notes.push(notScannedNote(shown(found.tooLarge)));
  const gaps = {
    ...(await ctx.fileGaps(handle, stem(from))),
    unread: found.failed,
    unsearched: run.deps?.unsearched ?? [],
    tooMany: run.deps?.tooMany ?? false,
    lost: [],
    warmingMs: run.warmingMs,
  };
  notes.push(...gapNotes(gaps, (p) => displayPath(base, p), ctx.oneShot));

  // No edit while other files still name the old path: the server may be behind (just
  // after a move) or blind to those files. Writing would leave them broken, so stop.
  // The moved file's own lines (its exports, comments) do not count: they move with it.
  // A string alone does not count either: no server edits those.
  const old = new RegExp(wanted.regex.source);
  const elsewhere = mentions.lines.filter(
    (m) => m.path !== from && m.path !== to && old.test(m.text) && (!near || near.keep(m)),
  );
  if (!dryRun && noEdits && elsewhere.length > 0) {
    const files = new Set(elsewhere.map((m) => m.path)).size;
    const lines = formatMove({
      root: base,
      from,
      to,
      files: listed,
      applied: false,
      mentions: { ...mentions, lines: elsewhere },
      mentionText: pattern.contains,
    })
      .split("\n")
      .slice(1);
    return err(
      [
        `move not done, nothing written: the server returned no import edits, but ${plural(elsewhere.length, "line")} in ${plural(files, "file")} still name the old path. The server may not be up to date: run the command again in a moment, or move by hand and fix these lines`,
        ...lines,
        ...(dropped ? [droppedNote(dropped.edits, dropped.files)] : []),
      ].join("\n"),
    );
  }
  if (!dryRun) {
    let synced = true;
    const res = await ctx.uncancellable(async () => {
      const r = await ctx.writeFiles(writes);
      // Asked to stop: the files are written, and this server ends with the process.
      if (!r.ok || ctx.signal.aborted) return r;
      // Close the old path first (the sync sees it gone), then the file events, then open the
      // new path and sync the edited files.
      await handle.sync(from).catch(() => {});
      handle.notify("workspace/didChangeWatchedFiles", {
        // Edited files too, as a client file watcher would: a server may otherwise find them
        // out of sync with the disk in its next refactoring.
        changes: [
          { uri: ctx.toFileUri(from), type: 3 },
          { uri: ctx.toFileUri(to), type: 1 },
          ...writes
            .filter((w) => w.path !== from)
            .map((w) => ({ uri: ctx.toFileUri(w.path), type: 2 })),
        ],
      });
      if (handle.caps.didRenameFiles) {
        handle.notify("workspace/didRenameFiles", {
          files: [{ oldUri: ctx.toFileUri(from), newUri: ctx.toFileUri(to) }],
        });
      }
      for (const path of [to, ...writes.filter((w) => w.path !== from).map((w) => w.path)]) {
        if (ctx.signal.aborted) break;
        await handle.sync(path).catch((e: unknown) => {
          synced = false;
          ctx.logger.warn(
            `mv: sync after the write failed for ${displayPath(base, path)}: ${message(e)}`,
          );
        });
      }
      return r;
    });
    if (!res.ok)
      return err(
        showPaths(
          asMove(res.error),
          base,
          writes.flatMap((w) => (w.moveTo ? [w.path, w.moveTo] : [w.path])),
        ),
      );
    if (!synced) notes.unshift(SYNC_NOTE);
    if (ctx.signal.aborted) {
      ctx.logger.warn(
        `mv ${displayPath(base, from)} -> ${displayPath(base, to)} was cancelled during the write and applied`,
      );
      notes.unshift("(interrupted during the write; the move was applied)");
    }
  }
  return {
    text: formatMove({
      root: base,
      from,
      to,
      files: listed,
      applied: !dryRun,
      mentions: { ...mentions, lines: [...inConfigs, ...mentions.lines] },
      mentionText: pattern.contains,
      notes,
    }),
  };
}
