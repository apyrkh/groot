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
  /** The engine could not check the file in its own project: the config (as shown) and why. */
  notChecked?: { config: string; why: string };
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

export const WARNINGS_PER_FILE = 10;
const CLEAN_NAMED_MAX = 5;

/** Items to print for one file: errors first, then up to 10 warnings, then the rest, 50 in all. */
function pick(items: readonly DiagItem[]): DiagItem[] {
  const errors = items.filter((i) => i.level === 1).slice(0, DIAGNOSTICS_PER_FILE);
  let room = DIAGNOSTICS_PER_FILE - errors.length;
  const warnings = items.filter((i) => i.level === 2).slice(0, Math.min(WARNINGS_PER_FILE, room));
  room -= warnings.length;
  const rest = items.filter((i) => i.level > 2).slice(0, room);
  return [...errors, ...warnings, ...rest];
}

export function formatDiagnostics(
  sections: readonly FileSection[],
  filter: SeverityFilter,
  notes: readonly string[] = [],
): string {
  const out: string[] = [];
  const clean: string[] = [];
  for (const s of sections) {
    if (s.error !== undefined) {
      out.push(`${s.path} — ${s.error}`);
      continue;
    }
    // Neither clean nor an error: no answer, and why.
    if (s.notChecked) {
      out.push(
        `${s.path} — not checked`,
        `(it belongs to ${s.notChecked.config}, ${s.notChecked.why})`,
      );
      continue;
    }
    const items = (s.items ?? [])
      .filter((i) => keep(filter, i.level))
      .sort((a, b) => a.level - b.level || a.line - b.line || a.column - b.column);
    if (items.length === 0 && (s.notes ?? []).length === 0) {
      clean.push(s.path);
      continue;
    }
    // No item and a note: the check gave no answer for this file, so it is not called clean.
    out.push(`${s.path} — ${items.length === 0 ? "not finished" : counts(items)}`);
    const shown = pick(items);
    const shownSet = new Set(shown);
    for (const i of shown) {
      out.push(`${LETTER[i.level]} ${i.line}:${i.column}  ${i.code} ${i.message}`);
    }
    // The cut lines carry only a count: no hint (an exception to "every cut says how to get more").
    const left = (level: (l: Level) => boolean) =>
      items.filter((i) => level(i.level) && !shownSet.has(i)).length;
    const errLeft = left((l) => l === 1);
    const warnLeft = left((l) => l === 2);
    const otherLeft = left((l) => l > 2);
    if (errLeft > 0) out.push(`+${errLeft} more ${errLeft === 1 ? "error" : "errors"}`);
    if (warnLeft > 0) out.push(`+${warnLeft} more ${warnLeft === 1 ? "warning" : "warnings"}`);
    if (otherLeft > 0) out.push(`+${otherLeft} more info and hints`);
    out.push(...(s.notes ?? []));
  }
  if (clean.length > 0) {
    out.push(
      clean.length <= CLEAN_NAMED_MAX
        ? `clean: ${clean.join(", ")}`
        : `clean: ${clean.length} files`,
    );
  }
  out.push(...notes);
  return joinLines(out);
}
