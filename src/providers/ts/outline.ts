import type { OutlineExports, OutlineSymbol } from "../types";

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
  if (!m) return sym.kind === VARIABLE || sym.kind === CONSTANT ? patternKeyword(sym) : undefined;
  const keyword = (m[1] as string).replace("*", "");
  if (keyword === "const" || keyword === "let" || keyword === "var")
    // `const X = wrap(function X() {…})`: the inner function shares the line and the name.
    return sym.kind === FUNCTION || FUNCTION_VALUE.test(valueText(sym, m[2] as string))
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
/** Most characters of a test title that the outline shows; the servers cut at about 150. */
const TEST_TITLE_MAX = 100;

/**
 * The first argument of the call `callee(` on the line, when the callback starts on that line
 * too (`it(name + " x", () => {`); undefined when it is not all on one line.
 */
function firstArgument(line: string, callee: string): string | undefined {
  const at = line.search(new RegExp(`(?<![\\w$.])${escapeRegExp(callee)}\\s*\\(`));
  if (at < 0) return undefined;
  let depth = 0;
  let quote = "";
  const start = line.indexOf("(", at + callee.length) + 1;
  for (let c = start; c < line.length; c++) {
    const ch = line[c] as string;
    // A comma or a bracket inside a string is not the end of the argument.
    if (quote) {
      if (ch === "\\") c++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    if (depth < 0) return undefined;
    if (ch === "," && depth === 0) {
      const rest = line.slice(c + 1);
      return /=>|\bfunction\b/.test(rest) ? line.slice(start, c).trim() : undefined;
    }
  }
  return undefined;
}

/**
 * The shown name of a test entry: a callback that the server names after a test call
 * (`it("adds an item") callback` becomes `it("adds an item")`), or after a hook (`beforeEach()`).
 * A title the server leaves out (computed) is read from the call's line when it can be, else
 * `…`. The title is cut at `TEST_TITLE_MAX` characters, so the servers' own cuts never show.
 */
export function tsOutlineTest(sym: OutlineSymbol): string | undefined {
  const hook = TEST_HOOK.exec(sym.name);
  if (hook) return `${hook[1]}()`;
  const m = TEST_CALL.exec(sym.name) ?? TEST_CALL_CUT.exec(sym.name);
  if (!m) return undefined;
  const callee = m[1] as string;
  let title = m[2] as string;
  if (title === "") title = firstArgument(sym.line, callee) ?? "…";
  if (title.length > TEST_TITLE_MAX) title = `${title.slice(0, TEST_TITLE_MAX)}…`;
  return `${callee}(${title})`;
}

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
