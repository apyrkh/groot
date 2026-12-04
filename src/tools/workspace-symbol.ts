import { ignoredSegment } from "../core/ignored";
import { relative } from "../core/paths";
import { splitLines } from "../core/position";
import type { ToolContext, ToolResult, ToolSpec } from "../core/tool-core";
import type { SymbolTier } from "../providers/types";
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

/** One match of the search, as data (`ToolResult.data` of `lsp_workspace_symbol`). */
export interface SymbolMatch extends WorkspaceSymbolEntry {
  /** Absolute path. */
  file: string;
  /** Source text of the line of the name; empty when the server gave no line. */
  lineText: string;
  /** From `LanguageProvider.symbolTier`; 2 when the provider has none. */
  tier: SymbolTier;
}

export interface SymbolSearch {
  /** The matches to show (cut to the limit). */
  entries: SymbolMatch[];
  /** Matches before the cut. */
  total: number;
  notes: string[];
}

/** The workspace symbol search without the formatting: matches as data, or an error result. */
export async function searchWorkspaceSymbols(
  ctx: ToolContext,
  query: string,
  limit: number,
): Promise<SymbolSearch | ToolResult> {
  const spaces = await ctx.workspaces(query);
  if (spaces.length === 0)
    return { text: "no source files of a supported language in the workspace", isError: true };
  const usable = spaces.filter((s) => s.handle.caps.workspaceSymbol);
  if (usable.length === 0)
    return {
      text: "this language server has no workspace symbol support; use rg",
      isError: true,
    };

  const entries: SymbolMatch[] = [];
  let total = 0;
  const notes: string[] = [];
  let warmingMs: number | undefined;
  const seen = new Set<string>();
  for (const space of usable) {
    const { handle, provider } = space;
    const raw = (await handle.workspaceSymbols(query, ctx.signal)) as WorkspaceSymbol[] | null;
    const texts = new Map<string, readonly string[]>();
    // Many symbols share a folder: one stat per sibling path and call.
    const kinds = new Map<string, ReturnType<typeof ctx.pathKind>>();
    const kindAt = (p: string) => {
      const hit = kinds.get(p);
      if (hit) return hit;
      const r = ctx.pathKind(p);
      kinds.set(p, r);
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
          kindAt,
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
      let lineText = "";
      if (index !== undefined) {
        let lines = texts.get(path);
        if (!lines) {
          lines = splitLines((await ctx.readText(path)) ?? "");
          texts.set(path, lines);
        }
        lineText = lines[index] ?? "";
        const custom = provider.outlineLabel?.({
          kind: s.kind,
          name: s.name,
          line: lineText,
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
      const tier =
        provider.symbolTier?.({
          relPath: relative(handle.root, path),
          inContainer: Boolean(s.containerName),
          lineText,
        }) ?? 2;
      entries.push({
        name: s.containerName ? `${s.containerName}.${s.name}` : s.name,
        label,
        path: displayPath(handle.root, path),
        ...(index !== undefined ? { line: index + 1 } : {}),
        file: path,
        lineText,
        tier,
      });
    }
    const note = warmupNote(space.warm);
    if (note) notes.push(note);
    if (space.warmingMs !== undefined) warmingMs = Math.max(warmingMs ?? 0, space.warmingMs);
  }
  return { entries, total, notes: trailer(notes, warmingMs) };
}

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
    const found = await searchWorkspaceSymbols(ctx, query, args.limit as number);
    if ("text" in found) return found;
    return {
      text: formatWorkspaceSymbol({ query, ...found }),
      data: found,
    };
  },
};
