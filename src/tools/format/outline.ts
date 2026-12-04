import { joinLines } from "./shared";

export const OUTLINE_MAX_LINES = 300;
/** Largest `depth` the tool takes. */
export const OUTLINE_MAX_DEPTH = 6;

export interface OutlineNode {
  /** 1-based line of the symbol's name. */
  line: number;
  /** 1-based first and last line of the symbol's whole range (not printed). */
  startLine: number;
  endLine: number;
  label: string;
  name: string;
  children: readonly OutlineNode[];
}

export interface OutlineInput {
  /** Path as shown to the agent. */
  file: string;
  nodes: readonly OutlineNode[];
  /** 1 = top level only. */
  depth: number;
  notes?: readonly string[];
}

const count = (nodes: readonly OutlineNode[]): number =>
  nodes.reduce((n, x) => n + 1 + count(x.children), 0);

export function formatOutline(input: OutlineInput): string {
  const { depth } = input;
  const lines: string[] = [];
  /** Line of the symbol of each entry in `lines`. */
  const at: number[] = [];
  let hidden = 0;
  const walk = (nodes: readonly OutlineNode[], level: number) => {
    for (const n of nodes) {
      if (level > depth) hidden++;
      else {
        lines.push(
          `${"  ".repeat(level)}${n.line}  ${n.label}${n.label === "constructor" && n.name === n.label ? "" : ` ${n.name}`}`,
        );
        at.push(n.line);
      }
      walk(n.children, level + 1);
    }
  };
  walk(input.nodes, 1);
  const total = count(input.nodes);
  const out: string[] = [];
  if (total === 0) out.push(`${input.file} — no symbols`);
  else {
    const shown = lines.length;
    out.push(`${input.file} — ${shown} symbol${shown === 1 ? "" : "s"}`);
    out.push(...lines.slice(0, OUTLINE_MAX_LINES));
    if (shown > OUTLINE_MAX_LINES)
      out.push(
        `+${shown - OUTLINE_MAX_LINES} more symbols from line ${at[OUTLINE_MAX_LINES]} → read from there${depth > 1 ? `, or --depth ${depth - 1} for fewer` : ""}`,
      );
    if (hidden > 0)
      out.push(
        depth < OUTLINE_MAX_DEPTH
          ? `+${hidden} nested → --depth ${depth + 1}`
          : `+${hidden} nested below --depth ${depth} → read the file for them`,
      );
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
