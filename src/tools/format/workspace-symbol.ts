import type { WarmResult } from "../../core/workspace";
import { joinLines } from "./shared";

/** Largest `limit` the tool takes. */
export const WORKSPACE_SYMBOL_MAX_LIMIT = 100;

export interface WorkspaceSymbolEntry {
  /** `container.name` when the server gave a container. */
  name: string;
  label: string;
  /** Path as shown to the agent. */
  path: string;
  /** 1-based line; undefined when the server gave no range. */
  line?: number;
}

export interface WorkspaceSymbolInput {
  query: string;
  /** The entries to show (already cut to the limit). */
  entries: readonly WorkspaceSymbolEntry[];
  /** Matches before the cut. */
  total: number;
  notes?: readonly string[];
}

/** Says how much of the workspace was searched, when the warm-up could not cover it. */
export function warmupNote(warm: WarmResult): string | undefined {
  if (!warm.capped) return undefined;
  if (warm.filesLeft)
    return `(${warm.filesLeft} more ${warm.filesLeft === 1 ? "file holds" : "files hold"} the query but stayed closed at the open-file limit; with no project config the server sees only open files, use a longer query or rg)`;
  if (warm.loaded >= warm.projects)
    return "(workspace too large to scan fully; some projects may not be searched)";
  const searched = `searched ${warm.loaded} of ${warm.projects} projects`;
  return warm.full
    ? `(${searched}; the open-file limit is reached, use rg for the rest)`
    : `(${searched}; repeat the call to load more)`;
}

export function formatWorkspaceSymbol(input: WorkspaceSymbolInput): string {
  const { entries, total } = input;
  const out: string[] = [];
  if (entries.length === 0) out.push(`no symbol matches "${input.query}"`);
  for (const e of entries)
    out.push(`${e.name}  ${e.label}  ${e.path}${e.line ? `:${e.line}` : ""}`);
  if (total > entries.length) {
    out.push(
      entries.length < WORKSPACE_SYMBOL_MAX_LIMIT
        ? `+${total - entries.length} more → limit=${Math.min(total, WORKSPACE_SYMBOL_MAX_LIMIT)} or a longer query`
        : `+${total - entries.length} more → a longer query`,
    );
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
