import type { ArgSpec } from "../core/args";
import { checkNotFinishedNote } from "../core/notes";
import { resolve } from "../core/paths";
import type { ServerAccess, ToolContext, ToolSpec } from "../core/tool-core";
import { CancelledError } from "../lsp/client";
import {
  type FileSection,
  formatDiagnostics,
  type SeverityFilter,
  toDiagItem,
} from "./format/diagnostics";
import { displayPath, trailer } from "./format/shared";

/** The answer as data for the shell command's exit code. */
export interface DiagnosticsData {
  /** Errors the text lists (counted or shown), in all files. */
  errors: number;
  /**
   * One line for each file with no answer (not found, a failed server; `<path> — <reason>`),
   * left out of the text.
   */
  failures: string[];
}

/** Open documents kept free in a batch: the server may hold others open (a kept file). */
const OPEN_MARGIN = 2;

/** `check` answers only for the files it got: the answer must not read as a whole-project check. */
export const IMPORTERS_NOTE =
  "(files that import these were not checked: after a change of an export, run the project's type check)";

const diagnosticsArgs: readonly ArgSpec[] = [
  {
    name: "files",
    type: "string[]",
    required: true,
    min: 1,
  },
  {
    name: "severity",
    flag: "severity",
    type: "string",
    enum: ["error", "warning", "all"],
    default: "warning",
  },
];

/** The short reason from a sync error ("file not found: x" → "file not found"). */
function reasonOf(e: unknown, file: string): string {
  const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0] as string;
  return msg.endsWith(`: ${file}`) ? msg.slice(0, -(file.length + 2)) : msg;
}

type Slot = { file: string; server?: ServerAccess; error?: string };

/** Section of one synced file: its diagnostics now, or why there are none. */
async function checkOne(ctx: ToolContext, s: Slot): Promise<FileSection> {
  if (!s.server) return { path: ctx.shown(s.file), error: s.error ?? "failed" };
  const { handle, path } = s.server;
  const name = displayPath(ctx.base(handle.root), path);
  try {
    const r = await handle.diagnostics(path, ctx.signal);
    if (r.notChecked) {
      const config = displayPath(ctx.base(handle.root), r.notChecked.config);
      return { path: name, notChecked: { config, why: r.notChecked.why } };
    }
    return {
      path: name,
      items: r.items.map(toDiagItem),
      ...(r.fresh ? {} : { notes: [checkNotFinishedNote(r.ms)] }),
    };
  } catch (e) {
    if (e instanceof CancelledError) throw e;
    return { path: name, error: reasonOf(e, name) };
  }
}

/**
 * Syncs and checks `files` in batches that fit the open-file limit: a batch is synced first, so
 * the version each pull waits for is the final one, and no document of a batch closes before
 * its pull. A file seen before (in `seen`, by real path) gets no section.
 */
async function checkFiles(
  ctx: ToolContext,
  files: readonly string[],
  seen: Set<string>,
): Promise<{ sections: FileSection[]; slots: Slot[]; warmingMs: number }> {
  const sections: FileSection[] = [];
  const slots: Slot[] = [];
  let batch: Slot[] = [];
  let warmingMs = 0;
  // The smallest open-file limit of the servers seen: each file of a batch is open in one of them.
  let room = Number.POSITIVE_INFINITY;
  const flush = async () => {
    // One readiness wait per server and batch, after its files are open: a wait per file would
    // pay the server's quiet time once per file.
    const handles = new Set(batch.flatMap((s) => (s.server ? [s.server.handle] : [])));
    for (const handle of handles) {
      const ready = await handle.waitReady(ctx.signal);
      if (!ready.ready) warmingMs = Math.max(warmingMs, ready.ms);
    }
    sections.push(...(await Promise.all(batch.map((s) => checkOne(ctx, s)))));
    batch = [];
  };
  for (const file of files) {
    if (batch.filter((s) => s.server).length >= room) await flush();
    let slot: Slot;
    try {
      // A separate server may answer diagnostics (see `LanguageProvider.diagnosticsEngines`).
      // A missing file is "not found" for any extension, before a provider is looked up.
      if ((await ctx.pathKind(resolve(ctx.root, file))) === undefined) {
        slot = { file, error: "file not found" };
      } else {
        const server = await ctx.server(file, { purpose: "diagnostics" });
        if (seen.has(server.path)) continue; // same file under another spelling
        seen.add(server.path);
        room = Math.min(room, Math.max(1, server.handle.maxDocs - OPEN_MARGIN));
        slot = { file, server };
      }
    } catch (e) {
      if (e instanceof CancelledError) throw e;
      slot = { file, error: reasonOf(e, ctx.shown(file)) };
    }
    slots.push(slot);
    batch.push(slot);
  }
  await flush();
  return { sections, slots, warmingMs };
}

export const diagnosticsTool: ToolSpec = {
  name: "lsp_diagnostics",
  args: [...diagnosticsArgs],
  // `checkFiles` waits once per batch of opened files.
  readiness: "file",
  async run(ctx, args) {
    const files = [...new Set(args.files as string[])];
    const filter = args.severity as SeverityFilter;
    const { sections, slots, warmingMs } = await checkFiles(ctx, files, new Set());

    const warming = Math.max(warmingMs, ...slots.map((s) => s.server?.warmingMs ?? 0));
    // A failed file is not part of the listing (the shell prints it on stderr), unless every
    // file failed: then the text is the failed lines.
    const isFailed = (i: number) => sections[i]?.error !== undefined;
    const failures = sections.flatMap((s, i) => (isFailed(i) ? [`${s.path} — ${s.error}`] : []));
    const failed = failures.length === sections.length;
    const text = formatDiagnostics(
      failed ? sections : sections.filter((_, i) => !isFailed(i)),
      filter,
      trailer(failed ? [] : [IMPORTERS_NOTE], warming > 0 ? warming : undefined, ctx.oneShot),
    );
    const errors = sections.reduce(
      (n, s) => n + (s.items ?? []).filter((i) => i.level === 1).length,
      0,
    );
    return {
      text,
      ...(failed ? { isError: true } : {}),
      data: { errors, failures } satisfies DiagnosticsData,
    };
  },
};
