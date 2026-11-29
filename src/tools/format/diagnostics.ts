import type { LspDiagnostic } from "../../lsp/diagnostics";
import { clip, joinLines } from "./shared";

export const DIAGNOSTICS_PER_FILE = 50;
const MESSAGE_MAX = 300;

export type SeverityFilter = "error" | "warning" | "all";
type Level = 1 | 2 | 3 | 4;

export interface DiagItem {
  level: Level;
  line: number;
  column: number;
  code: string;
  message: string;
}

/** One requested file: its diagnostics, or why there are none. */
export interface FileSection {
  path: string;
  items?: readonly DiagItem[];
  /** One-line reason the file has no answer (for example "file not found"). */
  error?: string;
  notes?: readonly string[];
}

const LETTER: Record<Level, string> = { 1: "E", 2: "W", 3: "I", 4: "H" };

/** `<SOURCE><code>` for a numeric code with a short source (TS2345), else the code, else the source. */
function codeText(d: LspDiagnostic): string {
  const code = d.code === undefined ? "" : String(d.code);
  if (code === "") return d.source ?? "-";
  return d.source && d.source.length <= 4 && typeof d.code === "number"
    ? `${d.source.toUpperCase()}${code}`
    : code;
}

export function toDiagItem(d: LspDiagnostic): DiagItem {
  const level = d.severity === 2 || d.severity === 3 || d.severity === 4 ? d.severity : 1;
  return {
    level,
    line: d.range.start.line + 1,
    column: d.range.start.character + 1,
    code: codeText(d),
    message: clip(d.message.replace(/\s*\r?\n\s*/g, " "), MESSAGE_MAX),
  };
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function counts(items: readonly DiagItem[]): string {
  if (items.length === 0) return "clean";
  const n = (l: Level) => items.filter((i) => i.level === l).length;
  const parts = [
    n(1) ? plural(n(1), "error") : "",
    n(2) ? plural(n(2), "warning") : "",
    n(3) ? `${n(3)} info` : "",
    n(4) ? plural(n(4), "hint") : "",
  ];
  return parts.filter(Boolean).join(", ");
}

function keep(filter: SeverityFilter, level: Level): boolean {
  return filter === "all" || (filter === "error" ? level === 1 : level <= 2);
}

export function formatDiagnostics(
  sections: readonly FileSection[],
  filter: SeverityFilter,
  notes: readonly string[] = [],
): string {
  const out: string[] = [];
  for (const s of sections) {
    if (s.error !== undefined) {
      out.push(`${s.path} — ${s.error}`);
      continue;
    }
    const items = (s.items ?? [])
      .filter((i) => keep(filter, i.level))
      .sort((a, b) => a.level - b.level || a.line - b.line || a.column - b.column);
    out.push(`${s.path} — ${counts(items)}`);
    for (const i of items.slice(0, DIAGNOSTICS_PER_FILE)) {
      out.push(`${LETTER[i.level]} ${i.line}:${i.column}  ${i.code} ${i.message}`);
    }
    if (items.length > DIAGNOSTICS_PER_FILE) {
      const hint =
        filter === "error"
          ? "fix these first, then call again"
          : "use severity=error to narrow, or fix these first";
      out.push(
        `+${items.length - DIAGNOSTICS_PER_FILE} more (cap ${DIAGNOSTICS_PER_FILE} per file; ${hint})`,
      );
    }
    out.push(...(s.notes ?? []));
  }
  out.push(...notes);
  return joinLines(out);
}
