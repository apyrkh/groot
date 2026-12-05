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
  // A class property at the start of its line: `private store: Store =`, `#cache =`.
  new RegExp(
    `^\\s*(?:(?:public|private|protected|static|readonly|declare|override|accessor)\\s+)*#?${NAME}[?!]?${TYPE}\\s*=\\s*$`,
    "u",
  ),
  /(?:^|\s)export\s+default\s*$/,
];

/**
 * True for an implementation target that is an object literal without a name: it starts at
 * `{`, and the text before it (on its line, or at the end of the previous non-blank line) is
 * not a `const`/`let`/`var` binding, a class property or `export default`.
 */
export function tsNamelessImplementation(
  lines: readonly string[],
  index: number,
  column: number,
): boolean {
  const line = lines[index];
  if (line === undefined || line[column] !== "{") return false;
  let before = line.slice(0, column);
  for (let i = index - 1; before.trim() === "" && i >= 0; i--) before = lines[i] ?? "";
  return !BINDINGS.some((b) => b.test(before));
}
