import type { ArgSpec } from "../core/args";
import { fileArg } from "../core/args";
import { type DependentsResult, escapeRegExp } from "../core/dependents";
import type { Gaps } from "../core/gaps";
import type { EditRange, Mention, MentionPattern } from "../core/mentions";
import {
  besideMoveNote,
  gapNotes,
  filesUnreadRefusal,
  loadingRefusal,
  notScannedNote,
  partlyRefusal,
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
import type { ModuleUses } from "../providers/types";
import { writtenMeanwhile } from "./common";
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

const err = (text: string): ToolResult => ({ text, isError: true });
const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Request \S+ failed with message: /, "");
/** `writeFiles` and the shared notes speak of a rename. */
const asMove = (text: string) => text.replace(/^rename\b/, "move");

const stem = (path: string) => {
  const name = basename(path);
  return name.slice(0, name.length - extname(name).length);
};

/** Not followed by more of the path: `util/math-x`, `util/math/x` and `util/math.test` name others. */
const END = "(?![\\w$/-]|\\.[\\w$])";

/** The old name as the end of a path in text, with or without one of the source `extensions`. */
function pathForms(
  root: string,
  from: string,
  extensions: readonly string[],
  names: readonly string[],
) {
  const name = escapeRegExp(stem(from));
  const ext = `(?:${extensions.map(escapeRegExp).join("|")})`;
  const parent = dirname(from);
  const inFolder = parent !== root && isInside(parent, root);
  return {
    folder: [
      // `util/math`, `$util/math`; none for a file at the root.
      ...(inFolder ? [`(?<![\\w-])${escapeRegExp(basename(parent))}/${name}${ext}?${END}`] : []),
      // `@app/core/math`: a name that a package or a config gives the file.
      ...names
        .filter((n) => /^[^.].*\//.test(n) && n.endsWith(stem(from)))
        .map((n) => `(?<![\\w$@~#./-])${escapeRegExp(n)}${END}`),
    ],
    /** `./math`, `../math`, `@/math`, `$lib/math`: the text does not say in which folder. */
    open: `(?<![\\w$.@~#-])(?:\\.\\.?|[@~#$][\\w$-]*)/${name}${ext}?${END}`,
    /** `math.ts`, `/math.ts` */
    file: `(?<![\\w$./@~#-])/?${name}${ext}${END}`,
  };
}

const anyOf = (forms: readonly string[]) => new RegExp(forms.join("|"), "g");

/**
 * Text that can be a path to the file and is wrong after the move. On a pure move the old folder
 * with the name; when the name changes, each form of `pathForms`. The plain word is no path.
 */
export function mentionPattern(
  root: string,
  from: string,
  to: string,
  extensions: readonly string[],
  names: readonly string[] = [],
): MentionPattern {
  const { folder, open, file } = pathForms(root, from, extensions, names);
  return {
    regex: anyOf(isPureMove(root, from, to) ? folder : [...folder, open, file]),
    contains: stem(from),
  };
}

const isPureMove = (root: string, from: string, to: string) =>
  stem(from) === stem(to) && dirname(from) !== root && isInside(dirname(from), root);

/**
 * When the server returned no edit on a pure move: what to search, and which lines count. An
 * import can skip the old folder name only from inside that folder (`./math`, `../math`), so there
 * these forms count too; elsewhere only that of `mentionPattern`. Undefined when `mentionPattern`
 * already searches them.
 */
export function noEditSearch(
  root: string,
  from: string,
  to: string,
  extensions: readonly string[],
  names: readonly string[] = [],
): { pattern: MentionPattern; keep: (m: Mention) => boolean } | undefined {
  if (!isPureMove(root, from, to)) return undefined;
  const { folder, open } = pathForms(root, from, extensions, names);
  const dir = dirname(from);
  const named = new RegExp(anyOf(folder).source);
  return {
    pattern: { regex: anyOf([...folder, open]), contains: stem(from) },
    keep: (m) => (m.path !== from && isInside(m.path, dir)) || named.test(m.text),
  };
}

/**
 * Judges the relative paths in strings: a mention when the first file that the path leads to is the
 * moved one, or the path is in the moved file, and it no longer leads there after the move.
 */
async function judgePaths(
  ctx: ToolContext,
  handle: ServerHandle,
  from: string,
  to: string,
  text: string,
): Promise<NonNullable<MentionPattern["also"]> | undefined> {
  const { relativePaths } = handle.provider;
  if (!relativePaths) return undefined;
  /** What the paths of the moved file lead to besides sources: a stylesheet, a folder. */
  const others = new Map<string, "file" | "dir">();
  /** The folder of a path with more than dots. */
  const folderOf = (file: string, path: string) =>
    /[^./]/.test(path) ? [resolve(dirname(file), path)] : [];
  const near = relativePaths(text, from).flatMap(({ start, end, targets }) => [
    ...targets,
    ...folderOf(from, text.slice(start, end)),
  ]);
  await Promise.all(
    [...new Set(near)].map(async (path) => {
      const kind = await ctx.pathKind(path);
      if (kind) others.set(path, kind);
    }),
  );
  return (line, file, isSource) => {
    const own = file === from;
    const after = own ? relativePaths(line, to) : [];
    return relativePaths(line, file).flatMap(({ start, end, targets }, i) => {
      const path = line.slice(start, end);
      const target = targets.find(
        (p) => p === from || isSource(p) || (own && others.get(p) === "file"),
      );
      if (target !== undefined) {
        const now = own ? (after[i]?.targets ?? []) : targets;
        const counts = (own || target === from) && !now.includes(target === from ? to : target);
        return [{ start, end, counts }];
      }
      const [folder] = own ? folderOf(from, path) : [];
      if (folder === undefined || others.get(folder) !== "dir") return [];
      return [{ start, end, counts: !folderOf(to, path).includes(folder) }];
    });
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
  name: "mv",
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

    let warmingMs = server.warmingMs;
    let deps: DependentsResult | undefined;
    let module: ModuleUses | undefined;
    const name = stem(from);
    if (warmingMs === undefined) {
      module = await ctx.moduleUses(handle, from);
      const uses = { names: [name], modules: module ? [module] : [] };
      // One step opens at most `LOAD.dependentFiles` projects; a move must not stop for that, so go
      // on while each round opens files. The open-file limit ends it (a round then opens nothing);
      // a round that is not ready ends it too, and the call then says the server is still warming.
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
        return err(unsearchedRefusal(files, name, deps.tooMany, "move"));
      }
    }
    if (warmingMs !== undefined && !dryRun) return err(loadingRefusal("move", warmingMs));

    // A real move makes the target folder first and announces it: some servers compute the
    // edit only for a folder they know. A failure later removes it again.
    const made = dryRun ? [] : await ctx.makeDirs(dirname(to));
    const undoDirs = async () => {
      for (const d of [...made].reverse()) await ctx.removeDir(d).catch(() => {});
    };
    if (made.length > 0) {
      handle.notify("workspace/didChangeWatchedFiles", {
        changes: made.map((d) => ({ uri: ctx.toFileUri(d), type: 1 })),
      });
    }
    try {
      const result = await planAndWrite(ctx, handle, {
        from,
        to,
        dryRun,
        deps,
        warmingMs,
        module,
      });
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
  module: ModuleUses | undefined;
}

async function planAndWrite(
  ctx: ToolContext,
  handle: ServerHandle,
  run: MoveRun,
): Promise<ToolResult> {
  const { from, to, dryRun } = run;
  const root = handle.root;
  const base = ctx.base(root);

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
  const notes: string[] = [];

  // The moved file is always written (at its new path), with or without edits.
  const files: FileEdits[] = parsed.files.some((f) => f.path === from)
    ? parsed.files
    : [...parsed.files, { path: from, edits: [] }].sort((a, b) => (a.path < b.path ? -1 : 1));

  const writes: FileWrite[] = [];
  const listed: RenameFile[] = [];
  const ranges = new Map<string, EditRange[]>();
  /** How many edits of a file change a path that is not relative. */
  const aliasEdits = new Map<string, number>();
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
      if (snap && writtenMeanwhile(handle, snap.ctimeMs)) {
        return err(
          `move aborted, nothing written: ${rel} changed while the edit was computed (run the command again)`,
        );
      }
    }
    if (!snap) return err(`move aborted, nothing written: ${rel} could not be read`);
    const located = locateEdits(snap.text, f.edits);
    if (!located) {
      return err(
        `move aborted, nothing written: the edit does not fit ${rel} (changed on disk? run the command again)`,
      );
    }
    const old = snap.text;
    aliasEdits.set(
      f.path,
      located.filter((e) => !/^["'`]?\./.test(old.slice(e.start, e.start + 2))).length,
    );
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
  const { extensions } = handle.provider;
  const inConfigs = (await ctx.configLines(handle, from))
    .map((l) => ({ ...l, path: `${root}/${l.path}` }))
    .filter((l) => !ranges.get(l.path)?.some((r) => r.start.line === l.line));
  // A name that a config line gives stays right when that line, which is listed, is changed.
  const names = inConfigs.length > 0 ? [] : (run.module?.names ?? []);
  const pattern = mentionPattern(root, from, to, extensions, names);
  // On a pure move no server edits the files it does not read, so their imports from inside the
  // old folder (`./math`) count too: those files are searched as `near` searches.
  const wide = noEditSearch(root, from, to, extensions, names);
  const near = noEdits ? wide : undefined;
  const wanted = near?.pattern ?? pattern;
  const moved = writes.find((w) => w.path === from)?.oldText ?? "";
  const also = await judgePaths(ctx, handle, from, to, moved);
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
  const shown = (paths: readonly string[]) => paths.map((p) => displayPath(base, p));
  if (found.failed.length > 0 && !dryRun)
    return err(filesUnreadRefusal("move", shown(found.failed), stem(from)));
  if (found.tooLarge.length > 0) notes.push(notScannedNote(shown(found.tooLarge)));
  const gaps: Gaps = {
    ...(await ctx.fileGaps(handle, stem(from))),
    unread: found.failed,
    unsearched: run.deps?.unsearched ?? [],
    lost: [],
    warmingMs: run.warmingMs,
  };
  // No edit while other files still name the old path: the server may be blind to those files.
  // Writing would leave them broken, so stop.
  // The moved file's own lines (its exports, comments) do not count: they move with it.
  // A string alone does not count either, nor a path with a query: no server edits those.
  const old = new RegExp(`(?:${wanted.regex.source})(?![?#])`);
  const elsewhere = mentions.lines.filter(
    (m) => m.path !== from && m.path !== to && old.test(m.text) && (!near || near.keep(m)),
  );
  gaps.partly = (run.deps?.partly ?? []).filter(({ path }) => {
    const file = `${root}/${path}`;
    // A relative path needs no config: the server has it.
    const text = handle.snapshot(file)?.text.replace(/(["'`])\.[^"'`\n]*\1/g, "");
    return (run.module?.(text ?? "", file) ?? 0) > (aliasEdits.get(file) ?? 0);
  });
  if (gaps.partly.length > 0 && !dryRun)
    return err(partlyRefusal("move", gaps.partly, stem(from), (p) => displayPath(base, p)));
  notes.push(...gapNotes(gaps, (p) => displayPath(base, p)));
  const beside = await ctx.sameModule(handle, from);
  if (beside.length > 0) notes.push(besideMoveNote(shown(beside), displayPath(base, from)));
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
        `move not done, nothing written: the server returned no import edits, but ${plural(elsewhere.length, "line")} in ${plural(files, "file")} still name the old path. The server does not see them as imports of this file: move it by hand and fix these lines`,
        ...lines,
      ].join("\n"),
    );
  }
  if (!dryRun) {
    const res = await ctx.uncancellable(() => ctx.writeFiles(writes));
    if (!res.ok)
      return err(
        showPaths(
          asMove(res.error),
          base,
          writes.flatMap((w) => (w.moveTo ? [w.path, w.moveTo] : [w.path])),
        ),
      );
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
      // The configs first: a package or a project that loses a file fails as a whole.
      mentions: { ...mentions, lines: [...inConfigs, ...mentions.lines] },
      mentionText: pattern.contains,
      notes,
    }),
  };
}
