import { clip, displayPath, forSymbol, joinLines } from "./shared";

export const MAX_DEFINITIONS = 5;
const SIGNATURE_MAX = 120;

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
  targets: readonly DefinitionTarget[];
  /** Notes printed after the answer (resolution notes, warming note). */
  notes?: readonly string[];
}

export function formatDefinition(input: DefinitionInput): string {
  const { root, symbol, targets } = input;
  const out: string[] = [];
  if (targets.length === 0) {
    out.push(`no definition found ${forSymbol(symbol)}at ${input.at.line}:${input.at.column}`);
  }
  for (const t of targets.slice(0, MAX_DEFINITIONS)) {
    out.push(
      `${symbol === "" ? "" : `${symbol} `}→ ${displayPath(root, t.path)}:${t.line}:${t.column}`,
    );
    const sig = clip(t.lineText, SIGNATURE_MAX);
    if (sig !== "") out.push(`  ${sig}`);
  }
  if (targets.length > MAX_DEFINITIONS) out.push(`+${targets.length - MAX_DEFINITIONS} more`);
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
