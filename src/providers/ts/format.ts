import type { Runtime } from "../../runtime";

/** LSP `FormattingOptions` as ts-ls reads them from the `formattingOptions` section. */
export interface IndentOptions {
  tabSize: number;
  insertSpaces: boolean;
}

/**
 * The indent unit of a file: tabs when most indented lines start with a tab, else the most
 * common step (2 or more) by which a line indents deeper than the line before it, the smaller on
 * a tie, so a few odd lines (aligned arguments, template text) do not decide it. JSDoc
 * continuation lines (` * ...`) do not count. Undefined when no line is indented.
 */
export function indentOf(text: string): IndentOptions | undefined {
  let tabs = 0;
  let spaced = 0;
  let prev = -1;
  const steps = new Map<number, number>();
  for (const line of text.split(/\r\n|\r|\n/)) {
    const ws = /^[ \t]*/.exec(line)?.[0] ?? "";
    const rest = line.slice(ws.length);
    if (rest === "" || rest.startsWith("*")) continue;
    if (ws.includes("\t")) {
      tabs++;
      prev = -1;
      continue;
    }
    if (ws.length >= 2) spaced++;
    const step = ws.length - prev;
    if (prev >= 0 && step >= 2) steps.set(step, (steps.get(step) ?? 0) + 1);
    prev = ws.length;
  }
  if (tabs === 0 && spaced === 0) return undefined;
  if (tabs > spaced) return { tabSize: 4, insertSpaces: false };
  let unit = 0;
  let best = 0;
  for (const [step, count] of steps) {
    if (count > best || (count === best && step < unit)) [unit, best] = [step, count];
  }
  return { tabSize: unit || 4, insertSpaces: true };
}

/**
 * Semicolons of a file's import lines: `insert` when most end with one, `remove` when most do
 * not, undefined when the file has no single-line or closing import line.
 */
export function importSemicolons(text: string): "insert" | "remove" | undefined {
  let withSemi = 0;
  let without = 0;
  for (const line of text.split(/\r\n|\r|\n/)) {
    // A one-line import, or the closing line of a multi-line one (`} from "./m"`).
    if (!/^\s*(?:import\b.*\bfrom\s|import\s+["']|\}\s*from\s)/.test(line)) continue;
    if (/;\s*(?:\/\/.*|\/\*.*\*\/\s*)?$/.test(line)) withSemi++;
    else without++;
  }
  if (withSemi === 0 && without === 0) return undefined;
  return withSemi >= without ? "insert" : "remove";
}

/**
 * tsgo's format settings for one file (it reads them from the client's settings, not per file):
 * the file's indent and the semicolons of its import lines.
 */
export function tsgoFormatSettings(text: string): Record<string, unknown> {
  const indent = indentOf(text);
  const format = {
    ...(indent
      ? {
          indentSize: indent.tabSize,
          tabSize: indent.tabSize,
          convertTabsToSpaces: indent.insertSpaces,
        }
      : {}),
    semicolons: importSemicolons(text) ?? "ignore",
  };
  return { typescript: { format }, javascript: { format }, "js/ts": { format } };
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
