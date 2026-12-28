import type { OutlineSymbol, SourcePosition } from "../types";
import { closeOf, isClose, isOpen, skipLiteral, skipSpace, withoutComments } from "./scan";

const DECLARATION =
  /(?:^|[\s(])(type|interface|enum|class|function\*?|namespace|module|const|let|var)\s+/;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lines after the declaration line that a pattern or a hook value may span. */
const VALUE_LOOKAHEAD = 20;
/** Lines after the declaration line that a function value's parameters may span. */
const FUNCTION_LOOKAHEAD = 80;

/** The rest of the declaration line plus the next lines, for a value split over lines. */
const valueText = (sym: OutlineSymbol, rest: string, lookahead = VALUE_LOOKAHEAD) =>
  [rest, ...sym.lines.slice(sym.index + 1, sym.index + 1 + lookahead)].join("\n");

/**
 * Index after a type that starts at `i`, at the first of `stops` outside brackets, or -1 when
 * the text ends, a statement ends (`;`) or a bracket closes that the type did not open.
 */
function typeEnd(text: string, i: number, stops: RegExp): number {
  let j = i;
  while (j < text.length) {
    const skipped = skipLiteral(text, j);
    if (skipped > j) {
      j = skipped;
      continue;
    }
    if (stops.test(text.slice(j, j + 2))) return j;
    const c = text[j] as string;
    if (c === "=" && text[j + 1] === ">") j += 2;
    else if (isOpen(c)) {
      j = closeOf(text, j, true);
      if (j < 0) return -1;
    } else if (c === ";" || isClose(c)) return -1;
    else if (c === "\n" && !continuesType(text, i, j)) return -1;
    else j++;
  }
  return -1;
}

/**
 * True when a line break at `j`, outside brackets, is inside the type that starts at `i`: the
 * line ends in `|`, `&`, `:`, `,` or `=>`, or the next line starts with `|`, `&` or `=`.
 * Otherwise the statement ended there (code without semicolons: `state: State` then the next
 * member).
 */
function continuesType(text: string, i: number, j: number): boolean {
  const before = text.slice(i, j).trimEnd();
  if (before === "" || /[|&:,]$|=>$/.test(before)) return true;
  return /[|&=]/.test(text[skipSpace(text, j)] ?? "");
}

const IDENTIFIER = /^[\w$]+/;
/** `=` of an assignment, not `=>` or `==`. */
const ASSIGN = /^=[^=>]/;

/**
 * True when the text after a name (and its type, if any) gives it a function value: `= function`,
 * or an arrow function that starts the value: `async`, type parameters, a parenthesised list
 * nested to any depth, a return type, then `=>`; or one name and `=>`. `= xs.map((x) => x)` is
 * no function.
 */
function isFunctionValue(text: string): boolean {
  let i = skipSpace(text, 0);
  if (text[i] === ":") {
    i = typeEnd(text, i + 1, ASSIGN);
    if (i < 0) return false;
  }
  if (text[i] !== "=" || text[i + 1] === "=" || text[i + 1] === ">") return false;
  i = skipSpace(text, i + 1);
  const word = (at: number) => IDENTIFIER.exec(text.slice(at))?.[0];
  if (word(i) === "async") i = skipSpace(text, i + 5);
  if (word(i) === "function") return true;
  if (text[i] === "<") {
    i = closeOf(text, i, true);
    if (i < 0) return false;
    i = skipSpace(text, i);
  }
  if (text[i] === "(") {
    i = closeOf(text, i, false);
    if (i < 0) return false;
    i = skipSpace(text, i);
    if (text[i] === ":") {
      i = typeEnd(text, i + 1, /^=>/);
      if (i < 0) return false;
    }
  } else {
    const name = word(i);
    if (name === undefined) return false;
    i = skipSpace(text, i + name.length);
  }
  return text.startsWith("=>", i);
}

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
    return member && isFunctionValue(valueText(sym, member[1] as string, FUNCTION_LOOKAHEAD))
      ? "method"
      : undefined;
  }
  const m = new RegExp(`${DECLARATION.source}${name}(?![\\w$])(.*)`).exec(sym.line);
  if (!m) return sym.kind === VARIABLE || sym.kind === CONSTANT ? patternKeyword(sym) : undefined;
  const keyword = (m[1] as string).replace("*", "");
  if (keyword === "const" || keyword === "let" || keyword === "var")
    // `const X = wrap(function X() {…})`: the inner function shares the line and the name.
    return sym.kind === FUNCTION ||
      isFunctionValue(valueText(sym, m[2] as string, FUNCTION_LOOKAHEAD))
      ? "function"
      : keyword;
  return keyword === "module" ? "namespace" : keyword;
}

/** LSP SymbolKind Variable and Constant: tsgo says variable for every `const`, ts-ls constant. */
const VARIABLE = 13;
const FUNCTION = 12;
const CONSTANT = 14;

/** A line that opens a destructuring pattern split over lines: `const {` or `const [a,`. */
const PATTERN_OPEN = /(?:^|[\s(])(const|let|var)\s*[[{][^;]*$/;
/** The end of a destructuring pattern, with an optional type: `} =`, `]: T =` (not `=>`). */
const PATTERN_END = String.raw`[\]}]\s*(?::[^=;]*)?=(?![=>])`;
const PATTERN_CLOSE = new RegExp(`;|${PATTERN_END}`);

/**
 * Keyword of a name in a destructuring pattern (`const [a, setA] = …`), on the name's line or
 * on the line that opens a pattern split over lines; undefined for any other name.
 */
function patternKeyword(sym: OutlineSymbol): string | undefined {
  const name = escapeRegExp(sym.name);
  const same = new RegExp(`(?:^|[\\s(])(const|let|var)\\s*[[{][^;]*?(?<![\\w$])${name}(?![\\w$])`);
  const m = same.exec(sym.line);
  if (m) return m[1];
  for (let i = sym.index - 1; i >= 0 && i >= sym.index - VALUE_LOOKAHEAD; i--) {
    const text = sym.lines[i] as string;
    // A line that ends a statement or a pattern comes before this pattern's start.
    if (PATTERN_CLOSE.test(text)) return undefined;
    const open = PATTERN_OPEN.exec(text);
    if (open) return open[1];
  }
  return undefined;
}

/** A hook by React's naming rule: `use` and then an upper-case letter or a digit. */
const HOOK = String.raw`(?:[\w$]+\.)*use[A-Z0-9][\w$]*`;
const HOOK_CALL = String.raw`\s*(?:await\s+)?${HOOK}\s*[<(]`;
/** A value that is a hook call: `= useState(…)`, `: T = React.useMemo<T>(…)`, on the name's line. */
const HOOK_VALUE = new RegExp(String.raw`^[^;\n]*?=(?![=>])${HOOK_CALL}`);
/** For a name in a pattern: the first end of a pattern (`{ a = 1, b } =`), then a hook call. */
const PATTERN_HOOK_VALUE = new RegExp(String.raw`^[^;]*?${PATTERN_END}`);
const HOOK_AFTER = new RegExp(String.raw`^${HOOK_CALL}`);
/** The server's name of a callback passed to a hook: `useEffect() callback`. */
const HOOK_CALLBACK = new RegExp(String.raw`^${HOOK}\(.*\) callback$`);
/** A name the server made up for an anonymous function: `<function>`, `xs.map() callback`. */
const MADE_UP_NAME = /[(<\s]/;

const BODY = new Set(["function", "method", "constructor"]);

/**
 * Which symbols of a function body the outline shows: named inner functions (handlers), a
 * variable whose value is a hook call (state, refs, memos), and a hook callback made as a
 * statement right in a body (an effect). Anonymous callbacks and other locals stay out.
 */
export function tsOutlineLocal(sym: OutlineSymbol, label: string): boolean {
  if (label === "function" || label === "method") {
    if (!MADE_UP_NAME.test(sym.name)) return true;
    return HOOK_CALLBACK.test(sym.name) && sym.parent !== undefined && BODY.has(sym.parent);
  }
  if (label !== "const" && label !== "let" && label !== "var") return false;
  const at = sym.line.search(new RegExp(`(?<![\\w$])${escapeRegExp(sym.name)}(?![\\w$])`));
  if (at < 0) return false;
  const value = valueText(sym, sym.line.slice(at + sym.name.length));
  if (patternKeyword(sym) === undefined) return HOOK_VALUE.test(value);
  const end = PATTERN_HOOK_VALUE.exec(value);
  return end !== null && HOOK_AFTER.test(value.slice(end[0].length));
}

/** `extends` as a word, with the character before it. */
const EXTENDS = /^[^\w$]extends(?![\w$])/;

/** Lines after an interface's name that its head (`extends` list) may span. */
const HEAD_LINES = 10;

/**
 * The head of a TS interface: the text between its name and the `{` of its body, brackets
 * inside it (`Base<{ a: T }>`, `(x: T) => U`) skipped. `inherits` only when it has `extends`.
 */
export function tsInterfaceHead(
  lines: readonly string[],
  line: number,
  name: string,
): { body: SourcePosition; inherits?: string } | undefined {
  const first = lines[line - 1] ?? "";
  // At its declaration: a comment before it on the line may hold the name and a quote.
  const word = `(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`;
  const declared = first.search(new RegExp(`(?<=\\binterface\\s+)${word}`));
  const at = declared < 0 ? first.search(new RegExp(word)) : declared;
  if (at < 0) return undefined;
  const text = [first.slice(at + name.length), ...lines.slice(line, line + HEAD_LINES - 1)].join(
    "\n",
  );
  // `extends` outside the type parameters (`<T extends X>` inherits nothing).
  let inherits = false;
  let c = 0;
  while (c < text.length) {
    const skipped = skipLiteral(text, c);
    if (skipped > c) {
      c = skipped;
      continue;
    }
    const ch = text[c] as string;
    if (ch === "{") {
      const head = text.slice(0, c);
      const above = head.split("\n");
      const character =
        c - (head.lastIndexOf("\n") + 1) + (above.length === 1 ? at + name.length : 0);
      const body = { line: line + above.length - 2, character };
      return inherits
        ? { body, inherits: withoutComments(head).replace(/\s+/g, " ").trim() }
        : { body };
    }
    if (c > 0 && EXTENDS.test(text.slice(c - 1, c + 8))) inherits = true;
    c = isOpen(ch) ? closeOf(text, c, true) : c + 1;
    if (c < 0) return undefined;
  }
  return undefined;
}
