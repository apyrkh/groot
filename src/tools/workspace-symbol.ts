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
import { labelLine, labelLines, SYMBOL_KINDS } from "./outline";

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
  /**
   * Data only, not shown: every considered match whose own name (without the container) is
   * exactly the query, not cut to the limit. For a front end that needs the full set of one name.
   */
  exact: SymbolMatch[];
  /**
   * True when `exact` may be incomplete: the server's answer was cut inside the exact matches
   * (a ranked answer lists them first, so a cut that ends on one may have dropped more), or
   * more matches came than this tool looks at, files that hold the query stayed closed in a
   * root with no project config, or a per-project engine had projects the warm-up left unloaded.
   */
  exactCut: boolean;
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
  const exact: SymbolMatch[] = [];
  let exactCut = false;
  let total = 0;
  const notes: string[] = [];
  let warmingMs: number | undefined;
  const seen = new Set<string>();
  for (const space of usable) {
    const { handle, provider } = space;
    const raw = (await handle.workspaceSymbols(query, ctx.signal)) as WorkspaceSymbol[] | null;
    // Per file: its lines, and the same lines as the label rules see them.
    const texts = new Map<string, { lines: readonly string[]; rule: readonly string[] }>();
    // Many symbols share a folder: one stat per sibling path and call.
    const kinds = new Map<string, ReturnType<typeof ctx.pathKind>>();
    const kindAt = (p: string) => {
      const hit = kinds.get(p);
      if (hit) return hit;
      const r = ctx.pathKind(p);
      kinds.set(p, r);
      return r;
    };
    const all = raw ?? [];
    const lower = query.toLowerCase();
    const isExactAnyCase = (s: WorkspaceSymbol) => s.name.toLowerCase() === lower;
    const cap = handle.workspaceSymbolCap;
    if (cap !== undefined && all.length >= cap) {
      // A per-project engine joins answers that each project cut at the cap and ranked on its
      // own: an exact name anywhere may come from a project that dropped more. A single answer
      // is ranked exact names first, so only a last entry that is an exact name can mean that.
      const last = all[Math.min(all.length, MAX_CONSIDERED) - 1];
      if (
        handle.workspaceSymbolPerProject ? all.some(isExactAnyCase) : last && isExactAnyCase(last)
      )
        exactCut = true;
    }
    // Exact names past what this tool looks at are dropped.
    if (all.slice(MAX_CONSIDERED).some(isExactAnyCase)) exactCut = true;
    for (const s of all.slice(0, MAX_CONSIDERED)) {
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
      const isExact = s.name === query;
      if (entries.length >= limit && !isExact) continue;
      let label = SYMBOL_KINDS[s.kind] ?? "symbol";
      let lineText = "";
      if (index !== undefined) {
        let text = texts.get(path);
        if (!text) {
          const lines = splitLines((await ctx.readText(path)) ?? "");
          text = { lines, rule: labelLines(lines) };
          texts.set(path, text);
        }
        lineText = text.lines[index] ?? "";
        const custom = provider.outlineLabel?.({
          kind: s.kind,
          name: s.name,
          line: labelLine(lineText, s.location.range?.start.character ?? 0),
          lines: text.rule,
          index,
          parent: undefined,
        });
        if (custom === null) {
          if (entries.length < limit) total--; // an import binding, not a declaration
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
      const match: SymbolMatch = {
        name: s.containerName ? `${s.containerName}.${s.name}` : s.name,
        label,
        path: displayPath(ctx.base(handle.root), path),
        ...(index !== undefined ? { line: index + 1 } : {}),
        file: path,
        lineText,
        tier,
      };
      if (isExact) exact.push(match);
      if (entries.length < limit) entries.push(match);
    }
    // Files that hold the query stayed closed, so a server that sees only open files missed them.
    if (space.warm.filesLeft) exactCut = true;
    // A per-project engine searched only the projects the warm-up loaded (or the scan stopped early).
    if (space.warm.projectsCapped) exactCut = true;
    const note = warmupNote(space.warm, ctx.oneShot);
    if (note) notes.push(note);
    if (space.warmingMs !== undefined) warmingMs = Math.max(warmingMs ?? 0, space.warmingMs);
  }
  return { entries, total, notes: trailer(notes, warmingMs, ctx.oneShot), exact, exactCut };
}

export const workspaceSymbolTool: ToolSpec = {
  name: "lsp_workspace_symbol",
  args: [
    { name: "query", type: "string", required: true },
    {
      name: "limit",
      flag: "limit",
      type: "integer",
      default: 20,
      min: 1,
      max: WORKSPACE_SYMBOL_MAX_LIMIT,
    },
  ],
  async run(ctx, args) {
    const query = (args.query as string).trim();
    if (query === "") return { text: "bad query: must not be empty", isError: true };
    const found = await searchWorkspaceSymbols(ctx, query, args.limit as number);
    if ("text" in found) return found;
    return {
      text: formatWorkspaceSymbol({ query, ...found }),
      data: found,
    };
  },
};
