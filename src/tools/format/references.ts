import { clip, displayPath, forSymbol, joinLines } from "./shared";

const SNIPPET_MAX = 100;

export interface RefItem {
  /** Absolute path. */
  path: string;
  /** 1-based. */
  line: number;
  column: number;
  /** Source line; used only when snippets are on. */
  lineText?: string;
}

export interface ReferencesInput {
  root: string;
  symbol: string;
  at: { line: number; column: number };
  /** All references, already sorted by path then position and de-duplicated. */
  refs: readonly RefItem[];
  limit: number;
  offset: number;
  snippets: boolean;
  notes?: readonly string[];
}

export function formatReferences(input: ReferencesInput): string {
  const { root, symbol, refs, limit, offset } = input;
  const out: string[] = [];
  const head = symbol === "" ? "" : `${symbol}: `;
  if (refs.length === 0) {
    out.push(`no references found ${forSymbol(symbol)}at ${input.at.line}:${input.at.column}`);
  } else if (offset >= refs.length) {
    out.push(
      `${head}${refs.length} ref${refs.length === 1 ? "" : "s"}, offset=${offset} is past the end (use offset=0)`,
    );
  } else {
    const page = refs.slice(offset, offset + limit);
    const files = new Set(refs.map((r) => r.path)).size;
    const range = page.length === 1 ? `${offset + 1}` : `${offset + 1}-${offset + page.length}`;
    // The range is shown only when the page is not the whole list.
    const showing = page.length === refs.length ? "" : ` (showing ${range})`;
    out.push(
      `${head}${refs.length} ref${refs.length === 1 ? "" : "s"} in ${files} file${files === 1 ? "" : "s"}${showing}`,
    );
    const width = Math.max(...page.map((r) => `${r.line}:${r.column}`.length));
    let current: string | undefined;
    for (const r of page) {
      if (r.path !== current) {
        current = r.path;
        out.push(displayPath(root, r.path));
      }
      const pos = `${r.line}:${r.column}`;
      const snip = input.snippets && r.lineText !== undefined ? clip(r.lineText, SNIPPET_MAX) : "";
      out.push(snip === "" ? `  ${pos}` : `  ${pos.padEnd(width)}  ${snip}`);
    }
    const left = refs.length - offset - page.length;
    if (left > 0) out.push(`+${left} more → offset=${offset + page.length}`);
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
