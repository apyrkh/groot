import type { DiagItem } from "./diagnostics";
import { plural } from "./rename";

export const MAX_ERROR_LINES = 5;

/** One diagnostic of a checked file; `path` as shown. */
export interface FileDiag {
  path: string;
  item: DiagItem;
}

/**
 * The errors check of an edit tool. `checked`: the reads finished, `items` are the errors and
 * warnings to report (new ones, or all left). `skipped`: not checked, with a short reason.
 */
export type EditErrors =
  | { state: "checked"; files: number; items: readonly FileDiag[] }
  | { state: "skipped"; reason: string };

/** What the block reports: errors the edit added, or all errors left in the files. */
export type ErrorsKind = "new" | "left";

const LETTER = { 1: "E", 2: "W", 3: "I", 4: "H" } as const;
const HINT = "lsp_diagnostics lists them";

function counts(items: readonly FileDiag[]): string {
  const e = items.filter((d) => d.item.level === 1).length;
  const w = items.length - e;
  return [e ? plural(e, "error") : "", w ? plural(w, "warning") : ""].filter(Boolean).join(", ");
}

/** The block: one line when there is nothing to list, else a count line and the first few. */
export function editErrorLines(result: EditErrors, kind: ErrorsKind): string[] {
  if (result.state === "skipped") {
    const what = kind === "new" ? "new errors" : "errors left";
    return [`${what} not checked: ${result.reason} (lsp_diagnostics checks the changed files)`];
  }
  const items = [...result.items].sort(
    (a, b) =>
      a.item.level - b.item.level ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
      a.item.line - b.item.line ||
      a.item.column - b.item.column,
  );
  if (items.length === 0) {
    return kind === "new"
      ? [`no new errors in ${plural(result.files, "changed file")}`]
      : [`no errors left in ${plural(result.files, "checked file")}`];
  }
  const out = [
    kind === "new"
      ? `new errors in the changed files: ${counts(items)}`
      : `errors left: ${counts(items)}`,
  ];
  for (const { path, item } of items.slice(0, MAX_ERROR_LINES)) {
    out.push(
      `${LETTER[item.level]} ${path}:${item.line}:${item.column}  ${item.code} ${item.message}`,
    );
  }
  const rest = items.length - MAX_ERROR_LINES;
  if (rest > 0) out.push(`+${rest} more (${HINT})`);
  return out;
}
