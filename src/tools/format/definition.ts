import { clip, displayPath, forSymbol, joinLines } from "./shared";

/** Targets per page for `definition` and `type`. */
export const MAX_DEFINITIONS = 5;
/** Targets per page for `implementation`. */
export const MAX_IMPLEMENTATIONS = 20;
const SIGNATURE_MAX = 120;

export type DefinitionKind = "definition" | "type" | "implementation";

export const pageSize = (kind: DefinitionKind): number =>
  kind === "implementation" ? MAX_IMPLEMENTATIONS : MAX_DEFINITIONS;

export interface DefinitionTarget {
  /** Absolute path of the target file. */
  path: string;
  /** 1-based. */
  line: number;
  column: number;
  /** Source line at the target, untrimmed. */
  lineText: string;
}

export interface DefinitionInput {
  root: string;
  symbol: string;
  /** 1-based position of the request, for the "not found" line. */
  at: { line: number; column: number };
  /** The whole list. The page is cut here, so a target past it needs no source line. */
  targets: readonly DefinitionTarget[];
  /** Default `definition`. */
  kind?: DefinitionKind;
  /** Targets skipped (paging). */
  offset?: number;
  /** Notes printed after the answer (resolution notes, warming note). */
  notes?: readonly string[];
}

const NONE: Record<DefinitionKind, string> = {
  definition: "no definition found",
  type: "no type definition found",
  implementation: "no implementations found",
};

export function formatDefinition(input: DefinitionInput): string {
  const { root, symbol, targets } = input;
  const kind = input.kind ?? "definition";
  const offset = input.offset ?? 0;
  const size = pageSize(kind);
  const page = targets.slice(offset, offset + size);
  const out: string[] = [];
  if (targets.length === 0) {
    out.push(`${NONE[kind]} ${forSymbol(symbol)}at ${input.at.line}:${input.at.column}`);
  } else if (page.length === 0) {
    out.push(`${targets.length} found, offset=${offset} is past the end (use offset=0)`);
  } else if (kind === "implementation") {
    const n = `${targets.length} implementation${targets.length === 1 ? "" : "s"}`;
    const shown =
      page.length < targets.length ? ` (showing ${offset + 1}-${offset + page.length})` : "";
    out.push(`${symbol === "" ? "" : `${symbol}: `}${n}${shown}`);
  }
  for (const t of page) {
    out.push(
      `${symbol === "" ? "" : `${symbol} `}→ ${displayPath(root, t.path)}:${t.line}:${t.column}`,
    );
    const sig = clip(t.lineText, SIGNATURE_MAX);
    if (sig !== "") out.push(`  ${sig}`);
  }
  const left = targets.length - offset - page.length;
  if (left > 0) out.push(`+${left} more → offset=${offset + page.length}`);
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
