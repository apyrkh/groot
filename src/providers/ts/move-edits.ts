import { dirname, join } from "../../core/paths";

const relativeSpecifier = (s: string) =>
  s === "." || s === ".." || s.startsWith("./") || s.startsWith("../");

/** The text without one pair of matching quotes around it. */
const unquote = (s: string) => (/^(["'`]).*\1$/s.test(s) ? s.slice(1, -1) : s);

/**
 * tsgo answers `workspace/willRenameFiles` with more than the move: it also rewrites every
 * relative import it cannot resolve into its shortest form, in any file of the program (a
 * dependency's types under `node_modules` included). ts-ls does not. Such an edit names the
 * same path before and after, so it is not a consequence of the move: an import of the moved
 * file names its old path before and its new path after.
 */
export function samePathRewrite(edit: { path: string; oldText: string; newText: string }): boolean {
  const before = unquote(edit.oldText);
  const after = unquote(edit.newText);
  if (before === after || !relativeSpecifier(before) || !relativeSpecifier(after)) return false;
  const dir = dirname(edit.path);
  return join(dir, before) === join(dir, after);
}
