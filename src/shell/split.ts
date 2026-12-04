// Splits a command line into words for the MCP `groot` tool. No shell runs and nothing is
// expanded: `$`, `~`, `*` and `?` are plain characters.

export type SplitResult = { words: string[] } | { error: string };

const NOT_A_SHELL = "this tool runs one groot command, not a shell";

/** An unquoted word that a shell would read as an operator or a redirect (`|`, `&&`, `;`, `2>&1`). */
const OPERATOR = /^(?:[|&;]|\d?[<>])/;

/**
 * Words are split at white space. Inside single quotes every character is literal; inside
 * double quotes too, except `\"` and `\\`; outside quotes a backslash makes the next character
 * literal. A first word `groot` is dropped, so a ready command that groot printed runs as it is.
 * A shell operator outside quotes, a command substitution or an unclosed quote is an error.
 */
export function splitCommand(line: string): SplitResult {
  const words: string[] = [];
  let word = "";
  /** True once the word has any part, also an empty quoted one (`''`). */
  let open = false;
  /** True when the word starts outside quotes and without a backslash. */
  let bare = true;
  let start = 0;
  let quote: "'" | '"' | undefined;
  const end = (): string | undefined => {
    if (!open) return undefined;
    if (bare && OPERATOR.test(word)) {
      const rest = line.slice(start).trim();
      return `${NOT_A_SHELL}: remove "${rest}" (to see less, use --limit, --offset or --depth)`;
    }
    words.push(word);
    word = "";
    open = false;
    return undefined;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quote === "'") {
      if (c === "'") quote = undefined;
      else word += c;
      continue;
    }
    if (quote === '"') {
      const next = line[i + 1];
      if (c === "\\" && (next === '"' || next === "\\")) {
        word += next;
        i++;
      } else if (c === '"') quote = undefined;
      else word += c;
      continue;
    }
    if (/\s/.test(c)) {
      const error = end();
      if (error) return { error };
      continue;
    }
    if (!open) {
      start = i;
      bare = c !== "'" && c !== '"' && c !== "\\";
    }
    open = true;
    if (c === "'" || c === '"') {
      quote = c;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line[++i];
    } else if (c === "`" || (c === "$" && line[i + 1] === "(")) {
      const rest = line.slice(i).trim();
      return { error: `${NOT_A_SHELL}: "${rest}" is not run; write the value itself` };
    } else word += c;
  }
  if (quote) return { error: `unclosed ${quote} quote in the command: ${line.trim()}` };
  const error = end();
  if (error) return { error };
  if (words[0] === "groot") words.shift();
  return { words };
}
