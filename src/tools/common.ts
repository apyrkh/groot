import { type ArgSpec, positionArgs } from "../core/args";
import { isInside, relative } from "../core/paths";
import { isIdent, type ResolvedPosition } from "../core/position";
import type { ServerAccess, ToolContext, ToolResult } from "../core/tool-core";
import type { ExtraRequest } from "../providers/types";
import { identifierAt, lineAt } from "./format/shared";

export { positionArgs };

/** True when the agent gave the file of the place: extra servers may be asked too. */
export const extraArg: ArgSpec = { name: "extra", type: "boolean", default: false };

export interface LspPosition {
  line: number;
  character: number;
}
export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}
export interface LspLocation {
  uri: string;
  range: LspRange;
}
export interface LspLocationLink {
  targetUri: string;
  targetRange: LspRange;
  targetSelectionRange: LspRange;
}

export interface DocumentSymbol {
  name: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
  children?: DocumentSymbol[];
  /** Shown name of a test call that groot added to the server's symbols (see `test-calls.ts`). */
  test?: string;
}

export interface SymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location: { range: LspRange };
}

/** A name as written in the source; the server makes up others (`<function>`, `f() callback`). */
export const PLAIN_NAME = /^[\p{L}\p{N}_$#]+$/u;

/** A 1-based place in a file, from an LSP location. */
export interface Place {
  path: string;
  line: number;
  column: number;
  /** End of the range, same line only (1-based, exclusive); undefined when multi-line. */
  endColumn?: number;
  /** True when `path` is a URI that is not a `file:` URI (for example a library class). */
  external?: boolean;
}

export const placeKey = (p: Place) => `${p.path}:${p.line}:${p.column}`;

export function toPlace(ctx: ToolContext, loc: LspLocation | LspLocationLink): Place {
  const link = "targetUri" in loc;
  const range = link ? loc.targetSelectionRange : loc.range;
  const uri = link ? loc.targetUri : loc.uri;
  let path: string;
  let external = false;
  try {
    path = ctx.fromFileUri(uri);
  } catch {
    path = uri; // not a file: URI (zip, untitled, a library): shown as the URI
    // A bare absolute path where a URI belongs (a server's slip) is still a file.
    external = !uri.startsWith("/");
  }
  return {
    path,
    ...(external ? { external } : {}),
    line: range.start.line + 1,
    column: range.start.character + 1,
    ...(range.end.line === range.start.line ? { endColumn: range.end.character + 1 } : {}),
  };
}

/** Accepts the three shapes a definition-like request can return. */
export function toLocations(result: unknown): (LspLocation | LspLocationLink)[] {
  if (result === null || result === undefined) return [];
  return (Array.isArray(result) ? result : [result]) as (LspLocation | LspLocationLink)[];
}

export interface Located {
  server: ServerAccess;
  pos: ResolvedPosition;
  /** Identifier at the resolved position. */
  symbol: string;
  at: { line: number; column: number };
  params: { textDocument: { uri: string }; position: LspPosition };
  notes: string[];
}

/**
 * resolve → sync for a position tool. Returns an error result when resolution fails. With
 * `extra`, the extra servers for that request start too (see `ServerAccess.askExtra`).
 */
export async function locate(
  ctx: ToolContext,
  args: Record<string, unknown>,
  extra?: ExtraRequest,
): Promise<Located | ToolResult> {
  const server = await ctx.server(args.file as string, extra ? { extra } : undefined);
  const res = server.locate({
    line: args.line as number,
    ...(args.symbol !== undefined ? { symbol: args.symbol as string } : {}),
    ...(args.column !== undefined ? { column: args.column as number } : {}),
  });
  if (!res.ok) return { text: res.error, isError: true };
  return {
    server,
    pos: res,
    symbol: identifierAt(res.lineText, res.character, (args.symbol as string | undefined) ?? ""),
    at: { line: res.line, column: res.column },
    params: {
      textDocument: { uri: ctx.toFileUri(server.path) },
      position: { line: res.lspLine, character: res.character },
    },
    notes: res.notes,
  };
}

export function isResult(v: Located | ToolResult): v is ToolResult {
  return "text" in v;
}

/**
 * tsserver watches files it has not been sent, but it lags behind an outside edit by up to
 * about 100 ms. A result range that no longer covers one whole identifier on disk shows that
 * lag. Returns the workspace source files of such places that are not open in the server.
 */
export function staleFiles(
  server: ServerAccess,
  places: readonly Place[],
  texts: ReadonlyMap<string, string>,
): string[] {
  const { handle } = server;
  const ignored = new Set(handle.provider.ignoredDirs);
  const out = new Set<string>();
  for (const p of places) {
    if (p.endColumn === undefined || p.endColumn <= p.column) continue; // no span to check
    if (out.has(p.path) || handle.isOpen(p.path)) continue;
    if (!isInside(p.path, handle.root) || handle.provider.languageIdFor(p.path) === undefined)
      continue;
    if (
      relative(handle.root, p.path)
        .split("/")
        .some((s) => ignored.has(s))
    )
      continue;
    const text = texts.get(p.path);
    if (text === undefined) continue;
    if (!isWholeIdentifier(lineAt(text, p.line - 1), p.column - 1, p.endColumn - 1))
      out.add(p.path);
  }
  return [...out];
}

/** True when line[start, end) is one identifier with no identifier character around it. */
function isWholeIdentifier(line: string, start: number, end: number): boolean {
  if (end > line.length) return false;
  const word = [...line.slice(start, end)];
  if (!word.every(isIdent)) return false;
  const before = [...line.slice(0, start)].pop();
  const after = [...line.slice(end)][0];
  return !(before && isIdent(before)) && !(after && isIdent(after));
}
