import { clip, displayPath, forSymbol, joinLines, type PathBase } from "./shared";

const SNIPPET_MAX = 100;
const HINT = "--snippets for source lines";

export interface RefItem {
  /** Absolute path. */
  path: string;
  /** 1-based. */
  line: number;
  column: number;
  /** Source line; used only when snippets are on. */
  lineText?: string;
  /** Enclosing function or member; undefined at top level or when unknown. */
  name?: string;
}

export interface ReferencesInput {
  root: PathBase;
  symbol: string;
  at: { line: number; column: number };
  /** All references, already sorted by path then position and de-duplicated. */
  refs: readonly RefItem[];
  limit: number;
  offset: number;
  snippets: boolean;
  /** True when snippets were turned off by auto mode (adds the hint). */
  snippetsHint?: boolean;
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
      `${head}${refs.length} ref${refs.length === 1 ? "" : "s"}, --offset ${offset} is past the end (use --offset 0)`,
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
    if (input.snippets) {
      const width = Math.max(...page.map((r) => `${r.line}:${r.column}`.length));
      let current: string | undefined;
      for (const r of page) {
        if (r.path !== current) {
          current = r.path;
          out.push(displayPath(root, r.path));
        }
        const pos = `${r.line}:${r.column}`;
        const snip = r.lineText !== undefined ? clip(r.lineText, SNIPPET_MAX) : "";
        const text = `${r.name ? `in ${r.name}: ` : ""}${snip}`.trimEnd();
        out.push(text === "" ? `  ${pos}` : `  ${pos.padEnd(width)}  ${text}`);
      }
    } else {
      // Compact: one line per file; runs of refs with the same enclosing name, joined with
      // ` · `: `<path>  <pos> · <name> <pos> <pos>`.
      const lines: string[] = [];
      let current: string | undefined;
      let run: string | undefined;
      for (const r of page) {
        const pos = `${r.line}:${r.column}`;
        const named = r.name ? `${r.name} ${pos}` : pos;
        if (r.path !== current) {
          current = r.path;
          run = r.name;
          lines.push(`${displayPath(root, r.path)}  ${named}`);
        } else if (r.name === run) {
          lines[lines.length - 1] += ` ${pos}`;
        } else {
          run = r.name;
          lines[lines.length - 1] += ` · ${named}`;
        }
      }
      out.push(...lines);
    }
    const left = refs.length - offset - page.length;
    const hint = input.snippetsHint ? HINT : "";
    if (left > 0) {
      out.push(
        `+${left} more → --offset ${offset + page.length}${hint === "" ? "" : ` · ${hint}`}`,
      );
    } else if (hint !== "") {
      out.push(hint);
    }
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
