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

/**
 * Says how much of the workspace was searched, when the warm-up could not cover it: one line for
 * the query files left closed, one for the projects or the scan limit; both when both apply. A
 * one-shot process cannot go on by a repeat call, so it says so instead.
 */
export function warmupNote(warm: WarmResult, oneShot = false): string | undefined {
  const lines: string[] = [];
  if (warm.filesLeft)
    lines.push(
      `(${warm.filesLeft} more ${warm.filesLeft === 1 ? "file holds" : "files hold"} the query but stayed closed at the open-file limit; use a longer query or rg)`,
    );
  if (warm.projectsCapped) {
    if (warm.loaded >= warm.projects)
      lines.push("(workspace too large to scan fully; some projects may not be searched)");
    else {
      const searched = `searched ${warm.loaded} of ${warm.projects} projects`;
      lines.push(
        warm.full
          ? `(${searched}; the open-file limit is reached, use rg for the rest)`
          : oneShot
            ? `(${searched}; one groot run loads no more: use a longer query, or rg for the rest)`
            : `(${searched}; repeat the call to load more)`,
      );
    }
  }
  return lines.length > 0 ? lines.join("\n") : undefined;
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
