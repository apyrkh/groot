/**
 * Lines of a declaration's signature: from `lines[0]` on, until the round brackets opened on
 * those lines are closed, at most `max` lines. Strings, template literals (with `${…}`) and
 * comments are skipped; regex literals are not parsed. `open` is true when the brackets are
 * still open after `max` lines.
 */
export function tsSignatureLines(
  lines: readonly string[],
  max: number,
): { count: number; open: boolean } {
  let depth = 0;
  let quote = "";
  let comment = false;
  // Inside `${…}` of a template literal: the bracket depth where each one started.
  const templates: number[] = [];
  let braces = 0;
  const last = Math.min(lines.length, max);
  for (let i = 0; i < last; i++) {
    const line = lines[i] ?? "";
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (comment) {
        if (ch === "*" && line[c + 1] === "/") {
          comment = false;
          c++;
        }
      } else if (quote !== "") {
        if (ch === "\\") c++;
        else if (quote === "`" && ch === "$" && line[c + 1] === "{") {
          templates.push(braces);
          braces++;
          quote = "";
          c++;
        } else if (ch === quote) quote = "";
      } else if (ch === "\\") c++;
      else if (ch === "/" && line[c + 1] === "/") break;
      else if (ch === "/" && line[c + 1] === "*") {
        comment = true;
        c++;
      } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      else if (ch === "{") braces++;
      else if (ch === "}") {
        braces--;
        if (templates.at(-1) === braces) {
          templates.pop();
          quote = "`";
        }
      }
    }
    // A line break ends a broken '…' or "…" string.
    if (quote === '"' || quote === "'") quote = "";
    if (depth === 0) return { count: i + 1, open: false };
  }
  return { count: last, open: depth > 0 };
}
