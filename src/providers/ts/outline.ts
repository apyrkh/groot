const DECLARATION =
  /(?:^|[\s(])(type|interface|enum|class|function\*?|namespace|module|const|let|var)\s+/;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `= <arrow function>` or `= function` after the name. */
const FUNCTION_VALUE = /^\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|.*=>)/;

/**
 * Outline label from the declaration line. ts-ls reports a type alias as a variable, tsgo as
 * a class, and tsgo also lists import bindings. Only a keyword right before the symbol's own
 * name counts, so an enum member on the enum's line is left to its LSP kind.
 */
export function tsOutlineLabel(sym: {
  kind: number;
  name: string;
  line: string;
}): string | null | undefined {
  if (/^\s*import[\s{*]/.test(sym.line)) return null;
  const re = new RegExp(`${DECLARATION.source}${escapeRegExp(sym.name)}(?![\\w$])(.*)`);
  const m = re.exec(sym.line);
  if (!m) return undefined;
  const keyword = (m[1] as string).replace("*", "");
  if (keyword === "const" || keyword === "let" || keyword === "var")
    return FUNCTION_VALUE.test(m[2] as string) ? "function" : keyword;
  return keyword === "module" ? "namespace" : keyword;
}
