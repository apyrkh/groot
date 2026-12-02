import type { OutlineSymbol } from "../types";

const DECLARATION =
  /(?:^|[\s(])(type|interface|enum|class|function\*?|namespace|module|const|let|var)\s+/;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `= function` or `= <arrow function>` right after the name (and its type, if any). The arrow
 * must start the value, so `= xs.map((x) => x)` is not a function. Parameters may hold one
 * level of parentheses; deeper ones fall back to the keyword.
 */
const FUNCTION_VALUE =
  /^\s*(?::.*?)?=\s*(?:async\s+)?(?:function\b|(?:<[^>]*>\s*)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[\w$]+)\s*(?::[^=]*)?=>)/;

/** Lines after the declaration line that a function value's parameters may span. */
const VALUE_LOOKAHEAD = 20;

/** The rest of the declaration line plus the next lines, for a function value split over lines. */
const valueText = (sym: OutlineSymbol, rest: string) =>
  [rest, ...sym.lines.slice(sym.index + 1, sym.index + 1 + VALUE_LOOKAHEAD)].join("\n");

/** LSP SymbolKind Property and Field. */
const PROPERTY = 7;
const FIELD = 8;

const IMPORT_LINE = /^\s*import[\s{*]/;
/** A line of a multi-line import list: `  add,` or `  type Foo as Bar,`. */
const BINDING = String.raw`(?:type\s+)?[\w$]+(?:\s+as\s+[\w$]+)?`;
const BINDING_LINE = new RegExp(String.raw`^\s*${BINDING}(?:\s*,\s*${BINDING})*\s*,?\s*$`);
/** The first line of a multi-line import list: `import {` or `import Def, {`. */
const IMPORT_OPEN = /^\s*import\b[^{};]*\{[^}]*$/;

/** True when the line is inside the `{ … }` list of an import split over lines. */
function inImportList(lines: readonly string[], index: number): boolean {
  for (let i = index; i >= 0; i--) {
    const text = lines[i] as string;
    if (i < index && IMPORT_OPEN.test(text)) return true;
    if (!BINDING_LINE.test(text)) return false;
  }
  return false;
}

/** True when the 0-based line is an import line or a line of a multi-line import list. */
export function tsImportLine(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  return line !== undefined && (IMPORT_LINE.test(line) || inImportList(lines, index));
}

/**
 * Outline label from the declaration line. ts-ls reports a type alias as a variable, tsgo as
 * a class; ts-ls reports an enum member as a constant; tsgo also lists import bindings. Only a
 * keyword right before the symbol's own name counts, so an enum member on the enum's line is
 * left to its LSP kind. A property that is an accessor or holds a function is a `method`, so
 * both engines agree and its locals are left out.
 */
export function tsOutlineLabel(sym: OutlineSymbol): string | null | undefined {
  if (sym.parent === "enum") return "member";
  if (sym.parent === undefined && tsImportLine(sym.lines, sym.index)) return null;
  const name = escapeRegExp(sym.name);
  if (sym.kind === PROPERTY || sym.kind === FIELD) {
    // tsgo says property for an accessor (ts-ls: method); an arrow-valued member is callable.
    if (new RegExp(`(?:^|\\s)(?:get|set)\\s+${name}\\s*\\(`).test(sym.line)) return "method";
    const member = new RegExp(`(?:^|\\s)${name}[?!]?(?![\\w$])(.*)`).exec(sym.line);
    return member && FUNCTION_VALUE.test(valueText(sym, member[1] as string))
      ? "method"
      : undefined;
  }
  const m = new RegExp(`${DECLARATION.source}${name}(?![\\w$])(.*)`).exec(sym.line);
  if (!m) return undefined;
  const keyword = (m[1] as string).replace("*", "");
  if (keyword === "const" || keyword === "let" || keyword === "var")
    return FUNCTION_VALUE.test(valueText(sym, m[2] as string)) ? "function" : keyword;
  return keyword === "module" ? "namespace" : keyword;
}
