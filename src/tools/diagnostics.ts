import type { ArgSpec } from "../core/args";
import { checkNotFinishedNote, ImportingError } from "../core/notes";
import type { ServerAccess, ToolSpec } from "../core/tool-core";
import { CancelledError } from "../lsp/client";
import {
  type FileSection,
  formatDiagnostics,
  type SeverityFilter,
  toDiagItem,
} from "./format/diagnostics";
import { displayPath, trailer } from "./format/shared";

export const MAX_FILES = 20;

/** The answer as data for the shell command's exit code. */
export interface DiagnosticsData {
  /** Errors the text lists (counted or shown), in all files. */
  errors: number;
  /** Files with no answer (not found, a failed server); an importing server is not counted. */
  failed: number;
}

const diagnosticsArgs: readonly ArgSpec[] = [
  {
    name: "files",
    type: "string[]",
    required: true,
    min: 1,
    max: MAX_FILES,
  },
  {
    name: "severity",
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

export const diagnosticsTool: ToolSpec = {
  name: "lsp_diagnostics",
  args: [...diagnosticsArgs],
  async run(ctx, args) {
    const files = [...new Set(args.files as string[])];
    const filter = args.severity as SeverityFilter;

    // Sync every file first, so the version we wait for is the final one.
    type Slot = { file: string; server?: ServerAccess; error?: string; importing?: boolean };
    const slots: Slot[] = [];
    const seen = new Set<string>();
    for (const file of files) {
      try {
        // A separate server may answer diagnostics (see `LanguageProvider.diagnosticsEngines`).
        const server = await ctx.server(file, { purpose: "diagnostics" });
        if (seen.has(server.path)) continue; // same file under another spelling
        seen.add(server.path);
        slots.push({ file, server });
      } catch (e) {
        if (e instanceof CancelledError) throw e;
        // An importing server is not a failure: its text says when to ask again.
        if (e instanceof ImportingError) slots.push({ file, error: e.message, importing: true });
        else slots.push({ file, error: reasonOf(e, ctx.shown(file)) });
      }
    }

    const sections: FileSection[] = await Promise.all(
      slots.map(async (s): Promise<FileSection> => {
        if (!s.server) return { path: ctx.shown(s.file), error: s.error ?? "failed" };
        const { handle, path } = s.server;
        const name = displayPath(ctx.base(handle.root), path);
        try {
          const r = await handle.diagnostics(path, ctx.signal);
          return {
            path: name,
            items: r.items.map(toDiagItem),
            ...(r.fresh ? {} : { notes: [checkNotFinishedNote(r.ms)] }),
          };
        } catch (e) {
          if (e instanceof CancelledError) throw e;
          return { path: name, error: reasonOf(e, name) };
        }
      }),
    );

    const warming = Math.max(0, ...slots.map((s) => s.server?.warmingMs ?? 0));
    const text = formatDiagnostics(
      sections,
      filter,
      trailer([], warming > 0 ? warming : undefined, ctx.oneShot),
    );
    const failedFiles = sections.filter(
      (s, i) => s.error !== undefined && !slots[i]?.importing,
    ).length;
    const failed = sections.every((s) => s.error !== undefined) && !slots.some((s) => s.importing);
    const errors = sections.reduce(
      (n, s) => n + (s.items ?? []).filter((i) => i.level === 1).length,
      0,
    );
    return {
      text,
      ...(failed ? { isError: true } : {}),
      data: { errors, failed: failedFiles } satisfies DiagnosticsData,
    };
  },
};
