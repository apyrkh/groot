import { type Body, bodyLines, bodySpan, type NoBody, noBodyNote } from "./body";
import { clip, displayPath, forSymbol, joinLines, type PathBase } from "./shared";

export const BRIEF_CALLERS = 5;
/** Uses that are not calls, named after the callers. */
const BRIEF_OTHER_USES = 3;
const SIGNATURE_MAX = 200;
const DOC_MAX = 120;
/** A markdown thematic break: `---`, `***`, `___`, spaces allowed between the marks. */
const RULE = /^([-*_])(?:\s*\1){2,}$/;

/**
 * Signature and first doc line of a hover text. The signature is the first code block, else
 * the first paragraph, on one line. The doc line is the first line after it that is not a tag
 * line (`@param`, `*@param*`) or a markdown rule (`---`). Engines differ in markdown, so both
 * shapes are accepted.
 */
export function splitHover(text: string): { signature: string; doc: string } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let sig: string[];
  let rest: string[];
  const open = lines.findIndex((l) => /^\s*(```|~~~)/.test(l));
  if (open >= 0 && lines.slice(0, open).every((l) => l.trim() === "")) {
    const close = lines.findIndex((l, i) => i > open && /^\s*(```|~~~)/.test(l));
    const end = close < 0 ? lines.length : close;
    sig = lines.slice(open + 1, end);
    rest = lines.slice(end + 1);
  } else {
    const start = lines.findIndex((l) => l.trim() !== "");
    if (start < 0) return { signature: "", doc: "" };
    let end = start;
    while (end < lines.length && (lines[end] as string).trim() !== "") end++;
    sig = lines.slice(start, end);
    rest = lines.slice(end);
  }
  const doc = rest
    .map((l) => l.trim())
    .find((l) => l !== "" && !/^\*?@/.test(l) && !/^(```|~~~)/.test(l) && !RULE.test(l));
  return {
    signature: clip(sig.map((l) => l.trim()).join(" "), SIGNATURE_MAX),
    doc: clip(doc ?? "", DOC_MAX),
  };
}

export interface BriefPlace {
  /** Absolute path. */
  path: string;
  /** 1-based. */
  line: number;
  column?: number;
}

export interface BriefCaller extends BriefPlace {
  /** Name of the calling symbol; undefined for `uses`. */
  name?: string;
}

export interface BriefInput {
  root: PathBase;
  symbol: string;
  at: { line: number; column: number };
  /** First definition target; undefined when the server found none. */
  def?: BriefPlace | undefined;
  /** No target because the request failed, not because there is none (a note says it). */
  noAnswer?: boolean;
  /** Further definition targets (overloads, merged declarations). */
  moreDefs: number;
  kind?: string | undefined;
  signature: string;
  doc: string;
  refs: number;
  files: number;
  /** `callers` come from call hierarchy; `uses` are plain reference sites. */
  via: "callers" | "uses";
  /** All of them, sorted; the formatter shows the first BRIEF_CALLERS. */
  callers: readonly BriefCaller[];
  /** With `callers`: the references that are no calls (a function given as an argument). */
  others?: readonly BriefPlace[];
  /** The symbol's source (`body: true`), printed instead of the signature. */
  body?: Body | undefined;
  /** `body: true` found no body. */
  noBody?: NoBody | undefined;
  notes?: readonly string[];
}

export function formatBrief(input: BriefInput): string {
  const { root, symbol, def } = input;
  const out: string[] = [];
  if (!def && !input.noAnswer) {
    out.push(`no definition found ${forSymbol(symbol)}at ${input.at.line}:${input.at.column}`);
    out.push(...(input.notes ?? []));
    return joinLines(out);
  }
  const where = def
    ? `${displayPath(root, def.path)}:${def.line}:${def.column ?? 1}`
    : "definition not known";
  const more = input.moreDefs > 0 ? ` (+${input.moreDefs} more definitions)` : "";
  const { body } = input;
  out.push(
    `${symbol} — ${input.kind ? `${input.kind}, ` : ""}${where}${more}${body ? bodySpan(body) : ""}`,
  );
  if (!body && input.signature !== "") out.push(`  ${input.signature}`);
  if (input.doc !== "") out.push(`  ${input.doc}`);
  if (body) out.push(...bodyLines(body));
  const { refs, files } = input;
  let last =
    refs === 0
      ? "0 refs"
      : `${refs} ref${refs === 1 ? "" : "s"} in ${files} file${files === 1 ? "" : "s"}`;
  if (refs > 0) {
    const label = input.via === "uses" ? "uses" : "callers";
    const shown = input.callers.slice(0, BRIEF_CALLERS);
    if (shown.length === 0) last += ` · ${label}: none`;
    else {
      const items = shown.map(
        (c) => `${displayPath(root, c.path)}:${c.line}${c.name ? ` ${c.name}` : ""}`,
      );
      const left = input.callers.length - shown.length;
      last += ` · ${label}: ${items.join(", ")}${left > 0 ? ` (+${left})` : ""}`;
    }
    const others = input.others ?? [];
    if (others.length > 0) {
      const items = others.slice(0, BRIEF_OTHER_USES);
      const left = others.length - items.length;
      last += ` · other uses: ${items.map((o) => `${displayPath(root, o.path)}:${o.line}`).join(", ")}${left > 0 ? ` (+${left})` : ""}`;
    }
  }
  out.push(last);
  if (input.noBody) out.push(noBodyNote(input.noBody));
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
