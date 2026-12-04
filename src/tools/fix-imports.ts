import type { ArgSpec } from "../core/args";
import { ignoredSegment } from "../core/ignored";
import { warmingNote } from "../core/notes";
import { resolve } from "../core/paths";
import type { ServerAccess, ToolContext, ToolResult, ToolSpec } from "../core/tool-core";
import { applyEdits, locateEdits, parseWorkspaceEdit, type TextEdit } from "../core/workspace-edit";
import type { FileWrite } from "../core/write-files";
import { CancelledError, RequestTimeoutError } from "../lsp/client";
import type { LspDiagnostic } from "../lsp/diagnostics";
import { toDiagItem } from "./format/diagnostics";
import type { EditErrors, FileDiag } from "./format/edit-errors";
import { type FixImportsFile, formatFixImports } from "./format/fix-imports";
import { displayPath, trailer } from "./format/shared";

export const MAX_FILES = 20;
/** Names asked per file and pass. */
export const MAX_NAMES = 50;
/** Adding passes per call: each adds at most one name per module and per place. */
export const MAX_PASSES = 10;

const fixArgs: readonly ArgSpec[] = [
  {
    name: "files",
    type: "string[]",
    required: true,
    min: 1,
    max: MAX_FILES,
    description: "Absolute or workspace-relative",
  },
  { name: "dryRun", type: "boolean", default: false, description: "Preview, write nothing" },
];

const REMOVE_KIND = "source.removeUnusedImports";
const IDENT = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
const IDENT_G = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
/** One-line quoted strings, such as a module path. */
const STRING_G = /(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g;
const SYNC_NOTE =
  "(the server was not told of every change; run lsp_diagnostics on the changed files)";
/** Directories whose files are never edited, whatever the provider says. */
const ALWAYS_PROTECTED = [".git"];

const err = (text: string): ToolResult => ({ text, isError: true });
const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Request \S+ failed with message: /, "");

/** A code action as the server sends it (a bare `Command` has a string `command`). */
interface CodeAction {
  title?: string;
  kind?: string;
  edit?: unknown;
  command?: unknown;
  data?: unknown;
}

/** The refusal of a whole call: earlier passes are undone before it is returned. */
class Refused extends Error {}

interface Slot {
  access: ServerAccess;
  /** Shown path. */
  rel: string;
  /** Text before the call, for the rollback. */
  original?: string;
  /** Text this call last wrote; the rollback restores only a file that still holds it. */
  written?: string;
  /** The last adding pass stopped at MAX_NAMES names with errors. */
  capped?: boolean;
  /** Names with errors asked about. */
  checked: number;
  out: {
    added: { name: string; module: string; at: number }[];
    removed: string[];
    ambiguous: { name: string; line: number; modules: string[] }[];
    notes: string[];
  };
  /** Names never to add again (several candidates, or no edit). */
  skip: Set<string>;
}

/** Edits for one file, computed on the text of `version`. */
interface Plan {
  edits: TextEdit[];
  names: Slot["out"]["added"];
  version: number;
}

interface Candidate {
  module: string;
  action: CodeAction;
}

const isError = (d: LspDiagnostic) => d.severity === undefined || d.severity === 1;
const sameKind = (kind: string | undefined, want: string) =>
  kind === want || (kind?.startsWith(`${want}.`) ?? false);

export const fixImportsTool: ToolSpec = {
  name: "lsp_fix_imports",
  description: "Add missing and remove unused imports in files, write to disk.",
  args: fixArgs,
  async run(ctx, args) {
    const dryRun = args.dryRun === true;
    const slots: Slot[] = [];
    const seen = new Set<string>();
    let warmingMs: number | undefined;
    for (const file of args.files as string[]) {
      const kind = await ctx.pathKind(resolve(ctx.root, file));
      if (kind === "dir") return err(`lsp_fix_imports takes files; ${file} is a folder`);
      if (kind === undefined) return err(`file not found: ${file}`);
      // Errors and code actions from one server, the one whose errors match the project's own
      // checker (on a TS 6 workspace a ts-ls server next to tsgo; see `diagnosticsEngines`).
      const access = await ctx.server(file, { purpose: "diagnostics" });
      const { handle } = access;
      const bad = await ignoredSegment(
        handle.root,
        access.path,
        [...ALWAYS_PROTECTED, ...handle.provider.ignoredDirs],
        handle.provider.ignoredBesideBuildFile,
        (p) => ctx.pathKind(p),
      );
      if (bad !== undefined) return err(`groot does not edit files under ${bad}: ${file}`);
      if (seen.has(access.path)) continue;
      seen.add(access.path);
      if (access.importStuck && !dryRun) {
        return err(
          "imports not fixed: the server has not finished importing the project, so the candidates could be incomplete. Use dryRun=true to see what is known now, or retry after the import finishes (groot_status)",
        );
      }
      if (access.warmingMs !== undefined) {
        if (!dryRun) {
          return err(
            `imports not fixed: the server is still warming up, the candidates could be incomplete. ${warmingNote(access.warmingMs)} (dryRun=true shows what is known now)`,
          );
        }
        warmingMs = Math.max(warmingMs ?? 0, access.warmingMs);
      }
      const out = { added: [], removed: [], ambiguous: [], notes: [] };
      slots.push({
        access,
        rel: displayPath(handle.root, access.path),
        out,
        skip: new Set(),
        checked: 0,
      });
    }
    slots.sort((a, b) => (a.rel < b.rel ? -1 : 1));

    const live: Slot[] = [];
    for (const s of slots) {
      const { handle } = s.access;
      if (!handle.provider.importFixModule) {
        s.out.notes.push(`import fixes are not supported for ${handle.provider.label} files`);
      } else if (!handle.caps.codeAction) {
        s.out.notes.push(
          `${handle.engineName} has no code actions; import fixes are not supported`,
        );
      } else live.push(s);
    }

    const notes: string[] = [];
    let synced = true;
    try {
      for (let pass = 0; pass < (dryRun ? 1 : MAX_PASSES); pass++) {
        const plans = new Map<Slot, Plan>();
        for (const s of live) {
          const plan = await addPlan(ctx, s, dryRun);
          if (plan.edits.length > 0) plans.set(s, plan);
        }
        // A capped file has names not asked yet: go on even when this pass added nothing.
        if (dryRun || (plans.size === 0 && !live.some((s) => s.capped))) break;
        if (plans.size > 0) synced = (await write(ctx, plans)) && synced;
      }
      for (const s of live) {
        if (s.capped) s.out.notes.push(`checked the first ${s.checked} names with errors only`);
      }
      for (const s of live) {
        const plan = await removePlan(ctx, s);
        if (plan.edits.length === 0) continue;
        if (dryRun) {
          s.out.removed.push(...plan.removed);
          continue;
        }
        synced = (await write(ctx, new Map([[s, { ...plan, names: [] }]]))) && synced;
        s.out.removed.push(...plan.removed);
      }
    } catch (e) {
      // Any failure after a pass wrote (refusal, cancel, timeout) undoes the earlier passes.
      const undo = await rollback(ctx, slots);
      if (e instanceof Refused) return err(`${e.message}${undo ? `\n${undo}` : ""}`);
      if (undo) ctx.logger.warn(`lsp_fix_imports: ${undo}`);
      throw e;
    }

    // Errors and warnings left in the files, in the block the edit tools use.
    let errors: EditErrors | undefined;
    if (!dryRun && live.length > 0) {
      const items: FileDiag[] = [];
      try {
        for (const s of live) {
          const r = await s.access.handle.diagnostics(s.access.path, ctx.signal);
          if (!r.fresh) throw new Error("the checker was still updating");
          for (const d of r.items) {
            const item = toDiagItem(d);
            if (item.level <= 2) items.push({ path: s.rel, item });
          }
        }
        errors = { state: "checked", files: live.length, items };
      } catch (e) {
        if (e instanceof CancelledError) throw e;
        const why = (e instanceof Error ? e.message : String(e)).split("\n")[0] as string;
        errors = { state: "skipped", reason: why };
      }
    }
    if (!synced) notes.push(SYNC_NOTE);
    if (ctx.signal.aborted) notes.unshift("(cancel arrived during the write; the fix was applied)");

    const files: FixImportsFile[] = slots.map((s) => ({
      path: s.rel,
      added: [...s.out.added].sort((a, b) => a.at - b.at),
      removed: s.out.removed,
      ambiguous: [...s.out.ambiguous].sort((a, b) => a.line - b.line),
      notes: s.out.notes,
    }));
    return {
      text: formatFixImports({
        files,
        applied: !dryRun,
        ...(errors ? { errors } : {}),
        notes: trailer(notes, warmingMs),
      }),
    };
  },
};

/** One request; server errors become a refusal of the call, cancel and timeout pass through. */
async function ask<T>(ctx: ToolContext, s: Slot, method: string, params: unknown): Promise<T> {
  try {
    return await s.access.handle.request<T>(method, params, ctx.signal);
  } catch (e) {
    if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
    throw new Refused(`imports not fixed: the server failed on ${s.rel}: ${message(e)}`);
  }
}

const textDocument = (ctx: ToolContext, s: Slot) => ({ uri: ctx.toFileUri(s.access.path) });

/** The action's text edits in its own file; resolved first when it has no edit. */
async function editOf(ctx: ToolContext, s: Slot, action: CodeAction): Promise<TextEdit[]> {
  const { handle } = s.access;
  let edit = action.edit;
  if (edit === undefined && handle.caps.codeActionResolve) {
    edit = (await ask<CodeAction | null>(ctx, s, "codeAction/resolve", action))?.edit;
  }
  if (edit === undefined || edit === null) return [];
  const parsed = await parseWorkspaceEdit(edit, {
    root: handle.root,
    protectedDirs: [...ALWAYS_PROTECTED, ...handle.provider.ignoredDirs],
    ...(handle.provider.ignoredBesideBuildFile
      ? { protectedBeside: handle.provider.ignoredBesideBuildFile }
      : {}),
    fromFileUri: (u) => ctx.fromFileUri(u),
    realpath: (p) => ctx.realpath(p),
    pathKind: (p) => ctx.pathKind(p),
  });
  if (!parsed.ok) throw new Refused(parsed.error.replace(/^rename refused/, "imports not fixed"));
  const other = parsed.files.find((f) => f.path !== s.access.path);
  if (other) {
    throw new Refused(
      `imports not fixed: the server's import edit for ${s.rel} also changes ${displayPath(handle.root, other.path)}`,
    );
  }
  return parsed.files[0]?.edits ?? [];
}

/** Code actions of one request that are CodeAction literals of the wanted kind. */
async function actions(
  ctx: ToolContext,
  s: Slot,
  range: TextEdit["range"],
  diagnostics: readonly LspDiagnostic[],
  only: string,
): Promise<CodeAction[]> {
  // The engine may tell the server the file's style first, so the edits keep it.
  const got = await s.access.handle.withFileStyle(s.access.path, () =>
    ask<unknown[] | null>(ctx, s, "textDocument/codeAction", {
      textDocument: textDocument(ctx, s),
      range,
      context: { diagnostics, only: [only], triggerKind: 1 },
    }),
  );
  // Some servers answer `only` with other kinds too (ts-ls): keep the wanted kind.
  return (got ?? []).filter(
    (a): a is CodeAction =>
      typeof a === "object" &&
      a !== null &&
      typeof (a as CodeAction).command !== "string" &&
      sameKind((a as CodeAction).kind ?? only, only),
  );
}

/**
 * One adding pass for a file: the names with one candidate, at most one per module, with edits
 * that do not overlap. Names with several candidates are recorded once and never added. A dry run
 * lists every name with one candidate as added, since nothing is written.
 */
async function addPlan(ctx: ToolContext, s: Slot, dryRun: boolean): Promise<Plan> {
  const { handle, path } = s.access;
  const importFix = handle.provider.importFixModule as (title: string) => string | undefined;
  const { text, version } = await handle.sync(path);
  const lines = text.split(/\r\n|\r|\n/);
  const diags = (await handle.diagnostics(path, ctx.signal)).items;
  const byName = new Map<string, LspDiagnostic>();
  for (const d of diags) {
    const { start, end } = d.range;
    if (!isError(d) || start.line !== end.line) continue;
    const name = (lines[start.line] ?? "").slice(start.character, end.character);
    if (IDENT.test(name) && !s.skip.has(name) && !byName.has(name)) byName.set(name, d);
    if (byName.size >= MAX_NAMES) break;
  }
  s.capped = byName.size >= MAX_NAMES;
  s.checked += byName.size;
  const edits: TextEdit[] = [];
  const names: Slot["out"]["added"] = [];
  const modules = new Set<string>();
  for (const [name, d] of byName) {
    const candidates: Candidate[] = [];
    for (const action of await actions(ctx, s, d.range, [d], "quickfix")) {
      const module = action.title === undefined ? undefined : importFix(action.title);
      if (module !== undefined && !candidates.some((c) => c.module === module)) {
        candidates.push({ module, action });
      }
    }
    const at = d.range.start.line * 1e6 + d.range.start.character;
    if (candidates.length > 1) {
      s.skip.add(name);
      const line = d.range.start.line + 1;
      s.out.ambiguous.push({ name, line, modules: candidates.map((c) => c.module) });
      continue;
    }
    const only = candidates[0];
    if (!only) {
      s.skip.add(name);
      continue;
    }
    if (modules.has(only.module)) continue;
    const mine = await editOf(ctx, s, only.action);
    if (mine.length === 0) {
      s.skip.add(name);
      s.out.notes.push(`not added, the server gave no edit: ${name} (${only.module})`);
      continue;
    }
    if (dryRun) {
      s.out.added.push({ name, module: only.module, at });
      continue;
    }
    if (mine.some((e) => edits.some((o) => overlaps(e, o)))) continue;
    edits.push(...mine);
    names.push({ name, module: only.module, at });
    modules.add(only.module);
  }
  return { edits, names, version };
}

const before = (a: TextEdit["range"]["start"], b: TextEdit["range"]["start"]) =>
  a.line < b.line || (a.line === b.line && a.character < b.character);
const same = (a: TextEdit["range"]["start"], b: TextEdit["range"]["start"]) =>
  a.line === b.line && a.character === b.character;
/**
 * Ranges share text, or start at the same place: two inserts there (two new import lines) are
 * left to the next pass, so the server places the second one next to the first.
 */
const overlaps = (a: TextEdit, b: TextEdit) =>
  same(a.range.start, b.range.start) ||
  (before(a.range.start, b.range.end) && before(b.range.start, a.range.end));

/** The remove-unused action of a file: its edits and the names it removes. */
async function removePlan(ctx: ToolContext, s: Slot): Promise<Plan & { removed: string[] }> {
  const { handle, path } = s.access;
  const { text, version } = await handle.sync(path);
  const lines = text.split(/\r\n|\r|\n/).length;
  const diags = (await handle.diagnostics(path, ctx.signal)).items;
  const range = { start: { line: 0, character: 0 }, end: { line: lines, character: 0 } };
  const action = (await actions(ctx, s, range, diags, REMOVE_KIND))[0];
  if (!action) {
    if (!handle.caps.codeActionKinds.some((k) => sameKind(k, REMOVE_KIND))) {
      s.out.notes.push(`${handle.engineName} does not remove unused imports`);
    }
    return { edits: [], names: [], version, removed: [] };
  }
  const edits = await editOf(ctx, s, action);
  // Removed names: words of the replaced text that the file no longer holds anywhere (an
  // unused name had no other use). Module paths (strings) and import keywords are not names.
  const sorted = [...edits].sort(
    (a, b) =>
      a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character,
  );
  const located = locateEdits(text, sorted) ?? [];
  const words = (t: string) => t.replace(STRING_G, " ").match(IDENT_G) ?? [];
  const old = words(located.map((e) => text.slice(e.start, e.end)).join("\n"));
  const kept = new Set(words(applyEdits(text, located)));
  const keywords = new Set(handle.provider.importKeywords ?? []);
  const removed = [...new Set(old)].filter((n) => !kept.has(n) && !keywords.has(n));
  return { edits, names: [], version, removed };
}

/**
 * Writes one pass (all-or-nothing over its files), tells the server, records the added names.
 * Returns false when a sync after the write failed.
 */
async function write(ctx: ToolContext, plans: Map<Slot, Plan>): Promise<boolean> {
  const writes: FileWrite[] = [];
  for (const [s, plan] of plans) {
    const { handle, path } = s.access;
    const snap = handle.snapshot(path);
    if (!snap) throw new Refused(`imports not fixed, nothing written: ${s.rel} could not be read`);
    // A parallel call may have synced newer text after the server computed the edit.
    if (snap.version !== plan.version) {
      throw new Refused(
        `imports not fixed, nothing written: ${s.rel} changed while the edit was computed (retry)`,
      );
    }
    const sorted = [...plan.edits].sort(
      (a, b) =>
        a.range.start.line - b.range.start.line ||
        a.range.start.character - b.range.start.character,
    );
    const located = locateEdits(snap.text, sorted);
    if (!located) {
      throw new Refused(
        `imports not fixed, nothing written: the edit does not fit ${s.rel} (changed on disk? retry)`,
      );
    }
    writes.push({
      path,
      oldText: snap.text,
      newText: applyEdits(snap.text, located),
      bom: snap.bom,
      mtimeMs: snap.mtimeMs,
      size: snap.size,
    });
  }
  let synced = true;
  const res = await ctx.uncancellable(async () => {
    const r = await ctx.writeFiles(writes);
    if (r.ok) synced = await tell(ctx, [...plans.keys()]);
    return r;
  });
  if (!res.ok) {
    const root = [...plans.keys()][0]?.access.handle.root ?? "";
    throw new Refused(
      `imports not fixed: ${res.error.replace(/^rename\b/, "fix").replaceAll(`${root}/`, "")}`,
    );
  }
  let i = 0;
  for (const [s, plan] of plans) {
    const w = writes[i++] as FileWrite;
    s.original ??= w.oldText;
    s.written = w.newText;
    s.out.added.push(...plan.names);
    // An added name whose error stays is not added again.
    for (const n of plan.names) s.skip.add(n.name);
  }
  return synced;
}

/** Changed-file events and a sync for each file, as `lsp_rename` does after its write. */
async function tell(ctx: ToolContext, slots: readonly Slot[]): Promise<boolean> {
  let synced = true;
  for (const s of slots) {
    const { handle, path } = s.access;
    handle.notify("workspace/didChangeWatchedFiles", {
      changes: [{ uri: ctx.toFileUri(path), type: 2 }],
    });
    await handle.sync(path).catch((e: unknown) => {
      synced = false;
      ctx.logger.warn(`lsp_fix_imports: sync after the write failed for ${s.rel}: ${message(e)}`);
    });
  }
  return synced;
}

/** Puts back the text of every file an earlier pass wrote; a line for the answer on failure. */
async function rollback(ctx: ToolContext, slots: readonly Slot[]): Promise<string | undefined> {
  const writes: FileWrite[] = [];
  const touched: Slot[] = [];
  const kept: string[] = [];
  for (const s of slots) {
    if (s.original === undefined) continue;
    const snap = s.access.handle.snapshot(s.access.path);
    if (!snap) return `(could not undo the earlier changes to ${s.rel})`;
    // Another edit came after this call's write: keep it rather than drop it.
    if (snap.text !== s.written) {
      kept.push(s.rel);
      continue;
    }
    touched.push(s);
    writes.push({
      path: s.access.path,
      oldText: snap.text,
      newText: s.original as string,
      bom: snap.bom,
      mtimeMs: snap.mtimeMs,
      size: snap.size,
    });
  }
  const notUndone = kept.length > 0 ? `(not undone, changed since: ${kept.join(", ")})` : "";
  if (writes.length === 0) return notUndone || undefined;
  const r = await ctx.uncancellable(() => ctx.writeFiles(writes));
  if (!r.ok) {
    const root = touched[0]?.access.handle.root ?? "";
    const why = r.error.replace(/^rename\b/, "undo").replaceAll(`${root}/`, "");
    return `(could not undo the earlier changes: ${why})`;
  }
  await tell(ctx, touched);
  const undone = `(earlier changes undone in ${touched.map((s) => s.rel).join(", ")})`;
  return notUndone ? `${undone}\n${notUndone}` : undone;
}
