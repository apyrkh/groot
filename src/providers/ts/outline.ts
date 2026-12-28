import type { OutlineSymbol, SourcePosition } from "../types";
import { placesOf } from "./places";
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

/** Test runners' calls (Vitest, Jest, Mocha, Bun, node:test, Playwright) and their modifiers. */
const TEST_CALLEE = String.raw`((?:describe|it|test|suite|context|bench)(?:\.(?:only|skip|todo|concurrent|sequential|fails|fixme|serial|describe|step))*)`;
const TEST_CALL = new RegExp(String.raw`^${TEST_CALLEE}\((.*)\) callback$`, "s");
/** A name the server cut (a long title): tsgo drops the end, `it("long tit...`. */
const TEST_CALL_CUT = new RegExp(String.raw`^${TEST_CALLEE}\((.*)\.\.\.\)?$`, "s");
const TEST_HOOK = /^(beforeAll|beforeEach|afterAll|afterEach)\(\) callback$/;
/** Most characters of a test title that the outline shows. */
const TEST_TITLE_MAX = 300;
/**
 * A call that makes a test function: `test.each(rows)("title", fn)`, `it.skipIf(slow)(…)`. In
 * the source a line may break before a `.`.
 */
const TEST_MAKER = String.raw`${TEST_CALLEE.replaceAll("\\.", "\\s*\\.\\s*")}\s*\.\s*(?:each|for|skipIf|runIf|todoIf|if)(?![\w$])`;
const TEST_MAKER_PLACE = new RegExp(String.raw`(?<![\w$.])${TEST_MAKER}`, "g");
const TEST_MAKER_START = new RegExp(`^${TEST_MAKER}`);

/** The argument from `start` to the comma or the bracket that ends it; undefined without one. */
function argumentAt(text: string, start: number): { text: string; end: number } | undefined {
  let depth = 0;
  let c = start;
  while (c < text.length) {
    // A comma or a bracket inside a string or a comment is not the end of the argument.
    const skipped = skipLiteral(text, c);
    if (skipped > c) {
      c = skipped;
      continue;
    }
    const ch = text[c] as string;
    if (depth === 0 && ",)]}".includes(ch)) return { text: text.slice(start, c).trim(), end: c };
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    c++;
  }
  return undefined;
}

/**
 * The first argument of the call `callee(` on the line, when the callback starts on that line
 * too (`it(name + " x", () => {`); undefined when it is not all on one line.
 */
function firstArgument(line: string, callee: string): string | undefined {
  const at = line.search(new RegExp(`(?<![\\w$.])${escapeRegExp(callee)}\\s*\\(`));
  if (at < 0) return undefined;
  const arg = argumentAt(line, line.indexOf("(", at + callee.length) + 1);
  return arg && /=>|\bfunction\b/.test(line.slice(arg.end + 1)) ? arg.text : undefined;
}

/** The string literal that `text` starts with, also one over several lines. */
function stringAt(text: string): string | undefined {
  if (!/^["'`]/.test(text)) return undefined;
  const literal = text.slice(0, skipLiteral(text, 0));
  return literal.length > 1 && literal.endsWith(text[0] as string) ? literal : undefined;
}

/** Lines above the callback where the call of a cut title is looked for. */
const TITLE_LINES_ABOVE = 50;
/** Characters of a cut title, without spaces, that find it in the source. */
const TITLE_KEY_CHARS = 60;

/** The whole title that the server cut: of the last such call that starts before the callback. */
function uncutTitle(sym: OutlineSymbol, callee: string, cut: string): string | undefined {
  // The servers print a line break in a title in their own way.
  const bare = (s: string) => s.replace(/\s+/g, "");
  const key = bare(cut).slice(0, TITLE_KEY_CHARS);
  const text = sym.lines
    .slice(Math.max(0, sym.index - TITLE_LINES_ABOVE), sym.index + 1)
    .join("\n");
  const call = new RegExp(`(?<![\\w$.])${escapeRegExp(callee)}\\s*\\(\\s*`, "g");
  return [...text.matchAll(call)]
    .map((m) => stringAt(text.slice(m.index + m[0].length)))
    .findLast((title) => title !== undefined && bare(title).startsWith(key));
}

/** A title on one line, at most `TEST_TITLE_MAX` characters. */
function shownTitle(title: string): string {
  const line = title.replace(/\s*\n\s*/g, " ");
  return line.length > TEST_TITLE_MAX ? `${line.slice(0, TEST_TITLE_MAX)}…` : line;
}

/**
 * The shown name of a test entry: a callback that the server names after a test call
 * (`it("adds an item") callback` becomes `it("adds an item")`), or after a hook (`beforeEach()`).
 * A title the server leaves out (computed) is read from the call's line when it can be, else
 * `…`. A title the server cut is read from the source.
 */
export function tsOutlineTest(sym: OutlineSymbol): string | undefined {
  const hook = TEST_HOOK.exec(sym.name);
  if (hook) return `${hook[1]}()`;
  const whole = TEST_CALL.exec(sym.name);
  const m = whole ?? TEST_CALL_CUT.exec(sym.name);
  if (!m) return undefined;
  const callee = m[1] as string;
  let title = m[2] as string;
  if (title === "") title = firstArgument(sym.line, callee) ?? "…";
  else if (/^["'`]/.test(title) && (!whole || /\.\.\.$/.test(title))) {
    // The cut can also be after the title: `it("title") ca...`.
    const cut = title.replace(/\.\.\.$/, "");
    title = stringAt(cut) ?? uncutTitle(sym, callee, cut) ?? `${cut}…`;
  }
  return `${callee}(${shownTitle(title)})`;
}

/** Table and conditional tests: the servers give their callbacks no name, or no symbol. */
export const tsOutlineTestCalls = {
  find: (lines: readonly string[]) => placesOf(lines, TEST_MAKER_PLACE),
  name(callee: string, call: string): string | undefined {
    // `test.each(rows)` itself is a call too; the test call is the one on its result.
    const m = /[)`]$/.test(callee) ? TEST_MAKER_START.exec(callee) : null;
    const open = m ? /^(?:\s|\?\.)*\(/.exec(call.slice(callee.length)) : null;
    if (!m || !open) return undefined;
    const start = skipSpace(call, callee.length + open[0].length);
    // A title that cannot be read is `…`: the test is still listed.
    const title = argumentAt(call, start)?.text || "…";
    const oneLine = !title.includes("\n") || stringAt(title) === title;
    return `${m[0].replace(/\s+/g, "")}(${oneLine ? shownTitle(title) : "…"})`;
  },
};
