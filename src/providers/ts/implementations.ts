import type { SourceRange } from "../types";
import { closeOf, isClose, isOpen, skipLiteral } from "./scan";

/** Files that can use TS/JS code (an import, a component tag, a script) but no server here reads. */
export const TS_TEXT_ONLY_EXTENSIONS: readonly string[] = [
  ".astro",
  ".vue",
  ".svelte",
  ".mdx",
  ".html",
];

const NAME = "[\\p{ID_Start}$_][\\p{ID_Continue}$\\u200c\\u200d]*";
/** A type annotation: anything up to the last `=` (generic arrows included). */
const TYPE = "(?:\\s*:.*)?";
/** Text before a `{` that gives the object a name. */
const BINDINGS = [
  // `const x =`, `export let x: Store =`
  new RegExp(`(?:^|[\\s;(])(?:const|let|var)\\s+${NAME}${TYPE}\\s*=\\s*$`, "u"),
  // A member: `this.store =`, `module.exports =`, `exports.nullStore =`.
  new RegExp(`(?:^|[\\s;])(?:#?${NAME}\\??\\.)+#?${NAME}\\s*=\\s*$`, "u"),
  /(?:^|\s)export\s+default\s*$/,
];
/** A class property at the start of its line: `private store: Store =`, `#cache =`. */
const PROPERTY = new RegExp(
  `^\\s*(?:(?:public|private|protected|static|readonly|declare|override|accessor)\\s+)*#?${NAME}[?!]?${TYPE}\\s*=\\s*$`,
  "u",
);

const count = (text: string, ch: string) => text.split(ch).length - 1;

/**
 * Text that ends a statement, a type or `declare module "x"` before a block `{`: the `{` opens no
 * object literal.
 */
const BLOCK_BEFORE = new RegExp(`(?:[)>}"']|${NAME})\\s*$`, "u");
/** Keywords before a `{` that is an object literal value, not a block. */
const VALUE_KEYWORD = /(?:^|[^\p{ID_Continue}$])(?:return|yield|await|default|case|in|of)\s*$/u;

/** A class, a decorated member (only a class has one) or a local: no member of a literal. */
const NO_LITERAL_MEMBER =
  /^(?:@|(?:(?:export|default|declare|abstract)\s+)*(?:class|const|let|var)(?:\s+[\p{L}_$[{]|\s*[{<]))/u;

/** True when a target is a member of what is around it (not `{` and not a class). */
function isMember(lines: readonly string[], index: number, column: number): boolean {
  const line = lines[index] ?? "";
  return (
    column < line.length &&
    line[column] !== "{" &&
    // A class, at `class` or at its name.
    !/^class(?![\p{ID_Continue}$])/u.test(line.slice(column)) &&
    !/\bclass\s+$/.test(line.slice(0, column))
  );
}

/**
 * True for a member implementation (a method or property of a method's `impl`) that sits in an
 * object literal without a name: the smallest of the server's `ranges` around it that starts at
 * `{`, with no class between, opens an object literal (not a block, see `BLOCK_BEFORE`) that `namelessLiteral` calls nameless.
 */
function namelessMember(lines: readonly string[], ranges: readonly SourceRange[]): boolean {
  for (const { start } of ranges) {
    const line = lines[start.line] ?? "";
    if (NO_LITERAL_MEMBER.test(line.slice(start.character))) return false;
    if (line[start.character] !== "{") continue;
    const { before } = textBefore(lines, start.line, start.character);
    if (BLOCK_BEFORE.test(before) && !VALUE_KEYWORD.test(before)) return false;
    return namelessLiteral(lines, start.line, start.character);
  }
  return false;
}

/** The text before a place on its line, else the previous non-blank line; and its index. */
function textBefore(lines: readonly string[], index: number, column: number) {
  let before = (lines[index] ?? "").slice(0, column);
  let at = index;
  while (before.trim() === "" && at > 0) before = lines[--at] ?? "";
  return { before, at };
}

/**
 * True for an object literal without a name: the text before its `{` is not a
 * `const`/`let`/`var` binding, a member assignment, a class property or `export default`.
 * A `{` inside an open `(` is an argument or a default value; so is a "property" whose previous
 * line ends in `(` or `,` (a parameter of a signature over several lines).
 */
function namelessLiteral(lines: readonly string[], index: number, column: number): boolean {
  const { before, at } = textBefore(lines, index, column);
  if (count(before, "(") > count(before, ")")) return true;
  if (BINDINGS.some((b) => b.test(before))) return false;
  if (!PROPERTY.test(before)) return true;
  let prev = "";
  for (let i = at - 1; prev === "" && i >= 0; i--) prev = (lines[i] ?? "").trim();
  return prev.endsWith("(") || prev.endsWith(",");
}

/**
 * Implementation targets without a name: an object literal that `namelessLiteral` names, or a
 * member of one. A class is never nameless, and a member without ranges is not known to be.
 */
export const tsNamelessImplementations = {
  label: "object literal",
  needsRanges: isMember,
  test(
    lines: readonly string[],
    index: number,
    column: number,
    ranges: readonly SourceRange[] = [],
  ): boolean {
    if (lines[index]?.[column] === "{") return namelessLiteral(lines, index, column);
    return isMember(lines, index, column) && namelessMember(lines, ranges);
  },
};

/** The type in `name: <type> =` at the end of `before`; undefined without one. */
function annotationBefore(before: string): string | undefined {
  const text = /^(.*[^=!<>])=\s*$/.exec(before)?.[1];
  if (text === undefined) return undefined;
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text[i] as string;
    if (c === ">" && text[i - 1] === "=") i--;
    else if (isClose(c)) depth++;
    else if (isOpen(c)) {
      if (depth-- === 0) return undefined;
    } else if (depth === 0 && /[,;=]/.test(c)) return undefined;
    else if (depth === 0 && c === ":") return text.slice(i + 1).trim();
  }
  return undefined;
}

/** The type in `{ … } satisfies <type>` or `{ … } as <type>`; `text` starts at the literal. */
function typeAfter(text: string): string | undefined {
  const end = closeOf(text, 0, false);
  const word = end < 0 ? null : /^\s*(?:as|satisfies)\s+/.exec(text.slice(end));
  if (!word) return undefined;
  const from = end + word[0].length;
  let i = from;
  while (i < text.length && !/[;,)\]}\n]/.test(text[i] as string)) {
    const c = text[i] as string;
    i = Math.max(i + 1, isOpen(c) ? closeOf(text, i, true) : skipLiteral(text, i));
  }
  return text.slice(from, i).trim();
}

/** A type that is another one, only stricter about its members. */
const SAME_TYPE = /^(?:Readonly|Required)<(.*)>$/s;

/** True when `type` is `name`, or has it as a part of a union or an intersection. */
function isOfType(type: string, name: string): boolean {
  const inner = SAME_TYPE.exec(type)?.[1];
  if (inner !== undefined) return isOfType(inner.trim(), name);
  // The type without what stands in brackets; `[]` stays as a mark of a list.
  let top = "";
  /** `T & X` in `(T & X) | null`: what stands in round brackets that are a part of their own. */
  const groups: string[] = [];
  for (let i = 0; i < type.length;) {
    const c = type[i] as string;
    const end = isOpen(c) ? closeOf(type, i, true) : -1;
    if (end > 0) {
      if (c === "[") top += "[]";
      if (c === "(" && /(?:^|[|&])\s*$/.test(top) && /^\s*(?:$|[|&])/.test(type.slice(end)))
        groups.push(type.slice(i + 1, end - 1));
      i = end;
    } else {
      top += c;
      i++;
    }
  }
  // `(x: T) => T` is a function; `keyof T` and `T["x"]` are other types.
  return (
    !top.includes("=>") &&
    (groups.some((group) => isOfType(group.trim(), name)) ||
      top.split(/[|&]/).some((part) => {
        const t = part.trim();
        return t === name || t.endsWith(`.${name}`);
      }))
  );
}

/** Matches the name as a whole word. */
const wordOf = (name: string) => new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`);

/** The return type of a function: `): <type> {`, `): <type> =>`. */
const RETURN_TYPE = /\)\s*:\s*([^{};=()]+?)\s*(?:\{|=>)/g;
/** Lines looked at before a list for the function that returns it. */
const RETURN_LINES = 50;

/** See `LanguageProvider.onlyHoldsType`. */
export function tsOnlyHoldsType(
  lines: readonly string[],
  index: number,
  column: number,
  name: string,
): boolean {
  const line = lines[index] ?? "";
  const { before } = textBefore(lines, index, column);
  const literal = /[[{]/.test(line[column] ?? "");
  const type =
    annotationBefore(before) ??
    (literal ? typeAfter([line.slice(column), ...lines.slice(index + 1)].join("\n")) : undefined);
  if (type !== undefined && name !== "" && wordOf(name).test(type)) return !isOfType(type, name);
  if (line[column] !== "[") return false;
  // A list with another type, or with none (`return [`), is none of what it holds, unless the
  // function around it returns the type itself (`type Tools = Tool[]`).
  const lead = [...lines.slice(Math.max(0, index - RETURN_LINES), index), line.slice(0, column)];
  const returned = [...lead.join("\n").matchAll(RETURN_TYPE)].at(-1)?.[1];
  return type !== undefined || returned === undefined || !isOfType(returned, name);
}
