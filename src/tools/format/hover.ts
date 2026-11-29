import { forSymbol, headOf, joinLines } from "./shared";

export const HOVER_MAX_CHARS = 1500;

export interface HoverInput {
  symbol: string;
  at: { line: number; column: number };
  /** Hover text with markdown still in it ("" when the server had none). */
  text: string;
  notes?: readonly string[];
}

/** Drops code-fence lines and blank lines, keeps the content. */
export function stripMarkdownFences(text: string): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((l) => l.trim() !== "" && !/^\s*(```|~~~)/.test(l));
  return lines.join("\n").trim();
}

function cut(text: string): string {
  if (text.length <= HOVER_MAX_CHARS) return text;
  const head = headOf(text, HOVER_MAX_CHARS);
  const nl = head.lastIndexOf("\n");
  const kept = nl > HOVER_MAX_CHARS * 0.6 ? head.slice(0, nl) : head;
  return `${kept.trimEnd()}\n(… ${text.length - kept.trimEnd().length} more chars cut)`;
}

export function formatHover(input: HoverInput): string {
  const body = stripMarkdownFences(input.text);
  const out =
    body === ""
      ? [`no hover info ${forSymbol(input.symbol)}at ${input.at.line}:${input.at.column}`]
      : [cut(body)];
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
