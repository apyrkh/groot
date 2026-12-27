// Ranges of syntax around places in a file, from the language server: it has parsed the file,
// so groot does not guess where a statement or a call starts and ends.
import type { ToolContext } from "../core/tool-core";
import { CancelledError, RequestTimeoutError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import type { LspPosition, LspRange } from "./common";

interface SelectionRange {
  range: LspRange;
  parent?: SelectionRange;
}

/** The ranges around one place, the smallest first; undefined when the server gave none. */
export type RangeChain = readonly LspRange[] | undefined;

/**
 * The ranges around each place of an open file, in one request; none without places. A failed
 * request or a missing answer is an undefined chain, for the caller to say. A cancel and a
 * timeout throw.
 */
export async function rangesAt(
  ctx: ToolContext,
  handle: ServerHandle,
  uri: string,
  positions: readonly LspPosition[],
): Promise<RangeChain[]> {
  if (positions.length === 0) return [];
  let answer: (SelectionRange | null)[] | null = null;
  if (handle.caps.selectionRange) {
    try {
      answer = await handle.request<(SelectionRange | null)[] | null>(
        "textDocument/selectionRange",
        { textDocument: { uri }, positions },
        ctx.signal,
      );
    } catch (e) {
      if (ctx.signal.aborted || e instanceof CancelledError || e instanceof RequestTimeoutError)
        throw e;
    }
  }
  return positions.map((_, i) => {
    const chain: LspRange[] = [];
    for (let s = answer?.[i] ?? undefined; s; s = s.parent) chain.push(s.range);
    return chain.length > 0 ? chain : undefined;
  });
}

/** 1-based lines of the places whose chain is missing, each line once. */
export function linesWithoutRanges(
  positions: readonly LspPosition[],
  chains: readonly RangeChain[],
): number[] {
  return [...new Set(positions.filter((_, i) => !chains[i]).map((p) => p.line + 1))];
}

/** Lines that the note names, at most. */
const NOTE_LINES = 10;

/** One line that says which entries (`tests`, `exports`) an answer may leave out. */
export function noRangesNote(what: string, lines: readonly number[]): string {
  const more = lines.length > NOTE_LINES ? ", …" : "";
  const at = `line${lines.length > 1 ? "s" : ""} ${lines.slice(0, NOTE_LINES).join(", ")}${more}`;
  return `(${what} may be missing, see ${at}: the language server gave no ranges for them)`;
}
