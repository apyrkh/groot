// One reader of TS/JS source for all rules that look at a few lines from a known place in code:
// it steps over strings, template strings, comments and regex literals. It does not know JSX
// text, so a question about a whole file goes to the language server.

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };
const CLOSE = new Set([")", "]", "}", ">"]);
const SPACE = /\s/;

/** Index after the comment that starts at `i`, or `i` if none. */
function skipComment(text: string, i: number): number {
  if (text[i] !== "/") return i;
  if (text[i + 1] === "/") {
    const end = text.indexOf("\n", i);
    return end < 0 ? text.length : end;
  }
  if (text[i + 1] !== "*") return i;
  const end = text.indexOf("*/", i + 2);
  return end < 0 ? text.length : end + 2;
}

/** Index after the white space and comments at `i`. */
export function skipSpace(text: string, i: number): number {
  let j = i;
  for (;;) {
    while (j < text.length && SPACE.test(text[j] as string)) j++;
    const skipped = skipComment(text, j);
    if (skipped === j) return j;
    j = skipped;
  }
}

/** Index after the string, template string, comment or regex literal at `i`, or `i` if none. */
export function skipLiteral(text: string, i: number): number {
  const c = text[i];
  if (c === "`") return afterTemplate(text, i);
  if (c === '"' || c === "'") return afterString(text, i);
  if (c !== "/") return i;
  const comment = skipComment(text, i);
  if (comment > i) return comment;
  return startsRegex(text, i) ? afterRegex(text, i) : i;
}

/** A line break ends a broken string. */
function afterString(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length && text[j] !== text[i] && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
  return Math.min(text[j] === "\n" ? j : j + 1, text.length);
}

function afterTemplate(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length && text[j] !== "`") {
    if (text[j] === "$" && text[j + 1] === "{") {
      const end = closeOf(text, j + 1, false);
      j = end < 0 ? text.length : end;
    } else j += text[j] === "\\" ? 2 : 1;
  }
  return Math.min(j + 1, text.length);
}

/** The end of the text before a `/` that divides: a value, or the `<` of a closing JSX tag. */
const VALUE_END = /(?:[\p{L}\p{N}_$)\]}"'`<]|[\p{L}\p{N}_$)\]]!|\+\+|--)$/u;
/** A word that an expression follows. */
const OPERATOR_WORD =
  /(?<![\p{L}\p{N}_$.])(?:return|typeof|case|in|of|do|else|void|delete|throw|new|await|yield|instanceof|default)$/u;
/** Characters before a `/` that the two rules above need. */
const LOOKBEHIND = 20;

/** True when the `/` at `i` starts a regex literal and does not divide. */
function startsRegex(text: string, i: number): boolean {
  let end = i;
  for (;;) {
    while (end > 0 && SPACE.test(text[end - 1] as string)) end--;
    if (end >= 2 && text.startsWith("*/", end - 2)) {
      end = Math.max(0, text.lastIndexOf("/*", end - 2));
      continue;
    }
    // A line comment on the line above. Only then: a minified file is one long line.
    if (!text.slice(end, i).includes("\n")) break;
    const line = text.slice(text.lastIndexOf("\n", end - 1) + 1, end);
    const comment = line.search(/(?:^|\s)\/\//);
    if (comment < 0) break;
    end -= line.length - comment;
  }
  const before = text.slice(Math.max(0, end - LOOKBEHIND), end);
  return !VALUE_END.test(before) || OPERATOR_WORD.test(before);
}

/** Index after the regex literal and its flags; `i` when it does not end on its line. */
function afterRegex(text: string, i: number): number {
  let inClass = false;
  for (let j = i + 1; j < text.length && text[j] !== "\n"; j++) {
    const c = text[j];
    if (c === "\\") j++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      do j++;
      while (/[a-z]/.test(text[j] ?? ""));
      return j;
    }
  }
  return i;
}

/**
 * Index after the bracket that closes the one at `i`, or -1. Literals, comments and the `>` of
 * `=>` are skipped; `<` counts only when `angles` (type parameters).
 */
export function closeOf(text: string, i: number, angles: boolean): number {
  const stack: string[] = [];
  let j = i;
  while (j < text.length) {
    const skipped = skipLiteral(text, j);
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

export const isOpen = (c: string) => c in OPEN;
export const isClose = (c: string) => CLOSE.has(c);

/** The text with a space for each comment. */
export function withoutComments(text: string): string {
  let out = "";
  let from = 0;
  let i = 0;
  while (i < text.length) {
    const comment = skipComment(text, i);
    if (comment > i) {
      out += `${text.slice(from, i)} `;
      from = comment;
      i = comment;
    } else i = Math.max(i + 1, skipLiteral(text, i));
  }
  return out + text.slice(from);
}
