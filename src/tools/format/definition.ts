import { type Body, bodyLines, bodySpan, type NoBody, noBodyNote } from "./body";
import { clip, displayPath, forSymbol, joinLines, type PathBase } from "./shared";

/** Targets per page for `definition` and `type`. */
export const MAX_DEFINITIONS = 5;
/** Targets per page for `implementation`. */
export const MAX_IMPLEMENTATIONS = 20;
const SIGNATURE_MAX = 120;
/** Signature lines printed at most without `body`; `  …` follows when it is still open. */
export const SIGNATURE_MAX_LINES = 10;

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
  /** The symbol's source (`body: true`), printed instead of the source line. */
  body?: Body;
  /** The symbol's lines and its signature lines from the target line, printed instead of it. */
  signature?: Signature;
  /** True when `path` is not a file path (a library URI). */
  external?: boolean;
  /** The servers that gave this place; set only when more than one server is in the answer. */
  servers?: readonly string[];
}

export interface Signature {
  /** 1-based, inclusive: the symbol's range. */
  startLine: number;
  endLine: number;
  /** Source lines from the target line on, untrimmed. */
  lines: readonly string[];
  /** True when the round brackets are still open after the last line. */
  open: boolean;
}

export interface DefinitionInput {
  root: PathBase;
  symbol: string;
  /** 1-based position of the request, for the "not found" line. */
  at: { line: number; column: number };
  /** The whole list. The page is cut here, so a target past it needs no source line. */
  targets: readonly DefinitionTarget[];
  /** Default `definition`. */
  kind?: DefinitionKind;
  /** Targets skipped (paging). */
  offset?: number;
  /** `body: true` found no body at any shown target. */
  noBody?: NoBody;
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
    out.push(`${targets.length} found, --offset ${offset} is past the end (use --offset 0)`);
  } else if (kind === "implementation") {
    const n = `${targets.length} implementation${targets.length === 1 ? "" : "s"}`;
    const shown =
      page.length < targets.length ? ` (showing ${offset + 1}-${offset + page.length})` : "";
    out.push(`${symbol === "" ? "" : `${symbol}: `}${n}${shown}`);
  }
  for (const t of page) {
    out.push(
      `${symbol === "" ? "" : `${symbol} `}→ ${displayPath(root, t.path)}:${t.line}:${t.column}${t.body ? bodySpan(t.body) : t.signature ? bodySpan(t.signature) : ""}${t.servers ? `  [${t.servers.join(", ")}]` : ""}`,
    );
    if (t.body) {
      out.push(...bodyLines(t.body));
      continue;
    }
    if (t.signature) {
      for (const l of t.signature.lines) {
        const line = clip(l, SIGNATURE_MAX);
        out.push(line === "" ? "" : `  ${line}`);
      }
      if (t.signature.open) out.push("  …");
      continue;
    }
    const sig = clip(t.lineText, SIGNATURE_MAX);
    if (sig !== "") out.push(`  ${sig}`);
  }
  const left = targets.length - offset - page.length;
  if (left > 0) out.push(`+${left} more → --offset ${offset + page.length}`);
  if (input.noBody && page.length > 0) out.push(noBodyNote(input.noBody));
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
