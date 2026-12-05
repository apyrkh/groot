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

/** Text that ends a statement or a type before a block `{`: the `{` opens no object literal. */
const BLOCK_BEFORE = new RegExp(`(?:[)>}]|${NAME})\\s*$`, "u");
/** Keywords before a `{` that is an object literal value, not a block. */
const VALUE_KEYWORD = /(?:^|[^\p{ID_Continue}$])(?:return|yield|await|default|case|in|of)\s*$/u;

/**
 * The 0-based line and column of the `{` that holds `index`/`column` (the innermost one still
 * open), from the start of the file; strings, template literals and comments are skipped.
 */
function enclosingBrace(
  lines: readonly string[],
  index: number,
  column: number,
): { index: number; column: number } | undefined {
  const open: { index: number; column: number }[] = [];
  // Inside a template literal: the depth of `{` where its `${` started.
  const templates: number[] = [];
  let quote = "";
  let comment = false;
  for (let i = 0; i <= index; i++) {
    const line = lines[i] ?? "";
    const end = i === index ? column : line.length;
    for (let c = 0; c < end; c++) {
      const ch = line[c];
      if (comment) {
        if (ch === "*" && line[c + 1] === "/") {
          comment = false;
          c++;
        }
      } else if (quote !== "") {
        if (ch === "\\") c++;
        else if (quote === "`" && ch === "$" && line[c + 1] === "{") {
          templates.push(open.length);
          open.push({ index: i, column: c + 1 });
          quote = "";
          c++;
        } else if (ch === quote) quote = "";
      }
      // Outside a string a `\` escapes in a regex literal (`/\{/`, `/\/*/`): skip what it escapes.
      else if (ch === "\\") c++;
      else if (ch === "/" && line[c + 1] === "/") break;
      else if (ch === "/" && line[c + 1] === "*") {
        comment = true;
        c++;
      } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "{") open.push({ index: i, column: c });
      else if (ch === "}") {
        open.pop();
        if (templates.at(-1) === open.length) {
          templates.pop();
          quote = "`";
        }
      }
    }
    // A line break ends a broken '…' or "…" string.
    if (quote === '"' || quote === "'") quote = "";
  }
  return open.at(-1);
}

/**
 * True for a member implementation (a method or property of a method's `impl`) that sits in an
 * object literal without a name: the innermost `{` around it opens an object literal (it is not
 * a class body or a block, which follow a name, a `)` or a `>`) that `tsNamelessImplementation`
 * calls nameless.
 */
function namelessMember(lines: readonly string[], index: number, column: number): boolean {
  const brace = enclosingBrace(lines, index, column);
  if (!brace) return false;
  let before = (lines[brace.index] ?? "").slice(0, brace.column);
  let at = brace.index;
  while (before.trim() === "" && at > 0) before = lines[--at] ?? "";
  if (BLOCK_BEFORE.test(before) && !VALUE_KEYWORD.test(before)) return false;
  return tsNamelessImplementation(lines, brace.index, brace.column);
}

/**
 * True for an implementation target that is an object literal without a name: it starts at
 * `{`, and the text before it (on its line, or at the end of the previous non-blank line) is
 * not a `const`/`let`/`var` binding, a member assignment, a class property or `export default`.
 * A `{` inside an open `(` is an argument or a default value; so is a "property" whose previous
 * line ends in `(` or `,` (a parameter of a signature over several lines). Any other target
 * (a class, a method) is nameless when it is a member of such an object literal.
 */
export function tsNamelessImplementation(
  lines: readonly string[],
  index: number,
  column: number,
): boolean {
  const line = lines[index];
  if (line === undefined) return false;
  if (line[column] !== "{") {
    // A class (at `class` or at its name) is never nameless.
    if (
      /^class(?![\p{ID_Continue}$])/u.test(line.slice(column)) ||
      /\bclass\s+$/.test(line.slice(0, column))
    )
      return false;
    // A member of a method's `impl`: the object literal around it decides.
    return namelessMember(lines, index, column);
  }
  let before = line.slice(0, column);
  let at = index;
  while (before.trim() === "" && at > 0) before = lines[--at] ?? "";
  if (count(before, "(") > count(before, ")")) return true;
  if (BINDINGS.some((b) => b.test(before))) return false;
  if (!PROPERTY.test(before)) return true;
  let prev = "";
  for (let i = at - 1; prev === "" && i >= 0; i--) prev = (lines[i] ?? "").trim();
  return prev.endsWith("(") || prev.endsWith(",");
}
