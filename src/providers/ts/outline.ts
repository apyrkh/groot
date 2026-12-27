import type { OutlineExports, OutlineSymbol } from "../types";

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

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };
const CLOSE = new Set([")", "]", "}", ">"]);

/** Index after the string, template literal or comment that starts at `i`, or `i` if none. */
function skipQuoted(text: string, i: number): number {
  const c = text[i];
  if (c === "/" && text[i + 1] === "/") {
    const end = text.indexOf("\n", i);
    return end < 0 ? text.length : end;
  }
  if (c === "/" && text[i + 1] === "*") {
    const end = text.indexOf("*/", i + 2);
    return end < 0 ? text.length : end + 2;
  }
  if (c !== '"' && c !== "'" && c !== "`") return i;
  let j = i + 1;
  while (j < text.length && text[j] !== c) {
    if (c === "`" && text[j] === "$" && text[j + 1] === "{") j = afterHole(text, j + 2);
    else j += text[j] === "\\" ? 2 : 1;
  }
  return Math.min(j + 1, text.length);
}

/** Index after the `}` of a template's `${`, whose code starts at `i`. */
function afterHole(text: string, i: number): number {
  let depth = 0;
  let j = i;
  while (j < text.length) {
    const skipped = skipQuoted(text, j);
    if (skipped > j) {
      j = skipped;
      continue;
    }
    if (text[j] === "{") depth++;
    else if (text[j] === "}" && depth-- === 0) return j + 1;
    j++;
  }
  return j;
}

/**
 * Index after the bracket that closes the one at `i`, or -1. Strings, template literals,
 * comments and the `>` of `=>` are skipped; `<` counts only when `angles` (type parameters).
 */
function closeOf(text: string, i: number, angles: boolean): number {
  const stack: string[] = [];
  let j = i;
  while (j < text.length) {
    const skipped = skipQuoted(text, j);
    if (skipped > j) {
      j = skipped;
      continue;
    }
    const c = text[j] as string;
    if (c === "=" && text[j + 1] === ">") {
      j += 2;
      continue;
    }
    if (c in OPEN && (c !== "<" || angles)) stack.push(OPEN[c] as string);
    else if (CLOSE.has(c) && (c !== ">" || angles)) {
      if (stack.pop() !== c) return -1;
      if (stack.length === 0) return j + 1;
    }
    j++;
  }
  return -1;
}

/**
 * Index after a type that starts at `i`, at the first of `stops` outside brackets, or -1 when
 * the text ends, a statement ends (`;`) or a bracket closes that the type did not open.
 */
function typeEnd(text: string, i: number, stops: RegExp): number {
  let j = i;
  while (j < text.length) {
    const skipped = skipQuoted(text, j);
    if (skipped > j) {
      j = skipped;
      continue;
    }
    if (stops.test(text.slice(j, j + 2))) return j;
    const c = text[j] as string;
    if (c === "=" && text[j + 1] === ">") j += 2;
    else if (c in OPEN) {
      j = closeOf(text, j, true);
      if (j < 0) return -1;
    } else if (c === ";" || CLOSE.has(c)) return -1;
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

const SPACE = /\s/;
/** Index after the white space and comments at `i`. */
const skipSpace = (text: string, i: number) => {
  let j = i;
  for (;;) {
    while (j < text.length && SPACE.test(text[j] as string)) j++;
    if (text[j] !== "/") return j;
    const skipped = skipQuoted(text, j);
    if (skipped === j) return j;
    j = skipped;
  }
};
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
): { bodyLine: number; inherits?: string } | undefined {
  const first = lines[line - 1] ?? "";
  const at = first.search(new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`));
  if (at < 0) return undefined;
  const text = [first.slice(at + name.length), ...lines.slice(line, line + HEAD_LINES - 1)].join(
    "\n",
  );
  let depth = 0;
  // `extends` outside the type parameters (`<T extends X>` inherits nothing).
  let inherits = false;
  for (let c = 0; c < text.length; c++) {
    const ch = text[c] as string;
    if (ch === "{" && depth === 0) {
      const head = text.slice(0, c);
      const bodyLine = line + head.split("\n").length - 1;
      return inherits ? { bodyLine, inherits: head.replace(/\s+/g, " ").trim() } : { bodyLine };
    }
    if (depth === 0 && c > 0 && EXTENDS.test(text.slice(c - 1, c + 8))) inherits = true;
    if ("{(<[".includes(ch)) depth++;
    else if ("})]".includes(ch) || (ch === ">" && text[c - 1] !== "=")) depth--;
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
    const skipped = skipQuoted(text, c);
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
  const literal = text.slice(0, skipQuoted(text, 0));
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
  find(lines: readonly string[]): { line: number; character: number }[] {
    const text = lines.join("\n");
    let line = 0;
    let lineStart = 0;
    return [...text.matchAll(TEST_MAKER_PLACE)].map((m) => {
      for (let nl = text.indexOf("\n", lineStart); nl >= 0 && nl < m.index;) {
        line++;
        lineStart = nl + 1;
        nl = text.indexOf("\n", lineStart);
      }
      return { line, character: m.index - lineStart };
    });
  },
  name(callee: string, call: string): string | undefined {
    // `test.each(rows)` itself is a call too; the test call is the one on its result.
    const m = /[)`]$/.test(callee) ? TEST_MAKER_START.exec(callee) : null;
    const open = m ? /^(?:\s|\?\.)*\(/.exec(call.slice(callee.length)) : null;
    if (!m || !open) return undefined;
    let start = callee.length + open[0].length;
    // Spaces and comments before the title.
    while (/[\s/]/.test(call[start] ?? "")) {
      const next = /\s/.test(call[start] as string) ? start + 1 : skipQuoted(call, start);
      if (next === start) break;
      start = next;
    }
    // A title that cannot be read is `…`: the test is still listed.
    const title = argumentAt(call, start)?.text || "…";
    const oneLine = !title.includes("\n") || stringAt(title) === title;
    return `${m[0].replace(/\s+/g, "")}(${oneLine ? shownTitle(title) : "…"})`;
  },
};

/**
 * `export` before a declaration keyword and a name (`export default async function f`), or
 * before a destructuring `const` (`export const { a, b } = obj`).
 */
const EXPORT_DECLARATION =
  /^\s*export\s+(default\s+)?(?:(?:declare|abstract|async)\s+)*(?:(?:const|let|var|class|interface|type|enum|namespace|module)\s+[\p{L}_$]|function\s*\*?\s*[\p{L}_$]|(?:const|let|var)\s*[{[])/u;
/** `export {` or `export type {`: a list, or a re-export when `from` follows the `}`. */
const EXPORT_LIST = /^\s*export\s+(?:type\s+)?\{/;
/** `export *` or `export * as ns`: always a re-export. */
const EXPORT_STAR = /^\s*export\s+\*/;
/** `export default name;` (not a declaration). */
const EXPORT_DEFAULT_NAME = /^\s*export\s+default\s+([\p{L}_$][\p{L}\p{N}_$]*)\s*;?\s*$/u;
/** Any other `export default …`: an anonymous function or class, or an expression. */
const EXPORT_DEFAULT_OTHER = /^\s*export\s+default\s+(.*?)\s*;?\s*$/;
const DECLARATION_WORD =
  /^(?:async|abstract|declare|function|class|interface|type|enum|namespace|module|const|let|var)$/;
/** A CommonJS export: `module.exports =`, `exports.x =`. */
const COMMONJS_EXPORT = /^\s*(?:module\.exports\b|exports\s*[.[])/;
/** Lines one export statement may span. */
const EXPORT_LINES = 50;

/**
 * For each line, true when the line starts in code, not inside a block comment or a template
 * string. Strings, line comments and `${…}` in templates are followed; regex literals are not.
 */
function codeLineStarts(lines: readonly string[]): boolean[] {
  const out: boolean[] = [];
  let comment = false;
  // Open contexts: the file, templates, and `${` inside templates (with their brace depth).
  const ctx: { template: boolean; depth: number }[] = [{ template: false, depth: 0 }];
  for (const line of lines) {
    out.push(!comment && !(ctx.at(-1) as { template: boolean }).template);
    for (let c = 0; c < line.length; c++) {
      const ch = line[c] as string;
      const top = ctx.at(-1) as { template: boolean; depth: number };
      if (comment) {
        if (ch === "*" && line[c + 1] === "/") {
          comment = false;
          c++;
        }
      } else if (top.template) {
        if (ch === "\\") c++;
        else if (ch === "`") ctx.pop();
        else if (ch === "$" && line[c + 1] === "{") {
          ctx.push({ template: false, depth: 0 });
          c++;
        }
      } else if (ch === "/" && line[c + 1] === "/") break;
      else if (ch === "/" && line[c + 1] === "*") {
        comment = true;
        c++;
      } else if (ch === '"' || ch === "'") {
        // A string ends on its line.
        for (c++; c < line.length && line[c] !== ch; c++) if (line[c] === "\\") c++;
      } else if (ch === "`") ctx.push({ template: true, depth: 0 });
      else if (ch === "{") top.depth++;
      else if (ch === "}") {
        if (top.depth === 0 && ctx.length > 1) ctx.pop();
        else top.depth--;
      }
    }
  }
  return out;
}

/**
 * Export data of a TS/JS file from its lines: declarations with `export`, `export { … }` lists,
 * `export default <name>`, other default exports, and re-exports (`export *`, `export { … }
 * from`), also over several lines. Lines inside block comments and template strings are skipped.
 * CommonJS exports are not read; a file that has only those says so.
 */
export function tsOutlineExports(lines: readonly string[]): OutlineExports {
  const declared = new Map<number, boolean>();
  const named: OutlineExports["named"][number][] = [];
  const reexports: { line: number; endLine: number; text: string }[] = [];
  const statementLines = new Set<number>();
  const code = codeLineStarts(lines);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (!line.includes("export") || !code[i]) continue;
    const decl = EXPORT_DECLARATION.exec(line);
    if (decl) {
      declared.set(i, decl[1] !== undefined);
      continue;
    }
    const byName = EXPORT_DEFAULT_NAME.exec(line);
    if (byName && !DECLARATION_WORD.test(byName[1] as string)) {
      named.push({ name: byName[1] as string, isDefault: true, line: i });
      statementLines.add(i);
      continue;
    }
    const other = EXPORT_DEFAULT_OTHER.exec(line);
    if (other) {
      // The servers name such a symbol `default`, when they list one at all.
      named.push({ name: "default", isDefault: true, line: i, text: `default ${other[1]}` });
      continue;
    }
    const list = EXPORT_LIST.test(line);
    if (!list && !EXPORT_STAR.test(line)) continue;
    // The statement: to the line with its `}` (a list) or its `from` / `;` (a star).
    let end = i;
    const done = (t: string) => (list ? t.includes("}") : /\bfrom\b|;/.test(t));
    while (!done(lines.slice(i, end + 1).join("\n")) && end < i + EXPORT_LINES) end++;
    // A `from` may be on the line after the `}`.
    const joined = () => lines.slice(i, end + 1).join(" ");
    if (list && !/\}\s*from\b/.test(joined()) && /^\s*from\b/.test(lines[end + 1] ?? "")) end++;
    for (let k = i; k <= end; k++) statementLines.add(k);
    const text = joined()
      .replace(/\s+/g, " ")
      .replace(/^\s*export\s+/, "")
      .replace(/\{\s*/, "{ ")
      .replace(/,?\s*\}/, " }")
      .replace(/\s*;\s*$/, "");
    if (/\}\s*from\b/.test(text) || !list) {
      reexports.push({ line: i, endLine: end, text });
      i = end;
      continue;
    }
    const body = text.slice(text.indexOf("{") + 1, text.lastIndexOf("}"));
    for (const item of body.split(",")) {
      const m =
        /^\s*(?:type\s+)?([\p{L}_$][\p{L}\p{N}_$]*)(?:\s+as\s+([\p{L}_$][\p{L}\p{N}_$]*))?\s*$/u.exec(
          item,
        );
      if (!m) continue;
      const alias = m[2];
      if (alias === "default") named.push({ name: m[1] as string, isDefault: true, line: i });
      else named.push({ name: m[1] as string, ...(alias ? { alias } : {}), line: i });
    }
    i = end;
  }
  const commonjs = lines.some((l, i) => code[i] === true && COMMONJS_EXPORT.test(l));
  const none = declared.size + named.length + reexports.length === 0;
  return {
    declared,
    named,
    reexports,
    statementLines,
    ...(none && commonjs ? { unread: "CommonJS exports are not read" } : {}),
  };
}
