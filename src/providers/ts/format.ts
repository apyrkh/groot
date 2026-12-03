import type { Runtime } from "../../runtime";

/** LSP `FormattingOptions` as ts-ls reads them from the `formattingOptions` section. */
export interface IndentOptions {
  tabSize: number;
  insertSpaces: boolean;
}

/**
 * The indent unit of a file: tabs when most indented lines start with a tab, else the smallest
 * space indent of 2 or more. JSDoc continuation lines (` * ...`) do not count. Undefined when
 * no line is indented.
 */
export function indentOf(text: string): IndentOptions | undefined {
  let tabs = 0;
  let spaced = 0;
  let unit = Number.POSITIVE_INFINITY;
  for (const line of text.split(/\r\n|\r|\n/)) {
    const ws = /^[ \t]*/.exec(line)?.[0] ?? "";
    const rest = line.slice(ws.length);
    if (ws === "" || rest === "" || rest.startsWith("*")) continue;
    if (ws.startsWith("\t")) tabs++;
    else if (ws.length >= 2) {
      spaced++;
      unit = Math.min(unit, ws.length);
    }
  }
  if (tabs === 0 && spaced === 0) return undefined;
  return tabs > spaced
    ? { tabSize: 4, insertSpaces: false }
    : { tabSize: unit, insertSpaces: true };
}

/** The `formattingOptions` answer for one file: its own indent, or `{}` (server defaults). */
export async function fileFormatting(
  runtime: Runtime,
  uri: string,
): Promise<Partial<IndentOptions>> {
  try {
    return indentOf(await runtime.readFile(runtime.fromFileUri(uri))) ?? {};
  } catch {
    return {};
  }
}
