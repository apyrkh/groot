import { ignoredSegment } from "../core/ignored";
import { splitLines } from "../core/position";
import type { ToolSpec } from "../core/tool-core";
import type { LspRange } from "./common";
import { displayPath, trailer } from "./format/shared";
import {
  formatWorkspaceSymbol,
  WORKSPACE_SYMBOL_MAX_LIMIT,
  type WorkspaceSymbolEntry,
  warmupNote,
} from "./format/workspace-symbol";
import { SYMBOL_KINDS } from "./outline";

/** `SymbolInformation` or `WorkspaceSymbol` (whose location may have no range). */
interface WorkspaceSymbol {
  name: string;
  kind: number;
  containerName?: string;
  location: { uri: string; range?: LspRange };
}

/** Matches looked at before the limit; the server ranks, so the tail is not worth the reads. */
const MAX_CONSIDERED = 500;

export const workspaceSymbolTool: ToolSpec = {
  name: "lsp_workspace_symbol",
  description: "Find symbols by name in the workspace; no file needed.",
  args: [
    { name: "query", type: "string", required: true, description: "Name or part of one" },
    {
      name: "limit",
      type: "integer",
      default: 20,
      min: 1,
      max: WORKSPACE_SYMBOL_MAX_LIMIT,
      description: "Max matches",
    },
  ],
  async run(ctx, args) {
    const query = (args.query as string).trim();
    if (query === "") return { text: 'bad argument "query": must not be empty', isError: true };
    const limit = args.limit as number;

    const spaces = await ctx.workspaces();
    if (spaces.length === 0)
      return { text: "no source files of a supported language in the workspace", isError: true };
    const usable = spaces.filter((s) => s.handle.caps.workspaceSymbol);
    if (usable.length === 0)
      return {
        text: "this language server has no workspace symbol support; use rg",
        isError: true,
      };

    const entries: WorkspaceSymbolEntry[] = [];
    let total = 0;
    const notes: string[] = [];
    let warmingMs: number | undefined;
    const seen = new Set<string>();
    for (const space of usable) {
      const { handle, provider } = space;
      const raw = (await handle.workspaceSymbols(query, ctx.signal)) as WorkspaceSymbol[] | null;
      const texts = new Map<string, readonly string[]>();
      // Many symbols share a folder: one stat per build file path and call.
      const isFile = new Map<string, Promise<boolean>>();
      const fileAt = (p: string) => {
        const hit = isFile.get(p);
        if (hit) return hit;
        const r = ctx.pathKind(p).then((k) => k === "file");
        isFile.set(p, r);
        return r;
      };
      for (const s of (raw ?? []).slice(0, MAX_CONSIDERED)) {
        let path: string;
        try {
          path = ctx.fromFileUri(s.location.uri);
        } catch {
          continue; // not a file: URI
        }
        if (
          (await ignoredSegment(
            handle.root,
            path,
            provider.ignoredDirs,
            provider.ignoredBesideBuildFile,
            fileAt,
          )) !== undefined
        )
          continue;
        const index = s.location.range?.start.line;
        const key = `${path}:${index}:${s.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        total++;
        if (entries.length >= limit) continue;
        let label = SYMBOL_KINDS[s.kind] ?? "symbol";
        if (index !== undefined) {
          let lines = texts.get(path);
          if (!lines) {
            lines = splitLines((await ctx.readText(path)) ?? "");
            texts.set(path, lines);
          }
          const custom = provider.outlineLabel?.({
            kind: s.kind,
            name: s.name,
            line: lines[index] ?? "",
            lines,
            index,
            parent: undefined,
          });
          if (custom === null) {
            total--; // an import binding, not a declaration
            continue;
          }
          label = custom ?? label;
        }
        entries.push({
          name: s.containerName ? `${s.containerName}.${s.name}` : s.name,
          label,
          path: displayPath(handle.root, path),
          ...(index !== undefined ? { line: index + 1 } : {}),
        });
      }
      const note = warmupNote(space.warm);
      if (note) notes.push(note);
      if (space.warmingMs !== undefined) warmingMs = Math.max(warmingMs ?? 0, space.warmingMs);
    }
    return {
      text: formatWorkspaceSymbol({ query, entries, total, notes: trailer(notes, warmingMs) }),
    };
  },
};
