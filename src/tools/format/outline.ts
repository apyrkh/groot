import { joinLines } from "./shared";

export const OUTLINE_MAX_LINES = 300;

export interface OutlineNode {
  /** 1-based line of the symbol's name. */
  line: number;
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
  let hidden = 0;
  const walk = (nodes: readonly OutlineNode[], level: number) => {
    for (const n of nodes) {
      if (level > depth) hidden++;
      else
        lines.push(
          `${"  ".repeat(level)}${n.line}  ${n.label}${n.name === n.label ? "" : ` ${n.name}`}`,
        );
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
        `+${shown - OUTLINE_MAX_LINES} more symbols${depth > 1 ? ` → depth=${depth - 1} for fewer` : ""}`,
      );
    if (hidden > 0) out.push(`+${hidden} nested → depth=${depth + 1}`);
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
