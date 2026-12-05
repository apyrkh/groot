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
 * True for an implementation target that is an object literal without a name: it starts at
 * `{`, and the text before it (on its line, or at the end of the previous non-blank line) is
 * not a `const`/`let`/`var` binding, a member assignment, a class property or `export default`.
 * A `{` inside an open `(` is an argument or a default value; so is a "property" whose previous
 * line ends in `(` or `,` (a parameter of a signature over several lines).
 */
export function tsNamelessImplementation(
  lines: readonly string[],
  index: number,
  column: number,
): boolean {
  const line = lines[index];
  if (line === undefined || line[column] !== "{") return false;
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
