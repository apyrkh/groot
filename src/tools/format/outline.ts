import { LONG_LINE_CHARS, STRUCTURE_MAX_BYTES } from "../../core/text-files";
import { joinLines, symbolText } from "./shared";

export const OUTLINE_MAX_LINES = 300;
/** Largest `depth` the tool takes. */
export const OUTLINE_MAX_DEPTH = 6;

export interface OutlineNode {
  /** 1-based line of the symbol's name. */
  line: number;
  /** 1-based first and last line of the symbol's whole range (not printed). */
  startLine: number;
  endLine: number;
  /**
   * 0-based UTF-16 columns of the range's start and (exclusive) end, for a node of groot's own
   * parse only: there, siblings can share a line.
   */
  startColumn?: number;
  endColumn?: number;
  /** 0-based UTF-16 column of the symbol's name, for a node of a language server. */
  nameColumn?: number;
  /**
   * Empty for a node of groot's own parse (a structure-only file): the name is the whole entry,
   * and the node always counts as a place for `at` and `grep`.
   */
  label: string;
  name: string;
  children: readonly OutlineNode[];
  /** A top-level symbol that the file exports (`default`: the default export). */
  exported?: "export" | "default";
  /** The name it is exported as, when that differs (`export { a as b }`). */
  alias?: string;
}

/** Label of a re-export entry (`export * from "./x"`): the statement is its name. */
export const REEXPORT_LABEL = "export";

export interface OutlineInput {
  /** Path as shown to the agent. */
  file: string;
  nodes: readonly OutlineNode[];
  /** 1 = top level only. */
  depth: number;
  /**
   * True when no depth was asked for: a test entry is then listed at any depth when its parent
   * is listed (a deep `describe` tree is the common case).
   */
  testsAnyDepth?: boolean;
  /** Only the exported top-level entries and the re-exports (`--exports`). */
  exportsOnly?: boolean;
  /** Exports that the provider does not read, said when the file shows none. */
  exportsUnread?: string | undefined;
  /** True when a note names exports that could not be read: "no exports" would be a guess. */
  exportsUnsure?: boolean;
  notes?: readonly string[];
}

/** An outline as lines, and how many of them are entries (for a budget over several files). */
export interface OutlineText {
  text: string;
  entries: number;
}

const isExport = (n: OutlineNode) => n.exported !== undefined || n.label === REEXPORT_LABEL;

/** An entry as printed: the export mark, the symbol, the alias. */
function entryText(n: OutlineNode): string {
  const mark = n.exported === "default" ? "export default " : n.exported ? "export " : "";
  return `${mark}${symbolText(n.label, n.name)}${n.alias ? ` as ${n.alias}` : ""}`;
}

const count = (nodes: readonly OutlineNode[]): number =>
  nodes.reduce((n, x) => n + 1 + count(x.children), 0);

/** A file of groot's own parse with a syntax error: the entries near it may be missing or moved. */
export const parseErrorNote = (line: number) =>
  `(parse errors near line ${line}: the structure may be incomplete)`;

/** `outline` of a file groot reads only the structure of, when it does not parse it. */
export function structureRefused(
  file: string,
  why: { large: number } | { longLine: true },
): string {
  if ("longLine" in why)
    return `${file} has a line over ${LONG_LINE_CHARS} characters (minified or bundled): no structure for it; find the line with groot grep, or read it`;
  const mb = (n: number) => Math.round((n / (1024 * 1024)) * 10) / 10;
  return `${file} is over ${mb(STRUCTURE_MAX_BYTES)} MB (${mb(why.large)} MB): no structure for it; find the place with groot grep, or read it in parts`;
}

export function formatOutline(input: OutlineInput): string {
  return outlineText(input).text;
}

/** The text of `formatOutline`, with the count of its entry lines. */
export function outlineText(input: OutlineInput): OutlineText {
  if (input.exportsOnly) {
    const nodes = input.nodes.filter(isExport).map((n) => ({ ...n, children: [] }));
    const out = outlineText({ ...input, nodes, depth: 1, exportsOnly: false });
    const k = nodes.length;
    const none = input.exportsUnsure
      ? "exports not read"
      : input.exportsUnread
        ? `no exports found (${input.exportsUnread})`
        : "no exports";
    const head = `${input.file} — ${k === 0 ? none : `${k} export${k === 1 ? "" : "s"}`}`;
    return { text: [head, ...out.text.split("\n").slice(1)].join("\n"), entries: out.entries };
  }
  const { depth } = input;
  const lines: string[] = [];
  /** Line of the symbol of each entry in `lines`, and how many symbols the entry holds. */
  const at: number[] = [];
  const held: number[] = [];
  let hidden = 0;
  const isTest = (n: OutlineNode) => n.label === "test";
  /** Whether the child of an entry at `level` is listed (its parent was). */
  const listed = (n: OutlineNode, level: number) =>
    level <= depth || (input.testsAnyDepth === true && isTest(n));
  const walk = (nodes: readonly OutlineNode[], level: number, parentListed: boolean) => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i] as OutlineNode;
      if (!parentListed || !listed(n, level)) {
        hidden++;
        walk(n.children, level + 1, false);
        continue;
      }
      // A test entry shows its range: the agent sees its size and can read it at once.
      if (isTest(n)) {
        lines.push(`${"  ".repeat(level)}${n.startLine}-${n.endLine}  ${n.name}`);
        at.push(n.line);
        held.push(1);
        walk(n.children, level + 1, true);
        continue;
      }
      // Siblings declared on one line (`const [a, setA] = …`) share one output line.
      const leaf = (x: OutlineNode) =>
        x.children.length === 0 ||
        (level >= depth && !x.children.some((c) => listed(c, level + 1)));
      const names = [entryText(n)];
      while (leaf(n)) {
        const next = nodes[i + 1];
        if (
          !next ||
          next.line !== n.line ||
          next.label !== n.label ||
          next.exported !== n.exported ||
          !leaf(next)
        )
          break;
        names.push(`${next.name}${next.alias ? ` as ${next.alias}` : ""}`);
        hidden += level >= depth ? count(next.children) : 0;
        i++;
      }
      // A multi-line symbol shows its range; siblings sharing a line show none.
      const where = names.length === 1 && n.endLine > n.line ? `${n.line}-${n.endLine}` : n.line;
      lines.push(`${"  ".repeat(level)}${where}  ${names.join(", ")}`);
      at.push(n.line);
      held.push(names.length);
      walk(n.children, level + 1, true);
    }
  };
  walk(input.nodes, 1, true);
  const total = count(input.nodes);
  const out: string[] = [];
  if (total === 0) out.push(`${input.file} — no symbols`);
  else {
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const shown = sum(held);
    out.push(`${input.file} — ${shown} symbol${shown === 1 ? "" : "s"}`);
    out.push(...lines.slice(0, OUTLINE_MAX_LINES));
    if (lines.length > OUTLINE_MAX_LINES)
      out.push(
        `+${sum(held.slice(OUTLINE_MAX_LINES))} more symbols from line ${at[OUTLINE_MAX_LINES]} → read from there${depth > 1 ? `, or --depth ${depth - 1} for fewer` : ""}`,
      );
    if (hidden > 0)
      out.push(
        depth < OUTLINE_MAX_DEPTH
          ? `+${hidden} nested → --depth ${depth + 1}`
          : `+${hidden} nested below --depth ${depth} → read the file for them`,
      );
  }
  out.push(...(input.notes ?? []));
  return { text: joinLines(out), entries: Math.min(lines.length, OUTLINE_MAX_LINES) };
}
