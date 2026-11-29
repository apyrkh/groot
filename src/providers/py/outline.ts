import type { OutlineSymbol } from "../types";

const IMPORT_START = /^\s*(?:import\s+\S|from\s+\S+\s+import\b)/;
/** `from x import (` with the list still open. */
const IMPORT_OPEN = /^\s*from\s+\S+\s+import\s*\([^)]*$/;
/** How far up a multi-line import list is looked for. */
const IMPORT_LOOKBACK = 200;

/** True when the 0-based line is an import line or a line of a parenthesized import list. */
export function pyImportLine(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  if (line === undefined) return false;
  if (IMPORT_START.test(line)) return true;
  for (let i = index - 1; i >= 0 && i >= index - IMPORT_LOOKBACK; i--) {
    // A `)` in a comment does not close the list.
    const text = (lines[i] as string).replace(/#.*/, "");
    if (IMPORT_OPEN.test(text)) return true;
    if (text.includes(")") || /^\S/.test(text)) return false;
  }
  return false;
}

/** LSP SymbolKind Variable, Constant and Method. */
const VARIABLE = 13;
const CONSTANT = 14;
const METHOD = 6;

/**
 * Outline label of a symbol. Python servers list import bindings as variables; they are left
 * out. `__init__` is the constructor, a variable in a class is a field (an attribute set
 * through `self` too), and a module-level `UPPER_CASE` variable is a constant.
 */
export function pyOutlineLabel(sym: OutlineSymbol): string | null | undefined {
  if (sym.parent === undefined && pyImportLine(sym.lines, sym.index)) return null;
  if (sym.kind === METHOD && sym.name === "__init__") return "constructor";
  if (sym.kind === VARIABLE || sym.kind === CONSTANT) {
    if (sym.parent === "class") return "field";
    return /^_*[A-Z][A-Z0-9_]*$/.test(sym.name) ? "constant" : "variable";
  }
  return undefined;
}
